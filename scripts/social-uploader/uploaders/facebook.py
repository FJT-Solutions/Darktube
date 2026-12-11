"""
uploaders/facebook.py - Upload autônomo de Reels no Facebook e Páginas do Facebook via Playwright (Zero Aprovação).
"""

import os
import json
import time
from pathlib import Path
from typing import Dict, Any, Optional
from playwright.sync_api import sync_playwright

from uploaders.base import BaseUploader
from config import SESSIONS_DIR, DEFAULT_USER_AGENT, DEFAULT_CHROMIUM_ARGS

class FacebookUploader(BaseUploader):
    def __init__(self, cookie_file=None, account_id: str = "default"):
        super().__init__("facebook_reels")
        self.cookie_file = Path(cookie_file) if cookie_file else SESSIONS_DIR / "facebook_cookies.json"
        inferred_acc = (account_id or "default").strip() or "default"
        if inferred_acc == "default" and cookie_file:
            stem = Path(cookie_file).stem
            if stem.startswith("facebook_") and stem.endswith("_cookies"):
                mid = stem[len("facebook_"):-len("_cookies")]
                if mid:
                    inferred_acc = mid
        self.account_id = inferred_acc
        acc_pages = SESSIONS_DIR / f"facebook_{self.account_id}_pages.json"
        self.pages_file = acc_pages if (self.account_id != "default" and acc_pages.exists()) else (SESSIONS_DIR / "facebook_pages.json")
        self.profile_dir = (
            SESSIONS_DIR / "profiles" / "facebook"
            if self.account_id == "default"
            else SESSIONS_DIR / "profiles" / f"facebook_{self.account_id}"
        )

    def upload(
        self, 
        video_path: str, 
        caption: str, 
        title: Optional[str] = None, 
        link: Optional[str] = None,
        facebook_page_id: Optional[str] = None,
        **kwargs
    ) -> Dict[str, Any]:
        path = self.validate_file(video_path)
        thumb = self.resolve_thumbnail(path, kwargs.get("thumbnail_path"))
        
        if not self.cookie_file.exists() and not self.profile_dir.exists():
            return {
                "success": False,
                "platform": self.name,
                "error": f"Sessão do Facebook não encontrada. Conecte sua conta em Credenciais."
            }

        print(f"[{self.name.upper()}] 🚀 Iniciando upload de Reel: {path.name} ({path.stat().st_size / (1024*1024):.2f} MB)...")
        if facebook_page_id:
            print(f"[{self.name.upper()}] 🚩 Página alvo especificada: {facebook_page_id}")

        # Busca nome amigável da página se existir no facebook_pages.json
        target_page_name = None
        if facebook_page_id and self.pages_file.exists():
            try:
                with open(self.pages_file, "r", encoding="utf-8") as f:
                    pages_data = json.load(f)
                    for p_item in pages_data:
                        if p_item.get("id") == facebook_page_id or p_item.get("name") == facebook_page_id:
                            target_page_name = p_item.get("name")
                            break
            except Exception:
                pass

        try:
            with sync_playwright() as p:
                # Prioriza o perfil persistente com cookies de fallback
                if self.profile_dir.exists():
                    context = p.chromium.launch_persistent_context(
                        user_data_dir=str(self.profile_dir),
                        headless=True,
                        args=DEFAULT_CHROMIUM_ARGS
                    )
                    page = context.pages[0] if context.pages else context.new_page()
                else:
                    browser = p.chromium.launch(
                        headless=True,
                        args=DEFAULT_CHROMIUM_ARGS
                    )
                    context = browser.new_context(
                        user_agent=DEFAULT_USER_AGENT,
                        viewport={"width": 1280, "height": 900}
                    )
                    with open(self.cookie_file, "r", encoding="utf-8") as f:
                        cookies = json.load(f)
                    context.add_cookies(cookies)
                    page = context.new_page()

                # Garante que os cookies salvos estejam sincronizados
                if self.cookie_file.exists():
                    try:
                        with open(self.cookie_file, "r", encoding="utf-8") as f:
                            saved_cookies = json.load(f)
                        context.add_cookies(saved_cookies)
                    except Exception:
                        pass

                # Navega diretamente para o compositor oficial de Reels do Meta Business Suite
                print(f"[{self.name.upper()}] Acessando Meta Business Suite Reels Composer...")
                page.goto("https://business.facebook.com/latest/reels_composer", timeout=45000)
                page.wait_for_timeout(6000)

                current_url = page.url.lower()
                print(f"[{self.name.upper()}] URL após carregamento: {current_url}")
                if "login" in current_url or "checkpoint" in current_url or "auth" in current_url or "two_step_verification" in current_url:
                    context.close()
                    expired_files = [SESSIONS_DIR / "facebook_expired.json"]
                    if self.cookie_file and self.cookie_file.name != "facebook_cookies.json":
                        acc_stem = self.cookie_file.stem.replace("_cookies", "")
                        expired_files.append(SESSIONS_DIR / f"{acc_stem}_expired.json")
                    for ef_path in expired_files:
                        try:
                            with open(ef_path, "w", encoding="utf-8") as ef:
                                json.dump({
                                    "expired": True, 
                                    "reason": "Redirecionado para tela de login do Facebook", 
                                    "timestamp": time.time(),
                                    "url": current_url
                                }, ef)
                        except Exception:
                            pass
                    return {
                        "success": False,
                        "platform": self.name,
                        "error": "Sessão do Facebook expirou (redirecionado para tela de login). Acesse o menu Credenciais e reconecte sua conta do Facebook.",
                        "expired": True
                    }

                # 1. Seleciona a página do Facebook desejada se houver alvo especificado
                if target_page_name:
                    print(f"[{self.name.upper()}] Verificando página selecionada para '{target_page_name}'...")
                    try:
                        # Verifica se a página atual já é a desejada
                        postar_em_card = page.locator('text="Postar em"').first
                        if postar_em_card.count() > 0:
                            card_parent = postar_em_card.locator('xpath=..')
                            if target_page_name.lower() not in card_parent.inner_text().lower():
                                print(f"[{self.name.upper()}] Trocando de página para '{target_page_name}'...")
                                # Clica no seletor de página
                                selector_btn = page.locator('div[role="combobox"], [aria-label*="Postar em"]').first
                                if selector_btn.count() > 0:
                                    selector_btn.click()
                                    page.wait_for_timeout(1500)
                                    target_option = page.locator(f'text="{target_page_name}"').first
                                    if target_option.count() > 0:
                                        target_option.click()
                                        page.wait_for_timeout(2000)
                                        print(f"[{self.name.upper()}] ✅ Página alternada para: {target_page_name}")
                                        page.keyboard.press("Escape")
                                        page.wait_for_timeout(500)
                    except Exception as page_switch_err:
                        print(f"[{self.name.upper()}] [!] Aviso ao alternar página: {page_switch_err}")

                # Garante que qualquer overlay aberto seja fechado
                page.keyboard.press("Escape")
                page.wait_for_timeout(500)

                # 2. Upload do arquivo de vídeo
                uploaded_via_input = False
                file_input = page.locator('input[type="file"][accept*="video"], input[type="file"]').first
                if file_input.count() > 0:
                    try:
                        file_input.set_input_files(str(path))
                        uploaded_via_input = True
                        print(f"[{self.name.upper()}] ✅ Vídeo inserido diretamente no input de arquivos.")
                    except Exception as input_err:
                        print(f"[{self.name.upper()}] Fallback para clique de upload: {input_err}")

                if not uploaded_via_input:
                    add_btn = page.locator('text="Adicionar vídeo"').first
                    if not add_btn.count() or not add_btn.is_visible():
                        add_btn = page.locator('button:has-text("Adicionar vídeo"), div[role="button"]:has-text("Adicionar vídeo")').first

                    if not add_btn.count():
                        context.close()
                        return {
                            "success": False,
                            "platform": self.name,
                            "error": "Botão 'Adicionar vídeo' não encontrado no compositor do Facebook."
                        }

                    print(f"[{self.name.upper()}] Inserindo vídeo no compositor...")
                    page.keyboard.press("Escape")
                    page.wait_for_timeout(300)
                    with page.expect_file_chooser(timeout=30000) as fc_info:
                        add_btn.click(force=True)
                    file_chooser = fc_info.value
                    file_chooser.set_files(str(path))

                # 3. Aguarda o upload do vídeo atingir 100%
                print(f"[{self.name.upper()}] Aguardando compilação e upload atingir 100%...")
                try:
                    page.wait_for_selector('text="100%"', timeout=60000)
                    print(f"[{self.name.upper()}] ✅ Upload do vídeo concluído (100%)!")
                except Exception:
                    # Fallback: aguarda alguns segundos para o botão 'Avançar' ficar ativo
                    page.wait_for_timeout(8000)

                # 4. Preenche a legenda e hashtags do Reel
                if caption:
                    print(f"[{self.name.upper()}] Inserindo legenda e hashtags...")
                    try:
                        caption_box = page.locator('div[contenteditable="true"], div[role="textbox"]').first
                        if caption_box.count() > 0 and caption_box.is_visible():
                            caption_box.click()
                            page.keyboard.press("Control+A")
                            page.keyboard.press("Backspace")
                            page.keyboard.type(caption, delay=15)
                            print(f"[{self.name.upper()}] ✅ Legenda preenchida com sucesso.")
                    except Exception as cap_err:
                        print(f"[{self.name.upper()}] [!] Aviso ao preencher legenda: {cap_err}")

                page.wait_for_timeout(2000)

                # 5. Avança da Etapa 1 (Criar) para Etapa 2 (Editar)
                next_btn_1 = page.locator('button:has-text("Avançar"), div[role="button"]:has-text("Avançar")').last
                if next_btn_1.count() > 0 and next_btn_1.is_visible():
                    next_btn_1.click()
                    print(f"[{self.name.upper()}] Avançando para etapa 2 (Editar)...")
                    page.wait_for_timeout(3500)

                thumb_applied = self._apply_thumbnail_if_exposed(page, thumb)
                ai_label_applied = self._apply_ai_label_if_exposed(page) if kwargs.get("ai_label", True) else False

                # 6. Avança da Etapa 2 (Editar) para Etapa 3 (Compartilhar)
                next_btn_2 = page.locator('button:has-text("Avançar"), div[role="button"]:has-text("Avançar")').last
                if next_btn_2.count() > 0 and next_btn_2.is_visible():
                    next_btn_2.click()
                    print(f"[{self.name.upper()}] Avançando para etapa 3 (Compartilhar)...")
                    page.wait_for_timeout(4000)

                if not ai_label_applied and kwargs.get("ai_label", True):
                    ai_label_applied = self._apply_ai_label_if_exposed(page)

                # 7. Localiza o botão real azul de Compartilhar no rodapé (ignora abas/breadcrumbs do topo)
                share_buttons = page.locator('div[role="button"]:has-text("Compartilhar"), button:has-text("Compartilhar")').all()
                target_share_btn = None
                for b in share_buttons:
                    t = b.inner_text().strip()
                    box = b.bounding_box()
                    if t == "Compartilhar" and box and box['y'] > 300:
                        target_share_btn = b
                        break

                if not target_share_btn:
                    # Fallback
                    target_share_btn = page.locator('div[role="button"]:has-text("Compartilhar"), button:has-text("Compartilhar")').last

                if not target_share_btn:
                    context.close()
                    return {
                        "success": False,
                        "platform": self.name,
                        "error": "Botão 'Compartilhar' não encontrado na etapa final."
                    }

                print(f"[{self.name.upper()}] 🚀 Clicando no botão Compartilhar Reel no Facebook...")
                target_share_btn.click()

                # 8. Aguarda o modal de confirmação do Facebook ("Reel em processamento")
                print(f"[{self.name.upper()}] Aguardando confirmação de publicação do Facebook...")
                try:
                    page.wait_for_selector('text="Reel em processamento", button:has-text("Concluir"), div[role="button"]:has-text("Concluir")', timeout=25000)
                    print(f"[{self.name.upper()}] Modal de processamento detectado com sucesso!")
                    concluir_btn = page.locator('button:has-text("Concluir"), div[role="button"]:has-text("Concluir")').first
                    if concluir_btn.count() > 0 and concluir_btn.is_visible():
                        concluir_btn.click()
                        page.wait_for_timeout(3000)
                except Exception:
                    page.wait_for_timeout(6000)

                screenshot_path = SESSIONS_DIR / "fb_publish_success.png"
                try:
                    page.screenshot(path=str(screenshot_path))
                except Exception:
                    pass

                print(f"[{self.name.upper()}] 🎉 Reel publicado com sucesso no Facebook!")
                expired_file = SESSIONS_DIR / "facebook_expired.json"
                if expired_file.exists():
                    try:
                        expired_file.unlink()
                    except Exception:
                        pass

                # Salva cookies renovados pela Meta para evitar expiração prematura
                try:
                    updated_cookies = context.cookies()
                    if updated_cookies and len(updated_cookies) > 0:
                        with open(self.cookie_file, "w", encoding="utf-8") as f:
                            json.dump(updated_cookies, f, indent=2)
                        print(f"[{self.name.upper()}] 🔄 {len(updated_cookies)} cookies renovados salvos com sucesso!")
                except Exception as ck_err:
                    print(f"[{self.name.upper()}] [!] Aviso ao salvar cookies renovados: {ck_err}")

                context.close()

                return {
                    "success": True,
                    "platform": self.name,
                    "page": target_page_name or facebook_page_id or "Facebook Principal",
                    "thumbnail": str(thumb) if thumb else None,
                    "thumbnail_applied": thumb_applied,
                    "ai_label_applied": ai_label_applied,
                    "error": None
                }

        except Exception as e:
            return {
                "success": False,
                "platform": self.name,
                "error": f"Erro inesperado no upload do Facebook: {str(e)}"
            }

    def _apply_thumbnail_if_exposed(self, page, thumb: Optional[Path]) -> bool:
        """Aplica miniatura customizada no Meta Business Suite quando o seletor estiver exposto."""
        if not thumb or not thumb.exists():
            return False
        try:
            img_input = page.locator('input[type="file"][accept*="image"]').first
            if img_input.count() > 0:
                img_input.set_input_files(str(thumb))
                page.wait_for_timeout(2000)
                print(f"[{self.name.upper()}] 🖼️ Miniatura enviada no Facebook Reels: {thumb.name}")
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
                    fc_info.value.set_files(str(thumb))
                    page.wait_for_timeout(2000)
                    print(f"[{self.name.upper()}] 🖼️ Miniatura enviada via seletor no Facebook Reels: {thumb.name}")
                    return True
                except Exception:
                    page.wait_for_timeout(1200)
                    img_input2 = page.locator('input[type="file"][accept*="image"]').last
                    if img_input2.count() > 0:
                        img_input2.set_input_files(str(thumb))
                        page.wait_for_timeout(2000)
                        save_btn = page.locator('[role="dialog"] button:has-text("Salvar"), [role="dialog"] button:has-text("Save")').last
                        if save_btn.count() > 0 and save_btn.is_visible():
                            save_btn.click(timeout=5000)
                            page.wait_for_timeout(1000)
                        print(f"[{self.name.upper()}] 🖼️ Miniatura aplicada no modal do Facebook Reels: {thumb.name}")
                        return True
        except Exception as thumb_err:
            print(f"[{self.name.upper()}] ⚠️ Aviso ao tentar aplicar miniatura no Facebook Reels: {thumb_err}")
        return False

    def _apply_ai_label_if_exposed(self, page) -> bool:
        """Ativa o rótulo de IA no Meta Business Suite quando o seletor estiver exposto."""
        try:
            res = page.evaluate("""() => {
                const els = Array.from(document.querySelectorAll('span, div, label')).filter(el => {
                    const t = (el.innerText || '').trim();
                    return t.length > 0 && t.length < 180 && /adicionar r[oó]tulo de ia|add ai label|etiqueta de ia|r[oó]tulo de ia|conte[uú]do gerado por ia/i.test(t);
                });
                for (const el of els) {
                    let cur = el;
                    for (let d = 0; d < 5 && cur; d++) {
                        const sw = cur.querySelector('[role="switch"], input[type="checkbox"]');
                        if (sw) {
                            const checked = sw.checked === true || sw.getAttribute('aria-checked') === 'true';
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
                page.wait_for_timeout(1000)
                print(f"[{self.name.upper()}] 🤖 Rótulo de IA ativado no Facebook Reels.")
            return bool(res)
        except Exception as ai_err:
            print(f"[{self.name.upper()}] ⚠️ Aviso ao tentar aplicar rótulo de IA no Facebook Reels: {ai_err}")
            return False
