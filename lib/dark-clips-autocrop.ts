import fs from 'fs';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFilePromise = promisify(execFile);

/**
 * DarkClips "Borda-Zero": finds the real camera area of a reposted clip and drops
 * everything around it (white/black pillarbox and letterbox, static header/footer
 * cards with the original creator's name, burned plain-background text bands).
 *
 * Port of Scripts/darkclips_auto_engine.py (detect_clean_camera_box) from the vault.
 * Works on raw grayscale frames read straight from FFmpeg, so it needs no extra deps.
 */

export interface CleanBox {
  x: number;
  y: number;
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  /** false when the whole frame is already camera footage (nothing to cut). */
  trimmed: boolean;
}

export interface VideoProbe {
  width: number;
  height: number;
  duration: number;
}

export async function probeVideo(videoPath: string): Promise<VideoProbe> {
  const { stdout } = await execFilePromise(
    'ffprobe',
    [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height,duration:format=duration',
      '-of', 'json',
      videoPath,
    ],
    { timeout: 20000 }
  );
  const data = JSON.parse(stdout || '{}');
  const stream = data.streams?.[0] || {};
  const width = Number(stream.width) || 0;
  const height = Number(stream.height) || 0;
  const duration = Number(stream.duration) || Number(data.format?.duration) || 0;
  if (!width || !height) throw new Error(`ffprobe não leu as dimensões de ${videoPath}`);
  return { width, height, duration };
}

async function grabGrayFrame(videoPath: string, t: number, w: number, h: number): Promise<Uint8Array | null> {
  try {
    const { stdout } = await execFilePromise(
      'ffmpeg',
      ['-v', 'error', '-ss', t.toFixed(2), '-i', videoPath, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
      { timeout: 30000, encoding: 'buffer', maxBuffer: w * h + 1024 * 1024 }
    );
    const buf = stdout as unknown as Buffer;
    if (!buf || buf.length < w * h) return null;
    return new Uint8Array(buf.buffer, buf.byteOffset, w * h);
  } catch {
    return null;
  }
}

function medianOf(values: Float32Array | number[]): number {
  const arr = Float32Array.from(values).sort();
  const n = arr.length;
  if (!n) return 0;
  const mid = n >> 1;
  return n % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

/** numpy-style percentile with linear interpolation. */
function percentileOf(values: Float32Array, p: number): number {
  const arr = Float32Array.from(values).sort();
  const n = arr.length;
  if (!n) return 0;
  const pos = (p / 100) * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(n - 1, lo + 1);
  return arr[lo] + (arr[hi] - arr[lo]) * (pos - lo);
}

function meanStd(values: Float32Array): { mean: number; std: number } {
  const n = values.length;
  if (!n) return { mean: 0, std: 0 };
  let sum = 0;
  for (let i = 0; i < n; i++) sum += values[i];
  const mean = sum / n;
  let sq = 0;
  for (let i = 0; i < n; i++) sq += (values[i] - mean) ** 2;
  return { mean, std: Math.sqrt(sq / n) };
}

function fracAbove(values: Float32Array, thr: number): number {
  let c = 0;
  for (let i = 0; i < values.length; i++) if (values[i] > thr) c++;
  return values.length ? c / values.length : 0;
}

function fracBelow(values: Float32Array, thr: number): number {
  let c = 0;
  for (let i = 0; i < values.length; i++) if (values[i] < thr) c++;
  return values.length ? c / values.length : 0;
}

function fracNear(values: Float32Array, center: number, tol: number): number {
  let c = 0;
  for (let i = 0; i < values.length; i++) if (Math.abs(values[i] - center) < tol) c++;
  return values.length ? c / values.length : 0;
}

function longestTrueRun(mask: boolean[]): [number, number] {
  let bestStart = 0, bestLen = 0, curStart = 0, curLen = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) {
      if (curLen === 0) curStart = i;
      curLen++;
      if (curLen > bestLen) { bestStart = curStart; bestLen = curLen; }
    } else {
      curLen = 0;
    }
  }
  return [bestStart, bestStart + bestLen - 1];
}

