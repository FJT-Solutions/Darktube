/**
 * lib/dark-clips-miner.ts
 * Per-profile miners for DarkClips: each page/style (e.g. "Dicas da Casa") has its own sources,
 * viral thresholds and render defaults. A run collects candidates (TikTok/YouTube via yt-dlp,
 * Instagram via Apify when a token exists), scores them, stores them and optionally renders the best.
 */

import { execFile } from 'child_process';
import { promisify } from 'util';
import { pool } from '@/lib/db-client';
import { logger } from '@/lib/logger';
import { getUserApiKey } from '@/lib/database';
import { getYtDlpPath } from '@/lib/video-capture';
import { affinity, autocompleteQueries, expandQueries, recordQueryResult, refreshMemory, reuseRisk, suggestSources, transformGate } from '@/lib/dark-clips-miner-adaptive';

const execFileP = promisify(execFile);

export type MinedPlatform = 'tiktok' | 'youtube' | 'instagram';

export interface MinerSource {
  platform: MinedPlatform;
  /** @handle, channel URL or profile URL. */
  handle: string;
}

export interface DarkClipMiner {
  id: string;
  user_id: string | null;
  name: string;
  description: string | null;
  sources: MinerSource[];
  search_terms: string[];
  min_views: number;
  min_engagement: number;
  max_duration_sec: number;
  max_age_days: number;
  per_source_limit: number;
  layout_name: string | null;
  post_defaults: Record<string, any>;
  auto_render: boolean;
  renders_per_run: number;
  run_every_hours: number;
  active: boolean;
  last_run_at: string | null;
  last_run_report: Record<string, any>;
  created_at: string;
}

export interface MinedCandidate {
  platform: MinedPlatform;
  url: string;
  source_handle: string;
  title: string;
  views: number;
  likes: number;
  comments: number;
  duration_sec: number;
  age_days: number | null;
  /** Channel that published the clip (when the source exposes it). */
  uploader?: string;
}

let tablesReady = false;

