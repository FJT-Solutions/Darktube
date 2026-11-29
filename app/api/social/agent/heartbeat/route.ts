import { NextResponse } from 'next/server';
import { getFlowAgentUser } from '@/lib/flow-auth';
import { ALLOWED_SOCIAL_EXECUTORS, touchSocialAgent, type SocialExecutor } from '@/lib/social-agent-queue';

export const dynamic = 'force-dynamic';

/**
 * POST /api/social/agent/heartbeat
 * Registra presença online da extensão ou do agente local residencial e devolve total pendente.
 */
export async function POST(request: Request) {
  try {
    const user = await getFlowAgentUser(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const executor = (body.executor || 'extension') as SocialExecutor;
    if (!ALLOWED_SOCIAL_EXECUTORS.includes(executor)) {
      return NextResponse.json({ success: false, error: 'Executor inválido.' }, { status: 400 });
    }

    const pendingCount = await touchSocialAgent(user.id, executor, {
      version: body.version ? String(body.version) : undefined,
      platforms: Array.isArray(body.platforms) ? body.platforms : [],
      mode: body.mode === 'live' ? 'live' : 'ensaio',
      accounts: Array.isArray(body.accounts) ? body.accounts : undefined,
    });

    return NextResponse.json({ success: true, pendingCount });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro no heartbeat do agente social.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
