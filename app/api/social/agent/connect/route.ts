import { NextResponse } from 'next/server';
import { getFlowAgentUser } from '@/lib/flow-auth';
import {
  ALLOWED_SOCIAL_PLATFORMS,
  enqueueConnectJob,
  sanitizeAccountId,
  type SocialPlatform,
} from '@/lib/social-agent-queue';

export const dynamic = 'force-dynamic';

/**
 * POST /api/social/agent/connect  { platform, accountId, accountLabel? }
 * Pede ao Agente Local para abrir o login da conta (botões "Adicionar conta" e "Reconectar" do painel).
 * O CAPTCHA/2FA continua sendo resolvido pelo usuário na janela que abre no PC dele.
 */
export async function POST(request: Request) {
  try {
    const user = await getFlowAgentUser(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }
    const body = await request.json().catch(() => ({}));
    const platform = String(body.platform || '').toLowerCase() as SocialPlatform;
    if (!ALLOWED_SOCIAL_PLATFORMS.includes(platform)) {
      return NextResponse.json(
        { success: false, error: `Plataforma inválida. Use: ${ALLOWED_SOCIAL_PLATFORMS.join(', ')}.` },
        { status: 400 },
      );
    }
    const accountId = sanitizeAccountId(body.accountId);
    const job = await enqueueConnectJob(user.id, {
      platform,
      accountId,
      accountLabel: body.accountLabel ? String(body.accountLabel) : undefined,
    });
    return NextResponse.json({ success: true, job });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro ao pedir o login da conta.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
