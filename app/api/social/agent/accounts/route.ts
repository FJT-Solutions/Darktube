import { NextResponse } from 'next/server';
import { getFlowAgentUser } from '@/lib/flow-auth';
import { getSocialAccounts } from '@/lib/social-accounts';
import {
  getUserAccountPublishModes,
  getUserSocialPublishMode,
  resolveAccountPublishMode,
  sanitizeAccountId,
} from '@/lib/social-agent-queue';

export const dynamic = 'force-dynamic';

export interface ConnectedAgentAccountItem {
  platform: string;
  account_id: string;
  label: string;
  is_default: boolean;
  publish_mode: 'residential' | 'vps';
  raw_publish_mode: 'extension' | 'vps';
}

/**
 * GET /api/social/agent/accounts
 * Retorna a lista sanitizada de contas conectadas do usuário autenticado via Bearer (getFlowAgentUser)
 * para sincronização automática de perfis no Agente Local (--sync-accounts / --login-all --sync).
 * NUNCA retorna cookies, tokens, senhas ou URLs de proxy.
 */
export async function GET(request: Request) {
  try {
    const user = await getFlowAgentUser(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }

    const [globalMode, accountModes, rawAccounts] = await Promise.all([
      getUserSocialPublishMode(user.id),
      getUserAccountPublishModes(user.id),
      getSocialAccounts(user.id),
    ]);

    const connectedAccounts = rawAccounts.filter((acc) => acc && acc.connected !== false);
    const accounts: ConnectedAgentAccountItem[] = [];

    for (const acc of connectedAccounts) {
      const platform = String(acc.platform || '').toLowerCase().trim();
      const accountId = sanitizeAccountId(acc.id);
      const rawResolvedMode = await resolveAccountPublishMode(user.id, platform, accountId, {
        globalMode,
        accountModes,
        accountFallbackMode: acc.publishMode,
      });
      const publishMode: 'residential' | 'vps' = rawResolvedMode === 'extension' ? 'residential' : 'vps';
      const label =
        (acc.name && String(acc.name).trim()) ||
        (acc.username ? `@${String(acc.username).trim().replace(/^@+/, '')}` : accountId);
      const isDefault = Boolean(acc.isDefault || accountId === 'default');

      accounts.push({
        platform,
        account_id: accountId,
        label,
        is_default: isDefault,
        publish_mode: publishMode,
        raw_publish_mode: rawResolvedMode,
      });
    }

    return NextResponse.json({
      success: true,
      publish_mode: globalMode === 'extension' ? 'residential' : 'vps',
      raw_publish_mode: globalMode,
      count: accounts.length,
      accounts,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro ao listar contas conectadas para o agente social.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
