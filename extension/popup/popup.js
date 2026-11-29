// Dark Clips Popup Logic (Grid Extraction, Smart Filters & Auto-Injected Healing)
document.addEventListener('DOMContentLoaded', async () => {
  const videoCountEl = document.getElementById('video-count');
  const actionCountLabel = document.getElementById('action-count-label');
  const captureAllBtn = document.getElementById('capture-all-btn');
  const captureBtnText = document.getElementById('capture-btn-text');
  const videosListEl = document.getElementById('videos-list');
  const refreshBtn = document.getElementById('refresh-btn');
  const statusText = document.getElementById('status-text');
  const filterPills = document.querySelectorAll('.filter-pill');

  // Auth UI elements
  const userLoggedInView = document.getElementById('user-logged-in-view');
  const userLoggedOutView = document.getElementById('user-logged-out-view');
  const userDisplayName = document.getElementById('user-display-name');
  const userDisplayEmail = document.getElementById('user-display-email');
  const userAvatarInitial = document.getElementById('user-avatar-initial');
  const logoutBtn = document.getElementById('logout-btn');
  const loginForm = document.getElementById('login-form');
  const loginEmailInput = document.getElementById('login-email');
  const loginPasswordInput = document.getElementById('login-password');
  const loginSubmitBtn = document.getElementById('login-submit-btn');
  const loginErrorMsg = document.getElementById('login-error-msg');

  let rawDetectedVideos = [];
  let displayedVideos = [];
  let currentFilter = 'all'; // 'all' | 'likes' | 'comments' | 'views' | 'top3'
  let currentUser = null;
  let currentToken = null;

  const DARKTUBE_BASE_URL = 'https://darktube.fjt-solutions.com';

  // ── Helper: Captura cookies do Instagram do navegador ──
  async function getInstagramCookies() {
    try {
      if (chrome.cookies) {
        const cookies = await chrome.cookies.getAll({ domain: 'instagram.com' });
        return cookies.map((c) => ({
          name: c.name,
          value: c.value,
          domain: c.domain,
          path: c.path,
          secure: c.secure,
          expirationDate: c.expirationDate || 9999999999
        }));
      }
      return new Promise((resolve) => {
        chrome.runtime.sendMessage({ action: 'GET_COOKIES', domain: 'instagram.com' }, (response) => {
          void chrome.runtime.lastError; // le o erro para o Chrome nao registrar "Unchecked runtime.lastError"
          resolve(response?.cookies || []);
        });
      });
    } catch {
      return [];
    }
  }

  // 1. Load initial auth state
  chrome.storage.local.get(['darktube_user', 'darktube_token', 'darktube_api_url'], (res) => {
    if (!res.darktube_api_url || res.darktube_api_url.includes('fjt.solutions')) {
      chrome.storage.local.set({ darktube_api_url: DARKTUBE_BASE_URL });
    }
    if (res.darktube_user && res.darktube_token) {
      currentUser = res.darktube_user;
      currentToken = res.darktube_token;
      renderAuthState(true);
    } else {
      renderAuthState(false);
    }
  });

  // 2. Auth State Renderer
  function renderAuthState(isLoggedIn) {
    if (isLoggedIn && currentUser) {
      userLoggedInView.classList.remove('hidden');
      userLoggedOutView.classList.add('hidden');
      userDisplayName.textContent = currentUser.name || 'Minha Conta';
      userDisplayEmail.textContent = currentUser.email || '';
      userAvatarInitial.textContent = (currentUser.name || currentUser.email || 'D').charAt(0).toUpperCase();
      statusText.textContent = `Logado: ${currentUser.name || currentUser.email}`;
    } else {
      userLoggedInView.classList.add('hidden');
      userLoggedOutView.classList.remove('hidden');
      loginErrorMsg.classList.add('hidden');
    }
  }

  // 3. Handle Login
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = loginEmailInput.value.trim();
    const password = loginPasswordInput.value;

    if (!email || !password) return;

    loginSubmitBtn.disabled = true;
    loginSubmitBtn.textContent = 'Conectando...';
    loginErrorMsg.classList.add('hidden');

    try {
      const endpoint = `${DARKTUBE_BASE_URL}/api/auth/extension-login`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });

      const data = await res.json();

      if (data.success && data.token && data.user) {
        currentUser = data.user;
        currentToken = data.token;

        chrome.storage.local.set({
          darktube_user: data.user,
          darktube_token: data.token,
          darktube_api_url: DARKTUBE_BASE_URL
        }, () => {
          loginPasswordInput.value = '';
          renderAuthState(true);
        });
      } else {
        throw new Error(data.error || 'Credenciais inválidas.');
      }
    } catch (err) {
      console.error(err);
      loginErrorMsg.textContent = err.message || 'Falha ao conectar no DarkTube.';
      loginErrorMsg.classList.remove('hidden');
    } finally {
      loginSubmitBtn.disabled = false;
      loginSubmitBtn.textContent = 'Entrar na Conta';
    }
  });

  // 4. Handle Logout
  logoutBtn.addEventListener('click', () => {
    chrome.storage.local.remove(['darktube_user', 'darktube_token'], () => {
      currentUser = null;
      currentToken = null;
      renderAuthState(false);
      statusText.textContent = 'Pronto para minerar';
    });
  });

  // Helper for Self-Healing Tab Communication (Dynamic Script Injection Fallback)
  async function sendMessageToTab(tabId, message) {
    return new Promise((resolve) => {
      chrome.tabs.sendMessage(tabId, message, async (res) => {
        if (chrome.runtime.lastError || !res) {
          try {
            const tab = await chrome.tabs.get(tabId);
            if (!tab?.url || tab.url.startsWith('chrome://') || tab.url.startsWith('edge://') || tab.url.startsWith('vivaldi://')) {
              return resolve(null);
            }

            let scriptFile = 'content/instagram.js';
            if (tab.url.includes('tiktok.com')) scriptFile = 'content/tiktok.js';
            else if (tab.url.includes('youtube.com')) scriptFile = 'content/youtube.js';
            else if (tab.url.includes('x.com') || tab.url.includes('twitter.com')) scriptFile = 'content/twitter.js';

            await chrome.scripting.executeScript({
              target: { tabId },
              files: [scriptFile]
            });
            await chrome.scripting.insertCSS({
              target: { tabId },
              files: ['content/content.css']
            }).catch(() => {});

            // Retry communication after dynamic script injection
            setTimeout(() => {
              chrome.tabs.sendMessage(tabId, message, (secondRes) => {
                if (chrome.runtime.lastError) {
                  resolve(null);
                } else {
                  resolve(secondRes);
                }
              });
            }, 300);
          } catch {
            resolve(null);
          }
        } else {
          resolve(res);
        }
      });
    });
  }

  // 5. Scan current active tab
  async function scanCurrentTab() {
    statusText.textContent = 'Escaneando página & perfil...';
    videosListEl.innerHTML = '<div class="empty-state"><span>Procurando posts e reels na página...</span></div>';

    // Animate refresh button
    if (refreshBtn) {
      refreshBtn.classList.add('loading');
      refreshBtn.setAttribute('disabled', 'disabled');
    }

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) {
        statusText.textContent = 'Nenhuma aba ativa';
        return;
      }

      const response = await sendMessageToTab(tab.id, { action: 'GET_PAGE_VIDEOS' });

      if (!response || !response.videos) {
        rawDetectedVideos = [];
        applyFilterAndRender();
        statusText.textContent = currentUser ? `Logado: ${currentUser.name}` : 'Pronto para minerar';
        return;
      }

      rawDetectedVideos = response.videos || [];
      applyFilterAndRender();

      const profileName = response.profile?.handle || response.profile?.name;
      statusText.textContent = profileName && profileName !== '@instagram'
        ? `${rawDetectedVideos.length} post(s) em ${profileName}`
        : `${rawDetectedVideos.length} post(s) detectado(s)`;
    } catch (err) {
      console.error(err);
      statusText.textContent = 'Erro ao escanear';
    } finally {
      if (refreshBtn) {
        refreshBtn.classList.remove('loading');
        refreshBtn.removeAttribute('disabled');
      }
    }
  }

  // 6. Filter & Sorting Logic
  function applyFilterAndRender() {
    let list = [...rawDetectedVideos];

    if (currentFilter === 'likes') {
      list.sort((a, b) => (b.metrics?.likes || 0) - (a.metrics?.likes || 0));
    } else if (currentFilter === 'comments') {
      list.sort((a, b) => (b.metrics?.comments || 0) - (a.metrics?.comments || 0));
    } else if (currentFilter === 'views') {
      list.sort((a, b) => (b.metrics?.views || 0) - (a.metrics?.views || 0));
    } else if (currentFilter === 'top3') {
      list.sort((a, b) => {
        const scoreA = (a.metrics?.likes || 0) + ((a.metrics?.comments || 0) * 3) + (a.metrics?.views || 0);
        const scoreB = (b.metrics?.likes || 0) + ((b.metrics?.comments || 0) * 3) + (b.metrics?.views || 0);
        return scoreB - scoreA;
      });
      list = list.slice(0, 3);
    }

    displayedVideos = list;
    renderList();
  }

  function formatCount(n) {
    if (!n || isNaN(n)) return '0';
    if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
    return String(n);
  }

  function renderList() {
    videoCountEl.textContent = displayedVideos.length;
    actionCountLabel.textContent = currentFilter === 'top3'
      ? 'top 3 posts virais selecionados'
      : `${rawDetectedVideos.length} post(s) detectado(s)`;

    captureAllBtn.disabled = displayedVideos.length === 0;
    captureBtnText.textContent = currentFilter === 'top3'
      ? 'Capturar Top 3 Virais ao DarkTube'
      : `Capturar ${displayedVideos.length} Posts ao DarkTube`;

    if (displayedVideos.length === 0) {
      videosListEl.innerHTML = `
        <div class="empty-state">
          <p class="empty-title">Nenhum post detectado</p>
          <span class="empty-desc">Abra qualquer perfil, feed ou reel no Instagram, TikTok, Shorts ou X.</span>
        </div>
      `;
      return;
    }

    videosListEl.innerHTML = '';
    displayedVideos.forEach((post, idx) => {
      const item = document.createElement('div');
      item.className = 'video-item';

      const typeLabel = post.type === 'reel' ? '🎬 Reel' : post.type === 'carousel' ? '📸 Carrossel' : '🖼️ Post';
      const typeClass = post.type === 'reel' ? 'type-reel' : post.type === 'carousel' ? 'type-carousel' : 'type-post';

      const likesCount = formatCount(post.metrics?.likes);
      const commentsCount = formatCount(post.metrics?.comments);

      item.innerHTML = `
        <div class="video-item-left">
          ${post.thumbnailUrl ? `<img src="${post.thumbnailUrl}" class="video-thumb" referrerpolicy="no-referrer" alt="" onerror="this.style.display='none'; if(this.nextElementSibling) this.nextElementSibling.style.display='flex';" /><div class="video-thumb fallback-thumb" style="display:none; align-items:center; justify-content:center; background:#181820; font-size:16px;">🎬</div>` : '<div class="video-thumb fallback-thumb" style="display:flex; align-items:center; justify-content:center; background:#181820; font-size:16px;">🎬</div>'}
          <div class="video-meta">
            <div class="video-top-row">
              <span class="video-author">${post.authorHandle || post.authorName || 'Criador'}</span>
              <span class="type-pill ${typeClass}">${typeLabel}</span>
            </div>
            <span class="video-caption" title="${post.originalCaption || ''}">${post.originalCaption || post.url}</span>
            <div class="metrics-row">
              <span class="metric-item metric-likes">❤️ ${likesCount}</span>
              <span class="metric-item metric-comments">💬 ${commentsCount}</span>
            </div>
          </div>
        </div>
        <button class="btn-send-single" data-idx="${idx}">
          ⚡ Enviar
        </button>
      `;

      const sendBtn = item.querySelector('.btn-send-single');
      sendBtn.addEventListener('click', () => sendItems([post], sendBtn));

      videosListEl.appendChild(item);
    });
  }

  // 7. Send Items with User Token + Browser Cookies
  async function sendItems(items, btnElement) {
    if (btnElement) {
      btnElement.disabled = true;
      btnElement.textContent = '⏳ Enviando...';
    }

    try {
      const endpoint = `${DARKTUBE_BASE_URL}/api/dark-clips/import`;

      const headers = { 'Content-Type': 'application/json' };
      if (currentToken) {
        headers['Authorization'] = `Bearer ${currentToken}`;
      }

      // Captura os cookies do Instagram do navegador para autenticar o download
      const sessionCookies = await getInstagramCookies();
      if (sessionCookies.length > 0) {
        statusText.textContent = `🍪 Usando ${sessionCookies.length} cookies da sessão...`;
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          platform: items[0]?.platform || 'instagram',
          items,
          userId: currentUser?.id || null,
          sessionCookies
        })
      });

      const data = await res.json();

      if (data.success) {
        if (btnElement) {
          btnElement.textContent = '✅ Enviado!';
          btnElement.style.color = '#10b981';
          btnElement.style.borderColor = '#10b981';
        }
        statusText.textContent = `✅ ${items.length} post(s) enviado(s) ao DarkTube!`;
      } else {
        throw new Error(data.error || 'Falha ao importar');
      }
    } catch (err) {
      console.error(err);
      if (btnElement) {
        btnElement.textContent = '❌ Erro';
        btnElement.disabled = false;
      }
      statusText.textContent = '❌ Erro de conexão com DarkTube';
    }
  }

  captureAllBtn.addEventListener('click', () => {
    if (displayedVideos.length > 0) {
      sendItems(displayedVideos, captureAllBtn);
    }
  });

  // Filter clicks
  filterPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      filterPills.forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      currentFilter = pill.getAttribute('data-filter') || 'all';
      applyFilterAndRender();
    });
  });

  // Auto-Miner Action (Infinite Scroll & Session Accumulator)
  const autoMineBtn = document.getElementById('auto-mine-btn');
  let isMiningState = false;

  autoMineBtn?.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;

    if (isMiningState) {
      await sendMessageToTab(tab.id, { action: 'STOP_AUTO_MINE' });
      isMiningState = false;
      autoMineBtn.classList.remove('mining');
      autoMineBtn.innerHTML = '<span>🚀 Rastrear Mais</span>';
      return;
    }

    isMiningState = true;
    autoMineBtn.classList.add('mining');
    autoMineBtn.innerHTML = '<span>⏳ Rastreando...</span>';
    statusText.textContent = 'Auto-minerando perfil no Instagram...';

    try {
      await sendMessageToTab(tab.id, { action: 'START_AUTO_MINE', targetCount: 48 });

      let pollCount = 0;
      const pollInterval = setInterval(async () => {
        pollCount++;
        const response = await sendMessageToTab(tab.id, { action: 'GET_PAGE_VIDEOS' });

        if (response && response.videos) {
          rawDetectedVideos = response.videos;
          applyFilterAndRender();
          statusText.textContent = `🚀 Minerados: ${rawDetectedVideos.length} posts`;
        }

        if (pollCount >= 15 || !isMiningState) {
          clearInterval(pollInterval);
          isMiningState = false;
          autoMineBtn.classList.remove('mining');
          autoMineBtn.innerHTML = '<span>🚀 Rastrear Mais</span>';
        }
      }, 800);
    } catch (e) {
      console.error(e);
      isMiningState = false;
      autoMineBtn.classList.remove('mining');
      autoMineBtn.innerHTML = '<span>🚀 Rastrear Mais</span>';
    }
  });

  refreshBtn.addEventListener('click', () => {
    scanCurrentTab();
  });

  // Initial tab scan
  scanCurrentTab();
});


