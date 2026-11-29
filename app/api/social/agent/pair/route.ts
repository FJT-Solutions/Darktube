import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth-helpers';
import { createPairCode } from '@/lib/social-agent-pairing';

export const dynamic = 'force-dynamic';

/**
 * POST /api/social/agent/pair
 * Só com a sessão do painel (cookie). Gera um código curto de uso único para parear o agente local.
 */
export async function POST() {
  try {
    const user = await getCurrentUser();
    if (!user?.id || user.status !== 'approved') {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }
    const { code, expiresInMin } = await createPairCode(user);
    return NextResponse.json({ success: true, code, expiresInMin });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro ao gerar o código de pareamento.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
