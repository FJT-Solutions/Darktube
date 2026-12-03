import fs from 'fs';
import os from 'os';
import path from 'path';
import { renderHtmlSvgToMp4, type HtmlSvgRenderResult } from '@/lib/html-svg-render';
import {
  autoFixToon3dScene,
  retimeToon3dSceneWithWords,
  validateToon3dScene,
  type Toon3dSceneSpec,
  type Toon3dValidationReport,
} from '@/lib/toon3d-catalog';
import { resolveVoiceWithTimestamps, type ResolveVoiceResult, type VoiceGender, type VoiceProviderChoice } from '@/lib/voice-resolver';

const ENGINE_DIR = path.join(process.cwd(), 'public', 'toon3d');

/**
 * Packs the Toon 3D engine + one scene into a single self-contained HTML for the html_svg renderer.
 * The engine uses JS template literals, which the customHtml pre-check rejects, so the page ships base64-wrapped
 * and writes itself into the document on load.
 */
export function buildToon3dHtml(scene: Toon3dSceneSpec): string {
  let html = fs.readFileSync(path.join(ENGINE_DIR, 'engine.html'), 'utf8');
  const three = fs.readFileSync(path.join(ENGINE_DIR, 'assets', 'three.min.js'), 'utf8');
  const tag = '<script src="assets/three.min.js"></script>';
  if (!html.includes(tag)) throw new Error('Motor Toon 3D sem o carregador do three.js (rode scripts/sync-toon3d-engine.mjs).');
  html = html.replace(tag, () => '<script>' + three.replace(/<\/script/g, '<\\/script') + '</script>');
  const sceneJson = JSON.stringify({ ...scene, world: 'western' }).replace(/<\//g, '<\\/');
  html = html.replace('<head>', () => '<head><script>window.__TOON3D_SCENE__=' + sceneJson + ';</script>');
  const b64 = Buffer.from(html, 'utf8').toString('base64');
  return (
    '<!doctype html><html><head><meta charset="utf-8"></head><body><script>' +
    'const b=atob("' + b64 + '");const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);' +
    'document.open();document.write(new TextDecoder("utf-8").decode(u));document.close();</script></body></html>'
  );
}

export interface RenderToon3dInput {
  userId: string;
  scene: Toon3dSceneSpec;
  outputPath: string;
  voiceProvider: VoiceProviderChoice;
  voiceId?: string;
  voiceGender?: VoiceGender;
  audioPathOrUrl?: string;
  fps?: number;
  onProgress?: (pct: number) => Promise<void> | void;
}

export interface RenderToon3dResult {
  render: HtmlSvgRenderResult;
  scene: Toon3dSceneSpec;
  voice: ResolveVoiceResult;
  validation: Toon3dValidationReport;
  fixes: string[];
}

/** Narration first (user's provider), then takes retimed to the real word timings, then the server render. */
export async function renderToon3dVideo(input: RenderToon3dInput): Promise<RenderToon3dResult> {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dt_toon3d_'));
  try {
    return await renderInDir(input, workDir);
  } finally {
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch {}
  }
}

async function renderInDir(input: RenderToon3dInput, workDir: string): Promise<RenderToon3dResult> {
  const { scene: fixed, fixes } = autoFixToon3dScene(input.scene);
  const scriptText = fixed.takes.map((t) => String(t.dialogue || '').trim()).filter(Boolean).join(' ');
  if (!scriptText) throw new Error('A cena não tem narração em nenhum take.');

  const voice = await resolveVoiceWithTimestamps({
    userId: input.userId,
    scriptText,
    outputDir: workDir,
    audioPathOrUrl: input.audioPathOrUrl,
    voiceProvider: input.voiceProvider,
    voiceGender: input.voiceGender || 'male',
    voiceId: input.voiceId,
    language: 'pt-BR',
  });
  await input.onProgress?.(12);

  const timed = retimeToon3dSceneWithWords(fixed, voice.words, voice.durationSec);
  const validation = validateToon3dScene(timed);
  const render = await renderHtmlSvgToMp4({
    spec: {
      title: timed.title,
      aspect: '9:16',
      fps: input.fps || 24,
      durationSec: timed.duration,
      customHtml: buildToon3dHtml(timed),
    },
    outputPath: input.outputPath,
    audioPath: voice.audioPath,
    generateContactSheet: true,
    contactSheetPath: input.outputPath.replace(/\.mp4$/i, '_qa.png'),
  });
  await input.onProgress?.(95);
  return { render, scene: timed, voice, validation, fixes };
}
