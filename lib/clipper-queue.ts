import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomBytes } from 'crypto';
import { pool } from '@/lib/db-client';

export type ClipperJobStatus = 'queued' | 'running' | 'done' | 'error';
export type ClipperJobAction = 'run' | 'post';

export interface ClipperJobPayload {
  dry?: boolean;
  url?: string;
  networks?: string[];
  stability?: number;
  filename?: string;
  title?: string;
  caption?: string;
  liveId?: string;
  hashtags?: string[];
  nicheRules?: string;
  topic?: string;
  profileConfig?: Record<string, any>;
}

export interface ClipperProfileRecord {
  slug: string;
  userId: string;
  name: string;
  topic: string;
  nicheRules: string;
  queries: string[];
  language: string;
  voiceEngine: string;
  voiceId: string;
  stability: number;
  minScore: number;
  minViews: number;
  minDurationSec: number;
  hashtags: string[];
  accountMap: Record<string, string[]>;
  facebookPageId: string;
  scheduleEnabled: boolean;
  publishTimes: string[];
  workflowRef: string;
  updatedAt: string;
}

export interface ClipperJobResult {
  outputFile?: string | null;
  videoUrl?: string | null;
  sheetUrl?: string | null;
  audit?: { ok: boolean; score: number; fails?: string[]; issues?: string[] } | null;
  postId?: string | null;
  scheduledYoutube?: string | null;
  summary?: string | null;
}

export interface ClipperJobRecord {
  id: string;
  userId: string;
  profile: string;
  action: ClipperJobAction;
  status: ClipperJobStatus;
  payload: ClipperJobPayload;
  progressStep: number;
  progressTotal: number;
  logs: string[];
  result: ClipperJobResult | null;
  error: string | null;
  workerId: string | null;
  createdAt: string;
  startedAt: string | null;
  updatedAt: string;
  finishedAt: string | null;
}

let tableReady = false;