// ── Google Flow (agente) ──
document.addEventListener('DOMContentLoaded', () => {
  const en = document.getElementById('flow-enabled');
  const live = document.getElementById('flow-live');
  const st = document.getElementById('flow-status');
  const alwaysGhost = document.getElementById('flow-always-ghost');
  const btn = document.getElementById('flow-scan-btn');
  if (!en || !live || !st || !btn) return;
  const LABEL = {
    desligado: 'Desligado.', sem_aba: 'Abra o Google Flow em uma aba.', sem_projeto: 'Abra um projeto do Flow.',
    ensaio: 'Ensaio: lê a conta, não gera nada.', aguardando: 'Aguardando trabalho.', gerando: 'Gerando no Flow...',
    ocupado: 'Página ocupada.', concluido: 'Último job concluído.', falhou: 'Último job falhou.', erro: 'Erro.',
  };
  // Linha de diagnostico: versao da extensao e resultado do ultimo envio de logs para o darktube.
  let logLine = '';
  const renderLog = (ls) => {
    const v = chrome.runtime.getManifest().version;
    if (!ls) logLine = `v${v} · logs: nenhum envio ainda`;
    else {
      const hh = new Date(ls.at).toLocaleTimeString('pt-BR');
      logLine = ls.off
        ? `v${v} · logs: pausados (agente desligado)`
        : `v${v} · logs: ${ls.ok ? 'enviados' : 'FALHA ' + (ls.status || ls.err || '')} às ${hh}`;
    }
  };
  let lastStatus = null;
  let staleMsg = '';
  const render = (s) => {
    lastStatus = s;
    const base = !s ? 'Desligado.' : (LABEL[s.state] || s.state) + (s.msg ? ' ' + s.msg : '');
    st.textContent = (staleMsg ? staleMsg + ' ' : '') + base + ' ' + logLine;
  };
  // A pagina do popup atualiza sozinha; o segundo plano so ao recarregar a extensao. Avisa se estiverem diferentes.
  chrome.runtime.sendMessage({ type: 'FLOW_HELLO' }, (resp) => {
    const mv = chrome.runtime.getManifest().version;
    if (chrome.runtime.lastError || !resp || !resp.ok) {
      staleMsg = `ATENÇÃO: o segundo plano da extensão está DESATUALIZADO (não responde ao popup v${mv}). Recarregue a extensão em chrome://extensions.`;
    } else if (resp.version !== mv) {
      staleMsg = `ATENÇÃO: segundo plano v${resp.version} ≠ popup v${mv}. Recarregue a extensão em chrome://extensions.`;
    } else {
      staleMsg = '';
    }
    render(lastStatus);
  });
  chrome.storage.local.get(['flow_enabled', 'flow_live', 'flow_always_ghost', 'flow_status', 'flow_logstat'], (r) => {
    en.checked = !!r.flow_enabled;
    live.checked = !!r.flow_live;
    if (alwaysGhost) alwaysGhost.checked = r.flow_always_ghost !== false;
    renderLog(r.flow_logstat);
    render(r.flow_status);
  });
  en.addEventListener('change', () => {
    chrome.storage.local.set({ flow_enabled: en.checked }, () => chrome.runtime.sendMessage({ type: 'FLOW_TICK_NOW' }));
  });
  live.addEventListener('change', () => {
    if (live.checked && !window.confirm('Isto vai gerar vídeos de verdade e gastar créditos da sua conta do Flow. Use uma conta secundária. Continuar?')) {
      live.checked = false;
      return;
    }
    chrome.storage.local.set({ flow_live: live.checked });
  });
  if (alwaysGhost) {
    alwaysGhost.addEventListener('change', () => {
      chrome.storage.local.set({ flow_always_ghost: alwaysGhost.checked });
      if (alwaysGhost.checked) chrome.runtime.sendMessage({ type: 'FLOW_GHOST_WINDOW', action: 'hide' });
    });
  }
  (() => {
  });
  btn.addEventListener('click', () => {
    btn.disabled = true;
    st.textContent = 'Lendo as opções da conta...';
    chrome.runtime.sendMessage({ type: 'FLOW_SCAN_NOW' }, (resp) => {
      void chrome.runtime.lastError;
      btn.disabled = false;
      st.textContent = resp && resp.ok ? 'Conta lida e enviada ao darktube.' : (resp && resp.error) || 'Não foi possível ler a conta.';
    });
  });
  const snapBtn = document.getElementById('flow-snap-btn');
  if (snapBtn) {
    snapBtn.addEventListener('click', () => {
      snapBtn.disabled = true;
      st.textContent = 'Retrato em 6 segundos: deixe a página do Flow no estado que quer registrar...';
      chrome.runtime.sendMessage({ type: 'FLOW_SNAPSHOT_NOW', delayMs: 6000 }, (resp) => {
        void chrome.runtime.lastError;
        snapBtn.disabled = false;
        st.textContent = resp && resp.ok
          ? `Retrato enviado ao log do darktube (${resp.partes} parte(s)).`
          : (resp && resp.error) || 'Não foi possível salvar o retrato.';
      });
    });
  }
  const upBtn = document.getElementById('flow-upload-test-btn');
  if (upBtn) {
    upBtn.addEventListener('click', () => {
      upBtn.disabled = true;
      st.textContent = 'Testando o envio de uma imagem de teste para o Flow...';
      chrome.runtime.sendMessage({ type: 'FLOW_UPLOAD_TEST_NOW' }, (resp) => {
        void chrome.runtime.lastError;
        upBtn.disabled = false;
        st.textContent = resp && resp.ok
          ? 'Teste de envio: ' + (resp.result || 'concluído') + ' (detalhes no log do darktube).'
          : (resp && resp.error) || 'O teste de envio não respondeu.';
      });
    });
  }
  const ghostBtn = document.getElementById('flow-ghost-btn');
  if (ghostBtn) {
    chrome.runtime.sendMessage({ type: 'FLOW_GHOST_STATUS' }, (resp) => {
      void chrome.runtime.lastError;
      if (resp && resp.ok && resp.isGhost) {
        ghostBtn.textContent = '👁️ Trazer Flow para a tela';
      } else {
        ghostBtn.textContent = '👻 Ocultar Flow (Janela Fantasma)';
      }
    });
    ghostBtn.addEventListener('click', () => {
      ghostBtn.disabled = true;
      chrome.runtime.sendMessage({ type: 'FLOW_GHOST_WINDOW' }, (resp) => {
        void chrome.runtime.lastError;
        ghostBtn.disabled = false;
        if (resp && resp.ok) {
          ghostBtn.textContent = resp.isGhost ? '👁️ Trazer Flow para a tela' : '👻 Ocultar Flow (Janela Fantasma)';
          st.textContent = resp.isGhost
            ? 'Janela Fantasma ativada: o Flow está rodando fora da tela, sem congelar.'
            : 'Flow restaurado para a tela.';
        } else {
          st.textContent = (resp && resp.error) || 'Não foi possível mover a janela do Flow.';
        }
      });
    });
  }
  const ownBtn = document.getElementById('flow-own-window-btn');
  if (ownBtn) {
    ownBtn.addEventListener('click', () => {
      ownBtn.disabled = true;
      chrome.runtime.sendMessage({ type: 'FLOW_OWN_WINDOW' }, (resp) => {
        void chrome.runtime.lastError;
        ownBtn.disabled = false;
        st.textContent = resp && resp.ok
          ? (resp.ja ? 'O Flow já está sozinho na janela dele. Deixe-a aberta e sem minimizar.' : 'Flow movido para uma janela própria. Deixe-a aberta e sem minimizar.')
          : (resp && resp.error) || 'Não consegui mover a aba do Flow.';
      });
    });
  }
  const labBtn = document.getElementById('flow-click-lab-btn');
  if (labBtn) {
    labBtn.addEventListener('click', () => {
      labBtn.disabled = true;
      st.textContent = 'Testando os caminhos de clique no botão de gerar (até 1 min)...';
      chrome.runtime.sendMessage({ type: 'FLOW_CLICK_LAB_NOW' }, (resp) => {
        void chrome.runtime.lastError;
        labBtn.disabled = false;
        st.textContent = resp && resp.ok
          ? 'Teste de clique: ' + (resp.result || 'concluído') + ' (detalhes no log do darktube).'
          : (resp && resp.error) || 'O teste de clique não respondeu.';
      });
    });
  }
  const atBtn = document.getElementById('flow-attach-test-btn');
  if (atBtn) {
    atBtn.addEventListener('click', () => {
      atBtn.disabled = true;
      st.textContent = 'Testando anexar a imagem de teste como referência...';
      chrome.runtime.sendMessage({ type: 'FLOW_ATTACH_TEST_NOW' }, (resp) => {
        void chrome.runtime.lastError;
        atBtn.disabled = false;
        st.textContent = resp && resp.ok
          ? 'Teste de anexar: ' + (resp.result || 'concluído') + ' (detalhes no log do darktube).'
          : (resp && resp.error) || 'O teste de anexar não respondeu.';
      });
    });
  }
  chrome.storage.onChanged.addListener((ch) => {
    if (ch.flow_logstat) {
      renderLog(ch.flow_logstat.newValue);
      render(lastStatus);
    }
    if (ch.flow_status) render(ch.flow_status.newValue);
  });
});


