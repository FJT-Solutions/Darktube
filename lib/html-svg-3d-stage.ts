import type { HtmlSvgV2CompileContext, HtmlSvgV2Scene } from './html-svg-presets-v2';
import type { WhatIfWordTiming } from './html-svg-whatif-studio';

export interface Stage3DSpriteLayer {
  type: 'sprite';
  url: string;
  x: number;
  y: number;
  z: number;
  height: number;
  xEnd?: number;
  yEnd?: number;
  zEnd?: number;
  flipX?: boolean;
  rot?: number;
  bobAmp?: number;
  bobFreq?: number;
  alpha?: number;
  alphaStartSec?: number;
  alphaFadeSec?: number;
  shadow?: boolean;
  /** Optional normalized source crop [sx, sy, sw, sh] in 0..1 to pick one cell of a 2x2 sheet */
  crop?: [number, number, number, number];
  /**
   * 'bg' = x/y are 0..1 coordinates of the sprite anchor inside the background image and height is a
   * fraction of the background height, so the sprite stays glued to the painted floor/bed/desk under
   * camera zoom, pan and shake. 'stage' (default) keeps the legacy 1080x1920 perspective projection.
   */
  space?: 'stage' | 'bg';
  heightEnd?: number;
  /** Vertical anchor inside the sprite: 1 = feet/bottom (default), 0.5 = center (lying figures), 0 = top */
  anchorY?: number;
  /** Visible only inside [showAtSec, hideAtSec) of the scene, with a short crossfade (expression swaps) */
  showAtSec?: number;
  hideAtSec?: number;
  /**
   * Flipbook: source crops [sx, sy, sw, sh] cycled at frameFps (e.g. a walk sheet with the two leg
   * poses side by side). Overrides crop. Combine with x/xEnd or heightEnd to walk across or toward camera.
   */
  frames?: Array<[number, number, number, number]>;
  frameFps?: number;
}

export interface Stage3DOccluderLayer {
  type: 'occluder';
  z: number;
  polygon: Array<[number, number]>;
  bgUrl?: string;
  space?: 'stage' | 'bg';
}

export interface Stage3DRingLayer {
  type: 'ring';
  x: number;
  y: number;
  z: number;
  color?: string;
  period?: number;
  maxRadius?: number;
  startSec?: number;
  endSec?: number;
  space?: 'stage' | 'bg';
}

export interface Stage3DBadgeLayer {
  type: 'badge';
  x: number;
  y: number;
  z: number;
  text: string;
  bgColor?: string;
  textColor?: string;
  bobAmp?: number;
}

export type Stage3DLayer =
  | Stage3DSpriteLayer
  | Stage3DOccluderLayer
  | Stage3DRingLayer
  | Stage3DBadgeLayer;

export interface Stage3DCameraConfig {
  zoomStart?: number;
  zoomEnd?: number;
  panX?: number;
  panY?: number;
  panXEnd?: number;
  panYEnd?: number;
  shakeAmp?: number;
  shakePeriod?: number;
  tintColor?: string;
  scanlines?: boolean;
  recLabel?: string;
  peepholeRadius?: number;
  /** Scene-relative seconds of each knock/impact: short camera jolt + dark flash (replaces the old ring) */
  knocks?: number[];
  /** Jolt strength in stage pixels (default 22) */
  knockAmp?: number;
  /** Edit events tied to the narration: the picture reacts to what is being said */
  events?: Stage3DEditEvent[];
}

/**
 * blackout: picture fades to dark (lights went out) and stays dark for durSec (default: until scene end);
 * lights_on: picture comes back from dark; flicker: unstable light; quake: decaying earthquake shake;
 * flash: white flash (lightning, gunshot, camera flash); jolt: single impact like a knock.
 */
export interface Stage3DEditEvent {
  type: 'blackout' | 'lights_on' | 'flicker' | 'quake' | 'flash' | 'jolt';
  /** scene-relative seconds, or anchor on a word of the scene's spokenLine (wins over atSec) */
  atSec?: number;
  atWord?: string;
  durSec?: number;
  /** fade length for blackout/lights_on (default 0.35s) */
  fadeSec?: number;
  /** blackout darkness 0..1 (default 0.94), shake amplitude in px for quake/jolt (default 26) */
  amount?: number;
}

/** Sound effect or ambience bed placed relative to the scene start (the renderer resolves it to the retimed cut) */
export interface Stage3DSfx {
  url: string;
  atSec?: number;
  volume?: number;
  /** 'ambience' flags a scene bed so audio QA checks that it does not end before its scene */
  kind?: 'sfx' | 'ambience';
  /** Loop continuously until endSec or the end of the scene */
  loop?: boolean;
  /** Optional known clip duration in seconds */
  durationSec?: number;
  /** Optional scene-relative stop time in seconds */
  endSec?: number;
}

export interface Stage3DIntentionalSilence {
  /** Scene-relative silence start in seconds */
  atSec?: number;
  /** Silence duration in seconds */
  durSec?: number;
  /** Optional global timeline start/end in seconds */
  startSec?: number;
  endSec?: number;
  reason?: string;
}

export interface Stage3DSceneInput extends Partial<HtmlSvgV2Scene> {
  bgUrl?: string;
  camera?: Stage3DCameraConfig;
  layers?: Stage3DLayer[];
  /** Default coordinate space for every layer of the scene (see Stage3DSpriteLayer.space) */
  space?: 'stage' | 'bg';
  sfx?: Stage3DSfx[];
  /** Scene ambience track(s), mixed with sfx and checked so they cover the full scene duration */
  ambience?: Stage3DSfx | Stage3DSfx[];
  /** Intentional pauses/silences so audio QA (>600ms below -44 dBFS) does not flag them */
  intentionalSilences?: Stage3DIntentionalSilence[];
  /** Who speaks this scene's spokenLine; shown as "NAME:" before the caption (empty = narrator) */
  speaker?: string;
  /** Character line: the narrator pauses after this scene's spokenLine while it plays (see lib/dialogue-pauses.ts) */
  dialogue?: { url: string; volume?: number; gapBeforeSec?: number; gapAfterSec?: number };
  /** durationSec was built from the real voice track: keep it instead of retiming scenes by word count */
  lockTiming?: boolean;
}

export interface Stage3DCompileContext extends Omit<HtmlSvgV2CompileContext, 'scenes'> {
  scenes: Stage3DSceneInput[];
  words?: WhatIfWordTiming[];
}

const safeJson = (val: unknown): string => JSON.stringify(val).replace(/</g, '\\u003c');

const STAGE_NUM_WORDS: Record<string, number> = {
  zero: 0, um: 1, uma: 1, dois: 2, duas: 2, 'três': 3, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9,
  dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19,
  vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90,
  cem: 100, cento: 100, duzentos: 200, duzentas: 200, trezentos: 300, quatrocentos: 400, quinhentos: 500,
  seiscentos: 600, setecentos: 700, oitocentos: 800, novecentos: 900, mil: 1000,
};

/**
 * Converte números por extenso em dígitos para exibição na legenda ("oitenta e sete" -> "87",
 * "às vinte e três e cinquenta e oito" -> "às 23h58"), preservando o comportamento do commit 4271f929.
 */
