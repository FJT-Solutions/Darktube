import { NextResponse } from 'next/server';
import { getFlowAgentUser } from '@/lib/flow-auth';
import {
  getUserSocialPublishMode,
  setUserSocialPublishMode,
  type SocialPublishMode,
} from '@/lib/social-agent-queue';

export const dynamic = 'force-dynamic';

/**
 * GET /api/social/agent/settings
 * Retorna a preferência do usuário entre Extensão Residencial ('extension') e Servidor VPS ('vps').
 */
export async function GET(request: Request) {
  try {
    const user = await getFlowAgentUser(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }
    const publishMode = await getUserSocialPublishMode(user.id);
    return NextResponse.json({ success: true, publishMode });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro ao ler configurações do agente social.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

/**
 * POST /api/social/agent/settings
 * Atualiza o modo padrão de postagem do usuário ('extension' ou 'vps').
 */
export async function POST(request: Request) {
  try {
    const user = await getFlowAgentUser(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }
    const body = await request.json();
    const raw = String(body.publishMode || '').toLowerCase();
    if (raw !== 'extension' && raw !== 'vps') {
      return NextResponse.json(
        { success: false, error: 'publishMode inválido. Use "extension" ou "vps".' },
        { status: 400 },
      );
    }
    const publishMode = await setUserSocialPublishMode(user.id, raw as SocialPublishMode);
    return NextResponse.json({ success: true, publishMode });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro ao salvar configurações do agente social.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
