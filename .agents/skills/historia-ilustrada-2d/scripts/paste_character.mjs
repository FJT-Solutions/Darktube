// Paste a chroma-cut character sprite into a plate by code (Flow gets heights wrong; code does not).
// node paste_character.mjs <plate> <sprite.png> <out.png> [--h 1000] [--cx 900] [--top 250] [--br 0.78] [--flip]
// --h sprite height in plate px, --cx horizontal centre, --top y of the sprite top (bottom is cropped by the frame),
// --br brightness grade to sit in the plate light, --flip mirrors (use it to turn the gaze toward who is talking).
import fs from 'fs';
import { createRequire } from 'module';
const require = createRequire('C:/Users/natha/Documents/project/darktube/package.json');
const sharp = require('sharp');
const [plate, sprite, out] = process.argv.slice(2);
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? Number(process.argv[i + 1]) : d; };
const FLIP = process.argv.includes('--flip');
const H = opt('h', 1000), CX = opt('cx', 900), TOP = opt('top', 250), BR = opt('br', 0.78);
const bg = await sharp(plate).png().toBuffer();
const { width: PW, height: PH } = await sharp(bg).metadata();
let buf = await sharp(sprite).resize({ height: H }).flop(FLIP).toBuffer();
const m = await sharp(buf).metadata();
let l = Math.round(CX - m.width / 2), cropL = 0, cropW = m.width;
if (l < 0) { cropL = -l; l = 0; cropW -= cropL; }
if (l + cropW > PW) cropW = PW - l;
const cropH = Math.min(m.height, PH - TOP);
buf = await sharp(buf).extract({ left: cropL, top: 0, width: cropW, height: cropH }).ensureAlpha().raw().toBuffer({ resolveWithObject: true }).then(async ({ data, info }) => {
  // erode the matte 2px + feather (drops the green fringe). Do it on raw pixels: sharp joinChannel loses the alpha.
  const w = info.width, h = info.height, n = w * h;
  let a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = data[i * 4 + 3];
  const pass = (src, f) => { const o = new Uint8Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let acc = f === 'min' ? 255 : 0, c = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue; const v = src[yy * w + xx]; if (f === 'min') acc = Math.min(acc, v); else { acc += v; c++; } } o[y * w + x] = f === 'min' ? acc : Math.round(acc / c); } return o; };
  a = pass(pass(pass(a, 'min'), 'min'), 'box');
  const rgb = await sharp(data, { raw: { width: w, height: h, channels: 4 } }).removeAlpha().modulate({ brightness: BR, saturation: 0.9 }).raw().toBuffer();
  const o4 = Buffer.alloc(n * 4); for (let i = 0; i < n; i++) { o4[i * 4] = rgb[i * 3]; o4[i * 4 + 1] = rgb[i * 3 + 1]; o4[i * 4 + 2] = rgb[i * 3 + 2]; o4[i * 4 + 3] = a[i]; }
  return sharp(o4, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
});
await sharp(bg).composite([{ input: buf, left: l, top: TOP }]).png().toFile(out);
console.log('ok', out, { l, TOP, cropW, cropH });
