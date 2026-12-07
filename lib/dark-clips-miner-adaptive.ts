/**
 * lib/dark-clips-miner-adaptive.ts
 * Adaptive layer for the per-profile DarkClips miners:
 *  - per-profile memory (tokens/hashtags/sources/queries that led to approved or rendered clips)
 *  - affinity scoring, query expansion (mixing winning words) and source suggestions
 *  - filter for official trailers / rights-holder uploads (reuse risk for monetization)
 *  - transformation gate: a render needs an explicit transform plan (own layout, captions, commentary)
 */

import { pool } from '@/lib/db-client';
import type { DarkClipMiner, MinedCandidate } from '@/lib/dark-clips-miner';

let memoryReady = false;

export async function ensureMemoryTable(): Promise<void> {
  if (memoryReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.dark_clips_miner_memory (
      miner_id UUID REFERENCES public.dark_clips_miners(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,            -- token | source | query | source_suggestion
      key TEXT NOT NULL,
      wins INT DEFAULT 0,
      losses INT DEFAULT 0,
      runs INT DEFAULT 0,            -- query: runs tried; query/runs_zero tracked in zero_runs
      zero_runs INT DEFAULT 0,
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (miner_id, kind, key)
    );
  `);
  memoryReady = true;
}

const STOP = new Set(
  'a o e de do da dos das um uma para por com sem que em no na nos nas se ao os as the and of to in on for with is it this that you your fyp foryou foryoupage viral tiktok shorts short video videos reels new'.split(' ')
);

export function tokensOf(title: string): string[] {
  const out = new Set<string>();
  for (const m of String(title || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').matchAll(/#?[a-z0-9_]{3,}/g)) {
    const t = m[0];
    if (!STOP.has(t.replace('#', ''))) out.add(t);
  }
  return [...out].slice(0, 40);
}

// Official / rights-holder content that tends to trigger "reused content" or Content ID.
const OFFICIAL_RE = /\b(official\s+(trailer|teaser|video|clip)|trailer\s*(oficial|\d)?|teaser\s+trailer|gameplay\s+reveal|rockstar\s+games|vevo|warner|netflix|disney|hbo|sony\s+pictures)\b/i;
const OFFICIAL_CHANNEL_RE = /(rockstar\s*games|vevo|netflix|disney|warner|hbo|sony|ign\b|gamespot|playstation|xbox)/i;

export function reuseRisk(c: MinedCandidate & { uploader?: string }): string | null {
  if (OFFICIAL_RE.test(c.title)) return 'trailer/conteúdo oficial no título';
  if (c.uploader && OFFICIAL_CHANNEL_RE.test(c.uploader)) return `canal oficial/detentor de direitos (${c.uploader})`;
  return null;
}

type Memory = { token: Map<string, number>; source: Map<string, number>; query: Map<string, { wins: number; zero: number; runs: number }> };

/** Rebuild token/source memory from human decisions + render outcomes, then load it. */
export async function refreshMemory(miner: DarkClipMiner): Promise<Memory> {
  await ensureMemoryTable();
  const { rows } = await pool.query(
    `SELECT title, source_handle, status FROM public.dark_clips_mined WHERE miner_id = $1 AND status IN ('approved','rendered','rejected','failed')`,
    [miner.id]
  );
  const agg = new Map<string, { wins: number; losses: number; kind: string }>();
  const bump = (kind: string, key: string, win: boolean) => {
    const id = `${kind}\u0000${key}`;
    const a = agg.get(id) || { wins: 0, losses: 0, kind };
    if (win) a.wins++; else a.losses++;
    agg.set(id, a);
  };
  for (const r of rows) {
    const win = r.status === 'approved' || r.status === 'rendered';
    for (const t of tokensOf(r.title)) bump('token', t, win);
    if (r.source_handle) bump('source', r.source_handle, win);
  }
  for (const [id, a] of agg) {
    const key = id.split('\u0000')[1];
    await pool.query(
      `INSERT INTO public.dark_clips_miner_memory (miner_id, kind, key, wins, losses) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (miner_id, kind, key) DO UPDATE SET wins = EXCLUDED.wins, losses = EXCLUDED.losses, updated_at = NOW()`,
      [miner.id, a.kind, key, a.wins, a.losses]
    );
  }
  const { rows: mem } = await pool.query(`SELECT kind, key, wins, losses, runs, zero_runs FROM public.dark_clips_miner_memory WHERE miner_id = $1`, [miner.id]);
  const out: Memory = { token: new Map(), source: new Map(), query: new Map() };
  for (const m of mem) {
    // Laplace-smoothed win rate centred on 0: range -1..+1
    const w = (m.wins - m.losses) / (m.wins + m.losses + 2);
    if (m.kind === 'token') out.token.set(m.key, w);
    else if (m.kind === 'source') out.source.set(m.key, w);
    else if (m.kind === 'query') out.query.set(m.key, { wins: m.wins, zero: m.zero_runs, runs: m.runs });
  }
  return out;
}

/** Multiplier (0.5..2) applied to the base score from what worked for this profile. */
export function affinity(c: MinedCandidate, mem: Memory): number {
  const toks = tokensOf(c.title);
  let sum = 0, n = 0;
  for (const t of toks) {
    const w = mem.token.get(t);
    if (w !== undefined) { sum += w; n++; }
  }
  const tokenAff = n ? sum / n : 0;
  const srcAff = mem.source.get(c.source_handle) ?? 0;
  return Math.max(0.5, Math.min(2, 1 + 0.6 * tokenAff + 0.4 * srcAff));
}

/** New search queries: mix each existing term with winning tokens; expire queries that keep returning nothing. */
export function expandQueries(miner: DarkClipMiner, mem: Memory, max = 3): string[] {
  const winners = [...mem.token.entries()].filter(([, w]) => w > 0.15).sort((a, b) => b[1] - a[1]).map(([t]) => t.replace('#', '')).slice(0, 8);
  const base = miner.search_terms.filter((t) => !mem.query.has(t) || (mem.query.get(t)!.zero < 3));
  const out: string[] = [];
  for (const term of miner.search_terms.slice(0, 4)) {
    for (const w of winners) {
      if (term.toLowerCase().includes(w)) continue;
      const q = `${term} ${w}`;
      const st = mem.query.get(q);
      if (st && st.zero >= 3) continue; // expired
      if (!base.includes(q) && !out.includes(q)) out.push(q);
      if (out.length >= max) return out;
    }
  }
  return out;
}

export async function recordQueryResult(minerId: string, query: string, qualified: number): Promise<void> {
  await pool.query(
    `INSERT INTO public.dark_clips_miner_memory (miner_id, kind, key, wins, runs, zero_runs) VALUES ($1,'query',$2,$3,1,$4)
     ON CONFLICT (miner_id, kind, key) DO UPDATE SET
       wins = public.dark_clips_miner_memory.wins + $3, runs = public.dark_clips_miner_memory.runs + 1,
       zero_runs = CASE WHEN $3 > 0 THEN 0 ELSE public.dark_clips_miner_memory.zero_runs + 1 END, updated_at = NOW()`,
    [minerId, query, qualified, qualified > 0 ? 0 : 1]
  );
}

/** Channels that produced qualified candidates via search; suggested as new sources (human approves). */
export async function suggestSources(minerId: string, cands: (MinedCandidate & { uploader?: string })[], known: string[]): Promise<string[]> {
  const counts = new Map<string, number>();
  for (const c of cands) if (c.uploader && !reuseRisk(c)) counts.set(c.uploader, (counts.get(c.uploader) || 0) + 1);
  const picked = [...counts.entries()].filter(([h, n]) => n >= 2 && !known.some((k) => k.replace(/^@/, '').toLowerCase() === h.replace(/^@/, '').toLowerCase())).map(([h]) => h);
  for (const h of picked) {
    await pool.query(
      `INSERT INTO public.dark_clips_miner_memory (miner_id, kind, key, wins) VALUES ($1,'source_suggestion',$2,$3)
       ON CONFLICT (miner_id, kind, key) DO UPDATE SET wins = EXCLUDED.wins, updated_at = NOW()`,
      [minerId, h, counts.get(h)]
    );
  }
  return picked;
}

/**
 * Transformation gate. Default: the miner needs its own layout (captions/framing). Set
 * post_defaults.require_transform = true to also demand a transform plan (commentary, reframe,
 * reorder or own_captions); require_transform = false disables the gate.
 */
export function transformGate(miner: DarkClipMiner): string | null {
  const pd = miner.post_defaults || {};
  if (pd.require_transform === false) return null;
  if (!miner.layout_name) return 'sem layout próprio: o clip sairia sem transformação';
  if (pd.require_transform === true) {
    const t = pd.transform || {};
    if (!(t.commentary || t.reframe || t.reorder || t.own_captions)) return 'defina post_defaults.transform (commentary, reframe, reorder ou own_captions)';
  }
  return null;
}

/** YouTube autocomplete suggestions for a term (free, no key): real queries people type. */
export async function autocompleteQueries(term: string, max = 3): Promise<string[]> {
  try {
    const r = await fetch(`https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(term)}`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return [];
    const j: any = await r.json();
    const list: string[] = Array.isArray(j?.[1]) ? j[1] : [];
    return list.filter((s) => s.toLowerCase() !== term.toLowerCase()).slice(0, max);
  } catch {
    return [];
  }
}
