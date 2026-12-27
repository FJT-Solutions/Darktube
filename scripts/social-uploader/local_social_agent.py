"""
local_social_agent.py - Agente Local Residencial Multi-Contas & Multi-Redes do DarkTube (Modelo gflow).

Finalidade:
  Consome jobs da fila `/api/social/agent/next?executor=local_agent` diretamente do PC do usuario
  (IP residencial real ou proxy dedicado por conta), operando um PERFIL DE NAVEGADOR PERSISTENTE
  (`user-data-dir` proprio, navegador real nao-headless) para cada `account_id`:
    - Publicacao (`publish`) em Instagram, TikTok, Facebook e YouTube Shorts.
    - Privacidade/arquivamento (`archive`, `set_privacy`) em TikTok, Facebook e YouTube Studio.
    - Arquivamento/desarquivamento (`archive`, `unarchive`) de Reels no Instagram via `instagram_archive.py`
      (sessao Android dedicada, sem tocar nos cookies Web do navegador).

Seguranca & Isolamento (Regras de Ouro):
  1. Cada conta = um perfil local com nome (`account_id`), `label`, `user_data_dir` proprio e `proxy` opcional.
  2. O proxy fica SOMENTE no arquivo local `sessions/local_agent_profiles.json` (fora do git),
     NUNCA vai para o banco de dados e NUNCA e impresso no terminal/logs.
  3. O agente SO pega jobs das contas para as quais possui perfil local configurado.
  4. Modo LIVE por padrao (publica de verdade). Passe `--dry-run` para ensaiar: nesse modo o agente
     nunca clica no botao final de publicar/salvar.

Comandos de gerenciamento de perfis (modelo gflow):
  python scripts/social-uploader/local_social_agent.py --sync-accounts
  python scripts/social-uploader/local_social_agent.py --sync-accounts --only-residential
  python scripts/social-uploader/local_social_agent.py --login-all --sync
  python scripts/social-uploader/local_social_agent.py --list-profiles
  python scripts/social-uploader/local_social_agent.py --add-profile tiktok_conta1 --label "TikTok Cortes #1" --platforms tiktok
  python scripts/social-uploader/local_social_agent.py --set-proxy tiktok_conta1 --proxy-env PROXY_TIKTOK_1
  python scripts/social-uploader/local_social_agent.py --login tiktok_conta1 --platform tiktok
  python scripts/social-uploader/local_social_agent.py --login-all
  python scripts/social-uploader/local_social_agent.py --login-all --accounts tiktok_conta1,tiktok_conta2 --platform tiktok
  python scripts/social-uploader/local_social_agent.py --accounts tiktok_conta1,tiktok_conta2 --once
"""

import argparse
import base64
import contextlib
import hashlib
import io
import json
import os
import re
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass

AGENT_VERSION = "1.4.0"
SCRIPT_DIR = Path(__file__).resolve().parent
SESSIONS_DIR = SCRIPT_DIR / "sessions"
PROFILES_BASE_DIR = SESSIONS_DIR / "profiles"
TEMP_MEDIA_DIR = SESSIONS_DIR / "temp"
DEFAULT_CONFIG_PATH = SESSIONS_DIR / "local_agent_profiles.json"
TOKEN_FILE_PATH = SESSIONS_DIR / "local_agent_token.json"
PUBLISHED_LEDGER_PATH = SESSIONS_DIR / "published_ledger.json"
ARCHIVE_SCRIPT = SCRIPT_DIR / "instagram_archive.py"

ALL_PLATFORMS = ["instagram", "tiktok", "facebook", "youtube"]

PLATFORM_URLS: Dict[str, Dict[str, str]] = {
    "instagram": {
        "login": "https://www.instagram.com/accounts/login/",
        "publish": "https://www.instagram.com/",
    },
    "tiktok": {
        "login": "https://www.tiktok.com/login",
        "publish": "https://www.tiktok.com/tiktokstudio/upload?from=webapp",
        "content": "https://www.tiktok.com/tiktokstudio/content",
    },
    "facebook": {
        "login": "https://www.facebook.com/login/",
        "publish": "https://business.facebook.com/latest/reels_composer",
        "content": "https://business.facebook.com/latest/posts/published_posts",
    },
    "youtube": {
        "login": "https://studio.youtube.com/",
        "publish": "https://studio.youtube.com/",
        "content": "https://studio.youtube.com/",
    },
}

DEFAULT_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)


class AuthExpiredError(RuntimeError):
    pass


def sanitize_account_id(raw: Optional[str]) -> str:
    clean = re.sub(r"[^a-zA-Z0-9_.-]+", "_", (raw or "default").strip().lstrip("@"))
    return clean or "default"


def normalize_platforms(raw: Any) -> List[str]:
    if isinstance(raw, str):
        items = [p.strip().lower() for p in raw.split(",") if p.strip()]
    elif isinstance(raw, list):
        items = [str(p).strip().lower() for p in raw if str(p).strip()]
    else:
        items = list(ALL_PLATFORMS)
    valid = [p for p in items if p in ALL_PLATFORMS]
    return valid if valid else list(ALL_PLATFORMS)


def normalize_proxy_url(raw: Optional[str]) -> Optional[str]:
    """Normaliza formato de proxy em memoria sem jamais imprimir o valor."""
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


def parse_playwright_proxy(raw_proxy: Optional[str]) -> Optional[Dict[str, str]]:
    """Converte URL de proxy para o dicionario do Playwright sem logar credenciais."""
    norm = normalize_proxy_url(raw_proxy)
    if not norm:
        return None
    parsed = urllib.parse.urlsplit(norm)
    if not parsed.hostname:
        return None
    scheme = parsed.scheme or "http"
    port_part = f":{parsed.port}" if parsed.port else ""
    pw_proxy: Dict[str, str] = {"server": f"{scheme}://{parsed.hostname}{port_part}"}
    if parsed.username:
        pw_proxy["username"] = urllib.parse.unquote(parsed.username)
    if parsed.password:
        pw_proxy["password"] = urllib.parse.unquote(parsed.password)
    return pw_proxy


def resolve_chrome_executable() -> Optional[str]:
    candidates = [
        os.getenv("CHROME_EXECUTABLE_PATH", ""),
        "C:/Program Files/Google/Chrome/Application/chrome.exe",
        "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
        os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
    ]
    for cand in candidates:
        if cand and Path(cand).is_file():
            return str(Path(cand))
    return None


