// Generic part renderer for the illustrated 2D story (html_svg_3d_stage).
// Usage: node render_part.mjs parts/p7.json [version]
// Spec: { part, title, timeline, words, audioKey, names, ambient:[{k,vol}], shots: { s1: [shot, ...] } }
// shot: { plate, from:[u,v,z], to:[u,v,z], cut?: 'word' | seconds-from-scene-start, fog?, flash?,
//         overlays?: [{ url, at: 'word' | seconds }], sprites?: [stage layer], sfx?: [{ k, at, vol, loop }] }
// Camera focus (u,v) is the normalized plate point kept at the frame centre; z is the zoom (1 = whole plate).
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { createRequire } from 'module';
import { call } from './mcp.mjs';

const require = createRequire('C:/Users/natha/Documents/project/darktube/package.json');
const sharp = require('sharp');

const SPEC = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const N = SPEC.part;
const V = (process.argv[3] || SPEC.version || 'v1').trim();
const T0 = Date.now();
const RES_FILE = `out/p${N}_${V}_result.json`;
fs.mkdirSync('out', { recursive: true });
if (fs.existsSync(RES_FILE)) fs.unlinkSync(RES_FILE);

const BASE = 'https://darktube.fjt-solutions.com';
const ST = JSON.parse(fs.readFileSync('state.json', 'utf8'));
// plate/overlay refs: full URL, /api path, or '@path.in.state' (e.g. '@p8_14_plates.p8_mesa')
const ABS = (u) => {
  if (u.startsWith('@')) { let v = u.slice(1).split('.').reduce((o, k) => o?.[k], ST); if (v && typeof v === 'object') v = v.url; if (!v) throw new Error('state sem ' + u); u = v; }
  return u.startsWith('http') ? u : BASE + u;
};
const A = { ...JSON.parse(fs.readFileSync('aud/urls.json', 'utf8')), ...(fs.existsSync('aud/urls_extra.json') ? JSON.parse(fs.readFileSync('aud/urls_extra.json', 'utf8')) : {}) };
const OV = JSON.parse(fs.readFileSync('img/overlays.json', 'utf8'));
const TL = JSON.parse(fs.readFileSync(SPEC.timeline, 'utf8'));
const W0 = JSON.parse(fs.readFileSync(SPEC.words, 'utf8'));
// The server splits a spoken clock time ("vinte e três e cinquenta e oito") into "23 e 58": merge it into one
// caption token "23h58" (start of the first word, end of the last, trailing punctuation kept).
const NUM = { um: 1, uma: 1, dois: 2, duas: 2, 'três': 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50 };
const bare = (w) => w.toLowerCase().replace(/[.,!?;:…]+$/, '');
const W = [];
for (let i = 0; i < W0.length; i++) {
  const t = W0.slice(i, i + 7).map((x) => bare(x.palavra));
  if (t[0] === 'vinte' && t[1] === 'e' && NUM[t[2]] < 10 && t[3] === 'e' && NUM[t[4]] >= 20 && t[5] === 'e' && NUM[t[6]] < 10) {
    const last = W0[i + 6];
    const punct = (last.palavra.match(/[.,!?;:…]+$/) || [''])[0];
    W.push({ ...W0[i], palavra: `${20 + NUM[t[2]]}h${NUM[t[4]] + NUM[t[6]]}${punct}`, fim: last.fim });
    i += 6;
  } else W.push(W0[i]);
}
const AUDIO = A[SPEC.audioKey];
if (!AUDIO) throw new Error(`audio ${SPEC.audioKey} ausente em aud/urls.json`);

// focus(u,v,z) -> stage camera pan. panX/panY are output pixels at 1920x1080; positive pan moves the view
// towards the left/top of the plate. Clamped so the view never leaves the plate.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const focus = ([u, v, z]) => {
  const zz = Math.max(1, z);
  const uu = clamp(u, 0.5 / zz, 1 - 0.5 / zz), vv = clamp(v, 0.5 / zz, 1 - 0.5 / zz);
  return { zoom: zz, panX: Math.round((0.5 - uu) * 1920 * zz), panY: Math.round((0.5 - vv) * 1080 * zz) };
};
const camOf = (shot) => {
  const a = focus(shot.from), b = focus(shot.to || shot.from);
  const c = { zoomStart: a.zoom, zoomEnd: b.zoom, panX: a.panX, panXEnd: b.panX, panY: a.panY, panYEnd: b.panY };
  if (shot.flash) c.events = [{ type: 'flash', atSec: 0.05 }];
  if (shot.shake) c.events = [...(c.events || []), { type: 'shake', atSec: shot.shake }];
  return c;
};
// never z: 0 (the stage coerces 0 to 300)
const fog = (a) => ({ type: 'sprite', url: OV.fog, x: 0.5, xEnd: 0.38, y: 1, z: 100, height: 1, anchorY: 1, shadow: false, alpha: a });
const full = (url, extra = {}) => ({ type: 'sprite', url: ABS(url), x: 0.5, y: 1, height: 1, anchorY: 1, shadow: false, z: 400, ...extra });
const norm = (w) => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');

