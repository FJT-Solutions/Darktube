// Full film: merge/p1..p6 (approved) + out/pN_<ver>_sembarra.mp4 for parts 7..14.
// node merge_all.mjs 7=v2 8=v1 9=v1 ...   (P1-P4 still carry the top bar and get cropped here; the rest are clean)
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { createRequire } from 'module';
const require = createRequire('C:/Users/natha/Documents/project/darktube/package.json');
const sharp = require('sharp');
const BASE = 'https://darktube.fjt-solutions.com';
const RES = 'out/merge_all_result.json';
if (fs.existsSync(RES)) fs.unlinkSync(RES);
const vers = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const files = [1, 2, 3, 4, 5, 6].map((n) => `merge/p${n}.mp4`);
for (let n = 7; n <= 14; n++) files.push(`out/p${n}_${vers[n] || 'v1'}_sembarra.mp4`);
for (const f of files) if (!fs.existsSync(f)) throw new Error('falta ' + f);
const dur = (f) => +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).trim();
const durs = files.map(dur);
const args = [];
files.forEach((f) => args.push('-i', f));
const fc = files.map((_, i) => `[${i}:v]${i < 4 ? 'crop=1890:1063:15:17,' : ''}scale=1920:1080:flags=lanczos,setsar=1,fps=30,format=yuv420p[v${i}];[${i}:a]aresample=44100,aformat=channel_layouts=stereo[a${i}]`).join(';')
  + ';' + files.map((_, i) => `[v${i}][a${i}]`).join('') + `concat=n=${files.length}:v=1:a=1[v][a]`;
const out = 'merge/sinal_2358_completo.mp4';
try {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args, '-filter_complex', fc, '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-crf', '19', '-preset', 'medium', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out], { stdio: 'inherit' });
  const total = dur(out);
  const name = `sinal_2358_completo_${Date.now()}.mp4`;
  const fd = new FormData();
  fd.append('file', new Blob([fs.readFileSync(out)], { type: 'video/mp4' }), name);
  fd.append('filename', name);
  const up = await fetch(BASE + '/api/storage/upload', { method: 'POST', body: fd });
  if (!up.ok) throw new Error('upload ' + up.status);
  const u = (await up.json()).url;
  const finalUrl = u.startsWith('http') ? u : BASE + u;
  // one frame from the middle of each part (14 tiles)
  const tiles = [];
  let acc = 0;
  for (let i = 0; i < files.length; i++) {
    const t = acc + durs[i] * 0.5; acc += durs[i];
    const f = `out/merge_all_f${i}.png`;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', t.toFixed(2), '-i', out, '-frames:v', '1', '-vf', 'scale=480:270', f]);
    const badge = Buffer.from(`<svg width="480" height="270" xmlns="http://www.w3.org/2000/svg"><rect x="6" y="6" width="150" height="26" rx="4" fill="rgba(0,0,0,.75)"/><text x="14" y="25" fill="#FACC15" font-family="Arial" font-size="16" font-weight="bold">P${i + 1} ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}</text></svg>`);
    tiles.push({ input: await sharp(f).composite([{ input: badge }]).png().toBuffer(), left: (i % 4) * 480, top: Math.floor(i / 4) * 270 });
  }
  const qa = path.resolve('out/merge_all_qa.png');
  await sharp({ create: { width: 1920, height: 1080, channels: 3, background: '#080a12' } }).composite(tiles).png().toFile(qa);
  const printMd = execFileSync('node', ['C:/Users/natha/Documents/project/Agentes de Desenvolvimento/Scripts/cockpit-print.js', '--copy', qa, '--caption', 'O Sinal das 23h58 completo'], { encoding: 'utf8' }).trim();
  fs.writeFileSync(RES, JSON.stringify({ status: 'done', finalUrl, totalSec: total, parts: files.map((f, i) => ({ f, sec: durs[i] })), printMd }, null, 2));
  console.log('COMPLETO', finalUrl, total.toFixed(1) + 's');
  console.log(printMd);
} catch (e) {
  fs.writeFileSync(RES, JSON.stringify({ status: 'error', error: String(e?.stack || e) }, null, 2));
  throw e;
}
