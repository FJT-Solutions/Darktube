import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth-helpers';
import { analyzeLiveAudioPeaks, renderAutoLiveClip } from '@/lib/auto-clipper';
import { enqueueDetachedRenderTask } from '@/lib/render-queue';
import { validateVoiceSelection, type VoiceProviderChoice } from '@/lib/voice-resolver';
import { isVpsDirectScrapingAllowed, RESIDENTIAL_MEDIA_REQUIRED_MSG } from '@/lib/residential-guard';

function requiresYtDlpOnServer(src?: string): boolean {
  const s = String(src || '').trim();
  if (!s) return false;
  if (!s.startsWith('http://') && !s.startsWith('https://')) return false;
  const clean = s.split('?')[0].toLowerCase();
  return !/\.(mp3|wav|m4a|ogg|aac|mp4|mov|webm)$/.test(clean);
}

export const dynamic = 'force-dynamic';
export const maxDuration = 900;

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }
    const userId = String(user.id);
    const body = await req.json();
    const action = body?.action === 'render' ? 'render' : 'analyze';

    if (action === 'analyze') {
      if (!isVpsDirectScrapingAllowed() && (requiresYtDlpOnServer(body?.sourceUrl) || requiresYtDlpOnServer(body?.audioPathOrUrl))) {
        return NextResponse.json({ success: false, error: RESIDENTIAL_MEDIA_REQUIRED_MSG }, { status: 403 });
      }
      const result = await analyzeLiveAudioPeaks({
        sourceUrl: body?.sourceUrl ? String(body.sourceUrl) : undefined,
        audioPathOrUrl: body?.audioPathOrUrl ? String(body.audioPathOrUrl) : undefined,
        minClipSec: body?.minClipSec ? Number(body.minClipSec) : undefined,
        maxClipSec: body?.maxClipSec ? Number(body.maxClipSec) : undefined,
        topN: body?.topN ? Number(body.topN) : 4,
      });
      return NextResponse.json({ success: true, action: 'analyze', ...result });
    }

    const sourceUrl = String(body?.sourceUrl || body?.audioPathOrUrl || '').trim();
    if (!sourceUrl) {
      return NextResponse.json({ success: false, error: 'Informe "sourceUrl" da transmissão/vídeo para renderizar o corte.' }, { status: 400 });
    }
    if (!isVpsDirectScrapingAllowed() && (requiresYtDlpOnServer(sourceUrl) || requiresYtDlpOnServer(body?.gameplayUrl))) {
      return NextResponse.json({ success: false, error: RESIDENTIAL_MEDIA_REQUIRED_MSG }, { status: 403 });
    }

    const startSec = Number(body?.startSec) || 0;
    const endSec = Math.max(startSec + 5, Number(body?.endSec) || startSec + 28);
    const layout =
      body?.layout === 'clipper_v4'
        ? 'clipper_v4'
        : body?.layout === 'split_screen'
          ? 'split_screen'
          : 'vertical_center';
    const commentIntroText = body?.commentIntroText ? String(body.commentIntroText) : undefined;
    const gameplayUrl = body?.gameplayUrl ? String(body.gameplayUrl) : undefined;
    const elevenModelId = body?.elevenModelId ? String(body.elevenModelId).trim() : undefined;
    const elevenStability =
      body?.elevenStability !== undefined && body?.elevenStability !== null && body?.elevenStability !== ''
        ? Number(body.elevenStability)
        : undefined;
    const title = String(body?.title || `Corte Viral ${Math.round(startSec)}s–${Math.round(endSec)}s`).slice(0, 120);

    let voiceProvider: VoiceProviderChoice | undefined;
    const voiceId = body?.voiceId ? String(body.voiceId).trim() : undefined;
    const voiceName = body?.voiceName ? String(body.voiceName).trim() : undefined;
    const audioPathOrUrl = body?.audioPathOrUrl ? String(body.audioPathOrUrl).trim() : undefined;
    if (commentIntroText && commentIntroText.trim().length >= 6) {
      try {
        voiceProvider = validateVoiceSelection({
          voiceProvider: body?.voiceProvider,
          voiceId,
          audioPathOrUrl,
        });
      } catch (ve: any) {
        return NextResponse.json({ success: false, error: ve?.message || 'Seleção de voz inválida para o Modo Comentário.' }, { status: 400 });
      }
    }

    const queued = await enqueueDetachedRenderTask(
      {
        userId,
        engine: 'auto_clipper',
        kind: 'full_video',
        title,
        payload: { sourceUrl, startSec, endSec, layout, hasCommentIntro: Boolean(commentIntroText), voiceProvider, voiceId },
      },
      async ({ onProgress }) => {
        return await renderAutoLiveClip({
          userId,
          sourceUrl,
          startSec,
          endSec,
          layout,
          gameplayUrl,
          commentIntroText,
          voiceProvider,
          voiceGender: body?.voiceGender === 'female' ? 'female' : 'male',
          voiceId,
          voiceName,
          audioPathOrUrl,
          elevenModelId,
          elevenStability,
          title,
          onProgress,
        });
      }
    );

    return NextResponse.json({ success: true, action: 'render', ...queued });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao processar Auto-Clipper de Lives.' },
      { status: 500 }
    );
  }
}
