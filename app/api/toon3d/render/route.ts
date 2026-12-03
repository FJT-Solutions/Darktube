import fs from 'fs';
import os from 'os';
import path from 'path';
import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth-helpers';
import { enqueueDetachedRenderTask } from '@/lib/render-queue';
import { uploadMediaFile } from '@/lib/storage';
import { validateToon3dScene, type Toon3dSceneSpec } from '@/lib/toon3d-catalog';
import { renderToon3dVideo } from '@/lib/toon3d-render';
import { validateVoiceSelection, type VoiceProviderChoice } from '@/lib/voice-resolver';

export const dynamic = 'force-dynamic';
export const maxDuration = 900;

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    const userId = String(user.id);
    const body = await req.json();
    const scene = body?.scene as Toon3dSceneSpec | undefined;
    if (!scene?.takes?.length) return NextResponse.json({ success: false, error: 'Gere ou carregue uma cena antes de renderizar.' }, { status: 400 });

    const voiceId = body?.voiceId ? String(body.voiceId).trim() : undefined;
    const audioPathOrUrl = body?.audioPathOrUrl ? String(body.audioPathOrUrl).trim() : undefined;
    let voiceProvider: VoiceProviderChoice;
    try {
      voiceProvider = validateVoiceSelection({ voiceProvider: body?.voiceProvider, voiceId, audioPathOrUrl });
    } catch (ve: any) {
      return NextResponse.json({ success: false, error: ve?.message || 'Escolha a voz.' }, { status: 400 });
    }
    const errors = validateToon3dScene(scene).issues.filter((i) => i.severity === 'error');
    if (errors.length && !body?.ignoreValidation) {
      return NextResponse.json({ success: false, error: 'A cena tem problemas de câmera. Corrija ou use "Auto-corrigir".', issues: errors }, { status: 422 });
    }
    const title = String(scene.title || 'Toon 3D').slice(0, 120);

    const queued = await enqueueDetachedRenderTask(
      {
        userId,
        engine: 'html_svg',
        kind: 'full_video',
        title,
        payload: { preset: 'html_svg_toon3d', aspect: '9:16', voiceProvider, voiceId, takes: scene.takes.length },
      },
      async ({ onProgress }) => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dt_toon3d_job_'));
        try {
          const outMp4 = path.join(tmpDir, `toon3d_${Date.now()}.mp4`);
          const res = await renderToon3dVideo({
            userId,
            scene,
            outputPath: outMp4,
            voiceProvider,
            voiceId,
            voiceGender: body?.voiceGender === 'female' ? 'female' : 'male',
            audioPathOrUrl,
            onProgress,
          });
          const tag = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          const videoUrl = await uploadMediaFile(fs.readFileSync(res.render.outputPath), `toon3d_${tag}.mp4`, 'video/mp4');
          let contactSheetUrl: string | undefined;
          if (res.render.contactSheetPath && fs.existsSync(res.render.contactSheetPath)) {
            contactSheetUrl = await uploadMediaFile(fs.readFileSync(res.render.contactSheetPath), `toon3d_qa_${tag}.png`, 'image/png');
          }
          return {
            videoUrl,
            contactSheetUrl,
            durationSec: res.render.durationSec,
            width: res.render.width,
            height: res.render.height,
            fps: res.render.fps,
            voiceProviderUsed: res.voice.providerUsed,
            voiceLabel: res.voice.voiceLabel,
            autoFixes: res.fixes,
            cameraWarnings: res.validation.warningCount,
            renderDurationMs: res.render.renderDurationMs,
            renderDurationLabel: res.render.renderDurationLabel,
          };
        } finally {
          try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
        }
      }
    );
    return NextResponse.json({ success: true, ...queued });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Erro ao enfileirar o render Toon 3D' }, { status: 500 });
  }
}
