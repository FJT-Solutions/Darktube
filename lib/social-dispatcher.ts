import path from 'path';
import fs from 'fs';
import { pool } from '@/lib/db-client';
import { logger } from '@/lib/logger';
import { getPythonCommand, safeSpawn } from '@/lib/python-runtime';
import { getUserApiKey } from '@/lib/database';
import { restoreAccountCookiesToDisk, getSocialAccounts } from './social-accounts';
import {
  ALLOWED_SOCIAL_PLATFORMS,
  enqueueSocialJob,
  getUserSocialPublishMode,
  type SocialPlatform,
  type SocialPublishMode,
} from './social-agent-queue';

const activePostDispatches = new Set<string>();

export function isDispatcherBusy(): boolean {
  return activePostDispatches.size > 0;
}

export function isValidVideoUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  // Reject raw UUIDs (e.g. 11e526cf-e7fa-4f26-b28d-ea131493a523)
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
    return false;
  }
  return (
    trimmed.startsWith('/api/storage/') ||
    trimmed.startsWith('/storage/') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://')
  );
}

export interface DispatchOptions {
  post: {
    id: string;
    user_id?: string;
    clip_id?: string;
    title?: string;
    rendered_video_url?: string;
    remodel_data?: any;
    target_accounts?: string[];
    scheduled_at?: string;
    status?: string;
  };
  videoUrl?: string;
  targetAccounts?: string[];
  facebookPageId?: string;
  accountMap?: Record<string, any>;
  caption?: string;
  hashtags?: string[];
  title?: string;
  publishMode?: SocialPublishMode;
}

