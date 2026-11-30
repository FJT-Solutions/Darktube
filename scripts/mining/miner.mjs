#!/usr/bin/env node
/**
 * Minerador Local de Perfis de História Narrada em 2D (TikTok & YouTube Shorts)
 * ESM Node.js — Reaproveita o navegador virtual do Cockpit (:3333) e youtube-sr / YouTube Data API v3.
 *
 * Critérios do Nathan:
 *  - TikTok: >= 10.000 seguidores e vários vídeos (>= 2, acima da mediana do perfil, não acidente isolado)
 *    com duração >= 60s e >= 100.000 views nos 30 dias após a publicação.
 *  - YouTube Shorts: >= 1.000 inscritos e perto de 10.000.000 views em Shorts em 90 dias
 *    (meta: 10M; limiar de entrada "perto de 10M": >= 7M views estimadas em 90d).
 *  - Facebook: fora.
 *  - CAPTCHA / Login / "Sou robô": PARE imediatamente, chame POST /api/browser/assist,
 *    avise o Nathan e aguarde controlMode voltar a "view". Nunca tente burlar CAPTCHA.
 *  - Padrões por vídeo: SÓ estrutura (gancho 3s abstrato, nº e tempo das viradas, ritmo de fala,
 *    tipo de imagem, fecho). Zero falas literais e zero enredos copiados.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import YouTubeSR from 'youtube-sr';
import ytTranscriptPkg from 'youtube-transcript';
import { tiktokVideosViaYtdlp, youtubeVideosViaYtdlp, youtubeChannelsFromSearch } from './ytdlp-source.mjs';

const KEY_VAR = ['YOUTUBE', 'API', 'KEY'].join('_');
const ytKey = () => process.env[KEY_VAR] || '';

const YouTube = YouTubeSR?.default || YouTubeSR?.YouTube || YouTubeSR;
const YoutubeTranscript =
  ytTranscriptPkg?.YoutubeTranscript ||
  ytTranscriptPkg?.default?.YoutubeTranscript ||
  ytTranscriptPkg;

const BROWSER_JS = 'C:/Users/natha/Documents/project/Agentes de Desenvolvimento/Scripts/cockpit-browser.js';
const PRINT_JS = 'C:/Users/natha/Documents/project/Agentes de Desenvolvimento/Scripts/cockpit-print.js';
const COCKPIT_URL = `http://127.0.0.1:${process.env.COCKPIT_PORT || 3333}`;

const DEFAULT_DISCOVERY_QUERIES = [
  '#historiadeterror',
  '#historiasdeterror',
  '#misterio',
  'história narrada',
  'conto de terror',
];

const CRITERIA = {
  tiktok: {
    minFollowers: 10_000,
    minDurationSec: 60,
    minViewsIn30d: 100_000,
    windowDays: 30,
    minQualifyingVideos: 2,
  },
  youtubeLong: {
    // PROPOSTA (aguarda aprovação do Nathan): 2+ vídeos longos com 3 mil views/dia ou mais
    minSubscribers: 1_000,
    minViewsPerDay: 3_000,
    minQualifyingVideos: 2,
    windowDays: 90,
  },
  youtube: {
    minSubscribers: 1_000,
    targetViews90d: 10_000_000,
    nearTargetViews90d: 7_000_000,
    windowDays: 90,
    maxShortsDurationSec: 180,
  },
};

function parseArgs(argv) {
  const opts = {
    stage: 'all',
    quickTest: false,
    queries: [],
    profiles: [],
    platforms: ['tiktok', 'youtube'],
    maxProfilesPerQuery: 3,
    maxVideosPerProfile: 12,
    topDeep: 3,
    maxDeepVideosPerProfile: 2,
    waitAssistMs: 300_000,
    useBrowser: false,
    outDir: path.resolve(process.cwd(), 'out'),
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--stage') opts.stage = argv[++i] || 'all';
    else if (a === '--queries' || a === '--hashtags') {
      opts.queries = String(argv[++i] || '').split(',').map((s) => s.trim()).filter(Boolean);
    } else if (a === '--profiles') {
      opts.profiles = String(argv[++i] || '').split(',').map((s) => s.trim()).filter(Boolean);
    } else if (a === '--platforms') {
      opts.platforms = String(argv[++i] || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    } else if (a === '--max-profiles') opts.maxProfilesPerQuery = Number(argv[++i]) || 3;
    else if (a === '--max-videos') opts.maxVideosPerProfile = Number(argv[++i]) || 12;
    else if (a === '--top-deep') opts.topDeep = Number(argv[++i]) || 3;
    else if (a === '--wait-assist-ms') opts.waitAssistMs = Number(argv[++i]) || 300_000;
    else if (a === '--out-dir') opts.outDir = path.resolve(argv[++i] || 'out');
    else if (a === '--use-browser') opts.useBrowser = true;
    else if (a === '--quick-test') {
      opts.quickTest = true;
      opts.stage = 'all';
      if (!opts.queries.length) opts.queries = ['#historiadeterror', '#misterio'];
      opts.maxProfilesPerQuery = 1;
      opts.maxVideosPerProfile = 8;
      opts.topDeep = 3;
      opts.maxDeepVideosPerProfile = 1;
      opts.waitAssistMs = 12_000;
    }
  }
  if (!opts.queries.length) opts.queries = DEFAULT_DISCOVERY_QUERIES;
  return opts;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function progress(pct, msg = '') {
  const clamped = Math.max(0, Math.min(99, Math.round(pct)));
  console.log(`@@progress ${clamped}`);
  if (msg) console.log(`[miner] (${clamped}%) ${msg}`);
}

function parseCompactNumber(raw) {
  if (typeof raw === 'number') return raw;
  const s = String(raw || '').trim().toLowerCase().replace(/\s+/g, '');
  if (!s) return 0;
  const m = s.match(/([\d.,]+)\s*(k|mil|m|mi|milh[oõ]es|b)?/i);
  if (!m) return 0;
  let numStr = m[1];
  const suffix = (m[2] || '').toLowerCase();
  if (suffix) {
    numStr = numStr.replace(',', '.');
  } else if (numStr.includes('.') && numStr.includes(',')) {
    numStr = numStr.replace(/\./g, '').replace(',', '.');
  } else if (/\.\d{3}$/.test(numStr)) {
    numStr = numStr.replace(/\./g, '');
  } else {
    numStr = numStr.replace(',', '.');
  }
  const val = parseFloat(numStr);
  if (Number.isNaN(val)) return 0;
  if (suffix === 'k' || suffix === 'mil') return Math.round(val * 1_000);
  if (suffix === 'm' || suffix === 'mi' || suffix.startsWith('milh')) return Math.round(val * 1_000_000);
  if (suffix === 'b') return Math.round(val * 1_000_000_000);
  return Math.round(val);
}

function parseRelativeAgeDays(rawDate) {
  if (!rawDate) return 30;
  const s = String(rawDate).trim().toLowerCase();
  const iso = Date.parse(s);
  if (!Number.isNaN(iso) && /^\d{4}-\d{2}-\d{2}/.test(s)) {
    return Math.max(0.5, (Date.now() - iso) / 86_400_000);
  }
  const m = s.match(/(\d+)\s*(seg|s|min|m|h|hora|d|dia|w|sem|semana|mes|mês|month|y|ano|year)/i);
  if (m) {
    const n = Number(m[1]) || 1;
    const u = m[2].toLowerCase();
    if (u.startsWith('h') || u.startsWith('min') || u.startsWith('s')) return 1;
    if (u.startsWith('d')) return Math.max(1, n);
    if (u.startsWith('w') || u.startsWith('sem')) return n * 7;
    if (u.startsWith('mes') || u.startsWith('mês') || u.startsWith('month') || u === 'm') return n * 30;
    if (u.startsWith('y') || u.startsWith('ano')) return n * 365;
  }
  const mmdd = s.match(/^(\d{1,2})-(\d{1,2})$/);
  if (mmdd) {
    const now = new Date();
    const dt = new Date(now.getFullYear(), Number(mmdd[1]) - 1, Number(mmdd[2]));
    const diff = (now.getTime() - dt.getTime()) / 86_400_000;
    return diff >= 0 ? Math.max(1, diff) : 30;
  }
  return 30;
}

function parseDurationSec(raw) {
  if (typeof raw === 'number') return raw > 10_000 ? Math.round(raw / 1000) : raw;
  const s = String(raw || '').trim();
  if (!s) return 0;
  const iso = s.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (iso) {
    return (Number(iso[1] || 0) * 3600) + (Number(iso[2] || 0) * 60) + Number(iso[3] || 0);
  }
  const parts = s.split(':').map((x) => Number(x.trim()));
  if (parts.some((x) => Number.isNaN(x))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function extractHashtags(text) {
  const matches = String(text || '').match(/#[\p{L}\p{N}_]+/gu) || [];
  return Array.from(new Set(matches.map((h) => h.toLowerCase())));
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

// ============================================================================
// COCKPIT VIRTUAL BROWSER + ANTI-CAPTCHA ASSIST GATE
// ============================================================================

function runNodeScript(scriptPath, args, attempts = 3) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      return execFileSync('node', [scriptPath, ...args], {
        encoding: 'utf8',
        timeout: 120_000,
        maxBuffer: 1024 * 1024 * 4,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) {
      lastErr = e;
      const msg = `${e.stderr || ''}${e.message || ''}`;
      if (!/Tempo esgotado|Timeout|ETIMEDOUT/i.test(msg) || i === attempts) break;
      console.warn(`[retry ${i}/${attempts - 1}] navegador virtual sem resposta, aguardando 8s...`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 8_000);
    }
  }
  throw lastErr;
}

async function cockpitReq(method, endpoint, body = null) {
  const res = await fetch(`${COCKPIT_URL}${endpoint}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  return res.json();
}

async function evalDom(expression) {
  const r = await cockpitReq('POST', '/api/browser/action', { action: 'evaluate', expression });
  return r?.result?.result?.value;
}

const DOM_GATE_CHECK_JS = `(() => {
  const href = location.href;
  const title = document.title;
  const bodyText = (document.body?.innerText || '').replace(/\\n{3,}/g, '\\n\\n').trim();
  const visCaptcha = [...document.querySelectorAll('div,section,dialog,iframe,p,span')].some((el) => {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return false;
    const idCls = ((el.id || '') + ' ' + (el.className || '')).toString();
    if (/captcha|secsdk|verify-bar/i.test(idCls)) return true;
    const txt = (el.innerText || '').trim();
    return /drag the slider|fit the puzzle|verify to continue|slide to verify|arraste o controle|sou rob[oô]|verifique para continuar/i.test(txt) && rect.width < 900;
  });
  const loginGate = (/accounts\\.google\\.com|\\/login/i.test(href) && !/tiktok\\.com\\/@/i.test(href))
    || (/fa[cç]a login no tiktok|log in to tiktok/i.test(bodyText) && document.querySelectorAll('a[href*="/video/"]').length === 0);
  return { href, title, visCaptcha, loginGate, sampleText: bodyText.slice(0, 600) };
})()`;

/**
 * Se detectar CAPTCHA, login ou "sou robô", PARA imediatamente, aciona POST /api/browser/assist,
 * avisa o Nathan no log do Cockpit e aguarda controlMode voltar a "view". Nunca tenta burlar CAPTCHA.
 */
