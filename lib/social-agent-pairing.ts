import { createHash, randomInt } from 'crypto';
import { pool } from '@/lib/db-client';
import { ensureSocialAgentTables } from '@/lib/social-agent-queue';
import type { SessionUser } from '@/lib/auth-helpers';

// Sem 0/O/1/I/L para o código ser fácil de ler e digitar.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LEN = 8;
export const PAIR_CODE_TTL_MIN = 10;

function normalizeCode(raw: string): string {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function hashCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

export function formatPairCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** Gera um código de uso único (só o hash vai para o banco) e invalida os anteriores ainda abertos do usuário. */
export async function createPairCode(user: SessionUser): Promise<{ code: string; expiresInMin: number }> {
  await ensureSocialAgentTables();
  let code = '';
  for (let i = 0; i < CODE_LEN; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  await pool.query(
    `UPDATE public.social_agent_pair_codes SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL`,
    [user.id],
  );
  await pool.query(
    `INSERT INTO public.social_agent_pair_codes (code_hash, user_id, user_snapshot, expires_at)
     VALUES ($1, $2, $3, NOW() + ($4 || ' minutes')::interval)`,
    [
      hashCode(code),
      user.id,
      JSON.stringify({
        id: user.id,
        email: user.email,
        role: user.role || 'user',
        status: user.status || 'approved',
        full_name: user.full_name || user.email.split('@')[0],
      }),
      String(PAIR_CODE_TTL_MIN),
    ],
  );
  return { code: formatPairCode(code), expiresInMin: PAIR_CODE_TTL_MIN };
}

/** Consome o código de forma atômica e devolve o usuário dono dele, ou null se inválido/expirado/usado. */
export async function consumePairCode(raw: string): Promise<SessionUser | null> {
  const code = normalizeCode(raw);
  if (code.length !== CODE_LEN) return null;
  await ensureSocialAgentTables();
  const res = await pool.query(
    `UPDATE public.social_agent_pair_codes
        SET used_at = NOW()
      WHERE code_hash = $1 AND used_at IS NULL AND expires_at > NOW()
      RETURNING user_snapshot`,
    [hashCode(code)],
  );
  const snap = res.rows?.[0]?.user_snapshot;
  return snap ? (snap as SessionUser) : null;
}
