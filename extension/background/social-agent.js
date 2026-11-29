// Dark Clips Companion: Agente Social Residencial (service worker).
// Consome a fila /api/social/agent/* e executa postagens e privacidade/arquivamento
// direto no navegador do usuário (IP residencial real, sem coligação com a VPS).
// Por padrão roda em modo ENSAIO (não clica no botão final). Publicar de verdade exige ligar no popup.

const SOCIAL_VERSION = '1.3.37';
const SOCIAL_ALARM = 'social-tick';
const SOCIAL_JOB_TIMEOUT_MS = 10 * 60 * 1000;
const SOCIAL_MAX_MEDIA_BYTES = 60 * 1024 * 1024;
const SOCIAL_DEFAULT_BASE = 'https://darktube.fjt-solutions.com';
const SOCIAL_ALL_PLATFORMS = ['instagram', 'tiktok', 'facebook', 'youtube'];

let socialTicking = false;

async function socialCfg() {
  const r = await chrome.storage.local.get([
    'darktube_api_url',
    'darktube_token',
    'social_enabled',
    'social_live',
    'social_always_ghost',
    'social_platforms',
    'social_current',
  ]);
  const base = String(r.darktube_api_url || SOCIAL_DEFAULT_BASE).replace(/\/+$/, '');
  const platformsMap = r.social_platforms && typeof r.social_platforms === 'object'
    ? r.social_platforms
    : { instagram: true, tiktok: true, facebook: true, youtube: true };
  const enabledPlatforms = SOCIAL_ALL_PLATFORMS.filter((p) => platformsMap[p] !== false);
  return {
    base,
    darktube_token: r.darktube_token || '',
    social_enabled: !!r.social_enabled,
    social_live: !!r.social_live,
    social_always_ghost: r.social_always_ghost !== false,
    platformsMap,
    enabledPlatforms,
    social_current: r.social_current || null,
  };
}

async function socialSetStatus(state, msg) {
  await chrome.storage.local.set({
    social_status: { state, at: Date.now(), msg: String(msg || '').slice(0, 240) },
  });
}

async function socialApi(path, method, body) {
  const c = await socialCfg();
  if (!c.darktube_token) throw new Error('Faça login na sua conta DarkTube no popup.');
  const res = await fetch(c.base + path, {
    method: method || 'GET',
    headers: {
      Authorization: 'Bearer ' + c.darktube_token,
      'Content-Type': 'application/json',
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error('Sessão DarkTube expirada. Faça login novamente no popup.');
  if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
  return data;
}

function socialResolveTargetUrl(job) {
  const platform = String(job.platform || '').toLowerCase();
  const action = String(job.action || 'publish').toLowerCase();
  const payload = job.payload || {};

  if (platform === 'instagram') {
    return 'https://www.instagram.com/';
  }
  if (platform === 'tiktok') {
    if (action === 'publish') return 'https://www.tiktok.com/tiktokstudio/upload?from=webapp';
    if (payload.postUrl) return String(payload.postUrl);
    return 'https://www.tiktok.com/tiktokstudio/content';
  }
  if (platform === 'facebook') {
    if (action === 'publish') return 'https://business.facebook.com/latest/reels_composer';
    if (payload.postUrl) return String(payload.postUrl);
    return 'https://business.facebook.com/latest/posts/published_posts';
  }
  if (platform === 'youtube') {
    if (action === 'publish') return 'https://studio.youtube.com/';
    if (payload.postUrl) {
      const m = String(payload.postUrl).match(/(?:v=|youtu\.be\/|shorts\/|video\/)([A-Za-z0-9_-]{11})/);
      if (m) return `https://studio.youtube.com/video/${m[1]}/edit`;
      return String(payload.postUrl);
    }
    if (payload.mediaId) return `https://studio.youtube.com/video/${payload.mediaId}/edit`;
    return 'https://studio.youtube.com/';
  }
  return 'https://www.instagram.com/';
}

function socialWaitTabComplete(tabId, timeoutMs) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      chrome.tabs.onUpdated.removeListener(onUpd);
      clearTimeout(timer);
      resolve();
    };
    const onUpd = (id, info) => {
      if (id === tabId && info.status === 'complete') finish();
    };
    chrome.tabs.onUpdated.addListener(onUpd);
    const timer = setTimeout(finish, timeoutMs || 25000);
    chrome.tabs.get(tabId, (tab) => {
      void chrome.runtime.lastError;
      if (tab && tab.status === 'complete') finish();
    });
  });
}

