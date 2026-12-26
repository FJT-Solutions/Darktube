import { NextResponse } from 'next/server';
import { getFlowAgentUser } from '@/lib/flow-auth';
import {
  ALLOWED_SOCIAL_PLATFORMS,
  getUserAccountPublishModes,
  getUserSocialPublishMode,
  sanitizeAccountId,
  setSingleAccountPublishMode,
  setUserAccountPublishModes,
  setUserSocialPublishMode,
  type SocialPlatform,
  type SocialPublishMode,
} from '@/lib/social-agent-queue';
import { getSocialAccounts, saveSocialAccount } from '@/lib/social-accounts';
import { isVpsDirectSocialAllowed, RESIDENTIAL_SOCIAL_REQUIRED_MSG } from '@/lib/residential-guard';

export const dynamic = 'force-dynamic';

/**
 * GET /api/social/agent/settings
 * Retorna a preferência global do usuário ('extension' | 'vps'), os overrides por conta e a lista de contas registradas.
 */
export async function GET(request: Request) {
  try {
    const user = await getFlowAgentUser(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }
    const [publishMode, accountModes, accounts] = await Promise.all([
      getUserSocialPublishMode(user.id),
      getUserAccountPublishModes(user.id),
      getSocialAccounts(user.id),
    ]);
    return NextResponse.json({ success: true, publishMode, accountModes, accounts });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro ao ler configurações do agente social.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

/**
 * POST /api/social/agent/settings
 * Atualiza o modo padrão global ('extension' ou 'vps'), o modo individual por conta e/ou registra um perfil local.
 */
export async function POST(request: Request) {
  try {
    const user = await getFlowAgentUser(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }
    const body = await request.json();

    // 1. Registro rápido de um perfil local nomeado (modelo gflow)
    if (body.action === 'register_local_profile') {
      const platform = String(body.platform || 'tiktok').toLowerCase() as SocialPlatform;
      if (!ALLOWED_SOCIAL_PLATFORMS.includes(platform)) {
        return NextResponse.json(
          { success: false, error: `Plataforma inválida. Use: ${ALLOWED_SOCIAL_PLATFORMS.join(', ')}.` },
          { status: 400 },
        );
      }
      const accountId = sanitizeAccountId(body.accountId);
      if (!accountId) {
        return NextResponse.json({ success: false, error: 'accountId é obrigatório.' }, { status: 400 });
      }
      const label = String(body.label || body.name || accountId).trim() || accountId;
      const mode: SocialPublishMode = body.mode === 'vps' ? 'vps' : 'extension';
      if (mode === 'vps' && !isVpsDirectSocialAllowed()) {
        return NextResponse.json({ success: false, error: RESIDENTIAL_SOCIAL_REQUIRED_MSG }, { status: 403 });
      }

      const savedAccount = await saveSocialAccount(user.id, {
        id: accountId,
        platform,
        name: label,
        username: accountId,
        connected: true,
        publishMode: mode,
        localProfile: true,
        extra: { localProfile: true, publishMode: mode },
      });
      const accountModes = await setSingleAccountPublishMode(user.id, platform, accountId, mode);
      const accounts = await getSocialAccounts(user.id);
      return NextResponse.json({
        success: true,
        account: savedAccount,
        accountModes,
        accounts,
      });
    }

    // 2. Atualização de modo individual por conta: { platform, accountId, mode: 'extension' | 'vps' | 'default' }
    if (body.accountId !== undefined && body.mode !== undefined) {
      const rawMode = String(body.mode || '').toLowerCase();
      if (rawMode !== 'extension' && rawMode !== 'vps' && rawMode !== 'default') {
        return NextResponse.json(
          { success: false, error: 'mode inválido para a conta. Use "extension", "vps" ou "default".' },
          { status: 400 },
        );
      }
      if (rawMode === 'vps' && !isVpsDirectSocialAllowed()) {
        return NextResponse.json({ success: false, error: RESIDENTIAL_SOCIAL_REQUIRED_MSG }, { status: 403 });
      }
      const platform = String(body.platform || '').toLowerCase();
      const accountId = sanitizeAccountId(String(body.accountId));
      const accountModes = await setSingleAccountPublishMode(
        user.id,
        platform,
        accountId,
        rawMode as SocialPublishMode | 'default',
      );
      const publishMode = await getUserSocialPublishMode(user.id);
      const accounts = await getSocialAccounts(user.id);
      return NextResponse.json({ success: true, publishMode, accountModes, accounts });
    }

    // 3. Atualização em lote de modos por conta: { accountModes: { "tiktok:conta1": "extension", ... } }
    if (body.accountModes && typeof body.accountModes === 'object') {
      const accountModes = await setUserAccountPublishModes(user.id, body.accountModes);
      const publishMode = body.publishMode
        ? await setUserSocialPublishMode(user.id, String(body.publishMode).toLowerCase() === 'extension' ? 'extension' : 'vps')
        : await getUserSocialPublishMode(user.id);
      const accounts = await getSocialAccounts(user.id);
      return NextResponse.json({ success: true, publishMode, accountModes, accounts });
    }

    // 4. Atualização do modo global padrão: { publishMode: 'extension' | 'vps' }
    const raw = String(body.publishMode || '').toLowerCase();
    if (raw !== 'extension' && raw !== 'vps') {
      return NextResponse.json(
        { success: false, error: 'publishMode inválido. Use "extension" ou "vps".' },
        { status: 400 },
      );
    }
    if (raw === 'vps' && !isVpsDirectSocialAllowed()) {
      return NextResponse.json({ success: false, error: RESIDENTIAL_SOCIAL_REQUIRED_MSG }, { status: 403 });
    }
    const publishMode = await setUserSocialPublishMode(user.id, raw as SocialPublishMode);
    const accountModes = await getUserAccountPublishModes(user.id);
    return NextResponse.json({ success: true, publishMode, accountModes });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro ao salvar configurações do agente social.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
