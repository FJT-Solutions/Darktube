import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth-helpers';
import type { FlowProvider } from '@/lib/flow-llm';
import { BLACK_BART_SCENE, validateToon3dScene } from '@/lib/toon3d-catalog';
import { generateToon3dScene } from '@/lib/toon3d-director';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    const body = await req.json();

    if (body?.mode === 'example') {
      return NextResponse.json({ success: true, providerUsed: 'exemplo', scene: BLACK_BART_SCENE, validation: validateToon3dScene(BLACK_BART_SCENE) });
    }
    const topic = String(body?.topic || '').trim();
    if (!topic) return NextResponse.json({ success: false, error: 'Descreva a ideia do vídeo.' }, { status: 400 });

    const out = await generateToon3dScene({ userId: String(user.id), topic, provider: body?.provider as FlowProvider | undefined });
    return NextResponse.json({ success: true, ...out });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Erro ao gerar a cena Toon 3D' }, { status: 500 });
  }
}