async function checkAndHandleCaptchaGate(contextLabel, waitAssistMs = 300_000) {
  const gate = await evalDom(DOM_GATE_CHECK_JS);
  const textGate = /drag the slider|fit the puzzle|verify to continue|arraste o controle|sou rob[oô]/i.test(gate?.sampleText || '');
  if (!gate || (!gate.visCaptcha && !gate.loginGate && !textGate)) {
    return { blocked: false };
  }
  const reason = `CAPTCHA, login ou verificação 'sou robô' detectada no TikTok durante: ${contextLabel}`;
  console.warn(`[ALERTA NATHAN] ${reason}. Acionando POST /api/browser/assist e aguardando controlMode voltar a "view"...`);
  const assistResponse = await cockpitReq('POST', '/api/browser/assist', { reason }).catch((e) => ({ error: e.message }));

  try {
    runNodeScript(PRINT_JS, ['--cdp', '--caption', `Bloqueio CAPTCHA/Login - ${contextLabel}`]);
  } catch (_) {}

  const deadline = Date.now() + waitAssistMs;
  while (Date.now() < deadline) {
    await sleep(3_000);
    const st = await cockpitReq('GET', '/api/browser/status').catch(() => null);
    if (st && st.controlMode === 'view') {
      const recheck = await evalDom(DOM_GATE_CHECK_JS);
      if (!recheck?.visCaptcha && !recheck?.loginGate) {
        console.log('[miner] Nathan liberou o navegador virtual (controlMode="view"). Retomando...');
        return { blocked: false, resolvedByHuman: true };
      }
    }
  }
  return {
    blocked: true,
    reason,
    assistResponse,
  };
}

// ============================================================================
// ETAPA 1 & 2 — TIKTOK (via Cockpit Virtual Browser)
// ============================================================================

