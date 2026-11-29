"""
local_social_agent.py - Agente Local Residencial do DarkTube (somente biblioteca padrao Python).

Finalidade:
  Consome jobs da fila `/api/social/agent/next?executor=local_agent` diretamente do PC do usuario
  (IP residencial real, custo zero de proxy) para acoes exclusivas de API mobile — principalmente
  arquivar e desarquivar Reels no Instagram via `instagram_archive.py` (sessao Android dedicada,
  sem jamais tocar nos cookies do Chrome).

Uso:
  set DARKTUBE_TOKEN=<jwt_da_extensao>
  python scripts/social-uploader/local_social_agent.py --accounts conta.demo01 --interval 15
  python scripts/social-uploader/local_social_agent.py --accounts conta.demo01 --once --dry-run
"""

import argparse
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional

if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass

AGENT_VERSION = "1.3.37"
SCRIPT_DIR = Path(__file__).resolve().parent
ARCHIVE_SCRIPT = SCRIPT_DIR / "instagram_archive.py"


class AuthExpiredError(RuntimeError):
    pass


def api_request(
    base_url: str,
    token: str,
    path: str,
    method: str = "GET",
    body: Optional[Dict[str, Any]] = None,
    timeout: int = 25,
) -> Dict[str, Any]:
    url = base_url.rstrip("/") + path
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
        "User-Agent": f"DarkTube-LocalSocialAgent/{AGENT_VERSION}",
    }
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw) if raw.strip() else {}
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace") if err.fp else ""
        if err.code == 401:
            raise AuthExpiredError(
                "Token DarkTube expirado ou invalido (HTTP 401). Gere/atualize a variavel de ambiente configurada em --token-env."
            )
        try:
            parsed = json.loads(raw)
            msg = parsed.get("error") or raw[:200]
        except Exception:
            msg = raw[:200] or f"HTTP {err.code}"
        raise RuntimeError(f"Erro API {path} (HTTP {err.code}): {msg}")


def parse_last_json_block(text: str) -> Optional[Dict[str, Any]]:
    matches = list(re.finditer(r"\{[\s\S]*\}\s*$", text or ""))
    if not matches:
        return None
    try:
        return json.loads(matches[-1].group(0))
    except Exception:
        return None


def execute_instagram_archive_job(job: Dict[str, Any], dry_run: bool) -> Dict[str, Any]:
    action = str(job.get("action") or "").lower()
    if action not in ("archive", "unarchive"):
        return {"ok": False, "error": f"Acao nao suportada pelo agente local: {action}"}

    account_id = str(job.get("account_id") or "default").strip() or "default"
    payload = job.get("payload") or {}

    cmd = [sys.executable, str(ARCHIVE_SCRIPT), "--account", account_id, "--action", action]
    if payload.get("postUrl"):
        cmd.extend(["--url", str(payload["postUrl"])])
    if payload.get("shortcode"):
        cmd.extend(["--shortcode", str(payload["shortcode"])])
    if payload.get("mediaId"):
        cmd.extend(["--media-id", str(payload["mediaId"])])
    if payload.get("latest"):
        cmd.append("--latest")
    if dry_run:
        cmd.append("--dry-run")

    proc = subprocess.run(cmd, cwd=str(SCRIPT_DIR), capture_output=True, text=True, timeout=120)
    parsed = parse_last_json_block(proc.stdout)
    if proc.returncode == 0 and parsed and parsed.get("ok"):
        return {"ok": True, "dryRun": dry_run, "result": parsed}

    err_json = parse_last_json_block(proc.stderr)
    err_msg = (
        (err_json or {}).get("error")
        or (parsed or {}).get("error")
        or (proc.stderr or "").strip()[:300]
        or (proc.stdout or "").strip()[:300]
        or f"instagram_archive.py retornou codigo {proc.returncode}"
    )
    return {"ok": False, "dryRun": dry_run, "error": str(err_msg)}