export async function ensureClipperJobsTable(): Promise<void> {
  if (tableReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS clipper_jobs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      profile TEXT NOT NULL,
      action TEXT NOT NULL DEFAULT 'run',
      status TEXT NOT NULL DEFAULT 'queued',
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      progress_step INT NOT NULL DEFAULT 0,
      progress_total INT NOT NULL DEFAULT 5,
      logs JSONB NOT NULL DEFAULT '[]'::jsonb,
      result JSONB,
      error TEXT,
      worker_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      started_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      finished_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_clipper_jobs_user_status ON clipper_jobs (user_id, status, created_at);
    CREATE TABLE IF NOT EXISTS clipper_profiles (
      user_id TEXT NOT NULL,
      slug TEXT NOT NULL,
      name TEXT NOT NULL,
      topic TEXT NOT NULL DEFAULT '',
      niche_rules TEXT NOT NULL DEFAULT '',
      queries JSONB NOT NULL DEFAULT '[]'::jsonb,
      language TEXT NOT NULL DEFAULT 'pt-BR',
      voice_engine TEXT NOT NULL DEFAULT 'eleven',
      voice_id TEXT NOT NULL DEFAULT '',
      stability DOUBLE PRECISION NOT NULL DEFAULT 0.0,
      min_score INT NOT NULL DEFAULT 80,
      min_views INT NOT NULL DEFAULT 10000,
      min_duration_sec INT NOT NULL DEFAULT 2700,
      hashtags JSONB NOT NULL DEFAULT '["#cortes","#shorts"]'::jsonb,
      account_map JSONB NOT NULL DEFAULT '{}'::jsonb,
      facebook_page_id TEXT NOT NULL DEFAULT '',
      schedule_enabled BOOLEAN NOT NULL DEFAULT true,
      publish_times JSONB NOT NULL DEFAULT '["12:30","19:30"]'::jsonb,
      workflow_ref TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, slug)
    );
  `);
  tableReady = true;
}

function mapProfileRow(row: any): ClipperProfileRecord {
  return {
    slug: String(row.slug),
    userId: String(row.user_id),
    name: String(row.name || row.slug),
    topic: String(row.topic || ''),
    nicheRules: String(row.niche_rules || ''),
    queries: Array.isArray(row.queries) ? row.queries : [],
    language: String(row.language || 'pt-BR'),
    voiceEngine: String(row.voice_engine || 'eleven'),
    voiceId: String(row.voice_id || ''),
    stability: typeof row.stability === 'number' ? row.stability : 0.0,
    minScore: Number(row.min_score) || 80,
    minViews: Number(row.min_views) || 10000,
    minDurationSec: Number(row.min_duration_sec) || 2700,
    hashtags: Array.isArray(row.hashtags) ? row.hashtags : ['#cortes', '#shorts'],
    accountMap: row.account_map && typeof row.account_map === 'object' ? row.account_map : {},
    facebookPageId: String(row.facebook_page_id || ''),
    scheduleEnabled: Boolean(row.schedule_enabled),
    publishTimes: Array.isArray(row.publish_times) ? row.publish_times : ['12:30', '19:30'],
    workflowRef: String(row.workflow_ref || ''),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function listUserClipperProfiles(userId: string): Promise<ClipperProfileRecord[]> {
  await ensureClipperJobsTable();
  const res = await pool.query(
    `SELECT * FROM clipper_profiles WHERE user_id = $1 ORDER BY updated_at DESC`,
    [userId]
  );
  return res.rows.map(mapProfileRow);
}

export async function getUserClipperProfile(userId: string, slug: string): Promise<ClipperProfileRecord | null> {
  await ensureClipperJobsTable();
  const res = await pool.query(
    `SELECT * FROM clipper_profiles WHERE user_id = $1 AND slug = $2`,
    [userId, slug]
  );
  return res.rows[0] ? mapProfileRow(res.rows[0]) : null;
}

export async function saveUserClipperProfile(
  userId: string,
  input: Partial<ClipperProfileRecord> & { slug: string; name?: string }
): Promise<ClipperProfileRecord> {
  await ensureClipperJobsTable();
  const slug = String(input.slug || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-');
  if (!slug) throw new Error('Informe um identificador (slug) válido para o perfil/fluxo.');
  const existing = await getUserClipperProfile(userId, slug);
  const name = (input.name ?? existing?.name ?? slug).trim();
  const topic = input.topic ?? existing?.topic ?? '';
  const nicheRules = input.nicheRules ?? existing?.nicheRules ?? '';
  const queries = Array.isArray(input.queries) ? input.queries : existing?.queries ?? [];
  const language = input.language ?? existing?.language ?? 'pt-BR';
  const voiceEngine = input.voiceEngine ?? existing?.voiceEngine ?? 'eleven';
  const voiceId = input.voiceId ?? existing?.voiceId ?? '';
  const rawStab = input.stability !== undefined ? Number(input.stability) : existing?.stability ?? 0.0;
  const stability = ([0.0, 0.5, 1.0] as const).reduce(
    (best, cur) => (Math.abs(cur - rawStab) < Math.abs(best - rawStab) ? cur : best),
    0.0
  );
  const minScore = Math.max(50, Math.min(99, Number(input.minScore ?? existing?.minScore ?? 80)));
  const minViews = Math.max(0, Number(input.minViews ?? existing?.minViews ?? 10000));
  const minDurationSec = Math.max(60, Number(input.minDurationSec ?? existing?.minDurationSec ?? 2700));
  const hashtags = Array.isArray(input.hashtags) ? input.hashtags : existing?.hashtags ?? ['#cortes', '#shorts'];
  const accountMap = input.accountMap && typeof input.accountMap === 'object' ? input.accountMap : existing?.accountMap ?? {};
  const facebookPageId = input.facebookPageId ?? existing?.facebookPageId ?? '';
  const scheduleEnabled = input.scheduleEnabled !== undefined ? Boolean(input.scheduleEnabled) : existing?.scheduleEnabled ?? true;
  const publishTimes = Array.isArray(input.publishTimes) ? input.publishTimes : existing?.publishTimes ?? ['12:30', '19:30'];
  const workflowRef = input.workflowRef ?? existing?.workflowRef ?? '';

  const res = await pool.query(
    `INSERT INTO clipper_profiles (
       user_id, slug, name, topic, niche_rules, queries, language, voice_engine, voice_id,
       stability, min_score, min_views, min_duration_sec, hashtags, account_map,
       facebook_page_id, schedule_enabled, publish_times, workflow_ref, updated_at
     ) VALUES (
       $1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15::jsonb,$16,$17,$18::jsonb,$19,NOW()
     )
     ON CONFLICT (user_id, slug) DO UPDATE SET
       name = EXCLUDED.name,
       topic = EXCLUDED.topic,
       niche_rules = EXCLUDED.niche_rules,
       queries = EXCLUDED.queries,
       language = EXCLUDED.language,
       voice_engine = EXCLUDED.voice_engine,
       voice_id = EXCLUDED.voice_id,
       stability = EXCLUDED.stability,
       min_score = EXCLUDED.min_score,
       min_views = EXCLUDED.min_views,
       min_duration_sec = EXCLUDED.min_duration_sec,
       hashtags = EXCLUDED.hashtags,
       account_map = EXCLUDED.account_map,
       facebook_page_id = EXCLUDED.facebook_page_id,
       schedule_enabled = EXCLUDED.schedule_enabled,
       publish_times = EXCLUDED.publish_times,
       workflow_ref = EXCLUDED.workflow_ref,
       updated_at = NOW()
     RETURNING *`,
    [
      userId, slug, name, topic, nicheRules, JSON.stringify(queries), language, voiceEngine, voiceId,
      stability, minScore, minViews, minDurationSec, JSON.stringify(hashtags), JSON.stringify(accountMap),
      facebookPageId, scheduleEnabled, JSON.stringify(publishTimes), workflowRef,
    ]
  );
  return mapProfileRow(res.rows[0]);
}

function mapRow(row: any): ClipperJobRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    profile: String(row.profile),
    action: (row.action === 'post' ? 'post' : 'run') as ClipperJobAction,
    status: row.status as ClipperJobStatus,
    payload: (row.payload && typeof row.payload === 'object' ? row.payload : {}) as ClipperJobPayload,
    progressStep: Number(row.progress_step || 0),
    progressTotal: Number(row.progress_total || 5),
    logs: Array.isArray(row.logs) ? row.logs : [],
    result: row.result && typeof row.result === 'object' ? (row.result as ClipperJobResult) : null,
    error: row.error ? String(row.error) : null,
    workerId: row.worker_id ? String(row.worker_id) : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    startedAt: row.started_at ? new Date(row.started_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
    finishedAt: row.finished_at ? new Date(row.finished_at).toISOString() : null,
  };
}

export async function enqueueClipperJob(params: {
  userId: string;
  profile: string;
  action?: ClipperJobAction;
  payload?: ClipperJobPayload;
}): Promise<ClipperJobRecord> {
  await ensureClipperJobsTable();
  const id = `clip_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`;
  const action: ClipperJobAction = params.action === 'post' ? 'post' : 'run';
  const payload: ClipperJobPayload = { ...(params.payload || {}) };
  if (!payload.profileConfig) {
    const dbProfile = await getUserClipperProfile(params.userId, params.profile).catch(() => null);
    if (dbProfile) {
      payload.profileConfig = {
        slug: dbProfile.slug,
        name: dbProfile.name,
        topic: dbProfile.topic,
        nicheRules: dbProfile.nicheRules,
        queries: dbProfile.queries,
        language: dbProfile.language,
        voiceEngine: dbProfile.voiceEngine,
        voiceId: dbProfile.voiceId,
        stability: dbProfile.stability,
        minScore: dbProfile.minScore,
        minViews: dbProfile.minViews,
        minDurationSec: dbProfile.minDurationSec,
        hashtags: dbProfile.hashtags,
        accountMap: dbProfile.accountMap,
        facebookPageId: dbProfile.facebookPageId,
        scheduleEnabled: dbProfile.scheduleEnabled,
        publishTimes: dbProfile.publishTimes,
        workflowRef: dbProfile.workflowRef,
      };
    }
  }
  const initLog =
    action === 'post'
      ? `Job enfileirado para publicação (${params.profile} · ${payload.filename || ''}). Aguardando Agente Local...`
      : `Job Clipper Piloto v4 enfileirado (${params.profile}${payload.dry !== false ? ' · modo ensaio' : ' · autopiloto'}). Aguardando Agente Local...`;

  const res = await pool.query(
    `INSERT INTO clipper_jobs (id, user_id, profile, action, status, payload, progress_step, progress_total, logs)
     VALUES ($1, $2, $3, $4, 'queued', $5::jsonb, 0, 5, $6::jsonb)
     RETURNING *`,
    [id, params.userId, params.profile, action, JSON.stringify(payload), JSON.stringify([initLog])]
  );
  return mapRow(res.rows[0]);
}

export async function claimNextClipperJob(userId: string, workerId: string): Promise<ClipperJobRecord | null> {
  await ensureClipperJobsTable();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const sel = await client.query(
      `SELECT id FROM clipper_jobs
       WHERE user_id = $1 AND status = 'queued'
       ORDER BY created_at ASC
       LIMIT 1
       FOR UPDATE SKIP LOCKED`,
      [userId]
    );
    if (!sel.rows.length) {
      await client.query('COMMIT');
      return null;
    }
    const jobId = sel.rows[0].id;
    const upd = await client.query(
      `UPDATE clipper_jobs
       SET status = 'running',
           worker_id = $2,
           started_at = COALESCE(started_at, NOW()),
           updated_at = NOW(),
           logs = logs || $3::jsonb
       WHERE id = $1
       RETURNING *`,
      [jobId, workerId, JSON.stringify([`Agente Local (${workerId}) assumiu o job.`])]
    );
    await client.query('COMMIT');
    return mapRow(upd.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function reportClipperJobProgress(params: {
  jobId: string;
  userId: string;
  progressStep?: number;
  progressTotal?: number;
  logLines?: string[];
}): Promise<ClipperJobRecord | null> {
  await ensureClipperJobsTable();
  const existing = await getClipperJob(params.jobId, params.userId);
  if (!existing) return null;

  const mergedLogs = [...existing.logs, ...(params.logLines || []).map((l) => String(l).slice(0, 300))].slice(-80);
  const step = typeof params.progressStep === 'number' ? params.progressStep : existing.progressStep;
  const total = typeof params.progressTotal === 'number' ? params.progressTotal : existing.progressTotal;

  const res = await pool.query(
    `UPDATE clipper_jobs
     SET progress_step = $3,
         progress_total = $4,
         logs = $5::jsonb,
         updated_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING *`,
    [params.jobId, params.userId, step, total, JSON.stringify(mergedLogs)]
  );
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

export async function completeClipperJob(params: {
  jobId: string;
  userId: string;
  status: 'done' | 'error';
  result?: ClipperJobResult | null;
  error?: string | null;
  logLines?: string[];
}): Promise<ClipperJobRecord | null> {
  await ensureClipperJobsTable();
  const existing = await getClipperJob(params.jobId, params.userId);
  if (!existing) return null;

  const mergedLogs = [...existing.logs, ...(params.logLines || []).map((l) => String(l).slice(0, 300))].slice(-80);
  const finalStep = params.status === 'done' ? existing.progressTotal : existing.progressStep;

  const res = await pool.query(
    `UPDATE clipper_jobs
     SET status = $3,
         progress_step = $4,
         result = $5::jsonb,
         error = $6,
         logs = $7::jsonb,
         updated_at = NOW(),
         finished_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING *`,
    [
      params.jobId,
      params.userId,
      params.status,
      finalStep,
      params.result ? JSON.stringify(params.result) : null,
      params.error ? String(params.error).slice(0, 1000) : null,
      JSON.stringify(mergedLogs),
    ]
  );
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

export async function getClipperJob(jobId: string, userId?: string): Promise<ClipperJobRecord | null> {
  await ensureClipperJobsTable();
  const res = userId
    ? await pool.query(`SELECT * FROM clipper_jobs WHERE id = $1 AND user_id = $2`, [jobId, userId])
    : await pool.query(`SELECT * FROM clipper_jobs WHERE id = $1`, [jobId]);
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

export async function listClipperJobs(userId: string, limit = 15): Promise<ClipperJobRecord[]> {
  await ensureClipperJobsTable();
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 15));
  const res = await pool.query(
    `SELECT * FROM clipper_jobs WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [userId, safeLimit]
  );
  return res.rows.map(mapRow);
}