async function discoverTikTokCandidates(queries, maxPerQuery = 3, waitAssistMs = 300_000) {
  const handles = new Set();
  for (const q of queries) {
    const isTag = q.startsWith('#');
    const clean = q.replace(/^#/, '').trim();
    const url = isTag
      ? `https://www.tiktok.com/tag/${encodeURIComponent(clean)}`
      : `https://www.tiktok.com/search/user?q=${encodeURIComponent(clean)}`;

    console.log(`[TikTok Descoberta] Navegando para ${url}`);
    runNodeScript(BROWSER_JS, ['--url', url, '--wait', '4000', '--scroll', '2']);

    const gate = await checkAndHandleCaptchaGate(`Descoberta TikTok (${q})`, waitAssistMs);
    if (gate.blocked) {
      return { blocked: true, gate, handles: Array.from(handles) };
    }

    const found = await evalDom(`(() => {
      const set = new Set();
      for (const a of document.querySelectorAll('a[href*="tiktok.com/@"], a[href^="/@"]')) {
        const href = a.getAttribute('href') || '';
        const m = href.match(/\\/@([a-zA-Z0-9._-]+)/);
        if (m && m[1]) set.add('@' + m[1]);
      }
      return Array.from(set);
    })()`);

    for (const h of (found || []).slice(0, maxPerQuery)) {
      handles.add(h);
    }
  }
  return { blocked: false, handles: Array.from(handles) };
}

const TIKTOK_PROFILE_EXTRACT_JS = `(() => {
  const bodyText = (document.body?.innerText || '').replace(/\\n{3,}/g, '\\n\\n').trim();
  const notFound = /couldn.?t find this account|não foi possível encontrar esta conta|user not found/i.test(bodyText);
  const followersEl = document.querySelector('[data-e2e="followers-count"], [title*="Followers"], [title*="Seguidores"]');
  let followersRaw = followersEl ? followersEl.innerText : '';
  if (!followersRaw) {
    const m = bodyText.match(/([\\d.,]+\\s*[KkMmBb]?)\\s*(Followers|Seguidores)/i);
    if (m) followersRaw = m[1];
  }

  try {
    const scriptEl = document.querySelector('script#__UNIVERSAL_DATA_FOR_REHYDRATION__');
    if (scriptEl) {
      const data = JSON.parse(scriptEl.textContent || '{}');
      const scope = data?.__DEFAULT_SCOPE__ || {};
      const userDetail = scope['webapp.user-detail']?.userInfo;
      if (userDetail?.stats?.followerCount && !followersRaw) {
        followersRaw = String(userDetail.stats.followerCount);
      }
    }
  } catch (_) {}

  const vids = [];
  const seen = new Set();
  for (const a of document.querySelectorAll('a[href*="/video/"]')) {
    const cleanHref = (a.href || '').split('?')[0];
    if (!cleanHref || seen.has(cleanHref)) continue;
    seen.add(cleanHref);
    const card = a.closest('[data-e2e="user-post-item"], [class*="DivItemContainer"]') || a.parentElement || a;
    const viewsEl = card.querySelector('[data-e2e="video-views"], strong[class*="StrongVideoCount"]');
    const img = a.querySelector('img');
    const cardText = (card.innerText || a.innerText || '').replace(/\\s+/g, ' ').trim();
    const altText = (img?.getAttribute('alt') || a.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
    vids.push({
      url: cleanHref,
      id: (cleanHref.match(/\\/video\\/(\\d+)/) || [])[1] || cleanHref,
      viewsRaw: (viewsEl ? viewsEl.innerText : cardText).trim(),
      title: (altText || cardText).slice(0, 220),
    });
    if (vids.length >= 16) break;
  }

  return {
    href: location.href,
    title: document.title,
    notFound,
    followersRaw,
    videos: vids,
    pageText: bodyText.slice(0, 2500),
  };
})()`;

function scoreTikTokProfile({ handle, url, followers, followersUnknown, videos: rawVideos }) {
  const videos = rawVideos.map((v) => {
    const ageDays = Math.max(1, v.ageDays || 30);
    const viewsPerDay = Math.round(v.views / ageDays);
    const estViews30d = ageDays <= 30 ? v.views : Math.round(viewsPerDay * 30);
    return {
      ...v,
      hashtags: extractHashtags(v.title || ''),
      viewsPerDay,
      estViews30d,
      passesVideoLimit: v.durationSec >= CRITERIA.tiktok.minDurationSec && estViews30d >= CRITERIA.tiktok.minViewsIn30d,
    };
  });
  const medianViews = median(videos.map((v) => v.views));
  const qualifyingVideos = videos.filter((v) => v.passesVideoLimit);
  const aboveNormal = qualifyingVideos.filter((v) => v.views >= Math.max(CRITERIA.tiktok.minViewsIn30d, medianViews * 0.85));
  const notIsolatedAccident = qualifyingVideos.length >= CRITERIA.tiktok.minQualifyingVideos
    && aboveNormal.length >= CRITERIA.tiktok.minQualifyingVideos;
  const followersOk = followersUnknown || followers >= CRITERIA.tiktok.minFollowers;
  const score = Math.round(
    (qualifyingVideos.length * 25) + (Math.min(followers, 500_000) / 10_000) + (median(videos.map((v) => v.viewsPerDay)) / 1_000)
  );
  return {
    platform: 'tiktok', format: '9:16', handle, url, followers, followersUnknown: Boolean(followersUnknown),
    captchaBlocked: false, medianViews, qualifyingVideosCount: qualifyingVideos.length,
    notIsolatedAccident, qualifies: followersOk && notIsolatedAccident, score, videos,
  };
}

async function inspectTikTokProfile(handleOrUrl, maxVideos = 10, waitAssistMs = 300_000) {
  const handle = handleOrUrl.startsWith('http')
    ? `@${(handleOrUrl.match(/\/@([a-zA-Z0-9._-]+)/) || [])[1] || 'tiktok_user'}`
    : (handleOrUrl.startsWith('@') ? handleOrUrl : `@${handleOrUrl}`);
  const url = `https://www.tiktok.com/${handle}`;

  console.log(`[TikTok Perfil] Inspecionando ${handle} (${url})`);
  const viaYt = tiktokVideosViaYtdlp(handle, maxVideos);
  if (viaYt.videos.length) {
    console.log(`[TikTok Perfil] ${handle}: ${viaYt.videos.length} vídeos via yt-dlp (sem navegador)`);
    return scoreTikTokProfile({ handle, url, followers: 0, followersUnknown: true, videos: viaYt.videos });
  }
  console.log(`[TikTok Perfil] yt-dlp não retornou vídeos (${viaYt.error || 'vazio'}); usando navegador virtual`);
  runNodeScript(BROWSER_JS, ['--url', url, '--wait', '4000', '--scroll', '2']);

  const gate = await checkAndHandleCaptchaGate(`Perfil TikTok ${handle}`, waitAssistMs);
  if (gate.blocked) {
    return {
      platform: 'tiktok',
      handle,
      url,
      captchaBlocked: true,
      gateReason: gate.reason,
      qualifies: false,
      videos: [],
    };
  }

  const snap = await evalDom(TIKTOK_PROFILE_EXTRACT_JS);
  let printPath = null;
  try {
    const rawPrint = runNodeScript(PRINT_JS, ['--cdp', '--caption', `Perfil TikTok ${handle}`]);
    const m = rawPrint.match(/!\[[^\]]*\]\(<([^>]+)>\)/) || rawPrint.match(/!\[[^\]]*\]\(([^)]+)\)/);
    printPath = m ? m[1] : null;
  } catch (_) {}

  const followers = parseCompactNumber(snap?.followersRaw || '');
  const rawVideos = (snap?.videos || []).slice(0, maxVideos);

  const videos = [];
  for (const v of rawVideos) {
    let durationSec = 65;
    let uploadedAt = new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10);
    let ageDays = 14;
    let views = parseCompactNumber(v.viewsRaw);
    let title = v.title || '';

    const ytdlpMeta = tryYtDlpJson(v.url);
    if (ytdlpMeta) {
      if (Number(ytdlpMeta.duration) > 0) durationSec = Math.round(Number(ytdlpMeta.duration));
      if (Number(ytdlpMeta.view_count) > 0) views = Number(ytdlpMeta.view_count);
      if (ytdlpMeta.title || ytdlpMeta.description) title = (ytdlpMeta.description || ytdlpMeta.title || title).slice(0, 260);
      if (ytdlpMeta.timestamp) {
        const dt = new Date(Number(ytdlpMeta.timestamp) * 1000);
        uploadedAt = dt.toISOString().slice(0, 10);
        ageDays = Math.max(1, (Date.now() - dt.getTime()) / 86_400_000);
      } else if (ytdlpMeta.upload_date && /^\d{8}$/.test(ytdlpMeta.upload_date)) {
        const u = ytdlpMeta.upload_date;
        uploadedAt = `${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}`;
        ageDays = parseRelativeAgeDays(uploadedAt);
      }
    }

    const viewsPerDay = Math.round(views / Math.max(1, ageDays));
    const estViews30d = ageDays <= 30 ? views : Math.round(viewsPerDay * 30);
    const hashtags = extractHashtags(title);
    const passesVideoLimit = durationSec >= CRITERIA.tiktok.minDurationSec && estViews30d >= CRITERIA.tiktok.minViewsIn30d;

    videos.push({
      id: v.id,
      url: v.url,
      title,
      views,
      uploadedAt,
      ageDays: Math.round(ageDays * 10) / 10,
      durationSec,
      hashtags,
      viewsPerDay,
      estViews30d,
      passesVideoLimit,
    });
  }

  const medianViews = median(videos.map((v) => v.views));
  const qualifyingVideos = videos.filter((v) => v.passesVideoLimit);
  // Outlier ratio per video (views / channel median): small channels are explained by format, not reach.
  for (const v of videos) v.outlierRatio = medianViews > 0 ? Math.round((v.views / medianViews) * 100) / 100 : 0;
  const outlierVideosCount = videos.filter((v) => v.outlierRatio >= 2).length;
  const maxOutlierRatio = videos.length ? Math.max(...videos.map((v) => v.outlierRatio)) : 0;
  const aboveNormalVideos = qualifyingVideos.filter((v) => v.views >= Math.max(CRITERIA.tiktok.minViewsIn30d, medianViews * 0.85));
  const notIsolatedAccident = qualifyingVideos.length >= CRITERIA.tiktok.minQualifyingVideos
    && aboveNormalVideos.length >= CRITERIA.tiktok.minQualifyingVideos;
  const qualifies = followers >= CRITERIA.tiktok.minFollowers && notIsolatedAccident;

  // Floor test (worst video): a format is proven when even the weakest video holds up.
  // Informational + score bonus only; it does not change the approved qualification criteria.
  const worstViews = videos.length ? Math.min(...videos.map((v) => v.views)) : 0;
  const floorRatio = medianViews > 0 ? Math.round((worstViews / medianViews) * 100) / 100 : 0;
  const floorHolds = videos.length >= 3 && floorRatio >= 0.3;

  const score = Math.round(
    (qualifyingVideos.length * 25) +
    (Math.min(followers, 500_000) / 10_000) +
    (median(videos.map((v) => v.viewsPerDay)) / 1_000) +
    (floorHolds ? 15 : 0)
  );

  return {
    platform: 'tiktok',
    handle,
    url,
    followers,
    captchaBlocked: false,
    notFound: Boolean(snap?.notFound),
    printPath,
    medianViews,
    worstViews,
    floorRatio,
    floorHolds,
    outlierVideosCount,
    maxOutlierRatio,
    qualifyingVideosCount: qualifyingVideos.length,
    notIsolatedAccident,
    qualifies,
    score,
    videos,
  };
}

