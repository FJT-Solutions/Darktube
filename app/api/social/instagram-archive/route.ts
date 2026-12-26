import { NextResponse } from 'next/server';
import { getFlowAgentUser } from '@/lib/flow-auth';
import { runInstagramArchive, sanitizeInstagramAccountId, type InstagramArchiveAction } from '@/lib/instagram-archive-runner';
import { enqueueSocialJob } from '@/lib/social-agent-queue';
import { isVpsDirectSocialAllowed, RESIDENTIAL_SOCIAL_REQUIRED_MSG } from '@/lib/residential-guard';

export const dynamic = 'force-dynamic';

/**
 * POST /api/social/instagram-archive
 * Arquiva, desarquiva ou lista Reels/Posts de qualquer conta Instagram registrada no DarkTube.
 * Suporta:
 *  - Execução direta com sessão Android dedicada (VPS + proxy residencial ou host local)
 *  - mode: "local_agent" -> enfileira na fila social para o Agente Local Residencial executar sem proxy
 */
export async function POST(request: Request) {
  try {
    const user = await getFlowAgentUser(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }

    const body = await request.json();
    const action = (body.action || 'list') as InstagramArchiveAction;
    if (!['list', 'archive', 'unarchive'].includes(action)) {
      return NextResponse.json({ success: false, error: 'Ação inválida. Use list, archive ou unarchive.' }, { status: 400 });
    }

    const accountId = sanitizeInstagramAccountId(body.accountId || body.account || 'default');

    // Modo Agente Local Residencial: enfileira para o script local no PC do usuário (zero proxy)
    // Em VPS, nunca executa diretamente pelo IP do datacenter.
    if (body.mode === 'local_agent' || !isVpsDirectSocialAllowed()) {
      if (action === 'list') {
        return NextResponse.json(
          {
            success: false,
            error: !isVpsDirectSocialAllowed()
              ? RESIDENTIAL_SOCIAL_REQUIRED_MSG
              : 'Modo local_agent aceita apenas action="archive" ou "unarchive".',
          },
          { status: !isVpsDirectSocialAllowed() ? 403 : 400 },
        );
      }
      const job = await enqueueSocialJob(user.id, {
        platform: 'instagram',
        action,
        executor: 'local_agent',
        accountId,
        postUrl: body.url ? String(body.url) : undefined,
        shortcode: body.shortcode ? String(body.shortcode) : undefined,
        mediaId: body.mediaId ? String(body.mediaId) : undefined,
        latest: Boolean(body.latest),
        scheduledFor: body.scheduledFor ? String(body.scheduledFor) : null,
      });
      return NextResponse.json({ success: true, queued: true, jobId: job.id, job });
    }

    const result = await runInstagramArchive(user.id, {
      accountId,
      action,
      url: body.url ? String(body.url) : undefined,
      shortcode: body.shortcode ? String(body.shortcode) : undefined,
      mediaId: body.mediaId ? String(body.mediaId) : undefined,
      latest: Boolean(body.latest),
      proxy: body.proxy ? String(body.proxy) : undefined,
      username: body.username ? String(body.username) : undefined,
      passwordEnv: body.passwordEnv ? String(body.passwordEnv) : undefined,
      limit: body.limit ? Number(body.limit) : undefined,
      dryRun: Boolean(body.dryRun),
    });

    if (!result.success) {
      return NextResponse.json({ success: false, error: result.error }, { status: 500 });
    }

    return NextResponse.json({ success: true, data: result.data });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro interno ao arquivar no Instagram';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