/** 1D morphological close (dilate then erode) with a centered window, like cv2 with a (7,1) kernel. */
function closeMask(mask: boolean[], radius = 3): boolean[] {
  const n = mask.length;
  const dil = mask.map((_, i) => {
    for (let j = Math.max(0, i - radius); j <= Math.min(n - 1, i + radius); j++) if (mask[j]) return true;
    return false;
  });
  return dil.map((_, i) => {
    for (let j = Math.max(0, i - radius); j <= Math.min(n - 1, i + radius); j++) if (!dil[j]) return false;
    return true;
  });
}

export async function detectCleanCameraBox(videoPath: string, numFrames = 5): Promise<CleanBox> {
  const { width: w, height: h, duration } = await probeVideo(videoPath);
  const dur = duration || 10;

  const t0 = Math.max(dur * 0.12, 0.3);
  const t1 = Math.max(dur * 0.85, 0.5);
  const frames: Uint8Array[] = [];
  for (let i = 0; i < numFrames; i++) {
    const t = numFrames === 1 ? t0 : t0 + ((t1 - t0) * i) / (numFrames - 1);
    const fr = await grabGrayFrame(videoPath, Math.min(t, Math.max(dur - 0.1, 0)), w, h);
    if (fr) frames.push(fr);
  }
  if (!frames.length) throw new Error(`Não foi possível extrair frames de ${videoPath}`);

  const N = frames.length;
  const px = w * h;
  const med = new Float32Array(px);
  const td = new Float32Array(px);
  const tmp = new Float32Array(N);
  for (let p = 0; p < px; p++) {
    // In-place insertion sort of N (~5) samples: avoids one allocation per pixel.
    for (let k = 0; k < N; k++) {
      const v = frames[k][p];
      let j = k - 1;
      while (j >= 0 && tmp[j] > v) { tmp[j + 1] = tmp[j]; j--; }
      tmp[j + 1] = v;
    }
    med[p] = N % 2 ? tmp[N >> 1] : (tmp[(N >> 1) - 1] + tmp[N >> 1]) / 2;
    if (N >= 2) {
      let s = 0;
      for (let k = 0; k < N - 1; k++) s += Math.abs(frames[k + 1][p] - frames[k][p]);
      td[p] = s / (N - 1);
    } else {
      td[p] = 10;
    }
  }

  const rowSlice = (arr: Float32Array, y: number, xa: number, xb: number) => arr.subarray(y * w + xa, y * w + xb);
  const colSlice = (arr: Float32Array, x: number, ya: number, yb: number) => {
    const out = new Float32Array(Math.max(0, yb - ya));
    for (let y = ya; y < yb; y++) out[y - ya] = arr[y * w + x];
    return out;
  };

  // Rows: probe the central band (12%..88%) so side borders don't skew the stats.
  const xl = Math.floor(w * 0.12);
  const xr = Math.floor(w * 0.88);
  const rowIsCamera: boolean[] = [];
  for (let y = 0; y < h; y++) {
    const sub = rowSlice(med, y, xl, xr);
    const subTd = rowSlice(td, y, xl, xr);
    const tdMean = meanStd(subTd).mean;
    const tdP90 = percentileOf(subTd, 90);
    const whiteFrac = fracAbove(sub, 235);
    const blackFrac = fracBelow(sub, 16);
    const uniformFrac = fracNear(sub, medianOf(sub), 4.5);
    const std = meanStd(sub).std;

    const isWhiteHeader = whiteFrac > 0.62 && tdMean < 4.5;
    const isPureWhite = whiteFrac > 0.88;
    const isBlackHeader = blackFrac > 0.65 && tdMean < 3.0;
    const isPureBlack = blackFrac > 0.9 && std < 12;
    const isStaticSolid = uniformFrac > 0.88 && tdP90 < 3.5 && std < 14;
    rowIsCamera.push(!(isWhiteHeader || isPureWhite || isBlackHeader || isPureBlack || isStaticSolid));
  }

  let [y1, y2] = longestTrueRun(closeMask(rowIsCamera));
  if (y2 - y1 < Math.floor(h * 0.25)) { y1 = 0; y2 = h - 1; }

  // Columns: only inside the camera rows, trimming 8% top/bottom.
  const yIt = y1 + Math.floor((y2 - y1) * 0.08);
  const yIb = y2 - Math.floor((y2 - y1) * 0.08);
  const colIsCamera: boolean[] = [];
  for (let x = 0; x < w; x++) {
    const csub = colSlice(med, x, yIt, yIb);
    const ctdMean = meanStd(colSlice(td, x, yIt, yIb)).mean;
    const cwhite = fracAbove(csub, 232);
    const cblack = fracBelow(csub, 16);
    const cuni = fracNear(csub, medianOf(csub), 4.5);
    const cstd = meanStd(csub).std;

    const isWhiteSide = cwhite > 0.72 && ctdMean < 4.0;
    const isBlackSide = cblack > 0.78 && ctdMean < 3.0;
    const isSolidSide = cuni > 0.92 && ctdMean < 2.0 && cstd < 10;
    colIsCamera.push(!(isWhiteSide || isBlackSide || isSolidSide));
  }

  let [x1, x2] = longestTrueRun(colIsCamera);
  if (x2 - x1 < Math.floor(w * 0.35)) { x1 = 0; x2 = w - 1; }

  // Pixel-exact refinement on the 4 edges (anti-aliasing rows of the white card).
  const rowIsBorder = (y: number) => {
    const { mean, std } = meanStd(rowSlice(med, y, x1 + 10, x2 - 10));
    const white = fracAbove(rowSlice(med, y, x1 + 10, x2 - 10), 230);
    return white > 0.55 || (mean > 232 && std < 25) || (mean < 14 && std < 12);
  };
  const colIsBorder = (x: number) => {
    const col = colSlice(med, x, y1 + 10, y2 - 10);
    const { mean, std } = meanStd(col);
    return fracAbove(col, 225) > 0.6 || (mean > 225 && std < 35) || (mean < 14 && std < 12);
  };
  while (y1 < y2 - 100 && rowIsBorder(y1)) y1++;
  while (y2 > y1 + 100 && rowIsBorder(y2)) y2--;
  while (x1 < x2 - 100 && colIsBorder(x1)) x1++;
  while (x2 > x1 + 100 && colIsBorder(x2)) x2--;

  // 3px safety margin inward wherever we cut.
  if (x1 > 0) x1 += 3;
  if (x2 < w - 1) x2 -= 3;
  if (y1 > 0) y1 += 3;
  if (y2 < h - 1) y2 -= 3;

  const width = (x2 - x1 + 1) & ~1;
  const height = (y2 - y1 + 1) & ~1;

  return {
    x: x1,
    y: y1,
    width,
    height,
    sourceWidth: w,
    sourceHeight: h,
    trimmed: x1 > 0 || y1 > 0 || width < w - 1 || height < h - 1,
  };
}

/** Cuts the video down to the clean camera box (re-encodes video, keeps audio). */
export async function cropToCleanBox(inputPath: string, outputPath: string, box: CleanBox): Promise<string> {
  await execFilePromise(
    'ffmpeg',
    [
      '-y', '-v', 'error',
      '-i', inputPath,
      '-vf', `crop=${box.width}:${box.height}:${box.x}:${box.y}`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
      '-c:a', 'copy',
      '-movflags', '+faststart',
      outputPath,
    ],
    { timeout: 600000, maxBuffer: 16 * 1024 * 1024 }
  );
  if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size < 1000) {
    throw new Error('FFmpeg não gerou o vídeo recortado.');
  }
  return outputPath;
}