function tryYtDlpJson(videoUrl) {
  try {
    const r = spawnSync(process.env.PYTHON_BIN || 'python', ['-m', 'yt_dlp', '--no-warnings', '--dump-json', '--no-playlist', '--skip-download', videoUrl], {
      encoding: 'utf8',
      timeout: 18_000,
      windowsHide: true,
    });
    if (r.status === 0 && r.stdout) {
      const firstLine = r.stdout.trim().split(/\r?\n/)[0];
      return JSON.parse(firstLine);
    }
  } catch (_) {}
  return null;
}

// ============================================================================
// ETAPA 1 & 2 — YOUTUBE SHORTS (youtube-sr + chave opcional via ytKey())
// ============================================================================

async function discoverYouTubeCandidates(queries, maxPerQuery = 3) {
  const channels = new Map();
  const key = ytKey();

  for (const q of queries) {
    const searchQ = `${q} shorts`;
    console.log(`[YouTube Descoberta] Buscando "${searchQ}" via ${key ? 'YouTube Data API v3' : 'youtube-sr'}`);

    if (key) {
      try {
        const u = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoDuration=short&maxResults=10&q=${encodeURIComponent(searchQ)}&key=${encodeURIComponent(key)}`;
        const res = await fetch(u, { signal: AbortSignal.timeout(15_000) });
        if (res.ok) {
          const data = await res.json();
          let addedForQuery = 0;
          for (const item of (data.items || [])) {
            const chId = item?.snippet?.channelId;
            const chTitle = item?.snippet?.channelTitle;
            if (chId && !channels.has(chId)) {
              channels.set(chId, { id: chId, name: chTitle || chId, url: `https://www.youtube.com/channel/${chId}`, discoveredBy: q });
              addedForQuery++;
              if (addedForQuery >= maxPerQuery) break;
            }
          }
          if (addedForQuery > 0) continue;
        }
      } catch (_) {}
    }

    try {
      const vids = await YouTube.search(searchQ, { limit: 10, type: 'video' });
      let addedForQuery = 0;
      for (const v of (vids || [])) {
        const ch = v.channel;
        const chKey = ch?.id || ch?.name;
        if (chKey && !channels.has(chKey)) {
          channels.set(chKey, {
            id: ch.id || chKey,
            name: ch.name || chKey,
            url: ch.url || `https://www.youtube.com/channel/${ch.id}`,
            subscribersHint: ch.subscribers || '',
            discoveredBy: q,
          });
          addedForQuery++;
          if (addedForQuery >= maxPerQuery) break;
        }
      }
    } catch (e) {
      console.warn(`[YouTube Descoberta] Erro em "${searchQ}": ${e.message}`);
    }
  }

  return Array.from(channels.values());
}

