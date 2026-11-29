import { NextResponse } from 'next/server';
import { signJWT } from '@/lib/crypto';
import { consumePairCode } from '@/lib/social-agent-pairing';

export const dynamic = 'force-dynamic';

const AGENT_TOKEN_TTL_SEC = 90 * 24 * 3600;
const MAX_ATTEMPTS = 10;
const WINDOW_MS = 10 * 60 * 1000;
const attempts = new Map<string, { n: number; since: number }>();

function tooMany(ip: string): boolean {
  const now = Date.now();
  const cur = attempts.get(ip);
  if (!cur || now - cur.since > WINDOW_MS) {
    attempts.set(ip, { n: 1, since: now });
    return false;
  }
  cur.n += 1;
  return cur.n > MAX_ATTEMPTS;
}

/**
 * POST /api/social/agent/pair/exchange  { code }
 * Rota pública (o agente ainda não tem token). Troca o código de uso único por um token do agente.
 * O token vale para /api/social/agent/* (mesmo formato Bearer que a extensão usa).
 */
export async function POST(request: Request) {
  try {
    const ip = (request.headers.get('x-forwarded-for') || 'local').split(',')[0].trim();
    if (tooMany(ip)) {
      return NextResponse.json({ success: false, error: 'Muitas tentativas. Aguarde alguns minutos.' }, { status: 429 });
    }
    const body = await request.json().catch(() => ({}));
    const user = await consumePairCode(String(body.code || ''));
    if (!user) {
      return NextResponse.json({ success: false, error: 'Código inválido, expirado ou já usado.' }, { status: 400 });
    }
    const token = await signJWT(
      { id: user.id, email: user.email, role: user.role, status: user.status, full_name: user.full_name },
      AGENT_TOKEN_TTL_SEC,
    );
    return NextResponse.json({
      success: true,
      token,
      expiresInDays: AGENT_TOKEN_TTL_SEC / 86400,
      user: { email: user.email },
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro ao parear o agente.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
