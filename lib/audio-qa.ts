import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { spawnSync } from 'child_process';

const resolveFfmpegBin = (): string => process.env.FFMPEG_PATH || 'ffmpeg';
const resolveFfprobeBin = (ffmpeg = resolveFfmpegBin()): string =>
  process.env.FFPROBE_PATH ||
  (ffmpeg === 'ffmpeg' ? 'ffprobe' : ffmpeg.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1'));

export interface AudioTimeRange {
  startSec: number;
  endSec: number;
  reason?: string;
}

export interface AudioQuietGap {
  startSec: number;
  endSec: number;
  durationSec: number;
}

export interface AudioAmbienceSceneTrackInput {
  sceneIndex: number;
  sceneTitle?: string;
  sceneStartSec: number;
  sceneEndSec: number;
  trackUrl: string;
  /** Caminho local já resolvido (opcional) para medir duração via ffprobe */
  resolvedFilePath?: string;
  /** Início relativo ao começo da cena (padrão 0) */
  atSec?: number;
  /** Fim explícito relativo ao começo da cena (opcional) */
  endSec?: number;
  /** Duração conhecida da faixa em segundos (opcional; senão lida com ffprobe) */
  durationSec?: number;
  /** Se true, a faixa está configurada em loop contínuo */
  loop?: boolean;
}

export interface AmbienceShortfallIssue {
  sceneIndex: number;
  sceneTitle: string;
  sceneStartSec: number;
  sceneEndSec: number;
  trackUrl: string;
  trackStartSec: number;
  trackEndSec: number;
  shortfallSec: number;
}

export type AudioQaFindingCode =
  | 'delayed_or_missing_perceptible_onset'
  | 'unmarked_quiet_gap'
  | 'ambience_ends_before_scene'
  | 'audio_decode_failed';

export interface AudioQaReport {
  schema: 'darktube-audio-qa-v1';
  status: 'diagnostic_pass' | 'needs_review';
  file?: string;
  sha256?: string;
  filter: string;
  analyzedSeconds: number;
  firstPerceptibleOnsetSec: number | null;
  longestQuietGapSec: number;
  allQuietGaps: AudioQuietGap[];
  unmarkedQuietGaps: AudioQuietGap[];
  intentionalSilences: AudioTimeRange[];
  ambienceShortfalls: AmbienceShortfallIssue[];
  findings: AudioQaFindingCode[];
  warnings: string[];
  thresholds: {
    windowMs: number;
    sustainedOnsetMs: number;
    onsetDeadlineMs: number;
    onsetRmsDbfs: number;
    quietRmsDbfs: number;
    quietGapMs: number;
    ambienceToleranceMs: number;
  };
}

export interface CheckRenderedAudioQaOptions {
  ffmpegPath?: string;
  ffprobePath?: string;
  intentionalSilences?: AudioTimeRange[];
  ambienceTracks?: AudioAmbienceSceneTrackInput[];
}

const THRESHOLDS = {
  windowMs: 20,
  sustainedOnsetMs: 40,
  onsetDeadlineMs: 100,
  onsetRmsDbfs: -36,
  quietRmsDbfs: -44,
  quietGapMs: 600,
  ambienceToleranceMs: 50,
} as const;

const energyToDb = (energy: number): number => (energy > 0 ? 10 * Math.log10(energy) : -160);

function normalizeSilences(ranges?: AudioTimeRange[]): AudioTimeRange[] {
  if (!Array.isArray(ranges) || ranges.length === 0) return [];
  const valid = ranges
    .map((r) => ({
      startSec: Math.max(0, Number(r?.startSec) || 0),
      endSec: Math.max(0, Number(r?.endSec) || 0),
      ...(r?.reason ? { reason: String(r.reason) } : {}),
    }))
    .filter((r) => Number.isFinite(r.startSec) && Number.isFinite(r.endSec) && r.endSec > r.startSec)
    .sort((a, b) => a.startSec - b.startSec);

  const merged: AudioTimeRange[] = [];
  for (const r of valid) {
    const last = merged[merged.length - 1];
    if (last && r.startSec <= last.endSec + 1e-4) {
      last.endSec = Math.max(last.endSec, r.endSec);
      if (r.reason && !last.reason) last.reason = r.reason;
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

/**
 * Subtrai os intervalos de silêncio intencional de um trecho silencioso detectado,
 * devolvendo apenas as fatias descobertas.
 */
export function subtractIntentionalSilences(
  gap: AudioQuietGap,
  silences: AudioTimeRange[]
): AudioQuietGap[] {
  let segments: Array<{ startSec: number; endSec: number }> = [
    { startSec: gap.startSec, endSec: gap.endSec },
  ];

  for (const sil of silences) {
    if (sil.endSec <= gap.startSec || sil.startSec >= gap.endSec) continue;
    const next: Array<{ startSec: number; endSec: number }> = [];
    for (const seg of segments) {
      if (sil.endSec <= seg.startSec || sil.startSec >= seg.endSec) {
        next.push(seg);
        continue;
      }
      if (sil.startSec > seg.startSec) {
        next.push({ startSec: seg.startSec, endSec: sil.startSec });
      }
      if (sil.endSec < seg.endSec) {
        next.push({ startSec: sil.endSec, endSec: seg.endSec });
      }
    }
    segments = next;
    if (segments.length === 0) break;
  }

  return segments
    .filter((s) => s.endSec - s.startSec > 1e-6)
    .map((s) => ({
      startSec: +s.startSec.toFixed(3),
      endSec: +s.endSec.toFixed(3),
      durationSec: +(s.endSec - s.startSec).toFixed(3),
    }));
}

export function probeAudioDurationSec(
  filePath: string,
  ffprobePath = resolveFfprobeBin()
): number | null {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null;
    const res = spawnSync(
      ffprobePath,
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', filePath],
      { encoding: 'utf8', timeout: 15_000, windowsHide: true }
    );
    if (res.error || res.status !== 0) return null;
    const dur = Number(String(res.stdout || '').trim());
    return Number.isFinite(dur) && dur > 0 ? dur : null;
  } catch {
    return null;
  }
}

/**
 * Confere se alguma faixa de ambiente termina antes do fim da cena a que pertence.
 */
export function checkAmbienceSceneCoverage(
  tracks: AudioAmbienceSceneTrackInput[],
  ffprobePath = resolveFfprobeBin()
): AmbienceShortfallIssue[] {
  const issues: AmbienceShortfallIssue[] = [];
  const tolSec = THRESHOLDS.ambienceToleranceMs / 1000;

  for (const tr of tracks || []) {
    const sceneStart = Math.max(0, Number(tr.sceneStartSec) || 0);
    const sceneEnd = Math.max(sceneStart, Number(tr.sceneEndSec) || sceneStart);
    if (sceneEnd <= sceneStart) continue;

    const relStart = Math.max(0, Number(tr.atSec) || 0);
    const trackStartSec = sceneStart + relStart;
    const explicitEndSec =
      tr.endSec !== undefined && Number.isFinite(Number(tr.endSec))
        ? sceneStart + Math.max(relStart, Number(tr.endSec))
        : undefined;

    if (tr.loop === true) {
      // Mesmo em loop, se o autor limitou endSec antes do fim da cena, acusa
      if (explicitEndSec !== undefined && explicitEndSec < sceneEnd - tolSec) {
        issues.push({
          sceneIndex: tr.sceneIndex,
          sceneTitle: tr.sceneTitle || `Cena ${tr.sceneIndex}`,
          sceneStartSec: +sceneStart.toFixed(3),
          sceneEndSec: +sceneEnd.toFixed(3),
          trackUrl: tr.trackUrl,
          trackStartSec: +trackStartSec.toFixed(3),
          trackEndSec: +explicitEndSec.toFixed(3),
          shortfallSec: +(sceneEnd - explicitEndSec).toFixed(3),
        });
      }
      continue;
    }

    let clipDur =
      tr.durationSec !== undefined && Number.isFinite(Number(tr.durationSec)) && Number(tr.durationSec) > 0
        ? Number(tr.durationSec)
        : null;

    if (clipDur === null) {
      const candidatePath =
        tr.resolvedFilePath ||
        (tr.trackUrl.startsWith('file://') ? tr.trackUrl.replace(/^file:\/\//, '') : tr.trackUrl);
      if (candidatePath && !/^https?:\/\//i.test(candidatePath)) {
        clipDur = probeAudioDurationSec(candidatePath, ffprobePath);
      }
    }

    if (clipDur === null) continue;

    const naturalEnd = trackStartSec + clipDur;
    const effectiveEnd = explicitEndSec !== undefined ? Math.min(explicitEndSec, naturalEnd) : naturalEnd;

    if (effectiveEnd < sceneEnd - tolSec) {
      issues.push({
        sceneIndex: tr.sceneIndex,
        sceneTitle: tr.sceneTitle || `Cena ${tr.sceneIndex}`,
        sceneStartSec: +sceneStart.toFixed(3),
        sceneEndSec: +sceneEnd.toFixed(3),
        trackUrl: tr.trackUrl,
        trackStartSec: +trackStartSec.toFixed(3),
        trackEndSec: +effectiveEnd.toFixed(3),
        shortfallSec: +(sceneEnd - effectiveEnd).toFixed(3),
      });
    }
  }

  return issues;
}

/**
 * Analisa amostras PCM mono filtradas (250–5000 Hz) seguindo a lógica do b4-opening-audio-check.mjs,
 * estendida para silêncios intencionais e cobertura de ambiente por cena.
 */
export function analyzeAudioSamples(
  samples: Float32Array,
  sampleRate = 16000,
  opts?: {
    intentionalSilences?: AudioTimeRange[];
    ambienceShortfalls?: AmbienceShortfallIssue[];
    file?: string;
    sha256?: string;
  }
): AudioQaReport {
  if (!samples.length || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new Error('Áudio vazio ou sampleRate inválido para conferência.');
  }

  const silences = normalizeSilences(opts?.intentionalSilences);
  const ambienceShortfalls = opts?.ambienceShortfalls || [];
  const winSize = Math.max(1, Math.round(sampleRate * (THRESHOLDS.windowMs / 1000)));
  const windows: Array<{ start: number; end: number; rmsDbfs: number }> = [];

  for (let start = 0; start < samples.length; start += winSize) {
    const end = Math.min(samples.length, start + winSize);
    let energy = 0;
    for (let i = start; i < end; i++) {
      const s = samples[i];
      if (!Number.isFinite(s)) throw new Error('Amostra de áudio não-finita.');
      energy += s * s;
    }
    windows.push({
      start: start / sampleRate,
      end: end / sampleRate,
      rmsDbfs: energyToDb(energy / (end - start)),
    });
  }

  // Onset perceptível sustentado por pelo menos 40 ms (2 janelas consecutivas de 20 ms >= -36 dBFS)
  let onsetSec: number | null = null;
  for (let i = 0; i < windows.length - 1; i++) {
    if (
      windows[i].rmsDbfs >= THRESHOLDS.onsetRmsDbfs &&
      windows[i + 1].rmsDbfs >= THRESHOLDS.onsetRmsDbfs
    ) {
      onsetSec = +windows[i].start.toFixed(3);
      break;
    }
  }

  let runStart: number | null = null;
  const allQuietGaps: AudioQuietGap[] = [];
  for (const w of windows) {
    if (w.rmsDbfs < THRESHOLDS.quietRmsDbfs) {
      if (runStart === null) runStart = w.start;
    } else if (runStart !== null) {
      allQuietGaps.push({
        startSec: +runStart.toFixed(3),
        endSec: +w.start.toFixed(3),
        durationSec: +(w.start - runStart).toFixed(3),
      });
      runStart = null;
    }
  }
  if (runStart !== null) {
    const totalSec = samples.length / sampleRate;
    allQuietGaps.push({
      startSec: +runStart.toFixed(3),
      endSec: +totalSec.toFixed(3),
      durationSec: +(totalSec - runStart).toFixed(3),
    });
  }

  const maxGapSec = THRESHOLDS.quietGapMs / 1000 + 1e-6;
  const unmarkedQuietGaps = allQuietGaps
    .flatMap((g) => subtractIntentionalSilences(g, silences))
    .filter((g) => g.durationSec > maxGapSec);

  const openingCoveredBySilence = silences.some(
    (s) => s.startSec <= 0.001 && s.endSec >= THRESHOLDS.onsetDeadlineMs / 1000
  );

  const findings: AudioQaFindingCode[] = [];
  const warnings: string[] = [];

  if (!openingCoveredBySilence && (onsetSec === null || onsetSec > THRESHOLDS.onsetDeadlineMs / 1000 + 1e-6)) {
    findings.push('delayed_or_missing_perceptible_onset');
    warnings.push(
      onsetSec === null
        ? 'Nenhum som perceptível (>= -36 dBFS em 250–5000 Hz por >= 40 ms) detectado no áudio.'
        : `Entrada de som perceptível atrasada: começou em ${(onsetSec * 1000).toFixed(0)} ms (limite: ${THRESHOLDS.onsetDeadlineMs} ms).`
    );
  }

  if (unmarkedQuietGaps.length > 0) {
    findings.push('unmarked_quiet_gap');
    const summary = unmarkedQuietGaps
      .slice(0, 5)
      .map((g) => `${g.startSec.toFixed(2)}s–${g.endSec.toFixed(2)}s (${Math.round(g.durationSec * 1000)} ms)`)
      .join(', ');
    warnings.push(
      `${unmarkedQuietGaps.length} trecho(s) > ${THRESHOLDS.quietGapMs} ms abaixo de ${THRESHOLDS.quietRmsDbfs} dBFS sem marcação de silêncio intencional: ${summary}.`
    );
  }

  if (ambienceShortfalls.length > 0) {
    findings.push('ambience_ends_before_scene');
    for (const sh of ambienceShortfalls) {
      warnings.push(
        `Faixa de ambiente em "${sh.sceneTitle}" (#${sh.sceneIndex}) acaba em ${sh.trackEndSec.toFixed(2)}s, antes do fim da cena (${sh.sceneEndSec.toFixed(2)}s; faltam ${sh.shortfallSec.toFixed(2)}s).`
      );
    }
  }

  const longestQuietGapSec = +Math.max(0, ...allQuietGaps.map((g) => g.durationSec)).toFixed(3);

  return {
    schema: 'darktube-audio-qa-v1',
    status: findings.length > 0 ? 'needs_review' : 'diagnostic_pass',
    ...(opts?.file ? { file: opts.file } : {}),
    ...(opts?.sha256 ? { sha256: opts.sha256 } : {}),
    filter: 'mono, highpass=250 Hz, lowpass=5000 Hz, 16 kHz f32le',
    analyzedSeconds: +(samples.length / sampleRate).toFixed(3),
    firstPerceptibleOnsetSec: onsetSec,
    longestQuietGapSec,
    allQuietGaps,
    unmarkedQuietGaps,
    intentionalSilences: silences,
    ambienceShortfalls,
    findings,
    warnings,
    thresholds: { ...THRESHOLDS },
  };
}

function computeFileSha256(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(1024 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

/**
 * Executa FFmpeg no MP4 final (banda 250–5000 Hz) e retorna um relatório JSON de QA de áudio.
 * Projetada para rodar como aviso não-bloqueante no fluxo de render do palco 3D.
 */
export function checkRenderedAudioQa(
  videoPath: string,
  options: CheckRenderedAudioQaOptions = {}
): AudioQaReport {
  const ffmpeg = options.ffmpegPath || resolveFfmpegBin();
  const ffprobe = options.ffprobePath || resolveFfprobeBin(ffmpeg);
  const resolvedFile = fs.realpathSync(videoPath);
  if (!fs.statSync(resolvedFile).isFile()) {
    throw new Error(`Caminho de vídeo inválido para QA de áudio: ${videoPath}`);
  }

  const ambienceShortfalls = checkAmbienceSceneCoverage(options.ambienceTracks || [], ffprobe);

  const decoded = spawnSync(
    ffmpeg,
    [
      '-v',
      'error',
      '-i',
      resolvedFile,
      '-vn',
      '-af',
      'highpass=f=250,lowpass=f=5000',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-f',
      'f32le',
      '-',
    ],
    {
      encoding: null,
      maxBuffer: 64 * 1024 * 1024,
      timeout: 60_000,
      windowsHide: true,
    }
  );

  const sha256 = computeFileSha256(resolvedFile);

  if (decoded.error || decoded.status !== 0 || !decoded.stdout?.length || decoded.stdout.length % 4 !== 0) {
    const errDetail =
      decoded.error?.message ||
      (decoded.stderr ? decoded.stderr.toString('utf8').slice(-400).trim() : 'sem trilha de áudio decodificável');
    const findings: AudioQaFindingCode[] = ['audio_decode_failed'];
    const warnings = [`Não foi possível decodificar o áudio do MP4 para QA: ${errDetail}`];
    if (ambienceShortfalls.length > 0) {
      findings.push('ambience_ends_before_scene');
      for (const sh of ambienceShortfalls) {
        warnings.push(
          `Faixa de ambiente em "${sh.sceneTitle}" (#${sh.sceneIndex}) acaba em ${sh.trackEndSec.toFixed(2)}s, antes do fim da cena (${sh.sceneEndSec.toFixed(2)}s).`
        );
      }
    }
    return {
      schema: 'darktube-audio-qa-v1',
      status: 'needs_review',
      file: resolvedFile,
      sha256,
      filter: 'mono, highpass=250 Hz, lowpass=5000 Hz, 16 kHz f32le',
      analyzedSeconds: 0,
      firstPerceptibleOnsetSec: null,
      longestQuietGapSec: 0,
      allQuietGaps: [],
      unmarkedQuietGaps: [],
      intentionalSilences: normalizeSilences(options.intentionalSilences),
      ambienceShortfalls,
      findings,
      warnings,
      thresholds: { ...THRESHOLDS },
    };
  }

  const count = decoded.stdout.length / 4;
  const samples = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    samples[i] = decoded.stdout.readFloatLE(i * 4);
  }

  return analyzeAudioSamples(samples, 16000, {
    intentionalSilences: options.intentionalSilences,
    ambienceShortfalls,
    file: resolvedFile,
    sha256,
  });
}