export function numberizeCaptionTokens(tokens: string[]): string[] {
  const out: string[] = [];
  const bare = (tok: string): string => String(tok).toLowerCase().replace(/[^a-zà-ú]/g, '');
  let i = 0;
  while (i < tokens.length) {
    if (!(bare(tokens[i]) in STAGE_NUM_WORDS)) {
      out.push(tokens[i]);
      i++;
      continue;
    }
    let total = 0;
    let group = 0;
    let j = i;
    let last = i;
    let count = 0;
    while (j < tokens.length) {
      const b = bare(tokens[j]);
      if (b === 'e' && j > i && j + 1 < tokens.length && bare(tokens[j + 1]) in STAGE_NUM_WORDS) {
        j++;
        continue;
      }
      if (!(b in STAGE_NUM_WORDS)) break;
      const v = STAGE_NUM_WORDS[b];
      if (count > 0 && v !== 1000 && v >= STAGE_NUM_WORDS[bare(tokens[last])]) break;
      if (v === 1000) {
        total += (group || 1) * 1000;
        group = 0;
      } else {
        group += v;
      }
      last = j;
      count++;
      j++;
      if (/[.,!?…;:]$/.test(String(tokens[last]))) break;
    }
    if (count === 1 && (bare(tokens[i]) === 'um' || bare(tokens[i]) === 'uma')) {
      out.push(tokens[i]);
      i++;
      continue;
    }
    const trail = (String(tokens[last]).match(/[.,!?…;:]+$/) || [''])[0];
    out.push(String(total + group) + trail);
    i = last + 1;
  }
  for (let k = 1; k + 2 < out.length; k++) {
    if (
      /^(à|a)s$/i.test(String(out[k - 1])) &&
      /^\d{1,2}$/.test(out[k]) &&
      bare(out[k + 1]) === 'e' &&
      /^\d{1,2}[.,!?…;:]*$/.test(out[k + 2])
    ) {
      const h = Number(out[k]);
      const m = parseInt(out[k + 2], 10);
      if (h < 24 && m < 60) {
        const trail = (String(out[k + 2]).match(/[.,!?…;:]+$/) || [''])[0];
        out.splice(k, 3, `${h}h${String(m).padStart(2, '0')}${trail}`);
      }
    }
  }
  return out;
}