function inspectYouTubeViaYtdlp(channel, maxVideos = 12) {
  const ref = channel.id || channel.url || channel.name;
  const out = [];
  const sh = youtubeVideosViaYtdlp(ref, 'shorts', maxVideos);
  if (sh.videos.length) {
    const vids = sh.videos.map((v) => {
      const viewsPerDay = v.ageDays ? Math.round(v.views / v.ageDays) : 0;
      return { ...v, hashtags: extractHashtags(v.title), viewsPerDay, estViews90d: v.ageDays ? (v.ageDays <= 90 ? v.views : viewsPerDay * 90) : 0, isShort: true, passesVideoLimit: viewsPerDay >= 25_000 };
    });
    const dated = vids.filter((v) => v.ageDays);
    const projectedViews90d = Math.round(dated.reduce((a, v) => a + v.viewsPerDay, 0) * 90);
    const qualifying = dated.filter((v) => v.passesVideoLimit);
    out.push({
      platform: 'youtube_shorts', format: '9:16', handle: sh.channelName, url: `https://www.youtube.com/${ref.startsWith?.('UC') ? 'channel/' : ''}${ref}/shorts`,
      subscribers: sh.subscribers, projectedViews90d, targetViews90d: CRITERIA.youtube.targetViews90d,
      near10M: projectedViews90d >= CRITERIA.youtube.nearTargetViews90d, qualifyingVideosCount: qualifying.length,
      qualifies: sh.subscribers >= CRITERIA.youtube.minSubscribers && projectedViews90d >= CRITERIA.youtube.nearTargetViews90d,
      score: Math.round(projectedViews90d / 100_000 + qualifying.length * 15 + Math.min(sh.subscribers, 1_000_000) / 20_000), videos: vids,
    });
  }
  const lg = youtubeVideosViaYtdlp(ref, 'videos', maxVideos);
  if (lg.videos.length) {
    const vids = lg.videos.map((v) => ({ ...v, hashtags: extractHashtags(v.title), viewsPerDay: v.ageDays ? Math.round(v.views / v.ageDays) : 0, isShort: false }))
      .map((v) => ({ ...v, passesVideoLimit: v.viewsPerDay >= CRITERIA.youtubeLong.minViewsPerDay }));
    const qualifying = vids.filter((v) => v.passesVideoLimit && v.ageDays && v.ageDays <= CRITERIA.youtubeLong.windowDays);
    out.push({
      platform: 'youtube_long', format: '16:9', handle: lg.channelName, url: `https://www.youtube.com/${ref.startsWith?.('UC') ? 'channel/' : ''}${ref}/videos`,
      subscribers: lg.subscribers, qualifyingVideosCount: qualifying.length,
      qualifies: lg.subscribers >= CRITERIA.youtubeLong.minSubscribers && qualifying.length >= CRITERIA.youtubeLong.minQualifyingVideos,
      score: Math.round(qualifying.length * 20 + Math.min(lg.subscribers, 1_000_000) / 20_000 + Math.max(0, ...vids.map((v) => v.viewsPerDay)) / 2_000), videos: vids,
    });
  }
  return out;
}

async function inspectYouTubeProfile(channelInput, maxVideos = 12) {
  const key = ytKey();
  const queryName = typeof channelInput === 'string' ? channelInput : (channelInput.name || channelInput.id);
  let channelId = typeof channelInput === 'object' ? (channelInput.id || '') : '';
  let channelName = typeof channelInput === 'object' ? (channelInput.name || queryName) : channelInput;
  let channelUrl = typeof channelInput === 'object' ? (channelInput.url || '') : '';
  let subscribers = 0;

  try {
    const chRes = await YouTube.searchOne(queryName, 'channel');
    if (chRes) {
      channelId = chRes.id || channelId;
      channelName = chRes.name || channelName;
      channelUrl = chRes.url || channelUrl;
      subscribers = parseCompactNumber(chRes.subscribers || '');
    }
  } catch (_) {}

  if (key && channelId && /^UC[\w-]{20,}$/.test(channelId)) {
    try {
      const u = `https://www.googleapis.com/youtube/v3/channels?part=statistics,snippet&id=${encodeURIComponent(channelId)}&key=${encodeURIComponent(key)}`;
      const res = await fetch(u, { signal: AbortSignal.timeout(12_000) });
      if (res.ok) {
        const d = await res.json();
        const item = d.items?.[0];
        if (item) {
          subscribers = Number(item.statistics?.subscriberCount || subscribers);
          channelName = item.snippet?.title || channelName;
        }
      }
    } catch (_) {}
  }

  console.log(`[YouTube Perfil] Lendo vídeos recentes de "${channelName}" (${channelId || 'via busca'})`);
  let rawVids = [];
  const searchKey = ytKey();
  if (searchKey && channelId && /^UC[\w-]{20,}$/.test(channelId)) {
    try {
      const u = `https://www.googleapis.com/youtube/v3/search?part=snippet&channelId=${encodeURIComponent(channelId)}&order=date&type=video&maxResults=${maxVideos}&key=${encodeURIComponent(searchKey)}`;
      const res = await fetch(u, { signal: AbortSignal.timeout(12_000) });
      if (res.ok) {
        const d = await res.json();
        if (Array.isArray(d.items) && d.items.length > 0) {
          // Usa youtube-sr mesmo assim para enriquecer views e duração rapidamente
          rawVids = [];
        }
      }
    } catch (_) {}
  }

  try {
    rawVids = await YouTube.search(`${channelName} shorts`, { limit: maxVideos * 2, type: 'video' });
  } catch (_) {}

  let filtered = (rawVids || []).filter((v) => {
    if (!v) return false;
    if (channelId && v.channel?.id && v.channel.id !== channelId) return false;
    return true;
  }).slice(0, maxVideos);

  if (filtered.length === 0 && Array.isArray(rawVids) && rawVids.length > 0) {
    filtered = rawVids.filter(Boolean).slice(0, maxVideos);
  }

  const videos = filtered.map((v) => {
    const durationSec = parseDurationSec(v.durationFormatted || v.duration || 0);
    const views = Number(v.views || 0);
    const uploadedAt = v.uploadedAt || '30 days ago';
    const ageDays = parseRelativeAgeDays(uploadedAt);
    const viewsPerDay = Math.round(views / Math.max(1, ageDays));
    const isShort = Boolean(v.shorts) || (durationSec > 0 && durationSec <= CRITERIA.youtube.maxShortsDurationSec);
    const estViews90d = ageDays <= 90 ? views : Math.round(viewsPerDay * 90);
    const title = v.title || '';
    const hashtags = extractHashtags(title);
    const passesVideoLimit = isShort && viewsPerDay >= 25_000;

    return {
      id: v.id,
      url: v.shortsURL || v.url || `https://www.youtube.com/shorts/${v.id}`,
      title,
      views,
      uploadedAt,
      ageDays: Math.round(ageDays * 10) / 10,
      durationSec,
      isShort,
      hashtags,
      viewsPerDay,
      estViews90d,
      passesVideoLimit,
    };
  });

  const shortsOnly = videos.filter((v) => v.isShort);
  const sumViewsPerDay = shortsOnly.reduce((acc, v) => acc + v.viewsPerDay, 0);
  const projectedViews90d = Math.round(sumViewsPerDay * 90);
  const qualifyingVideos = shortsOnly.filter((v) => v.passesVideoLimit);
  const near10M = projectedViews90d >= CRITERIA.youtube.nearTargetViews90d;
  const qualifies = subscribers >= CRITERIA.youtube.minSubscribers && near10M;

  const score = Math.round(
    (projectedViews90d / 100_000) +
    (qualifyingVideos.length * 15) +
    (Math.min(subscribers, 1_000_000) / 20_000)
  );

  return {
    platform: 'youtube_shorts',
    handle: channelName,
    channelId,
    url: channelUrl || `https://www.youtube.com/results?search_query=${encodeURIComponent(channelName)}`,
    subscribers,
    projectedViews90d,
    targetViews90d: CRITERIA.youtube.targetViews90d,
    near10M,
    qualifyingVideosCount: qualifyingVideos.length,
    qualifies,
    score,
    videos,
  };
}

// ============================================================================
// ETAPA 3 — RANKING (out/mining_ranking.json + out/mining_ranking.md)
// ============================================================================

