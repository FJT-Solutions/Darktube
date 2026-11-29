// Rain overlay over exterior shots only. Direction follows the rain already drawn in the plate.
// node rain_overlay.mjs --in v.mp4 --out v_rain.mp4 --scenes "0-21.9,49.8-63.2" --tilt -0.2
//   --width/--alpha come from measure_rain.py on the plate (default 3.2 / 0.85 only if not measured).
//   --tilt 0 = vertical rain; negative = leans left; positive = leans right. Use --tilt none to skip.
import { execFileSync } from 'child_process';
import { mkdirSync } from 'fs';
const a = Object.fromEntries(process.argv.slice(2).reduce((r, v, i, s) => (v.startsWith('--') ? [...r, [v.slice(2), s[i + 1]]] : r), []));
if (!a.in || !a.out || !a.scenes || a.tilt === undefined) throw new Error('uso: --in --out --scenes "0-21.9,49.8-63.2" --tilt <dx/dy|none>');
if (a.tilt === 'none') { console.log('sem chuva na imagem: nada a fazer'); process.exit(0); }
const dir = new URL('.', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const tmp = `${a.out}.tiles`; mkdirSync(tmp, { recursive: true });
execFileSync('python', [`${dir}rain_tiles.py`, tmp, a.tilt, a.width ?? '3.2', a.alpha ?? '0.85'], { stdio: 'inherit' });
const EN = a.scenes.split(',').map((s) => { const [x, y] = s.split('-'); return `between(t,${x},${y})`; }).join('+');
const L = (i, sp, k) => `[${i}]format=gbrp,scroll=vertical=-${sp},lutrgb=r=val*${k}:g=val*${k}:b=val*${Math.min(1, k + 0.1)}[l${i}]`;
const fc = `${L(1, 0.022, 1)};${L(2, 0.016, 0.9)};${L(3, 0.01, 0.8)};[l1][l2]blend=all_mode=screen[x];[x][l3]blend=all_mode=screen[r];[0]format=gbrp[v];[v][r]blend=all_mode=screen:shortest=1:enable='${EN}',format=yuv420p[o]`;
execFileSync('ffmpeg', ['-y', '-v', 'error', '-stats', '-i', a.in,
  ...['near', 'mid', 'far'].flatMap((n) => ['-loop', '1', '-framerate', '30', '-i', `${tmp}/rain_${n}.png`]),
  '-filter_complex', fc, '-map', '[o]', '-map', '0:a', '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-c:a', 'copy', '-movflags', '+faststart', '-shortest', a.out], { stdio: 'inherit' });
console.log(`chuva pronta: ${a.out}`);