export async function triggerSocialDispatcher(options: DispatchOptions): Promise<{ success: boolean; error?: string }> {
  const { post } = options;
  if (!post || !post.id) {
    return { success: false, error: 'Post ID is required' };
  }

  // Prevent duplicate concurrent launches for the same post ID
  if (activePostDispatches.has(post.id)) {
    logger.info(`[Social Dispatcher] Post ${post.id} já está em processo de despacho ativo. Ignorando chamada concorrente.`, {
      context: 'Scheduler',
    });
    return { success: true };
  }
  activePostDispatches.add(post.id);
  setTimeout(() => activePostDispatches.delete(post.id), 5 * 60 * 1000);

  // 1. Resolve and validate the video URL
  let videoUrl = options.videoUrl || post.rendered_video_url || '';
  if (!isValidVideoUrl(videoUrl)) {
    activePostDispatches.delete(post.id);
    logger.warn(`[Social Dispatcher] Post ${post.id} não possui vídeo renderizado válido (${videoUrl}). Disparo adiado.`, {
      context: 'Scheduler',
    });
    return { success: false, error: 'Video URL is not valid or ready yet' };
  }

  // 2. Resolve target accounts
  let targetAccounts = [...(options.targetAccounts || post.target_accounts || [])];
  if (!targetAccounts || targetAccounts.length === 0) {
    activePostDispatches.delete(post.id);
    logger.info(`[Social Dispatcher] Post ${post.id} não possui contas de destino selecionadas. Nenhum upload necessário.`, {
      context: 'Scheduler',
    });
    return { success: true };
  }

  // 3. Resolve caption and hashtags
  const remodelData = typeof post.remodel_data === 'string'
    ? (() => { try { return JSON.parse(post.remodel_data); } catch { return {}; } })()
    : (post.remodel_data || {});
  const flowProjectId = typeof remodelData?.flow_project_id === 'string' && remodelData.flow_project_id.trim()
    ? remodelData.flow_project_id.trim()
    : null;
  const caption = options.caption || remodelData?.post_caption || remodelData?.caption || post.title || 'Dark Clip';
  const hashtagsArray = options.hashtags || remodelData?.hashtags || [];
  const hashtagsFormatted = Array.isArray(hashtagsArray)
    ? hashtagsArray.map((h: string) => (h.startsWith('#') ? h : `#${h}`)).join(' ')
    : '';
  const fullCaption = `${caption} ${hashtagsFormatted}`.trim();

  // 3b. Roteamento para Extensão Residencial (IP do usuário, sem coligação com a VPS)
  let resolvedUserId = post.user_id || '';
  if (!resolvedUserId) {
    try {
      const uRes = await pool.query(`SELECT user_id FROM public.dark_clips_posts WHERE id = $1 LIMIT 1`, [post.id]);
      if (uRes.rows[0]?.user_id) resolvedUserId = String(uRes.rows[0].user_id);
    } catch (_) {}
  }

  const requestedMode = options.publishMode || remodelData?.publish_mode;
  const effectivePublishMode: SocialPublishMode =
    requestedMode === 'extension' || requestedMode === 'vps'
      ? requestedMode
      : (resolvedUserId ? await getUserSocialPublishMode(resolvedUserId) : 'vps');

  if (effectivePublishMode === 'extension' && resolvedUserId) {
    const extPlatforms = targetAccounts.filter((p) =>
      ALLOWED_SOCIAL_PLATFORMS.includes(String(p).toLowerCase() as SocialPlatform),
    );
    const remainingVpsPlatforms = targetAccounts.filter(
      (p) => !ALLOWED_SOCIAL_PLATFORMS.includes(String(p).toLowerCase() as SocialPlatform),
    );

    if (extPlatforms.length > 0) {
      const accountMapForExt = options.accountMap || remodelData?.selected_accounts_by_platform || remodelData?.selectedAccountsByPlatform || {};
      for (const platRaw of extPlatforms) {
        const plat = String(platRaw).toLowerCase() as SocialPlatform;
        const mapped = accountMapForExt[plat];
        const accList = Array.isArray(mapped)
          ? mapped.filter(Boolean)
          : (typeof mapped === 'string' && mapped && mapped !== 'all' ? [mapped] : ['default']);

        for (const accId of accList) {
          await enqueueSocialJob(resolvedUserId, {
            platform: plat,
            action: 'publish',
            executor: 'extension',
            accountId: String(accId),
            postId: post.id,
            videoUrl,
            caption: fullCaption,
            title: post.title || options.title || 'Dark Clip',
            description: fullCaption,
          });
        }
      }

      logger.info(`[Social Dispatcher] Post ${post.id} enfileirado na Extensão Residencial para: ${extPlatforms.join(', ')}`, {
        context: 'Scheduler',
      });

      if (remainingVpsPlatforms.length === 0) {
        await pool.query(
          `UPDATE public.dark_clips_posts SET status = 'publishing', rendered_video_url = COALESCE($1, rendered_video_url), error_message = NULL WHERE id = $2`,
          [videoUrl, post.id],
        ).catch(() => {});
        activePostDispatches.delete(post.id);
        return { success: true };
      }

      targetAccounts = remainingVpsPlatforms;
    }
  }

  // 4. Resolve Facebook Page ID
  const facebookPageId = options.facebookPageId || remodelData?.facebook_page_id || remodelData?.facebookPageId;

  // 5. Resolve local video file or accessible URL
  let videoArg = videoUrl;
  const tempDir = path.resolve(process.cwd(), 'scripts/social-uploader/sessions/temp');
  if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

  // If stored in PostgreSQL public.storage_files, export buffer directly to local temp file
  if (videoUrl.includes('/api/storage/')) {
    const filename = path.basename(videoUrl);
    try {
      let sf = await pool.query('SELECT content FROM public.storage_files WHERE filename = $1', [filename]);
      if (sf.rows.length === 0 && filename.startsWith('rendered_')) {
        const altFilename = filename.replace(/^rendered_/, '');
        sf = await pool.query('SELECT content FROM public.storage_files WHERE filename = $1', [altFilename]);
      }
      if (sf.rows.length > 0 && sf.rows[0].content && sf.rows[0].content.length > 10000) {
        const localTempPath = path.join(tempDir, `dispatch_${post.id}.mp4`);
        fs.writeFileSync(localTempPath, sf.rows[0].content);
        videoArg = localTempPath;
        logger.info(`[Social Dispatcher] Vídeo extraído diretamente do storage DB para disco local (${(sf.rows[0].content.length / (1024 * 1024)).toFixed(2)} MB): ${localTempPath}`, {
          context: 'Scheduler',
        });
      }
    } catch (dbErr: any) {
      logger.warn(`[Social Dispatcher] Aviso ao extrair buffer do banco: ${dbErr?.message}`, { context: 'Scheduler' });
    }
  }

  // If videoUrl is Remotion storage path (/storage/darkclip_....mp4) and not on disk yet, fetch from candidates
  if (!fs.existsSync(/*turbopackIgnore: true*/ videoArg) && videoUrl.includes('/storage/')) {
    const CANDIDATE_URLS = [
      'http://n8n-remotionservice-ry6eh9:3001',
      process.env.REMOTION_SERVICE_URL?.replace(/\/render$/, ''),
      process.env.REMOTION_SERVER_URL,
      'http://localhost:3001',
    ].filter(Boolean) as string[];

    const cleanPath = videoUrl.startsWith('http') ? new URL(videoUrl).pathname : videoUrl;
    for (const base of CANDIDATE_URLS) {
      const fetchUrl = `${base.replace(/\/+$/, '')}${cleanPath.startsWith('/') ? '' : '/'}${cleanPath}`;
      try {
        const checkRes = await fetch(fetchUrl);
        if (checkRes.ok) {
          const arrayBuf = await checkRes.arrayBuffer();
          const buffer = Buffer.from(arrayBuf);
          if (buffer.length > 10000) {
            const localTempPath = path.join(tempDir, `dispatch_${post.id}.mp4`);
            fs.writeFileSync(localTempPath, buffer);
            videoArg = localTempPath;
            logger.info(`[Social Dispatcher] Vídeo baixado do container Remotion para disco local (${(buffer.length / (1024 * 1024)).toFixed(2)} MB): ${localTempPath}`, {
              context: 'Scheduler',
            });
            break;
          }
        }
      } catch (_) {}
    }
  }

  // Fallback: If not exported to local file and is relative URL, format full URL
  if (!fs.existsSync(/*turbopackIgnore: true*/ videoArg) && !videoArg.startsWith('http')) {
    const baseSiteUrl =
      process.env.NEXTAUTH_URL ||
      process.env.NEXT_PUBLIC_SITE_URL ||
      process.env.NEXT_PUBLIC_APP_URL ||
      'http://localhost:3000';
    videoArg = `${baseSiteUrl.replace(/\/+$/, '')}${videoArg.startsWith('/') ? '' : '/'}${videoArg}`;
  }

  const platformsArg = targetAccounts.join(',');

  // 6. Update post status to 'publishing' in DB (and sync Flow project status if linked)
  try {
    await pool.query(
      `UPDATE public.dark_clips_posts SET
        status = 'publishing',
        rendered_video_url = COALESCE($1, rendered_video_url),
        error_message = NULL
      WHERE id = $2`,
      [videoUrl, post.id]
    );
    if (flowProjectId) {
      await pool.query(
        `UPDATE public.flow_projects SET status = 'publishing', updated_at = NOW() WHERE id = $1`,
        [flowProjectId]
      ).catch(() => {});
    }
  } catch (err: any) {
    logger.warn(`[Social Dispatcher] Erro ao atualizar status para publishing: ${err?.message}`, { context: 'Scheduler' });
  }

  // 7. Launch Python dispatcher in background
  try {
    const uploaderScript = path.resolve(process.cwd(), 'scripts/social-uploader/dispatcher.py');
    const logDir = path.resolve(process.cwd(), 'scripts/social-uploader/sessions');
    const logFile = path.join(logDir, 'dispatcher.log');
    if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
    const outLog = fs.openSync(logFile, 'a');

    // Resolve mapeamento de multi-contas
    const accountMap = options.accountMap || remodelData?.selected_accounts_by_platform || remodelData?.selectedAccountsByPlatform || {};
    if (post.user_id && accountMap && Object.keys(accountMap).length > 0) {
      const allRegisteredAccounts = await getSocialAccounts(post.user_id);
      for (const [plat, accTarget] of Object.entries(accountMap)) {
        if (accTarget === 'all') {
          const platAccs = allRegisteredAccounts.filter((a) => a.platform === plat && a.connected);
          for (const acc of platAccs) {
            await restoreAccountCookiesToDisk(post.user_id, plat, acc.id);
          }
        } else {
          const accList = Array.isArray(accTarget) ? accTarget : [accTarget];
          for (const aId of accList) {
            if (typeof aId === 'string' && aId) {
              await restoreAccountCookiesToDisk(post.user_id, plat, aId);
            }
          }
        }
      }
    }

    const spawnArgs = [
      uploaderScript,
      '--video', videoArg,
      '--caption', fullCaption,
      '--title', post.title || options.title || 'Dark Clip Meme',
      '--video-url', videoArg.startsWith('http') ? videoArg : videoUrl,
      '--platforms', platformsArg,
      '--post-id', post.id,
    ];
    if (facebookPageId) {
      spawnArgs.push('--facebook-page-id', facebookPageId);
    }
    if (accountMap && Object.keys(accountMap).length > 0) {
      spawnArgs.push('--account-map', JSON.stringify(accountMap));
    }

    const scriptDir = path.resolve(process.cwd(), 'scripts/social-uploader');
    const pythonCmd = getPythonCommand();
    const child = safeSpawn(pythonCmd, ['-u', ...spawnArgs], {
      cwd: scriptDir,
      detached: true,
      stdio: ['ignore', outLog, outLog],
      env: {
        ...process.env,
        PYTHONPATH: `${scriptDir}${path.delimiter}${process.env.PYTHONPATH || ''}`,
        DATABASE_URL: process.env.DATABASE_URL || '',
      },
    });

    child.on('error', (err) => {
      activePostDispatches.delete(post.id);
      logger.error(`[Social Dispatcher] Erro no processo Python para post ${post.id}: ${err.message}`, { context: 'Scheduler' });
    });

    child.on('exit', async (code, signal) => {
      activePostDispatches.delete(post.id);
      logger.info(`[Social Dispatcher] Processo Python finalizado (code: ${code}, signal: ${signal}) para post ${post.id}`, { context: 'Scheduler' });
      if (code === 0) {
        try {
          await pool.query(
            `UPDATE public.dark_clips_posts SET
               status = 'published',
               published_at = NOW(),
               error_message = NULL
             WHERE id = $1 AND status = 'publishing'`,
            [post.id]
          );
          if (flowProjectId) {
            await pool.query(
              `UPDATE public.flow_projects SET status = 'published', updated_at = NOW() WHERE id = $1`,
              [flowProjectId]
            ).catch(() => {});
          }
          logger.info(`[Social Dispatcher] ✅ Post ${post.id} confirmado como 'published' com sucesso!`, { context: 'Scheduler' });
        } catch (dbErr: any) {
          logger.error(`[Social Dispatcher] Erro ao registrar status publicado no DB: ${dbErr?.message}`, { context: 'Scheduler' });
        }
      } else {
        let errorSnippet = `Código de saída: ${code}`;
        try {
          if (fs.existsSync(logFile)) {
            const rawLog = fs.readFileSync(logFile, 'utf-8');
            const lines = rawLog.trim().split('\n').filter(Boolean);
            if (lines.length > 0) {
              errorSnippet = lines.slice(-10).join(' | ');
            }
          }
        } catch (_) {}

        logger.error(`[Social Dispatcher] Falha fatal no despachante Python para post ${post.id}: ${errorSnippet}`, { context: 'Scheduler' });

        try {
          await pool.query(
            `UPDATE public.dark_clips_posts SET
              status = 'failed',
              error_message = COALESCE(error_message, $1)
            WHERE id = $2 AND status = 'publishing'`,
            [`Falha no processo de envio: ${errorSnippet.slice(0, 450)}`, post.id]
          );
          if (flowProjectId) {
            await pool.query(
              `UPDATE public.flow_projects SET status = 'publish_failed', updated_at = NOW() WHERE id = $1`,
              [flowProjectId]
            ).catch(() => {});
          }
        } catch (dbErr: any) {
          logger.error(`[Social Dispatcher] Erro ao registrar falha no DB: ${dbErr?.message}`, { context: 'Scheduler' });
        }
      }

      // Avança a fila automaticamente se houver itens aguardando
      try {
        const { processNextQueueItem } = await import('@/lib/dark-clips-queue');
        setTimeout(() => processNextQueueItem(), 1000);
      } catch (_) {}
    });
    child.unref();

    logger.scheduler(`🚀 Despachante nativo acionado para redes: ${platformsArg} (Post: ${post.id})`, {
      logFile,
      videoArg,
      platforms: platformsArg,
    });
  } catch (uErr: any) {
    activePostDispatches.delete(post.id);
    logger.error(`Erro ao disparar despachante nativo: ${uErr?.message}`, { context: 'Scheduler' });
    return { success: false, error: uErr?.message };
  }

  // 8. If n8n webhook is configured, notify it
  try {
    let webhookUrl = post.user_id ? await getUserApiKey(post.user_id, 'n8n_webhook') : null;
    if (!webhookUrl) webhookUrl = process.env.N8N_PRODUCTION_WEBHOOK_URL || null;

    if (webhookUrl) {
      await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'dark_clips_publish',
          postId: post.id,
          userId: post.user_id,
          videoUrl,
          title: post.title,
          caption,
          hashtags: hashtagsArray,
          targetAccounts,
          scheduledAt: post.scheduled_at,
          timestamp: new Date().toISOString(),
        }),
      });
    }
  } catch (dispatchErr: any) {
    logger.error('Webhook dispatch error:', dispatchErr, { context: 'Scheduler' });
  }

  return { success: true };
}
