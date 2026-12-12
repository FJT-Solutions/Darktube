import { NextResponse } from 'next/server';
import { getFlowAgentUser } from '@/lib/flow-auth';
import { resolveMcpAuth } from '@/lib/mcp/auth';
import {
  ALLOWED_SOCIAL_ACTIONS,
  ALLOWED_SOCIAL_PLATFORMS,
  enqueueSocialJob,
  resolveExecutor,
  type SocialAction,
  type SocialExecutor,
  type SocialPlatform,
} from '@/lib/social-agent-queue';
import { runInstagramArchive } from '@/lib/instagram-archive-runner';

export const dynamic = 'force-dynamic';

/**
 * POST /api/social/agent/enqueue
 * Enfileira uma tarefa social (publicar, arquivar, desarquivar ou alterar privacidade)
 * para execução residencial (Extensão ou Agente Local) ou proxy residencial (VPS).
 */
export async function POST(request: Request) {
  try {
    let user = await getFlowAgentUser(request);
    if (!user) {
      const mcpAuth = await resolveMcpAuth(request);
      const fallbackUserId = mcpAuth.userId || process.env.DARKTUBE_DEFAULT_USER_ID || '';
      if (mcpAuth.authorized && fallbackUserId) {
        user = { id: fallbackUserId, email: '', role: 'admin', status: 'approved' };
      }
    }
    if (!user) {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }

    const body = await request.json();
    const platform = String(body.platform || '').toLowerCase() as SocialPlatform;
    const rawAction = String(body.action || 'publish').toLowerCase().trim();
    const action = (rawAction === 'publish_reel' || rawAction === 'publish_short' ? 'publish' : rawAction) as SocialAction;
    const requestedExecutor = body.executor ? (String(body.executor) as SocialExecutor) : undefined;
    const proxy = body.proxy ? String(body.proxy).trim() : '';

    if (!ALLOWED_SOCIAL_PLATFORMS.includes(platform)) {
      return NextResponse.json(
        { success: false, error: `Plataforma inválida. Use: ${ALLOWED_SOCIAL_PLATFORMS.join(', ')}.` },
        { status: 400 },
      );
    }
    if (!ALLOWED_SOCIAL_ACTIONS.includes(action)) {
      return NextResponse.json(
        { success: false, error: `Ação inválida. Use: ${ALLOWED_SOCIAL_ACTIONS.join(', ')}.` },
        { status: 400 },
      );
    }

    const accountId = body.accountId || body.account_id ? String(body.accountId || body.account_id) : 'default';
    const accountLabel = body.accountLabel || body.account_label ? String(body.accountLabel || body.account_label) : undefined;
    const resolvedVideoUrl = body.videoUrl || body.video_path || body.videoPath ? String(body.videoUrl || body.video_path || body.videoPath) : undefined;
    const resolvedThumbnailPath = body.thumbnailPath || body.thumbnail_path ? String(body.thumbnailPath || body.thumbnail_path) : undefined;
    const resolvedThumbnailUrl = body.thumbnailUrl || body.thumbnail_url ? String(body.thumbnailUrl || body.thumbnail_url) : undefined;
    const resolvedPrivacy = body.privacy || body.visibility ? String(body.privacy || body.visibility) : undefined;
    const resolvedAiLabel =
      body.aiLabel !== undefined
        ? Boolean(body.aiLabel)
        : body.altered_content !== undefined
          ? Boolean(body.altered_content)
          : undefined;
    let resolvedScheduledFor: string | null =
      body.scheduledFor || body.scheduled_for ? String(body.scheduledFor || body.scheduled_for) : null;
    if (!resolvedScheduledFor && body.schedule_hour_brt && /^\d{2}:\d{2}$/.test(String(body.schedule_hour_brt))) {
      const [hh, mm] = String(body.schedule_hour_brt).split(':').map(Number);
      const now = new Date();
      const target = new Date(now);
      target.setUTCHours(hh + 3, mm, 0, 0);
      if (target.getTime() <= now.getTime()) {
        target.setUTCDate(target.getUTCDate() + 1);
      }
      resolvedScheduledFor = target.toISOString();
    }

    let executor: SocialExecutor;
    try {
      executor = resolveExecutor(platform, action, Boolean(proxy), requestedExecutor, accountId);
    } catch (err: unknown) {
      return NextResponse.json(
        { success: false, error: err instanceof Error ? err.message : 'Combinação inválida.' },
        { status: 400 },
      );
    }

    // Caso especial: Instagram archive/unarchive com proxy residencial na VPS executa imediatamente e registra histórico
    if (executor === 'vps_proxy' && platform === 'instagram' && (action === 'archive' || action === 'unarchive')) {
      const res = await runInstagramArchive(user.id, {
        accountId,
        action,
        url: body.postUrl || body.url ? String(body.postUrl || body.url) : undefined,
        shortcode: body.shortcode ? String(body.shortcode) : undefined,
        mediaId: body.mediaId ? String(body.mediaId) : undefined,
        latest: Boolean(body.latest),
        proxy: proxy || undefined,
        dryRun: Boolean(body.dryRun),
      });

      const job = await enqueueSocialJob(user.id, {
        platform,
        action,
        executor: 'vps_proxy',
        accountId,
        accountLabel,
        postId: body.postId ? String(body.postId) : null,
        postUrl: body.postUrl || body.url ? String(body.postUrl || body.url) : undefined,
        shortcode: body.shortcode ? String(body.shortcode) : undefined,
        mediaId: body.mediaId ? String(body.mediaId) : undefined,
        latest: Boolean(body.latest),
        hasProxy: Boolean(proxy),
        initialStatus: res.success ? 'completed' : 'failed',
        initialResult: res.data || null,
        initialError: res.error || null,
      });

      return NextResponse.json(
        { success: res.success, executedNow: true, job, data: res.data, error: res.error },
        { status: res.success ? 200 : 500 },
      );
    }

    const job = await enqueueSocialJob(user.id, {
      platform,
      action,
      executor,
      accountId,
      accountLabel,
      postId: body.postId ? String(body.postId) : null,
      scheduledFor: resolvedScheduledFor,
      videoUrl: resolvedVideoUrl,
      thumbnailPath: resolvedThumbnailPath,
      thumbnailUrl: resolvedThumbnailUrl,
      aiLabel: resolvedAiLabel,
      caption: body.caption !== undefined ? String(body.caption) : undefined,
      title: body.title !== undefined ? String(body.title) : undefined,
      description: body.description !== undefined ? String(body.description) : undefined,
      privacy: resolvedPrivacy,
      postUrl: body.postUrl || body.url ? String(body.postUrl || body.url) : undefined,
      shortcode: body.shortcode ? String(body.shortcode) : undefined,
      mediaId: body.mediaId ? String(body.mediaId) : undefined,
      latest: Boolean(body.latest),
      hasProxy: Boolean(proxy),
      extra: {
        ...(body.extra && typeof body.extra === 'object' ? body.extra : {}),
        ...(body.made_for_kids !== undefined ? { made_for_kids: Boolean(body.made_for_kids) } : {}),
        ...(body.require_approval !== undefined ? { require_approval: Boolean(body.require_approval) } : {}),
        ...(body.schedule_hour_brt ? { schedule_hour_brt: String(body.schedule_hour_brt) } : {}),
      },
    });

    return NextResponse.json({ success: true, job });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro ao enfileirar job social.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
