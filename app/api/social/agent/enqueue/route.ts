import { NextResponse } from 'next/server';
import { getFlowAgentUser } from '@/lib/flow-auth';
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
    const user = await getFlowAgentUser(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }

    const body = await request.json();
    const platform = String(body.platform || '').toLowerCase() as SocialPlatform;
    const action = String(body.action || 'publish').toLowerCase() as SocialAction;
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

    const accountId = body.accountId ? String(body.accountId) : 'default';
    const accountLabel = body.accountLabel ? String(body.accountLabel) : undefined;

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
      scheduledFor: body.scheduledFor ? String(body.scheduledFor) : null,
      videoUrl: body.videoUrl ? String(body.videoUrl) : undefined,
      caption: body.caption !== undefined ? String(body.caption) : undefined,
      title: body.title !== undefined ? String(body.title) : undefined,
      description: body.description !== undefined ? String(body.description) : undefined,
      privacy: body.privacy ? String(body.privacy) : undefined,
      postUrl: body.postUrl || body.url ? String(body.postUrl || body.url) : undefined,
      shortcode: body.shortcode ? String(body.shortcode) : undefined,
      mediaId: body.mediaId ? String(body.mediaId) : undefined,
      latest: Boolean(body.latest),
      hasProxy: Boolean(proxy),
      extra: body.extra && typeof body.extra === 'object' ? body.extra : undefined,
    });

    return NextResponse.json({ success: true, job });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro ao enfileirar job social.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