def load_local_config(config_path: Path = DEFAULT_CONFIG_PATH) -> Dict[str, Any]:
    if not config_path.exists():
        return {"profiles": {}}
    try:
        data = json.loads(config_path.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            return {"profiles": {}}
        if not isinstance(data.get("profiles"), dict):
            data["profiles"] = {}
        return data
    except Exception:
        return {"profiles": {}}


def save_local_config(data: Dict[str, Any], config_path: Path = DEFAULT_CONFIG_PATH) -> None:
    config_path.parent.mkdir(parents=True, exist_ok=True)
    config_path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def ensure_profile_entry(
    account_id: str,
    label: Optional[str] = None,
    platforms: Optional[List[str]] = None,
    proxy: Optional[str] = None,
    clear_proxy: bool = False,
    facebook_page_id: Optional[str] = None,
    config_path: Path = DEFAULT_CONFIG_PATH,
    persist: bool = True,
) -> Dict[str, Any]:
    acc = sanitize_account_id(account_id)
    cfg = load_local_config(config_path)
    profiles = cfg.setdefault("profiles", {})
    existing = profiles.get(acc) or {}

    prof_dir = Path(existing.get("user_data_dir") or (PROFILES_BASE_DIR / acc))
    prof_dir.mkdir(parents=True, exist_ok=True)

    next_proxy = existing.get("proxy")
    if clear_proxy:
        next_proxy = None
    elif proxy is not None and proxy.strip():
        next_proxy = normalize_proxy_url(proxy.strip())

    entry: Dict[str, Any] = {
        "account_id": acc,
        "label": (label.strip() if label and label.strip() else existing.get("label") or acc),
        "platforms": normalize_platforms(platforms if platforms is not None else existing.get("platforms")),
        "user_data_dir": str(prof_dir.resolve()),
        "proxy": next_proxy,
        "facebook_page_id": (
            facebook_page_id.strip()
            if facebook_page_id is not None
            else (existing.get("facebook_page_id") or "")
        ),
        "auth_status": existing.get("auth_status") if isinstance(existing.get("auth_status"), dict) else {},
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    profiles[acc] = entry
    if persist:
        save_local_config(cfg, config_path)
    return entry


def update_profile_auth_status(
    account_id: str,
    platform: str,
    logged_in: bool,
    needs_login: bool,
    reason: Optional[str] = None,
    config_path: Path = DEFAULT_CONFIG_PATH,
    in_memory_profile: Optional[Dict[str, Any]] = None,
    identity: Optional[str] = None,
    email: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Atualiza o estado de autenticacao (apenas booleanos, identificador publico, e-mail e timestamp,
    ZERO cookies/senhas/proxies) no arquivo local de perfis e opcionalmente no dicionario em memoria.
    """
    acc = sanitize_account_id(account_id)
    plat = (platform or "tiktok").strip().lower()
    status_entry: Dict[str, Any] = {
        "logged_in": bool(logged_in),
        "needs_login": bool(needs_login),
        "reason": str(reason) if reason else None,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }

    cfg = load_local_config(config_path)
    profiles = cfg.setdefault("profiles", {})

    # Keep the last known public handle and email across status refreshes.
    prev_identity = None
    prev_email = None
    for src in (profiles.get(acc), in_memory_profile):
        if isinstance(src, dict) and isinstance(src.get("auth_status"), dict):
            prev = src["auth_status"].get(plat)
            if isinstance(prev, dict):
                if prev.get("identity"):
                    prev_identity = prev["identity"]
                if prev.get("email"):
                    prev_email = prev["email"]
    if identity:
        status_entry["identity"] = str(identity)[:80]
    elif prev_identity and logged_in:
        status_entry["identity"] = prev_identity
    if email:
        status_entry["email"] = str(email).strip()[:120]
    elif prev_email and logged_in:
        status_entry["email"] = prev_email

    if acc in profiles and isinstance(profiles[acc], dict):
        auth_map = profiles[acc].get("auth_status")
        if not isinstance(auth_map, dict):
            auth_map = {}
        auth_map[plat] = status_entry
        profiles[acc]["auth_status"] = auth_map
        profiles[acc]["updated_at"] = status_entry["updated_at"]
        save_local_config(cfg, config_path)

    if isinstance(in_memory_profile, dict):
        mem_auth = in_memory_profile.get("auth_status")
        if not isinstance(mem_auth, dict):
            mem_auth = {}
        mem_auth[plat] = status_entry
        in_memory_profile["auth_status"] = mem_auth

    return status_entry


def get_configured_profiles(
    requested_accounts: Optional[List[str]] = None,
    config_path: Path = DEFAULT_CONFIG_PATH,
    auto_create_missing: bool = True,
) -> Dict[str, Dict[str, Any]]:
    cfg = load_local_config(config_path)
    stored = cfg.get("profiles") or {}
    result: Dict[str, Dict[str, Any]] = {}

    if requested_accounts:
        for raw_acc in requested_accounts:
            acc = sanitize_account_id(raw_acc)
            if acc in stored:
                entry = dict(stored[acc])
                Path(entry.get("user_data_dir") or (PROFILES_BASE_DIR / acc)).mkdir(parents=True, exist_ok=True)
                result[acc] = entry
            elif auto_create_missing:
                result[acc] = ensure_profile_entry(acc, config_path=config_path, persist=True)
        return result

    for acc_key, entry in stored.items():
        acc = sanitize_account_id(acc_key)
        e = dict(entry)
        e["account_id"] = acc
        e["platforms"] = normalize_platforms(e.get("platforms"))
        p_dir = Path(e.get("user_data_dir") or (PROFILES_BASE_DIR / acc))
        p_dir.mkdir(parents=True, exist_ok=True)
        e["user_data_dir"] = str(p_dir.resolve())
        result[acc] = e

    return result


def list_profiles_cli(config_path: Path = DEFAULT_CONFIG_PATH) -> int:
    profiles = get_configured_profiles(None, config_path=config_path)
    safe_list = []
    for acc_id, prof in profiles.items():
        p_dir = Path(prof.get("user_data_dir") or (PROFILES_BASE_DIR / acc_id))
        platforms = normalize_platforms(prof.get("platforms"))
        needs_login_platforms = [pl for pl in platforms if not check_profile_logged_in_fast(prof, pl)]
        safe_list.append({
            "account_id": acc_id,
            "label": prof.get("label") or acc_id,
            "platforms": platforms,
            "user_data_dir": str(p_dir),
            "profile_dir_exists": p_dir.exists(),
            "has_proxy": bool(prof.get("proxy")),
            "proxy_status": "[redacted: configurado]" if prof.get("proxy") else "direto (IP residencial)",
            "facebook_page_id": prof.get("facebook_page_id") or None,
            "needs_login": bool(needs_login_platforms),
            "needs_login_platforms": needs_login_platforms,
        })
    print(json.dumps({
        "ok": True,
        "count": len(safe_list),
        "config_file": str(config_path),
        "profiles": safe_list,
    }, indent=2, ensure_ascii=False))
    return 0


def is_logged_in_by_cookies(platform: str, cookies: List[Dict[str, Any]], current_url: str) -> bool:
    """
    Detecta se a sessao esta autenticada verificando APENAS os nomes dos cookies
    (sem jamais ler, armazenar ou imprimir o valor do cookie).
    """
    cookie_names = {
        str(c.get("name") or "")
        for c in (cookies or [])
        if isinstance(c, dict) and c.get("name")
    }
    url_lower = (current_url or "").lower()

    if platform == "tiktok":
        return bool({"sessionid", "sessionid_ss", "sid_tt"} & cookie_names)
    if platform == "instagram":
        return "sessionid" in cookie_names and "ds_user_id" in cookie_names
    if platform == "facebook":
        return "c_user" in cookie_names and "xs" in cookie_names
    if platform == "youtube":
        if "accounts.google.com" in url_lower or "servicelogin" in url_lower:
            return False
        return bool({"SAPISID", "LOGIN_INFO", "__Secure-3PAPISID", "SID"} & cookie_names)
    return False


def is_logged_in_by_dom(page: Any, platform: str, current_url: str) -> bool:
    """
    Detecta se a pagina aberta no navegador esta autenticada inspecionando elementos
    da interface logada, sem ler valores de cookies ou credenciais.
    """
    url_lower = (current_url or "").lower()
    try:
        if platform == "instagram":
            if "/accounts/login" in url_lower:
                return False
            loc = page.locator(
                'svg[aria-label="Nova publicação"], svg[aria-label="New post"], '
                'a[href*="/direct/"], svg[aria-label="Página inicial"], svg[aria-label="Home"]'
            )
            return loc.count() > 0
        if platform == "tiktok":
            if "/login" in url_lower:
                return False
            # Logged-out TikTok renders the same icons/inputs as logged-in, so the DOM proves nothing:
            # only the session cookie (checked in is_logged_in_by_cookies) counts, and the login page is left untouched.
            return False
        if platform == "facebook":
            if "/login" in url_lower or "checkpoint" in url_lower:
                return False
            loc = page.locator(
                '[aria-label*="Seu perfil" i], [aria-label*="Your profile" i], '
                '[aria-label*="Conta" i], [aria-label*="Account" i]'
            )
            return loc.count() > 0
        if platform == "youtube":
            if "accounts.google.com" in url_lower or "servicelogin" in url_lower:
                return False
            if "studio.youtube.com" not in url_lower:
                return False
            loc = page.locator("#create-icon, ytcp-button#create-icon, #avatar-btn, ytcp-navigation-drawer")
            return loc.count() > 0
    except Exception:
        return False
    return False


def detect_account_identity(page: Any, context: Any, platform: str) -> Optional[str]:
    """
    Best-effort: reads the PUBLIC handle/name of the account that is logged in on this profile
    (never cookies or tokens). Returns None when it cannot be determined. Each strategy is tried
    in order and failures are logged (no secrets) so a broken selector can be diagnosed.
    """

    def attempt(label: str, fn: Any) -> Optional[str]:
        try:
            value = fn()
            return str(value).strip() if value else None
        except Exception as err:
            print(f"[local-agent] identidade {platform}/{label} falhou: {str(err)[:120]}")
            return None

    def slug_from_url(url: str, pattern: str) -> Optional[str]:
        m = re.search(pattern, url or "")
        return m.group(1) if m else None

    strategies: List[Tuple[str, Any]] = []
    if platform == "instagram":
        def ig_api() -> Optional[str]:
            resp = context.request.get(
                "https://www.instagram.com/api/v1/accounts/current_user/?edit=true",
                headers={"X-IG-App-ID": "936619743392459"},
                timeout=15000,
            )
            user = (resp.json() or {}).get("user") or {} if resp.ok else {}
            return "@" + user["username"] if user.get("username") else None

        def ig_userinfo() -> Optional[str]:
            uid = next((c["value"] for c in context.cookies("https://www.instagram.com") if c.get("name") == "ds_user_id"), None)
            if not uid:
                return None
            resp = context.request.get(
                f"https://www.instagram.com/api/v1/users/{uid}/info/",
                headers={"X-IG-App-ID": "936619743392459"},
                timeout=15000,
            )
            user = (resp.json() or {}).get("user") or {} if resp.ok else {}
            return "@" + user["username"] if user.get("username") else None

        def ig_dom() -> Optional[str]:
            page.goto("https://www.instagram.com/", timeout=30000)
            page.wait_for_load_state("domcontentloaded")
            page.wait_for_timeout(2500)
            href = page.evaluate(
                r"""() => { const a = [...document.querySelectorAll('a[href^="/"]')]
                    .find(x => /^\/[A-Za-z0-9._]+\/$/.test(x.getAttribute('href')) &&
                        /perfil|profile/i.test((x.innerText || '') + (x.getAttribute('aria-label') || '')));
                    return a ? a.getAttribute('href') : null; }"""
            )
            slug = slug_from_url(href or "", r"^/([A-Za-z0-9._]+)/$")
            return "@" + slug if slug else None

        def ig_avatar_alt() -> Optional[str]:
            # Sidebar avatar alt text: "Foto do perfil de <user>" / "<user>'s profile picture".
            if "instagram.com" not in (page.url or ""):
                page.goto("https://www.instagram.com/", timeout=30000)
            page.wait_for_timeout(3000)
            alts = page.evaluate(
                "() => [...document.querySelectorAll('img[alt]')].map(i => i.alt).filter(a => /perfil de|profile picture/i.test(a))"
            )
            for alt in alts or []:
                m = re.search(r"perfil de\s+([A-Za-z0-9._]+)", alt, re.I) or re.search(r"([A-Za-z0-9._]+)['’]s profile picture", alt, re.I)
                if m:
                    return "@" + m.group(1)
            return None

        strategies = [("api", ig_api), ("userinfo", ig_userinfo), ("dom", ig_dom), ("avatar", ig_avatar_alt)]
    elif platform == "tiktok":
        def tt_state() -> Optional[str]:
            page.goto("https://www.tiktok.com/", timeout=30000)
            page.wait_for_load_state("domcontentloaded")
            uid = page.evaluate(
                """() => { try {
                    const d = JSON.parse(document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__').textContent);
                    const u = (d.__DEFAULT_SCOPE__['webapp.app-context'] || {}).user || {};
                    return u.uniqueId || null; } catch (e) { return null; } }"""
            )
            return "@" + uid if uid else None

        def tt_profile_redirect() -> Optional[str]:
            page.goto("https://www.tiktok.com/profile", timeout=30000)
            page.wait_for_load_state("domcontentloaded")
            page.wait_for_timeout(3000)
            slug = slug_from_url(page.url, r"tiktok\.com/@([A-Za-z0-9._]+)")
            return "@" + slug if slug else None

        def tt_nav() -> Optional[str]:
            page.goto("https://www.tiktok.com/", timeout=30000)
            page.wait_for_timeout(3000)
            href = page.evaluate(
                "() => { const a = document.querySelector('a[data-e2e=\"nav-profile\"], a[data-e2e=\"profile-icon\"]'); return a ? a.getAttribute('href') : null; }"
            )
            slug = slug_from_url(href or "", r"/@([A-Za-z0-9._]+)")
            return "@" + slug if slug else None

        def tt_avatar_link() -> Optional[str]:
            page.goto("https://www.tiktok.com/", timeout=30000)
            try:
                page.wait_for_selector('a[href^="/@"]', timeout=8000)
            except Exception:
                pass
            href = page.evaluate(
                r"""() => { const a = [...document.querySelectorAll('a[href^="/@"]')].find(x => /perfil|profile/i.test((x.innerText || '') + (x.getAttribute('aria-label') || '') + (x.getAttribute('data-e2e') || ''))); return a ? a.getAttribute('href') : null; }"""
            )
            slug = slug_from_url(href or "", r"/@([A-Za-z0-9._]+)")
            return "@" + slug if slug else None

        def tt_passport() -> Optional[str]:
            resp = context.request.get(
                "https://www.tiktok.com/passport/web/account/info/?aid=1459&app_language=pt-BR&device_platform=web_pc",
                timeout=15000,
            )
            data = (resp.json() or {}).get("data") or {} if resp.ok else {}
            handle = data.get("username") or data.get("unique_id")
            return "@" + handle if handle else None

        strategies = [("state", tt_state), ("profile", tt_profile_redirect), ("nav", tt_nav), ("link", tt_avatar_link), ("passport", tt_passport)]
    elif platform == "facebook":
        def fb_h1() -> Optional[str]:
            page.goto("https://www.facebook.com/me", timeout=30000)
            page.wait_for_load_state("domcontentloaded")
            page.wait_for_timeout(3500)
            name = page.evaluate("() => { const h = document.querySelector('h1'); return h ? h.innerText.trim() : null; }")
            bad = ("facebook", "notificações", "notificacoes", "notifications", "")
            return name if name and name.lower() not in bad else None

        def fb_title() -> Optional[str]:
            title = re.sub(r"^\(\d+\+?\)\s*", "", page.title() or "")
            title = re.sub(r"\s*[|\-–]\s*Facebook\s*$", "", title).strip()
            return title if title and title.lower() not in ("facebook", "notificações", "notifications") else None

        def fb_url() -> Optional[str]:
            slug = slug_from_url(page.url, r"facebook\.com/([A-Za-z0-9.]+)(?:[/?]|$)")
            if slug and slug.lower() not in ("me", "profile.php", "home.php", "login", "watch", "reel"):
                return slug
            return None

        strategies = [("h1", fb_h1), ("title", fb_title), ("url", fb_url)]
    elif platform == "youtube":
        def yt_studio() -> Optional[str]:
            if "studio.youtube.com" not in (page.url or ""):
                page.goto("https://studio.youtube.com/", timeout=30000)
                page.wait_for_load_state("domcontentloaded")
            page.wait_for_timeout(3000)
            return page.evaluate("() => { const e = document.querySelector('#entity-name'); return e ? e.innerText.trim() : null; }")

        strategies = [("studio", yt_studio)]

    for label, fn in strategies:
        name = attempt(label, fn)
        if name:
            return name
    try:
        print(f"[local-agent] identidade {platform}: nenhuma estrategia funcionou (url={(page.url or '')[:80]}, titulo={(page.title() or '')[:40]})")
    except Exception:
        print(f"[local-agent] identidade {platform}: nenhuma estrategia funcionou")
    return None


def _extract_email_from_gaia_binary(b64_data: str) -> Optional[str]:
    """
    Decodifica gaia_cookie.last_list_accounts_binary_data (protobuf em Base64)
    para extrair o e-mail Google mesmo quando account_info esta vazio (sessao desconectada).
    """
    if not b64_data or not isinstance(b64_data, str):
        return None
    try:
        raw = base64.b64decode(b64_data)
    except Exception:
        return None

    def _read_varint(buf: bytes, pos: int) -> Tuple[int, int]:
        val = 0
        shift = 0
        while pos < len(buf) and shift < 64:
            b = buf[pos]
            pos += 1
            val |= (b & 0x7F) << shift
            if not (b & 0x80):
                return val, pos
            shift += 7
        return val, pos

    def _iter_strings(buf: bytes, depth: int = 0) -> List[str]:
        if depth > 3:
            return []
        out: List[str] = []
        pos = 0
        n = len(buf)
        while pos < n:
            tag, pos = _read_varint(buf, pos)
            wire = tag & 0x07
            if wire == 0:
                _, pos = _read_varint(buf, pos)
            elif wire == 1:
                pos += 8
            elif wire == 2:
                length, pos = _read_varint(buf, pos)
                if length < 0 or pos + length > n:
                    break
                chunk = buf[pos : pos + length]
                pos += length
                try:
                    txt = chunk.decode("utf-8")
                    if "@" in txt and "." in txt and re.fullmatch(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", txt.strip()):
                        out.append(txt.strip())
                except Exception:
                    pass
                out.extend(_iter_strings(chunk, depth + 1))
            elif wire == 5:
                pos += 4
            else:
                break
        return out

    found = _iter_strings(raw)
    if found:
        return found[0][:120]
    try:
        m = re.search(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", raw.decode("latin-1", errors="ignore"))
        if m:
            return m.group(0)[:120]
    except Exception:
        pass
    return None


def read_chrome_profile_email(user_data_dir: Optional[Path]) -> Optional[str]:
    """
    Best-effort: le o e-mail da conta Google registrada no arquivo Preferences do perfil Chromium
    (sem abrir navegador e sem tocar em cookies ou senhas).
    """
    if not user_data_dir:
        return None
    prefs_path = Path(user_data_dir) / "Default" / "Preferences"
    if not prefs_path.is_file():
        return None
    try:
        data = json.loads(prefs_path.read_text(encoding="utf-8", errors="ignore"))
        if not isinstance(data, dict):
            return None
        acct_info = data.get("account_info")
        if isinstance(acct_info, list):
            for entry in acct_info:
                if isinstance(entry, dict):
                    em = str(entry.get("email") or "").strip()
                    if "@" in em and "." in em:
                        return em[:120]
        google_svc = (data.get("google") or {}).get("services") if isinstance(data.get("google"), dict) else None
        if isinstance(google_svc, dict):
            em = str(google_svc.get("username") or "").strip()
            if "@" in em and "." in em:
                return em[:120]
        signin_em = str((data.get("signin") or {}).get("allowed_username") or "").strip() if isinstance(data.get("signin"), dict) else ""
        if "@" in signin_em and "." in signin_em:
            return signin_em[:120]
        gaia_cookie = data.get("gaia_cookie")
        if isinstance(gaia_cookie, dict):
            gaia_em = _extract_email_from_gaia_binary(str(gaia_cookie.get("last_list_accounts_binary_data") or ""))
            if gaia_em:
                return gaia_em
    except Exception:
        return None
    return None


def is_chrome_google_session_signed_out(user_data_dir: Optional[Path]) -> bool:
    """
    Detecta de forma rapida (sem abrir navegador) se o proprio Chrome registrou que a sessao
    Google do perfil foi desconectada (fedcm_idp_signin idp-signin-status=false e account_info vazio).
    """
    if not user_data_dir:
        return False
    prefs_path = Path(user_data_dir) / "Default" / "Preferences"
    if not prefs_path.is_file():
        return False
    try:
        data = json.loads(prefs_path.read_text(encoding="utf-8", errors="ignore"))
        if not isinstance(data, dict):
            return False
        acct_info = data.get("account_info")
        if isinstance(acct_info, list) and len(acct_info) > 0:
            return False
        fedcm = (
            ((data.get("profile") or {}).get("content_settings") or {})
            .get("exceptions", {})
            .get("fedcm_idp_signin", {})
        )
        if not isinstance(fedcm, dict):
            return False
        for host_key, entry in fedcm.items():
            if "accounts.google.com" not in str(host_key).lower() or not isinstance(entry, dict):
                continue
            chosen = (entry.get("setting") or {}).get("chosen-objects") if isinstance(entry.get("setting"), dict) else None
            if isinstance(chosen, list):
                for obj in chosen:
                    if (
                        isinstance(obj, dict)
                        and "accounts.google.com" in str(obj.get("idp-origin") or "").lower()
                        and obj.get("idp-signin-status") is False
                    ):
                        return True
    except Exception:
        return False
    return False


def detect_account_email(
    page: Any,
    context: Any,
    platform: str,
    user_data_dir: Optional[Path] = None,
) -> Optional[str]:
    """
    Best-effort: le o e-mail associado a conta logada no perfil (nunca cookies ou senhas).
    Retorna None quando a plataforma nao expoe o e-mail.
    """
    try:
        if platform == "youtube":
            disk_email = read_chrome_profile_email(user_data_dir)
            if disk_email:
                return disk_email
            try:
                if "studio.youtube.com" in (page.url or ""):
                    avatar = page.locator("#avatar-btn, button#avatar-btn").first
                    if avatar.count() > 0:
                        avatar.click(timeout=3000)
                        page.wait_for_timeout(1200)
                        found = page.evaluate(
                            r"""() => {
                                const el = document.querySelector('#email, yt-formatted-string#email');
                                if (el && el.innerText && el.innerText.includes('@')) return el.innerText.trim();
                                const m = (document.body.innerText || '').match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
                                return m ? m[0] : null;
                            }"""
                        )
                        try:
                            page.keyboard.press("Escape")
                        except Exception:
                            pass
                        if found and "@" in str(found):
                            return str(found).strip()[:120]
            except Exception:
                pass
            return None

        if platform == "instagram":
            try:
                resp = context.request.get(
                    "https://www.instagram.com/api/v1/accounts/current_user/?edit=true",
                    headers={"X-IG-App-ID": "936619743392459"},
                    timeout=15000,
                )
                user = (resp.json() or {}).get("user") or {} if resp.ok else {}
                em = str(user.get("email") or "").strip()
                if "@" in em:
                    return em[:120]
            except Exception:
                pass
            return None

        if platform == "tiktok":
            try:
                resp = context.request.get(
                    "https://www.tiktok.com/passport/web/account/info/?aid=1459&app_language=pt-BR&device_platform=web_pc",
                    timeout=15000,
                )
                data = (resp.json() or {}).get("data") or {} if resp.ok else {}
                em = str(data.get("email") or "").strip()
                if "@" in em:
                    return em[:120]
            except Exception:
                pass
            return None

        if platform == "facebook":
            # Facebook nao expoe o e-mail na home sem navegar para Account Center; evita alterar o fluxo de login.
            return None
    except Exception:
        return None
    return None


def is_logged_in_session(page: Any, context: Any, platform: str) -> bool:
    """Combina deteccao por nome de cookie de sessao ou elemento DOM da pagina logada."""
    current_url = ""
    try:
        current_url = page.url or ""
    except Exception:
        pass
    try:
        cookies = context.cookies()
        if is_logged_in_by_cookies(platform, cookies, current_url):
            return True
    except Exception:
        pass
    return is_logged_in_by_dom(page, platform, current_url)


def has_session_cookie_names_in_sqlite(user_data_dir: Path, platform: str) -> bool:
    """
    Checagem rapida em disco no banco SQLite de Cookies do perfil Chromium:
    consulta SOMENTE a coluna 'name' (nunca le 'value' nem 'encrypted_value').
    """
    candidates = [
        user_data_dir / "Default" / "Network" / "Cookies",
        user_data_dir / "Default" / "Cookies",
    ]
    cookie_db = next((p for p in candidates if p.is_file()), None)
    if not cookie_db:
        return False

    domain_filters: Dict[str, Tuple[str, ...]] = {
        "tiktok": ("%tiktok.com%",),
        "instagram": ("%instagram.com%",),
        "facebook": ("%facebook.com%",),
        "youtube": ("%youtube.com%", "%google.com%"),
    }
    hosts = domain_filters.get(platform)
    if not hosts:
        return False

    try:
        db_uri = f"{cookie_db.resolve().as_uri()}?mode=ro"
        conn = sqlite3.connect(db_uri, uri=True, timeout=1.5)
        try:
            cur = conn.cursor()
            where_clauses = " OR ".join(["host_key LIKE ?" for _ in hosts])
            now_webkit_us = int((time.time() + 11644473600) * 1_000_000)
            try:
                cur.execute(
                    f"SELECT DISTINCT name FROM cookies WHERE ({where_clauses}) AND (expires_utc = 0 OR expires_utc > ?)",
                    (*hosts, now_webkit_us),
                )
            except sqlite3.OperationalError:
                cur.execute(f"SELECT DISTINCT name FROM cookies WHERE ({where_clauses})", hosts)
            names = {str(row[0]) for row in cur.fetchall() if row and row[0]}
        finally:
            conn.close()
    except Exception:
        return False

    if platform == "tiktok":
        return bool({"sessionid", "sessionid_ss", "sid_tt"} & names)
    if platform == "instagram":
        return "sessionid" in names and "ds_user_id" in names
    if platform == "facebook":
        return "c_user" in names and "xs" in names
    if platform == "youtube":
        return bool({"SAPISID", "LOGIN_INFO", "__Secure-3PAPISID", "SID"} & names)
    return False


def check_profile_logged_in_fast(profile: Dict[str, Any], platform: str) -> bool:
    """
    Checagem rapida (sem abrir navegador) para saber se o perfil ja esta logado na rede:
    1. Se auth_status[platform].needs_login == True (sessao caida detectada), retorna False.
    2. Se o SQLite do perfil contiver os nomes dos cookies de sessao da rede, retorna True.
    3. Se auth_status[platform].logged_in == True, retorna True.
    """
    plat = (platform or "").strip().lower()
    auth_map = profile.get("auth_status") if isinstance(profile.get("auth_status"), dict) else {}
    plat_auth = auth_map.get(plat) if isinstance(auth_map.get(plat), dict) else {}

    if plat_auth.get("needs_login") is True:
        return False

    acc_id = sanitize_account_id(str(profile.get("account_id") or "default"))
    user_data_dir = Path(profile.get("user_data_dir") or (PROFILES_BASE_DIR / acc_id))
    if plat == "youtube" and is_chrome_google_session_signed_out(user_data_dir):
        return False
    if has_session_cookie_names_in_sqlite(user_data_dir, plat):
        return True

    # TikTok: a stale logged_in flag (set by the old loose DOM check) must not override missing session cookies.
    if plat != "tiktok" and plat_auth.get("logged_in") is True:
        return True

    return False


def _consume_pending_console_keys() -> None:
    """Limpa teclas residuais no buffer do terminal antes de aguardar Enter."""
    if os.name == "nt":
        try:
            import msvcrt
            while msvcrt.kbhit():
                msvcrt.getwch()
        except Exception:
            pass


def _check_console_enter_pressed() -> bool:
    """Verifica sem bloquear se o usuario pressionou Enter no terminal para pular a conta."""
    if os.name == "nt":
        try:
            import msvcrt
            pressed = False
            while msvcrt.kbhit():
                ch = msvcrt.getwch()
                if ch in ("\r", "\n"):
                    pressed = True
            return pressed
        except Exception:
            return False
    else:
        try:
            import select
            if not sys.stdin or not sys.stdin.isatty():
                return False
            rlist, _, _ = select.select([sys.stdin], [], [], 0)
            if rlist:
                _ = sys.stdin.readline()
                return True
        except Exception:
            return False
    return False


def _wait_plain_chrome_login(
    executable_path: str,
    user_data_dir: Path,
    url: str,
    platform: str,
    account_id: str,
    pw_proxy: Optional[Dict[str, Any]],
    timeout_sec: int,
) -> Tuple[str, str]:
    """Opens a normal Chrome window on the persistent profile and waits for the session cookie names to show up
    in the profile's cookie DB (names only, never values). Returns (status, reason)."""
    import socket
    import subprocess

    # Chrome keeps its Cookies file locked while it runs, so the DB cannot be read live. A local debugging port
    # (loopback only) lets us read the cookie NAMES from the running browser without touching the page.
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        cdp_port = sock.getsockname()[1]

    args = [
        executable_path,
        f"--user-data-dir={user_data_dir}",
        f"--remote-debugging-port={cdp_port}",
        "--remote-debugging-address=127.0.0.1",
        "--disable-blink-features=AutomationControlled",
        "--no-first-run",
        "--no-default-browser-check",
        "--start-maximized",
        url,
    ]
    if pw_proxy and pw_proxy.get("server"):
        args.insert(1, f"--proxy-server={pw_proxy['server']}")
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0
    try:
        proc = subprocess.Popen(args, creationflags=creationflags)
    except Exception as err:
        return "error", f"chrome_nao_iniciou_{type(err).__name__}"

    def session_cookie_visible() -> bool:
        try:
            from playwright.sync_api import sync_playwright
            with sync_playwright() as pw:
                browser = pw.chromium.connect_over_cdp(f"http://127.0.0.1:{cdp_port}", timeout=5000)
                try:
                    cookies: List[Dict[str, Any]] = []
                    for ctx in browser.contexts:
                        cookies.extend(ctx.cookies())
                finally:
                    browser.close()  # only drops our connection; the user's window stays open
            return is_logged_in_by_cookies(platform, cookies, "")
        except Exception:
            return False

    def read_identity_over_cdp() -> Tuple[Optional[str], Optional[str]]:
        # Logged in now: borrow the open Chrome over CDP to read the public handle and email.
        try:
            from playwright.sync_api import sync_playwright
            with sync_playwright() as pw:
                browser = pw.chromium.connect_over_cdp(f"http://127.0.0.1:{cdp_port}", timeout=8000)
                try:
                    ctx = browser.contexts[0]
                    page = next((pg for pg in ctx.pages if not pg.is_closed()), None) or ctx.new_page()
                    ident = detect_account_identity(page, ctx, platform)
                    em = detect_account_email(page, ctx, platform, user_data_dir=user_data_dir)
                    return ident, em
                finally:
                    browser.close()
        except Exception as err:
            print(f"[local-agent] identidade {platform}/cdp falhou: {str(err)[:120]}")
            return None, None

    identity: Optional[str] = None
    email: Optional[str] = None
    status, reason = "timeout", f"timeout_{timeout_sec}s"
    start = time.time()
    last_cdp_check = 0.0
    try:
        while time.time() - start < timeout_sec:
            if _check_console_enter_pressed():
                status, reason = "skipped", "pulada_pelo_usuario_enter"
                break
            cdp_hit = False
            if time.time() - last_cdp_check >= 4.0:
                last_cdp_check = time.time()
                cdp_hit = session_cookie_visible()
            if cdp_hit or has_session_cookie_names_in_sqlite(user_data_dir, platform):
                print(f"[local-agent] Cookie de sessao de {platform.upper()} detectado para @{account_id}; fechando o Chrome.")
                time.sleep(4)  # let Chrome finish writing the session before it is closed
                identity, email = read_identity_over_cdp()
                status, reason = "logged_in_now", "login_concluido"
                break
            if proc.poll() is not None:
                # The window was closed by the user; one last look at the cookie DB before giving up.
                if has_session_cookie_names_in_sqlite(user_data_dir, platform):
                    status, reason = "logged_in_now", "login_concluido"
                else:
                    status, reason = "skipped", "janela_fechada_pelo_usuario"
                break
            time.sleep(2.0)
    finally:
        if proc.poll() is None:
            # Graceful close over CDP (Browser.close flushes the cookie DB); taskkill without /F cannot close
            # Chrome's windowless child processes, so it is only the last resort.
            try:
                from playwright.sync_api import sync_playwright
                with sync_playwright() as pw:
                    browser = pw.chromium.connect_over_cdp(f"http://127.0.0.1:{cdp_port}", timeout=5000)
                    try:
                        browser.new_browser_cdp_session().send("Browser.close")
                    except Exception:
                        pass
            except Exception:
                pass
            try:
                proc.wait(timeout=15)
            except Exception:
                try:
                    if os.name == "nt":
                        subprocess.run(
                            ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                            capture_output=True,
                            creationflags=creationflags,
                        )
                    else:
                        proc.kill()
                except Exception:
                    pass
    return status, reason, identity, email


def _login_single_profile_target(
    account_id: str,
    platform: str,
    timeout_sec: int = 600,
    config_path: Path = DEFAULT_CONFIG_PATH,
    force: bool = False,
    skip_immediately: bool = False,
    dry_run: bool = False,
    step_index: int = 1,
    total_steps: int = 1,
) -> Dict[str, Any]:
    """
    Executa a verificacao rapida e, se necessario, abre o navegador real no perfil persistente
    da conta para login manual do operador (CAPTCHA/2FA/SMS resolvidos pelo usuario).
    Assim que detecta sessao logada, fecha o navegador e retorna para seguir a proxima conta.
    """
    plat = (platform or "tiktok").strip().lower()
    if plat not in ALL_PLATFORMS:
        plat = "tiktok"

    profile = ensure_profile_entry(account_id, config_path=config_path, persist=True)
    acc = profile["account_id"]
    label = str(profile.get("label") or acc)
    user_data_dir = Path(profile["user_data_dir"])
    user_data_dir.mkdir(parents=True, exist_ok=True)
    pw_proxy = parse_playwright_proxy(profile.get("proxy"))
    has_proxy = bool(pw_proxy)
    target_url = PLATFORM_URLS.get(plat, {}).get("login") or "https://www.tiktok.com/login"

    # 1. Checagem rapida para pular contas que ja estao logadas (exceto quando --force)
    already_logged = check_profile_logged_in_fast(profile, plat)
    if already_logged and not force:
        print(
            f"[local-agent] [{step_index}/{total_steps}] Conta @{acc} ({label}) JÁ ESTÁ LOGADA "
            f"em {plat.upper()} (checagem rápida OK) — pulando abertura do navegador."
        )
        return {
            "account_id": acc,
            "label": label,
            "platform": plat,
            "status": "already_logged_in",
            "reason": "checagem_rapida_ja_logada",
            "has_proxy": has_proxy,
            "dry_run": dry_run,
        }

    # 2. Opcao --skip via linha de comando
    if skip_immediately:
        print(
            f"[local-agent] [{step_index}/{total_steps}] Conta @{acc} ({label}) em {plat.upper()} "
            f"PULADA por solicitação (--skip)."
        )
        return {
            "account_id": acc,
            "label": label,
            "platform": plat,
            "status": "skipped",
            "reason": "pulada_via_skip",
            "has_proxy": has_proxy,
            "dry_run": dry_run,
        }

    # 3. Modo Ensaio (--dry-run): valida o fluxo sequencial sem abrir navegador nem rede real
    if dry_run:
        motivo = "reabertura forçada (--force)" if (already_logged and force) else "precisa de login"
        print(
            f"[local-agent] [{step_index}/{total_steps}] [ENSAIO / --dry-run] Conta @{acc} ({label}) "
            f"em {plat.upper()} ({motivo}): abriria navegador real no perfil '{user_data_dir}' "
            f"em {target_url} | rota={'proxy local [redacted]' if has_proxy else 'IP residencial direto'} "
            f"| timeout={timeout_sec}s (sem abrir rede real)."
        )
        return {
            "account_id": acc,
            "label": label,
            "platform": plat,
            "status": "pending_dry_run",
            "reason": "ensaio_sem_abrir_rede_real",
            "target_url": target_url,
            "has_proxy": has_proxy,
            "dry_run": True,
        }

    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("[local-agent] ERRO: Playwright não instalado. Execute: pip install playwright", file=sys.stderr)
        return {
            "account_id": acc,
            "label": label,
            "platform": plat,
            "status": "error",
            "reason": "playwright_nao_instalado",
            "has_proxy": has_proxy,
            "dry_run": False,
        }

    print("=" * 72)
    print(f"[local-agent] LOGIN SEQUENCIAL ({step_index}/{total_steps}) — PERFIL PERSISTENTE")
    print(f"  Conta (account_id) : @{acc} ({label})")
    print(f"  Plataforma         : {plat.upper()} -> {target_url}")
    print(f"  Diretório do perfil: {user_data_dir}")
    print(f"  Rota de rede       : {'Proxy dedicado [redacted]' if has_proxy else 'IP residencial direto (sem proxy)'}")
    print(f"  Timeout da conta   : {timeout_sec}s ({max(1, round(timeout_sec / 60))} min)")
    print("  Instruções         : Faça o login na janela do Chrome (resolva CAPTCHA/2FA/SMS se solicitado).")
    print("                       Assim que a sessão logada for detectada, o navegador fechará sozinho.")
    print("                       Para PULAR esta conta agora, pressione [ENTER] neste terminal.")
    print("=" * 72)

    _consume_pending_console_keys()
    executable_path = resolve_chrome_executable()
    status = "pending"
    reason = "nao_concluido"

    if plat == "tiktok" and executable_path:
        # TikTok blocks the login of a Playwright-driven Chrome. Open a plain Chrome (no automation, no CDP)
        # on the same profile and only watch the cookie DB for a session cookie, like gflow does.
        status, reason, tt_identity, tt_email = _wait_plain_chrome_login(
            executable_path=executable_path,
            user_data_dir=user_data_dir,
            url=target_url,
            platform=plat,
            account_id=acc,
            pw_proxy=pw_proxy,
            timeout_sec=max(10, int(timeout_sec)),
        )
        update_profile_auth_status(
            account_id=acc,
            platform=plat,
            logged_in=(status == "logged_in_now"),
            needs_login=(status != "logged_in_now"),
            reason=None if status == "logged_in_now" else reason,
            config_path=config_path,
            in_memory_profile=profile,
            identity=tt_identity,
            email=tt_email,
        )
        if tt_identity or tt_email:
            print(f"[local-agent] Conta detectada em {plat.upper()}: {tt_identity or '-'} ({tt_email or 'sem email'})")
        return {
            "account_id": acc,
            "label": label,
            "platform": plat,
            "status": status,
            "reason": reason,
            "has_proxy": has_proxy,
            "dry_run": False,
        }

    with sync_playwright() as p:
        launch_kwargs: Dict[str, Any] = {
            "user_data_dir": str(user_data_dir),
            "headless": False,
            "no_viewport": True,
            "user_agent": DEFAULT_USER_AGENT,
            "args": [
                "--start-maximized",
                "--disable-blink-features=AutomationControlled",
                "--no-sandbox",
                "--no-first-run",
            ],
        }
        if executable_path:
            launch_kwargs["executable_path"] = executable_path
        if pw_proxy:
            launch_kwargs["proxy"] = pw_proxy

        context = p.chromium.launch_persistent_context(**launch_kwargs)
        page = context.pages[0] if context.pages else context.new_page()
        page.add_init_script("Object.defineProperty(navigator, 'webdriver', { get: () => undefined });")

        try:
            page.goto(target_url, timeout=45000)
            page.wait_for_load_state("domcontentloaded")
        except Exception as nav_err:
            print(f"[local-agent] Aviso ao carregar URL inicial ({plat.upper()}): {type(nav_err).__name__}")

        start_ts = time.time()
        first_check = True
        effective_timeout = max(10, int(timeout_sec))

        while time.time() - start_ts < effective_timeout:
            if _check_console_enter_pressed():
                status = "skipped"
                reason = "pulada_pelo_usuario_enter"
                print(f"[local-agent] Conta @{acc} ({plat.upper()}) PULADA pelo usuário (tecla Enter).")
                break

            try:
                if not context.pages or all(pg.is_closed() for pg in context.pages):
                    status = "skipped"
                    reason = "janela_fechada_pelo_usuario"
                    print(f"[local-agent] Janela fechada manualmente. Conta @{acc} ({plat.upper()}) marcada como pulada.")
                    break

                active_page = next((pg for pg in context.pages if not pg.is_closed()), page)
                if is_logged_in_session(active_page, context, plat):
                    try:
                        active_page.wait_for_timeout(1500)
                    except Exception:
                        time.sleep(1.5)
                    identity = detect_account_identity(active_page, context, plat)
                    email = detect_account_email(active_page, context, plat, user_data_dir=user_data_dir)
                    update_profile_auth_status(
                        account_id=acc,
                        platform=plat,
                        logged_in=True,
                        needs_login=False,
                        reason=None,
                        config_path=config_path,
                        in_memory_profile=profile,
                        identity=identity,
                        email=email,
                    )
                    if identity or email:
                        print(f"[local-agent] Conta detectada em {plat.upper()}: {identity or '-'} ({email or 'sem email'})")
                    if first_check and not force:
                        status = "already_logged_in"
                        reason = "sessao_ativa_confirmada"
                        print(
                            f"[local-agent] Conta @{acc} ({label}) já estava autenticada em {plat.upper()}! "
                            f"Fechando navegador e avançando..."
                        )
                    else:
                        status = "logged_in_now"
                        reason = "login_concluido"
                        print(
                            f"[local-agent] Login concluído com sucesso em {plat.upper()} para @{acc} ({label})! "
                            f"Fechando navegador e seguindo para a próxima conta..."
                        )
                    break
            except Exception:
                status = "skipped"
                reason = "navegador_encerrado"
                break

            first_check = False
            time.sleep(1.0)
        else:
            status = "timeout"
            reason = f"timeout_{effective_timeout}s"
            update_profile_auth_status(
                account_id=acc,
                platform=plat,
                logged_in=False,
                needs_login=True,
                reason=reason,
                config_path=config_path,
                in_memory_profile=profile,
            )
            print(
                f"[local-agent] Tempo esgotado ({effective_timeout}s) aguardando login de @{acc} em {plat.upper()}. "
                f"Fechando navegador e passando para a próxima conta..."
            )

        try:
            context.close()
        except Exception:
            pass

    if status in ("skipped", "timeout"):
        update_profile_auth_status(
            account_id=acc,
            platform=plat,
            logged_in=False,
            needs_login=True,
            reason=reason,
            config_path=config_path,
            in_memory_profile=profile,
        )

    return {
        "account_id": acc,
        "label": label,
        "platform": plat,
        "status": status,
        "reason": reason,
        "has_proxy": has_proxy,
        "dry_run": False,
    }


def open_profile_for_login(
    account_id: str,
    platform: str = "",
    timeout_sec: int = 600,
    config_path: Path = DEFAULT_CONFIG_PATH,
    force: bool = True,
    dry_run: bool = False,
) -> int:
    profile = ensure_profile_entry(account_id, config_path=config_path, persist=True)
    prof_platforms = normalize_platforms(profile.get("platforms"))
    plat = (platform or "").strip().lower()
    if plat not in ALL_PLATFORMS:
        plat = prof_platforms[0] if prof_platforms else "tiktok"

    outcome = _login_single_profile_target(
        account_id=profile["account_id"],
        platform=plat,
        timeout_sec=timeout_sec,
        config_path=config_path,
        force=force,
        skip_immediately=False,
        dry_run=dry_run,
        step_index=1,
        total_steps=1,
    )
    login_detected = outcome.get("status") in ("logged_in_now", "already_logged_in")
    print(json.dumps({
        "ok": outcome.get("status") != "error",
        "action": "open_profile_login",
        "account_id": profile["account_id"],
        "label": profile.get("label"),
        "platform": plat,
        "status": outcome.get("status"),
        "login_detected": login_detected,
        "user_data_dir": str(profile.get("user_data_dir")),
        "has_proxy": bool(profile.get("proxy")),
        "dry_run": dry_run,
    }, ensure_ascii=False))
    return 0 if outcome.get("status") != "error" else 1


def _parse_skip_targets(raw_skip: Optional[str]) -> Tuple[bool, Set[str]]:
    if not raw_skip:
        return False, set()
    val = raw_skip.strip()
    if val in ("__ALL__", "*", "all", "todos", "todas"):
        return True, set()
    items = {
        part.strip().lower().lstrip("@")
        for part in val.split(",")
        if part.strip()
    }
    return False, items


def is_remote_account_residential(item: Dict[str, Any]) -> bool:
    """Verifica se a conta retornada pelo DarkTube esta com modo de publicacao Residencial."""
    if not isinstance(item, dict):
        return False
    if item.get("is_residential") is True:
        return True
    raw_mode = str(
        item.get("publish_mode")
        or item.get("publishMode")
        or item.get("raw_publish_mode")
        or ""
    ).strip().lower()
    return raw_mode in ("residential", "residencial", "extension", "local_agent")


def fetch_remote_accounts(
    base_url: str,
    token: str,
    mock_accounts_json: str = "",
) -> List[Dict[str, Any]]:
    """
    Busca as contas conectadas do usuario em GET /api/social/agent/accounts usando o mesmo
    token e base_url do heartbeat/next (ou carrega resposta simulada em modo --dry-run/teste sem rede real).
    Nunca recebe nem imprime cookies, tokens ou proxies.
    """
    mock_src = (mock_accounts_json or "").strip()
    if mock_src:
        candidate_file = Path(mock_src)
        if candidate_file.is_file():
            raw_text = candidate_file.read_text(encoding="utf-8")
        else:
            raw_text = mock_src
        parsed = json.loads(raw_text)
        if isinstance(parsed, dict) and isinstance(parsed.get("accounts"), list):
            return [a for a in parsed["accounts"] if isinstance(a, dict)]
        if isinstance(parsed, list):
            return [a for a in parsed if isinstance(a, dict)]
        return []

    if not token:
        raise RuntimeError(
            "Variável de ambiente do token do DarkTube não definida. "
            "Configure DARKTUBE_TOKEN (ou informe --token-env) para sincronizar contas."
        )

    resp = api_request(base_url, token, "/api/social/agent/accounts", method="GET")
    accounts = resp.get("accounts")
    if isinstance(accounts, list):
        return [a for a in accounts if isinstance(a, dict)]
    return []


def find_missing_remote_accounts(
    remote_accounts: List[Dict[str, Any]],
    config_path: Path = DEFAULT_CONFIG_PATH,
    only_residential: bool = False,
    requested_accounts: Optional[List[str]] = None,
    platform_filter: str = "",
) -> List[str]:
    """
    Retorna lista descritiva das contas remotas elegiveis que ainda nao possuem perfil local
    em local_agent_profiles.json.
    """
    cfg = load_local_config(config_path)
    existing_profiles = cfg.get("profiles") or {}
    existing_ids = {sanitize_account_id(k) for k in existing_profiles.keys()}
    plat_filter = (platform_filter or "").strip().lower()

    missing: List[str] = []
    seen_ids: Set[str] = set()
    for item in remote_accounts:
        if not isinstance(item, dict):
            continue
        acc_id = sanitize_account_id(str(item.get("account_id") or item.get("id") or "default"))
        plat = str(item.get("platform") or "").strip().lower()
        label = str(item.get("label") or item.get("name") or acc_id).strip() or acc_id
        if plat not in ALL_PLATFORMS:
            continue
        if item.get("connected") is False:
            continue
        if plat_filter and plat != plat_filter:
            continue
        if requested_accounts and acc_id not in requested_accounts:
            continue
        if only_residential and not is_remote_account_residential(item):
            continue
        if acc_id not in existing_ids and acc_id not in seen_ids:
            seen_ids.add(acc_id)
            missing.append(f"@{acc_id} ({plat.upper()} · {label})")
    return missing


def sync_accounts_from_darktube(
    base_url: str,
    token: str,
    config_path: Path = DEFAULT_CONFIG_PATH,
    only_residential: bool = False,
    requested_accounts: Optional[List[str]] = None,
    platform_filter: str = "",
    dry_run: bool = False,
    mock_accounts_json: str = "",
    print_json_result: bool = True,
) -> Dict[str, Any]:
    """
    Sincroniza contas conectadas do DarkTube (/api/social/agent/accounts) para local_agent_profiles.json:
    - Cria os perfis que faltam com o mesmo account_id, rotulo e plataformas.
    - Nao apaga perfis existentes nem sobrescreve proxy ja configurado.
    - Com --only-residential, contas cujo modo resolvido seja VPS nao ganham perfil local (sao ignoradas).
    - Imprime resumo em pt-BR: Criadas, Ja existentes, Ignoradas.
    """
    remote_accounts = fetch_remote_accounts(
        base_url=base_url,
        token=token,
        mock_accounts_json=mock_accounts_json,
    )

    cfg = load_local_config(config_path)
    existing_profiles: Dict[str, Any] = cfg.get("profiles") or {}
    initial_existing_ids: Set[str] = {sanitize_account_id(k) for k in existing_profiles.keys()}

    plat_filter = (platform_filter or "").strip().lower()
    criadas: List[str] = []
    ja_existentes: List[str] = []
    ignoradas: List[str] = []

    eligible_by_acc: Dict[str, Dict[str, Any]] = {}

    for item in remote_accounts:
        if not isinstance(item, dict):
            continue
        raw_acc = str(item.get("account_id") or item.get("id") or "default").strip()
        acc_id = sanitize_account_id(raw_acc)
        plat = str(item.get("platform") or "").strip().lower()
        label = str(item.get("label") or item.get("name") or acc_id).strip() or acc_id
        is_default = bool(item.get("is_default") or item.get("isDefault") or acc_id == "default")
        is_res = is_remote_account_residential(item)
        mode_label = "Residencial" if is_res else "VPS"

        if plat not in ALL_PLATFORMS:
            ignoradas.append(f"@{acc_id} ({plat.upper() or 'DESCONHECIDA'} · {label} [plataforma não suportada])")
            continue
        if item.get("connected") is False:
            ignoradas.append(f"@{acc_id} ({plat.upper()} · {label} [conta desconectada])")
            continue
        if plat_filter and plat != plat_filter:
            ignoradas.append(f"@{acc_id} ({plat.upper()} · {label} [fora do filtro --platform {plat_filter}])")
            continue
        if requested_accounts and acc_id not in requested_accounts:
            ignoradas.append(f"@{acc_id} ({plat.upper()} · {label} [fora do filtro --accounts])")
            continue
        if only_residential and not is_res:
            ignoradas.append(f"@{acc_id} ({plat.upper()} · {label} [modo VPS ignorado por --only-residential])")
            continue

        if acc_id not in eligible_by_acc:
            eligible_by_acc[acc_id] = {
                "account_id": acc_id,
                "label": label,
                "platforms": [plat],
                "is_default": is_default,
                "publish_mode": mode_label,
            }
        else:
            if plat not in eligible_by_acc[acc_id]["platforms"]:
                eligible_by_acc[acc_id]["platforms"].append(plat)
            if eligible_by_acc[acc_id]["label"] == acc_id and label != acc_id:
                eligible_by_acc[acc_id]["label"] = label

    for acc_id, info in eligible_by_acc.items():
        if acc_id in initial_existing_ids:
            # Perfil ja existe localmente: preserva proxy, user_data_dir, auth_status e rotulo existentes
            existing_entry = existing_profiles.get(acc_id) or {}
            existing_label = str(existing_entry.get("label") or info["label"] or acc_id)
            existing_plats = normalize_platforms(existing_entry.get("platforms"))
            plat_str = ",".join(p.upper() for p in info["platforms"])
            ja_existentes.append(f"@{acc_id} ({plat_str} · {existing_label})")
            # Se a mesma account_id ganhou uma rede nova no painel, adiciona a rede sem tocar no proxy nem apagar nada
            missing_plats = [p for p in info["platforms"] if p not in existing_plats]
            if missing_plats:
                merged_plats = existing_plats + missing_plats
                ensure_profile_entry(
                    account_id=acc_id,
                    label=existing_label,
                    platforms=merged_plats,
                    config_path=config_path,
                    persist=True,
                )
        else:
            ensure_profile_entry(
                account_id=acc_id,
                label=info["label"],
                platforms=info["platforms"],
                config_path=config_path,
                persist=True,
            )
            plat_str = ",".join(p.upper() for p in info["platforms"])
            criadas.append(f"@{acc_id} ({plat_str} · {info['label']})")

    print("=" * 72)
    print(
        f"[local-agent] RESUMO DA SINCRONIZAÇÃO DE CONTAS (--sync-accounts) | "
        f"apenas_residencial={'SIM' if only_residential else 'NÃO'} | "
        f"modo={'ENSAIO (--dry-run)' if dry_run else 'PADRÃO'}"
    )
    print(f"  - Criadas       ({len(criadas)}): {', '.join(criadas) if criadas else 'nenhuma'}")
    print(f"  - Já existentes ({len(ja_existentes)}): {', '.join(ja_existentes) if ja_existentes else 'nenhuma'}")
    print(f"  - Ignoradas     ({len(ignoradas)}): {', '.join(ignoradas) if ignoradas else 'nenhuma'}")
    print("=" * 72)

    summary = {
        "ok": True,
        "action": "sync_accounts",
        "dry_run": dry_run,
        "only_residential": only_residential,
        "config_file": str(config_path),
        "criadas": criadas,
        "ja_existentes": ja_existentes,
        "ignoradas": ignoradas,
        "counts": {
            "criadas": len(criadas),
            "ja_existentes": len(ja_existentes),
            "ignoradas": len(ignoradas),
        },
    }
    if print_json_result:
        print(json.dumps(summary, ensure_ascii=False, indent=2))
    return summary


def login_all_profiles(
    requested_accounts: Optional[List[str]] = None,
    platform_filter: str = "",
    timeout_sec: int = 600,
    force: bool = False,
    raw_skip: str = "",
    dry_run: bool = False,
    config_path: Path = DEFAULT_CONFIG_PATH,
    sync: bool = False,
    only_residential: bool = False,
    base_url: str = "https://darktube.fjt-solutions.com",
    token: str = "",
    mock_accounts_json: str = "",
) -> int:
    """
    Percorre sequencialmente os perfis de local_agent_profiles.json (respeitando --accounts e --platform),
    oferecendo ou executando a sincronizacao com o DarkTube antes (--sync ou pergunta interativa quando
    houver contas no DarkTube sem perfil local), pula contas que ja estao logadas (a menos que --force
    seja usado), abre uma janela por vez para login e imprime resumo detalhado em pt-BR ao final.
    """
    sync_summary: Optional[Dict[str, Any]] = None
    did_sync = False

    if sync:
        try:
            sync_summary = sync_accounts_from_darktube(
                base_url=base_url,
                token=token,
                config_path=config_path,
                only_residential=only_residential,
                requested_accounts=requested_accounts,
                platform_filter=platform_filter,
                dry_run=dry_run,
                mock_accounts_json=mock_accounts_json,
                print_json_result=False,
            )
            did_sync = True
        except Exception as sync_err:
            print(f"[local-agent] ERRO ao sincronizar contas com o DarkTube (--sync): {sync_err}", file=sys.stderr)
            return 1
    elif token or (mock_accounts_json and mock_accounts_json.strip()):
        try:
            remote_accounts = fetch_remote_accounts(
                base_url=base_url,
                token=token,
                mock_accounts_json=mock_accounts_json,
            )
            missing_remote = find_missing_remote_accounts(
                remote_accounts=remote_accounts,
                config_path=config_path,
                only_residential=only_residential,
                requested_accounts=requested_accounts,
                platform_filter=platform_filter,
            )
            if missing_remote:
                print(
                    f"[local-agent] Detectada(s) {len(missing_remote)} conta(s) conectada(s) no DarkTube "
                    f"ainda sem perfil local: {', '.join(missing_remote)}"
                )
                if sys.stdin and sys.stdin.isatty() and not dry_run:
                    try:
                        ans = input(
                            "[local-agent] Deseja sincronizar e criar esses perfis locais agora antes do login? [S/n]: "
                        ).strip().lower()
                    except EOFError:
                        ans = "n"
                    if ans in ("", "s", "sim", "y", "yes"):
                        sync_summary = sync_accounts_from_darktube(
                            base_url=base_url,
                            token=token,
                            config_path=config_path,
                            only_residential=only_residential,
                            requested_accounts=requested_accounts,
                            platform_filter=platform_filter,
                            dry_run=dry_run,
                            mock_accounts_json=mock_accounts_json,
                            print_json_result=False,
                        )
                        did_sync = True
                else:
                    print(
                        "[local-agent] Dica: use 'python scripts/social-uploader/local_social_agent.py --login-all --sync' "
                        "para sincronizar automaticamente antes do login."
                    )
        except Exception as probe_err:
            print(f"[local-agent] Aviso ao verificar contas remotas antes do login: {probe_err}", file=sys.stderr)

    profiles = get_configured_profiles(
        requested_accounts if requested_accounts else None,
        config_path=config_path,
        auto_create_missing=not (did_sync or only_residential),
    )
    if not profiles:
        print(
            "[local-agent] Nenhum perfil local encontrado em local_agent_profiles.json. "
            "Use '--login-all --sync' (ou '--sync-accounts') para puxar as contas do DarkTube, "
            "ou cadastre manualmente com --add-profile <conta> --platforms <rede>.",
            file=sys.stderr,
        )
        return 1

    plat_filter = (platform_filter or "").strip().lower()
    if plat_filter and plat_filter not in ALL_PLATFORMS:
        print(f"[local-agent] ERRO: plataforma inválida '{plat_filter}'. Use: {', '.join(ALL_PLATFORMS)}.", file=sys.stderr)
        return 1

    skip_all, skip_set = _parse_skip_targets(raw_skip)

    targets: List[Tuple[str, Dict[str, Any], str]] = []
    for acc_id, prof in profiles.items():
        prof_platforms = normalize_platforms(prof.get("platforms"))
        if plat_filter:
            if plat_filter in prof_platforms or (requested_accounts and acc_id in requested_accounts):
                targets.append((acc_id, prof, plat_filter))
        else:
            for plat in prof_platforms:
                targets.append((acc_id, prof, plat))

    if not targets:
        print(
            f"[local-agent] Nenhuma conta encontrada para o filtro informado "
            f"(contas={requested_accounts or 'todas'}, plataforma={plat_filter or 'todas'})."
        )
        return 0

    print("=" * 72)
    print(
        f"[local-agent] INICIANDO LOGIN SEQUENCIAL (--login-all) | "
        f"total={len(targets)} conta(s)/rede(s) | force={'SIM' if force else 'NÃO'} | "
        f"sync={'SIM' if did_sync else 'NÃO'} | "
        f"modo={'ENSAIO (--dry-run)' if dry_run else 'NAVEGADOR REAL'}"
    )
    print("=" * 72)

    logadas_agora: List[str] = []
    ja_logadas: List[str] = []
    puladas_timeout: List[str] = []
    pendentes: List[str] = []

    total = len(targets)
    for idx, (acc_id, prof, plat) in enumerate(targets, start=1):
        label = str(prof.get("label") or acc_id)
        tag = f"@{acc_id} ({plat.upper()} · {label})"
        should_skip = (
            skip_all
            or acc_id.lower() in skip_set
            or f"{plat}:{acc_id}".lower() in skip_set
        )

        res = _login_single_profile_target(
            account_id=acc_id,
            platform=plat,
            timeout_sec=timeout_sec,
            config_path=config_path,
            force=force,
            skip_immediately=should_skip,
            dry_run=dry_run,
            step_index=idx,
            total_steps=total,
        )
        st = res.get("status")
        reason = res.get("reason") or ""

        if st == "logged_in_now":
            logadas_agora.append(tag)
        elif st == "already_logged_in":
            ja_logadas.append(tag)
        elif st in ("skipped", "timeout"):
            motivo_pt = "timeout" if st == "timeout" else "pulada"
            puladas_timeout.append(f"{tag} [{motivo_pt}]")
            pendentes.append(tag)
        else:
            # pending_dry_run ou erro
            if reason == "pulada_via_skip":
                puladas_timeout.append(f"{tag} [pulada]")
            pendentes.append(tag)

    print("\n" + "=" * 72)
    print("[local-agent] RESUMO DO LOGIN SEQUENCIAL (--login-all)")
    print(f"  - Logadas agora   ({len(logadas_agora)}): {', '.join(logadas_agora) if logadas_agora else 'nenhuma'}")
    print(f"  - Já logadas      ({len(ja_logadas)}): {', '.join(ja_logadas) if ja_logadas else 'nenhuma'}")
    print(f"  - Puladas/Timeout ({len(puladas_timeout)}): {', '.join(puladas_timeout) if puladas_timeout else 'nenhuma'}")
    print(f"  - Pendentes       ({len(pendentes)}): {', '.join(pendentes) if pendentes else 'nenhuma'}")
    print("=" * 72)

    out_payload: Dict[str, Any] = {
        "ok": True,
        "action": "login_all",
        "dry_run": dry_run,
        "force": force,
        "synced": did_sync,
        "total": total,
        "logadas_agora": logadas_agora,
        "ja_logadas": ja_logadas,
        "puladas_timeout": puladas_timeout,
        "pendentes": pendentes,
    }
    if sync_summary is not None:
        out_payload["sync"] = {
            "criadas": sync_summary.get("criadas", []),
            "ja_existentes": sync_summary.get("ja_existentes", []),
            "ignoradas": sync_summary.get("ignoradas", []),
            "counts": sync_summary.get("counts", {}),
        }
    print(json.dumps(out_payload, ensure_ascii=False, indent=2))
    return 0


def load_saved_token(token_path: Path = TOKEN_FILE_PATH) -> str:
    try:
        data = json.loads(token_path.read_text(encoding="utf-8"))
        return str(data.get("token") or "").strip()
    except Exception:
        return ""


def save_token(token: str, token_path: Path = TOKEN_FILE_PATH) -> None:
    token_path.parent.mkdir(parents=True, exist_ok=True)
    token_path.write_text(json.dumps({"token": token}), encoding="utf-8")
    try:
        os.chmod(token_path, 0o600)
    except OSError:
        pass


def resolve_token(env_name: str) -> str:
    """Variavel de ambiente tem prioridade; senao usa o token guardado pelo --setup (arquivo fora do git)."""
    return os.getenv(env_name, "").strip() or load_saved_token()


def exchange_pair_code(base_url: str, code: str, timeout: int = 25) -> str:
    """Troca o codigo de uso unico gerado no painel por um token proprio do agente (rota publica, sem Bearer)."""
    url = base_url.rstrip("/") + "/api/social/agent/pair/exchange"
    req = urllib.request.Request(
        url,
        data=json.dumps({"code": code}).encode("utf-8"),
        headers={"Content-Type": "application/json", "User-Agent": f"DarkTube-LocalSocialAgent/{AGENT_VERSION}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            parsed = json.loads(resp.read().decode("utf-8", errors="replace") or "{}")
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace") if err.fp else ""
        try:
            msg = json.loads(raw).get("error") or raw[:200]
        except Exception:
            msg = raw[:200] or f"HTTP {err.code}"
        raise RuntimeError(msg)
    token = str(parsed.get("token") or "").strip()
    if not parsed.get("success") or not token:
        raise RuntimeError(parsed.get("error") or "Resposta de pareamento sem token.")
    return token


def setup_flow(
    base_url: str,
    token_env: str,
    pair_code: str,
    force: bool,
    config_path: Path,
    only_residential: bool,
    login_timeout: int,
    dry_run: bool,
    mock_accounts_json: str = "",
) -> int:
    """Fluxo unico para o usuario: parear (1x) -> sincronizar contas -> abrir os logins pendentes em sequencia."""
    token = resolve_token(token_env)
    if token and not pair_code and not force:
        print("[local-agent] Agente ja pareado com o DarkTube. Use --setup --force para parear de novo.")
    else:
        code = pair_code.strip()
        if not code:
            print("[local-agent] No painel Social do DarkTube, clique em 'Parear agente local' e digite o codigo exibido.")
            code = input("Codigo de pareamento: ").strip()
        try:
            token = exchange_pair_code(base_url, code)
        except Exception as err:
            print(f"[local-agent] ERRO ao parear: {err}", file=sys.stderr)
            return 1
        save_token(token)
        print("[local-agent] Pareado com sucesso. O token ficou guardado so neste computador.")

    try:
        sync_accounts_from_darktube(
            base_url=base_url,
            token=token,
            config_path=config_path,
            only_residential=only_residential,
            dry_run=dry_run,
            mock_accounts_json=mock_accounts_json,
            print_json_result=False,
        )
    except Exception as err:
        print(f"[local-agent] ERRO ao sincronizar contas: {err}", file=sys.stderr)
        return 1

    code = login_all_profiles(
        requested_accounts=None,
        platform_filter="",
        timeout_sec=login_timeout,
        force=False,
        raw_skip="",
        dry_run=dry_run,
        config_path=config_path,
        sync=False,
        only_residential=only_residential,
        base_url=base_url,
        token=token,
        mock_accounts_json=mock_accounts_json,
    )
    if not dry_run and start_worker_detached():
        print("[local-agent] Agente ligado em segundo plano. Agora e so usar o painel do DarkTube.")
    return code


AGENT_LOG_PATH = SESSIONS_DIR / "agent.log"
AGENT_LOCK_PATH = SESSIONS_DIR / "agent.lock"
PROTOCOL_NAME = "darktube"
AUTOSTART_VALUE_NAME = "DarkTubeAgent"
TRUSTED_BASE_URLS = ("https://darktube.fjt-solutions.com",)
_lock_handle: Any = None


def _gui_python() -> str:
    """pythonw.exe (sem janela de console) quando existir; senao o proprio interpretador."""
    exe = Path(sys.executable)
    candidate = exe.with_name("pythonw.exe")
    return str(candidate if candidate.exists() else exe)


def acquire_single_instance_lock() -> bool:
    """Garante um unico worker por PC (lock de arquivo mantido ate o processo terminar)."""
    global _lock_handle
    AGENT_LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    handle = open(AGENT_LOCK_PATH, "a+")
    try:
        if os.name == "nt":
            import msvcrt

            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        return False
    _lock_handle = handle
    return True


def start_worker_detached() -> bool:
    """Sobe o worker em segundo plano (sem janela). Se ja houver um rodando, o lock dele faz o novo sair sozinho."""
    cmd = [_gui_python(), str(Path(__file__).resolve()), "--log-file", str(AGENT_LOG_PATH)]
    kwargs: Dict[str, Any] = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
    if os.name == "nt":
        # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW
        kwargs["creationflags"] = 0x00000008 | 0x00000200 | 0x08000000
    else:
        kwargs["start_new_session"] = True
    try:
        subprocess.Popen(cmd, **kwargs)
        return True
    except OSError as err:
        print(f"[local-agent] Nao consegui iniciar o agente em segundo plano: {err}", file=sys.stderr)
        return False


def install_windows_integration(uninstall: bool = False) -> int:
    """Registra (no usuario atual, sem admin) o protocolo darktube:// e a inicializacao junto com o Windows."""
    if os.name != "nt":
        print("[local-agent] --install so e necessario no Windows. Em outros sistemas rode o agente pelo seu gerenciador de servicos.")
        return 1
    import winreg

    script = str(Path(__file__).resolve())
    py = _gui_python()
    proto_key = rf"Software\Classes\{PROTOCOL_NAME}"
    run_key = r"Software\Microsoft\Windows\CurrentVersion\Run"

    if uninstall:
        for sub in (rf"{proto_key}\shell\open\command", rf"{proto_key}\shell\open", rf"{proto_key}\shell", proto_key):
            try:
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, sub)
            except OSError:
                pass
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, run_key, 0, winreg.KEY_SET_VALUE) as k:
                winreg.DeleteValue(k, AUTOSTART_VALUE_NAME)
        except OSError:
            pass
        print("[local-agent] Integracao com o Windows removida (protocolo darktube:// e inicio automatico).")
        return 0

    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, proto_key) as k:
        winreg.SetValueEx(k, "", 0, winreg.REG_SZ, "URL:DarkTube Agente Local")
        winreg.SetValueEx(k, "URL Protocol", 0, winreg.REG_SZ, "")
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, rf"{proto_key}\shell\open\command") as k:
        winreg.SetValueEx(k, "", 0, winreg.REG_SZ, f'"{py}" "{script}" --handle-url "%1" --log-file "{AGENT_LOG_PATH}"')
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, run_key) as k:
        winreg.SetValueEx(k, AUTOSTART_VALUE_NAME, 0, winreg.REG_SZ, f'"{py}" "{script}" --log-file "{AGENT_LOG_PATH}"')
    print("[local-agent] Instalado: o agente inicia com o Windows e o botao 'Abrir no agente' do painel funciona.")
    print(f"[local-agent] Log do agente: {AGENT_LOG_PATH}")
    return 0


def parse_pair_url(raw_url: str) -> Tuple[str, str]:
    """darktube://parear?code=XXXX-XXXX&base=https://... -> (code, base_url). Recusa servidores nao confiaveis."""
    parsed = urllib.parse.urlparse(raw_url)
    if parsed.scheme.lower() != PROTOCOL_NAME or (parsed.netloc or parsed.path.strip("/")).lower() != "parear":
        raise ValueError("Link de pareamento invalido.")
    query = urllib.parse.parse_qs(parsed.query)
    code = (query.get("code") or [""])[0].strip()
    base = ((query.get("base") or [""])[0] or TRUSTED_BASE_URLS[0]).strip().rstrip("/")
    host = urllib.parse.urlparse(base).hostname or ""
    trusted = base in TRUSTED_BASE_URLS or host in ("localhost", "127.0.0.1")
    if not trusted:
        raise ValueError(f"Servidor nao confiavel no link de pareamento: {host or base}")
    if not code:
        raise ValueError("Link sem codigo de pareamento.")
    return code, base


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
                "Token DarkTube expirado ou invalido (HTTP 401). Rode --setup --force para parear de novo (ou atualize a variavel de ambiente de --token-env)."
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


def compute_file_sha256(file_path: Path) -> str:
    h = hashlib.sha256()
    with open(file_path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def normalize_media_key(video_url: str) -> str:
    raw = (video_url or "").strip().split("?")[0].replace("\\", "/")
    if not raw:
        return ""
    base = raw.rsplit("/", 1)[-1]
    base = re.sub(r"_\d{10,13}(?=\.[a-z0-9]+$)", "", base, flags=re.I)
    return base.lower()


def load_published_ledger() -> List[Dict[str, Any]]:
    if not PUBLISHED_LEDGER_PATH.exists():
        return []
    try:
        data = json.loads(PUBLISHED_LEDGER_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except Exception:
        return []


def record_published_ledger(
    platform: str,
    account_id: str,
    video_url: str,
    title: str,
    job_id: str,
    sha256: Optional[str] = None,
) -> None:
    entries = load_published_ledger()
    entries.append({
        "platform": platform.lower(),
        "account_id": sanitize_account_id(account_id),
        "media_key": normalize_media_key(video_url),
        "video_url": video_url,
        "title": (title or "").strip().lower(),
        "sha256": sha256 or "",
        "job_id": job_id,
        "published_at": datetime.now(timezone.utc).isoformat(),
    })
    PUBLISHED_LEDGER_PATH.parent.mkdir(parents=True, exist_ok=True)
    PUBLISHED_LEDGER_PATH.write_text(json.dumps(entries[-1000:], indent=2, ensure_ascii=False), encoding="utf-8")


def check_duplicate_publish_guard(
    platform: str,
    account_id: str,
    video_url: str,
    title: str,
    video_file: Path,
    allow_duplicate: bool = False,
) -> Optional[str]:
    if allow_duplicate:
        return None
    plat = platform.lower()
    acc = sanitize_account_id(account_id)
    media_key = normalize_media_key(video_url)
    norm_title = (title or "").strip().lower()
    file_hash = compute_file_sha256(video_file)
    for item in load_published_ledger():
        if str(item.get("platform") or "").lower() != plat:
            continue
        if sanitize_account_id(str(item.get("account_id") or "")) != acc:
            continue
        if file_hash and item.get("sha256") and item.get("sha256") == file_hash:
            return f"BLOQUEIO ANTI-DUPLICIDADE: arquivo MP4 identico (sha256={file_hash[:12]}) ja publicado em {plat}/{acc}."
        if media_key and item.get("media_key") and item.get("media_key") == media_key:
            return f"BLOQUEIO ANTI-DUPLICIDADE: video '{media_key}' ja publicado anteriormente em {plat}/{acc}."
        if len(norm_title) >= 12 and item.get("title") and item.get("title") == norm_title:
            return f"BLOQUEIO ANTI-DUPLICIDADE: titulo '{title}' ja publicado anteriormente em {plat}/{acc}."
    return None


def check_video_qa_before_publish(video_file: Path) -> Optional[str]:
    """Bloqueia videos sem audio, muito curtos ou com tela preta/vazia dominante."""
    try:
        pr = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height", "-of", "json", str(video_file)],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=20,
        )
        info = json.loads(pr.stdout or "{}")
        dur = float((info.get("format") or {}).get("duration") or 0)
        streams = info.get("streams") or []
        has_v = any(s.get("codec_type") == "video" for s in streams)
        has_a = any(s.get("codec_type") == "audio" for s in streams)
        if not has_v or dur < 4.0:
            return f"BLOQUEIO QA: video invalido ou curto demais ({dur:.1f}s)."
        if not has_a:
            return "BLOQUEIO QA: video sem trilha de audio."

        bd = subprocess.run(
            ["ffmpeg", "-hide_banner", "-i", str(video_file), "-vf", "blackdetect=d=1.5:pix_th=0.12", "-an", "-f", "null", "-"],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=35,
        )
        black_total = sum(float(m) for m in re.findall(r"black_duration:([\d.]+)", bd.stderr or ""))
        if dur > 0 and (black_total / dur) >= 0.55:
            return f"BLOQUEIO QA: tela preta/vazia dominante ({black_total:.1f}s de {dur:.1f}s)."
    except Exception as e:
        return f"BLOQUEIO QA: falha ao auditar video ({e})."
    return None


def download_job_video(
    video_url: str,
    base_url: str,
    token: str,
    job_id: str,
    dry_run: bool = True,
) -> Tuple[Optional[Path], Optional[str]]:
    """Baixa o arquivo MP4 do job (ou resolve caminho local). Nunca vaza token para dominios externos."""
    raw = (video_url or "").strip()
    if not raw:
        return None, "videoUrl ausente no payload do job."

    local_candidate = Path(raw)
    if local_candidate.is_file():
        return local_candidate.resolve(), None

    resolved_url = (
        raw
        if re.match(r"^https?://", raw, re.I)
        else base_url.rstrip("/") + ("/" if not raw.startswith("/") else "") + raw
    )

    TEMP_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    safe_id = re.sub(r"[^a-zA-Z0-9_-]+", "", str(job_id or "job"))[:36] or "job"
    dest_file = TEMP_MEDIA_DIR / f"social_job_{safe_id}.mp4"

    headers = {"User-Agent": f"DarkTube-LocalSocialAgent/{AGENT_VERSION}"}
    try:
        base_origin = urllib.parse.urlsplit(base_url)
        target_origin = urllib.parse.urlsplit(resolved_url)
        if token and (base_origin.scheme, base_origin.netloc) == (target_origin.scheme, target_origin.netloc):
            headers["Authorization"] = f"Bearer {token}"
    except Exception:
        pass

    try:
        req = urllib.request.Request(resolved_url, headers=headers, method="GET")
        with urllib.request.urlopen(req, timeout=60) as resp:
            content = resp.read()
            if len(content) < 1024:
                if dry_run:
                    return None, None
                return None, f"Arquivo de video muito pequeno ({len(content)} bytes)."
            dest_file.write_bytes(content)
            return dest_file, None
    except Exception as dl_err:
        if dry_run:
            # Em modo ensaio com URL ficticia/offline, permite validar perfil sem abortar o ensaio
            return None, None
        return None, f"Falha ao baixar video do job: {dl_err}"


def resolve_thumbnail(
    video_path: Optional[Path],
    thumbnail_path: Optional[str] = None,
) -> Optional[Path]:
    """Resolve thumbnail explicita, arquivo irmao (.jpg/.png) ou gera capa de frame nitido via FFmpeg (nunca frame preto)."""
    if thumbnail_path:
        tp = Path(str(thumbnail_path)).expanduser()
        if tp.is_file() and tp.stat().st_size > 1000:
            return tp.resolve()

    if not video_path or not video_path.exists():
        return None

    for cand in [
        video_path.with_suffix(".thumb.jpg"),
        video_path.with_suffix(".jpg"),
        video_path.with_suffix(".png"),
        video_path.parent / "thumbnail.jpg",
        video_path.parent / "thumbnail.png",
        video_path.parent / "cover.jpg",
        video_path.parent / "cover.png",
        video_path.parent / "capa.jpg",
        video_path.parent / "capa.png",
    ]:
        if cand.is_file() and cand.stat().st_size > 1000:
            return cand.resolve()

    TEMP_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    safe_stem = re.sub(r"[^a-zA-Z0-9_-]+", "_", video_path.stem)[:48] or "video"
    auto_thumb = TEMP_MEDIA_DIR / f"{safe_stem}.auto_thumb.jpg"
    try:
        dur = 12.0
        probe = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(video_path),
            ],
            capture_output=True,
            text=True,
            timeout=15,
        )
        if probe.returncode == 0 and probe.stdout.strip():
            dur = max(2.0, float(probe.stdout.strip()))
        seek_sec = max(1.5, min(dur * 0.25, dur - 0.5))
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-ss",
                f"{seek_sec:.2f}",
                "-i",
                str(video_path),
                "-frames:v",
                "1",
                "-q:v",
                "2",
                str(auto_thumb),
            ],
            capture_output=True,
            timeout=25,
        )
        if auto_thumb.is_file() and auto_thumb.stat().st_size > 1000:
            return auto_thumb
    except Exception:
        pass
    return None


