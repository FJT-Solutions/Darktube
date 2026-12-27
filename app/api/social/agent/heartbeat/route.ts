import { NextResponse } from 'next/server';
import { getFlowAgentUser } from '@/lib/flow-auth';
import {
  ALLOWED_SOCIAL_EXECUTORS,
  ALLOWED_SOCIAL_PLATFORMS,
  sanitizeAccountId,
  touchSocialAgent,
  type SocialExecutor,
  type SocialPlatform,
} from '@/lib/social-agent-queue';
import { getSocialAccounts, isGenericSocialAccountName, saveSocialAccount } from '@/lib/social-accounts';

export const dynamic = 'force-dynamic';

/**
 * POST /api/social/agent/heartbeat
 * Registra presença online da extensão ou do agente local residencial e devolve total pendente.
 * Quando o agente local envia a lista de perfis configurados, sincroniza os rótulos no registro de multi-contas
 * (sem jamais receber ou gravar cookies ou URLs de proxy).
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

    const cleanAccounts = Array.isArray(body.accounts)
      ? body.accounts.map((a: unknown) => sanitizeAccountId(String(a))).filter(Boolean)
      : undefined;

    const cleanNeedsLoginAccounts = Array.isArray(body.needsLoginAccounts)
      ? body.needsLoginAccounts.map((a: unknown) => sanitizeAccountId(String(a))).filter(Boolean)
      : undefined;

    const cleanProfiles = Array.isArray(body.profiles)
      ? body.profiles
          .filter((p: unknown) => p && typeof p === 'object')
          .map((p: Record<string, unknown>) => {
            const id = sanitizeAccountId(String(p.id || p.account_id || 'default'));
            const label = p.label ? String(p.label).trim() : id;
            const platforms = Array.isArray(p.platforms)
              ? (p.platforms as unknown[])
                  .map((pl) => String(pl).toLowerCase())
                  .filter((pl): pl is SocialPlatform => ALLOWED_SOCIAL_PLATFORMS.includes(pl as SocialPlatform))
              : ALLOWED_SOCIAL_PLATFORMS;
            const needsLoginPlatforms = Array.isArray(p.needsLoginPlatforms)
              ? (p.needsLoginPlatforms as unknown[])
                  .map((pl) => String(pl).toLowerCase())
                  .filter((pl): pl is SocialPlatform => ALLOWED_SOCIAL_PLATFORMS.includes(pl as SocialPlatform))
              : [];
            const needsLogin =
              Boolean(p.needsLogin) || p.authStatus === 'needs_login' || needsLoginPlatforms.length > 0;
            const identities: Record<string, string> = {};
            if (p.identities && typeof p.identities === 'object') {
              for (const [k, v] of Object.entries(p.identities as Record<string, unknown>)) {
                const plat = k.toLowerCase();
                if (ALLOWED_SOCIAL_PLATFORMS.includes(plat as SocialPlatform) && typeof v === 'string' && v.trim()) {
                  identities[plat] = v.trim().slice(0, 80);
                }
              }
            }
            const emails: Record<string, string> = {};
            if (p.emails && typeof p.emails === 'object') {
              for (const [k, v] of Object.entries(p.emails as Record<string, unknown>)) {
                const plat = k.toLowerCase();
                if (ALLOWED_SOCIAL_PLATFORMS.includes(plat as SocialPlatform) && typeof v === 'string' && v.trim()) {
                  emails[plat] = v.trim().slice(0, 120);
                }
              }
            }
            return {
              identities,
              emails,
              id,
              label,
              platforms: platforms.length > 0 ? platforms : ALLOWED_SOCIAL_PLATFORMS,
              hasProxy: Boolean(p.hasProxy),
              needsLogin,
              needsLoginPlatforms,
              authStatus: needsLogin ? 'needs_login' : 'logged_in',
            };
          })
      : undefined;

    if (executor === 'local_agent' && cleanProfiles && cleanProfiles.length > 0) {
      try {
        const existing = await getSocialAccounts(user.id);
        for (const prof of cleanProfiles) {
          for (const plat of prof.platforms) {
            const found = existing.find((a) => a.platform === plat && a.id === prof.id);
            const platNeedsLogin =
              prof.needsLoginPlatforms.length > 0
                ? prof.needsLoginPlatforms.includes(plat)
                : Boolean(prof.needsLogin);
            const liveIdentity = prof.identities[plat]?.trim() || '';
            const connectedAs = liveIdentity || found?.extra?.connectedAs;
            const connectedEmail = prof.emails[plat] || found?.extra?.connectedEmail;
            const shouldRefreshName =
              Boolean(liveIdentity) &&
              (!found?.name ||
                isGenericSocialAccountName(found.name) ||
                found.name.startsWith('@') ||
                found.name === prof.label ||
                (Boolean(found.extra?.connectedAs) && found.name === found.extra?.connectedAs));
            const nextName =
              shouldRefreshName
                ? liveIdentity
                : found?.name || connectedAs || prof.label || `${plat.toUpperCase()} (${prof.id})`;
            const nextUsername =
              liveIdentity ||
              (connectedAs && (!found?.username || found.username === 'default' || found.username === prof.id)
                ? connectedAs
                : found?.username || (prof.id !== 'default' ? prof.id : undefined));
            if (
              !found ||
              !found.connected ||
              found.hasProxy !== prof.hasProxy ||
              Boolean(found.needsLogin) !== platNeedsLogin ||
              Boolean(found.expired) !== platNeedsLogin ||
              found.name !== nextName ||
              (nextUsername && found.username !== nextUsername) ||
              (connectedAs && found.extra?.connectedAs !== connectedAs) ||
              (connectedEmail && found.extra?.connectedEmail !== connectedEmail)
            ) {
              await saveSocialAccount(user.id, {
                id: prof.id,
                platform: plat,
                name: nextName,
                username: nextUsername,
                connected: true,
                expired: platNeedsLogin,
                needsLogin: platNeedsLogin,
                localProfile: true,
                hasProxy: prof.hasProxy,
                extra: {
                  ...(found?.extra || {}),
                  localProfile: true,
                  hasProxy: prof.hasProxy,
                  needsLogin: platNeedsLogin,
                  ...(connectedAs ? { connectedAs } : {}),
                  ...(connectedEmail ? { connectedEmail } : {}),
                },
              });
            }
          }
        }
      } catch {
        // Não bloqueia o heartbeat caso a sincronização de registro falhe
      }
    }

    const pendingCount = await touchSocialAgent(user.id, executor, {
      version: body.version ? String(body.version) : undefined,
      platforms: Array.isArray(body.platforms) ? body.platforms : [],
      mode: body.mode === 'live' ? 'live' : 'ensaio',
      accounts: cleanAccounts,
      needsLoginAccounts: cleanNeedsLoginAccounts,
      profiles: cleanProfiles,
    });

    return NextResponse.json({ success: true, pendingCount });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro no heartbeat do agente social.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
