"""
instagram_archive.py - Arquivamento, Desarquivamento e Listagem de Reels/Posts do Instagram (Multi-Conta DarkTube).

REGRA DE SEGURANCA DE SESSAO (provada empiricamente em 28/11/2026):
  1) NUNCA reutilizar o cookie `sessionid` do Chrome Desktop dentro do cliente Android do `instagrapi`
     (`login_by_sessionid`), pois o Instagram detecta conflito de fingerprint (Chrome Windows vs Android)
     e derruba a sessao do navegador.
  2) NUNCA chamar endpoints mobile (`/api/v1/media/{pk}/only_me/`) de dentro de uma aba Chrome Web
     (`x-ig-app-id: 936619743392459`), pois o Instagram bloqueia e encerra a sessao Web.

Por isso, este modulo opera com uma sessao Android dedicada e isolada por conta:
  - Salva em `sessions/instagram_<account>_android_session.json` (e sincronizada no Postgres via DarkTube API).
  - Coexiste pacificamente com a sessao do Chrome Desktop (como estar logado no celular + PC ao mesmo tempo).
  - Suporta proxy residencial opcional (`--proxy`) para rodar em VPS/nuvem, ou IP residencial local sem proxy.
"""

import os
import re
import sys
import json
import argparse
from pathlib import Path
from typing import Optional, Tuple

if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass

CURRENT_DIR = Path(__file__).resolve().parent
if str(CURRENT_DIR) not in sys.path:
    sys.path.insert(0, str(CURRENT_DIR))

from config import SESSIONS_DIR

IG_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"


def sanitize_account_id(account: str) -> str:
    clean = re.sub(r"[^a-zA-Z0-9_.-]+", "_", (account or "default").strip().lstrip("@"))
    return clean or "default"


def android_session_path(account_id: str) -> Path:
    acc = sanitize_account_id(account_id)
    if acc == "default":
        return SESSIONS_DIR / "instagram_android_session.json"
    return SESSIONS_DIR / f"instagram_{acc}_android_session.json"


