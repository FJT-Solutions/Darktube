import { pool } from '@/lib/db-client';
import { getUserApiKey, upsertUserApiKey } from '@/lib/database';
import { findSocialAccountLabel, getSocialAccounts } from '@/lib/social-accounts';
import { isVpsDirectSocialAllowed } from '@/lib/residential-guard';

export type SocialPublishMode = 'extension' | 'vps';
export const SOCIAL_PUBLISH_MODE_KEY = 'social_publish_mode';
export const SOCIAL_ACCOUNT_PUBLISH_MODES_KEY = 'social_account_publish_modes';
export type AccountPublishModesMap = Record<string, SocialPublishMode>;

export async function getUserSocialPublishMode(userId: string): Promise<SocialPublishMode> {
  if (!isVpsDirectSocialAllowed()) return 'extension';
  try {
    const val = await getUserApiKey(userId, SOCIAL_PUBLISH_MODE_KEY);
    return val === 'vps' ? 'vps' : 'extension';
  } catch {
    return 'extension';
  }
}

export async function setUserSocialPublishMode(userId: string, mode: SocialPublishMode): Promise<SocialPublishMode> {
  const normalized: SocialPublishMode =
    mode === 'vps' && isVpsDirectSocialAllowed() ? 'vps' : 'extension';
  await upsertUserApiKey(userId, SOCIAL_PUBLISH_MODE_KEY, normalized);
  return normalized;
}