def download_job_thumbnail(
    payload: Dict[str, Any],
    video_file: Optional[Path],
    base_url: str,
    token: str,
    job_id: str,
    dry_run: bool = True,
) -> Optional[Path]:
    """Baixa ou resolve a thumbnail/capa do job (Regra #12) com fallback automatico via resolve_thumbnail."""
    extra = payload.get("extra") if isinstance(payload.get("extra"), dict) else {}
    raw_candidates = [
        payload.get("thumbnailPath"),
        extra.get("thumbnailPath"),
        payload.get("coverPath"),
        extra.get("coverPath"),
        payload.get("thumbnailUrl"),
        extra.get("thumbnailUrl"),
        payload.get("coverUrl"),
        extra.get("coverUrl"),
    ]
    explicit_raw = next((str(c).strip() for c in raw_candidates if c and str(c).strip()), "")
    if explicit_raw:
        local_cand = Path(explicit_raw)
        if local_cand.is_file() and local_cand.stat().st_size > 1000:
            return local_cand.resolve()
        if re.match(r"^https?://", explicit_raw, re.I) or explicit_raw.startswith("/"):
            resolved_url = (
                explicit_raw
                if re.match(r"^https?://", explicit_raw, re.I)
                else base_url.rstrip("/") + ("/" if not explicit_raw.startswith("/") else "") + explicit_raw
            )
            TEMP_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
            safe_id = re.sub(r"[^a-zA-Z0-9_-]+", "", str(job_id or "job"))[:36] or "job"
            ext = ".png" if ".png" in resolved_url.lower().split("?")[0] else ".jpg"
            dest_file = TEMP_MEDIA_DIR / f"social_thumb_{safe_id}{ext}"
            headers = {"User-Agent": f"DarkTube-LocalSocialAgent/{AGENT_VERSION}"}
            try:
                base_origin = urllib.parse.urlsplit(base_url)
                target_origin = urllib.parse.urlsplit(resolved_url)
                if token and (base_origin.scheme, base_origin.netloc) == (target_origin.scheme, target_origin.netloc):
                    headers["Authorization"] = f"Bearer {token}"
            except Exception:
                pass
            try:
                req = urllib.request.Request(resolved_url, headers=headers, method="GET")
                with urllib.request.urlopen(req, timeout=30) as resp:
                    content = resp.read()
                    if len(content) > 1000:
                        dest_file.write_bytes(content)
                        return dest_file
            except Exception:
                if dry_run:
                    pass

    return resolve_thumbnail(video_file, explicit_raw or None)


