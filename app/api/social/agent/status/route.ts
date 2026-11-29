import { NextResponse } from 'next/server';
import { getFlowAgentUser } from '@/lib/flow-auth';
import { getSocialAgentStatus } from '@/lib/social-agent-queue';

export const dynamic = 'force-dynamic';

/**
 * GET /api/social/agent/status
 * Retorna status online dos executores (extension / local_agent), contagem pendente e últimos 20 jobs.
 */
export async function GET(request: Request) {
  try {
    const user = await getFlowAgentUser(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }

    const status = await getSocialAgentStatus(user.id);
    return NextResponse.json({ success: true, ...status });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro ao consultar status do agente social.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