def run_cycle(
    base_url: str,
    token: str,
    accounts: List[str],
    dry_run: bool,
) -> int:
    # 1. Heartbeat
    hb = api_request(
        base_url,
        token,
        "/api/social/agent/heartbeat",
        method="POST",
        body={
            "executor": "local_agent",
            "version": AGENT_VERSION,
            "platforms": ["instagram"],
            "mode": "ensaio" if dry_run else "live",
            "accounts": accounts,
        },
    )
    pending = hb.get("pendingCount", 0)
    print(f"[local-agent] Heartbeat OK | contas={accounts or ['*']} | modo={'ensaio' if dry_run else 'live'} | pendentes={pending}")

    # 2. Buscar job por conta (ou qualquer conta se --accounts estiver vazio)
    targets: List[Optional[str]] = accounts if accounts else [None]
    processed = 0

    for acc in targets:
        qs: Dict[str, str] = {
            "executor": "local_agent",
            "platforms": "instagram",
            "dryRun": "true" if dry_run else "false",
        }
        if acc:
            qs["accountId"] = acc
        resp = api_request(base_url, token, "/api/social/agent/next?" + urllib.parse.urlencode(qs), method="GET")
        job = resp.get("job")
        if not job:
            continue

        job_id = job["id"]
        print(f"[local-agent] Executando job {job_id} ({job.get('platform')}/{job.get('action')} @ {job.get('account_id')})...")
        outcome = execute_instagram_archive_job(job, dry_run=dry_run)

        api_request(
            base_url,
            token,
            "/api/social/agent/complete",
            method="POST",
            body={
                "jobId": job_id,
                "status": "completed" if outcome.get("ok") else "failed",
                "result": outcome.get("result"),
                "error": outcome.get("error"),
                "dryRun": dry_run,
            },
        )
        print(f"[local-agent] Job {job_id} finalizado: ok={outcome.get('ok')} dryRun={dry_run}")
        processed += 1

    return processed


def main() -> int:
    parser = argparse.ArgumentParser(description="Agente Local Residencial do DarkTube (arquivamento de Reels Instagram sem proxy)")
    parser.add_argument(
        "--base-url",
        default=os.getenv("DARKTUBE_BASE_URL", "https://darktube.fjt-solutions.com"),
        help="URL base do DarkTube (padrao: DARKTUBE_BASE_URL ou https://darktube.fjt-solutions.com)",
    )
    parser.add_argument(
        "--token-env",
        default="DARKTUBE_TOKEN",
        help="Nome da variavel de ambiente contendo o JWT do DarkTube (nunca impresso)",
    )
    parser.add_argument(
        "--accounts",
        default="",
        help="Contas Instagram separadas por virgula (ex: conta.demo01,outra.conta). Vazio = qualquer conta.",
    )
    parser.add_argument("--interval", type=int, default=15, help="Intervalo de polling em segundos (padrao: 15)")
    parser.add_argument("--once", action="store_true", help="Executa apenas um ciclo e encerra")
    parser.add_argument("--dry-run", action="store_true", help="Modo ensaio: valida sem arquivar de verdade")
    args = parser.parse_args()

    token = os.getenv(args.token_env, "").strip()
    if not token:
        print(f"[local-agent] ERRO: variavel de ambiente '{args.token_env}' nao definida.", file=sys.stderr)
        return 1

    accounts = [a.strip().lstrip("@") for a in args.accounts.split(",") if a.strip()]
    backoff = max(5, args.interval)

    while True:
        try:
            run_cycle(args.base_url, token, accounts, dry_run=args.dry_run)
            backoff = max(5, args.interval)
        except AuthExpiredError as auth_err:
            print(f"[local-agent] {auth_err}", file=sys.stderr)
            return 2
        except Exception as err:
            print(f"[local-agent] Aviso de rede/execucao: {err}", file=sys.stderr)
            backoff = min(backoff * 2, 120)

        if args.once:
            return 0
        time.sleep(backoff)


if __name__ == "__main__":
    sys.exit(main())