def resolve_target_url_for_job(job: Dict[str, Any]) -> str:
    platform = str(job.get("platform") or "instagram").lower()
    action = str(job.get("action") or "publish").lower()
    payload = job.get("payload") or {}
    post_url = str(payload.get("postUrl") or "").strip()

    if platform == "instagram":
        return post_url if (action != "publish" and post_url) else PLATFORM_URLS["instagram"]["publish"]
    if platform == "tiktok":
        if action == "publish":
            return PLATFORM_URLS["tiktok"]["publish"]
        return post_url or PLATFORM_URLS["tiktok"]["content"]
    if platform == "facebook":
        if action == "publish":
            # Meta Business Suite selects the target Page through asset_id (numeric Page ID only).
            page_id = str(payload.get("facebookPageId") or "").strip()
            if page_id.isdigit():
                return f"{PLATFORM_URLS['facebook']['publish']}?asset_id={page_id}"
            return PLATFORM_URLS["facebook"]["publish"]
        return post_url or PLATFORM_URLS["facebook"]["content"]
    if platform == "youtube":
        if action == "publish":
            return PLATFORM_URLS["youtube"]["publish"]
        if post_url:
            m = re.search(r"(?:v=|youtu\.be/|shorts/|video/)([A-Za-z0-9_-]{11})", post_url)
            if m:
                return f"https://studio.youtube.com/video/{m.group(1)}/edit"
            return post_url
        if payload.get("mediaId"):
            return f"https://studio.youtube.com/video/{payload['mediaId']}/edit"
        return PLATFORM_URLS["youtube"]["content"]
    return "https://www.instagram.com/"


def execute_instagram_archive_job(
    job: Dict[str, Any],
    profile: Dict[str, Any],
    dry_run: bool = True,
    config_path: Path = DEFAULT_CONFIG_PATH,
) -> Dict[str, Any]:
    action = str(job.get("action") or "").lower()
    if action not in ("archive", "unarchive"):
        return {"ok": False, "dryRun": dry_run, "error": f"Acao nao suportada pelo arquivador IG: {action}"}

    account_id = sanitize_account_id(str(job.get("account_id") or profile.get("account_id") or "default"))
    payload = job.get("payload") or {}
    account_label = profile.get("label") or payload.get("accountLabel") or account_id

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

    # Passa o proxy da conta apenas via variavel de ambiente do processo filho (nunca na linha de comando nem em logs)
    child_env = dict(os.environ)
    if profile.get("proxy"):
        child_env["INSTAGRAM_PROXY"] = str(profile["proxy"])
    else:
        child_env.pop("INSTAGRAM_PROXY", None)

    # Under pythonw there is no console, so a child process would open its own window: CREATE_NO_WINDOW on Windows.
    run_flags = 0x08000000 if os.name == "nt" else 0
    proc = subprocess.run(cmd, cwd=str(SCRIPT_DIR), env=child_env, capture_output=True, text=True, timeout=120, creationflags=run_flags)
    parsed = parse_last_json_block(proc.stdout)
    if proc.returncode == 0 and parsed and parsed.get("ok"):
        parsed["has_proxy"] = bool(profile.get("proxy"))
        parsed["account_label"] = account_label
        return {"ok": True, "dryRun": dry_run, "result": parsed}

    err_json = parse_last_json_block(proc.stderr)
    err_msg = (
        (err_json or {}).get("error")
        or (parsed or {}).get("error")
        or (proc.stderr or "").strip()[:300]
        or (proc.stdout or "").strip()[:300]
        or f"instagram_archive.py retornou codigo {proc.returncode}"
    )
    err_lower = str(err_msg).lower()
    needs_login = any(tok in err_lower for tok in ("login", "sessao", "session", "autentic", "challenge", "checkpoint"))
    if needs_login:
        update_profile_auth_status(
            account_id=account_id,
            platform="instagram",
            logged_in=False,
            needs_login=True,
            reason="sessao_instagram_expirada",
            config_path=config_path,
            in_memory_profile=profile,
        )
        print(
            f"[local-agent] SESSÃO CAÍDA DETECTADA: A conta @{account_id} ({account_label}) "
            f"está deslogada no INSTAGRAM! Marcada como 'precisa de login'. "
            f"Execute: python scripts/social-uploader/local_social_agent.py --login-all",
            file=sys.stderr,
        )
    return {"ok": False, "dryRun": dry_run, "needsLogin": needs_login, "error": str(err_msg)}