function normAlignToken(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function tokenMatchScore(sNorm: string, wNorm: string): number {
  if (!sNorm || !wNorm) return 0;
  if (sNorm === wNorm) return 10;
  const minLen = Math.min(sNorm.length, wNorm.length);
  const maxLen = Math.max(sNorm.length, wNorm.length);
  if (minLen >= 3) {
    const sim = 1 - editDistance(sNorm, wNorm) / maxLen;
    if (sim >= 0.66) return 6;
  }
  return 0;
}

function distributeTimings(
  texts: string[],
  startSec: number,
  endSec: number
): WhatIfWordTiming[] {
  if (!texts.length) return [];
  const safeStart = Math.max(0, startSec);
  const safeEnd = Math.max(safeStart + 0.04 * texts.length, endSec);
  const span = safeEnd - safeStart;
  const weights = texts.map((t) => Math.max(2, normAlignToken(t).length || t.length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let cursor = safeStart;
  return texts.map((palavra, idx) => {
    const share = (weights[idx] / totalWeight) * span;
    const inicio = +cursor.toFixed(3);
    cursor += share;
    const fim = +(idx === texts.length - 1 ? safeEnd : Math.max(inicio + 0.02, cursor)).toFixed(3);
    return { palavra, inicio, fim: Math.max(+(inicio + 0.02).toFixed(3), fim) };
  });
}

/**
 * Reconcilia por LCS/diff ponderado as palavras transcritas (Whisper/TTS) com o texto falado do roteiro
 * (`spokenLine` ou `dialogueText` das cenas):
 * - restaura palavras do roteiro que a transcrição pulou (ex.: "Não"), interpolando o tempo entre as vizinhas;
 * - substitui grafias divergentes da transcrição pela grafia e pontuação exatas do roteiro;
 * - preserva números por extenso do roteiro (mesmo quando o Whisper faz ITN p/ dígitos) para que
 *   `numberizeCaptionTokens` converta uniformemente logo em seguida.
 */
export function reconcileWordsWithScript(
  words: WhatIfWordTiming[],
  scenes: Array<{ spokenLine?: string; dialogueText?: string }>
): WhatIfWordTiming[] {
  if (!Array.isArray(words) || words.length === 0) return [];
  const scriptTokens: Array<{ text: string; norm: string; sceneIdx: number }> = [];
  (scenes || []).forEach((sc, sceneIdx) => {
    const raw = String(sc?.spokenLine ?? sc?.dialogueText ?? '').trim();
    if (!raw) return;
    for (const tok of raw.split(/\s+/)) {
      if (/[\p{L}\p{N}]/u.test(tok)) {
        scriptTokens.push({ text: tok, norm: normAlignToken(tok), sceneIdx });
      }
    }
  });

  if (!scriptTokens.length || scriptTokens.length < Math.max(1, Math.floor(words.length * 0.4))) {
    return words.map((w) => ({
      palavra: String(w.palavra || ''),
      inicio: Number(w.inicio) || 0,
      fim: Number(w.fim) || 0,
    }));
  }

  // Se o Whisper aplicou ITN convertendo número por extenso ("oitenta e sete.") em um único token ("87."),
  // expandimos o token numérico nos sub-tokens equivalentes do roteiro para isolar vizinhos pulados (ex.: "Não").
  const numberPhraseMap = new Map<string, string[][]>();
  for (let i = 0; i < scriptTokens.length; i++) {
    if (!(scriptTokens[i].norm in STAGE_NUM_WORDS)) continue;
    let end = i + 1;
    while (
      end < scriptTokens.length &&
      (scriptTokens[end].norm in STAGE_NUM_WORDS || scriptTokens[end].norm === 'e')
    ) {
      end++;
      if (/[.,!?…;:]$/.test(scriptTokens[end - 1].text)) break;
    }
    const sliceTexts = scriptTokens.slice(i, end).map((t) => t.text);
    if (sliceTexts.length >= 2) {
      const converted = numberizeCaptionTokens(sliceTexts);
      if (converted.length === 1) {
        const key = normAlignToken(converted[0]);
        if (/^\d+$/.test(key)) {
          const list = numberPhraseMap.get(key) || [];
          list.push(sliceTexts);
          numberPhraseMap.set(key, list);
          i = end - 1;
        }
      }
    }
  }

  const wNormSet = new Set(words.map((w) => normAlignToken(w.palavra)));
  const workingWords: WhatIfWordTiming[] = [];
  const usedPhraseIdx = new Map<string, number>();
  for (const w of words) {
    const wn = normAlignToken(w.palavra);
    const phrases = numberPhraseMap.get(wn);
    if (phrases && phrases.length > 0) {
      const idx = usedPhraseIdx.get(wn) || 0;
      const phrase = phrases[Math.min(idx, phrases.length - 1)];
      const firstNorm = normAlignToken(phrase[0]);
      if (!wNormSet.has(firstNorm)) {
        usedPhraseIdx.set(wn, idx + 1);
        workingWords.push(
          ...distributeTimings(phrase, Number(w.inicio) || 0, Number(w.fim) || 0)
        );
        continue;
      }
    }
    workingWords.push({
      palavra: String(w.palavra || ''),
      inicio: Number(w.inicio) || 0,
      fim: Number(w.fim) || 0,
    });
  }

  const M = scriptTokens.length;
  const N = workingWords.length;
  const wNorms = workingWords.map((w) => normAlignToken(w.palavra));

  const dp: Int32Array[] = Array.from({ length: M + 1 }, () => new Int32Array(N + 1));
  for (let i = M - 1; i >= 0; i--) {
    const sNorm = scriptTokens[i].norm;
    const row = dp[i];
    const nextRow = dp[i + 1];
    for (let j = N - 1; j >= 0; j--) {
      const ms = tokenMatchScore(sNorm, wNorms[j]);
      let best = nextRow[j] >= row[j + 1] ? nextRow[j] : row[j + 1];
      if (ms > 0) {
        const diag = ms + nextRow[j + 1];
        if (diag >= best) best = diag;
      }
      row[j] = best;
    }
  }

  const anchors: Array<{ sIdx: number; wIdx: number }> = [];
  let si = 0;
  let wi = 0;
  while (si < M && wi < N) {
    const ms = tokenMatchScore(scriptTokens[si].norm, wNorms[wi]);
    if (ms > 0 && dp[si][wi] === ms + dp[si + 1][wi + 1]) {
      anchors.push({ sIdx: si, wIdx: wi });
      si++;
      wi++;
    } else if (dp[si + 1][wi] >= dp[si][wi + 1]) {
      si++;
    } else {
      wi++;
    }
  }

  if (anchors.length === 0) {
    return distributeTimings(
      scriptTokens.map((t) => t.text),
      workingWords[0].inicio,
      workingWords[N - 1].fim
    );
  }

  const out: WhatIfWordTiming[] = [];
  let prevS = -1;
  let prevW = -1;

  const sentinelAnchors = [...anchors, { sIdx: M, wIdx: N }];
  for (const anchor of sentinelAnchors) {
    const nextS = anchor.sIdx;
    const nextW = anchor.wIdx;
    const m = nextS - (prevS + 1);
    const n = nextW - (prevW + 1);

    if (m > 0) {
      const sSlice = scriptTokens.slice(prevS + 1, nextS);
      const texts = sSlice.map((t) => t.text);

      if (n === m) {
        for (let k = 0; k < m; k++) {
          const wRef = workingWords[prevW + 1 + k];
          out.push({
            palavra: texts[k],
            inicio: +wRef.inicio.toFixed(3),
            fim: +Math.max(wRef.inicio + 0.02, wRef.fim).toFixed(3),
          });
        }
      } else if (n > 0) {
        const spanStart = workingWords[prevW + 1].inicio;
        const spanEnd = workingWords[nextW - 1].fim;
        out.push(...distributeTimings(texts, spanStart, spanEnd));
      } else {
        // n === 0: palavra(s) do roteiro pulada(s) pela transcrição -> interpola entre vizinhas
        const hasLeft = out.length > 0 && prevS >= 0;
        const hasRight = nextW < N;
        let slotStart = 0;
        let slotEnd = 0.25 * m;

        if (hasLeft && hasRight) {
          const prevOut = out[out.length - 1];
          const rightWord = workingWords[nextW];
          const rawGap = rightWord.inicio - prevOut.fim;

          if (rawGap > 0.35 * m) {
            const leftSameScene = scriptTokens[prevS].sceneIdx === sSlice[0].sceneIdx;
            const rightLaterScene =
              nextS < M && scriptTokens[nextS].sceneIdx > sSlice[sSlice.length - 1].sceneIdx;
            const rightSameScene =
              nextS < M && scriptTokens[nextS].sceneIdx === sSlice[sSlice.length - 1].sceneIdx;
            const leftSentenceEnd = /[.!?…]$/.test(scriptTokens[prevS].text);

            if (leftSameScene && rightLaterScene) {
              slotStart = prevOut.fim;
              slotEnd = prevOut.fim + Math.min(rawGap - 0.04, 0.28 * m);
            } else if (rightSameScene && (!leftSameScene || leftSentenceEnd)) {
              const span = Math.min(rawGap - Math.min(0.25, rawGap * 0.4), 0.28 * m);
              slotStart = rightWord.inicio - Math.max(0.08 * m, span);
              slotEnd = rightWord.inicio;
            } else {
              slotStart = prevOut.fim;
              slotEnd = rightWord.inicio;
            }
          } else if (rawGap >= 0.04 * m) {
            slotStart = prevOut.fim;
            slotEnd = rightWord.inicio;
          } else {
            const prevDur = Math.max(0.04, prevOut.fim - prevOut.inicio);
            const nextDur = Math.max(0.04, rightWord.fim - rightWord.inicio);
            const takeLeft = Math.min(0.12 * m, prevDur * 0.35);
            const takeRight = Math.min(0.12 * m, nextDur * 0.35);
            prevOut.fim = +Math.max(prevOut.inicio + 0.02, prevOut.fim - takeLeft).toFixed(3);
            slotStart = prevOut.fim;
            slotEnd = +Math.min(rightWord.fim - 0.02, rightWord.inicio + takeRight).toFixed(3);
            if (slotEnd <= slotStart) slotEnd = +(slotStart + 0.04 * m).toFixed(3);
            workingWords[nextW] = {
              ...rightWord,
              inicio: slotEnd,
              fim: Math.max(+(slotEnd + 0.02).toFixed(3), rightWord.fim),
            };
          }
        } else if (!hasLeft && hasRight) {
          const rightWord = workingWords[nextW];
          if (rightWord.inicio >= 0.06 * m) {
            slotEnd = rightWord.inicio;
            slotStart = Math.max(0, slotEnd - 0.26 * m);
          } else {
            const nextDur = Math.max(0.06, rightWord.fim - rightWord.inicio);
            const takeRight = Math.min(0.14 * m, nextDur * 0.4);
            slotStart = Math.max(0, rightWord.inicio);
            slotEnd = +(slotStart + takeRight).toFixed(3);
            workingWords[nextW] = {
              ...rightWord,
              inicio: slotEnd,
              fim: Math.max(+(slotEnd + 0.02).toFixed(3), rightWord.fim),
            };
          }
        } else if (hasLeft) {
          const prevOut = out[out.length - 1];
          slotStart = prevOut.fim;
          slotEnd = +(slotStart + 0.26 * m).toFixed(3);
        }

        out.push(...distributeTimings(texts, slotStart, slotEnd));
      }
    }

    if (nextS < M && nextW < N) {
      const wRef = workingWords[nextW];
      out.push({
        palavra: scriptTokens[nextS].text,
        inicio: +wRef.inicio.toFixed(3),
        fim: +Math.max(wRef.inicio + 0.02, wRef.fim).toFixed(3),
      });
    }

    prevS = nextS;
    prevW = nextW;
  }

  return out;
}

/**
 * Monta os blocos de legenda do palco 3D já reconciliados com o roteiro e com números em dígitos,
 * útil para inspeção e testes unitários determinísticos.
 */
export function buildStage3DCaptionChunks(
  words: WhatIfWordTiming[],
  scenes: Array<{ spokenLine?: string; dialogueText?: string; speaker?: string; start?: number; end?: number }>
): Array<{
  speaker: string;
  start: number;
  end: number;
  words: WhatIfWordTiming[];
  tokens: string[];
  text: string;
}> {
  const reconciled = reconcileWordsWithScript(words, scenes);
  const speakerAt = (sec: number): string => {
    for (let i = 0; i < scenes.length; i++) {
      const st = Number(scenes[i].start ?? 0);
      const en = Number(scenes[i].end ?? Infinity);
      if (sec >= st - 0.05 && sec < en) return String(scenes[i].speaker || '');
    }
    return '';
  };

  const sceneAt = (sec: number): number =>
    scenes.findIndex((s) => sec >= Number(s.start ?? 0) - 0.05 && sec < Number(s.end ?? Infinity));
  const bare = (w?: WhatIfWordTiming): string => String(w?.palavra || '').toLowerCase().replace(/[^a-zà-ú]/g, '');
  const isNum = (w?: WhatIfWordTiming): boolean => bare(w) in STAGE_NUM_WORDS;
  // keep a spoken number ("vinte e três e cinquenta e oito") in one caption
  const midNumber = (prev: WhatIfWordTiming | undefined, w: WhatIfWordTiming, next?: WhatIfWordTiming): boolean =>
    !!prev && ((isNum(w) && (isNum(prev) || bare(prev) === 'e' || /^(à|a)s$/.test(bare(prev)))) || (bare(w) === 'e' && isNum(prev) && isNum(next)));

  const rawChunks: Array<{ speaker: string; scene: number; words: WhatIfWordTiming[]; start: number; end: number }> = [];
  let cur: { speaker: string; scene: number; words: WhatIfWordTiming[]; start: number; end: number } | null = null;
  for (let i = 0; i < reconciled.length; i++) {
    const w = reconciled[i];
    const mid = (Number(w.inicio) + Number(w.fim)) / 2;
    const spk = speakerAt(mid);
    const sci = sceneAt(mid);
    const prev = cur ? cur.words[cur.words.length - 1] : undefined;
    const sentenceEnd = prev && /[.!?…]$/.test(String(prev.palavra || ''));
    if (
      !cur ||
      (cur.words.length >= 6 && !(cur.words.length < 10 && midNumber(prev, w, reconciled[i + 1]))) ||
      spk !== cur.speaker ||
      sci !== cur.scene ||
      sentenceEnd ||
      (prev && Number(w.inicio) - Number(prev.fim) > 0.5)
    ) {
      cur = { speaker: spk, scene: sci, words: [], start: 0, end: 0 };
      rawChunks.push(cur);
    }
    cur.words.push(w);
  }

  for (let i = 0; i < rawChunks.length; i++) {
    const c = rawChunks[i];
    c.start = Number(c.words[0].inicio);
    let end = Math.max(Number(c.words[c.words.length - 1].fim) + 0.3, c.start + 0.7);
    const next = rawChunks[i + 1];
    if (next && Number(next.words[0].inicio) - end < 0.5) end = Number(next.words[0].inicio);
    c.end = next ? Math.min(end, Number(next.words[0].inicio)) : end;
  }

  return rawChunks.map((c) => {
    const tokens = numberizeCaptionTokens(c.words.map((w) => String(w.palavra || '')));
    return {
      speaker: c.speaker,
      start: c.start,
      end: c.end,
      words: c.words,
      tokens,
      text: tokens.join(' '),
    };
  });
}

export function buildDefault3dStageScenes(): Stage3DSceneInput[] {
  return [
    {
      title: 'PALCO 3D XYZ COM OCLUSÃO',
      subtitle: 'Profundidade real (x, y, z) e recorte de primeiro plano',
      spokenLine: 'Camadas ordenadas por profundidade garantem que personagens fiquem atrás de mesas, camas e portas.',
      badge: '01 · PALCO 3D',
      durationSec: 4.5,
      camera: { zoomStart: 1.04, zoomEnd: 1.12, panX: -12, panXEnd: 12 },
      layers: [
        { type: 'badge', x: 540, y: 420, z: 240, text: 'CAMADA Z = 240 (FRENTE)', bgColor: '#38BDF8', textColor: '#090D16', bobAmp: 6 },
        { type: 'badge', x: 540, y: 540, z: 420, text: 'CAMADA Z = 420 (FUNDO)', bgColor: '#1E293B', textColor: '#FACC15', bobAmp: 4 },
      ],
    },
  ];
}

/**
 * Compila um palco 2.5D/3D determinístico em coordenadas (x, y, z) com ordenação por profundidade (Painter's Algorithm),
 * escala perspectiva automática, polígonos de oclusão sincronizados à câmera e legendas palavra a palavra.
 */
export function build3dStageHtml(ctx: Stage3DCompileContext): string {
  const { title, width, height, viewW, viewH, totalDur, palette, scenes, words } = ctx;
  const [bgHex, accentHex, secHex] = palette;

  const uniqueUrls = new Set<string>();
  for (const sc of scenes) {
    const bg = sc.bgUrl || sc.imageUrl;
    if (bg) uniqueUrls.add(bg);
    for (const layer of sc.layers || []) {
      if (layer.type === 'sprite' && layer.url) uniqueUrls.add(layer.url);
      if (layer.type === 'occluder' && layer.bgUrl) uniqueUrls.add(layer.bgUrl);
    }
  }
  const urlList = Array.from(uniqueUrls);
  const urlToId = new Map<string, string>();
  const preloadTags = urlList
    .map((u, idx) => {
      const id = `stage_asset_${idx}`;
      urlToId.set(u, id);
      const safeSrc = u.replace(/"/g, '&quot;');
      return `<img id="${id}" src="${safeSrc}" />`;
    })
    .join('\n  ');

  const serializedScenes = scenes.map((sc) => {
    const scStart = Number((sc as any).start || 0);
    const scDur = Number(sc.durationSec || 4);
    const scEnd = (sc as any).end !== undefined ? Number((sc as any).end) : scStart + scDur;
    return {
      index: Number((sc as any).index || 0),
      start: scStart,
      end: scEnd,
      durationSec: scDur,
      title: String(sc.title || ''),
      subtitle: String(sc.subtitle || ''),
      spokenLine: String(sc.spokenLine || ''),
      speaker: String(sc.speaker || ''),
      lockTiming: !!sc.lockTiming,
      bgAssetId: (sc.bgUrl || sc.imageUrl) ? urlToId.get(String(sc.bgUrl || sc.imageUrl)) || '' : '',
      camera: sc.camera || {},
      layers: (sc.layers || []).map((raw) => {
        const l: any = sc.space && !(raw as any).space && raw.type !== 'badge' ? { ...raw, space: sc.space } : raw;
        if (l.type === 'sprite') return { ...l, assetId: urlToId.get(l.url) || '' };
        if (l.type === 'occluder' && l.bgUrl) return { ...l, assetId: urlToId.get(l.bgUrl) || '' };
        return l;
      }),
    };
  });

  const reconciledCompileWords = reconcileWordsWithScript(words || [], scenes);

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<title>${String(title || 'DarkTube 3D Stage').replace(/</g, '&lt;')}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; overflow: hidden; background: ${bgHex}; }
  canvas { display: block; width: 100%; height: 100%; }
  .preload-assets { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; overflow: hidden; }
</style>
</head>
<body>
<div class="preload-assets">
  ${preloadTags}
</div>
<canvas id="c" width="${width}" height="${height}"></canvas>
<script>
(function() {
  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');
  const W = ${viewW};
  const H = ${viewH};
  const TOTAL = ${Math.max(2, totalDur).toFixed(3)};
  const BG_HEX = ${safeJson(bgHex)};
  const ACCENT = ${safeJson(accentHex)};
  const SEC = ${safeJson(secHex)};
  const SCENES = ${safeJson(serializedScenes)};
  const dtWords = window['__DT_' + 'WORDS'];
  const RAW_WORDS = (Array.isArray(dtWords) && dtWords.length ? dtWords : ${safeJson(reconciledCompileWords)});

  // Reconcile transcribed word timings against SCENES[].spokenLine by weighted LCS/diff:
  // restores words skipped by transcription with interpolated timing and uses script spelling.
  function reconcileStageWords(rawWords, scenesList) {
    if (!Array.isArray(rawWords) || !rawWords.length) return [];
    const normTok = function(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^\\p{L}\\p{N}]/gu, ''); };
    const editDist = function(a, b) {
      if (a === b) return 0;
      if (!a.length) return b.length;
      if (!b.length) return a.length;
      const prev = new Array(b.length + 1), curr = new Array(b.length + 1);
      for (let j = 0; j <= b.length; j++) prev[j] = j;
      for (let i = 1; i <= a.length; i++) {
        curr[0] = i;
        for (let j = 1; j <= b.length; j++) {
          curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        }
        for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
      }
      return prev[b.length];
    };
    const mScore = function(sn, wn) {
      if (!sn || !wn) return 0;
      if (sn === wn) return 10;
      const mn = Math.min(sn.length, wn.length), mx = Math.max(sn.length, wn.length);
      return mn >= 3 && (1 - editDist(sn, wn) / mx) >= 0.66 ? 6 : 0;
    };
    const distTime = function(txts, st, en) {
      const s0 = Math.max(0, st), s1 = Math.max(s0 + 0.04 * txts.length, en), span = s1 - s0;
      const ws = txts.map(function(t) { return Math.max(2, normTok(t).length || t.length); });
      const tw = ws.reduce(function(a, b) { return a + b; }, 0);
      let cur = s0;
      return txts.map(function(p, idx) {
        const sh = (ws[idx] / tw) * span;
        const ini = +cur.toFixed(3);
        cur += sh;
        const fim = +(idx === txts.length - 1 ? s1 : Math.max(ini + 0.02, cur)).toFixed(3);
        return { palavra: p, inicio: ini, fim: Math.max(+(ini + 0.02).toFixed(3), fim) };
      });
    };
    const scriptToks = [];
    (scenesList || []).forEach(function(sc, sIdx) {
      const line = String(sc && (sc.spokenLine || sc.dialogueText) || '').trim();
      if (!line) return;
      line.split(/\\s+/).forEach(function(t) {
        if (/[\\p{L}\\p{N}]/u.test(t)) scriptToks.push({ text: t, norm: normTok(t), sceneIdx: sIdx });
      });
    });
    if (!scriptToks.length || scriptToks.length < Math.max(1, Math.floor(rawWords.length * 0.4))) {
      return rawWords.slice();
    }
    const work = rawWords.map(function(w) { return { palavra: String(w.palavra || ''), inicio: Number(w.inicio) || 0, fim: Number(w.fim) || 0 }; });
    const M = scriptToks.length, N = work.length;
    const wNorms = work.map(function(w) { return normTok(w.palavra); });
    const dp = Array.from({ length: M + 1 }, function() { return new Int32Array(N + 1); });
    for (let i = M - 1; i >= 0; i--) {
      for (let j = N - 1; j >= 0; j--) {
        const ms = mScore(scriptToks[i].norm, wNorms[j]);
        let best = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
        if (ms > 0 && ms + dp[i + 1][j + 1] >= best) best = ms + dp[i + 1][j + 1];
        dp[i][j] = best;
      }
    }
    const anchors = [];
    let si = 0, wi = 0;
    while (si < M && wi < N) {
      const ms = mScore(scriptToks[si].norm, wNorms[wi]);
      if (ms > 0 && dp[si][wi] === ms + dp[si + 1][wi + 1]) { anchors.push({ sIdx: si, wIdx: wi }); si++; wi++; }
      else if (dp[si + 1][wi] >= dp[si][wi + 1]) si++;
      else wi++;
    }
    if (!anchors.length) return distTime(scriptToks.map(function(t) { return t.text; }), work[0].inicio, work[N - 1].fim);
    const out = [];
    let prevS = -1, prevW = -1;
    anchors.concat([{ sIdx: M, wIdx: N }]).forEach(function(anc) {
      const nextS = anc.sIdx, nextW = anc.wIdx;
      const m = nextS - (prevS + 1), n = nextW - (prevW + 1);
      if (m > 0) {
        const sSlice = scriptToks.slice(prevS + 1, nextS);
        const txts = sSlice.map(function(t) { return t.text; });
        if (n === m) {
          for (let k = 0; k < m; k++) {
            const wr = work[prevW + 1 + k];
            out.push({ palavra: txts[k], inicio: +wr.inicio.toFixed(3), fim: +Math.max(wr.inicio + 0.02, wr.fim).toFixed(3) });
          }
        } else if (n > 0) {
          distTime(txts, work[prevW + 1].inicio, work[nextW - 1].fim).forEach(function(x) { out.push(x); });
        } else {
          const hasL = out.length > 0 && prevS >= 0, hasR = nextW < N;
          let st = 0, en = 0.25 * m;
          if (hasL && hasR) {
            const po = out[out.length - 1], rw = work[nextW], gap = rw.inicio - po.fim;
            if (gap > 0.35 * m) {
              const lSame = scriptToks[prevS].sceneIdx === sSlice[0].sceneIdx;
              const rLater = nextS < M && scriptToks[nextS].sceneIdx > sSlice[sSlice.length - 1].sceneIdx;
              const rSame = nextS < M && scriptToks[nextS].sceneIdx === sSlice[sSlice.length - 1].sceneIdx;
              const lEnd = /[.!?…]$/.test(scriptToks[prevS].text);
              if (lSame && rLater) { st = po.fim; en = po.fim + Math.min(gap - 0.04, 0.28 * m); }
              else if (rSame && (!lSame || lEnd)) { const sp = Math.min(gap - Math.min(0.25, gap * 0.4), 0.28 * m); st = rw.inicio - Math.max(0.08 * m, sp); en = rw.inicio; }
              else { st = po.fim; en = rw.inicio; }
            } else if (gap >= 0.04 * m) {
              st = po.fim; en = rw.inicio;
            } else {
              const pd = Math.max(0.04, po.fim - po.inicio), nd = Math.max(0.04, rw.fim - rw.inicio);
              const tl = Math.min(0.12 * m, pd * 0.35), tr = Math.min(0.12 * m, nd * 0.35);
              po.fim = +Math.max(po.inicio + 0.02, po.fim - tl).toFixed(3);
              st = po.fim; en = +Math.min(rw.fim - 0.02, rw.inicio + tr).toFixed(3);
              if (en <= st) en = +(st + 0.04 * m).toFixed(3);
              work[nextW] = { palavra: rw.palavra, inicio: en, fim: Math.max(+(en + 0.02).toFixed(3), rw.fim) };
            }
          } else if (!hasL && hasR) {
            const rw = work[nextW];
            if (rw.inicio >= 0.06 * m) { en = rw.inicio; st = Math.max(0, en - 0.26 * m); }
            else {
              const tr = Math.min(0.14 * m, Math.max(0.06, rw.fim - rw.inicio) * 0.4);
              st = Math.max(0, rw.inicio); en = +(st + tr).toFixed(3);
              work[nextW] = { palavra: rw.palavra, inicio: en, fim: Math.max(+(en + 0.02).toFixed(3), rw.fim) };
            }
          } else if (hasL) {
            st = out[out.length - 1].fim; en = +(st + 0.26 * m).toFixed(3);
          }
          distTime(txts, st, en).forEach(function(x) { out.push(x); });
        }
      }
      if (nextS < M && nextW < N) {
        const wr = work[nextW];
        out.push({ palavra: scriptToks[nextS].text, inicio: +wr.inicio.toFixed(3), fim: +Math.max(wr.inicio + 0.02, wr.fim).toFixed(3) });
      }
      prevS = nextS; prevW = nextW;
    });
    return out;
  }

  const WORDS = reconcileStageWords(RAW_WORDS, SCENES);

  // Retime scenes to the real voice: each scene starts on the first word of its spokenLine,
  // so cuts land on the narration instead of on hand-written durationSec guesses.
  (function retimeToVoice() {
    if (!WORDS.length || SCENES.length < 2 || SCENES.some(function(s) { return s.lockTiming || !String(s.spokenLine || '').trim(); })) return;
    const tok = function(s) { return String(s).split(/\\s+/).filter(function(w) { return /[\\p{L}\\p{N}]/u.test(w); }).length; };
    const counts = SCENES.map(function(s) { return Math.max(1, tok(s.spokenLine)); });
    const totalTok = counts.reduce(function(a, b) { return a + b; }, 0);
    let cum = 0;
    for (let i = 0; i < SCENES.length; i++) {
      const idx = Math.min(WORDS.length - 1, Math.round(cum * WORDS.length / totalTok));
      cum += counts[i];
      const st = i === 0 ? 0 : Math.max(0, Number(WORDS[idx].inicio) - 0.08);
      SCENES[i].start = i === 0 ? 0 : Math.max(SCENES[i - 1].start + 0.4, st);
    }
    for (let i = 0; i < SCENES.length; i++) {
      SCENES[i].end = i === SCENES.length - 1 ? TOTAL : SCENES[i + 1].start;
      SCENES[i].durationSec = Math.max(0.5, SCENES[i].end - SCENES[i].start);
    }
  })();

  // Anchor edit events on the spoken word ("apagou a luz" -> blackout when "apagou" is heard)
  (function anchorEvents() {
    const norm = function(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^\\p{L}\\p{N}]/gu, ''); };
    for (let i = 0; i < SCENES.length; i++) {
      const evs = (SCENES[i].camera && SCENES[i].camera.events) || [];
      for (let k = 0; k < evs.length; k++) {
        const ev = evs[k];
        if (!ev.atWord || !WORDS.length) continue;
        const target = norm(String(ev.atWord).split(/\\s+/)[0]);
        const hit = WORDS.find(function(w) {
          return Number(w.inicio) >= SCENES[i].start - 0.05 && Number(w.inicio) < SCENES[i].end && norm(w.palavra) === target;
        }) || WORDS.find(function(w) {
          return Number(w.inicio) >= SCENES[i].start - 0.05 && Number(w.inicio) < SCENES[i].end && norm(w.palavra).indexOf(target) === 0;
        });
        if (hit) ev.atSec = Math.max(0, Number(hit.inicio) - SCENES[i].start);
      }
    }
  })();

  // Darkness, flash and shake from the scene's edit events at scene time lt
  function editFx(cam, lt, sceneDur) {
    const fx = { dark: 0, flash: 0, dx: 0, dy: 0 };
    const evs = Array.isArray(cam.events) ? cam.events.slice().sort(function(a, b) { return (a.atSec || 0) - (b.atSec || 0); }) : [];
    for (let k = 0; k < evs.length; k++) {
      const ev = evs[k];
      const at = Number(ev.atSec || 0);
      const dt = lt - at;
      if (dt < 0) continue;
      const fade = Math.max(0.01, Number(ev.fadeSec || 0.35));
      const dur = ev.durSec !== undefined ? Number(ev.durSec) : sceneDur;
      if (ev.type === 'blackout') {
        const lvl = ev.amount !== undefined ? clamp(Number(ev.amount), 0, 1) : 0.94;
        fx.dark = dt < dur ? lvl * clamp(dt / fade, 0, 1) : (ev.durSec !== undefined ? lvl * clamp(1 - (dt - dur) / fade, 0, 1) : lvl);
      } else if (ev.type === 'lights_on') {
        fx.dark = fx.dark * clamp(1 - dt / fade, 0, 1);
      } else if (ev.type === 'flicker' && dt < (ev.durSec || 1.2)) {
        const n = hash(Math.floor((at + dt) * 14) + k * 31);
        fx.dark = Math.max(fx.dark, n > 0.55 ? 0.85 * n : 0);
      } else if (ev.type === 'quake' && dt < (ev.durSec || 1.6)) {
        const amp = Number(ev.amount || 26) * (1 - dt / (ev.durSec || 1.6));
        fx.dx += Math.sin(dt * 47) * amp;
        fx.dy += Math.sin(dt * 61 + 0.7) * amp * 0.7;
      } else if (ev.type === 'flash' && dt < 0.45) {
        fx.flash = Math.max(fx.flash, Math.exp(-dt * 9));
      } else if (ev.type === 'jolt' && dt < 0.4) {
        const e = Math.exp(-dt * 11);
        fx.dy += Math.sin(dt * 70) * Number(ev.amount || 26) * e;
        fx.dx += Math.sin(dt * 53 + 1.3) * Number(ev.amount || 26) * 0.45 * e;
      }
    }
    return fx;
  }

  // Final cut times (after the voice retime) for the renderer: QA sampling and SFX placement
  window.__dtScenes = SCENES.map(function(s) { return { start: s.start, end: s.end, title: s.title, spokenLine: s.spokenLine }; });

  const BASE_Z = 300;
  const FOCAL = 700;

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOut(t) { t = clamp(t, 0, 1); return 1 - Math.pow(1 - t, 3); }
  function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

  function getImg(id) {
    if (!id) return null;
    const el = document.getElementById(id);
    return el && el.complete && el.naturalWidth > 0 ? el : null;
  }

  function computeBgRect(img, camState) {
    const iw = img.naturalWidth, ih = img.naturalHeight;
    const scale = Math.max(W / iw, H / ih) * camState.zoom;
    const dw = iw * scale;
    const dh = ih * scale;
    const x = (W - dw) * 0.5 + camState.dx;
    const y = (H - dh) * 0.5 + camState.dy;
    return { x, y, dw, dh, scale };
  }

  function projectPoint(x, y, z, camState) {
    const persp = FOCAL / Math.max(120, FOCAL + (z - BASE_Z));
    const px = W * 0.5 + (x - W * 0.5) * persp + camState.dx * (BASE_Z / Math.max(120, z));
    const py = H * 0.5 + (y - H * 0.5) * persp + camState.dy * (BASE_Z / Math.max(120, z));
    return { x: px, y: py, scale: persp * (0.94 + 0.06 * camState.zoom) };
  }

  function drawSprite3D(layer, localT, globalT, camState, bgRect) {
    const img = getImg(layer.assetId);
    if (!img) return;
    const dur = Math.max(0.5, camState.dur || 4);
    const prog = easeOut(localT / dur);
    const wx = layer.xEnd !== undefined ? lerp(layer.x, layer.xEnd, prog) : layer.x;
    const wy = layer.yEnd !== undefined ? lerp(layer.y, layer.yEnd, prog) : layer.y;
    const wz = layer.zEnd !== undefined ? lerp(layer.z, layer.zEnd, prog) : layer.z;
    const wh = layer.heightEnd !== undefined ? lerp(layer.height, layer.heightEnd, prog) : layer.height;

    let alpha = layer.alpha !== undefined ? layer.alpha : 1;
    if (layer.alphaStartSec !== undefined) {
      if (localT < layer.alphaStartSec) return;
      const fade = Math.max(0.1, layer.alphaFadeSec || 1.2);
      alpha *= easeOut((localT - layer.alphaStartSec) / fade);
    }
    const XF = 0.14;
    if (layer.showAtSec !== undefined) {
      if (localT < layer.showAtSec) return;
      alpha *= clamp((localT - layer.showAtSec) / XF, 0, 1);
    }
    if (layer.hideAtSec !== undefined) {
      if (localT >= layer.hideAtSec + XF) return;
      alpha *= clamp(1 - (localT - layer.hideAtSec) / XF, 0, 1);
    }
    if (alpha <= 0.01) return;
    const anchorY = layer.anchorY !== undefined ? clamp(layer.anchorY, 0, 1) : 1;

    const fr = Array.isArray(layer.frames) && layer.frames.length > 0 ? layer.frames : null;
    const frame = fr ? fr[Math.floor(Math.max(0, localT) * (layer.frameFps || 6)) % fr.length] : null;
    const cr = frame && frame.length === 4 ? frame : Array.isArray(layer.crop) && layer.crop.length === 4 ? layer.crop : null;
    const srcX = cr ? Math.round(img.naturalWidth * clamp(cr[0], 0, 0.9)) : 0;
    const srcY = cr ? Math.round(img.naturalHeight * clamp(cr[1], 0, 0.9)) : 0;
    const srcW = cr ? Math.max(1, Math.round(img.naturalWidth * clamp(cr[2], 0.1, 1))) : img.naturalWidth;
    const srcH = cr ? Math.max(1, Math.round(img.naturalHeight * clamp(cr[3], 0.1, 1))) : img.naturalHeight;

    const bob = layer.bobAmp ? Math.sin(globalT * (layer.bobFreq || 5)) * layer.bobAmp : 0;
    let p, drawH;
    if (layer.space === 'bg' && bgRect) {
      // Glued to the background image: same zoom/pan/shake as the painted set
      const k = bgRect.dh / H;
      p = { x: bgRect.x + wx * bgRect.dw, y: bgRect.y + wy * bgRect.dh + bob * k, scale: k };
      drawH = (wh || 0.4) * bgRect.dh;
    } else {
      p = projectPoint(wx, wy + bob, wz, camState);
      drawH = (wh || 860) * p.scale;
    }
    const drawW = drawH * (srcW / srcH);

    ctx.save();
    ctx.globalAlpha = alpha;
    if (layer.shadow !== false) {
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y - 18 * p.scale, drawW * 0.30, 16 * p.scale, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.translate(p.x, p.y);
    if (layer.rot) ctx.rotate(layer.rot);
    ctx.scale(layer.flipX ? -1 : 1, 1);
    ctx.drawImage(img, srcX, srcY, srcW, srcH, -drawW * 0.5, -drawH * anchorY, drawW, drawH);
    ctx.restore();
  }

  function drawOccluder3D(layer, bgImg, bgRect, camState) {
    const occImg = layer.assetId ? getImg(layer.assetId) : bgImg;
    if (!occImg || !Array.isArray(layer.polygon) || layer.polygon.length < 3) return;
    const occRect = occImg === bgImg ? bgRect : computeBgRect(occImg, camState);
    if (!occRect) return;
    const inBg = layer.space === 'bg';
    // Transform polygon points alongside bgZoom/dx/dy so occluder remains locked to the background furniture
    ctx.save();
    ctx.beginPath();
    layer.polygon.forEach(function(pt, idx) {
      const sx = inBg ? occRect.x + pt[0] * occRect.dw : W * 0.5 + (pt[0] - W * 0.5) * camState.zoom + camState.dx;
      const sy = inBg ? occRect.y + pt[1] * occRect.dh : H * 0.5 + (pt[1] - H * 0.5) * camState.zoom + camState.dy;
      if (idx === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(occImg, occRect.x, occRect.y, occRect.dw, occRect.dh);
    ctx.restore();
  }

  function drawRing3D(layer, localT, globalT, camState, bgRect) {
    if (layer.startSec !== undefined && localT < layer.startSec) return;
    if (layer.endSec !== undefined && localT >= layer.endSec) return;
    const p = layer.space === 'bg' && bgRect
      ? { x: bgRect.x + layer.x * bgRect.dw, y: bgRect.y + layer.y * bgRect.dh, scale: bgRect.dh / H }
      : projectPoint(layer.x, layer.y, layer.z, camState);
    const period = layer.period || 1.2;
    const ph = (globalT % period) / period;
    const maxR = (layer.maxRadius || 150) * p.scale;
    const col = layer.color || SEC;
    for (let k = 0; k < 3; k++) {
      const rProg = (ph + k * 0.25) % 1;
      ctx.save();
      ctx.globalAlpha = 1 - rProg;
      ctx.strokeStyle = col;
      ctx.lineWidth = (7 - rProg * 4) * p.scale;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 22 * p.scale + rProg * maxR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawBadge3D(layer, globalT, camState) {
    const bob = layer.bobAmp ? Math.sin(globalT * 4) * layer.bobAmp : 0;
    const p = projectPoint(layer.x, layer.y + bob, layer.z, camState);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(p.scale, p.scale);
    ctx.font = '900 34px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(layer.text || '').width;
    const bw = Math.max(260, tw + 74);
    ctx.fillStyle = layer.bgColor || '#EF4444';
    ctx.strokeStyle = '#090D16';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(-bw * 0.5, -42, bw, 84, 42);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = layer.textColor || '#FFFFFF';
    ctx.fillText(layer.text || '', 0, 2);
    ctx.restore();
  }

  // Caption chunks: max 3 words, split on pauses and on speaker changes, so a caption never
  // shows words that were not spoken yet and disappears while nobody is talking.
  let CHUNKS = null;
  function speakerAt(sec) {
    for (let i = 0; i < SCENES.length; i++) {
      if (sec >= SCENES[i].start - 0.05 && sec < SCENES[i].end) return String(SCENES[i].speaker || '');
    }
    return '';
  }
  // Captions show numbers as digits ("oitenta e sete" -> "87"); the narration audio keeps the words.
  const NUM_WORDS = {
    zero: 0, um: 1, uma: 1, dois: 2, duas: 2, 'três': 3, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9,
    dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19,
    vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90,
    cem: 100, cento: 100, duzentos: 200, duzentas: 200, trezentos: 300, quatrocentos: 400, quinhentos: 500,
    seiscentos: 600, setecentos: 700, oitocentos: 800, novecentos: 900, mil: 1000
  };
  function numberizeTokens(tokens) {
    const out = [];
    const bare = function(tok) { return String(tok).toLowerCase().replace(/[^a-zà-ú]/g, ''); };
    let i = 0;
    while (i < tokens.length) {
      if (!(bare(tokens[i]) in NUM_WORDS)) { out.push(tokens[i]); i++; continue; }
      let total = 0, group = 0, j = i, last = i, count = 0;
      while (j < tokens.length) {
        const b = bare(tokens[j]);
        if (b === 'e' && j > i && j + 1 < tokens.length && bare(tokens[j + 1]) in NUM_WORDS) { j++; continue; }
        if (!(b in NUM_WORDS)) break;
        const v = NUM_WORDS[b];
        // Parts of one number only shrink ("cento e vinte e três"); a bigger part starts a new number
        // ("vinte e três e cinquenta" is 23 then 50, not 73).
        if (count > 0 && v !== 1000 && v >= NUM_WORDS[bare(tokens[last])]) break;
        if (v === 1000) { total += (group || 1) * 1000; group = 0; } else group += v;
        last = j; count++; j++;
        if (/[.,!?…;:]$/.test(String(tokens[last]))) break;
      }
      // A lone "um/uma" is usually an article, not a number.
      if (count === 1 && (bare(tokens[i]) === 'um' || bare(tokens[i]) === 'uma')) { out.push(tokens[i]); i++; continue; }
      const trail = (String(tokens[last]).match(/[.,!?…;:]+$/) || [''])[0];
      out.push(String(total + group) + trail);
      i = last + 1;
    }
    // Clock times: "às 23 e 58" -> "às 23h58".
    for (let k = 1; k + 2 < out.length; k++) {
      if (/^(à|a)s$/i.test(String(out[k - 1])) && /^\d{1,2}$/.test(out[k]) && bare(out[k + 1]) === 'e' && /^\d{1,2}[.,!?…;:]*$/.test(out[k + 2])) {
        const h = Number(out[k]), m = parseInt(out[k + 2], 10);
        if (h < 24 && m < 60) out.splice(k, 3, h + 'h' + String(out[k + 2]).padStart(2, '0'));
      }
    }
    return out;
  }
  // A whole phrase (up to 6 words, like a film subtitle) appears when its first word is spoken and
  // stays still until the next phrase, so the caption does not blink word by word.
  // Scene index of a second, so a caption never carries words from two takes
  function sceneIdxAt(sec) {
    for (let i = 0; i < SCENES.length; i++) {
      if (sec >= SCENES[i].start - 0.05 && sec < SCENES[i].end) return i;
    }
    return -1;
  }
  // A spoken number ("vinte e três e cinquenta e oito") is never split across captions,
  // so it can be turned into digits/clock time as a whole.
  function bareTok(w) { return String((w && w.palavra) || '').toLowerCase().replace(/[^a-zà-ú]/g, ''); }
  function midNumber(prev, w, next) {
    const isN = function(x) { return bareTok(x) in NUM_WORDS; };
    if (!prev) return false;
    if (isN(w) && (isN(prev) || bareTok(prev) === 'e' || /^(à|a)s$/.test(bareTok(prev)))) return true;
    return bareTok(w) === 'e' && isN(prev) && !!next && isN(next);
  }
  function buildChunks() {
    const out = [];
    let cur = null;
    for (let i = 0; i < WORDS.length; i++) {
      const w = WORDS[i];
      const mid = (Number(w.inicio) + Number(w.fim)) / 2;
      const spk = speakerAt(mid);
      const sci = sceneIdxAt(mid);
      const prev = cur && cur.words[cur.words.length - 1];
      const sentenceEnd = prev && /[.!?…]$/.test(String(prev.palavra || ''));
      const full = cur && cur.words.length >= 6 && !(cur.words.length < 10 && midNumber(prev, w, WORDS[i + 1]));
      if (!cur || full || spk !== cur.speaker || sci !== cur.scene || sentenceEnd || (prev && Number(w.inicio) - Number(prev.fim) > 0.5)) {
        cur = { speaker: spk, scene: sci, words: [] };
        out.push(cur);
      }
      cur.words.push(w);
    }
    for (let i = 0; i < out.length; i++) {
      const c = out[i];
      c.start = Number(c.words[0].inicio);
      let end = Math.max(Number(c.words[c.words.length - 1].fim) + 0.3, c.start + 0.7);
      const next = out[i + 1];
      if (next && Number(next.words[0].inicio) - end < 0.5) end = Number(next.words[0].inicio);
      c.end = next ? Math.min(end, Number(next.words[0].inicio)) : end;
      if (c.scene >= 0) c.end = Math.max(c.start + 0.3, Math.min(c.end, SCENES[c.scene].end));
    }
    return out;
  }

  function drawCaptions(t, activeScene) {
    if (WORDS.length > 0) {
      if (!CHUNKS) CHUNKS = buildChunks();
      const chunk = CHUNKS.find(function(c) { return t >= c.start && t < c.end; });
      if (!chunk) return;
      // Film-style subtitle: sentence case, white with dark outline and soft shadow, no box,
      // up to two centered lines in the lower third; the speaker name sits in the accent color.
      const label = chunk.speaker ? chunk.speaker + ': ' : '';
      const tokens = numberizeTokens(chunk.words.map(function(w) { return String(w.palavra || ''); }));
      // Keep the text inside the centre 9:16 safe area so a vertical crop of a 16:9 render still fits.
      const maxW = Math.min(W * 0.78, H * (9 / 16) * 0.9);
      ctx.save();
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      // Never more than two lines: shrink the font until the phrase wraps into at most two.
      function wrap(size) {
        ctx.font = '600 ' + size + 'px "Segoe UI", Arial, sans-serif';
        const space = ctx.measureText(' ').width;
        const out = [[]];
        let lineW = label ? ctx.measureText(label).width : 0;
        tokens.forEach(function(tok) {
          const tw = ctx.measureText(tok).width;
          const cur = out[out.length - 1];
          if (cur.length && lineW + space + tw > maxW) { out.push([tok]); lineW = tw; }
          else { cur.push(tok); lineW += (cur.length > 1 || label ? space : 0) + tw; }
        });
        return out;
      }
      let fs = Math.round(H * 0.0426); // ~4px smaller than 0.046 at 1080p
      const minFs = Math.round(fs * 0.6);
      let lines = wrap(fs);
      while (lines.length > 2 && fs > minFs) { fs -= 1; lines = wrap(fs); }
      const lineH = fs * 1.25;
      const baseY = H * 0.93 - (lines.length - 1) * lineH;
      ctx.lineJoin = 'round';
      lines.forEach(function(ln, li) {
        const head = li === 0 ? label : '';
        const text = ln.join(' ');
        const headW = head ? ctx.measureText(head).width : 0;
        const x0 = W * 0.5 - (headW + ctx.measureText(text).width) * 0.5;
        const y = baseY + li * lineH;
        const parts = head ? [[head, ACCENT, x0], [text, '#FFFFFF', x0 + headW]] : [[text, '#FFFFFF', x0]];
        parts.forEach(function(p) {
          ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
          ctx.shadowBlur = fs * 0.35;
          ctx.lineWidth = fs * 0.14;
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
          ctx.strokeText(p[0], p[2], y);
          ctx.shadowBlur = 0;
          ctx.fillStyle = p[1];
          ctx.fillText(p[0], p[2], y);
        });
      });
      ctx.restore();
      return;
    }

    const line = activeScene && (activeScene.spokenLine || activeScene.title);
    if (!line) return;
    ctx.save();
    ctx.font = '900 40px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = Math.min(920, ctx.measureText(line).width + 76);
    ctx.fillStyle = 'rgba(7, 11, 22, 0.86)';
    ctx.beginPath();
    ctx.roundRect(W * 0.5 - w * 0.5, H * 0.855 - 42, w, 84, 20);
    ctx.fill();
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(line.slice(0, 44), W * 0.5, H * 0.855 + 2);
    ctx.restore();
  }

  window.__dtSeek = function(timeSec) {
    const t = clamp(Number(timeSec) || 0, 0, TOTAL);
    ctx.save();
    ctx.scale(canvas.width / W, canvas.height / H);
    ctx.fillStyle = BG_HEX;
    ctx.fillRect(0, 0, W, H);

    let sc = SCENES[0];
    for (let i = 0; i < SCENES.length; i++) {
      if (t >= SCENES[i].start && (t < SCENES[i].end || i === SCENES.length - 1)) {
        sc = SCENES[i];
        break;
      }
    }
    const localT = Math.max(0, t - sc.start);
    const dur = Math.max(0.5, sc.durationSec || (sc.end - sc.start) || 4);
    const prog = clamp(localT / dur, 0, 1);
    const cam = sc.camera || {};

    const shakeAmp = cam.shakeAmp || 0;
    const shakePer = cam.shakePeriod || 0;
    const shakeActive = shakeAmp > 0 && (shakePer <= 0 || (t % shakePer) < 0.38);
    const shakeX = shakeActive ? Math.sin(t * 58) * shakeAmp : 0;
    // Knock jolt: damped impulse right after each knock time
    let joltY = 0, joltX = 0, knockFlash = 0;
    const knocks = Array.isArray(cam.knocks) ? cam.knocks : [];
    for (let k = 0; k < knocks.length; k++) {
      const dt = localT - Number(knocks[k]);
      if (dt >= 0 && dt < 0.4) {
        const e = Math.exp(-dt * 11);
        joltY += Math.sin(dt * 70) * (cam.knockAmp || 22) * e;
        joltX += Math.sin(dt * 53 + 1.3) * (cam.knockAmp || 22) * 0.45 * e;
        knockFlash = Math.max(knockFlash, 0.32 * e);
      }
    }

    const fx = editFx(cam, localT, dur);
    const camState = {
      dur: dur,
      zoom: lerp(cam.zoomStart || 1.04, cam.zoomEnd || 1.12, easeOut(prog)),
      dx: lerp(cam.panX || 0, cam.panXEnd !== undefined ? cam.panXEnd : (cam.panX || 0), prog) + shakeX + joltX + fx.dx,
      dy: lerp(cam.panY || 0, cam.panYEnd !== undefined ? cam.panYEnd : (cam.panY || 0), prog) + joltY + fx.dy,
    };

    const bgImg = getImg(sc.bgAssetId);
    const bgRect = bgImg ? computeBgRect(bgImg, camState) : null;

    if (cam.peepholeRadius && bgImg && bgRect) {
      ctx.fillStyle = '#03050B';
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.beginPath();
      ctx.arc(W * 0.5, H * 0.45, cam.peepholeRadius, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(bgImg, bgRect.x, bgRect.y, bgRect.dw, bgRect.dh);
      const flk = 0.12 + 0.10 * Math.sin(t * 19);
      ctx.fillStyle = 'rgba(250, 204, 21, ' + flk.toFixed(2) + ')';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      ctx.strokeStyle = SEC;
      ctx.lineWidth = 20;
      ctx.beginPath();
      ctx.arc(W * 0.5, H * 0.45, cam.peepholeRadius + 2, 0, Math.PI * 2);
      ctx.stroke();
    } else if (bgImg && bgRect) {
      ctx.drawImage(bgImg, bgRect.x, bgRect.y, bgRect.dw, bgRect.dh);
    }

    // Painter's Algorithm: sort all 3D layers back-to-front (descending z)
    const sorted = (sc.layers || []).slice().sort(function(a, b) {
      return (Number(b.z) || 300) - (Number(a.z) || 300);
    });
    for (let i = 0; i < sorted.length; i++) {
      const layer = sorted[i];
      if (layer.type === 'sprite') drawSprite3D(layer, localT, t, camState, bgRect);
      else if (layer.type === 'occluder') drawOccluder3D(layer, bgImg, bgRect, camState);
      else if (layer.type === 'ring') drawRing3D(layer, localT, t, camState, bgRect);
      else if (layer.type === 'badge') drawBadge3D(layer, t, camState);
    }

    // Apply atmospheric color grade after occluders so foreground furniture shares the same lighting
    if (cam.tintColor) {
      ctx.fillStyle = cam.tintColor;
      ctx.fillRect(0, 0, W, H);
    }

    if (knockFlash > 0) {
      ctx.fillStyle = 'rgba(0, 0, 0, ' + knockFlash.toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
    }
    if (fx.dark > 0) {
      ctx.fillStyle = 'rgba(0, 0, 0, ' + fx.dark.toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
    }
    if (fx.flash > 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, ' + (0.85 * fx.flash).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
    }

    if (cam.scanlines) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
      for (let y = 0; y < H; y += 10) ctx.fillRect(0, y, W, 3);
    }
    if (cam.recLabel) {
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 5;
      ctx.strokeRect(48, 86, W - 96, H - 430);
      if (Math.sin(t * 6) > -0.2) {
        ctx.fillStyle = '#EF4444';
        ctx.beginPath();
        ctx.arc(118, 155, 16, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '900 40px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(cam.recLabel + ' ' + String(Math.floor(localT) % 60).padStart(2, '0'), 155, 169);
    }

    // Floating dust + vignette
    for (let d = 0; d < 18; d++) {
      const dx = (hash(d + 1) * W + t * (16 + (d % 4) * 5)) % W;
      const dy = (hash(d + 31) * H - t * (18 + (d % 3) * 6) + H * 10) % H;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.beginPath();
      ctx.arc(dx, dy, 1.8 + (d % 3), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(11, 16, 32, 0.72)';
    ctx.fillRect(0, 0, W, 14);
    ctx.fillStyle = ACCENT;
    ctx.fillRect(0, 0, W * (t / TOTAL), 14);

    drawCaptions(t, sc);
    ctx.restore();
  };

  window.__dtSeek(0);
})();
</script>
</body>
</html>`;
}