async function socialOpenJobWindow(url, ghost) {
  const createOpts = {
    url,
    focused: !ghost,
    width: 1200,
    height: 860,
    state: 'normal',
  };
  const win = await chrome.windows.create(createOpts);
  const tab = win && win.tabs && win.tabs[0];
  if (!tab) throw new Error('Não foi possível abrir aba para o job social.');

  if (ghost && win && win.id != null) {
    const gLeft = typeof GHOST_LEFT === 'number' ? GHOST_LEFT : -10000;
    const gTop = typeof GHOST_TOP === 'number' ? GHOST_TOP : -10000;
    try {
      await chrome.windows.update(win.id, {
        state: 'normal',
        left: gLeft,
        top: gTop,
        width: 1200,
        height: 860,
        focused: false,
      });
    } catch (_) {}
  }

  await socialWaitTabComplete(tab.id, 30000);
  if (typeof flowInjectMainSpoof === 'function') {
    try {
      await flowInjectMainSpoof(tab.id);
    } catch (_) {}
  }
  return { windowId: win.id, tabId: tab.id };
}

async function socialCloseWindowSafe(windowId) {
  if (windowId == null) return;
  try {
    await chrome.windows.remove(windowId);
  } catch (_) {}
}

function socialSendToTab(tabId, msg) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, msg, (resp) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, noReceiver: true, error: chrome.runtime.lastError.message });
      } else {
        resolve(resp || { ok: false, error: 'Sem resposta da aba.' });
      }
    });
  });
}

async function socialAsk(tabId, msg) {
  let resp = await socialSendToTab(tabId, msg);
  if (resp && resp.noReceiver && chrome.scripting) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['content/social-publisher.js'],
      });
      await new Promise((r) => setTimeout(r, 400));
      resp = await socialSendToTab(tabId, msg);
    } catch (e) {
      return { ok: false, error: 'Falha ao injetar social-publisher.js: ' + String((e && e.message) || e) };
    }
  }
  return resp;
}

async function socialFinalizeJob(jobId, payload) {
  const c = await socialCfg();
  const cur = c.social_current;
  try {
    await socialApi('/api/social/agent/complete', 'POST', {
      jobId,
      status: payload.status === 'completed' ? 'completed' : 'failed',
      publishedUrl: payload.publishedUrl || null,
      result: payload.result || null,
      error: payload.error || null,
      dryRun: !!payload.dryRun,
    });
    if (payload.status === 'completed') {
      await socialSetStatus(
        payload.dryRun ? 'ensaio' : 'concluido',
        payload.dryRun
          ? `Ensaio OK (${cur ? cur.platform : ''}). Nenhum clique final enviado.`
          : `Concluído (${cur ? cur.platform : ''}).`,
      );
    } else {
      await socialSetStatus('falhou', payload.error || 'Job falhou.');
    }
  } catch (e) {
    await socialSetStatus('erro', String((e && e.message) || e));
  } finally {
    if (cur && cur.jobId === jobId && cur.windowId != null) {
      await socialCloseWindowSafe(cur.windowId);
    }
    if (!cur || cur.jobId === jobId) {
      await chrome.storage.local.remove(['social_current']);
    }
  }
}

async function socialTick() {
  if (socialTicking) return;
  socialTicking = true;
  try {
    const c = await socialCfg();
    if (!c.social_enabled) {
      await socialSetStatus('desligado', 'Ative para processar postagens/privacidade residenciais.');
      return;
    }
    if (!c.darktube_token) {
      await socialSetStatus('erro', 'Faça login na conta DarkTube no popup.');
      return;
    }
    if (c.enabledPlatforms.length === 0) {
      await socialSetStatus('aguardando', 'Selecione ao menos uma rede social.');
      return;
    }

    // 1. Heartbeat na VPS
    const hb = await socialApi('/api/social/agent/heartbeat', 'POST', {
      executor: 'extension',
      version: SOCIAL_VERSION,
      platforms: c.enabledPlatforms,
      mode: c.social_live ? 'live' : 'ensaio',
    });

    // 2. Watchdog de job em andamento
    if (c.social_current) {
      const elapsed = Date.now() - Number(c.social_current.startedAt || 0);
      if (elapsed > SOCIAL_JOB_TIMEOUT_MS) {
        await socialFinalizeJob(c.social_current.jobId, {
          status: 'failed',
          error: 'Timeout (10 min) executando job social na extensão.',
          dryRun: !c.social_live,
        });
      }
      return;
    }

    // 3. Puxar próximo job pendente compatível
    const qs = new URLSearchParams({
      executor: 'extension',
      platforms: c.enabledPlatforms.join(','),
      dryRun: c.social_live ? 'false' : 'true',
    });
    const next = await socialApi('/api/social/agent/next?' + qs.toString(), 'GET');
    const job = next && next.job;
    if (!job) {
      const pCount = Number(hb && hb.pendingCount) || 0;
      await socialSetStatus(
        c.social_live ? 'aguardando' : 'ensaio',
        pCount > 0 ? `${pCount} job(s) aguardando horário ou modo Live.` : 'Fila vazia.',
      );
      return;
    }

    // 4. Abrir aba da rede no Chrome do usuário (IP residencial)
    const targetUrl = socialResolveTargetUrl(job);
    await socialSetStatus('executando', `${c.social_live ? 'Executando' : 'Ensaiando'} ${job.action} em ${job.platform}...`);

    let opened;
    try {
      opened = await socialOpenJobWindow(targetUrl, c.social_always_ghost);
    } catch (openErr) {
      await socialFinalizeJob(job.id, {
        status: 'failed',
        error: String((openErr && openErr.message) || openErr),
        dryRun: !c.social_live,
      });
      return;
    }

    await chrome.storage.local.set({
      social_current: {
        jobId: job.id,
        platform: job.platform,
        action: job.action,
        windowId: opened.windowId,
        tabId: opened.tabId,
        startedAt: Date.now(),
        dryRun: !c.social_live,
      },
    });

    const resp = await socialAsk(opened.tabId, {
      type: 'SOCIAL_RUN_JOB',
      job,
      live: c.social_live,
    });

    if (!resp || !resp.started) {
      await socialFinalizeJob(job.id, {
        status: 'failed',
        error: (resp && resp.error) || 'A aba da rede social não iniciou o job.',
        dryRun: !c.social_live,
      });
    }
  } catch (err) {
    await socialSetStatus('erro', String((err && err.message) || err));
  } finally {
    socialTicking = false;
  }
}

