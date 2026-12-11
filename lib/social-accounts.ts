/**
 * lib/social-accounts.ts
 * Gerenciamento centralizado de Múltiplas Contas para todas as Redes Sociais no DarkTube.
 */

import fs from 'fs';
import path from 'path';
import { getUserApiKey, upsertUserApiKey } from './database';
import { logger } from './logger';

export interface SocialAccount {
  id: string; // e.g. "default", "acc_1740000000_abc", "tiktok_cortes_01"
  platform: 'facebook' | 'instagram' | 'tiktok' | 'youtube' | 'pinterest' | 'kwai' | 'threads' | 'telegram';
  name: string; // Ex: "@cortesmania", "Canal de Curiosidades", "Página Principal"
  username?: string;
  connected: boolean;
  expired?: boolean;
  needsLogin?: boolean;
  isDefault?: boolean;
  createdAt?: string;
  details?: string;
  publishMode?: 'extension' | 'vps';
  localProfile?: boolean;
  hasProxy?: boolean;
  extra?: any; // Ex: facebookPages, channelId, localProfile, etc.
}

const SESSIONS_DIR = path.resolve(process.cwd(), 'scripts/social-uploader/sessions');

const PLATFORM_LABELS: Record<string, string> = {
  facebook: 'Facebook Reels',
  instagram: 'Instagram Reels',
  tiktok: 'TikTok',
  youtube: 'YouTube Shorts',
  pinterest: 'Pinterest',
  kwai: 'Kwai',
  threads: 'Threads',
  telegram: 'Telegram',
};

/**
 * Retorna todas as contas registradas para o usuário.
 * Mantém 100% de compatibilidade retroativa com contas já conectadas.
 */
export async function getSocialAccounts(userId?: string): Promise<SocialAccount[]> {
  if (!fs.existsSync(SESSIONS_DIR)) {
    fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  }

  let registeredAccounts: SocialAccount[] = [];

  // 1. Tenta carregar registro do banco PostgreSQL
  if (userId) {
    try {
      const raw = await getUserApiKey(userId, 'social_accounts_registry');
      if (raw) {
        registeredAccounts = JSON.parse(raw);
      }
    } catch (e: any) {
      logger.warn(`[SocialAccounts] Erro ao carregar registry: ${e?.message}`);
    }
  }

  // 2. Garante que as contas "default" existentes no disco/banco apareçam automaticamente
  const platforms = ['facebook', 'instagram', 'tiktok', 'youtube', 'pinterest', 'kwai', 'threads'];
  const result: SocialAccount[] = [...registeredAccounts];

  for (const plat of platforms) {
    const hasDefaultInList = result.some((a) => a.platform === plat && a.id === 'default');

    const defaultCookieFile = path.join(SESSIONS_DIR, `${plat}_cookies.json`);
    const expiredFile = path.join(SESSIONS_DIR, `${plat}_expired.json`);
    const isFileOnDisk = fs.existsSync(defaultCookieFile);
    const isExpiredOnDisk = fs.existsSync(expiredFile);

    let isDbPresent = false;
    if (userId) {
      try {
        const dbCookies = await getUserApiKey(userId, `social_session_${plat}_cookies`);
        if (dbCookies && dbCookies.length > 20) isDbPresent = true;
      } catch (_) {}
    }

    const isConnected = isFileOnDisk || isDbPresent;

    if (!hasDefaultInList) {
      if (isConnected) {
        let details = undefined;
        let extra = undefined;

        // Se for Facebook, tenta carregar páginas
        if (plat === 'facebook') {
          const pagesFile = path.join(SESSIONS_DIR, 'facebook_pages.json');
          if (fs.existsSync(pagesFile)) {
            try {
              const pages = JSON.parse(fs.readFileSync(pagesFile, 'utf-8'));
              extra = { pages };
              details = `${pages.length} páginas detectadas`;
            } catch (_) {}
          }
        }

        result.unshift({
          id: 'default',
          platform: plat as any,
          name: `${PLATFORM_LABELS[plat] || plat} (Principal)`,
          connected: true,
          expired: isExpiredOnDisk,
          isDefault: true,
          createdAt: new Date().toISOString(),
          details,
          extra,
        });
      }
    } else {
      // Atualiza estado de conexão da default
      const defaultAcc = result.find((a) => a.platform === plat && a.id === 'default')!;
      defaultAcc.connected = isConnected;
      defaultAcc.expired = isExpiredOnDisk;
    }
  }

  // Verifica estado de conexão das contas adicionais no disco/banco (e preserva perfis locais do Agente Social)
  let accountModes: Record<string, 'extension' | 'vps'> = {};
  if (userId) {
    try {
      const rawModes = await getUserApiKey(userId, 'social_account_publish_modes');
      if (rawModes) {
        accountModes = JSON.parse(rawModes) || {};
      }
    } catch (_) {}
  }

  for (const acc of result) {
    const modeKey = `${acc.platform}:${acc.id}`;
    const resolvedMode = accountModes[modeKey] || accountModes[acc.id] || acc.publishMode || acc.extra?.publishMode;
    if (resolvedMode === 'extension' || resolvedMode === 'vps') {
      acc.publishMode = resolvedMode;
    }

    const isLocalProfile = Boolean(acc.localProfile || acc.extra?.localProfile);
    if (isLocalProfile) {
      acc.localProfile = true;
      acc.hasProxy = Boolean(acc.hasProxy ?? acc.extra?.hasProxy);
      acc.needsLogin = Boolean(acc.needsLogin ?? acc.extra?.needsLogin);
      // Local-agent profiles own their session: a stale VPS "*_expired.json" must not keep the card red.
      if (acc.id === 'default') acc.expired = acc.needsLogin;
    }

    if (acc.id !== 'default') {
      const accCookieFile = path.join(SESSIONS_DIR, `${acc.platform}_${acc.id}_cookies.json`);
      const accExpiredFile = path.join(SESSIONS_DIR, `${acc.platform}_${acc.id}_expired.json`);
      let connected = fs.existsSync(accCookieFile) || isLocalProfile;
      if (!connected && userId) {
        try {
          const dbCookies = await getUserApiKey(userId, `social_session_${acc.platform}_${acc.id}_cookies`);
          if (dbCookies && dbCookies.length > 20) connected = true;
        } catch (_) {}
      }
      acc.connected = connected;
      acc.expired = fs.existsSync(accExpiredFile) || Boolean(acc.needsLogin);
    }
  }

  return result;
}

