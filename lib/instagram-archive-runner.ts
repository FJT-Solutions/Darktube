import path from 'path';
import fs from 'fs';
import { getUserApiKey, upsertUserApiKey } from '@/lib/database';
import { getPythonCommand, safeSpawn } from '@/lib/python-runtime';

const UPLOADER_DIR = path.resolve(process.cwd(), 'scripts/social-uploader');
const SESSIONS_DIR = path.join(UPLOADER_DIR, 'sessions');
const ARCHIVE_SCRIPT = path.join(UPLOADER_DIR, 'instagram_archive.py');

export type InstagramArchiveAction = 'list' | 'archive' | 'unarchive';

export interface InstagramArchiveOptions {
  accountId?: string;
  account?: string;
  action?: InstagramArchiveAction;
  url?: string;
  shortcode?: string;
  mediaId?: string;
  latest?: boolean;
  proxy?: string;
  username?: string;
  passwordEnv?: string;
  limit?: number;
  dryRun?: boolean;
}

export interface InstagramArchiveResult {
  success: boolean;
  data?: Record<string, unknown>;
  error?: string;
}

export function sanitizeInstagramAccountId(raw?: string): string {
  const clean = String(raw || 'default').trim().replace(/^@+/, '').replace(/[^a-zA-Z0-9_.-]+/g, '_');
  return clean || 'default';
}

function getSessionFilenames(accountId: string) {
  if (accountId === 'default') {
    return {
      sessionFile: 'instagram_android_session.json',
      dbSessionKey: 'social_session_instagram_android_session',
    };
  }
  return {
    sessionFile: `instagram_${accountId}_android_session.json`,
    dbSessionKey: `social_session_instagram_${accountId}_android_session`,
  };
}

/**
 * Executa scripts/social-uploader/instagram_archive.py com sessão Android dedicada
 * persistida no Postgres por conta (suporta proxy residencial ou IP local).
 */
export async function runInstagramArchive(
  userId: string | null,
  opts: InstagramArchiveOptions,
): Promise<InstagramArchiveResult> {
  const action = (opts.action || 'list') as InstagramArchiveAction;
  if (!['list', 'archive', 'unarchive'].includes(action)) {
    return { success: false, error: 'Ação inválida. Use list, archive ou unarchive.' };
  }

  const accountId = sanitizeInstagramAccountId(opts.accountId || opts.account || 'default');
  const names = getSessionFilenames(accountId);

  if (!fs.existsSync(SESSIONS_DIR)) {
    fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  }

  // Restaura sessão Android dedicada da conta do Postgres para o disco se ainda não existir localmente
  if (userId) {
    const dest = path.join(SESSIONS_DIR, names.sessionFile);
    if (!fs.existsSync(dest)) {
      const val = await getUserApiKey(userId, names.dbSessionKey);
      if (val && val.trim().length > 2) {
        fs.writeFileSync(dest, val, 'utf-8');
      }
    }
  }

  const args = [ARCHIVE_SCRIPT, '--account', accountId, '--action', action];
  if (opts.url) args.push('--url', String(opts.url));
  if (opts.shortcode) args.push('--shortcode', String(opts.shortcode));
  if (opts.mediaId) args.push('--media-id', String(opts.mediaId));
  if (opts.latest) args.push('--latest');
  if (opts.proxy) args.push('--proxy', String(opts.proxy));
  if (opts.username) args.push('--username', String(opts.username));
  if (opts.passwordEnv) args.push('--password-env', String(opts.passwordEnv));
  if (opts.limit) args.push('--limit', String(Number(opts.limit) || 10));
  if (opts.dryRun) args.push('--dry-run');

  const pythonCmd = getPythonCommand();
  const { stdout, stderr, code } = await new Promise<{ stdout: string; stderr: string; code: number }>((resolve) => {
    const child = safeSpawn(pythonCmd, args, { cwd: UPLOADER_DIR });
    let out = '';
    let err = '';
    child.stdout?.on('data', (d) => { out += d.toString(); });
    child.stderr?.on('data', (d) => { err += d.toString(); });
    child.on('close', (exitCode) => resolve({ stdout: out, stderr: err, code: exitCode ?? 1 }));
    child.on('error', (e) => resolve({ stdout: out, stderr: String(e.message || e), code: 1 }));
  });

  // Sincroniza sessão Android atualizada de volta para o banco (persistência entre deploys)
  if (userId && code === 0) {
    const sessionPath = path.join(SESSIONS_DIR, names.sessionFile);
    if (fs.existsSync(sessionPath)) {
      const content = fs.readFileSync(sessionPath, 'utf-8');
      if (content.trim().length > 2) {
        await upsertUserApiKey(userId, names.dbSessionKey, content);
      }
    }
  }

  const jsonMatch = stdout.match(/\{[\s\S]*\}\s*$/);
  let parsed: Record<string, unknown> | null = null;
  if (jsonMatch) {
    try {
      parsed = JSON.parse(jsonMatch[0]);
    } catch {
      parsed = null;
    }
  }

  if (code !== 0 || !parsed?.ok) {
    let errMsg = String(parsed?.error || stderr.trim() || stdout.trim() || 'Falha ao executar instagram_archive.py');
    try {
      const errJson = JSON.parse(stderr.trim());
      if (errJson?.error) errMsg = String(errJson.error);
    } catch {
      // ignora erro de parse
    }
    return { success: false, error: errMsg };
  }

  return { success: true, data: parsed };
}