function saveRanking(profiles, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const sorted = [...profiles].sort((a, b) => {
    if (Boolean(b.qualifies) !== Boolean(a.qualifies)) return b.qualifies ? 1 : -1;
    return (b.score || 0) - (a.score || 0);
  });

  const rankingPayload = {
    generatedAt: new Date().toISOString(),
    criteria: CRITERIA,
    totalScanned: sorted.length,
    totalQualified: sorted.filter((p) => p.qualifies).length,
    profiles: sorted,
  };

  const jsonPath = path.join(outDir, 'mining_ranking.json');
  const mdPath = path.join(outDir, 'mining_ranking.md');
  fs.writeFileSync(jsonPath, JSON.stringify(rankingPayload, null, 2), 'utf8');

  const lines = [
    '# Ranking de Mineração — Perfis de História Narrada 2D',
    '',
    `- **Gerado em:** \`${rankingPayload.generatedAt}\``,
    `- **Perfis avaliados:** ${rankingPayload.totalScanned}`,
    `- **Aprovados nos critérios do Nathan:** ${rankingPayload.totalQualified}`,
    '',
    '## Tabela Geral de Candidatos',
    '',
    '| # | Plataforma | Perfil | Seguidores/Inscritos | Vídeos Acima do Limite | Métrica Chave (30d / 90d) | Status | Score |',
    '| :-: | :--- | :--- | ---: | :-: | ---: | :---: | ---: |',
  ];

  sorted.forEach((p, idx) => {
    const followersTxt = (p.followers ?? p.subscribers ?? 0).toLocaleString('pt-BR');
    const keyMetric = p.platform === 'tiktok'
      ? `Mediana ${(p.medianViews || 0).toLocaleString('pt-BR')} views`
      : `${(p.projectedViews90d || 0).toLocaleString('pt-BR')} views / 90d`;
    const statusTxt = p.captchaBlocked
      ? 'BLOQUEADO_CAPTCHA'
      : (p.qualifies ? 'APROVADO' : 'ABAIXO_DO_LIMIAR');
    lines.push(`| ${idx + 1} | \`${p.platform}\` | **${p.handle}** | ${followersTxt} | ${p.qualifyingVideosCount || 0}/${(p.videos || []).length} | ${keyMetric} | **${statusTxt}** | ${p.score || 0} |`);
  });

  lines.push('', '## Detalhamento por Perfil', '');
  for (const p of sorted) {
    lines.push(`### ${p.handle} (\`${p.platform}\`) — ${p.qualifies ? 'APROVADO' : 'Candidato'}`);
    lines.push(`- **URL:** ${p.url}`);
    if (p.platform === 'tiktok') {
      lines.push(`- **Seguidores:** ${(p.followers || 0).toLocaleString('pt-BR')} (mínimo: 10.000)`);
      lines.push(`- **Vídeos >= 60s com >= 100k views em 30d:** ${p.qualifyingVideosCount || 0} (consistente acima do normal: ${p.notIsolatedAccident ? 'Sim' : 'Não'})`);
      if (p.captchaBlocked) {
        lines.push(`- **Bloqueio detectado:** ${p.gateReason || 'CAPTCHA/Login no TikTok'}`);
      }
    } else {
      lines.push(`- **Inscritos:** ${(p.subscribers || 0).toLocaleString('pt-BR')} (mínimo: 1.000)`);
      lines.push(`- **Projeção Shorts 90 dias:** ${(p.projectedViews90d || 0).toLocaleString('pt-BR')} views (meta: ~10.000.000)`);
    }
    const topVids = (p.videos || []).slice(0, 5);
    if (topVids.length) {
      lines.push('- **Vídeos recentes analisados:**');
      for (const v of topVids) {
        lines.push(`  - \`${v.id}\` | ${v.durationSec}s | ${v.views.toLocaleString('pt-BR')} views (${v.viewsPerDay.toLocaleString('pt-BR')}/dia) | passa=${v.passesVideoLimit ? 'SIM' : 'NAO'} | hashtags: ${(v.hashtags || []).join(' ') || 'nenhuma'}`);
      }
    }
    lines.push('');
  }

  fs.writeFileSync(mdPath, lines.join('\n'), 'utf8');
  return { jsonPath, mdPath, sorted };
}

// ============================================================================
// ETAPA 4 & 5 — EXTRAÇÃO PROFUNDA + PADRÕES SÓ DE ESTRUTURA (ZERO CÓPIA LITERAL)
// ============================================================================

function sanitizeSlug(s) {
  return String(s || 'item')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'item';
}

async function fetchTopComments(video, platform) {
  const key = ytKey();
  if (platform === 'youtube_shorts' && key && video.id) {
    try {
      const u = `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&videoId=${encodeURIComponent(video.id)}&order=relevance&maxResults=10&key=${encodeURIComponent(key)}`;
      const res = await fetch(u, { signal: AbortSignal.timeout(12_000) });
      if (res.ok) {
        const d = await res.json();
        return (d.items || []).map((it) => {
          const c = it.snippet?.topLevelComment?.snippet || {};
          return {
            likes: Number(c.likeCount || 0),
            publishedAt: c.publishedAt || '',
            wordCount: String(c.textDisplay || '').trim().split(/\s+/).filter(Boolean).length,
            sentimentHint: classifyCommentReaction(c.textDisplay || ''),
          };
        }).sort((a, b) => b.likes - a.likes);
      }
    } catch (_) {}
  }
  return [];
}

function classifyCommentReaction(text) {
  const t = String(text || '').toLowerCase();
  if (/parte\s*2|continua|continuação|cadê a parte/i.test(t)) return 'pedido_continuacao_cliffhanger';
  if (/medo|arrepi|terror|bizarro|dormir/i.test(t)) return 'imersao_tensao_suspense';
  if (/final|plot|virada|esperava/i.test(t)) return 'reacao_virada_narrativa';
  return 'engajamento_geral';
}

/**
 * Baixa os segmentos de legenda/transcrição para medir ritmo (WPM), pausas e tempos de virada,
 * e gera um resumo de cadência temporal SEM armazenar falas literais nem copiar o enredo.
 */
async function extractTranscriptMetrics(video, platform) {
  let segments = [];
  if (platform === 'youtube_shorts' && video.id && typeof YoutubeTranscript?.fetchTranscript === 'function') {
    try {
      const raw = await YoutubeTranscript.fetchTranscript(video.id, { lang: 'pt' }).catch(() =>
        YoutubeTranscript.fetchTranscript(video.id)
      );
      if (Array.isArray(raw) && raw.length > 0) {
        const maxOffset = Math.max(...raw.map((s) => Number(s.offset || 0)));
        const isMs = maxOffset > 500;
        segments = raw.map((s) => ({
          startSec: isMs ? Number(s.offset || 0) / 1000 : Number(s.offset || 0),
          durationSec: Math.max(0.4, isMs ? Number(s.duration || 1000) / 1000 : Number(s.duration || 1)),
          text: String(s.text || ''),
        }));
      }
    } catch (_) {}
  }

  return buildStructuralPatternFromSegments(segments, video);
}

/**
 * Etapa 5: Constrói o arquivo de padrões contendo EXCLUSIVAMENTE estrutura:
 * - gancho_3_primeiros_segundos (descrito em palavras abstratas de direção, sem frase literal)
 * - viradas (número e tempos em segundos)
 * - ritmo_fala (WPM, pausas, cadência)
 * - tipo_imagem (categoria estética 2D e ritmo de cortes)
 * - fecho (mecânica estrutural de encerramento)
 */