const sceneWords = (s, end) => (s.words?.length ? s.words : W).filter((x) => x.inicio >= s.start - 0.05 && x.inicio < end - 0.02);
const findWord = (list, w, after) => {
  const hit = list.find((x) => x.inicio >= after && norm(x.palavra).startsWith(norm(w)));
  if (!hit) throw new Error(`palavra "${w}" não encontrada depois de ${after.toFixed(2)}s`);
  return hit.inicio;
};

const NAME = SPEC.names || {};
// pass 1: absolute shot windows. Each shot after the first starts at its `cut` (word, or seconds from scene start).
const plan = [];
for (let i = 0; i < TL.scenes.length; i++) {
  const s = TL.scenes[i];
  const end = i + 1 < TL.scenes.length ? TL.scenes[i + 1].start : TL.durationSec;
  const shots = SPEC.shots[s.scene];
  if (!shots?.length) throw new Error(`sem shots para ${s.scene}`);
  const ws = sceneWords(s, end);
  let prev = s.start;
  shots.forEach((sh, k) => {
    const c = sh.cut;
    const t0 = k === 0 ? s.start : +(typeof c === 'number' ? s.start + c : findWord(ws, c, prev + 0.05) - 0.12).toFixed(3);
    if (k > 0) plan[plan.length - 1].t1 = t0;
    plan.push({ s, sh, k, n: shots.length, t0, t1: end });
    prev = t0;
  });
}
// pass 2: the server stretches any take shorter than 1.5 s (html-svg-templates.ts), which pushes every later cut
// out of sync with the voice. Borrow the missing time from the previous take (or the next), keeping the total.
const MIN = 1.55;
for (let j = 0; j < plan.length; j++) {
  const need = MIN - (plan[j].t1 - plan[j].t0);
  if (need <= 0) continue;
  if (j > 0 && plan[j - 1].t1 - plan[j - 1].t0 - need >= MIN) { plan[j].t0 = +(plan[j].t0 - need).toFixed(3); plan[j - 1].t1 = plan[j].t0; }
  else if (j + 1 < plan.length && plan[j + 1].t1 - plan[j + 1].t0 - need >= MIN) { plan[j].t1 = +(plan[j].t1 + need).toFixed(3); plan[j + 1].t0 = plan[j].t1; }
  else throw new Error(`take ${plan[j].s.scene} curto demais (${(plan[j].t1 - plan[j].t0).toFixed(2)}s) sem vizinho para ceder tempo`);
}
const scenes = [];
const samples = [];
const allWords = W;
for (const { s, sh, k, n, t0, t1 } of plan) {
  const dur = +(t1 - t0).toFixed(3);
  const inShot = allWords.filter((x) => x.inicio >= t0 - 0.02 && x.inicio < t1 - 0.02);
  const at = (x) => (typeof x === 'number' ? x : +(findWord(inShot, x, t0 - 0.02) - t0).toFixed(2));
  const layers = [];
  for (const o of sh.overlays || []) layers.push(full(o.url, { showAtSec: o.at === undefined ? 0 : at(o.at), hideAtSec: 999 }));
  for (const l of sh.sprites || []) layers.push(l);
  if (sh.fog !== 0) layers.push(fog(sh.fog ?? 0.1));
  const sfx = [
    ...(SPEC.ambient || []).filter((a) => !a.only || a.only.includes(s.scene)).map((a) => ({ url: A['sfx_' + a.k], atSec: 0, volume: a.vol, loop: true })),
    ...(sh.sfx || []).map((f) => ({ url: A['sfx_' + f.k], atSec: typeof f.at === 'string' ? at(f.at) : f.at || 0, volume: f.vol ?? 0.5, ...(f.loop ? { loop: true } : {}) })),
  ];
  for (const f of sfx) if (!f.url) throw new Error(`sfx ausente em ${s.scene}`);
  const tag = `${s.scene}${n > 1 ? String.fromCharCode(97 + k) : ''}`;
  scenes.push({
    title: `p${N}_${tag}`,
    durationSec: dur,
    space: 'bg',
    lockTiming: true,
    spokenLine: inShot.map((x) => x.palavra).join(' ') || undefined,
    speaker: s.who && s.who !== 'n' ? NAME[s.who] : undefined,
    bgUrl: ABS(sh.plate),
    camera: camOf(sh),
    sfx,
    layers,
  });
  samples.push([tag, +(t0 + dur * 0.6).toFixed(2)]);
}
const total = scenes.reduce((a, b) => a + b.durationSec, 0);
if (Math.abs(total - TL.durationSec) > 0.05) throw new Error(`soma dos takes ${total.toFixed(2)} != áudio ${TL.durationSec}`);
const bad = W.filter((w) => /[$€£%#*@&_=+<>|\\/]/.test(w.palavra));
if (bad.length) throw new Error('símbolos proibidos na legenda: ' + bad.map((w) => w.palavra).join(' '));

console.log(`render parte ${N} ${V}: ${scenes.length} takes, ${TL.durationSec}s`);
if (process.env.DRY) { fs.writeFileSync(`out/p${N}_${V}_scenes.json`, JSON.stringify(scenes, null, 1)); console.log('DRY ok'); process.exit(0); }

try {
  const r = await call('darktube_render_html_svg_video', {
    preset: 'html_svg_3d_stage',
    title: SPEC.title,
    aspect: '16:9',
    fps: 24,
    palette: ['#0B1020', '#22C55E', '#F97316'],
    scenes,
    isDraft: false,
    previewOnly: false,
    downloadLocal: false,
    fileName: `sinal_2358_parte${N}_${V}`,
    voiceProvider: 'external',
    audioPathOrUrl: AUDIO,
    scriptText: scenes.map((s) => s.spokenLine || '').filter(Boolean).join(' '),
    words: W,
  }, 40 * 60000);
  fs.writeFileSync(`out/p${N}_${V}.json`, r);
  const url = JSON.parse(r).videoUrl;
  if (!url) throw new Error('sem videoUrl: ' + r.slice(0, 400));

  const rawPath = `out/p${N}_${V}_raw.mp4`, cleanPath = `out/p${N}_${V}_sembarra.mp4`;
  fs.writeFileSync(rawPath, Buffer.from(await (await fetch(ABS(url))).arrayBuffer()));
  // the stage draws a ~17px progress bar on top: crop it away
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', rawPath, '-vf', 'crop=1890:1063:15:17,scale=1920:1080:flags=lanczos,setsar=1',
    '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', cleanPath]);
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', cleanPath], { encoding: 'utf8' }));

  const uploadName = `sinal_2358_parte${N}_${V}_${Date.now()}.mp4`;
  const fd = new FormData();
  fd.append('file', new Blob([fs.readFileSync(cleanPath)], { type: 'video/mp4' }), uploadName);
  fd.append('filename', uploadName);
  const up = await fetch(BASE + '/api/storage/upload', { method: 'POST', body: fd });
  if (!up.ok) throw new Error('upload falhou ' + up.status);
  const finalUrl = ABS((await up.json()).url);
  console.log(`P${N}_URL`, finalUrl);

  // contact sheet: one frame per take (60% into it), 4 columns
  const dir = `out/qa_p${N}_${V}`;
  fs.mkdirSync(dir, { recursive: true });
  const cols = 4, tw = 480, th = 270, rows = Math.ceil(samples.length / cols);
  const tiles = [];
  for (let i = 0; i < samples.length; i++) {
    const [lbl, t] = samples[i];
    const f = `${dir}/f_${i}.png`;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(t), '-i', cleanPath, '-frames:v', '1', f]);
    const txt = `${lbl} ${t}s`;
    const badge = Buffer.from(`<svg width="${tw}" height="${th}" xmlns="http://www.w3.org/2000/svg"><rect x="6" y="6" width="${txt.length * 10 + 16}" height="26" rx="4" fill="rgba(0,0,0,.75)"/><text x="14" y="25" fill="#FACC15" font-family="Arial" font-size="16" font-weight="bold">${txt}</text></svg>`);
    tiles.push({ input: await sharp(f).resize(tw, th).composite([{ input: badge }]).png().toBuffer(), left: (i % cols) * tw, top: Math.floor(i / cols) * th });
  }
  const qaPath = path.resolve(`out/p${N}_${V}_qa.png`);
  await sharp({ create: { width: cols * tw, height: rows * th, channels: 4, background: '#080a12' } }).composite(tiles).png().toFile(qaPath);
  const printMd = execFileSync('node', ['C:/Users/natha/Documents/project/Agentes de Desenvolvimento/Scripts/cockpit-print.js', '--copy', qaPath, '--caption', `Trem Parte ${N} ${V}`], { encoding: 'utf8' }).trim();
  fs.writeFileSync(RES_FILE, JSON.stringify({ status: 'done', part: N, version: V, durationMs: Date.now() - T0, finalUrl, rawUrl: url, cleanPath, probe, qaPath, printMd, takes: samples.length }, null, 2));
  console.log(printMd);
  console.log('FIM parte', N, V);
} catch (err) {
  fs.writeFileSync(RES_FILE, JSON.stringify({ status: 'error', error: String(err?.stack || err) }, null, 2));
  throw err;
}