export async function ensureMinerTables(): Promise<void> {
  if (tablesReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.dark_clips_miners (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID,
      name TEXT NOT NULL,
      description TEXT,
      sources JSONB DEFAULT '[]'::jsonb,
      search_terms JSONB DEFAULT '[]'::jsonb,
      min_views BIGINT DEFAULT 1000000,
      min_engagement NUMERIC DEFAULT 0.02,
      max_duration_sec INT DEFAULT 90,
      max_age_days INT DEFAULT 365,
      per_source_limit INT DEFAULT 30,
      layout_name TEXT,
      post_defaults JSONB DEFAULT '{}'::jsonb,
      auto_render BOOLEAN DEFAULT false,
      renders_per_run INT DEFAULT 1,
      run_every_hours INT DEFAULT 24,
      active BOOLEAN DEFAULT true,
      last_run_at TIMESTAMPTZ,
      last_run_report JSONB DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS dark_clips_miners_name_uq ON public.dark_clips_miners (lower(name));

    CREATE TABLE IF NOT EXISTS public.dark_clips_mined (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      miner_id UUID REFERENCES public.dark_clips_miners(id) ON DELETE CASCADE,
      platform TEXT,
      url TEXT NOT NULL,
      source_handle TEXT,
      title TEXT,
      views BIGINT DEFAULT 0,
      likes BIGINT DEFAULT 0,
      comments BIGINT DEFAULT 0,
      engagement NUMERIC,
      duration_sec INT,
      age_days NUMERIC,
      score NUMERIC DEFAULT 0,
      status TEXT DEFAULT 'new',
      post_id UUID,
      error_message TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE (miner_id, url)
    );
  `);
  tablesReady = true;
}

const parseJson = (v: any, fallback: any) => (typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return fallback; } })() : (v ?? fallback));

function rowToMiner(r: any): DarkClipMiner {
  return {
    ...r,
    sources: parseJson(r.sources, []),
    search_terms: parseJson(r.search_terms, []),
    post_defaults: parseJson(r.post_defaults, {}),
    last_run_report: parseJson(r.last_run_report, {}),
    min_views: Number(r.min_views),
    min_engagement: Number(r.min_engagement),
  };
}

export async function listMiners(): Promise<DarkClipMiner[]> {
  await ensureMinerTables();
  const { rows } = await pool.query(`SELECT * FROM public.dark_clips_miners ORDER BY created_at ASC`);
  return rows.map(rowToMiner);
}

export async function getMiner(idOrName: string): Promise<DarkClipMiner | null> {
  await ensureMinerTables();
  const isUuid = /^[0-9a-f-]{36}$/i.test(idOrName);
  const { rows } = await pool.query(
    isUuid ? `SELECT * FROM public.dark_clips_miners WHERE id = $1` : `SELECT * FROM public.dark_clips_miners WHERE lower(name) = lower($1)`,
    [idOrName]
  );
  return rows[0] ? rowToMiner(rows[0]) : null;
}

/** Creates or updates a miner, matched by id or (case-insensitive) name. */
export async function saveMiner(input: Partial<DarkClipMiner> & { name: string }, userId?: string): Promise<DarkClipMiner> {
  await ensureMinerTables();
  const existing = input.id ? await getMiner(input.id) : await getMiner(input.name);
  const merged = { ...(existing || {}), ...input } as DarkClipMiner;
  const sources = (merged.sources || []).map(normalizeSource).filter(Boolean) as MinerSource[];
  const values = [
    merged.name.trim(),
    merged.description ?? null,
    JSON.stringify(sources),
    JSON.stringify(merged.search_terms || []),
    merged.min_views ?? 1_000_000,
    merged.min_engagement ?? 0.02,
    merged.max_duration_sec ?? 90,
    merged.max_age_days ?? 365,
    merged.per_source_limit ?? 30,
    merged.layout_name ?? null,
    JSON.stringify(merged.post_defaults || {}),
    merged.auto_render ?? false,
    merged.renders_per_run ?? 1,
    merged.run_every_hours ?? 24,
    merged.active ?? true,
  ];
  if (existing) {
    const { rows } = await pool.query(
      `UPDATE public.dark_clips_miners SET
         name=$1, description=$2, sources=$3, search_terms=$4, min_views=$5, min_engagement=$6,
         max_duration_sec=$7, max_age_days=$8, per_source_limit=$9, layout_name=$10, post_defaults=$11,
         auto_render=$12, renders_per_run=$13, run_every_hours=$14, active=$15
       WHERE id=$16 RETURNING *`,
      [...values, existing.id]
    );
    return rowToMiner(rows[0]);
  }
  const { rows } = await pool.query(
    `INSERT INTO public.dark_clips_miners
       (name, description, sources, search_terms, min_views, min_engagement, max_duration_sec, max_age_days,
        per_source_limit, layout_name, post_defaults, auto_render, renders_per_run, run_every_hours, active, user_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
    [...values, userId || null]
  );
  return rowToMiner(rows[0]);
}

export async function deleteMiner(idOrName: string): Promise<boolean> {
  const miner = await getMiner(idOrName);
  if (!miner) return false;
  await pool.query(`DELETE FROM public.dark_clips_miners WHERE id = $1`, [miner.id]);
  return true;
}

/** Accepts {platform, handle}, "tiktok:@x", or a profile URL. */
export function normalizeSource(src: any): MinerSource | null {
  if (!src) return null;
  if (typeof src === 'string') {
    const s = src.trim();
    const m = s.match(/^(tiktok|youtube|instagram):(.+)$/i);
    if (m) return { platform: m[1].toLowerCase() as MinedPlatform, handle: m[2].trim() };
    if (/tiktok\.com/i.test(s)) return { platform: 'tiktok', handle: s };
    if (/youtube\.com|youtu\.be/i.test(s)) return { platform: 'youtube', handle: s };
    if (/instagram\.com/i.test(s)) return { platform: 'instagram', handle: s };
    return null;
  }
  const platform = String(src.platform || '').toLowerCase();
  if (!['tiktok', 'youtube', 'instagram'].includes(platform) || !src.handle) return null;
  return { platform: platform as MinedPlatform, handle: String(src.handle).trim() };
}

const handleOf = (h: string) => {
  const m = h.match(/(?:tiktok\.com|instagram\.com|youtube\.com)\/(@?[\w.\-]+)/i);
  const raw = (m ? m[1] : h).replace(/^@/, '');
  return raw;
};

async function ytdlpJsonLines(args: string[], timeoutMs = 120_000): Promise<any[]> {
  try {
    const { stdout } = await execFileP(getYtDlpPath(), ['--no-warnings', '--ignore-errors', ...args], {
      timeout: timeoutMs,
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
    return parseLines(stdout);
  } catch (err: any) {
    // yt-dlp exits non-zero when one entry fails but still prints the others.
    const lines = parseLines(String(err?.stdout || ''));
    if (!lines.length) throw new Error(String(err?.stderr || err?.message || 'yt-dlp falhou').trim().split(/\r?\n/).pop());
    return lines;
  }
}

function parseLines(out: string): any[] {
  const items: any[] = [];
  for (const line of out.split(/\r?\n/)) {
    if (!line.startsWith('{')) continue;
    try { items.push(JSON.parse(line)); } catch {}
  }
  return items;
}

const ageFrom = (ts?: number, uploadDate?: string): number | null => {
  if (ts) return Math.max(0, (Date.now() - ts * 1000) / 86_400_000);
  if (uploadDate && /^\d{8}$/.test(uploadDate)) {
    const d = Date.UTC(+uploadDate.slice(0, 4), +uploadDate.slice(4, 6) - 1, +uploadDate.slice(6, 8));
    return Math.max(0, (Date.now() - d) / 86_400_000);
  }
  return null;
};

function fromYtdlp(v: any, platform: MinedPlatform, sourceHandle: string): MinedCandidate | null {
  const url =
    platform === 'youtube' && v.id && !String(v.url || '').startsWith('http')
      ? `https://www.youtube.com/shorts/${v.id}`
      : v.webpage_url || v.url;
  if (!url) return null;
  return {
    platform,
    url,
    source_handle: sourceHandle,
    title: String(v.description || v.title || '').slice(0, 300),
    views: Number(v.view_count || 0),
    likes: Number(v.like_count || 0),
    comments: Number(v.comment_count || 0),
    duration_sec: Math.round(Number(v.duration || 0)),
    age_days: ageFrom(v.timestamp, v.upload_date),
    uploader: String(v.uploader_id || v.channel || v.uploader || '') || undefined,
  };
}

async function collectTikTok(handle: string, limit: number): Promise<MinedCandidate[]> {
  const h = handleOf(handle);
  const items = await ytdlpJsonLines(['--flat-playlist', '--playlist-end', String(limit), '--dump-json', `https://www.tiktok.com/@${h}`]);
  return items.map((v) => fromYtdlp(v, 'tiktok', `@${h}`)).filter(Boolean) as MinedCandidate[];
}

async function collectYouTubeChannel(handle: string, limit: number): Promise<MinedCandidate[]> {
  const base = /^https?:/.test(handle)
    ? handle.replace(/\/(shorts|videos|streams)?\/?$/, '')
    : /^UC[\w-]{20,}$/.test(handle)
      ? `https://www.youtube.com/channel/${handle}`
      : `https://www.youtube.com/@${handleOf(handle)}`;
  const items = await ytdlpJsonLines(['--flat-playlist', '--playlist-end', String(limit), '--dump-json', `${base}/shorts`]);
  return items.map((v) => fromYtdlp(v, 'youtube', handleOf(handle))).filter(Boolean) as MinedCandidate[];
}

async function collectYouTubeSearch(term: string, limit: number): Promise<MinedCandidate[]> {
  // Shorts filter (sp=EgIYAQ%3D%3D = "under 4 minutes") keeps the search on short vertical clips.
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(term)}&sp=EgIYAQ%253D%253D`;
  const items = await ytdlpJsonLines(['--flat-playlist', '--playlist-end', String(limit), '--dump-json', url]);
  return items.map((v) => fromYtdlp(v, 'youtube', `busca:${term}`)).filter(Boolean) as MinedCandidate[];
}

async function resolveApifyToken(userId?: string | null): Promise<string | null> {
  if (process.env.APIFY_TOKEN) return process.env.APIFY_TOKEN;
  if (userId) {
    const k = await getUserApiKey(userId, 'apify').catch(() => null);
    if (k) return k;
  }
  return null;
}

/** Instagram has no anonymous listing that survives datacenter IPs; Apify's reel scraper does it. */
async function collectInstagram(handles: string[], limit: number, token: string): Promise<MinedCandidate[]> {
  const res = await fetch('https://api.apify.com/v2/acts/apify~instagram-reel-scraper/run-sync-get-dataset-items?timeout=240', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ username: handles.map(handleOf), resultsLimit: limit }),
    signal: AbortSignal.timeout(270_000),
  });
  if (!res.ok) throw new Error(`Apify HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const items: any[] = await res.json();
  return items
    .filter((v) => v && (v.url || v.shortCode))
    .map((v) => {
      const ts = v.timestamp ? Date.parse(v.timestamp) / 1000 : undefined;
      return {
        platform: 'instagram' as const,
        url: v.url || `https://www.instagram.com/reel/${v.shortCode}/`,
        source_handle: `@${v.ownerUsername || ''}`,
        title: String(v.caption || '').slice(0, 300),
        views: Number(v.videoPlayCount || v.videoViewCount || 0),
        likes: Math.max(0, Number(v.likesCount || 0)),
        comments: Number(v.commentsCount || 0),
        duration_sec: Math.round(Number(v.videoDuration || 0)),
        age_days: ageFrom(ts),
      };
    });
}

export function engagementOf(c: MinedCandidate): number | null {
  if (!c.views || (!c.likes && !c.comments)) return null;
  return (c.likes + c.comments) / c.views;
}

/** Why a candidate fails the miner thresholds (null = it qualifies). */
export function rejectReason(c: MinedCandidate, m: DarkClipMiner): string | null {
  if (c.views < m.min_views) return `views ${c.views} < ${m.min_views}`;
  const eng = engagementOf(c);
  if (eng !== null && eng < m.min_engagement) return `engajamento ${(eng * 100).toFixed(2)}% < ${(m.min_engagement * 100).toFixed(2)}%`;
  if (c.duration_sec && c.duration_sec > m.max_duration_sec) return `duração ${c.duration_sec}s > ${m.max_duration_sec}s`;
  if (c.age_days !== null && c.age_days > m.max_age_days) return `idade ${Math.round(c.age_days)}d > ${m.max_age_days}d`;
  return null;
}

/** Views weighted by engagement; unknown engagement counts as the miner minimum. */
export function scoreOf(c: MinedCandidate, m: DarkClipMiner): number {
  const eng = engagementOf(c) ?? m.min_engagement;
  return Math.round(c.views * (1 + eng * 10));
}

/** YouTube blocks downloads from the VPS IP unless cookies are configured. */
export function serverCanDownloadYouTube(): boolean {
  return Boolean(process.env.YOUTUBE_COOKIES && process.env.YOUTUBE_COOKIES.trim().length > 10);
}

const runningMiners = new Set<string>();

export interface MinerRunReport {
  miner: string;
  startedAt: string;
  finishedAt?: string;
  collected: number;
  qualified: number;
  inserted: number;
  rendered: { url: string; postId?: string; videoUrl?: string; error?: string }[];
  sourceErrors: { source: string; error: string }[];
  adaptive?: { expandedQueries: string[]; blockedReuse: number; suggestedSources: string[]; memoryTokens: number };
  top: { url: string; views: number; engagement: string | null; score: number; status: string }[];
}

export async function runMiner(idOrName: string, opts: { render?: boolean; maxRenders?: number } = {}): Promise<MinerRunReport> {
  const miner = await getMiner(idOrName);
  if (!miner) throw new Error(`Minerador "${idOrName}" não encontrado.`);
  if (runningMiners.has(miner.id)) throw new Error(`Minerador "${miner.name}" já está rodando.`);
  runningMiners.add(miner.id);

  const report: MinerRunReport = {
    miner: miner.name,
    startedAt: new Date().toISOString(),
    collected: 0,
    qualified: 0,
    inserted: 0,
    rendered: [],
    sourceErrors: [],
    top: [],
  };

  try {
    const limit = Math.max(5, Math.min(miner.per_source_limit || 30, 100));
    const all: MinedCandidate[] = [];
    const igHandles: string[] = [];

    for (const src of miner.sources) {
      try {
        if (src.platform === 'tiktok') all.push(...(await collectTikTok(src.handle, limit)));
        else if (src.platform === 'youtube') all.push(...(await collectYouTubeChannel(src.handle, limit)));
        else if (src.platform === 'instagram') igHandles.push(src.handle);
      } catch (err: any) {
        report.sourceErrors.push({ source: `${src.platform}:${src.handle}`, error: err.message });
      }
    }
    const mem = await refreshMemory(miner).catch(() => null);
    const expanded = mem ? expandQueries(miner, mem) : [];
    if (mem && miner.search_terms[0]) {
      for (const q of await autocompleteQueries(miner.search_terms[0], 2)) {
        const st = mem.query.get(q);
        if (!expanded.includes(q) && !miner.search_terms.includes(q) && !(st && st.zero >= 3)) expanded.push(q);
      }
    }
    const queryHits = new Map<string, number>();
    const searchCands: MinedCandidate[] = [];
    for (const term of [...miner.search_terms, ...expanded]) {
      try {
        const got = await collectYouTubeSearch(term, limit);
        searchCands.push(...got);
        for (const g of got) if (!rejectReason(g, miner) && !reuseRisk(g)) queryHits.set(term, (queryHits.get(term) || 0) + 1);
        all.push(...got);
      } catch (err: any) {
        report.sourceErrors.push({ source: `busca:${term}`, error: err.message });
      }
    }
    if (igHandles.length) {
      const token = await resolveApifyToken(miner.user_id);
      if (!token) {
        report.sourceErrors.push({
          source: `instagram:${igHandles.join(',')}`,
          error: 'Sem token Apify (APIFY_TOKEN ou chave "apify" do usuário): Instagram não minerado.',
        });
      } else {
        try {
          all.push(...(await collectInstagram(igHandles, limit, token)));
        } catch (err: any) {
          report.sourceErrors.push({ source: `instagram:${igHandles.join(',')}`, error: err.message });
        }
      }
    }

    report.collected = all.length;
    const seen = new Set<string>();
    let blockedReuse = 0;
    for (const c of all) {
      if (seen.has(c.url)) continue;
      seen.add(c.url);
      if (rejectReason(c, miner)) continue;
      if (reuseRisk(c)) { blockedReuse++; continue; }
      report.qualified++;
      const eng = engagementOf(c);
      const { rows } = await pool.query(
        `INSERT INTO public.dark_clips_mined
           (miner_id, platform, url, source_handle, title, views, likes, comments, engagement, duration_sec, age_days, score)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (miner_id, url) DO UPDATE SET
           views = EXCLUDED.views, likes = EXCLUDED.likes, comments = EXCLUDED.comments,
           engagement = EXCLUDED.engagement, score = EXCLUDED.score, updated_at = NOW()
         RETURNING (xmax = 0) AS inserted`,
        [miner.id, c.platform, c.url, c.source_handle, c.title, c.views, c.likes, c.comments, eng, c.duration_sec || null, c.age_days, Math.round(scoreOf(c, miner) * (mem ? affinity(c, mem) : 1))]
      );
      if (rows[0]?.inserted) report.inserted++;
    }

    if (mem) {
      for (const q of [...miner.search_terms.slice(0, 0), ...expanded]) await recordQueryResult(miner.id, q, queryHits.get(q) || 0).catch(() => {});
      const suggested = await suggestSources(miner.id, searchCands.filter((c) => !rejectReason(c, miner)), miner.sources.map((s) => s.handle)).catch(() => [] as string[]);
      report.adaptive = { expandedQueries: expanded, blockedReuse, suggestedSources: suggested, memoryTokens: mem.token.size };
    }

    const shouldRender = opts.render ?? miner.auto_render;
    if (shouldRender) {
      const max = Math.max(0, Math.min(opts.maxRenders ?? miner.renders_per_run ?? 1, 5));
      const { rows: next } = await pool.query(
        `SELECT * FROM public.dark_clips_mined
         WHERE miner_id = $1 AND status IN ('new','approved') AND (platform <> 'youtube' OR $3)
         ORDER BY (status = 'approved') DESC, score DESC LIMIT $2`,
        [miner.id, max, serverCanDownloadYouTube()]
      );
      for (const cand of next) {
        report.rendered.push(await renderCandidate(miner, cand));
      }
    }

    const { rows: top } = await pool.query(
      `SELECT url, views, engagement, score, status FROM public.dark_clips_mined
       WHERE miner_id = $1 ORDER BY score DESC LIMIT 10`,
      [miner.id]
    );
    report.top = top.map((r: any) => ({
      url: r.url,
      views: Number(r.views),
      engagement: r.engagement !== null ? `${(Number(r.engagement) * 100).toFixed(2)}%` : null,
      score: Number(r.score),
      status: r.status,
    }));
    report.finishedAt = new Date().toISOString();
    await pool.query(`UPDATE public.dark_clips_miners SET last_run_at = NOW(), last_run_report = $1 WHERE id = $2`, [
      JSON.stringify(report),
      miner.id,
    ]);
    logger.info(
      `[DarkClips Miner] ${miner.name}: ${report.collected} coletados, ${report.qualified} qualificados, ${report.inserted} novos, ${report.rendered.length} renderizados.`,
      { context: 'Miner' }
    );
    return report;
  } finally {
    runningMiners.delete(miner.id);
  }
}

/** Renders one mined candidate with the miner's layout and posting defaults. */
export async function renderCandidate(miner: DarkClipMiner, cand: any) {
  const gate = transformGate(miner);
  if (gate) return { url: cand.url, error: `Render bloqueado: ${gate}` };
  const risk = reuseRisk({ title: cand.title || '', uploader: cand.source_handle } as any);
  if (risk) return { url: cand.url, error: `Render bloqueado: ${risk}` };
  await pool.query(`UPDATE public.dark_clips_mined SET status = 'rendering', error_message = NULL, updated_at = NOW() WHERE id = $1`, [cand.id]);
  try {
    const { renderDarkClipMcp } = await import('@/lib/mcp/darktube-tools');
    const pd = miner.post_defaults || {};
    const result: any = await renderDarkClipMcp({
      videoUrlOrLink: cand.url,
      layoutName: miner.layout_name || undefined,
      headline: pd.headline,
      downloadLocal: false,
      post: {
        ...pd,
        headline: undefined,
        origin: { miner_id: miner.id, miner_name: miner.name, mined_id: cand.id, views: Number(cand.views) },
      } as any,
    });
    const postId = result?.queuedPost?.postId || null;
    await pool.query(
      `UPDATE public.dark_clips_mined SET status = 'rendered', post_id = $1, error_message = NULL, updated_at = NOW() WHERE id = $2`,
      [postId, cand.id]
    );
    return { url: cand.url, postId, videoUrl: result?.videoUrl };
  } catch (err: any) {
    await pool.query(`UPDATE public.dark_clips_mined SET status = 'failed', error_message = $1, updated_at = NOW() WHERE id = $2`, [
      String(err.message).slice(0, 500),
      cand.id,
    ]);
    return { url: cand.url, error: err.message };
  }
}

export async function listCandidates(idOrName: string, status?: string, limit = 30) {
  const miner = await getMiner(idOrName);
  if (!miner) throw new Error(`Minerador "${idOrName}" não encontrado.`);
  const params: any[] = [miner.id, Math.min(limit, 200)];
  let where = `miner_id = $1`;
  if (status) {
    params.push(status);
    where += ` AND status = $3`;
  }
  const { rows } = await pool.query(
    `SELECT id, platform, url, source_handle, title, views, likes, comments, engagement, duration_sec, age_days, score, status, post_id, error_message
     FROM public.dark_clips_mined WHERE ${where} ORDER BY score DESC LIMIT $2`,
    params
  );
  return { miner: miner.name, candidates: rows };
}

export async function setCandidateStatus(ids: string[], status: 'approved' | 'rejected' | 'new') {
  await ensureMinerTables();
  const { rowCount } = await pool.query(
    `UPDATE public.dark_clips_mined SET status = $1, updated_at = NOW() WHERE id = ANY($2::uuid[])`,
    [status, ids]
  );
  return rowCount || 0;
}

let minerDaemon: NodeJS.Timeout | null = null;
let daemonBusy = false;

/** Runs active miners whose run_every_hours has elapsed; one at a time. */
export async function runDueMiners(): Promise<void> {
  if (daemonBusy) return;
  daemonBusy = true;
  try {
    await ensureMinerTables();
    const { rows } = await pool.query(
      `SELECT name FROM public.dark_clips_miners
       WHERE active = true AND run_every_hours > 0
         AND (last_run_at IS NULL OR last_run_at < NOW() - make_interval(hours => run_every_hours))
       ORDER BY last_run_at ASC NULLS FIRST`
    );
    for (const r of rows) {
      try {
        await runMiner(r.name);
      } catch (err: any) {
        logger.warn(`[DarkClips Miner] ${r.name}: ${err.message}`, { context: 'Miner' });
      }
    }
  } catch (err: any) {
    logger.warn(`[DarkClips Miner] Verificação de mineradores falhou: ${err.message}`, { context: 'Miner' });
  } finally {
    daemonBusy = false;
  }
}

export function startMinerDaemon(intervalMs = 15 * 60 * 1000): void {
  if (minerDaemon) return;
  minerDaemon = setInterval(() => runDueMiners().catch(() => {}), intervalMs);
  if (minerDaemon.unref) minerDaemon.unref();
}
