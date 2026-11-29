import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db-client';
import { uploadMediaFile } from '@/lib/storage';
import { triggerSocialDispatcher } from '@/lib/social-dispatcher';
import { computeRenderTiming } from '@/lib/render-timing';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const historyId = body.historyId || body.session_id || body.history_id || '';
    const templateId = body.template_id || body.templateId || '';
    const status = body.status || 'completed';
    const videoUrl = body.videoUrl || body.video_url || body.body?.videoUrl || body.body?.video_url || '';
    const error = body.error || body.body?.error || '';

    const isValidUuid = (str: string) =>
      typeof str === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);

    let query = '';
    let queryParams: any[] = [];

    if (status === 'completed') {
      if (isValidUuid(historyId)) {
        query = `UPDATE public.remodeling_history SET status = $1, video_url = $2 WHERE id = $3 RETURNING *`;
        queryParams = ['completed', videoUrl, historyId];
      } else if (isValidUuid(templateId)) {
        query = `UPDATE public.remodeling_history SET status = $1, video_url = $2 WHERE id = (
          SELECT id FROM public.remodeling_history WHERE template_id = $3 ORDER BY dispatched_at DESC LIMIT 1
        ) RETURNING *`;
        queryParams = ['completed', videoUrl, templateId];
      } else {
        query = `UPDATE public.remodeling_history SET status = $1, video_url = $2 WHERE id = (
          SELECT id FROM public.remodeling_history ORDER BY dispatched_at DESC LIMIT 1
        ) RETURNING *`;
        queryParams = ['completed', videoUrl];
      }
    } else {
      if (isValidUuid(historyId)) {
        query = `UPDATE public.remodeling_history SET status = $1, error_message = $2 WHERE id = $3 RETURNING *`;
        queryParams = ['failed', error, historyId];
      } else if (isValidUuid(templateId)) {
        query = `UPDATE public.remodeling_history SET status = $1, error_message = $2 WHERE id = (
          SELECT id FROM public.remodeling_history WHERE template_id = $3 ORDER BY dispatched_at DESC LIMIT 1
        ) RETURNING *`;
        queryParams = ['failed', error, templateId];
      } else {
        query = `UPDATE public.remodeling_history SET status = $1, error_message = $2 WHERE id = (
          SELECT id FROM public.remodeling_history ORDER BY dispatched_at DESC LIMIT 1
        ) RETURNING *`;
        queryParams = ['failed', error];
      }
    }

    const { rows } = await pool.query(query, queryParams);
    let deliveryTimeMs: number | null = null;
    let deliveryTimeLabel: string | null = null;
    if (rows[0]?.dispatched_at) {
      const finishedIso = new Date().toISOString();
      const timing = computeRenderTiming({
        createdAt: rows[0].dispatched_at,
        finishedAt: finishedIso,
      });
      deliveryTimeMs = timing.totalDeliveryMs;
      deliveryTimeLabel = timing.totalDeliveryLabel;
      try {
        const curPayload =
          typeof rows[0].payload === 'string'
            ? JSON.parse(rows[0].payload || '{}')
            : (rows[0].payload || {});
        await pool.query(`UPDATE public.remodeling_history SET payload = $1 WHERE id = $2`, [
          JSON.stringify({
            ...curPayload,
            deliveryFinishedAt: finishedIso,
            deliveryTimeMs,
            deliveryTimeLabel,
          }),
          rows[0].id,
        ]);
      } catch {}
    }
    console.log(
      `[Production Webhook] Histórico atualizado com sucesso (${status})${deliveryTimeLabel ? ` — Tempo de entrega: ${deliveryTimeLabel}` : ''}.`
    );

    // Atualizar dark_clips_posts caso o historyId pertença a um render de Dark Clips
    try {
      if (isValidUuid(historyId)) {
        let finalVideoUrl = videoUrl;
        if (status === 'completed' && videoUrl) {
          try {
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
                  if (buffer.length > 10000 && buffer.includes(Buffer.from('moov'))) {
                    const filename = `rendered_darkclip_${historyId}.mp4`;
                    finalVideoUrl = await uploadMediaFile(buffer, filename, 'video/mp4');
                    console.log(`[Production Webhook] ✅ Vídeo final persistido com sucesso no storage DB: ${finalVideoUrl}`);
                    break;
                  }
                }
              } catch (_) {}
            }
          } catch (persistErr) {
            console.warn('[Production Webhook] Falha ao persistir vídeo no storage_files:', persistErr);
          }
        }

        const existingDc = await pool.query(
          'SELECT id, user_id, clip_id, title, status, target_accounts, remodel_data, scheduled_at FROM public.dark_clips_posts WHERE id = $1',
          [historyId]
        );

        const currentPost = existingDc.rows[0];
        let finalPostStatus = status === 'completed'
          ? (currentPost?.status === 'scheduled' ? 'scheduled' : 'rendered')
          : 'failed';
        let shouldDispatch = false;

        if (status === 'completed' && currentPost) {
          const targets = typeof currentPost.target_accounts === 'string'
            ? JSON.parse(currentPost.target_accounts)
            : (currentPost.target_accounts || []);
          const remodel = typeof currentPost.remodel_data === 'string'
            ? JSON.parse(currentPost.remodel_data)
            : (currentPost.remodel_data || {});

          const hasTargets = Array.isArray(targets) && targets.length > 0;
          const isImmediate = currentPost.status === 'publishing' || Boolean(remodel.dispatch_now);
          const isDueScheduled = currentPost.status === 'scheduled' && (!currentPost.scheduled_at || new Date(currentPost.scheduled_at) <= new Date());

          if (hasTargets && (isImmediate || isDueScheduled)) {
            finalPostStatus = 'publishing';
            shouldDispatch = true;
          } else if (currentPost.status === 'scheduled') {
            finalPostStatus = 'scheduled';
          }
        }

        const nextRemodelObj = {
          ...(typeof currentPost?.remodel_data === 'string'
            ? (() => { try { return JSON.parse(currentPost.remodel_data); } catch { return {}; } })()
            : (currentPost?.remodel_data || {})),
          ...(deliveryTimeMs !== null ? { render_duration_ms: deliveryTimeMs, render_duration_label: deliveryTimeLabel } : {}),
        };

        const dcUpdate = await pool.query(
          `UPDATE public.dark_clips_posts SET
            status = $1,
            rendered_video_url = COALESCE($2, rendered_video_url),
            error_message = $3,
            remodel_data = $5
           WHERE id = $4
           RETURNING *`,
          [finalPostStatus, finalVideoUrl || null, error || null, historyId, JSON.stringify(nextRemodelObj)]
        );

        if (shouldDispatch && dcUpdate.rows.length > 0 && finalVideoUrl) {
          const postRow = dcUpdate.rows[0];
          const targets = typeof postRow.target_accounts === 'string' ? JSON.parse(postRow.target_accounts) : (postRow.target_accounts || []);
          const remodel = typeof postRow.remodel_data === 'string' ? JSON.parse(postRow.remodel_data) : (postRow.remodel_data || {});
          console.log(`[Production Webhook] 🚀 Disparando publicação automática para ${historyId} (${targets.join(', ')})...`);
          await triggerSocialDispatcher({
            post: { ...postRow, target_accounts: targets, remodel_data: remodel, rendered_video_url: finalVideoUrl },
            videoUrl: finalVideoUrl,
            targetAccounts: targets,
            facebookPageId: remodel.facebook_page_id || remodel.facebookPageId,
            accountMap: remodel.selected_accounts_by_platform || remodel.selectedAccountsByPlatform,
          });
        }

        // Aciona o daemon de agendamento para verificar se há outros itens prontos para disparo
        try {
          const { checkDueScheduledPosts } = await import('@/lib/dark-clips-scheduler');
          checkDueScheduledPosts().catch(() => {});
        } catch (_) {}

        // Notifica a fila do Dark Clips para processar o próximo item
        try {
          const { processNextQueueItem } = await import('@/lib/dark-clips-queue');
          setTimeout(() => processNextQueueItem(), 2000);
        } catch (qErr) {}
      }
    } catch (dcErr) {
      console.warn('[Production Webhook] Nota ao atualizar dark_clips_posts:', dcErr);
    }

    return NextResponse.json({
      success: true,
      updated: rows[0] || null,
      deliveryTimeMs,
      deliveryTimeLabel,
    });
  } catch (error: any) {
    console.error('Erro ao processar webhook de conclusão de produção:', error);
    return NextResponse.json(
      { error: 'Erro interno ao atualizar histórico de produção: ' + error.message },
      { status: 500 }
    );
  }
}
