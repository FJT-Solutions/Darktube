/**
 * Smart silence trimmer for narrated + dialogue MP3 tracks.
 * Usage: node trim_pauses.mjs <audio path|url> <timeline.json> <out name> [protected scenes csv] [tail-capped scenes csv]
 * Outputs: aud/trim/<out name>.mp3 and timeline_<out name>_trim.json (with .cuts mapping).
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const [audioArg, tlPath, outName, protectArg = '', capTailArg = ''] = process.argv.slice(2);
if (!audioArg || !tlPath || !outName) {
  console.error('usage: node trim_pauses.mjs <audio> <timeline.json> <outName> [protectCsv] [capTailCsv]');
  process.exit(1);
}

const TL = JSON.parse(fs.readFileSync(tlPath, 'utf8'));
const protect = new Set(protectArg.split(',').filter(Boolean));
const capTail = new Set(capTailArg.split(',').filter(Boolean));

fs.mkdirSync('aud/trim', { recursive: true });
const rawFile = `aud/trim/${outName}_raw.mp3`;
if (/^https?:/.test(audioArg)) {
  const buf = Buffer.from(await (await fetch(audioArg)).arrayBuffer());
  fs.writeFileSync(rawFile, buf);
} else {
  fs.copyFileSync(audioArg, rawFile);
}

const ffProbeDur = Number(
  execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', rawFile], {
    encoding: 'utf8',
  }).trim(),
);
const sdLog = execFileSync(
  'ffmpeg',
  ['-hide_banner', '-i', rawFile, '-af', 'silencedetect=noise=-38dB:d=0.25', '-f', 'null', '-'],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
).toString();

const silences = [];
let curStart = null;
for (const line of sdLog.split('\n')) {
  let m = line.match(/silence_start:\s*([0-9.]+)/);
  if (m) curStart = Number(m[1]);
  m = line.match(/silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)/);
  if (m && curStart !== null) {
    silences.push({ start: curStart, end: Number(m[1]), dur: Number(m[2]) });
    curStart = null;
  }
}

const sceneOf = (t) => {
  for (let i = TL.scenes.length - 1; i >= 0; i--) {
    if (t >= TL.scenes[i].start - 0.05) return TL.scenes[i].id;
  }
  return TL.scenes[0]?.id;
};

const cuts = [];
for (const s of silences) {
  const dur = s.dur;
  const sc = sceneOf((s.start + s.end) / 2);
  let keep = dur;
  if (s.start < 0.05) keep = Math.min(dur, 0.12);
  else if (capTail.has(sc)) keep = Math.min(dur, 0.35);
  else if (protect.has(sc)) keep = Math.min(dur, Math.max(0.5, dur * 0.6));
  else keep = dur >= 0.9 ? 0.38 : dur >= 0.45 ? 0.28 : 0.2;
  const trimAmt = Math.max(0, dur - keep);
  if (trimAmt > 0.08) cuts.push({ cutStart: s.start + keep / 2, cutEnd: s.end - keep / 2, trimmed: trimAmt, sc });
}

const keeps = [];
let pos = 0;
for (const c of cuts) {
  if (c.cutStart > pos) keeps.push([pos, c.cutStart]);
  pos = c.cutEnd;
}
if (pos < ffProbeDur) keeps.push([pos, ffProbeDur]);

const trimFile = `aud/trim/${outName}.mp3`;
if (cuts.length === 0) {
  fs.copyFileSync(rawFile, trimFile);
} else {
  const fc =
    keeps.map(([a, b], i) => `[0:a]atrim=start=${a.toFixed(4)}:end=${b.toFixed(4)},asetpts=PTS-STARTPTS[a${i}]`).join(';') +
    `;${keeps.map((_, i) => `[a${i}]`).join('')}concat=n=${keeps.length}:v=0:a=1[out]`;
  execFileSync('ffmpeg', ['-y', '-i', rawFile, '-filter_complex', fc, '-map', '[out]', '-b:a', '192k', trimFile]);
}

const mapT = (t) => {
  let d = 0;
  for (const c of cuts) {
    if (t >= c.cutEnd) d += c.trimmed;
    else if (t > c.cutStart) d += t - c.cutStart;
  }
  return Math.max(0, +(t - d).toFixed(3));
};

const newDur = Number(
  execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', trimFile], {
    encoding: 'utf8',
  }).trim(),
);

const newTL = {
  ...TL,
  durationSec: +newDur.toFixed(3),
  trimmedFrom: +ffProbeDur.toFixed(3),
  cuts,
  scenes: TL.scenes.map((s) => ({ ...s, start: mapT(s.start) })),
  clips: TL.clips.map((c) => ({ ...c, clipStart: mapT(c.clipStart), clipEnd: c.clipEnd ? mapT(c.clipEnd) : undefined })),
  words: (TL.words || []).map((w) => ({ ...w, start: mapT(w.start), end: mapT(w.end) })),
};

const outTlPath = `timeline_${outName}_trim.json`;
fs.writeFileSync(outTlPath, JSON.stringify(newTL, null, 2));
console.log(`${outName}: ${ffProbeDur.toFixed(2)}s -> ${newDur.toFixed(2)}s (${cuts.length} cuts) -> ${trimFile}`);