export async function getUserAccountPublishModes(userId: string): Promise<AccountPublishModesMap> {
  try {
    const raw = await getUserApiKey(userId, SOCIAL_ACCOUNT_PUBLISH_MODES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: AccountPublishModesMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v === 'extension' || v === 'vps') {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export async function setUserAccountPublishModes(
  userId: string,
  modes: Record<string, SocialPublishMode | 'default' | null | undefined>,
): Promise<AccountPublishModesMap> {
  const current = await getUserAccountPublishModes(userId);
  const next: AccountPublishModesMap = { ...current };
  for (const [rawKey, val] of Object.entries(modes || {})) {
    const key = String(rawKey || '').trim();
    if (!key) continue;
    if (val === 'extension' || val === 'vps') {
      next[key] = val;
    } else if (val === 'default' || val === null) {
      delete next[key];
    }
  }
  await upsertUserApiKey(userId, SOCIAL_ACCOUNT_PUBLISH_MODES_KEY, JSON.stringify(next));
  return next;
}

export async function setSingleAccountPublishMode(
  userId: string,
  platform: string,
  accountId: string,
  mode: SocialPublishMode | 'default',
): Promise<AccountPublishModesMap> {
  const cleanPlat = String(platform || '').toLowerCase().trim();
  const cleanAcc = sanitizeAccountId(accountId);
  const key = cleanPlat ? `${cleanPlat}:${cleanAcc}` : cleanAcc;
  return setUserAccountPublishModes(userId, { [key]: mode });
}

export async function resolveAccountPublishMode(
  userId: string,
  platform: string,
  accountId: string,
  opts?: {
    globalMode?: SocialPublishMode;
    accountModes?: AccountPublishModesMap;
    accountFallbackMode?: SocialPublishMode;
  },
): Promise<SocialPublishMode> {
  if (!isVpsDirectSocialAllowed()) return 'extension';
  const cleanPlat = String(platform || '').toLowerCase().trim();
  const cleanAcc = sanitizeAccountId(accountId);
  const modes = opts?.accountModes ?? (userId ? await getUserAccountPublishModes(userId) : {});
  const byPlatAcc = modes[`${cleanPlat}:${cleanAcc}`];
  if (byPlatAcc === 'extension' || byPlatAcc === 'vps') return byPlatAcc;
  const byAcc = modes[cleanAcc];
  if (byAcc === 'extension' || byAcc === 'vps') return byAcc;
  if (opts?.accountFallbackMode === 'extension' || opts?.accountFallbackMode === 'vps') {
    return opts.accountFallbackMode;
  }
  return opts?.globalMode ?? (userId ? await getUserSocialPublishMode(userId) : 'extension');
}

export type SocialPlatform = 'instagram' | 'tiktok' | 'facebook' | 'youtube';
export type SocialAction = 'publish' | 'archive' | 'unarchive' | 'set_privacy' | 'connect';
export type SocialExecutor = 'extension' | 'local_agent' | 'vps_proxy';
export type SocialJobStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

export const ALLOWED_SOCIAL_PLATFORMS: SocialPlatform[] = ['instagram', 'tiktok', 'facebook', 'youtube'];
export const ALLOWED_SOCIAL_ACTIONS: SocialAction[] = ['publish', 'archive', 'unarchive', 'set_privacy', 'connect'];
export const ALLOWED_SOCIAL_EXECUTORS: SocialExecutor[] = ['extension', 'local_agent', 'vps_proxy'];

export interface SocialJobPayload {
  accountLabel?: string;
  videoUrl?: string;
  thumbnailPath?: string;
  thumbnailUrl?: string;
  aiLabel?: boolean;
  caption?: string;
  title?: string;
  description?: string;
  privacy?: string;
  postUrl?: string;
  shortcode?: string;
  mediaId?: string;
  latest?: boolean;
  proxy?: string;
  extra?: Record<string, unknown>;
}

export interface SocialAgentJob {
  id: string;
  user_id: string;
  platform: SocialPlatform;
  action: SocialAction;
  executor: SocialExecutor;
  account_id: string;
  account_label?: string | null;
  status: SocialJobStatus;
  payload: SocialJobPayload;
  post_id: string | null;
  scheduled_for: string;
  attempts: number;
  claimed_at: string | null;
  finished_at: string | null;
  rehearsed_at: string | null;
  published_url: string | null;
  result: Record<string, unknown> | null;
  error_message: string | null;
  created_at: string;
}

export interface EnqueueSocialJobInput {
  platform: SocialPlatform;
  action: SocialAction;
  executor?: SocialExecutor;
  accountId?: string;
  accountLabel?: string;
  postId?: string | null;
  scheduledFor?: string | null;
  videoUrl?: string;
  thumbnailPath?: string;
  thumbnailUrl?: string;
  aiLabel?: boolean;
  caption?: string;
  title?: string;
  description?: string;
  privacy?: string;
  postUrl?: string;
  shortcode?: string;
  mediaId?: string;
  latest?: boolean;
  hasProxy?: boolean;
  extra?: Record<string, unknown>;
  initialStatus?: SocialJobStatus;
  initialResult?: Record<string, unknown> | null;
  initialError?: string | null;
}

const RUNNING_TIMEOUT_MIN = 20;
const AGENT_ONLINE_WINDOW_SEC = 120;

let tablesReady = false;

export async function ensureSocialAgentTables(): Promise<void> {
  if (tablesReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.social_agent_jobs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL,
      platform TEXT NOT NULL,
      action TEXT NOT NULL,
      executor TEXT NOT NULL,
      account_id TEXT NOT NULL DEFAULT 'default',
      account_label TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      post_id UUID,
      scheduled_for TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      attempts INT NOT NULL DEFAULT 0,
      claimed_at TIMESTAMPTZ,
      finished_at TIMESTAMPTZ,
      rehearsed_at TIMESTAMPTZ,
      published_url TEXT,
      result JSONB,
      error_message TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE public.social_agent_jobs ADD COLUMN IF NOT EXISTS account_label TEXT;
    CREATE INDEX IF NOT EXISTS social_agent_jobs_claim_idx
      ON public.social_agent_jobs (user_id, executor, status, scheduled_for, created_at);
    CREATE INDEX IF NOT EXISTS social_agent_jobs_user_recent_idx
      ON public.social_agent_jobs (user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS public.social_agents (
      user_id UUID NOT NULL,
      executor TEXT NOT NULL,
      last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      info JSONB NOT NULL DEFAULT '{}'::jsonb,
      PRIMARY KEY (user_id, executor)
    );

    CREATE TABLE IF NOT EXISTS public.social_agent_pair_codes (
      code_hash TEXT PRIMARY KEY,
      user_id UUID NOT NULL,
      user_snapshot JSONB NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  tablesReady = true;
}

export function sanitizeAccountId(raw?: string): string {
  const clean = String(raw || 'default').trim().replace(/^@+/, '').replace(/[^a-zA-Z0-9_.-]+/g, '_');
  return clean || 'default';
}

/**
 * Decide o executor compatível para (platform, action, hasProxy, requestedExecutor, accountId).
 * Regras empíricas (28-29/11/2026):
 * - Instagram archive/unarchive: NUNCA pela extensão Web (Instagram Web não tem arquivar Reel e derruba sessão).
 *   Usa 'vps_proxy' se houver proxy residencial na chamada VPS, senão 'local_agent' (instagrapi Android isolado no PC do usuário).
 * - Instagram set_privacy: recusado (não existe no fluxo de Reels).
 * - Multi-contas (accountId !== 'default'): usa 'local_agent' por padrão (perfil de navegador persistente por conta no PC do usuário),
 *   pois a extensão Web opera apenas 1 conta por rede no perfil principal do Chrome.
 * - Conta única ('default'): aceita 'extension' ou 'local_agent'.
 */
export function resolveExecutor(
  platform: SocialPlatform,
  action: SocialAction,
  hasProxy: boolean,
  requestedExecutor?: SocialExecutor,
  accountId?: string,
): SocialExecutor {
  // 'connect' = abrir o login da conta no navegador do PC do usuário: só o Agente Local faz isso.
  if (action === 'connect') return 'local_agent';

  if (platform === 'instagram' && action === 'set_privacy') {
    throw new Error('Instagram não suporta set_privacy para Reels. Use action="archive" ou "unarchive".');
  }

  if (platform === 'instagram' && (action === 'archive' || action === 'unarchive')) {
    if (requestedExecutor === 'extension') {
      throw new Error('Arquivar/desarquivar Reels no Instagram não é suportado via extensão Web. Use "local_agent" (IP residencial) ou "vps_proxy" (proxy residencial).');
    }
    if (requestedExecutor === 'vps_proxy') return 'vps_proxy';
    if (requestedExecutor === 'local_agent') return 'local_agent';
    return hasProxy ? 'vps_proxy' : 'local_agent';
  }

  if (requestedExecutor && requestedExecutor !== 'extension') {
    if (requestedExecutor === 'vps_proxy' && platform !== 'instagram') {
      throw new Error(`Executor "${requestedExecutor}" não suportado para ${platform}/${action}. Use "local_agent" ou "extension".`);
    }
  }

  if (requestedExecutor) {
    return requestedExecutor;
  }

  // Publishing is owned by the local agent for every account (28-30/11/2026 decision):
  // the extension only publishes when explicitly requested, so both engines never race for the same job.
  void accountId;
  return 'local_agent';
}

export async function enqueueSocialJob(
  userId: string,
  input: EnqueueSocialJobInput,
): Promise<SocialAgentJob> {
  await ensureSocialAgentTables();

  if (!ALLOWED_SOCIAL_PLATFORMS.includes(input.platform)) {
    throw new Error(`Plataforma inválida: ${String(input.platform)}`);
  }
  if (!ALLOWED_SOCIAL_ACTIONS.includes(input.action)) {
    throw new Error(`Ação inválida: ${String(input.action)}`);
  }

  const accountId = sanitizeAccountId(input.accountId);
  const executor = resolveExecutor(input.platform, input.action, Boolean(input.hasProxy), input.executor, accountId);

  let accountLabel = input.accountLabel ? String(input.accountLabel).trim() : '';
  if (!accountLabel && userId) {
    try {
      const registered = await getSocialAccounts(userId);
      accountLabel = findSocialAccountLabel(registered, input.platform, accountId) || '';
    } catch {
      // fallback silencioso
    }
  }

  // Sanitiza extra para garantir que NUNCA vaze proxy ou cookie no banco
  let safeExtra: Record<string, unknown> | undefined;
  if (input.extra && typeof input.extra === 'object') {
    safeExtra = { ...input.extra };
    if ('proxy' in safeExtra) {
      safeExtra.proxy = '[redacted]';
    }
    if ('cookies' in safeExtra) {
      delete safeExtra.cookies;
    }
  }

  // Nunca gravar URL/credencial de proxy no banco
  const payload: SocialJobPayload = {
    ...(accountLabel ? { accountLabel } : {}),
    ...(input.videoUrl ? { videoUrl: String(input.videoUrl) } : {}),
    ...(input.thumbnailPath ? { thumbnailPath: String(input.thumbnailPath) } : {}),
    ...(input.thumbnailUrl ? { thumbnailUrl: String(input.thumbnailUrl) } : {}),
    ...(input.aiLabel !== undefined ? { aiLabel: Boolean(input.aiLabel) } : {}),
    ...(input.caption !== undefined ? { caption: String(input.caption) } : {}),
    ...(input.title !== undefined ? { title: String(input.title) } : {}),
    ...(input.description !== undefined ? { description: String(input.description) } : {}),
    ...(input.privacy ? { privacy: String(input.privacy) } : {}),
    ...(input.postUrl ? { postUrl: String(input.postUrl) } : {}),
    ...(input.shortcode ? { shortcode: String(input.shortcode) } : {}),
    ...(input.mediaId ? { mediaId: String(input.mediaId) } : {}),
    ...(input.latest ? { latest: true } : {}),
    ...(input.hasProxy ? { proxy: '[redacted]' } : {}),
    ...(safeExtra ? { extra: safeExtra } : {}),
  };

  const status: SocialJobStatus = input.initialStatus || 'pending';
  const finishedAt = status === 'completed' || status === 'failed' ? new Date().toISOString() : null;
  const scheduledFor = input.scheduledFor ? new Date(input.scheduledFor).toISOString() : new Date().toISOString();

  // Trava anti-duplicidade para publish: bloqueia se mesmo videoUrl/basename ou mesmo título já estiver ativo/concluído nessa conta
  if (input.action === 'publish' && status === 'pending' && !(input.extra as any)?.allow_duplicate) {
    const rawUrl = String(input.videoUrl || '').trim();
    const normTitle = String(input.title || '').trim().toLowerCase();
    const urlBase = rawUrl
      ? rawUrl.split('?')[0].split('/').pop()?.replace(/_\d{10,13}(?=\.[a-z0-9]+$)/i, '').toLowerCase() || ''
      : '';
    const { rows: dupRows } = await pool.query<{ id: string; status: string; video_url: string | null; title: string | null }>(
      `SELECT id, status, payload->>'videoUrl' AS video_url, payload->>'title' AS title
         FROM public.social_agent_jobs
        WHERE user_id = $1
          AND platform = $2
          AND account_id = $3
          AND action = 'publish'
          AND status IN ('pending', 'running', 'completed')
        ORDER BY created_at DESC
        LIMIT 200`,
      [userId, input.platform, accountId],
    );
    for (const d of dupRows) {
      const existingBase = String(d.video_url || '')
        .split('?')[0]
        .split('/')
        .pop()
        ?.replace(/_\d{10,13}(?=\.[a-z0-9]+$)/i, '')
        .toLowerCase() || '';
      const existingTitle = String(d.title || '').trim().toLowerCase();
      if (urlBase && existingBase && urlBase === existingBase) {
        throw new Error(`Bloqueio anti-duplicidade: o vídeo "${urlBase}" já foi publicado ou enfileirado em ${input.platform}/${accountId} (job ${d.id}).`);
      }
      if (normTitle.length >= 12 && existingTitle && normTitle === existingTitle) {
        throw new Error(`Bloqueio anti-duplicidade: o título "${input.title}" já foi publicado ou enfileirado em ${input.platform}/${accountId} (job ${d.id}).`);
      }
    }
  }

  // Se vinculado a um post de dark_clips_posts, marca como 'publishing' para o scheduler não duplicar
  if (input.postId && status === 'pending' && input.action === 'publish') {
    await pool.query(
      `UPDATE public.dark_clips_posts
         SET status = 'publishing', error_message = NULL
       WHERE id = $1 AND status IN ('scheduled', 'rendered', 'pending')`,
      [input.postId],
    ).catch(() => {});
  }

  const { rows } = await pool.query<SocialAgentJob>(
    `INSERT INTO public.social_agent_jobs
      (user_id, platform, action, executor, account_id, account_label, status, payload, post_id, scheduled_for, finished_at, result, error_message)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12::jsonb, $13)
     RETURNING *`,
    [
      userId,
      input.platform,
      input.action,
      executor,
      accountId,
      accountLabel || null,
      status,
      JSON.stringify(payload),
      input.postId || null,
      scheduledFor,
      finishedAt,
      input.initialResult ? JSON.stringify(input.initialResult) : null,
      input.initialError || null,
    ],
  );

  return rows[0];
}

export async function claimNextSocialJob(
  userId: string,
  opts: {
    executor: SocialExecutor;
    platforms?: SocialPlatform[];
    accountId?: string | null;
    accountIds?: string[] | null;
    dryRun?: boolean;
  },
): Promise<SocialAgentJob | null> {
  await ensureSocialAgentTables();

  const platforms = (opts.platforms && opts.platforms.length > 0 ? opts.platforms : ALLOWED_SOCIAL_PLATFORMS)
    .filter((p): p is SocialPlatform => ALLOWED_SOCIAL_PLATFORMS.includes(p));
  if (platforms.length === 0) return null;

  const rawAccounts: string[] = [];
  if (Array.isArray(opts.accountIds)) {
    for (const a of opts.accountIds) {
      if (a && String(a).trim()) rawAccounts.push(sanitizeAccountId(String(a)));
    }
  }
  if (opts.accountId && String(opts.accountId).trim()) {
    const cleanSingle = sanitizeAccountId(String(opts.accountId));
    if (!rawAccounts.includes(cleanSingle)) rawAccounts.push(cleanSingle);
  }

  // Regra de isolamento por perfil: o Agente Local SÓ pega jobs das contas para as quais tem perfil local.
  if (opts.executor === 'local_agent' && rawAccounts.length === 0) {
    return null;
  }

  // A extensão Web não escolhe conta (opera 1 conta por rede no navegador principal): sem accountId explícito, só pega 'default'.
  const effectiveAccounts: string[] =
    rawAccounts.length > 0 ? rawAccounts : opts.executor === 'extension' ? ['default'] : [];

  const allowedExecutors: SocialExecutor[] =
    opts.executor === 'local_agent' ? ['local_agent', 'extension'] : [opts.executor];

  // Watchdog: libera jobs travados em 'running' há mais de 20 min
  await pool.query(
    `UPDATE public.social_agent_jobs
       SET status = CASE WHEN attempts < 3 THEN 'pending' ELSE 'failed' END,
           error_message = CASE WHEN attempts < 3 THEN 'Timeout de execução (reenfileirado)' ELSE 'Excedeu tentativas após timeout' END,
           finished_at = CASE WHEN attempts < 3 THEN NULL ELSE NOW() END
     WHERE user_id = $1
       AND executor = ANY($2::text[])
       AND status = 'running'
       AND claimed_at < NOW() - ($3::int * INTERVAL '1 minute')`,
    [userId, allowedExecutors, RUNNING_TIMEOUT_MIN],
  );

  const dryRunClause = opts.dryRun ? 'AND rehearsed_at IS NULL' : '';

  const { rows } = await pool.query<SocialAgentJob>(
    `UPDATE public.social_agent_jobs
       SET status = 'running',
           executor = $2,
           claimed_at = NOW(),
           attempts = attempts + 1
     WHERE id = (
       SELECT id
         FROM public.social_agent_jobs
        WHERE user_id = $1
          AND executor = ANY($3::text[])
          AND status = 'pending'
          AND platform = ANY($4::text[])
          AND (cardinality($5::text[]) = 0 OR account_id = ANY($5::text[]))
          AND scheduled_for <= NOW()
          ${dryRunClause}
        ORDER BY scheduled_for ASC, created_at ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
     )
     RETURNING *`,
    [userId, opts.executor, allowedExecutors, platforms, effectiveAccounts],
  );

  return rows[0] || null;
}

export async function completeSocialJob(
  userId: string,
  input: {
    jobId: string;
    status: 'completed' | 'failed';
    publishedUrl?: string | null;
    result?: Record<string, unknown> | null;
    error?: string | null;
    dryRun?: boolean;
  },
): Promise<SocialAgentJob | null> {
  await ensureSocialAgentTables();

  // Modo Ensaio (dryRun): se passou, devolve o job para 'pending' marcado com rehearsed_at=NOW()
  // para poder ser publicado de verdade quando o operador ligar o modo Live, sem looping no modo ensaio.
  if (input.dryRun && input.status === 'completed') {
    const { rows } = await pool.query<SocialAgentJob>(
      `UPDATE public.social_agent_jobs
         SET status = 'pending',
             rehearsed_at = NOW(),
             result = $3::jsonb,
             error_message = NULL
       WHERE id = $1 AND user_id = $2 AND status = 'running'
       RETURNING *`,
      [input.jobId, userId, JSON.stringify({ ...(input.result || {}), dryRun: true })],
    );
    return rows[0] || null;
  }

  const { rows } = await pool.query<SocialAgentJob>(
    `UPDATE public.social_agent_jobs
       SET status = $3,
           finished_at = NOW(),
           published_url = COALESCE($4, published_url),
           result = COALESCE($5::jsonb, result),
           error_message = $6
     WHERE id = $1 AND user_id = $2 AND status = 'running'
     RETURNING *`,
    [
      input.jobId,
      userId,
      input.status,
      input.publishedUrl || null,
      input.result ? JSON.stringify(input.result) : null,
      input.error || null,
    ],
  );

  const job = rows[0] || null;

  if (job && job.post_id && job.action === 'publish' && !input.dryRun) {
    const postStatus = input.status === 'completed' ? 'published' : 'failed';
    await pool.query(
      `UPDATE public.dark_clips_posts
         SET status = $2,
             error_message = $3
       WHERE id = $1`,
      [job.post_id, postStatus, input.error || null],
    ).catch(() => {});
  }

  return job;
}

export async function touchSocialAgent(
  userId: string,
  executor: SocialExecutor,
  info: Record<string, unknown>,
): Promise<number> {
  await ensureSocialAgentTables();

  await pool.query(
    `INSERT INTO public.social_agents (user_id, executor, last_seen, info)
     VALUES ($1, $2, NOW(), $3::jsonb)
     ON CONFLICT (user_id, executor)
     DO UPDATE SET last_seen = NOW(), info = EXCLUDED.info`,
    [userId, executor, JSON.stringify(info || {})],
  );

  const accounts = Array.isArray(info?.accounts)
    ? (info.accounts as unknown[]).map((a) => sanitizeAccountId(String(a))).filter(Boolean)
    : [];

  if (executor === 'local_agent' && accounts.length > 0) {
    const { rows } = await pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
         FROM public.social_agent_jobs
        WHERE user_id = $1
          AND executor IN ('local_agent', 'extension')
          AND status = 'pending'
          AND account_id = ANY($2::text[])`,
      [userId, accounts],
    );
    return Number(rows[0]?.cnt || 0);
  }

  const { rows } = await pool.query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt
       FROM public.social_agent_jobs
      WHERE user_id = $1 AND executor = $2 AND status = 'pending'`,
    [userId, executor],
  );
  return Number(rows[0]?.cnt || 0);
}

export async function getSocialAgentStatus(userId: string) {
  await ensureSocialAgentTables();

  const [agentsRes, pendingRes, recentRes] = await Promise.all([
    pool.query<{ executor: SocialExecutor; last_seen: string; info: Record<string, unknown>; online: boolean }>(
      `SELECT executor, last_seen, info,
              (last_seen > NOW() - ($2::int * INTERVAL '1 second')) AS online
         FROM public.social_agents
        WHERE user_id = $1
        ORDER BY executor ASC`,
      [userId, AGENT_ONLINE_WINDOW_SEC],
    ),
    pool.query<{ executor: SocialExecutor; platform: SocialPlatform; count: string }>(
      `SELECT executor, platform, COUNT(*)::text AS count
         FROM public.social_agent_jobs
        WHERE user_id = $1 AND status = 'pending'
        GROUP BY executor, platform`,
      [userId],
    ),
    pool.query<SocialAgentJob>(
      `SELECT *
         FROM public.social_agent_jobs
        WHERE user_id = $1
        ORDER BY created_at DESC
        LIMIT 20`,
      [userId],
    ),
  ]);

  return {
    agents: agentsRes.rows,
    pending: pendingRes.rows.map((r) => ({
      executor: r.executor,
      platform: r.platform,
      count: Number(r.count || 0),
    })),
    recentJobs: recentRes.rows,
  };
}


/** Enfileira "abrir login da conta" para o Agente Local, sem duplicar se já houver um aberto para a mesma conta/rede. */
export async function enqueueConnectJob(
  userId: string,
  input: { platform: SocialPlatform; accountId: string; accountLabel?: string },
): Promise<SocialAgentJob> {
  await ensureSocialAgentTables();
  const accountId = sanitizeAccountId(input.accountId);
  const { rows } = await pool.query<SocialAgentJob>(
    `SELECT * FROM public.social_agent_jobs
      WHERE user_id = $1 AND action = 'connect' AND platform = $2 AND account_id = $3
        AND status IN ('pending', 'running')
      ORDER BY created_at DESC LIMIT 1`,
    [userId, input.platform, accountId],
  );
  if (rows[0]) return rows[0];
  return enqueueSocialJob(userId, {
    platform: input.platform,
    action: 'connect',
    executor: 'local_agent',
    accountId,
    accountLabel: input.accountLabel,
  });
}