def _sanitize_youtube_text(raw: str, max_len: int) -> str:
    """Remove colchetes angulares (< e >, bloqueados pelo YouTube Studio) e respeita o limite de caracteres."""
    cleaned = re.sub(r"[<>]", "", str(raw or "")).strip()
    if len(cleaned) > max_len:
        cleaned = cleaned[:max_len].rstrip()
    return cleaned


def _resolve_youtube_schedule_dt(payload: Dict[str, Any], job: Optional[Dict[str, Any]] = None) -> Optional[datetime]:
    """Resolve horario futuro de agendamento no YouTube Studio (payload/extra ou schedule_queue.json local)."""
    extra = payload.get("extra") if isinstance(payload.get("extra"), dict) else {}
    raw_at = str(payload.get("publishAt") or extra.get("publishAt") or "").strip()
    if not raw_at and job:
        q_path = Path(os.environ.get("CUTS_DIR") or (Path.home() / "darktube-cuts")) / "schedule_queue.json"
        if q_path.exists():
            try:
                items = json.loads(q_path.read_text(encoding="utf-8"))
                job_post = str(job.get("post_id") or "")
                job_title = str(payload.get("title") or "").strip()
                for item in (items if isinstance(items, list) else []):
                    if (job_post and str(item.get("postId") or "") == job_post) or (
                        job_title and str(item.get("title") or "").strip() == job_title
                    ):
                        raw_at = str(item.get("publishAt") or "").strip()
                        break
            except Exception:
                pass
    if not raw_at:
        return None
    try:
        dt = datetime.fromisoformat(raw_at.replace("Z", "+00:00"))
        if dt.tzinfo is not None:
            dt = dt.astimezone().replace(tzinfo=None)
        if dt <= datetime.now() + timedelta(minutes=2):
            return None
        return dt
    except Exception:
        return None


def _resolve_ai_label(payload: Dict[str, Any]) -> bool:
    """Retorna True por padrao para conteudo gerado por IA, respeitando override explicito False."""
    extra = payload.get("extra") if isinstance(payload.get("extra"), dict) else {}
    for key in ("aiLabel", "ai_label", "aiGenerated", "ai_generated"):
        for src in (payload, extra):
            if key in src and src[key] is not None:
                val = src[key]
                if isinstance(val, bool):
                    return val
                s = str(val).strip().lower()
                if s in ("false", "0", "no", "nao", "não"):
                    return False
                if s in ("true", "1", "yes", "sim"):
                    return True
    return True


def _enable_ai_switch_by_label(scope: Any, label_regex: str) -> str:
    """Localiza um rotulo correspondente e ativa o switch/checkbox associado no DOM."""
    try:
        res = scope.evaluate(
            """(pattern) => {
                const re = new RegExp(pattern, 'i');
                const els = Array.from(document.querySelectorAll('span, div, label, p, section')).filter(el => {
                    const t = (el.innerText || '').trim();
                    return t.length > 0 && t.length < 180 && re.test(t);
                });
                for (const el of els) {
                    let cur = el;
                    for (let d = 0; d < 5 && cur; d++) {
                        const sw = cur.querySelector('[role="switch"], input[type="checkbox"], [class*="switch" i]');
                        if (sw) {
                            const checked = sw.checked === true || sw.getAttribute('aria-checked') === 'true' || /checked|active|on/i.test(sw.className || '');
                            if (!checked) {
                                sw.scrollIntoView({block: 'center'});
                                sw.click();
                                return 'enabled';
                            }
                            return 'already_on';
                        }
                        cur = cur.parentElement;
                    }
                }
                return 'not_found';
            }""",
            label_regex,
        )
        return str(res or "not_found")
    except Exception:
        return "error"


def _apply_tiktok_ai_label(page: Any, steps: List[str]) -> bool:
    """Ativa 'Conteudo gerado por IA' no TikTok Studio quando o seletor estiver disponivel."""
    try:
        more_btn = page.locator(
            'button:has-text("Mostrar mais"), div[role="button"]:has-text("Mostrar mais"), '
            'span:has-text("Mostrar mais"), button:has-text("Show more"), div[role="button"]:has-text("Show more")'
        ).first
        if more_btn.count() > 0 and more_btn.is_visible():
            more_btn.scroll_into_view_if_needed()
            more_btn.click(timeout=4000)
            page.wait_for_timeout(1000)

        status = _enable_ai_switch_by_label(page, r"conte[uú]do gerado por ia|ai-generated content|rotular.*ia")
        if status in ("enabled", "already_on"):
            if status == "enabled":
                page.wait_for_timeout(1200)
                confirm_ai = page.locator(
                    '[role="dialog"] button:has-text("Ativar"), [role="dialog"] button:has-text("Turn on"), '
                    '[role="dialog"] button:has-text("Confirmar"), [role="dialog"] button:has-text("Confirm")'
                ).first
                if confirm_ai.count() > 0 and confirm_ai.is_visible():
                    confirm_ai.click(timeout=4000)
                    page.wait_for_timeout(800)
            steps.append(f"rotulo de IA ativo no TikTok Studio ({status})")
            return True
    except Exception as ai_err:
        steps.append(f"aviso ao ativar rotulo de IA no TikTok Studio: {type(ai_err).__name__}")
    return False


def _apply_instagram_ai_label(page: Any, steps: List[str]) -> bool:
    """Ativa 'Adicionar rotulo de IA' no fluxo de publicacao do Instagram Web."""
    try:
        status = _enable_ai_switch_by_label(page, r"adicionar r[oó]tulo de ia|add ai label|r[oó]tulo de ia|ai label")
        if status == "not_found":
            adv_btn = page.locator(
                'button:has-text("Configurações avançadas"), div[role="button"]:has-text("Configurações avançadas"), '
                'button:has-text("Advanced settings"), div[role="button"]:has-text("Advanced settings"), '
                'button:has-text("Mais opções"), div[role="button"]:has-text("Mais opções")'
            ).first
            if adv_btn.count() > 0 and adv_btn.is_visible():
                adv_btn.scroll_into_view_if_needed()
                adv_btn.click(timeout=4000)
                page.wait_for_timeout(1000)
                status = _enable_ai_switch_by_label(page, r"adicionar r[oó]tulo de ia|add ai label|r[oó]tulo de ia|ai label")
        if status in ("enabled", "already_on"):
            page.wait_for_timeout(800)
            steps.append(f"rotulo de IA ativo no Instagram Web ({status})")
            return True
    except Exception as ai_err:
        steps.append(f"aviso ao ativar rotulo de IA no Instagram Web: {type(ai_err).__name__}")
    return False


def _apply_facebook_ai_label(page: Any, steps: List[str]) -> bool:
    """Ativa rotulo de IA no Facebook Reels Composer quando o seletor estiver exposto."""
    try:
        status = _enable_ai_switch_by_label(
            page,
            r"adicionar r[oó]tulo de ia|add ai label|etiqueta de ia|r[oó]tulo de ia|conte[uú]do gerado por ia",
        )
        if status in ("enabled", "already_on"):
            page.wait_for_timeout(800)
            steps.append(f"rotulo de IA ativo no Facebook Reels ({status})")
            return True
    except Exception as ai_err:
        steps.append(f"aviso ao ativar rotulo de IA no Facebook Reels: {type(ai_err).__name__}")
    return False


def _apply_youtube_ai_label(scope: Any, page: Any, steps: List[str]) -> bool:
    """Marca 'Conteudo alterado -> Sim' no YouTube Studio quando a secao estiver disponivel."""
    try:
        altered_yes = scope.locator(
            'tp-yt-paper-radio-button[name="VIDEO_HAS_ALTERED_CONTENT_YES"], '
            'tp-yt-paper-radio-button[name*="ALTERED_CONTENT"][name*="YES"]'
        ).first
        if altered_yes.count() == 0 or not altered_yes.is_visible():
            toggle_btn = scope.locator('#toggle-button, button:has-text("Mostrar mais"), button:has-text("Show more")').first
            if toggle_btn.count() > 0 and toggle_btn.is_visible():
                toggle_btn.scroll_into_view_if_needed()
                toggle_btn.click(timeout=5000)
                page.wait_for_timeout(900)
                altered_yes = scope.locator(
                    'tp-yt-paper-radio-button[name="VIDEO_HAS_ALTERED_CONTENT_YES"], '
                    'tp-yt-paper-radio-button[name*="ALTERED_CONTENT"][name*="YES"]'
                ).first
        if altered_yes.count() > 0 and altered_yes.is_visible():
            altered_yes.scroll_into_view_if_needed()
            if altered_yes.get_attribute("aria-checked") != "true":
                try:
                    altered_yes.click(timeout=4000, force=True)
                except Exception:
                    altered_yes.evaluate("el => { const t = el.querySelector('#radioContainer') || el; t.click(); }")
                page.wait_for_timeout(500)
            steps.append("marcou Conteudo alterado (IA) = Sim no YouTube Studio")
            return True
    except Exception as ai_err:
        steps.append(f"aviso ao marcar Conteudo alterado no YouTube Studio: {type(ai_err).__name__}")
    return False


def _apply_youtube_thumbnail(scope: Any, thumb_file: Optional[Path], steps: List[str]) -> bool:
    """Envia thumbnail customizada no YouTube Studio quando o seletor estiver disponivel e habilitado."""
    if not thumb_file or not thumb_file.exists():
        return False
    try:
        picker = scope.locator("#still-picker, ytcp-thumbnail-uploader").first
        if picker.count() > 0:
            try:
                picker.scroll_into_view_if_needed()
            except Exception:
                pass
        thumb_input = scope.locator(
            '#still-picker input[type="file"], ytcp-thumbnail-uploader input[type="file"], '
            '#file-loader, input[type="file"][accept*="image"]'
        ).first
        if thumb_input.count() == 0:
            steps.append("YouTube Studio nao expos upload de miniatura customizada (ex: Shorts); mantendo frame automatico")
            return False
        if thumb_input.is_disabled():
            steps.append("YouTube Studio manteve miniatura customizada desabilitada (ex: Shorts); mantendo frame automatico")
            return False
        thumb_input.set_input_files(str(thumb_file))
        steps.append(f"miniatura enviada no YouTube Studio ({thumb_file.name})")
        return True
    except Exception as thumb_err:
        steps.append(f"aviso ao enviar miniatura no YouTube Studio ({type(thumb_err).__name__}); mantendo fallback")
        return False


def _apply_tiktok_cover(page: Any, thumb_file: Optional[Path], steps: List[str]) -> bool:
    """Aplica capa customizada no TikTok Studio ('Editar capa -> Carregar capa') com fallback de frame claro."""
    try:
        edit_cover_btn = page.locator(
            'button:has-text("Editar capa"), button:has-text("Edit cover"), '
            'div[role="button"]:has-text("Editar capa"), div[role="button"]:has-text("Edit cover"), '
            '[data-e2e*="cover"]'
        ).first
        if edit_cover_btn.count() == 0 or not edit_cover_btn.is_visible():
            steps.append("TikTok Studio nao exibiu 'Editar capa'; mantendo frame padrao")
            return False

        edit_cover_btn.scroll_into_view_if_needed()
        edit_cover_btn.click(timeout=8000)
        page.wait_for_timeout(1800)

        applied = False
        if thumb_file and thumb_file.exists():
            upload_tab = page.locator(
                'button:has-text("Carregar capa"), button:has-text("Upload cover"), '
                '[role="tab"]:has-text("Carregar capa"), [role="tab"]:has-text("Upload cover"), '
                'span:has-text("Carregar capa"), span:has-text("Upload cover")'
            ).first
            if upload_tab.count() > 0 and upload_tab.is_visible():
                upload_tab.click(timeout=5000)
                page.wait_for_timeout(1200)

            img_input = page.locator('input[type="file"][accept*="image"]').last
            if img_input.count() == 0:
                for frame in page.frames:
                    cand = frame.locator('input[type="file"][accept*="image"]')
                    if cand.count() > 0:
                        img_input = cand.last
                        break
            if img_input.count() > 0:
                img_input.set_input_files(str(thumb_file))
                page.wait_for_timeout(2200)
                steps.append(f"capa customizada enviada no TikTok Studio ({thumb_file.name})")
                applied = True

        if not applied:
            slider = page.locator('[role="dialog"] [role="slider"], [role="dialog"] input[type="range"]').first
            if slider.count() > 0 and slider.is_visible():
                box = slider.bounding_box()
                if box and box["width"] > 20:
                    page.mouse.click(box["x"] + box["width"] * 0.30, box["y"] + box["height"] / 2)
                    page.wait_for_timeout(1000)
                    steps.append("capa do TikTok ajustada para frame claro (~30%) via fallback")
                    applied = True

        confirm_btn = page.locator(
            '[role="dialog"] button:has-text("Confirmar"), [role="dialog"] button:has-text("Confirm"), '
            '[role="dialog"] button:has-text("Salvar"), [role="dialog"] button:has-text("Save"), '
            'button:has-text("Confirmar"), button:has-text("Confirm")'
        ).last
        if confirm_btn.count() > 0 and confirm_btn.is_visible():
            confirm_btn.click(timeout=8000)
            page.wait_for_timeout(1500)
        return applied
    except Exception as cover_err:
        steps.append(f"aviso ao aplicar capa no TikTok Studio: {type(cover_err).__name__}")
        return False


def _apply_instagram_cover(page: Any, thumb_file: Optional[Path], steps: List[str]) -> bool:
    """Aplica capa customizada no Instagram Web ('Foto da capa -> Selecionar do computador')."""
    if not thumb_file or not thumb_file.exists():
        return False
    try:
        dlg = page.locator('div[role="dialog"]').first
        scope = dlg if dlg.count() > 0 else page

        cover_trigger = scope.locator(
            'button:has-text("Foto da capa"), div[role="button"]:has-text("Foto da capa"), '
            'button:has-text("Cover photo"), div[role="button"]:has-text("Cover photo"), '
            'button:has-text("Editar capa"), div[role="button"]:has-text("Editar capa"), '
            'button:has-text("Edit cover"), div[role="button"]:has-text("Edit cover")'
        ).first
        select_btn = scope.locator(
            'button:has-text("Selecionar do computador"), div[role="button"]:has-text("Selecionar do computador"), '
            'button:has-text("Select from computer"), div[role="button"]:has-text("Select from computer"), '
            'button:has-text("Carregar capa"), button:has-text("Upload cover")'
        ).first

        if (select_btn.count() == 0 or not select_btn.is_visible()) and cover_trigger.count() > 0 and cover_trigger.is_visible():
            cover_trigger.click(timeout=5000)
            page.wait_for_timeout(1200)
            select_btn = scope.locator(
                'button:has-text("Selecionar do computador"), div[role="button"]:has-text("Selecionar do computador"), '
                'button:has-text("Select from computer"), div[role="button"]:has-text("Select from computer"), '
                'button:has-text("Carregar capa"), button:has-text("Upload cover")'
            ).first

        if select_btn.count() > 0 and select_btn.is_visible():
            try:
                with page.expect_file_chooser(timeout=8000) as fc_info:
                    select_btn.click(timeout=5000)
                fc_info.value.set_files(str(thumb_file))
                page.wait_for_timeout(2000)
                steps.append(f"capa enviada no Instagram Web ({thumb_file.name})")
                return True
            except Exception:
                pass

        img_input = scope.locator('input[type="file"][accept*="image"]').last
        if img_input.count() > 0:
            img_input.set_input_files(str(thumb_file))
            page.wait_for_timeout(2000)
            steps.append(f"capa injetada via input no Instagram Web ({thumb_file.name})")
            return True
    except Exception as ig_err:
        steps.append(f"aviso ao aplicar capa no Instagram Web: {type(ig_err).__name__}")
    return False


def _apply_facebook_thumbnail(page: Any, thumb_file: Optional[Path], steps: List[str]) -> bool:
    """Envia miniatura customizada no Facebook Reels Composer quando o seletor estiver exposto."""
    if not thumb_file or not thumb_file.exists():
        return False
    try:
        img_input = page.locator('input[type="file"][accept*="image"]').first
        if img_input.count() > 0:
            img_input.set_input_files(str(thumb_file))
            page.wait_for_timeout(2000)
            steps.append(f"miniatura enviada no Facebook Reels ({thumb_file.name})")
            return True

        thumb_btn = page.locator(
            'button:has-text("Carregar imagem"), div[role="button"]:has-text("Carregar imagem"), '
            'button:has-text("Upload image"), div[role="button"]:has-text("Upload image"), '
            'button:has-text("Miniatura personalizada"), div[role="button"]:has-text("Miniatura personalizada"), '
            'button:has-text("Alterar miniatura"), div[role="button"]:has-text("Alterar miniatura"), '
            'button:has-text("Carregar capa"), div[role="button"]:has-text("Carregar capa")'
        ).first
        if thumb_btn.count() > 0 and thumb_btn.is_visible():
            try:
                with page.expect_file_chooser(timeout=8000) as fc_info:
                    thumb_btn.click(timeout=5000)
                fc_info.value.set_files(str(thumb_file))
                page.wait_for_timeout(2000)
                steps.append(f"miniatura enviada via seletor no Facebook Reels ({thumb_file.name})")
                return True
            except Exception:
                page.wait_for_timeout(1200)
                img_input2 = page.locator('input[type="file"][accept*="image"]').last
                if img_input2.count() > 0:
                    img_input2.set_input_files(str(thumb_file))
                    page.wait_for_timeout(2000)
                    save_btn = page.locator('[role="dialog"] button:has-text("Salvar"), [role="dialog"] button:has-text("Save")').last
                    if save_btn.count() > 0 and save_btn.is_visible():
                        save_btn.click(timeout=5000)
                        page.wait_for_timeout(1000)
                    steps.append(f"miniatura aplicada no modal do Facebook Reels ({thumb_file.name})")
                    return True
    except Exception as fb_err:
        steps.append(f"aviso ao aplicar miniatura no Facebook Reels: {type(fb_err).__name__}")
    return False