// ── Janela Flutuante (Popout) ──
document.addEventListener('DOMContentLoaded', () => {
  const popoutBtn = document.getElementById('popout-btn');
  if (!popoutBtn) return;
  if (window.location.search.includes('popout=1')) {
    document.body.classList.add('is-popout');
    popoutBtn.style.display = 'none';
  } else {
    popoutBtn.addEventListener('click', () => {
      chrome.windows.create({
        url: chrome.runtime.getURL('popup/popup.html?popout=1'),
        type: 'popup',
        width: 440,
        height: 700,
        focused: true
      });
      window.close();
    });
  }
});


// ── Agente Social Residencial (IG / TikTok / Facebook / YouTube) ──
document.addEventListener('DOMContentLoaded', () => {
  const en = document.getElementById('social-enabled');
  const live = document.getElementById('social-live');
  const ghost = document.getElementById('social-always-ghost');
  const st = document.getElementById('social-status');
  const btn = document.getElementById('social-check-btn');
  const plEls = {
    instagram: document.getElementById('social-pl-instagram'),
    tiktok: document.getElementById('social-pl-tiktok'),
    facebook: document.getElementById('social-pl-facebook'),
    youtube: document.getElementById('social-pl-youtube'),
  };
  if (!en || !live || !st || !btn) return;

  const LABEL = {
    desligado: 'Desligado.',
    ensaio: 'Ensaio (não clica no botão final).',
    aguardando: 'Aguardando fila.',
    executando: 'Executando job...',
    concluido: 'Último job concluído.',
    falhou: 'Último job falhou.',
    erro: 'Erro.',
  };

  const render = (s) => {
    if (!s) {
      st.textContent = 'Desligado.';
      return;
    }
    const hh = s.at ? ' · ' + new Date(s.at).toLocaleTimeString('pt-BR') : '';
    st.textContent = (LABEL[s.state] || s.state) + (s.msg ? ' ' + s.msg : '') + hh;
  };

  const savePlatforms = () => {
    const social_platforms = {
      instagram: !plEls.instagram || plEls.instagram.checked,
      tiktok: !plEls.tiktok || plEls.tiktok.checked,
      facebook: !plEls.facebook || plEls.facebook.checked,
      youtube: !plEls.youtube || plEls.youtube.checked,
    };
    chrome.storage.local.set({ social_platforms });
  };

  chrome.storage.local.get(
    ['social_enabled', 'social_live', 'social_always_ghost', 'social_platforms', 'social_status'],
    (r) => {
      en.checked = !!r.social_enabled;
      live.checked = !!r.social_live;
      if (ghost) ghost.checked = r.social_always_ghost !== false;
      const p = r.social_platforms && typeof r.social_platforms === 'object' ? r.social_platforms : {};
      Object.keys(plEls).forEach((k) => {
        if (plEls[k]) plEls[k].checked = p[k] !== false;
      });
      render(r.social_status);
    },
  );

  en.addEventListener('change', () => {
    chrome.storage.local.set({ social_enabled: en.checked }, () => {
      chrome.runtime.sendMessage({ type: 'SOCIAL_TICK_NOW' });
    });
  });

  live.addEventListener('change', () => {
    if (
      live.checked &&
      !window.confirm('Isto vai publicar e alterar privacidade DE VERDADE nas contas logadas neste Chrome. Continuar?')
    ) {
      live.checked = false;
      return;
    }
    chrome.storage.local.set({ social_live: live.checked });
  });

  if (ghost) {
    ghost.addEventListener('change', () => {
      chrome.storage.local.set({ social_always_ghost: ghost.checked });
    });
  }

  Object.values(plEls).forEach((el) => {
    if (el) el.addEventListener('change', savePlatforms);
  });

  btn.addEventListener('click', () => {
    btn.disabled = true;
    st.textContent = 'Verificando fila social...';
    chrome.runtime.sendMessage({ type: 'SOCIAL_TICK_NOW' }, () => {
      void chrome.runtime.lastError;
      btn.disabled = false;
    });
  });

  chrome.storage.onChanged.addListener((ch) => {
    if (ch.social_status) render(ch.social_status.newValue);
  });
});


// ── Abas do Popup (Social / Flow / Minerar) ──
document.addEventListener('DOMContentLoaded', () => {
  const tabs = Array.from(document.querySelectorAll('.popup-tab'));
  const panes = Array.from(document.querySelectorAll('.popup-tab-pane'));
  if (!tabs.length || !panes.length) return;

  const activate = (name, save) => {
    const valid = tabs.some((t) => t.dataset.tab === name) ? name : 'social';
    tabs.forEach((t) => t.classList.toggle('active', t.dataset.tab === valid));
    panes.forEach((p) => p.classList.toggle('active', p.dataset.pane === valid));
    if (save) chrome.storage.local.set({ popup_active_tab: valid });
  };

  chrome.storage.local.get(['popup_active_tab'], (r) => {
    activate(r.popup_active_tab || 'social', false);
  });

  tabs.forEach((btn) => {
    btn.addEventListener('click', () => activate(btn.dataset.tab, true));
  });
});
