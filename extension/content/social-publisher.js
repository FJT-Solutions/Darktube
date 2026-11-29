// Dark Clips Companion: Publicador e Gerenciador de Privacidade Social (content script).
// Roda nas abas autenticadas de Instagram, TikTok Studio, Facebook/Business Suite e YouTube Studio.
// Escuta exclusivamente mensagens com `type: 'SOCIAL_*'` (sem conflito com scrapers que usam `action`).

(() => {
  if (window.__dtSocialLoaded) return;
  window.__dtSocialLoaded = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Tabelas de seletores centralizadas para manutenção fácil
  const SELECTORS = {
    instagram: {
      createBtn: ['a[href*="/create"]', 'svg[aria-label="Nova publicação"]', 'svg[aria-label="New post"]'],
      createText: /^(criar|create|nova publicação|new post|post)$/i,
      fileInput: 'input[type="file"]',
      nextText: /^(avançar|next|continuar|continue)$/i,
      shareText: /^(compartilhar|share|publicar|post)$/i,
      captionInput: 'div[aria-label*="legenda" i][contenteditable="true"], div[aria-label*="caption" i][contenteditable="true"], textarea[aria-label*="legenda" i], textarea[aria-label*="caption" i]',
    },
    tiktok: {
      fileInput: 'input[type="file"][accept*="video"], input[type="file"]',
      captionInput: 'div[contenteditable="true"][data-text], div.public-DraftEditor-content[contenteditable="true"], div[contenteditable="true"]',
      publishText: /^(publicar|post)$/i,
      privacyMenuText: /(configurações de privacidade|privacy settings|quem pode assistir|who can watch)/i,
      onlyMeText: /(somente eu|only me|privado|private)/i,
      saveText: /^(salvar|save|concluído|done)$/i,
    },
    facebook: {
      fileInput: 'input[type="file"][accept*="video"], input[type="file"]',
      captionInput: 'div[role="textbox"][contenteditable="true"], textarea',
      nextText: /^(avançar|next|continuar|continue)$/i,
      publishText: /^(publicar|compartilhar|share|publish|post)$/i,
      moreMenu: 'button[aria-label*="Mais" i], div[aria-label*="Mais" i], button[aria-label*="More" i], div[aria-label*="More" i]',
      archiveOrPrivacyText: /(mover para o arquivo|arquivar|editar público|edit audience|archive|somente eu|only me)/i,
      onlyMeText: /(somente eu|only me)/i,
      saveText: /^(salvar|save|concluir|done)$/i,
    },
    youtube: {
      createBtn: '#create-icon, ytcp-button#create-icon, button[aria-label*="Criar" i], button[aria-label*="Create" i]',
      uploadVideosText: /(enviar vídeos|upload videos)/i,
      fileInput: 'input[type="file"][name="Filedata"], input[type="file"]',
      titleInput: '#textbox[aria-label*="título" i], #textbox[aria-label*="title" i], ytcp-social-suggestions-textbox #textbox',
      descInput: '#textbox[aria-label*="espectadores" i], #textbox[aria-label*="tell viewers" i]',
      notForKids: 'tp-yt-paper-radio-button[name="VIDEO_MADE_FOR_KIDS_NOT_MFK"], [name="VIDEO_MADE_FOR_KIDS_NOT_MFK"]',
      nextBtn: '#next-button, ytcp-button#next-button',
      doneBtn: '#done-button, ytcp-button#done-button',
      saveBtn: '#save, ytcp-button#save',
      privacyRadio: {
        public: 'tp-yt-paper-radio-button[name="PUBLIC"], [name="PUBLIC"]',
        unlisted: 'tp-yt-paper-radio-button[name="UNLISTED"], [name="UNLISTED"]',
        private: 'tp-yt-paper-radio-button[name="PRIVATE"], [name="PRIVATE"]',
      },
      visibilityDropdown: '#visibility-container, ytcp-video-metadata-visibility',
    },
  };

  function isVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const st = window.getComputedStyle(el);
    return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
  }

  function findByText(rx, scope) {
    const root = scope || document;
    const nodes = root.querySelectorAll('button, [role="button"], [role="menuitem"], [role="option"], a, span, div');
    for (const el of nodes) {
      if (!isVisible(el)) continue;
      const txt = (el.innerText || el.textContent || '').trim();
      if (!txt || txt.length > 80) continue;
      if (rx.test(txt)) {
        return el.closest('button, [role="button"], [role="menuitem"], a') || el;
      }
    }
    return null;
  }

  async function waitFor(finder, timeoutMs) {
    const deadline = Date.now() + (timeoutMs || 20000);
    while (Date.now() < deadline) {
      const el = typeof finder === 'function' ? finder() : document.querySelector(finder);
      if (el) return el;
      await sleep(350);
    }
    return null;
  }

  async function clickEl(el, useTrustedFallback) {
    if (!el) return false;
    try { el.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (_) {}
    await sleep(120);
    try { el.click(); } catch (_) {}
    if (useTrustedFallback) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        await new Promise((resolve) => {
          chrome.runtime.sendMessage(
            { type: 'SOCIAL_TRUSTED_CLICK', x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) },
            () => { void chrome.runtime.lastError; resolve(); },
          );
        });
      }
    }
    return true;
  }

  function typeRich(el, text) {
    if (!el || text == null) return false;
    const str = String(text);
    el.focus();
    if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') {
      try {
        document.execCommand('selectAll', false, null);
        document.execCommand('insertText', false, str);
      } catch (_) {
        el.textContent = str;
      }
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: str, inputType: 'insertText' }));
      return true;
    }
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, str);
    else el.value = str;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  function setFile(input, file) {
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function fetchMediaFile(videoUrl, filename) {
    const resp = await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: 'SOCIAL_FETCH_MEDIA', url: videoUrl }, (r) => {
        if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
        else resolve(r || { ok: false, error: 'Sem resposta ao baixar vídeo.' });
      });
    });
    if (!resp.ok || !resp.b64) throw new Error(resp.error || 'Falha ao baixar vídeo para upload.');
    const bin = atob(resp.b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const mime = resp.mime || 'video/mp4';
    return new File([bytes], filename || 'darktube_video.mp4', { type: mime });
  }

  async function finalStep(btn, live, steps, label) {
    if (!btn) {
      steps.push(`erro: botão final "${label}" não encontrado`);
      return { ok: false, dryRun: !live, error: `Botão final "${label}" não encontrado.`, steps };
    }
    const disabled = Boolean(btn.disabled || btn.getAttribute('aria-disabled') === 'true');
    steps.push(`botão final "${label}" localizado (disabled=${disabled})`);
    if (!live) {
      steps.push('modo ENSAIO ativo: não clicou no botão final');
      return { ok: !disabled, dryRun: true, ready: !disabled, error: disabled ? `Botão "${label}" está desabilitado.` : undefined, steps };
    }
    if (disabled) {
      return { ok: false, dryRun: false, error: `Botão final "${label}" está desabilitado.`, steps };
    }
    await clickEl(btn, true);
    steps.push(`clicou em "${label}" (modo LIVE)`);
    await sleep(4000);
    return { ok: true, dryRun: false, publishedUrl: window.location.href, steps };
  }

  // ── Adaptadores por Plataforma ──
  const ADAPTERS = {
    instagram: {
      async publish(job, live, steps) {
        const S = SELECTORS.instagram;
        const p = job.payload || {};
        if (!p.videoUrl) throw new Error('videoUrl ausente para publicação no Instagram.');

        const createBtn = await waitFor(() => {
          for (const sel of S.createBtn) {
            const el = document.querySelector(sel);
            if (el) return el.closest('a, button, [role="button"]') || el;
          }
          return findByText(S.createText);
        }, 15000);
        if (!createBtn) throw new Error('Botão "Criar" não encontrado no Instagram Web (verifique se a conta está logada).');
        await clickEl(createBtn, false);
        steps.push('clicou em Criar');
        await sleep(1000);

        const postItem = findByText(/^(publicação|post|reel)$/i);
        if (postItem) {
          await clickEl(postItem, false);
          steps.push('selecionou opção Publicação/Reel');
        }

        const fileInput = await waitFor(S.fileInput, 15000);
        if (!fileInput) throw new Error('Input de upload de arquivo não apareceu no Instagram.');
        const file = await fetchMediaFile(p.videoUrl, 'instagram_reel.mp4');
        setFile(fileInput, file);
        steps.push(`vídeo injetado (${file.size} bytes)`);
        await sleep(3000);

        // Avançar (Recorte -> Edição -> Legenda)
        for (let i = 0; i < 2; i++) {
          const nextBtn = await waitFor(() => findByText(S.nextText), 15000);
          if (!nextBtn) break;
          await clickEl(nextBtn, false);
          steps.push(`clicou em Avançar (${i + 1}/2)`);
          await sleep(1500);
        }

        if (p.caption) {
          const capEl = await waitFor(S.captionInput, 12000);
          if (capEl) {
            typeRich(capEl, p.caption);
            steps.push('legenda preenchida');
          } else {
            steps.push('aviso: campo de legenda não localizado');
          }
        }

        const shareBtn = await waitFor(() => findByText(S.shareText), 12000);
        return await finalStep(shareBtn, live, steps, 'Compartilhar');
      },
    },

    tiktok: {
      async publish(job, live, steps) {
        const S = SELECTORS.tiktok;
        const p = job.payload || {};
        if (!p.videoUrl) throw new Error('videoUrl ausente para publicação no TikTok.');

        const fileInput = await waitFor(S.fileInput, 20000);
        if (!fileInput) throw new Error('Input de vídeo não encontrado no TikTok Studio (verifique o login).');
        const file = await fetchMediaFile(p.videoUrl, 'tiktok_video.mp4');
        setFile(fileInput, file);
        steps.push(`vídeo injetado no TikTok Studio (${file.size} bytes)`);
        await sleep(5000);

        if (p.caption || p.title) {
          const capEl = await waitFor(S.captionInput, 15000);
          if (capEl) {
            typeRich(capEl, p.caption || p.title);
            steps.push('legenda preenchida no TikTok');
          }
        }

        const pubBtn = await waitFor(() => findByText(S.publishText), 25000);
        return await finalStep(pubBtn, live, steps, 'Publicar');
      },

      async set_privacy(job, live, steps) {
        const S = SELECTORS.tiktok;
        const target = String((job.payload && job.payload.privacy) || 'private').toLowerCase();
        const privBtn = await waitFor(() => findByText(S.privacyMenuText), 15000);
        if (!privBtn) throw new Error('Menu de configurações de privacidade não encontrado no TikTok.');
        await clickEl(privBtn, false);
        steps.push('abriu configurações de privacidade');
        await sleep(1000);

        if (target === 'private' || target === 'only_me' || target === 'archive') {
          const onlyMe = await waitFor(() => findByText(S.onlyMeText), 10000);
          if (!onlyMe) throw new Error('Opção "Somente eu" não encontrada no TikTok.');
          await clickEl(onlyMe, false);
          steps.push('selecionou "Somente eu"');
        }

        const saveBtn = await waitFor(() => findByText(S.saveText), 10000);
        return await finalStep(saveBtn, live, steps, 'Salvar privacidade');
      },

      async archive(job, live, steps) {
        return await ADAPTERS.tiktok.set_privacy({ ...job, payload: { ...(job.payload || {}), privacy: 'only_me' } }, live, steps);
      },
    },

    facebook: {
      async publish(job, live, steps) {
        const S = SELECTORS.facebook;
        const p = job.payload || {};
        if (!p.videoUrl) throw new Error('videoUrl ausente para publicação no Facebook.');

        const fileInput = await waitFor(S.fileInput, 20000);
        if (!fileInput) throw new Error('Input de vídeo não encontrado no Facebook / Business Suite.');
        const file = await fetchMediaFile(p.videoUrl, 'facebook_reel.mp4');
        setFile(fileInput, file);
        steps.push(`vídeo injetado no Facebook (${file.size} bytes)`);
        await sleep(4000);

        if (p.caption || p.title) {
          const capEl = await waitFor(S.captionInput, 12000);
          if (capEl) {
            typeRich(capEl, p.caption || p.title);
            steps.push('legenda preenchida no Facebook');
          }
        }

        for (let i = 0; i < 2; i++) {
          const nextBtn = findByText(S.nextText);
          if (!nextBtn) break;
          await clickEl(nextBtn, false);
          steps.push(`clicou em Avançar (${i + 1})`);
          await sleep(1500);
        }

        const pubBtn = await waitFor(() => findByText(S.publishText), 15000);
        return await finalStep(pubBtn, live, steps, 'Publicar');
      },

      async set_privacy(job, live, steps) {
        const S = SELECTORS.facebook;
        const more = await waitFor(S.moreMenu, 15000);
        if (!more) throw new Error('Menu "Mais (...)" do post não encontrado no Facebook.');
        await clickEl(more, false);
        steps.push('abriu menu do post no Facebook');
        await sleep(1000);

        const opt = await waitFor(() => findByText(S.archiveOrPrivacyText), 10000);
        if (!opt) throw new Error('Opção de arquivar/editar público não encontrada no Facebook.');
        await clickEl(opt, false);
        steps.push('selecionou ação de arquivo/público');
        await sleep(1000);

        const onlyMe = findByText(S.onlyMeText);
        if (onlyMe) {
          await clickEl(onlyMe, false);
          steps.push('selecionou "Somente eu"');
        }

        const saveBtn = await waitFor(() => findByText(S.saveText), 10000);
        return await finalStep(saveBtn || opt, live, steps, 'Salvar/Confirmar');
      },

      async archive(job, live, steps) {
        return await ADAPTERS.facebook.set_privacy(job, live, steps);
      },
    },

    youtube: {
      async publish(job, live, steps) {
        const S = SELECTORS.youtube;
        const p = job.payload || {};
        if (!p.videoUrl) throw new Error('videoUrl ausente para publicação no YouTube Studio.');

        const createBtn = await waitFor(S.createBtn, 20000);
        if (!createBtn) throw new Error('Botão "Criar" não encontrado no YouTube Studio (verifique o login).');
        await clickEl(createBtn, false);
        steps.push('clicou em Criar no YouTube Studio');
        await sleep(800);

        const uploadItem = await waitFor(() => findByText(S.uploadVideosText), 10000);
        if (uploadItem) {
          await clickEl(uploadItem, false);
          steps.push('clicou em Enviar vídeos');
        }

        const fileInput = await waitFor(S.fileInput, 15000);
        if (!fileInput) throw new Error('Input de arquivo não apareceu no YouTube Studio.');
        const file = await fetchMediaFile(p.videoUrl, 'youtube_short.mp4');
        setFile(fileInput, file);
        steps.push(`vídeo injetado no YouTube Studio (${file.size} bytes)`);
        await sleep(4000);

        const titleEl = await waitFor(S.titleInput, 20000);
        if (titleEl && (p.title || p.caption)) {
          typeRich(titleEl, String(p.title || p.caption).slice(0, 100));
          steps.push('título preenchido');
        }

        const descEl = document.querySelector(S.descInput);
        if (descEl && (p.description || p.caption)) {
          typeRich(descEl, String(p.description || p.caption));
          steps.push('descrição preenchida');
        }

        const notKids = await waitFor(S.notForKids, 10000);
        if (notKids) {
          await clickEl(notKids, false);
          steps.push('marcou "Não é conteúdo para crianças"');
        }

        for (let i = 0; i < 3; i++) {
          const nextBtn = await waitFor(S.nextBtn, 10000);
          if (!nextBtn) break;
          await clickEl(nextBtn, false);
          steps.push(`clicou em Avançar (${i + 1}/3)`);
          await sleep(1200);
        }

        const privacyKey = String(p.privacy || 'public').toLowerCase();
        const radioSel = S.privacyRadio[privacyKey] || S.privacyRadio.public;
        const radio = await waitFor(radioSel, 10000);
        if (radio) {
          await clickEl(radio, false);
          steps.push(`selecionou visibilidade "${privacyKey}"`);
        }

        const doneBtn = await waitFor(S.doneBtn, 15000);
        return await finalStep(doneBtn, live, steps, 'Publicar/Salvar');
      },

      async set_privacy(job, live, steps) {
        const S = SELECTORS.youtube;
        const privacyKey = String((job.payload && job.payload.privacy) || 'private').toLowerCase();
        const drop = await waitFor(S.visibilityDropdown, 20000);
        if (!drop) throw new Error('Seletor de visibilidade não encontrado na página de edição do YouTube Studio.');
        await clickEl(drop, false);
        steps.push('abriu seletor de visibilidade');
        await sleep(800);

        const radioSel = S.privacyRadio[privacyKey] || S.privacyRadio.private;
        const radio = await waitFor(radioSel, 10000);
        if (!radio) throw new Error(`Opção de visibilidade "${privacyKey}" não encontrada.`);
        await clickEl(radio, false);
        steps.push(`selecionou "${privacyKey}"`);

        const doneDialogBtn = document.querySelector('#save-button, ytcp-button#save-button');
        if (doneDialogBtn) {
          await clickEl(doneDialogBtn, false);
          steps.push('confirmou diálogo de visibilidade');
          await sleep(800);
        }

        const saveBtn = await waitFor(S.saveBtn, 10000);
        return await finalStep(saveBtn, live, steps, 'Salvar alterações');
      },

      async archive(job, live, steps) {
        return await ADAPTERS.youtube.set_privacy({ ...job, payload: { ...(job.payload || {}), privacy: 'private' } }, live, steps);
      },
    },
  };

  async function runJob(job, live) {
    const steps = [`início: ${job.platform}/${job.action} (live=${!!live}) em ${window.location.href}`];
    try {
      const platformAdapter = ADAPTERS[String(job.platform || '').toLowerCase()];
      const fn = platformAdapter && platformAdapter[String(job.action || '').toLowerCase()];
      if (!fn) {
        return { ok: false, dryRun: !live, error: `Ação ${job.platform}/${job.action} não suportada na extensão Web.`, steps };
      }
      return await fn(job, !!live, steps);
    } catch (err) {
      steps.push('erro: ' + String((err && err.message) || err));
      return { ok: false, dryRun: !live, error: String((err && err.message) || err), steps };
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || msg.type !== 'SOCIAL_RUN_JOB') return;
    sendResponse({ started: true });
    runJob(msg.job, msg.live).then((result) => {
      chrome.runtime.sendMessage({
        type: 'SOCIAL_JOB_RESULT',
        jobId: msg.job && msg.job.id,
        result,
      });
    });
  });
})();
