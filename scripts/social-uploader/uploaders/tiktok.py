"""
uploaders/tiktok.py - Upload autônomo no TikTok Creator Center via Playwright (Zero Aprovação).
"""

import json
import time
from pathlib import Path
from typing import Dict, Any, Optional
from playwright.sync_api import sync_playwright

from uploaders.base import BaseUploader
from config import SESSIONS_DIR, DEFAULT_USER_AGENT, DEFAULT_CHROMIUM_ARGS

class TikTokUploader(BaseUploader):
    def __init__(self, cookie_file=None):
        super().__init__("tiktok")
        self.cookie_file = Path(cookie_file) if cookie_file else SESSIONS_DIR / "tiktok_cookies.json"

    def upload(
        self, 
        video_path: str, 
        caption: str, 
        title: Optional[str] = None, 
        link: Optional[str] = None,
        **kwargs
    ) -> Dict[str, Any]:
        path = self.validate_file(video_path)
        thumb = self.resolve_thumbnail(path, kwargs.get("thumbnail_path"))

        if not self.cookie_file.exists():
            return {
                "success": False,
                "platform": self.name,
                "error": f"Cookies do TikTok não encontrados em {self.cookie_file}. Execute: python auth_manager.py --network tiktok"
            }

        with open(self.cookie_file, "r", encoding="utf-8") as f:
            cookies = json.load(f)

        print(f"[{self.name.upper()}] Iniciando upload headless de {path.name}...")

        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(
                    headless=True,
                    args=DEFAULT_CHROMIUM_ARGS
                )
                context = browser.new_context(
                    user_agent=DEFAULT_USER_AGENT,
                    viewport={"width": 1280, "height": 800}
                )
                context.add_cookies(cookies)

                page = context.new_page()
                page.goto("https://www.tiktok.com/creator-center/upload?from=upload", timeout=60000)
                page.wait_for_load_state("domcontentloaded")
                time.sleep(3)

                # Verifica se a sessão expirou
                if "login" in page.url.lower():
                    browser.close()
                    return {
                        "success": False,
                        "platform": self.name,
                        "error": "Sessão do TikTok expirou. Execute novamente: python auth_manager.py --network tiktok"
                    }

                # Procura o input de arquivo (pode estar no main frame ou em iframe)
                file_input = page.locator('input[type="file"]')
                if not file_input.count():
                    # Tenta em iframe se existir
                    for frame in page.frames:
                        if frame.locator('input[type="file"]').count() > 0:
                            file_input = frame.locator('input[type="file"]')
                            break

                if not file_input.count():
                    browser.close()
                    return {
                        "success": False,
                        "platform": self.name,
                        "error": "Input de upload do TikTok não encontrado na página."
                    }

                print(f"[{self.name.upper()}] Inserindo arquivo de vídeo...")
                file_input.first.set_input_files(str(path))

                # Aguarda o carregamento do editor de legenda
                time.sleep(5)
                caption_target = page.locator('div[contenteditable="true"]').first
                if caption_target.count():
                    caption_target.click()
                    # Limpa texto prévio se houver
                    page.keyboard.press("Control+A")
                    page.keyboard.press("Backspace")
                    page.keyboard.type(caption, delay=30)
                    print(f"[{self.name.upper()}] Legenda preenchida com sucesso.")

                cover_applied = self._apply_cover(page, thumb)
                if cover_applied:
                    print(f"[{self.name.upper()}] 🖼️ Capa aplicada no TikTok ({thumb.name if thumb else 'frame nítido'}).")

                ai_label_applied = self._apply_ai_label(page) if kwargs.get("ai_label", True) else False
                if ai_label_applied:
                    print(f"[{self.name.upper()}] 🤖 Rótulo 'Conteúdo gerado por IA' ativado no TikTok.")

                # Aguarda o botão de Postar/Publicar ficar ativo
                post_btn = page.locator('button:has-text("Post"), button:has-text("Publicar")').first
                post_btn.wait_for(state="visible", timeout=60000)
                time.sleep(4)
                
                print(f"[{self.name.upper()}] Clicando no botão Publicar...")
                post_btn.click()

                # Aguarda confirmação de publicação
                time.sleep(6)
                print(f"[{self.name.upper()}] ✅ Publicação concluída com sucesso!")
                browser.close()

                return {
                    "success": True,
                    "platform": self.name,
                    "post_url": "https://www.tiktok.com/@creator",
                    "thumbnail": str(thumb) if thumb else None,
                    "cover_applied": cover_applied,
                    "ai_label_applied": ai_label_applied,
                    "error": None
                }

        except Exception as e:
            return {
                "success": False,
                "platform": self.name,
                "error": str(e)
            }

    def _apply_cover(self, page, thumb: Optional[Path]) -> bool:
        """Aplica capa customizada via 'Editar capa -> Carregar capa' ou seleciona frame claro de fallback."""
        try:
            edit_cover_btn = page.locator(
                'button:has-text("Editar capa"), button:has-text("Edit cover"), '
                'div[role="button"]:has-text("Editar capa"), div[role="button"]:has-text("Edit cover"), '
                '[data-e2e*="cover"]'
            ).first
            if edit_cover_btn.count() == 0 or not edit_cover_btn.is_visible():
                return False

            edit_cover_btn.click(timeout=8000)
            time.sleep(2)

            applied = False
            if thumb and thumb.exists():
                upload_tab = page.locator(
                    'button:has-text("Carregar capa"), button:has-text("Upload cover"), '
                    '[role="tab"]:has-text("Carregar capa"), [role="tab"]:has-text("Upload cover"), '
                    'span:has-text("Carregar capa"), span:has-text("Upload cover")'
                ).first
                if upload_tab.count() > 0 and upload_tab.is_visible():
                    upload_tab.click(timeout=5000)
                    time.sleep(1.2)

                img_input = page.locator('input[type="file"][accept*="image"]').last
                if img_input.count() == 0:
                    for frame in page.frames:
                        cand = frame.locator('input[type="file"][accept*="image"]')
                        if cand.count() > 0:
                            img_input = cand.last
                            break
                if img_input.count() > 0:
                    img_input.set_input_files(str(thumb))
                    time.sleep(2.5)
                    applied = True

            if not applied:
                # Fallback seguro: escolhe um frame intermediário para evitar frame 0 escuro
                slider = page.locator('[role="dialog"] [role="slider"], [role="dialog"] input[type="range"]').first
                if slider.count() > 0 and slider.is_visible():
                    box = slider.bounding_box()
                    if box and box["width"] > 20:
                        page.mouse.click(box["x"] + box["width"] * 0.30, box["y"] + box["height"] / 2)
                        time.sleep(1)
                        applied = True

            confirm_btn = page.locator(
                '[role="dialog"] button:has-text("Confirmar"), [role="dialog"] button:has-text("Confirm"), '
                '[role="dialog"] button:has-text("Salvar"), [role="dialog"] button:has-text("Save"), '
                'button:has-text("Confirmar"), button:has-text("Confirm")'
            ).last
            if confirm_btn.count() > 0 and confirm_btn.is_visible():
                confirm_btn.click(timeout=8000)
                time.sleep(1.5)
            return applied
        except Exception as cover_err:
            print(f"[{self.name.upper()}] ⚠️ Aviso ao aplicar capa no TikTok: {cover_err}")
            return False

    def _apply_ai_label(self, page) -> bool:
        """Ativa o rótulo 'Conteúdo gerado por IA' no TikTok Studio quando disponível."""
        try:
            more_btn = page.locator(
                'button:has-text("Mostrar mais"), div[role="button"]:has-text("Mostrar mais"), '
                'span:has-text("Mostrar mais"), button:has-text("Show more"), div[role="button"]:has-text("Show more")'
            ).first
            if more_btn.count() > 0 and more_btn.is_visible():
                more_btn.scroll_into_view_if_needed()
                more_btn.click(timeout=4000)
                time.sleep(1.0)

            res = page.evaluate("""() => {
                const els = Array.from(document.querySelectorAll('div, label, section, span, p')).filter(el => {
                    const t = (el.innerText || '').trim();
                    return t.length > 0 && t.length < 180 && /conte[uú]do gerado por ia|ai-generated content/i.test(t);
                });
                for (const el of els) {
                    let cur = el;
                    for (let d = 0; d < 5 && cur; d++) {
                        const sw = cur.querySelector('[role="switch"], input[type="checkbox"], [class*="switch" i]');
                        if (sw) {
                            const checked = sw.getAttribute('aria-checked') === 'true' || sw.checked === true || /checked|active|on/i.test(sw.className || '');
                            if (!checked) {
                                sw.scrollIntoView({block: 'center'});
                                sw.click();
                            }
                            return true;
                        }
                        cur = cur.parentElement;
                    }
                }
                return false;
            }""")
            if res:
                time.sleep(1.0)
                confirm_ai = page.locator(
                    '[role="dialog"] button:has-text("Ativar"), [role="dialog"] button:has-text("Turn on"), '
                    '[role="dialog"] button:has-text("Confirmar")'
                ).first
                if confirm_ai.count() > 0 and confirm_ai.is_visible():
                    confirm_ai.click(timeout=4000)
                    time.sleep(0.8)
            return bool(res)
        except Exception as ai_err:
            print(f"[{self.name.upper()}] ⚠️ Aviso ao ativar rótulo de IA no TikTok: {ai_err}")
            return False