async function socialTrustedClick(tabId, x, y) {
  if (!chrome.debugger || tabId == null) return { ok: false, error: 'debugger indisponível' };
  const target = { tabId };
  try {
    await chrome.debugger.attach(target, '1.3');
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  } finally {
    try {
      await chrome.debugger.detach(target);
    } catch (_) {}
  }
}

function socialBlobToB64(blob) {
  if (typeof flowBlobToB64 === 'function') return flowBlobToB64(blob);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const s = String(reader.result || '');
      const idx = s.indexOf(',');
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// Alarme periódico (a cada 30s)
chrome.alarms.create(SOCIAL_ALARM, { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm && alarm.name === SOCIAL_ALARM) {
    socialTick();
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string' || !msg.type.startsWith('SOCIAL_')) return;

  if (msg.type === 'SOCIAL_HELLO') {
    sendResponse({ ok: true, version: SOCIAL_VERSION });
    return;
  }

  if (msg.type === 'SOCIAL_TICK_NOW') {
    socialTick().finally(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg.type === 'SOCIAL_FETCH_MEDIA') {
    (async () => {
      try {
        const c = await socialCfg();
        const rawUrl = String(msg.url || '').trim();
        if (!rawUrl) return sendResponse({ ok: false, error: 'URL de mídia vazia.' });

        const resolvedUrl = /^https?:/i.test(rawUrl)
          ? rawUrl
          : c.base + (rawUrl.startsWith('/') ? rawUrl : '/' + rawUrl);

        // Envia Bearer SOMENTE para a origem do DarkTube (nunca vazar token para domínios externos)
        const headers = {};
        try {
          if (c.darktube_token && new URL(resolvedUrl).origin === new URL(c.base).origin) {
            headers.Authorization = 'Bearer ' + c.darktube_token;
          }
        } catch (_) {}

        const res = await fetch(resolvedUrl, { headers });
        if (!res.ok) return sendResponse({ ok: false, error: 'HTTP ' + res.status + ' ao baixar mídia.' });
        const blob = await res.blob();
        if (blob.size > SOCIAL_MAX_MEDIA_BYTES) {
          return sendResponse({ ok: false, error: `Mídia excede limite de 60 MB (${Math.round(blob.size / 1048576)} MB).` });
        }
        const b64 = await socialBlobToB64(blob);
        sendResponse({ ok: true, mime: blob.type || 'video/mp4', b64, size: blob.size });
      } catch (e) {
        sendResponse({ ok: false, error: String((e && e.message) || e).slice(0, 160) });
      }
    })();
    return true;
  }

  if (msg.type === 'SOCIAL_TRUSTED_CLICK') {
    const tabId = sender && sender.tab && sender.tab.id;
    socialTrustedClick(tabId, Number(msg.x) || 0, Number(msg.y) || 0).then(sendResponse);
    return true;
  }

  if (msg.type === 'SOCIAL_JOB_RESULT') {
    const res = msg.result || {};
    socialFinalizeJob(msg.jobId, {
      status: res.ok ? 'completed' : 'failed',
      publishedUrl: res.publishedUrl || null,
      result: res,
      error: res.ok ? null : (res.error || 'Falha no publicador social.'),
      dryRun: !!res.dryRun,
    }).finally(() => sendResponse({ ok: true }));
    return true;
  }
});