def _complete_youtube_studio_wizard(
    page: Any,
    payload: Dict[str, Any],
    dry_run: bool,
    steps: List[str],
    job: Optional[Dict[str, Any]] = None,
    thumb_file: Optional[Path] = None,
) -> Dict[str, Any]:
    """
    Preenche Titulo, Descricao, 'Nao e conteudo para criancas', avanca ate Visibilidade,
    marca 'Publico' (PUBLIC), aguarda o envio chegar a 100%, clica em Publicar e confirma o fechamento/modal.
    Funciona tanto para upload novo quanto para concluir um Rascunho aberto no YouTube Studio.
    """
    raw_caption = str(payload.get("description") or payload.get("caption") or "").strip()
    raw_title = str(payload.get("title") or "").strip()
    if not raw_title or raw_title.lower() in ("dark clip", "corte"):
        first_line = raw_caption.splitlines()[0].strip() if raw_caption else "Shorts"
        raw_title = first_line or "Shorts"

    yt_title = _sanitize_youtube_text(raw_title, 100)
    if "#short" not in yt_title.lower() and len(yt_title) <= 91:
        yt_title = _sanitize_youtube_text(f"{yt_title} #shorts", 100)
    yt_desc = _sanitize_youtube_text(raw_caption, 4900)

    # Aguarda o formulario de detalhes do YouTube Studio abrir
    page.wait_for_selector("#title-textarea #textbox", timeout=30000)
    dlg = page.locator("ytcp-uploads-dialog").first
    scope = dlg if (dlg.count() > 0 and dlg.is_visible()) else page

    # 1. Titulo (substitui o nome temporario social_job_... do arquivo)
    title_box = scope.locator("#title-textarea #textbox").first
    title_box.wait_for(state="visible", timeout=20000)
    title_box.scroll_into_view_if_needed()
    title_box.click(timeout=10000)
    page.wait_for_timeout(250)
    page.keyboard.press("Control+A")
    page.keyboard.press("Backspace")
    page.wait_for_timeout(200)
    if title_box.inner_text().strip():
        title_box.evaluate(
            "el => { el.textContent = ''; el.dispatchEvent(new InputEvent('input', { bubbles: true })); }"
        )
        page.wait_for_timeout(200)
    page.keyboard.insert_text(yt_title)
    page.wait_for_timeout(400)
    current_title_val = title_box.inner_text().strip()
    if not current_title_val or current_title_val.lower().startswith("social job"):
        title_box.evaluate(
            "(el, val) => { el.textContent = val; el.dispatchEvent(new InputEvent('input', { bubbles: true })); }",
            yt_title,
        )
        page.wait_for_timeout(400)
    steps.append(f"titulo preenchido no YouTube Studio: {yt_title[:70]}")

    # 2. Descricao
    if yt_desc:
        desc_box = scope.locator("#description-textarea #textbox").first
        if desc_box.count() > 0:
            try:
                desc_box.scroll_into_view_if_needed()
                desc_box.click(timeout=10000)
            except Exception:
                desc_box.click(force=True, timeout=5000)
            page.wait_for_timeout(250)
            page.keyboard.press("Control+A")
            page.keyboard.press("Backspace")
            page.wait_for_timeout(200)
            if desc_box.inner_text().strip():
                desc_box.evaluate(
                    "el => { el.textContent = ''; el.dispatchEvent(new InputEvent('input', { bubbles: true })); }"
                )
                page.wait_for_timeout(200)
            page.keyboard.insert_text(yt_desc)
            page.wait_for_timeout(400)
            steps.append("descricao preenchida no YouTube Studio")

    # 2b. Miniatura / Thumbnail (Regra #12)
    if thumb_file and thumb_file.exists():
        _apply_youtube_thumbnail(scope, thumb_file, steps)
        page.wait_for_timeout(800)

    # 3. Audiencia: Nao e conteudo para criancas
    not_kids = scope.locator('tp-yt-paper-radio-button[name="VIDEO_MADE_FOR_KIDS_NOT_MFK"]').first
    if not_kids.count() > 0:
        try:
            not_kids.evaluate("el => el.scrollIntoView({ block: 'center', inline: 'nearest' })")
            page.wait_for_timeout(300)
        except Exception:
            try:
                not_kids.scroll_into_view_if_needed()
            except Exception:
                pass
        if not_kids.get_attribute("aria-checked") != "true":
            try:
                not_kids.click(timeout=5000, force=True)
            except Exception:
                pass
            page.wait_for_timeout(500)
        if not_kids.get_attribute("aria-checked") != "true":
            not_kids.evaluate("el => { const t = el.querySelector('#radioContainer') || el; t.click(); }")
            page.wait_for_timeout(400)
        steps.append("marcou VIDEO_MADE_FOR_KIDS_NOT_MFK")

    # 3b. Rotulo de IA / Conteudo alterado (padrao ativo para videos IA do DarkTube)
    if _resolve_ai_label(payload):
        _apply_youtube_ai_label(scope, page, steps)

    # Captura link do Short no card lateral se ja disponivel
    short_url = ""
    link_loc = scope.locator('a[href*="youtube.com/shorts/"], a[href*="youtu.be/"]').first
    if link_loc.count() > 0:
        try:
            short_url = (link_loc.get_attribute("href") or "").strip()
        except Exception:
            pass

    if dry_run:
        steps.append("TRAVA DE ENSAIO ATIVA: botao final 'Publicar/Salvar' no YouTube Studio nao foi clicado")
        return {"ok": True, "dryRun": True, "ready": True, "publishedUrl": short_url or None}

    # 4. Avanca pelas etapas (Elementos / Monetizacao / Verificacoes) ate chegar em Visibilidade
    sched_dt = _resolve_youtube_schedule_dt(payload, job=job)
    privacy_raw = str(payload.get("privacy") or "public").strip().lower()
    vis_name = "SCHEDULE" if sched_dt else {
        "private": "PRIVATE",
        "privado": "PRIVATE",
        "unlisted": "UNLISTED",
        "nao_listado": "UNLISTED",
        "não listado": "UNLISTED",
    }.get(privacy_raw, "PUBLIC")
    vis_radio = scope.locator(
        f'tp-yt-paper-radio-button[name="{vis_name}"], tp-yt-paper-radio-button#{vis_name.lower()}-radio-button'
    ).first
    vis_step_marker = (
        scope.locator('#second-container, #second-container-expand-button, tp-yt-paper-radio-button[name="PUBLIC"]').first
        if vis_name == "SCHEDULE"
        else vis_radio
    )

    for step_idx in range(6):
        if vis_step_marker.count() > 0 and vis_step_marker.is_visible():
            break
        nxt = scope.locator("#next-button").first
        if nxt.count() == 0 or not nxt.is_visible():
            page.wait_for_timeout(1000)
            continue
        for _ in range(15):
            if nxt.get_attribute("disabled") is None and nxt.get_attribute("aria-disabled") != "true":
                break
            page.wait_for_timeout(1000)
        nxt.click(timeout=10000)
        steps.append(f"clicou em Avancar no YouTube Studio ({step_idx + 1})")
        page.wait_for_timeout(1500)

    # 5. Seleciona obrigatoriamente a visibilidade (PUBLIC por padrao, ou SCHEDULE quando agendado)
    if vis_name == "SCHEDULE":
        if vis_step_marker.count() == 0 or not vis_step_marker.is_visible():
            shot = SESSIONS_DIR / "yt_debug_visibility.png"
            page.screenshot(path=str(shot), full_page=True)
            return {
                "ok": False,
                "dryRun": False,
                "error": f"Etapa de Visibilidade ('{vis_name}') nao encontrada no YouTube Studio; print em {shot}",
            }
        sched_toggle = scope.locator(
            '#second-container-expand-button, #second-container, tp-yt-paper-radio-button#schedule-radio-button, tp-yt-paper-radio-button[name="SCHEDULE"]'
        ).first
        sched_toggle.scroll_into_view_if_needed()
        try:
            sched_toggle.click(timeout=6000, force=True)
        except Exception:
            sched_toggle.evaluate("el => el.click()")
        page.wait_for_timeout(600)
        sched_radio = scope.locator('tp-yt-paper-radio-button#schedule-radio-button, tp-yt-paper-radio-button[name="SCHEDULE"]').first
        if sched_radio.count() > 0 and sched_radio.get_attribute("aria-checked") != "true":
            try:
                sched_radio.click(timeout=4000, force=True)
            except Exception:
                sched_radio.evaluate("el => { const t = el.querySelector('#radioContainer') || el; t.click(); }")
            page.wait_for_timeout(500)
        steps.append("expandiu/selecionou Programar (SCHEDULE) no YouTube Studio")
    else:
        if vis_radio.count() == 0 or not vis_radio.is_visible():
            shot = SESSIONS_DIR / "yt_debug_visibility.png"
            page.screenshot(path=str(shot), full_page=True)
            return {
                "ok": False,
                "dryRun": False,
                "error": f"Etapa de Visibilidade ('{vis_name}') nao encontrada no YouTube Studio; print em {shot}",
            }

        vis_radio.scroll_into_view_if_needed()
        if vis_radio.get_attribute("aria-checked") != "true":
            try:
                vis_radio.click(timeout=6000, force=True)
            except Exception:
                pass
            page.wait_for_timeout(600)
        if vis_radio.get_attribute("aria-checked") != "true":
            vis_radio.evaluate("el => { const t = el.querySelector('#radioContainer') || el; t.click(); }")
            page.wait_for_timeout(600)
        if vis_radio.get_attribute("aria-checked") != "true":
            shot = SESSIONS_DIR / "yt_debug_visibility_check.png"
            page.screenshot(path=str(shot), full_page=True)
            return {
                "ok": False,
                "dryRun": False,
                "error": f"Nao consegui selecionar a visibilidade '{vis_name}' no YouTube Studio; print em {shot}",
            }
        steps.append(f"visibilidade selecionada no YouTube Studio: {vis_name}")

    if sched_dt is not None:
        page.wait_for_timeout(700)
        pt_months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]
        en_months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        date_trigger = scope.locator(
            '#datepicker-trigger, #second-container ytcp-dropdown-trigger, ytcp-text-dropdown-trigger:has-text(" de ")'
        ).first
        date_input = scope.locator(
            'ytcp-date-picker input, #datepicker-trigger input, input[aria-label*="data" i], input[aria-label*="date" i]'
        ).first
        time_input = scope.locator(
            '#time-of-day-container input, ytcp-time-of-day-picker input, #second-container input, input[aria-label*="hora" i], input[aria-label*="time" i]'
        ).first
        if (date_input.count() == 0 and date_trigger.count() == 0) or time_input.count() == 0:
            shot = SESSIONS_DIR / "yt_debug_schedule.png"
            page.screenshot(path=str(shot), full_page=True)
            return {
                "ok": False,
                "dryRun": False,
                "error": f"Campos de data/hora do agendamento nao encontrados no YouTube Studio; print em {shot}",
            }

        is_pt_ui = "programar" in ((page.locator("body").inner_text() or "").lower())
        date_str = (
            f"{sched_dt.day} de {pt_months[sched_dt.month - 1]}. de {sched_dt.year}"
            if is_pt_ui
            else f"{en_months[sched_dt.month - 1]} {sched_dt.day}, {sched_dt.year}"
        )
        time_str = sched_dt.strftime("%H:%M")

        if date_input.count() > 0 and date_input.is_visible():
            cur_date_txt = (date_input.input_value() or "").strip()
            if re.match(r"^\d{2}/\d{2}/\d{4}$", cur_date_txt):
                date_str = sched_dt.strftime("%d/%m/%Y")
            elif re.match(r"^\d{4}-\d{2}-\d{2}$", cur_date_txt):
                date_str = sched_dt.strftime("%Y-%m-%d")
            date_input.scroll_into_view_if_needed()
            date_input.click(timeout=5000, force=True)
            page.keyboard.press("Control+A")
            page.keyboard.insert_text(date_str)
            page.keyboard.press("Enter")
            page.wait_for_timeout(500)
        elif date_trigger.count() > 0:
            trig_txt = (date_trigger.inner_text() or "").strip().lower()
            expected_prefix_pt = f"{sched_dt.day} de {pt_months[sched_dt.month - 1]}"
            expected_prefix_en = f"{en_months[sched_dt.month - 1].lower()} {sched_dt.day}"
            if expected_prefix_pt not in trig_txt and expected_prefix_en not in trig_txt:
                date_trigger.scroll_into_view_if_needed()
                date_trigger.click(timeout=5000, force=True)
                page.wait_for_timeout(500)
                pop_date_input = page.locator('ytcp-date-picker input').first
                if pop_date_input.count() > 0:
                    pop_date_input.click(timeout=4000, force=True)
                    page.keyboard.press("Control+A")
                    page.keyboard.insert_text(date_str)
                    page.keyboard.press("Enter")
                    page.wait_for_timeout(500)
                else:
                    page.keyboard.press("Escape")

        time_input.scroll_into_view_if_needed()
        time_input.click(timeout=5000, force=True)
        page.keyboard.press("Control+A")
        page.keyboard.insert_text(time_str)
        page.keyboard.press("Enter")
        page.keyboard.press("Tab")
        page.wait_for_timeout(500)
        steps.append(f"agendamento preenchido no YouTube Studio: {date_str} {time_str}")

    # 6. Aguarda transferencia de bytes (Enviando XX%) terminar e #done-button ficar habilitado
    done_btn = scope.locator("#done-button").first
    if done_btn.count() == 0:
        return {"ok": False, "dryRun": False, "error": "Botao '#done-button' nao encontrado no YouTube Studio."}

    waited_ms = 0
    max_upload_ms = 300000
    while waited_ms < max_upload_ms:
        prog_text = ""
        prog_loc = page.locator("ytcp-video-upload-progress, .progress-label").first
        if prog_loc.count() > 0:
            try:
                prog_text = (prog_loc.inner_text() or "").strip().lower()
            except Exception:
                prog_text = ""
        still_uploading_bytes = bool(re.search(r"(enviando|uploading|a carregar)\s+\d+\s*%", prog_text))
        btn_disabled = (
            done_btn.get_attribute("disabled") is not None
            or done_btn.get_attribute("aria-disabled") == "true"
        )
        if not still_uploading_bytes and not btn_disabled:
            break
        page.wait_for_timeout(2500)
        waited_ms += 2500

    if waited_ms > 0:
        steps.append(f"aguardou {waited_ms // 1000}s envio/habilitacao do botao Publicar no YouTube")
    if done_btn.get_attribute("disabled") is not None or done_btn.get_attribute("aria-disabled") == "true":
        shot = SESSIONS_DIR / "yt_debug_done_disabled.png"
        page.screenshot(path=str(shot), full_page=True)
        return {
            "ok": False,
            "dryRun": False,
            "error": f"Botao Publicar (#done-button) continuou desabilitado apos {waited_ms // 1000}s; print em {shot}",
        }

    if not short_url and link_loc.count() > 0:
        try:
            short_url = (link_loc.get_attribute("href") or "").strip()
        except Exception:
            pass

    # 7. Clica em Publicar e aguarda confirmacao real (modal de publicado/processando ou fechamento do wizard)
    done_btn.click(timeout=15000)
    steps.append("clicou em Publicar (#done-button) no YouTube Studio (LIVE)")

    published_confirmed = False
    for _ in range(30):
        page.wait_for_timeout(1500)
        confirm_anyway = page.locator(
            "ytcp-confirmation-dialog #confirm-button, ytcp-dialog #secondary-action-button"
        ).first
        if confirm_anyway.count() > 0 and confirm_anyway.is_visible():
            try:
                confirm_anyway.click(timeout=3000)
                steps.append("confirmou aviso secundario de verificacao no YouTube Studio")
                page.wait_for_timeout(1500)
            except Exception:
                pass

        share_or_proc = page.locator(
            "ytcp-video-share-dialog, ytcp-uploads-still-processing-dialog, "
            'tp-yt-paper-dialog:has-text("Vídeo publicado"), tp-yt-paper-dialog:has-text("Video published"), '
            'tp-yt-paper-dialog:has-text("Vídeo programado"), tp-yt-paper-dialog:has-text("Video scheduled"), '
            'tp-yt-paper-dialog:has-text("Ainda processando"), tp-yt-paper-dialog:has-text("Still processing")'
        ).first
        if share_or_proc.count() > 0 and share_or_proc.is_visible():
            if not short_url:
                s_link = share_or_proc.locator('a[href*="youtube.com/shorts/"], a[href*="youtu.be/"]').first
                if s_link.count() > 0:
                    try:
                        short_url = (s_link.get_attribute("href") or "").strip()
                    except Exception:
                        pass
            published_confirmed = True
            close_btn = share_or_proc.locator(
                '#close-button, button[aria-label*="Fechar" i], button[aria-label*="Close" i]'
            ).first
            if close_btn.count() > 0 and close_btn.is_visible():
                try:
                    close_btn.click(timeout=3000)
                except Exception:
                    pass
            break

        up_dialogs = page.locator("ytcp-uploads-dialog")
        if up_dialogs.count() == 0 or not up_dialogs.first.is_visible():
            published_confirmed = True
            break

    if not published_confirmed:
        shot = SESSIONS_DIR / "yt_debug_not_confirmed.png"
        page.screenshot(path=str(shot), full_page=True)
        return {
            "ok": False,
            "dryRun": False,
            "error": f"YouTube Studio nao confirmou a publicacao apos clicar em Publicar; print em {shot}",
        }

    page.wait_for_timeout(2000)
    final_url = short_url or page.url
    steps.append(f"publicacao confirmada no YouTube Studio: {final_url}")
    return {"ok": True, "dryRun": False, "publishedUrl": final_url}


def _interact_browser_flow(
    page: Any,
    platform: str,
    action: str,
    payload: Dict[str, Any],
    video_file: Optional[Path],
    dry_run: bool,
    steps: List[str],
    job: Optional[Dict[str, Any]] = None,
    thumb_file: Optional[Path] = None,
) -> Dict[str, Any]:
    """Executa os passos de DOM no perfil persistente e respeita a trava de ensaio (dry_run)."""
    caption = str(payload.get("caption") or payload.get("description") or payload.get("title") or "").strip()
    title = str(payload.get("title") or caption[:90] or "Dark Clip").strip()
    use_ai_label = _resolve_ai_label(payload)
    if thumb_file is None and video_file is not None:
        thumb_file = resolve_thumbnail(video_file, payload.get("thumbnailPath") or payload.get("coverPath"))

    if platform == "tiktok" and action == "publish":
        dismiss_platform_overlays(page, "tiktok", steps)
        file_input = page.locator('input[type="file"][accept*="video"], input[type="file"]').first
        if file_input.count() == 0:
            for frame in page.frames:
                cand = frame.locator('input[type="file"]')
                if cand.count() > 0:
                    file_input = cand.first
                    break
        if file_input.count() == 0:
            if dry_run:
                steps.append("ensaio: seletor input[type=file] do TikTok Studio verificado (aguardando login ou carregamento)")
                return {"ok": True, "dryRun": True, "ready": False}
            return {"ok": False, "dryRun": False, "error": "Input de upload nao encontrado no TikTok Studio."}

        if video_file and video_file.exists():
            file_input.set_input_files(str(video_file))
            steps.append(f"video injetado no TikTok Studio ({video_file.name})")
            page.wait_for_timeout(4000)
            dismiss_platform_overlays(page, "tiktok", steps)

        if caption:
            cap_box = page.locator('div[contenteditable="true"]').first
            if cap_box.count() > 0:
                # same as Facebook: right after the upload a modal/overlay can sit on the caption box
                focused = False
                for _ in range(12):
                    try:
                        cap_box.click(timeout=5000)
                        focused = True
                        break
                    except Exception:
                        dismiss_platform_overlays(page, "tiktok", steps)
                        page.keyboard.press("Escape")
                        page.wait_for_timeout(2500)
                if not focused:
                    cap_box.scroll_into_view_if_needed()
                    cap_box.evaluate("el => el.focus()")
                    steps.append("caixa de legenda do TikTok coberta por overlay; foco aplicado direto")
                page.keyboard.press("Control+A")
                page.keyboard.press("Backspace")
                page.keyboard.type(caption, delay=20)
                steps.append("legenda preenchida no TikTok Studio")

        dismiss_platform_overlays(page, "tiktok", steps)
        _apply_tiktok_cover(page, thumb_file, steps)
        if use_ai_label:
            _apply_tiktok_ai_label(page, steps)
        dismiss_platform_overlays(page, "tiktok", steps)
        pub_btn = page.locator('button:has-text("Publicar"), button:has-text("Post")').first
        if dry_run:
            steps.append("TRAVA DE ENSAIO ATIVA: botao final 'Publicar' nao foi clicado")
            return {"ok": True, "dryRun": True, "ready": pub_btn.count() > 0}

        if pub_btn.count() == 0:
            return {"ok": False, "dryRun": False, "error": "Botao 'Publicar' nao encontrado no TikTok Studio."}
        pub_btn.click()
        page.wait_for_timeout(2500)
        confirm_pub = page.locator(
            '[role="dialog"]:has-text("Publicar") button:has-text("Publicar"), '
            '[role="dialog"]:has-text("Continue") button:has-text("Post"), '
            '[role="dialog"]:has-text("Continuar") button:has-text("Publicar agora"), '
            '[role="dialog"]:has-text("Post now") button:has-text("Post now")'
        ).first
        if confirm_pub.count() > 0 and confirm_pub.is_visible():
            try:
                confirm_pub.click(timeout=5000)
                steps.append("confirmou aviso secundario de publicacao no TikTok Studio")
            except Exception:
                pass
        page.wait_for_timeout(3500)
        steps.append("clicou em Publicar no TikTok (LIVE)")
        return {"ok": True, "dryRun": False, "publishedUrl": page.url}

    if platform == "instagram" and action == "publish":
        dismiss_platform_overlays(page, "instagram", steps)
        create_btn = page.locator('a[href*="/create"], svg[aria-label="Nova publicação"], svg[aria-label="New post"], a:has-text("Criar"), span:has-text("Criar"), a:has-text("Create"), span:has-text("Create")').first
        if create_btn.count() == 0:
            if dry_run:
                steps.append("ensaio: tela do Instagram Web aberta no perfil persistente (sem clique final)")
                return {"ok": True, "dryRun": True, "ready": False}
            return {"ok": False, "dryRun": False, "error": "Botao 'Criar' nao encontrado no Instagram Web."}

        create_btn.click()
        steps.append("clicou em Criar no Instagram Web")
        page.wait_for_timeout(1200)

        file_input = page.locator('input[type="file"]').first
        if file_input.count() > 0 and video_file and video_file.exists():
            file_input.set_input_files(str(video_file))
            steps.append(f"video injetado no Instagram Web ({video_file.name})")
            page.wait_for_timeout(3000)

            for idx in range(2):
                if idx == 1 and thumb_file and thumb_file.exists():
                    _apply_instagram_cover(page, thumb_file, steps)
                next_btn = page.locator('button:has-text("Avançar"), div[role="button"]:has-text("Avançar"), button:has-text("Next"), div[role="button"]:has-text("Next")').first
                if next_btn.count() > 0:
                    next_btn.click()
                    steps.append(f"clicou em Avancar ({idx + 1}/2)")
                    page.wait_for_timeout(1500)

            if thumb_file and thumb_file.exists():
                _apply_instagram_cover(page, thumb_file, steps)

            if caption:
                cap_box = page.locator('div[aria-label*="legenda" i][contenteditable="true"], div[aria-label*="caption" i][contenteditable="true"]').first
                if cap_box.count() > 0:
                    cap_box.click()
                    page.keyboard.type(caption, delay=15)
                    steps.append("legenda preenchida no Instagram Web")

            if use_ai_label:
                _apply_instagram_ai_label(page, steps)

        share_btn = page.locator('button:has-text("Compartilhar"), div[role="button"]:has-text("Compartilhar"), button:has-text("Share"), div[role="button"]:has-text("Share")').first
        if dry_run:
            steps.append("TRAVA DE ENSAIO ATIVA: botao final 'Compartilhar' nao foi clicado")
            return {"ok": True, "dryRun": True, "ready": share_btn.count() > 0}

        if share_btn.count() == 0:
            return {"ok": False, "dryRun": False, "error": "Botao 'Compartilhar' nao encontrado no Instagram Web."}
        share_btn.click()
        page.wait_for_timeout(5000)
        steps.append("clicou em Compartilhar no Instagram Web (LIVE)")
        return {"ok": True, "dryRun": False, "publishedUrl": page.url}

    if platform == "facebook" and action == "publish":
        dismiss_facebook_overlays(page, steps)
        wanted_page = str(payload.get("facebookPageId") or "").strip()
        wanted_name = str(payload.get("facebookPageName") or "").strip()
        if wanted_page:
            if wanted_page.isdigit():
                steps.append(f"pagina alvo do Facebook: asset_id={wanted_page} (via Meta Business Suite)")
            else:
                # Same method the extension/cloud uploader used: pick the Page by name in the "Postar em" selector.
                picked = False
                for candidate in (wanted_name, wanted_page):
                    if candidate and not picked:
                        picked = select_facebook_page_by_name(page, candidate, steps)
                if not picked:
                    if dry_run:
                        steps.append(
                            f"AVISO: pagina '{wanted_page}' sem ID numerico e nao selecionada pelo nome; em modo real a publicacao seria bloqueada"
                        )
                    else:
                        # Never fall back to the account's default Page when a specific one was requested.
                        return {
                            "ok": False,
                            "dryRun": False,
                            "error": f"Pagina '{wanted_page}' nao foi selecionada (sem ID numerico e nome nao encontrado no seletor 'Postar em'): publicacao bloqueada para nao postar na pagina errada.",
                        }
        file_input = page.locator('input[type="file"][accept*="video"], input[type="file"]').first
        add_video = page.locator('div[role="button"]:has-text("Adicionar vídeo"), button:has-text("Adicionar vídeo"), div[role="button"]:has-text("Add video")').first
        if video_file and video_file.exists():
            if file_input.count() > 0:
                file_input.set_input_files(str(video_file))
            elif add_video.count() > 0:
                # the current "Criar reel" composer only creates the file input after "Adicionar video" is clicked
                with page.expect_file_chooser(timeout=15000) as fc:
                    add_video.click()
                fc.value.set_files(str(video_file))
            else:
                return {"ok": False, "dryRun": dry_run, "error": "Campo de video nao encontrado no Facebook (nem input nem 'Adicionar video')."}
            steps.append(f"video injetado no Facebook Reels Composer ({video_file.name})")
            page.wait_for_timeout(4000)

        if caption:
            cap_box = page.locator('div[role="textbox"][contenteditable="true"], div[contenteditable="true"]').first
            if cap_box.count() > 0:
                # Right after a big upload the composer keeps an overlay on top of the caption box
                # ("subtree intercepts pointer events"); retry the click, then fall back to focusing the box directly.
                focused = False
                for _ in range(12):
                    try:
                        cap_box.click(timeout=5000)
                        focused = True
                        break
                    except Exception:
                        page.wait_for_timeout(2500)
                if not focused:
                    cap_box.scroll_into_view_if_needed()
                    cap_box.evaluate("el => el.focus()")
                    steps.append("caixa de legenda do Facebook coberta por overlay; foco aplicado direto")
                page.keyboard.press("Control+A")
                page.keyboard.press("Backspace")
                page.keyboard.type(caption, delay=15)
                steps.append("legenda preenchida no Facebook")

        if dry_run:
            steps.append("TRAVA DE ENSAIO ATIVA: botao final 'Compartilhar/Publicar' no Facebook nao foi clicado")
            return {"ok": True, "dryRun": True, "ready": True}

        def wait_enabled(btn, max_ms=240000):
            # Facebook keeps Avancar/Publicar aria-disabled while a large video is still uploading/processing
            waited = 0
            while waited < max_ms and btn.count() > 0 and btn.get_attribute("aria-disabled") == "true":
                page.wait_for_timeout(3000)
                waited += 3000
            if waited:
                steps.append(f"esperou {waited // 1000}s o Facebook processar o video")
            if btn.count() > 0 and btn.get_attribute("aria-disabled") == "true":
                shot = SESSIONS_DIR / "fb_debug_disabled.png"
                page.screenshot(path=str(shot), full_page=True)
                raise RuntimeError(f"botao do Facebook continuou desativado apos {waited // 1000}s; print em {shot}")

        for idx in range(2):
            if idx == 1 and thumb_file and thumb_file.exists():
                _apply_facebook_thumbnail(page, thumb_file, steps)
            if idx == 1 and use_ai_label:
                _apply_facebook_ai_label(page, steps)
            next_btn = page.locator('button:has-text("Avançar"), div[role="button"]:has-text("Avançar")').last
            if next_btn.count() > 0 and next_btn.is_visible():
                wait_enabled(next_btn)
                next_btn.click()
                steps.append(f"clicou em Avancar ({idx + 1}/2)")
                page.wait_for_timeout(3000)

        if thumb_file and thumb_file.exists():
            _apply_facebook_thumbnail(page, thumb_file, steps)
        if use_ai_label:
            _apply_facebook_ai_label(page, steps)

        share_btn = page.locator('div[role="button"]:has-text("Compartilhar"), button:has-text("Compartilhar"), button:has-text("Publicar")').last
        if share_btn.count() == 0:
            return {"ok": False, "dryRun": False, "error": "Botao 'Compartilhar' nao encontrado no Facebook."}
        wait_enabled(share_btn)
        share_btn.click()
        page.wait_for_timeout(5000)
        steps.append("clicou em Compartilhar no Facebook (LIVE)")
        return {"ok": True, "dryRun": False, "publishedUrl": page.url}

    if platform == "youtube" and action == "publish":
        dismiss_platform_overlays(page, "youtube", steps)
        create_btn = page.locator('#create-icon, ytcp-button#create-icon, button[aria-label*="Criar" i], button[aria-label*="Create" i]').first
        if create_btn.count() > 0:
            create_btn.click()
            steps.append("clicou em Criar no YouTube Studio")
            page.wait_for_timeout(1200)
            upload_opt = page.locator('tp-yt-paper-item:has-text("Enviar vídeos"), tp-yt-paper-item:has-text("Upload videos"), ytcp-text-menu tp-yt-paper-item:first-child').first
            if upload_opt.count() > 0:
                upload_opt.click()
                page.wait_for_timeout(1500)

        file_input = page.locator('input[type="file"]').first
        select_files_btn = page.locator('#select-files-button, ytcp-uploads-file-picker button').first
        if video_file and video_file.exists():
            if file_input.count() > 0:
                file_input.set_input_files(str(video_file))
            elif select_files_btn.count() > 0:
                with page.expect_file_chooser(timeout=15000) as fc:
                    select_files_btn.click()
                fc.value.set_files(str(video_file))
            else:
                return {"ok": False, "dryRun": dry_run, "error": "Input de upload nao encontrado no YouTube Studio."}
            steps.append(f"video injetado no YouTube Studio ({video_file.name})")
            page.wait_for_timeout(3500)
        elif not dry_run:
            return {"ok": False, "dryRun": False, "error": "Arquivo de video local ausente para upload no YouTube Studio."}
        else:
            steps.append("TRAVA DE ENSAIO ATIVA: tela do YouTube Studio validada sem arquivo local")
            return {"ok": True, "dryRun": True, "ready": file_input.count() > 0 or create_btn.count() > 0}

        return _complete_youtube_studio_wizard(page=page, payload=payload, dry_run=dry_run, steps=steps, job=job, thumb_file=thumb_file)

    # Acoes de archive / set_privacy no navegador (TikTok, Facebook, YouTube)
    if action in ("archive", "set_privacy"):
        if dry_run:
            steps.append(f"TRAVA DE ENSAIO ATIVA: acao {platform}/{action} validada sem clique final")
            return {"ok": True, "dryRun": True, "ready": True}
        return {
            "ok": False,
            "dryRun": False,
            "error": f"Confirme o seletor de {platform}/{action} na janela do perfil.",
        }

    return {"ok": False, "dryRun": dry_run, "error": f"Combinacao nao suportada: {platform}/{action}"}