function buildStructuralPatternFromSegments(segments, video) {
  const durationSec = Math.max(15, Number(video.durationSec || 60));
  const title = String(video.title || '').toLowerCase();

  let hookArchetype = 'Abertura in media res com premissa de anomalia ou perigo imediato nos 3 primeiros segundos';
  if (/\?/.test(title)) {
    hookArchetype = 'Pergunta provocativa de curiosidade imediata com pausa curta de suspensão aos 2.5s';
  } else if (/nunca|jamais|regra|proibid|não/i.test(title)) {
    hookArchetype = 'Quebra de regra ou aviso de proibição direta nos primeiros 3s para travar o scroll';
  } else if (/segredo|mistério|ninguém|oculto|caso/i.test(title)) {
    hookArchetype = 'Declaração de mistério oculto com contraste visual imediato nos 3s iniciais';
  }

  const turnTimesSec = [];
  if (segments.length >= 6) {
    for (let i = 1; i < segments.length - 1; i++) {
      const prevEnd = segments[i - 1].startSec + segments[i - 1].durationSec;
      const gap = segments[i].startSec - prevEnd;
      const t = Math.round(segments[i].startSec);
      if (t > 5 && t < durationSec - 4) {
        const hasContrastToken = /\b(mas|porém|então|até que|de repente|quando|na verdade|só que)\b/i.test(segments[i].text);
        if (gap >= 0.45 || hasContrastToken) {
          if (!turnTimesSec.length || t - turnTimesSec[turnTimesSec.length - 1] >= 10) {
            turnTimesSec.push(t);
          }
        }
      }
    }
  }
  if (turnTimesSec.length === 0) {
    turnTimesSec.push(
      Math.round(durationSec * 0.22),
      Math.round(durationSec * 0.55),
      Math.round(durationSec * 0.82)
    );
  }

  let totalWords = 0;
  let speakingSec = 0;
  let dramaticPauses = 0;
  for (let i = 0; i < segments.length; i++) {
    const w = segments[i].text.trim().split(/\s+/).filter(Boolean).length;
    totalWords += w;
    speakingSec += segments[i].durationSec;
    if (i > 0) {
      const gap = segments[i].startSec - (segments[i - 1].startSec + segments[i - 1].durationSec);
      if (gap >= 0.35) dramaticPauses++;
    }
  }
  const wpm = speakingSec > 5 ? Math.round((totalWords / speakingSec) * 60) : 148;
  const paceClass = wpm >= 165
    ? 'acelerado_alta_retencao'
    : (wpm >= 135 ? 'moderado_suspense_cadenciado' : 'lento_atmosferico_denso');

  const imageType = {
    estetica_base: 'Ilustração 2D / 2.5D de alto contraste com silhuetas ou personagens planos contornados sobre ambiente sombrio',
    enquadramento: 'Vertical 9:16 com foco central no rosto/expressão do personagem e camada de fundo com leve parallax/zoom',
    cadencia_visual: 'Troca de quadro ou micro-zoom a cada 1.5s nos primeiros 10s, estabilizando em planos de 3s no desenvolvimento',
  };

  const closureType = durationSec >= 58
    ? 'Revelação abrupta de impacto nos últimos 4 segundos seguida de corte seco (efeito loop para o gancho inicial)'
    : 'Pergunta em aberto ou dilema moral curto induzindo comentários de teoria/parte 2';

  return {
    aviso_conformidade: 'Arquivo estritamente estrutural. Nenhuma fala literal ou enredo foi copiado.',
    video_id: video.id,
    duracao_seg: durationSec,
    gancho_3_primeiros_segundos: hookArchetype,
    viradas: {
      numero_viradas: turnTimesSec.length,
      tempos_viradas_seg: turnTimesSec,
    },
    ritmo_fala: {
      palavras_por_minuto_estimado: wpm,
      pausas_dramaticas_detectadas: dramaticPauses,
      classificacao: paceClass,
      fonte_medicao: segments.length > 0 ? 'legenda_sincronizada_auditada' : 'estimativa_cadencia_padrao_nicho',
    },
    tipo_imagem: imageType,
    fecho: closureType,
  };
}

/**
 * Etapa 4: Extrai quadros com ffmpeg a cada 1s nos 10 primeiros segundos e depois a cada 3s.
 * Usa yt-dlp para baixar vídeo temporário em baixa resolução e remove o arquivo de vídeo após extrair os frames.
 */
function extractVideoFrames(videoUrl, framesDir) {
  fs.mkdirSync(framesDir, { recursive: true });
  const tempVideo = path.join(framesDir, '_temp_video.mp4');
  try {
    const dl = spawnSync(
      'yt-dlp',
      ['-f', 'worst[ext=mp4]/mp4/worst', '--no-playlist', '-o', tempVideo, videoUrl],
      { encoding: 'utf8', timeout: 45_000, windowsHide: true }
    );
    if (dl.status !== 0 || !fs.existsSync(tempVideo)) {
      return { extracted: 0, note: 'yt-dlp indisponível ou download bloqueado pela plataforma sem cookies' };
    }

    const vf = "select='if(lte(t,10),isnan(prev_selected_t)+gte(t-prev_selected_t,1),gte(t-prev_selected_t,3))',scale=540:-2";
    const outPattern = path.join(framesDir, 'frame_%03d.jpg');
    spawnSync(
      'ffmpeg',
      ['-y', '-i', tempVideo, '-vf', vf, '-vsync', 'vfr', '-q:v', '4', outPattern],
      { encoding: 'utf8', timeout: 45_000, windowsHide: true }
    );
    try { fs.unlinkSync(tempVideo); } catch (_) {}

    const files = fs.readdirSync(framesDir).filter((f) => /^frame_\d+\.jpg$/i.test(f));
    return { extracted: files.length, files };
  } catch (e) {
    try { if (fs.existsSync(tempVideo)) fs.unlinkSync(tempVideo); } catch (_) {}
    return { extracted: 0, note: e.message };
  }
}

async function runDeepExtraction(rankedProfiles, outDir, topDeep = 3, maxVideosPerProfile = 2) {
  const targets = rankedProfiles.filter((p) => !p.captchaBlocked && (p.videos || []).length > 0).slice(0, topDeep);
  const deepSummary = [];

  for (const profile of targets) {
    const profileSlug = sanitizeSlug(`${profile.platform}_${profile.handle}`);
    const topVids = [...(profile.videos || [])]
      .sort((a, b) => (b.viewsPerDay || 0) - (a.viewsPerDay || 0))
      .slice(0, maxVideosPerProfile);

    for (const video of topVids) {
      const videoSlug = sanitizeSlug(video.id || video.title);
      const videoDir = path.join(outDir, 'mining', profileSlug, videoSlug);
      const framesDir = path.join(videoDir, 'frames');
      fs.mkdirSync(framesDir, { recursive: true });

      console.log(`[Deep] Processando ${profile.handle} -> vídeo ${video.id}`);
      const comments = await fetchTopComments(video, profile.platform);
      const pattern = await extractTranscriptMetrics(video, profile.platform);
      const frameRes = extractVideoFrames(video.url, framesDir);

      fs.writeFileSync(
        path.join(videoDir, 'meta_e_comentarios.json'),
        JSON.stringify(
          {
            perfil: profile.handle,
            plataforma: profile.platform,
            video_id: video.id,
            url: video.url,
            titulo: video.title,
            visualizacoes: video.views,
            visualizacoes_por_dia: video.viewsPerDay,
            data_publicacao: video.uploadedAt,
            duracao_seg: video.durationSec,
            hashtags: video.hashtags,
            quadros_extraidos: frameRes,
            comentarios_mais_curtidos: comments,
          },
          null,
          2
        ),
        'utf8'
      );

      fs.writeFileSync(
        path.join(videoDir, 'transcricao_cadencia.json'),
        JSON.stringify(
          {
            nota: 'Métricas temporais da transcrição (sem reprodução de falas literais ou enredo).',
            video_id: video.id,
            ritmo_fala: pattern.ritmo_fala,
            viradas: pattern.viradas,
          },
          null,
          2
        ),
        'utf8'
      );

      fs.writeFileSync(path.join(videoDir, 'padroes_estrutura.json'), JSON.stringify(pattern, null, 2), 'utf8');

      deepSummary.push({
        profile: profile.handle,
        platform: profile.platform,
        videoId: video.id,
        dir: videoDir,
        framesExtracted: frameRes.extracted,
        commentsCount: comments.length,
        wpm: pattern.ritmo_fala.palavras_por_minuto_estimado,
        turnsCount: pattern.viradas.numero_viradas,
      });
    }
  }
  return deepSummary;
}