const GENERIC_ACCOUNT_NAME_RE =
  /^(?:instagram reels|instagram|tiktok|facebook reels|facebook|youtube shorts|youtube|pinterest|kwai|threads|telegram)\s*(?:#\d+|\(principal\)|\(default\))$/i;

export function isGenericSocialAccountName(name?: string | null): boolean {
  const clean = String(name || '').trim();
  if (!clean) return true;
  if (clean.toLowerCase() === 'default' || clean.toLowerCase() === '@default') return true;
  return GENERIC_ACCOUNT_NAME_RE.test(clean);
}

export function findSocialAccountLabel(
  accounts: SocialAccount[],
  platform: string,
  accountId: string,
): string | undefined {
  const cleanPlat = String(platform || '').toLowerCase();
  const cleanId = String(accountId || 'default').trim().replace(/^@+/, '');
  const found = accounts.find(
    (a) => a.platform === cleanPlat && (a.id === cleanId || a.username === cleanId),
  );
  if (!found) return undefined;
  const connectedAs = typeof found.extra?.connectedAs === 'string' ? found.extra.connectedAs.trim() : '';
  if (connectedAs && (found.id === 'default' || isGenericSocialAccountName(found.name))) {
    return connectedAs;
  }
  if (found.name && !isGenericSocialAccountName(found.name)) {
    return found.name;
  }
  if (connectedAs) return connectedAs;
  if (found.username && found.username.toLowerCase() !== 'default') {
    return `@${found.username.replace(/^@+/, '')}`;
  }
  return found.name || undefined;
}

/**
 * Salva ou atualiza uma conta no registro multi-contas
 */
export async function saveSocialAccount(userId: string, accountData: Partial<SocialAccount> & { id: string; platform: any }): Promise<SocialAccount> {
  const accounts = await getSocialAccounts(userId);
  const existingIdx = accounts.findIndex((a) => a.platform === accountData.platform && a.id === accountData.id);

  let updatedAccount: SocialAccount;

  if (existingIdx >= 0) {
    updatedAccount = {
      ...accounts[existingIdx],
      ...accountData,
    };
    accounts[existingIdx] = updatedAccount;
  } else {
    updatedAccount = {
      id: accountData.id,
      platform: accountData.platform,
      name: accountData.name || `${PLATFORM_LABELS[accountData.platform] || accountData.platform} #${accounts.filter((a) => a.platform === accountData.platform).length + 1}`,
      username: accountData.username,
      connected: accountData.connected ?? true,
      expired: false,
      isDefault: accounts.filter((a) => a.platform === accountData.platform).length === 0,
      createdAt: new Date().toISOString(),
      details: accountData.details,
      extra: accountData.extra,
    };
    accounts.push(updatedAccount);
  }

  // Persiste no banco de dados
  await upsertUserApiKey(userId, 'social_accounts_registry', JSON.stringify(accounts));
  return updatedAccount;
}

/**
 * Remove uma conta específica
 */
export async function deleteSocialAccount(userId: string, platform: string, accountId: string): Promise<boolean> {
  let accounts = await getSocialAccounts(userId);
  accounts = accounts.filter((a) => !(a.platform === platform && a.id === accountId));

  // Limpa arquivos locais
  const filePrefix = accountId === 'default' ? `${platform}` : `${platform}_${accountId}`;
  const cookieFile = path.join(SESSIONS_DIR, `${filePrefix}_cookies.json`);
  const expiredFile = path.join(SESSIONS_DIR, `${filePrefix}_expired.json`);

  try {
    if (fs.existsSync(cookieFile)) fs.unlinkSync(cookieFile);
    if (fs.existsSync(expiredFile)) fs.unlinkSync(expiredFile);
  } catch (_) {}

  // Limpa no PostgreSQL
  try {
    await upsertUserApiKey(userId, `social_session_${filePrefix}_cookies`, '');
    await upsertUserApiKey(userId, `social_session_${filePrefix}_expired`, '');
    await upsertUserApiKey(userId, 'social_accounts_registry', JSON.stringify(accounts));
  } catch (err: any) {
    logger.error(`[SocialAccounts] Erro ao deletar conta no DB: ${err?.message}`);
  }

  return true;
}

/**
 * Restaura os cookies de uma conta específica do banco para o disco
 */
export async function restoreAccountCookiesToDisk(userId: string, platform: string, accountId: string): Promise<string | null> {
  const filePrefix = accountId === 'default' ? `${platform}` : `${platform}_${accountId}`;
  const targetFile = path.join(SESSIONS_DIR, `${filePrefix}_cookies.json`);

  if (!fs.existsSync(SESSIONS_DIR)) {
    fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  }

  try {
    const dbCookies = await getUserApiKey(userId, `social_session_${filePrefix}_cookies`);
    if (dbCookies && dbCookies.length > 20) {
      fs.writeFileSync(targetFile, dbCookies, 'utf-8');
      return targetFile;
    }
  } catch (_) {}

  if (fs.existsSync(targetFile)) {
    return targetFile;
  }

  return null;
}
