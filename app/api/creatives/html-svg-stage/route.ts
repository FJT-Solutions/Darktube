import { NextResponse } from 'next/server';
import { getFlowAgentUser } from '@/lib/flow-auth';
import { resolveMcpAuth } from '@/lib/mcp/auth';
import { runWithMcpUser } from '@/lib/mcp/context';
import { renderHtmlSvgVideoMcp } from '@/lib/mcp/flow-advanced-tools';
import type { VoiceProviderChoice } from '@/lib/voice-resolver';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function parseRawScript(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw as Record<string, any>;
  let txt = String(raw).trim();
  const fence = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) txt = fence[1].trim();
  try {
    return JSON.parse(txt);
  } catch {
    return { scriptText: txt };
  }
}

/**
 * POST /api/creatives/html-svg-stage
 * Endpoint REST para renderização HTML+SVG 2D/3D (usado pelo n8n TikTok Suspense 2.5D).
 */
export async function POST(request: Request) {
  try {
    let user = await getFlowAgentUser(request);
    if (!user) {
      const mcpAuth = await resolveMcpAuth(request);
      const fallbackUserId = mcpAuth.userId || process.env.DARKTUBE_DEFAULT_USER_ID || '';
      if (mcpAuth.authorized && fallbackUserId) {
        user = { id: fallbackUserId, email: '', role: 'admin', status: 'approved' };
      }
    }
    if (!user) {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = parseRawScript(body.rawScriptJson);
    const aspect = (body.format || body.aspect || '9:16') as '9:16' | '16:9' | '1:1';
    const rawProvider = String(body.voiceProvider || 'edge').toLowerCase().trim();
    const voiceProvider: VoiceProviderChoice =
      rawProvider === 'edge_tts' || rawProvider === 'edge'
        ? 'edge'
        : rawProvider === 'external_audio' || rawProvider === 'external'
          ? 'external'
          : rawProvider === 'elevenlabs' || rawProvider === 'openai'
            ? (rawProvider as VoiceProviderChoice)
            : 'edge';
    const voiceId = body.voiceId ? String(body.voiceId) : 'pt-BR-AntonioNeural';

    const scenes = Array.isArray(parsed.scenes)
      ? parsed.scenes
      : Array.isArray(body.scenes)
        ? body.scenes
        : undefined;

    const scriptText =
      String(
        body.scriptText ||
          parsed.scriptText ||
          parsed.narration ||
          parsed.roteiro ||
          parsed.script ||
          ''
      ).trim() ||
      (scenes ? scenes.map((s: any) => s.spokenLine || s.narration || s.subtitle || s.text || '').filter(Boolean).join(' ') : '');

    if (!scriptText && (!scenes || scenes.length === 0)) {
      return NextResponse.json(
        { success: false, error: 'Roteiro ou cenas ausentes para renderização.' },
        { status: 400 },
      );
    }

    const title = String(body.title || parsed.title || body.style || 'suspense_2d').slice(0, 80);

    const result = await runWithMcpUser(user.id, async () =>
      renderHtmlSvgVideoMcp({
        preset: (body.preset || 'html_svg_3d_stage') as any,
        aspect,
        title,
        scriptText,
        scenes,
        voiceProvider,
        voiceId,
        downloadLocal: false,
      }),
    );

    const resAny = result as any;
    return NextResponse.json({
      success: Boolean(resAny?.success ?? true),
      outputPath: resAny?.outputPath || resAny?.videoUrl || resAny?.filePath || '',
      videoUrl: resAny?.videoUrl || resAny?.outputPath || '',
      data: result,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro ao renderizar html-svg-stage.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