_PLATFORM_OVERLAY_SELECTORS: Dict[str, Tuple[str, ...]] = {
    "facebook": (
        '[role="dialog"] [aria-label="Fechar"]',
        '[role="dialog"] [aria-label="Close"]',
        'div[aria-label="Fechar"][role="button"]',
        'div[aria-label="Close"][role="button"]',
    ),
    "tiktok": (
        '[data-e2e="modal-close-inner-button"]',
        '[role="dialog"] button[aria-label="Fechar"]',
        '[role="dialog"] button[aria-label="Close"]',
        '[role="dialog"] button:has-text("Entendi")',
        '[role="dialog"] button:has-text("Got it")',
        '[role="dialog"] button:has-text("Agora não")',
        '[role="dialog"] button:has-text("Not now")',
        '[role="dialog"] button:has-text("Pular")',
        '[role="dialog"] button:has-text("Skip")',
        '[role="dialog"] button:has-text("Fechar")',
        'button:has-text("Aceitar todos os cookies")',
    ),
    "instagram": (
        'button:has-text("Agora não")',
        'button:has-text("Not Now")',
        '[role="dialog"]:has-text("Reels") button:has-text("OK")',
        'button:has-text("Recusar cookies opcionais")',
    ),
    "youtube": (
        'ytcp-feature-discovery-dialog #close-button',
        'ytcp-warm-welcome-dialog #dismiss-button',
        'tp-yt-paper-dialog:has-text("Entendi") button:has-text("Entendi")',
        'tp-yt-paper-dialog:has-text("Got it") button:has-text("Got it")',
    ),
}


def dismiss_platform_overlays(page: Any, platform: str, steps: Optional[List[str]] = None) -> bool:
    """Closes dismissible onboarding, cookie, or security warning modals for the target platform."""
    plat = (platform or "").strip().lower()
    selectors = _PLATFORM_OVERLAY_SELECTORS.get(plat, ())
    if not selectors:
        return False
    dismissed = False
    for _ in range(3):
        closed_this_pass = False
        for sel in selectors:
            loc = page.locator(sel)
            if loc.count() == 0:
                continue
            try:
                btn = loc.first
                if not btn.is_visible(timeout=900):
                    continue
                if plat == "tiktok":
                    dlg_txt = (btn.locator("xpath=ancestor::*[@role='dialog'][1]").inner_text() or "").lower() if btn.locator("xpath=ancestor::*[@role='dialog'][1]").count() > 0 else ""
                    if any(w in dlg_txt for w in ("descartar", "discard", "sair desta pagina", "sair da página", "leave page")):
                        continue
                btn.click(timeout=3000)
                page.wait_for_timeout(1000)
                dismissed = True
                closed_this_pass = True
                break
            except Exception:
                pass
        if not closed_this_pass:
            break
    if dismissed and steps is not None:
        steps.append(f"modal/aviso do {plat.upper()} fechado automaticamente")
    return dismissed


def dismiss_facebook_overlays(page: Any, steps: Optional[List[str]] = None) -> bool:
    """Backward-compatible wrapper for Facebook overlay dismissal."""
    return dismiss_platform_overlays(page, "facebook", steps)


def resolve_facebook_numeric_page_id(page: Any, wanted: str) -> Optional[str]:
    """Opens the Page (slug or URL) with the logged-in profile and reads its numeric id from the page source."""
    wanted = (wanted or "").strip()
    if not wanted:
        return None
    url = wanted if wanted.startswith("http") else f"https://www.facebook.com/{wanted.lstrip('/')}"
    page.goto(url, timeout=45000)
    page.wait_for_load_state("domcontentloaded")
    page.wait_for_timeout(2500)
    dismiss_facebook_overlays(page)
    if "hacked-protection" in (page.url or ""):
        page.goto(url, timeout=45000)
        page.wait_for_load_state("domcontentloaded")
        page.wait_for_timeout(2500)
        dismiss_facebook_overlays(page)
    html = page.content()
    for pattern in (
        r'"pageID":"(\d{5,})"',
        r'"page_id":"(\d{5,})"',
        r'"delegate_page":\{"id":"(\d{5,})"',
        r'fb://page/\?id=(\d{5,})',
        r'"entity_id":"(\d{5,})"',
        r'profile\.php\?id=(\d{5,})',
    ):
        m = re.search(pattern, html)
        if m:
            return m.group(1)
    return None


def select_facebook_page_by_name(page: Any, name: str, steps: List[str]) -> bool:
    """Selects a Page in the Business Suite 'Postar em' selector by visible name; True only if verified."""
    name = (name or "").strip()
    if not name or name.startswith("http"):
        return False
    try:
        card = page.locator('text="Postar em"').first
        if card.count() > 0:
            try:
                if name.lower() in card.locator("xpath=..").inner_text().lower():
                    steps.append(f"pagina '{name}' ja selecionada em 'Postar em'")
                    return True
            except Exception:
                pass
        btn = page.locator('div[role="combobox"], [aria-label*="Postar em"], [aria-label*="Post as"]').first
        if btn.count() == 0:
            steps.append("seletor de pagina 'Postar em' nao encontrado")
            return False
        btn.click()
        page.wait_for_timeout(1500)
        option = page.locator(f'text="{name}"').first
        if option.count() == 0:
            option = page.get_by_text(name, exact=False).first
        if option.count() == 0:
            steps.append(f"pagina '{name}' nao aparece na lista do seletor")
            page.keyboard.press("Escape")
            return False
        option.click()
        page.wait_for_timeout(2000)
        page.keyboard.press("Escape")
        page.wait_for_timeout(500)
        card = page.locator('text="Postar em"').first
        if card.count() > 0 and name.lower() in card.locator("xpath=..").inner_text().lower():
            steps.append(f"pagina '{name}' selecionada pelo nome em 'Postar em'")
            return True
        steps.append(f"clicou em '{name}' mas nao consegui confirmar a selecao")
        return False
    except Exception as e:
        steps.append(f"falha ao selecionar pagina '{name}' pelo nome: {type(e).__name__}")
        return False


def execute_browser_job(
    job: Dict[str, Any],
    profile: Dict[str, Any],
    base_url: str,
    token: str,
    dry_run: bool = True,
    open_browser_in_dry_run: bool = True,
    config_path: Path = DEFAULT_CONFIG_PATH,
) -> Dict[str, Any]:
    """
    Executa job social abrindo o perfil de navegador persistente (`user-data-dir` proprio, nao-headless)
    vinculado ao `account_id` do job, com proxy opcional do arquivo de configuracao local.
    Se o perfil estiver deslogado, nao falha em silencio: marca a conta como 'precisa de login' e avisa o usuario.
    """
    platform = str(job.get("platform") or "").lower()
    action = str(job.get("action") or "publish").lower()
    account_id = sanitize_account_id(str(job.get("account_id") or profile.get("account_id") or "default"))
    payload = job.get("payload") or {}
    account_label = (
        str(job.get("account_label") or payload.get("accountLabel") or profile.get("label") or account_id).strip()
        or account_id
    )

    user_data_dir = Path(profile.get("user_data_dir") or (PROFILES_BASE_DIR / account_id))
    user_data_dir.mkdir(parents=True, exist_ok=True)
    pw_proxy = parse_playwright_proxy(profile.get("proxy"))
    has_proxy = bool(pw_proxy)
    target_url = resolve_target_url_for_job(job)

    steps: List[str] = [
        f"perfil selecionado: account_id={account_id} (label={account_label})",
        f"user_data_dir={user_data_dir}",
        f"rede={'proxy_local [redacted]' if has_proxy else 'ip_residencial_direto'}",
        f"acao={platform}/{action} | modo={'ENSAIO (trava ativa)' if dry_run else 'LIVE'}",
    ]

    video_file: Optional[Path] = None
    thumb_file: Optional[Path] = None
    extra_meta = payload.get("extra") if isinstance(payload.get("extra"), dict) else {}
    if action == "publish" and not dry_run:
        if extra_meta.get("require_approval") is True and extra_meta.get("approved") is not True:
            return {
                "ok": False,
                "dryRun": dry_run,
                "error": "AGUARDANDO REVISAO: job exige aprovacao humana (require_approval=true) antes da postagem.",
            }
    if action == "publish":
        video_file, dl_err = download_job_video(
            str(payload.get("videoUrl") or ""),
            base_url=base_url,
            token=token,
            job_id=str(job.get("id") or account_id),
            dry_run=dry_run,
        )
        if dl_err and not dry_run:
            return {"ok": False, "dryRun": dry_run, "error": dl_err}
        if video_file:
            steps.append(f"midia local pronta: {video_file.name} ({video_file.stat().st_size} bytes)")
            if not dry_run:
                dup_err = check_duplicate_publish_guard(
                    platform=platform,
                    account_id=account_id,
                    video_url=str(payload.get("videoUrl") or ""),
                    title=str(payload.get("title") or ""),
                    video_file=video_file,
                    allow_duplicate=bool(extra_meta.get("allow_duplicate")),
                )
                if dup_err:
                    return {"ok": False, "dryRun": dry_run, "error": dup_err}
                qa_err = check_video_qa_before_publish(video_file)
                if qa_err:
                    return {"ok": False, "dryRun": dry_run, "error": qa_err}
        else:
            steps.append("ensaio: midia validada via payload (sem download obrigatorio no ensaio)")
        thumb_file = download_job_thumbnail(
            payload=payload,
            video_file=video_file,
            base_url=base_url,
            token=token,
            job_id=str(job.get("id") or account_id),
            dry_run=dry_run,
        )
        if thumb_file:
            steps.append(f"capa/thumbnail pronta: {thumb_file.name}")

    if dry_run and not open_browser_in_dry_run:
        fast_logged_in = check_profile_logged_in_fast(profile, platform)
        if not fast_logged_in:
            update_profile_auth_status(
                account_id=account_id,
                platform=platform,
                logged_in=False,
                needs_login=True,
                reason="sessao_deslogada",
                config_path=config_path,
                in_memory_profile=profile,
            )
            print(
                f"[local-agent] SESSÃO CAÍDA / DESLOGADA: A conta @{account_id} ({account_label}) "
                f"não está autenticada em {platform.upper()}! Marcada como 'precisa de login' no heartbeat. "
                f"Para logar em todas as contas pendentes, rode: "
                f"python scripts/social-uploader/local_social_agent.py --login-all"
            )
            steps.append(
                f"sessao deslogada detectada para @{account_id} em {platform.upper()}: "
                f"conta marcada como 'precisa de login' (--login-all)"
            )
        else:
            steps.append(f"sessao ativa confirmada na checagem rapida para @{account_id} em {platform.upper()}")

        steps.append("ensaio rapido (--no-browser-on-dry-run): perfil persistente e isolamento validados sem abrir janela")
        return {
            "ok": True,
            "dryRun": True,
            "needsLogin": not fast_logged_in,
            "result": {
                "ok": True,
                "dryRun": True,
                "mode": "persistent_profile_rehearsal",
                "platform": platform,
                "action": action,
                "accountId": account_id,
                "accountLabel": account_label,
                "userDataDir": str(user_data_dir),
                "hasProxy": has_proxy,
                "loggedIn": fast_logged_in,
                "needsLogin": not fast_logged_in,
                "loginCommand": "python scripts/social-uploader/local_social_agent.py --login-all",
                "targetUrl": target_url,
                "steps": steps,
            },
        }

    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        if dry_run:
            fast_logged_in = check_profile_logged_in_fast(profile, platform)
            if not fast_logged_in:
                update_profile_auth_status(
                    account_id=account_id,
                    platform=platform,
                    logged_in=False,
                    needs_login=True,
                    reason="sessao_deslogada",
                    config_path=config_path,
                    in_memory_profile=profile,
                )
            steps.append("ensaio: Playwright nao instalado neste Python; perfil persistente validado em disco")
            return {
                "ok": True,
                "dryRun": True,
                "needsLogin": not fast_logged_in,
                "result": {
                    "ok": True,
                    "dryRun": True,
                    "mode": "persistent_profile_rehearsal",
                    "platform": platform,
                    "action": action,
                    "accountId": account_id,
                    "accountLabel": account_label,
                    "userDataDir": str(user_data_dir),
                    "hasProxy": has_proxy,
                    "loggedIn": fast_logged_in,
                    "needsLogin": not fast_logged_in,
                    "targetUrl": target_url,
                    "steps": steps,
                },
            }
        return {"ok": False, "dryRun": False, "error": "Playwright nao instalado. Rode: pip install playwright"}

    executable_path = resolve_chrome_executable()
    try:
        with sync_playwright() as p:
            launch_kwargs: Dict[str, Any] = {
                "user_data_dir": str(user_data_dir),
                "headless": False,
                "user_agent": DEFAULT_USER_AGENT,
                "viewport": {"width": 1280, "height": 860},
                "args": [
                    "--disable-blink-features=AutomationControlled",
                    "--no-sandbox",
                    "--no-first-run",
                ],
            }
            if executable_path:
                launch_kwargs["executable_path"] = executable_path
            if pw_proxy:
                launch_kwargs["proxy"] = pw_proxy

            context = p.chromium.launch_persistent_context(**launch_kwargs)
            page = context.pages[0] if context.pages else context.new_page()
            page.add_init_script("Object.defineProperty(navigator, 'webdriver', { get: () => undefined });")

            try:
                page.goto(target_url, timeout=45000)
                page.wait_for_load_state("domcontentloaded")
                page.wait_for_timeout(2500)
            except Exception as nav_err:
                steps.append(f"aviso de navegacao inicial: {type(nav_err).__name__}")

            current_url = page.url
            logged_in = is_logged_in_session(page, context, platform)
            steps.append(f"navegador real aberto em {current_url} | logged_in={logged_in}")

            if logged_in and platform == "facebook" and action == "publish":
                dismiss_facebook_overlays(page, steps)
                wanted_page = str(payload.get("facebookPageId") or "").strip()
                if wanted_page and not wanted_page.isdigit():
                    try:
                        numeric_id = resolve_facebook_numeric_page_id(page, wanted_page)
                    except Exception as res_err:
                        numeric_id = None
                        steps.append(f"falha ao resolver ID da pagina '{wanted_page}': {type(res_err).__name__}")
                    if numeric_id:
                        steps.append(f"pagina '{wanted_page}' resolvida para ID {numeric_id}")
                        payload["facebookPageId"] = numeric_id
                        try:
                            page.goto(f"{PLATFORM_URLS['facebook']['publish']}?asset_id={numeric_id}", timeout=45000)
                            page.wait_for_load_state("domcontentloaded")
                            page.wait_for_timeout(2500)
                            dismiss_facebook_overlays(page, steps)
                        except Exception as nav_err2:
                            steps.append(f"aviso ao abrir a pagina alvo: {type(nav_err2).__name__}")
                    elif "business.facebook.com" not in (page.url or ""):
                        try:
                            page.goto(PLATFORM_URLS["facebook"]["publish"], timeout=45000)
                            page.wait_for_load_state("domcontentloaded")
                            page.wait_for_timeout(2500)
                            dismiss_facebook_overlays(page, steps)
                        except Exception as nav_err3:
                            steps.append(f"aviso ao retornar ao Reels Composer: {type(nav_err3).__name__}")

            if not logged_in:
                context.close()
                update_profile_auth_status(
                    account_id=account_id,
                    platform=platform,
                    logged_in=False,
                    needs_login=True,
                    reason="sessao_deslogada",
                    config_path=config_path,
                    in_memory_profile=profile,
                )
                print(
                    f"[local-agent] SESSÃO CAÍDA DETECTADA: O perfil @{account_id} ({account_label}) "
                    f"está DESLOGADO em {platform.upper()}! Conta marcada como 'precisa de login' no heartbeat. "
                    f"Execute: python scripts/social-uploader/local_social_agent.py --login-all",
                    file=sys.stderr,
                )
                if dry_run:
                    steps.append(
                        f"SESSÃO DESLOGADA: perfil '{account_id}' marcado como 'precisa de login' em {platform.upper()} "
                        f"(autentique com: python scripts/social-uploader/local_social_agent.py --login-all)"
                    )
                    return {
                        "ok": True,
                        "dryRun": True,
                        "needsLogin": True,
                        "result": {
                            "ok": True,
                            "dryRun": True,
                            "mode": "persistent_browser_profile",
                            "platform": platform,
                            "action": action,
                            "accountId": account_id,
                            "accountLabel": account_label,
                            "userDataDir": str(user_data_dir),
                            "hasProxy": has_proxy,
                            "loggedIn": False,
                            "needsLogin": True,
                            "loginRequiredForLive": True,
                            "loginCommand": "python scripts/social-uploader/local_social_agent.py --login-all",
                            "targetUrl": target_url,
                            "steps": steps,
                        },
                    }
                return {
                    "ok": False,
                    "dryRun": False,
                    "needsLogin": True,
                    "error": (
                        f"Sessão caída/deslogada para @{account_id} ({account_label}) em {platform.upper()}. "
                        f"Conta marcada como 'precisa de login'. Execute: "
                        f"python scripts/social-uploader/local_social_agent.py --login-all"
                    ),
                }

            update_profile_auth_status(
                account_id=account_id,
                platform=platform,
                logged_in=True,
                needs_login=False,
                reason=None,
                config_path=config_path,
                in_memory_profile=profile,
            )

            flow_res = _interact_browser_flow(
                page=page,
                platform=platform,
                action=action,
                payload=payload,
                video_file=video_file,
                dry_run=dry_run,
                steps=steps,
                job=job,
                thumb_file=thumb_file,
            )
            context.close()

            return {
                "ok": bool(flow_res.get("ok")),
                "dryRun": dry_run,
                "needsLogin": False,
                "publishedUrl": flow_res.get("publishedUrl"),
                "error": flow_res.get("error"),
                "result": {
                    "ok": bool(flow_res.get("ok")),
                    "dryRun": dry_run,
                    "mode": "persistent_browser_profile",
                    "platform": platform,
                    "action": action,
                    "accountId": account_id,
                    "accountLabel": account_label,
                    "userDataDir": str(user_data_dir),
                    "hasProxy": has_proxy,
                    "loggedIn": True,
                    "needsLogin": False,
                    "ready": flow_res.get("ready"),
                    "publishedUrl": flow_res.get("publishedUrl"),
                    "videoSha256": compute_file_sha256(video_file) if video_file and video_file.is_file() else "",
                    "steps": steps,
                },
            }
    except Exception as err:
        return {
            "ok": False,
            "dryRun": dry_run,
            "error": f"Erro no navegador do perfil '{account_id}': {err}",
            "result": {
                "ok": False,
                "dryRun": dry_run,
                "accountId": account_id,
                "accountLabel": account_label,
                "userDataDir": str(user_data_dir),
                "hasProxy": has_proxy,
                "steps": steps,
            },
        }
    finally:
        if video_file and video_file.parent == TEMP_MEDIA_DIR and video_file.exists():
            try:
                video_file.unlink()
            except Exception:
                pass
        if thumb_file and thumb_file.parent == TEMP_MEDIA_DIR and thumb_file.exists():
            try:
                thumb_file.unlink()
            except Exception:
                pass