export function listClipperProfileFiles() {
  const cutsDir = process.env.CUTS_DIR || path.join(os.homedir(), 'darktube-cuts');
  const dirs = [
    path.join(cutsDir, 'profiles'),
    path.join(process.cwd(), 'scripts', 'cuts-worker', 'profiles'),
  ];
  const seen = new Set<string>();
  const profiles: any[] = [];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.json')) continue;
      const slug = path.basename(f, '.json');
      if (seen.has(slug)) continue;
      seen.add(slug);
      try {
        const raw = fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\uFEFF/, '');
        const parsed = JSON.parse(raw);
        profiles.push({
          slug: parsed.slug || slug,
          name: parsed.name || slug,
          topic: parsed.topic || '',
          language: parsed.language || 'pt-BR',
          voiceEngine: parsed.voiceEngine || (parsed.voiceId ? 'eleven' : 'edge'),
          stability: typeof parsed.stability === 'number' ? parsed.stability : 0.0,
          minScore: Number(parsed.minScore) || 80,
          hashtags: Array.isArray(parsed.hashtags) ? parsed.hashtags : ['#cortes', '#shorts'],
          scheduleEnabled: Boolean(parsed.scheduleEnabled),
          publishTimes: Array.isArray(parsed.publishTimes) ? parsed.publishTimes : [],
          networks: Object.keys(parsed.accountMap || {}),
        });
      } catch {}
    }
  }
  return profiles;
}