def normalize_proxy(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    p = raw.strip()
    if not p:
        return None
    if "://" in p:
        return p
    parts = p.split(":")
    if len(parts) == 4 and "@" not in p:
        host, port, user, pwd = parts
        return f"http://{user}:{pwd}@{host}:{port}"
    return f"http://{p}"


def extract_shortcode(url_or_code: str) -> str:
    s = (url_or_code or "").strip()
    m = re.search(r"/(?:reel|p|tv)/([A-Za-z0-9_-]+)", s)
    if m:
        return m.group(1)
    return s.strip("/")


def shortcode_to_pk(code: str) -> str:
    pk = 0
    for ch in code:
        idx = IG_ALPHABET.find(ch)
        if idx < 0:
            raise ValueError(f"Caractere invalido no shortcode: {ch}")
        pk = pk * 64 + idx
    return str(pk)


def load_vault_credential(vault_key: str) -> Tuple[Optional[str], Optional[str]]:
    """Le usuario e senha em memoria do cofre isolado do Cockpit (No-Echo)."""
    vault_path = Path(r"C:\Users\natha\Documents\project\Agentes de Desenvolvimento\cockpit\data\project_secrets.json")
    if not vault_path.exists():
        return None, None
    try:
        data = json.loads(vault_path.read_text(encoding="utf-8"))
        for proj in (data.get("projects") or {}).values():
            sec = (proj.get("secrets") or {}).get(vault_key)
            if sec and sec.get("value"):
                return sec.get("label"), sec.get("value")
    except Exception:
        pass
    return None, None


def build_android_client(
    account_id: str,
    proxy: Optional[str],
    username: Optional[str],
    password_env: Optional[str],
    vault_key: Optional[str] = None,
):
    try:
        from instagrapi import Client
    except ImportError:
        raise RuntimeError("Biblioteca instagrapi nao instalada. Rode: pip install -U instagrapi")

    sess_file = android_session_path(account_id)
    cl = Client()
    cl.delay_range = [1, 3]
    norm_proxy = normalize_proxy(proxy)
    if norm_proxy:
        cl.set_proxy(norm_proxy)
        print(f"[ig-archive] Proxy configurado para conta '{account_id}'.")
    else:
        print(f"[ig-archive] Rodando via IP local/residencial (sem proxy) para conta '{account_id}'.")

    if sess_file.exists():
        try:
            cl.load_settings(str(sess_file))
            cl.account_info()
            print(f"[ig-archive] Sessao Android dedicada reutilizada de {sess_file.name}.")
            return cl, sess_file
        except Exception as e:
            print(f"[ig-archive] Sessao Android salva precisa renovar ({type(e).__name__}).")
            cl = Client()
            cl.delay_range = [1, 3]
            if norm_proxy:
                cl.set_proxy(norm_proxy)

    pwd = os.getenv(password_env or "", "") if password_env else ""
    user = username
    if (not user or not pwd) and vault_key:
        v_user, v_pwd = load_vault_credential(vault_key)
        user = user or v_user
        pwd = pwd or (v_pwd or "")

    if user and pwd:
        try:
            cl.login(user, pwd)
        except Exception as login_err:
            import traceback
            tb = traceback.format_exc().splitlines()[-6:]
            last_j = getattr(cl, "last_json", None) or {}
            safe_keys = {k: last_j.get(k) for k in ("status", "message", "error_type", "challenge", "two_factor_required", "checkpoint_url") if k in last_j}
            raise RuntimeError(f"instagrapi login falhou ({type(login_err).__name__}: {login_err}) | ig_resp={json.dumps(safe_keys, ensure_ascii=False)} | tb={' // '.join(tb)}")
        SESSIONS_DIR.mkdir(parents=True, exist_ok=True)
        cl.dump_settings(str(sess_file))
        print(f"[ig-archive] Nova sessao Android dedicada criada e salva em {sess_file.name}.")
        return cl, sess_file

    raise RuntimeError(
        f"Sessao Android dedicada '{sess_file.name}' nao encontrada. "
        f"Autentique uma sessao Android propria (com --username/--password-env ou --vault-key)."
    )


def archive_or_unarchive_media(cl, pk: str, action: str) -> dict:
    """
    Arquiva ou desarquiva qualquer midia (Reel/Clip ou Post de feed).
    Descoberta empirica (28/11/2026):
      - Posts de feed: `media/{media_id}/only_me/` e `undo_only_me/` (via `cl.media_archive`/`cl.media_unarchive`).
      - Reels (Clips, product_type='clips'): o Instagram rejeita `only_me` com `"cannot archive Clips media"`
        e exige `clips/archive_clip/` e `clips/unarchive_clip/` passando `clips_media_id` (`<pk>_<user_id>`).
    """
    media_id = cl.media_id(pk)
    is_clips = False
    product_type = ""
    try:
        info = cl.media_info_v1(pk)
        product_type = str(getattr(info, "product_type", "") or "").lower()
        is_clips = product_type == "clips"
    except Exception:
        pass

    def _call_clips_endpoint():
        endpoint = "clips/archive_clip/" if action == "archive" else "clips/unarchive_clip/"
        resp = cl.private_request(endpoint, cl.with_action_data({"clips_media_id": media_id}))
        ok = isinstance(resp, dict) and resp.get("status") == "ok"
        return {"ok": ok, "endpoint": endpoint, "product_type": product_type or "clips", "media_id": media_id, "raw": resp}

    if is_clips:
        return _call_clips_endpoint()

    try:
        res = cl.media_archive(media_id) if action == "archive" else cl.media_unarchive(media_id)
        return {"ok": bool(res), "endpoint": "media/only_me" if action == "archive" else "media/undo_only_me", "product_type": product_type or "feed", "media_id": media_id, "raw": res}
    except Exception as err:
        if "cannot archive clips media" in str(err).lower() or "clips" in str(err).lower():
            return _call_clips_endpoint()
        raise


def main():
    parser = argparse.ArgumentParser(description="Arquivar/Desarquivar/Listar Reels no Instagram (Multi-Conta DarkTube)")
    parser.add_argument("--account", default="default", help="ID ou @username da conta")
    parser.add_argument("--action", choices=["list", "archive", "unarchive"], default="list")
    parser.add_argument("--url", default="")
    parser.add_argument("--shortcode", default="")
    parser.add_argument("--media-id", default="")
    parser.add_argument("--latest", action="store_true")
    parser.add_argument("--proxy", default=os.getenv("INSTAGRAM_PROXY", ""))
    parser.add_argument("--username", default="", help="Usuario para login Android dedicado")
    parser.add_argument("--password-env", default="", help="Nome da variavel de ambiente com a senha")
    parser.add_argument("--vault-key", default="", help="Chave do cofre isolado (ex: INSTAGRAM_CONTADEMO)")
    parser.add_argument("--limit", type=int, default=10)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    code = extract_shortcode(args.url or args.shortcode or "")
    pk = str(args.media_id).split("_")[0] if args.media_id else (shortcode_to_pk(code) if code else None)

    sess_candidate = android_session_path(args.account)
    if args.dry_run and args.action in ("archive", "unarchive") and not sess_candidate.exists() and not args.username and not args.vault_key:
        print(json.dumps({
            "ok": True,
            "mode": "instagrapi_android",
            "dry_run": True,
            "action": args.action,
            "account": sanitize_account_id(args.account),
            "media_pk": pk or "latest_simulated",
            "shortcode": code or "latest",
            "session_ready": False,
            "has_proxy": bool(args.proxy),
            "note": f"Ensaio OK para @{sanitize_account_id(args.account)} (sessao Android '{sess_candidate.name}' sera exigida no modo Live).",
        }, ensure_ascii=False, indent=2))
        return

    cl, sess_file = build_android_client(
        args.account,
        args.proxy or None,
        args.username or None,
        args.password_env or None,
        args.vault_key or None,
    )

    if args.action == "list":
        medias = cl.user_medias(cl.user_id, amount=args.limit)
        items = [
            {
                "pk": str(m.pk),
                "code": getattr(m, "code", ""),
                "url": f"https://www.instagram.com/reel/{m.code}/" if getattr(m, "code", "") else "",
                "play_count": getattr(m, "play_count", None),
                "like_count": getattr(m, "like_count", None),
                "comment_count": getattr(m, "comment_count", None),
                "caption": (getattr(m, "caption_text", "") or "")[:120],
            }
            for m in medias
        ]
        print(json.dumps({"ok": True, "mode": "instagrapi_android", "action": "list", "account": args.account, "count": len(items), "items": items}, ensure_ascii=False, indent=2))
        return

    if not pk and args.latest:
        medias = cl.user_medias(cl.user_id, amount=3)
        if not medias:
            raise RuntimeError("Nenhum post encontrado na conta.")
        pk = str(medias[0].pk)
        code = getattr(medias[0], "code", "")

    if not pk:
        raise ValueError("Informe --media-id, --shortcode, --url ou --latest.")

    if args.dry_run:
        print(json.dumps({"ok": True, "mode": "instagrapi_android", "dry_run": True, "action": args.action, "account": args.account, "media_pk": pk, "shortcode": code}, ensure_ascii=False, indent=2))
        return

    outcome = archive_or_unarchive_media(cl, pk, args.action)
    cl.dump_settings(str(sess_file))
    print(json.dumps({
        "ok": bool(outcome.get("ok")),
        "mode": "instagrapi_android",
        "action": args.action,
        "account": args.account,
        "media_pk": pk,
        "media_id": outcome.get("media_id"),
        "shortcode": code,
        "product_type": outcome.get("product_type"),
        "endpoint": outcome.get("endpoint"),
        "result": outcome.get("raw"),
        "session_file": sess_file.name,
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)
