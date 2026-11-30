#!/usr/bin/env node
// Delivery gate: blocks the hand-off when a part is missing captions, voice, SFX or visual proof.
// Usage: node scripts/final_check.mjs --spec parts/p1.json --video out/p1_final.mp4 [--vertical] [--min 61]
// Exit code 1 = blocked. It checks files and streams, NOT picture content: the contact-sheet review stays manual.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const get = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const specPath = get('spec');
const video = get('video');
const vertical = args.includes('--vertical');
const minSec = Number(get('min', vertical ? 61 : 30));
if (!specPath || !video) { console.error('uso: --spec parts/pN.json --video arquivo.mp4 [--vertical] [--min seg]'); process.exit(2); }

const fails = [];
const warns = [];
const ok = [];
const need = (cond, okMsg, failMsg) => (cond ? ok.push(okMsg) : fails.push(failMsg));

const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
const dir = path.dirname(path.resolve(specPath));
const rel = (p) => (p ? path.resolve(dir, p) : null);

// 1. captions: exact words file must exist and be non-empty
// Two spec shapes: parts/pN.json (words is a file path) or the resolved render payload (words inline, scenes[]).
const resolved = Array.isArray(spec.scenes);
let words = [];
if (Array.isArray(spec.words)) {
  words = spec.words;
} else if (typeof spec.words === 'string') {
  const wordsFile = rel(spec.words);
  if (wordsFile && fs.existsSync(wordsFile)) {
    const j = JSON.parse(fs.readFileSync(wordsFile, 'utf8'));
    words = Array.isArray(j) ? j : (j.words || []);
  }
}
need(words.length > 0, `legenda: ${words.length} palavras`, 'legenda: arquivo de palavras ausente ou vazio');
const banned = /[$€£%#*@&_=+<>|\\/]/;
const badTok = words.filter((w) => banned.test(String(w.palavra ?? w.word ?? w.text ?? w)));
need(badTok.length === 0, 'legenda: sem símbolos proibidos', `legenda: ${badTok.length} token(s) com símbolo proibido`);

// 2. voice: audio key + timeline
if (resolved) {
  need(Boolean(spec.audioPathOrUrl), 'voz: audioPathOrUrl definido', 'voz: audioPathOrUrl ausente no spec');
} else {
  need(Boolean(spec.audioKey), `voz: audioKey ${spec.audioKey}`, 'voz: audioKey ausente no spec');
  const tl = typeof spec.timeline === 'string' ? rel(spec.timeline) : null;
  need(tl && fs.existsSync(tl), 'voz: timeline existe', 'voz: timeline ausente');
}

// 3. SFX / ambience: at least one source
const shots = spec.shots || {};
const shotSfx = resolved ? 0 : Object.values(shots).flat().reduce((n, s) => n + ((s && s.sfx) ? s.sfx.length : 0), 0);
const ambient = (spec.ambient || []).length;
if (resolved) warns.push('SFX: o spec resolvido não traz SFX (mixados no áudio); confirme ouvindo o mix e a faixa de áudio abaixo');
else need(shotSfx + ambient > 0, `SFX: ${shotSfx} em takes + ${ambient} ambiente`, 'SFX: nenhum efeito nem ambiente no spec');
for (const [id, list] of Object.entries(shots)) {
  for (const s of list || []) {
    for (const f of s.sfx || []) {
      if (f.loop !== true && /step|passo|rain|chuva|clock|motor/i.test(f.k || '')) {
        warns.push(`SFX: ${id}/${f.k} sem loop true (passos, chuva e relógio devem repetir)`);
      }
    }
  }
}

// 4. "what is said appears": every term in spec.mentions must map to an existing shot
for (const [term, shotId] of Object.entries(spec.mentions || {})) {
  need(Array.isArray(shots[shotId]) && shots[shotId].length > 0,
    `fala→imagem: "${term}" no take ${shotId}`,
    `fala→imagem: "${term}" aponta para o take ${shotId}, que não existe no spec`);
}
// Resolved payload: every proper name spoken in a scene should appear in that scene's staging text.
if (resolved) {
  for (const sc of spec.scenes) {
    const names = [...new Set((sc.spokenLine || '').match(/(?<=[a-zà-ú,;] )[A-ZÀ-Ú][a-zà-ú]{2,}/g) || [])];
    const miss = names.filter((n) => !(sc.staging || '').toLowerCase().includes(n.toLowerCase()));
    if (miss.length) warns.push(`fala→imagem: take ${sc.title} cita ${miss.join(', ')} mas a descrição da cena não mostra; confira na prancha`);
  }
} else if (!spec.mentions) warns.push('fala→imagem: spec sem "mentions"; liste cada nome/objeto citado na fala e o take onde aparece');

// 5. file probe: streams, duration, resolution
const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', video], { encoding: 'utf8' });
if (probe.status !== 0) {
  fails.push('vídeo: ffprobe não leu o arquivo');
} else {
  const info = JSON.parse(probe.stdout);
  const v = info.streams.find((s) => s.codec_type === 'video');
  const a = info.streams.find((s) => s.codec_type === 'audio');
  const dur = Number(info.format.duration);
  need(Boolean(v), `vídeo: ${v?.width}x${v?.height}`, 'vídeo: sem faixa de imagem');
  need(Boolean(a), 'áudio: faixa presente', 'áudio: vídeo sem faixa de áudio');
  need(dur >= minSec, `duração: ${dur.toFixed(1)} s (mínimo ${minSec})`, `duração: ${dur.toFixed(1)} s, abaixo do mínimo ${minSec}`);
  if (a) {
    const vol = spawnSync('ffmpeg', ['-v', 'info', '-i', video, '-af', 'volumedetect', '-vn', '-f', 'null', '-'], { encoding: 'utf8' });
    const m = /mean_volume:\s*(-?[\d.]+)/.exec(vol.stderr || '');
    if (m) need(Number(m[1]) > -50, `áudio: volume médio ${m[1]} dB`, `áudio: volume médio ${m[1]} dB, praticamente mudo`);
  }
}

console.log(ok.map((s) => `  ok    ${s}`).join('\n'));
console.log(warns.map((s) => `  aviso ${s}`).join('\n'));
console.log(fails.map((s) => `  FALHA ${s}`).join('\n'));
console.log(fails.length ? '\nENTREGA BLOQUEADA' : '\nChecagem de arquivos passou. Falta a prancha de contato e a conferência visual.');
process.exit(fails.length ? 1 : 0);