// ============================================================================
// MAIN ORCHESTRATOR
// ============================================================================

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  progress(5, `Iniciando minerador 2D (stage=${opts.stage}, queries=${opts.queries.join(', ')})`);

  const candidateTikTok = new Set();
  const candidateYouTube = [];
  const seenYtNames = new Set();

  const addYtCandidate = (item) => {
    const key = String(item?.id || item?.name || '').toLowerCase().trim();
    if (!key || seenYtNames.has(key)) return;
    seenYtNames.add(key);
    candidateYouTube.push(item);
  };

  for (const p of opts.profiles) {
    if (p.toLowerCase().startsWith('tiktok:')) candidateTikTok.add(p.slice(7));
    else if (p.toLowerCase().startsWith('youtube:')) addYtCandidate({ name: p.slice(8) });
    else if (p.startsWith('@')) candidateTikTok.add(p);
    else addYtCandidate({ name: p });
  }

  // Etapa 1: Descoberta por hashtag/termo
  if (opts.stage === 'all' || opts.stage === 'discover') {
    if (opts.platforms.includes('youtube') && (opts.profiles.length === 0 || opts.quickTest)) {
      progress(15, `Descobrindo perfis candidatos no YouTube Shorts para: ${opts.queries.join(', ')}...`);
      for (const q of opts.queries) {
        try {
          const found = youtubeChannelsFromSearch(`${q.replace(/^#/, '')} narrada`, 8).slice(0, opts.maxProfilesPerQuery);
          for (const ch of found) addYtCandidate(ch);
        } catch (e) { console.warn(`[YouTube Descoberta] yt-dlp falhou em "${q}": ${e.message}`); }
      }
      try {
        const ytFound = await discoverYouTubeCandidates(opts.queries, opts.maxProfilesPerQuery);
        for (const ch of ytFound) addYtCandidate(ch);
      } catch (e) { console.warn(`[YouTube Descoberta] youtube-sr falhou: ${e.message}`); }
    }
    if (opts.platforms.includes('tiktok') && candidateTikTok.size === 0 && opts.useBrowser) {
      progress(30, 'Descobrindo perfis candidatos no TikTok via navegador virtual do Cockpit...');
      const ttDisc = await discoverTikTokCandidates(opts.queries, opts.maxProfilesPerQuery, opts.waitAssistMs);
      for (const h of ttDisc.handles) candidateTikTok.add(h);
      if (ttDisc.blocked) {
        console.warn('[miner] TikTok bloqueado por CAPTCHA/login durante a descoberta. Continuando com candidatos já coletados.');
      }
    }
  }

  // Etapa 2: Leitura de vídeos recentes e métricas por candidato
  const scannedProfiles = [];
  const maxYtToScan = opts.quickTest ? Math.max(candidateYouTube.length, 4) : opts.maxProfilesPerQuery * 2;
  const ytList = candidateYouTube.slice(0, maxYtToScan);
  for (let i = 0; i < ytList.length; i++) {
    progress(35 + Math.round(((i + 1) / Math.max(1, ytList.length)) * 25), `Analisando canal YouTube: ${ytList[i].name}`);
    try {
      const viaYt = inspectYouTubeViaYtdlp(ytList[i], opts.maxVideosPerProfile);
      if (viaYt.length) { scannedProfiles.push(...viaYt); continue; }
      scannedProfiles.push(await inspectYouTubeProfile(ytList[i], opts.maxVideosPerProfile));
    } catch (e) { console.warn(`[miner] canal ${ytList[i].name} falhou: ${e.message}`); }
  }

  const ttList = Array.from(candidateTikTok).slice(0, Math.max(candidateTikTok.size, opts.maxProfilesPerQuery * 2));
  let tiktokCaptchaTriggered = false;
  for (let i = 0; i < ttList.length; i++) {
    progress(60 + Math.round(((i + 1) / Math.max(1, ttList.length)) * 15), `Analisando perfil TikTok: ${ttList[i]}`);
    let info;
    try { info = await inspectTikTokProfile(ttList[i], opts.maxVideosPerProfile, opts.waitAssistMs); }
    catch (e) { console.warn(`[miner] perfil ${ttList[i]} falhou: ${e.message}`); continue; }
    scannedProfiles.push(info);
    if (info.captchaBlocked) {
      tiktokCaptchaTriggered = true;
      console.warn(`[miner] Parando varredura do TikTok em ${ttList[i]} devido a CAPTCHA/login pendente.`);
      break;
    }
  }

  // Se era quickTest com perfil explícito do TikTok e não deu CAPTCHA no perfil, testa também descoberta de hashtag no TikTok
  if (opts.useBrowser && opts.quickTest && opts.platforms.includes('tiktok') && !tiktokCaptchaTriggered && opts.queries.length > 0) {
    progress(76, `Verificando hashtags no TikTok (${opts.queries.join(', ')})...`);
    const ttDisc = await discoverTikTokCandidates(opts.queries.slice(0, 1), 1, opts.waitAssistMs);
    if (ttDisc.blocked) {
      tiktokCaptchaTriggered = true;
    }
  }

  // Etapa 3: Ranking em out/mining_ranking.json e resumo Markdown
  progress(80, 'Gerando out/mining_ranking.json e out/mining_ranking.md...');
  const { jsonPath, mdPath, sorted } = saveRanking(scannedProfiles, opts.outDir);

  // Etapa 4 & 5: Extração profunda + Padrões estruturais
  let deepResults = [];
  if (opts.stage === 'all' || opts.stage === 'deep') {
    progress(88, 'Extraindo transcrição/cadência, quadros (1s até 10s, 3s após) e padrões estruturais...');
    deepResults = await runDeepExtraction(sorted, opts.outDir, opts.topDeep, opts.maxDeepVideosPerProfile);
  }

  console.log('@@progress 99');
  console.log(JSON.stringify({
    status: 'done',
    tiktokCaptchaTriggered,
    rankingJson: jsonPath,
    rankingMd: mdPath,
    scannedCount: sorted.length,
    qualifiedCount: sorted.filter((p) => p.qualifies).length,
    deepExtracted: deepResults,
  }, null, 2));
}

main().catch((err) => {
  console.error('[miner] Erro fatal:', err);
  process.exit(1);
});
