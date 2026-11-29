import { NextResponse } from 'next/server';
import { getFlowAgentUser } from '@/lib/flow-auth';
import {
  ALLOWED_SOCIAL_EXECUTORS,
  ALLOWED_SOCIAL_PLATFORMS,
  claimNextSocialJob,
  type SocialExecutor,
  type SocialPlatform,
} from '@/lib/social-agent-queue';

export const dynamic = 'force-dynamic';

/**
 * GET /api/social/agent/next?executor=extension|local_agent&platforms=instagram,tiktok,facebook,youtube&accountId=...&dryRun=true
 */
export async function GET(request: Request) {
  try {
    const user = await getFlowAgentUser(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const executorRaw = (searchParams.get('executor') || 'extension') as SocialExecutor;
    if (!ALLOWED_SOCIAL_EXECUTORS.includes(executorRaw)) {
      return NextResponse.json({ success: false, error: 'Executor inválido.' }, { status: 400 });
    }

    const platformsParam = searchParams.get('platforms') || '';
    const platforms = platformsParam
      ? platformsParam
          .split(',')
          .map((p) => p.trim().toLowerCase())
          .filter((p): p is SocialPlatform => ALLOWED_SOCIAL_PLATFORMS.includes(p as SocialPlatform))
      : ALLOWED_SOCIAL_PLATFORMS;

    const accountId = searchParams.get('accountId') || null;
    const accountsParam = searchParams.get('accounts') || '';
    const accountIds = accountsParam
      ? accountsParam.split(',').map((a) => a.trim()).filter(Boolean)
      : undefined;
    const dryRun = searchParams.get('dryRun') === 'true' || searchParams.get('dryRun') === '1';

    const job = await claimNextSocialJob(user.id, {
      executor: executorRaw,
      platforms,
      accountId,
      accountIds,
      dryRun,
    });

    return NextResponse.json({ success: true, job });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro ao buscar próximo job social.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