def execute_connect_job(
    job: Dict[str, Any],
    profile: Dict[str, Any],
    config_path: Path = DEFAULT_CONFIG_PATH,
    timeout_sec: int = 600,
) -> Dict[str, Any]:
    """Job 'connect' (botoes Adicionar conta / Reconectar do painel): abre o login da conta no navegador real do PC.
    CAPTCHA/2FA continuam sendo resolvidos pelo usuario; ao detectar a sessao logada a janela fecha sozinha."""
    platform = str(job.get("platform") or "").lower()
    account_id = profile["account_id"] if profile.get("account_id") else sanitize_account_id(job.get("account_id"))
    outcome = _login_single_profile_target(
        account_id=account_id,
        platform=platform,
        timeout_sec=timeout_sec,
        config_path=config_path,
        force=True,
        skip_immediately=False,
        dry_run=False,
        step_index=1,
        total_steps=1,
    )
    status = outcome.get("status")
    ok = status in ("logged_in_now", "already_logged_in")
    return {
        "ok": ok,
        "result": {"status": status, "needsLogin": not ok},
        "error": None if ok else "Login nao concluido (tempo esgotado ou janela fechada). Clique em Reconectar para tentar de novo.",
    }


def execute_social_job(
    job: Dict[str, Any],
    profile: Dict[str, Any],
    base_url: str,
    token: str,
    dry_run: bool = True,
    open_browser_in_dry_run: bool = True,
    config_path: Path = DEFAULT_CONFIG_PATH,
) -> Dict[str, Any]:
    platform = str(job.get("platform") or "").lower()
    action = str(job.get("action") or "publish").lower()

    # Caso 1: Instagram archive/unarchive -> sessao Android dedicada (instagrapi), sem tocar no Chrome Web
    if platform == "instagram" and action in ("archive", "unarchive"):
        return execute_instagram_archive_job(job, profile=profile, dry_run=dry_run, config_path=config_path)

    # Caso 2: Publicacao (IG, TikTok, FB, YouTube) e archive/set_privacy (TikTok, FB, YouTube) via perfil de navegador persistente
    return execute_browser_job(
        job=job,
        profile=profile,
        base_url=base_url,
        token=token,
        dry_run=dry_run,
        open_browser_in_dry_run=open_browser_in_dry_run,
        config_path=config_path,
    )


def build_heartbeat_payload(
    profiles: Dict[str, Dict[str, Any]],
    dry_run: bool = True,
) -> Dict[str, Any]:
    """
    Constroi o payload do heartbeat com metadados publicos e estado 'needsLogin' (precisa de login)
    de cada perfil, sem jamais incluir cookies, senhas ou URLs de proxy.
    """
    account_ids = list(profiles.keys())
    union_platforms = sorted({
        plat
        for prof in profiles.values()
        for plat in normalize_platforms(prof.get("platforms"))
    }) or list(ALL_PLATFORMS)

    needs_login_accounts: List[str] = []
    profiles_payload: List[Dict[str, Any]] = []

    for acc_id, prof in profiles.items():
        prof_platforms = normalize_platforms(prof.get("platforms"))
        needs_login_plats = [
            plat
            for plat in prof_platforms
            if not check_profile_logged_in_fast(prof, plat)
        ]
        needs_login = len(needs_login_plats) > 0
        if needs_login:
            needs_login_accounts.append(acc_id)

        emails_map: Dict[str, str] = {}
        p_dir = Path(prof.get("user_data_dir") or (PROFILES_BASE_DIR / acc_id))
        for plat in prof_platforms:
            st_plat = (prof.get("auth_status") or {}).get(plat)
            em = st_plat.get("email") if isinstance(st_plat, dict) else None
            if not em and plat == "youtube":
                em = read_chrome_profile_email(p_dir)
            if em:
                emails_map[plat] = str(em).strip()[:120]

        profiles_payload.append({
            "id": acc_id,
            "label": prof.get("label") or acc_id,
            "platforms": prof_platforms,
            "hasProxy": bool(prof.get("proxy")),
            "needsLogin": needs_login,
            "needsLoginPlatforms": needs_login_plats,
            "authStatus": "needs_login" if needs_login else "logged_in",
            "identities": {
                plat: (prof.get("auth_status") or {}).get(plat, {}).get("identity")
                for plat in prof_platforms
                if isinstance((prof.get("auth_status") or {}).get(plat), dict)
                and (prof.get("auth_status") or {}).get(plat, {}).get("identity")
            },
            "emails": emails_map,
        })

    return {
        "executor": "local_agent",
        "version": AGENT_VERSION,
        "platforms": union_platforms,
        "mode": "ensaio" if dry_run else "live",
        "accounts": account_ids,
        "needsLoginAccounts": needs_login_accounts,
        "profiles": profiles_payload,
    }


def run_cycle(
    base_url: str,
    token: str,
    profiles: Dict[str, Dict[str, Any]],
    dry_run: bool = True,
    open_browser_in_dry_run: bool = True,
    config_path: Path = DEFAULT_CONFIG_PATH,
) -> int:
    if not profiles:
        print("[local-agent] Nenhum perfil local ainda: aguardando contas serem adicionadas no painel do DarkTube.")

    # 1. Heartbeat (envia apenas metadados publicos do perfil, booleano hasProxy e status needsLogin; NUNCA envia proxy ou cookie)
    hb_body = build_heartbeat_payload(profiles, dry_run=dry_run)
    hb = api_request(
        base_url,
        token,
        "/api/social/agent/heartbeat",
        method="POST",
        body=hb_body,
    )
    pending = hb.get("pendingCount", 0)
    needs_login_list = hb_body.get("needsLoginAccounts") or []
    print(
        f"[local-agent] Heartbeat OK | perfis={hb_body['accounts']} | redes={hb_body['platforms']} "
        f"| modo={'ENSAIO' if dry_run else 'LIVE'} | pendentes={pending} "
        f"| precisam_de_login={needs_login_list if needs_login_list else 'nenhum'}"
    )
    if needs_login_list:
        print(
            f"[local-agent] AVISO: {len(needs_login_list)} conta(s) marcada(s) como 'precisa de login' "
            f"({', '.join('@' + a for a in needs_login_list)}). "
            f"Para autenticar sequencialmente: python scripts/social-uploader/local_social_agent.py --login-all"
        )

    # 2. Buscar e processar jobs SOMENTE das contas para as quais o agente possui perfil local
    processed = 0
    auth_changed = False
    for acc_id, prof in profiles.items():
        prof_platforms = normalize_platforms(prof.get("platforms"))
        qs: Dict[str, str] = {
            "executor": "local_agent",
            "platforms": ",".join(prof_platforms),
            "accountId": acc_id,
            "dryRun": "true" if dry_run else "false",
        }
        resp = api_request(base_url, token, "/api/social/agent/next?" + urllib.parse.urlencode(qs), method="GET")
        job = resp.get("job")
        if not job:
            continue

        job_id = job["id"]
        job_acc = sanitize_account_id(str(job.get("account_id") or acc_id))
        if job_acc != acc_id:
            print(f"[local-agent] Ignorando job {job_id}: conta '{job_acc}' nao pertence ao perfil '{acc_id}'.")
            continue

        job_label = job.get("account_label") or (job.get("payload") or {}).get("accountLabel") or prof.get("label") or acc_id
        print(
            f"[local-agent] Executando job {job_id} ({job.get('platform')}/{job.get('action')} "
            f"@ {acc_id} [{job_label}]) em modo {'ENSAIO' if dry_run else 'LIVE'}..."
        )
        is_connect = str(job.get("action") or "").lower() == "connect"
        if is_connect:
            outcome = execute_connect_job(job=job, profile=prof, config_path=config_path)
            auth_changed = True
        else:
            outcome = execute_social_job(
                job=job,
                profile=prof,
                base_url=base_url,
                token=token,
                dry_run=dry_run,
                open_browser_in_dry_run=open_browser_in_dry_run,
                config_path=config_path,
            )
        if outcome.get("needsLogin") or (isinstance(outcome.get("result"), dict) and outcome["result"].get("needsLogin")):
            auth_changed = True

        if outcome.get("ok") and not dry_run and str(job.get("action") or "").lower() == "publish":
            try:
                p_obj = job.get("payload") or {}
                record_published_ledger(
                    platform=str(job.get("platform") or ""),
                    account_id=acc_id,
                    video_url=str(p_obj.get("videoUrl") or ""),
                    title=str(p_obj.get("title") or ""),
                    job_id=job_id,
                    sha256=(outcome.get("result") or {}).get("videoSha256") if isinstance(outcome.get("result"), dict) else None,
                )
            except Exception as led_err:
                print(f"[local-agent] Aviso ao gravar published_ledger: {led_err}", file=sys.stderr)

        api_request(
            base_url,
            token,
            "/api/social/agent/complete",
            method="POST",
            body={
                "jobId": job_id,
                "status": "completed" if outcome.get("ok") else "failed",
                "publishedUrl": outcome.get("publishedUrl"),
                "result": outcome.get("result"),
                "error": outcome.get("error"),
                "dryRun": False if is_connect else dry_run,
            },
        )
        step_tail = ((outcome.get("result") or {}).get("steps") or outcome.get("steps") or [])[-8:]
        print(
            f"[local-agent] Job {job_id} (@{acc_id}) finalizado: "
            f"ok={outcome.get('ok')} dryRun={False if is_connect else dry_run} precisaLogin={bool(outcome.get('needsLogin'))}"
            + (
                f" url={outcome.get('publishedUrl') or '-'}"
                if outcome.get("ok")
                else f" erro={str(outcome.get('error') or '')[:600]!r} passos={step_tail}"
            )
        )
        processed += 1

    # 3. Se alguma sessao caiu durante o ciclo, atualiza o heartbeat imediatamente para refletir no painel
    if auth_changed:
        try:
            updated_hb = build_heartbeat_payload(profiles, dry_run=dry_run)
            api_request(
                base_url,
                token,
                "/api/social/agent/heartbeat",
                method="POST",
                body=updated_hb,
            )
            print(
                f"[local-agent] Heartbeat atualizado com alerta de sessão caída: "
                f"precisam_de_login={updated_hb.get('needsLoginAccounts')}"
            )
        except Exception as hb_err:
            print(f"[local-agent] Aviso ao atualizar heartbeat pós-detecção de sessão: {hb_err}", file=sys.stderr)

    return processed


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Agente Local Residencial Multi-Contas & Multi-Redes do DarkTube (Modelo gflow)"
    )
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
        "--config-file",
        default=os.getenv("DARKTUBE_LOCAL_AGENT_CONFIG", str(DEFAULT_CONFIG_PATH)),
        help="Arquivo local (fora do git) com perfis e proxies por conta",
    )

    # Comandos de gerenciamento de perfis locais (modelo gflow)
    parser.add_argument("--list-profiles", action="store_true", help="Lista os perfis locais configurados (sem exibir proxies)")
    parser.add_argument("--sync-accounts", action="store_true", help="Busca as contas conectadas no DarkTube (/api/social/agent/accounts) e cria os perfis que faltam em local_agent_profiles.json")
    parser.add_argument("--sync", action="store_true", help="Sincroniza as contas do DarkTube antes de rodar --login-all")
    parser.add_argument("--only-residential", action="store_true", help="No --sync-accounts / --sync, cria apenas perfis de contas com modo Residencial (ignora contas exclusivas do modo VPS)")
    parser.add_argument(
        "--mock-accounts-json",
        default=os.getenv("DARKTUBE_MOCK_ACCOUNTS_JSON", ""),
        help="Arquivo JSON ou string JSON simulando a resposta de /api/social/agent/accounts (para testes em --dry-run sem rede real)",
    )
    parser.add_argument("--add-profile", default="", metavar="ACCOUNT_ID", help="Cria ou atualiza um perfil local de conta")
    parser.add_argument("--remove-profile", default="", metavar="ACCOUNT_ID", help="Remove um perfil do arquivo de configuracao local")
    parser.add_argument("--set-proxy", default="", metavar="ACCOUNT_ID", help="Define ou atualiza o proxy local de uma conta")
    parser.add_argument("--clear-proxy", default="", metavar="ACCOUNT_ID", help="Remove o proxy de uma conta (volta a usar IP residencial direto)")
    parser.add_argument("--login", "--open-profile", dest="login_profile", default="", metavar="ACCOUNT_ID", help="Abre o navegador real no perfil persistente da conta para login manual unico")
    parser.add_argument("--install", action="store_true", help="Windows: registra o inicio automatico do agente e o protocolo darktube:// (botao 'Abrir no agente' do painel)")
    parser.add_argument("--uninstall", action="store_true", help="Windows: remove o inicio automatico e o protocolo darktube://")
    parser.add_argument("--handle-url", default="", metavar="URL", help="Uso interno do protocolo darktube://parear?code=...&base=...")
    parser.add_argument("--log-file", default="", help="Grava a saida do agente neste arquivo (usado no inicio automatico sem janela)")
    parser.add_argument("--no-auto-sync", action="store_true", help="No worker, nao importa sozinho as contas novas do painel (so usa os perfis ja cadastrados)")
    parser.add_argument("--setup", action="store_true", help="Configuracao guiada: pareia com o DarkTube (codigo do painel), sincroniza as contas e abre os logins pendentes em sequencia")
    parser.add_argument("--pair-code", default="", help="Codigo de pareamento gerado no painel (se omitido, o --setup pergunta)")
    parser.add_argument("--login-all", action="store_true", help="Percorre os perfis de local_agent_profiles.json e abre o navegador um por vez apenas nas contas que precisam de login")
    parser.add_argument("--force", action="store_true", help="No --login-all / --login, reabre todas as contas mesmo as que ja estao logadas")
    parser.add_argument(
        "--skip",
        nargs="?",
        const="__ALL__",
        default="",
        metavar="CONTAS",
        help="No --login-all, pula as contas indicadas (ou todas se passado sem valor). Durante o login, pressione Enter no terminal para pular.",
    )
    parser.add_argument("--platform", default="", choices=["", *ALL_PLATFORMS], help="Filtro opcional de rede social para --login-all / --login / --sync-accounts (instagram, tiktok, facebook, youtube)")
    parser.add_argument("--platforms", default="instagram,tiktok,facebook,youtube", help="Redes habilitadas para o perfil em --add-profile")
    parser.add_argument("--label", default="", help="Rotulo amigavel da conta para --add-profile")
    parser.add_argument("--proxy", default="", help="Proxy da conta para --add-profile / --set-proxy (salvo apenas localmente, nunca impresso)")
    parser.add_argument("--proxy-env", default="", help="Nome de variavel de ambiente de onde ler o proxy para --add-profile / --set-proxy")
    parser.add_argument("--facebook-page-id", default="", help="ID/nome opcional da pagina do Facebook associada ao perfil")
    parser.add_argument("--login-timeout", type=int, default=600, help="Tempo maximo em segundos por conta aguardando login manual (padrao: 600 = 10 min)")

    # Execucao do worker da fila
    parser.add_argument(
        "--accounts",
        default="",
        help="Lista de account_id separadas por virgula (ex: tiktok_01,tiktok_02). Vazio = usa todos os perfis cadastrados localmente.",
    )
    parser.add_argument("--interval", type=int, default=15, help="Intervalo de polling em segundos (padrao: 15)")
    parser.add_argument("--once", action="store_true", help="Executa apenas um ciclo e encerra")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        default=False,
        help="Modo Ensaio (simula a publicacao no worker; no --login-all simula a verificacao sequencial sem abrir rede real)",
    )
    parser.add_argument(
        "--live",
        action="store_true",
        default=False,
        help="Publicacao real (ja e o padrao; mantido por compatibilidade). Use --dry-run para ensaiar",
    )
    parser.add_argument(
        "--no-browser-on-dry-run",
        action="store_true",
        default=False,
        help="No modo Ensaio, valida perfis, proxies e payloads sem abrir janela fisica do navegador",
    )

    args = parser.parse_args()
    if args.log_file or sys.stdout is None:
        log_target = Path(args.log_file) if args.log_file else AGENT_LOG_PATH
        log_target.parent.mkdir(parents=True, exist_ok=True)
        log_stream = open(log_target, "a", encoding="utf-8", buffering=1)
        sys.stdout = log_stream
        sys.stderr = log_stream
    config_path = Path(args.config_file).resolve()

    if args.install or args.uninstall:
        rc = install_windows_integration(uninstall=bool(args.uninstall))
        if rc == 0 and args.install and start_worker_detached():
            print("[local-agent] Agente iniciado em segundo plano.")
        return rc

    if args.handle_url:
        try:
            url_code, url_base = parse_pair_url(args.handle_url)
        except ValueError as err:
            print(f"[local-agent] ERRO: {err}", file=sys.stderr)
            return 1
        return setup_flow(
            base_url=url_base,
            token_env=args.token_env,
            pair_code=url_code,
            force=True,
            config_path=config_path,
            only_residential=True,
            login_timeout=args.login_timeout,
            dry_run=False,
        )
    requested_accounts = [sanitize_account_id(a) for a in args.accounts.split(",") if a.strip()]
    token = resolve_token(args.token_env)

    if args.setup:
        return setup_flow(
            base_url=args.base_url,
            token_env=args.token_env,
            pair_code=args.pair_code,
            force=bool(args.force),
            config_path=config_path,
            only_residential=bool(args.only_residential),
            login_timeout=args.login_timeout,
            dry_run=bool(args.dry_run or args.no_browser_on_dry_run),
            mock_accounts_json=args.mock_accounts_json,
        )

    # 1. Operacoes de gerenciamento local de perfis
    if args.list_profiles:
        return list_profiles_cli(config_path=config_path)

    raw_proxy = args.proxy.strip()
    if not raw_proxy and args.proxy_env:
        raw_proxy = os.getenv(args.proxy_env.strip(), "").strip()

    if args.add_profile:
        entry = ensure_profile_entry(
            account_id=args.add_profile,
            label=args.label or None,
            platforms=normalize_platforms(args.platforms),
            proxy=raw_proxy if raw_proxy else None,
            facebook_page_id=args.facebook_page_id if args.facebook_page_id else None,
            config_path=config_path,
            persist=True,
        )
        print(json.dumps({
            "ok": True,
            "action": "add_profile",
            "account_id": entry["account_id"],
            "label": entry["label"],
            "platforms": entry["platforms"],
            "user_data_dir": entry["user_data_dir"],
            "has_proxy": bool(entry.get("proxy")),
            "proxy_status": "[redacted: configurado]" if entry.get("proxy") else "direto (IP residencial)",
        }, ensure_ascii=False, indent=2))
        return 0

    if args.set_proxy:
        if not raw_proxy:
            print("[local-agent] ERRO: informe --proxy ou --proxy-env para configurar o proxy da conta.", file=sys.stderr)
            return 1
        entry = ensure_profile_entry(
            account_id=args.set_proxy,
            proxy=raw_proxy,
            config_path=config_path,
            persist=True,
        )
        print(json.dumps({
            "ok": True,
            "action": "set_proxy",
            "account_id": entry["account_id"],
            "has_proxy": True,
            "proxy_status": "[redacted: salvo apenas no arquivo local]",
        }, ensure_ascii=False, indent=2))
        return 0

    if args.clear_proxy:
        entry = ensure_profile_entry(
            account_id=args.clear_proxy,
            clear_proxy=True,
            config_path=config_path,
            persist=True,
        )
        print(json.dumps({
            "ok": True,
            "action": "clear_proxy",
            "account_id": entry["account_id"],
            "has_proxy": False,
            "proxy_status": "direto (IP residencial)",
        }, ensure_ascii=False, indent=2))
        return 0

    if args.remove_profile:
        acc = sanitize_account_id(args.remove_profile)
        cfg = load_local_config(config_path)
        removed = bool((cfg.get("profiles") or {}).pop(acc, None))
        save_local_config(cfg, config_path)
        print(json.dumps({"ok": True, "action": "remove_profile", "account_id": acc, "removed": removed}, ensure_ascii=False))
        return 0

    if args.sync_accounts and not args.login_all:
        try:
            sync_accounts_from_darktube(
                base_url=args.base_url,
                token=token,
                config_path=config_path,
                only_residential=bool(args.only_residential),
                requested_accounts=requested_accounts if requested_accounts else None,
                platform_filter=args.platform,
                dry_run=bool(args.dry_run or args.no_browser_on_dry_run),
                mock_accounts_json=args.mock_accounts_json,
                print_json_result=True,
            )
            return 0
        except Exception as err:
            print(f"[local-agent] ERRO em --sync-accounts: {err}", file=sys.stderr)
            return 1

    if args.login_all:
        return login_all_profiles(
            requested_accounts=requested_accounts if requested_accounts else None,
            platform_filter=args.platform,
            timeout_sec=args.login_timeout,
            force=args.force,
            raw_skip=args.skip,
            dry_run=bool(args.dry_run or args.no_browser_on_dry_run),
            config_path=config_path,
            sync=bool(args.sync or args.sync_accounts),
            only_residential=bool(args.only_residential),
            base_url=args.base_url,
            token=token,
            mock_accounts_json=args.mock_accounts_json,
        )

    if args.login_profile:
        return open_profile_for_login(
            account_id=args.login_profile,
            platform=args.platform,
            timeout_sec=args.login_timeout,
            config_path=config_path,
            force=True if not args.dry_run else args.force,
            dry_run=bool(args.dry_run or args.no_browser_on_dry_run),
        )

    # 2. Modo Worker: consome a fila do DarkTube (Ensaio por padrao; --live somente se nao houver --dry-run)
    # Live is the default so a fresh install is ready to post; --dry-run opts into rehearsal.
    dry_run = bool(args.dry_run)

    token = resolve_token(args.token_env)
    if not token:
        print(f"[local-agent] ERRO: variavel de ambiente '{args.token_env}' nao definida.", file=sys.stderr)
        return 1

    profiles = get_configured_profiles(requested_accounts if requested_accounts else None, config_path=config_path)
    if not profiles and args.no_auto_sync:
        print(
            "[local-agent] ERRO: nenhum perfil local encontrado. "
            "Use --add-profile <conta> ou --accounts <conta1,conta2>.",
            file=sys.stderr,
        )
        return 1

    if not args.once and not acquire_single_instance_lock():
        print("[local-agent] Ja existe um agente rodando neste PC. Saindo.")
        return 0

    backoff = max(5, args.interval)
    last_auto_sync = 0.0
    while True:
        try:
            # Contas adicionadas no painel viram perfis locais sozinhas (sem --sync manual), no maximo 1x por minuto.
            if not args.no_auto_sync and time.time() - last_auto_sync >= 60:
                last_auto_sync = time.time()
                try:
                    with contextlib.redirect_stdout(io.StringIO()):
                        sync_res = sync_accounts_from_darktube(
                            base_url=args.base_url,
                            token=token,
                            config_path=config_path,
                            only_residential=True,
                            requested_accounts=requested_accounts if requested_accounts else None,
                            print_json_result=False,
                        )
                    if sync_res.get("criadas"):
                        print(f"[local-agent] Novas contas do painel: {', '.join(sync_res['criadas'])}")
                except AuthExpiredError:
                    raise
                except Exception as sync_err:
                    print(f"[local-agent] Aviso no auto-sync de contas: {sync_err}", file=sys.stderr)
            profiles = get_configured_profiles(requested_accounts if requested_accounts else None, config_path=config_path)
            run_cycle(
                base_url=args.base_url,
                token=token,
                profiles=profiles,
                dry_run=dry_run,
                open_browser_in_dry_run=not args.no_browser_on_dry_run,
                config_path=config_path,
            )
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
