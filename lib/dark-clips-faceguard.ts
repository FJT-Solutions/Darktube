import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFilePromise = promisify(execFile);

/**
 * DarkClips Face-Guard + burned-caption cut.
 *
 * Runs scripts/darkclips/clean_segments.py (OpenCV + YuNet, same detector as the cuts worker)
 * inside the Borda-Zero box and returns which seconds show a face and which rows carry captions
 * burned in by the original creator. Needs python with opencv-python-headless; when that is
 * missing the caller just skips this step.
 */

export interface CleanSegmentsReport {
  width: number;
  height: number;
  duration: number;
  box: { x: number; y: number; width: number; height: number };
  samples: number;
  faceSamples: number;
  faceIntervals: [number, number][];
  faceSeconds: number;
  keepIntervals: [number, number][];
  keepSeconds: number;
  captionBands: { y0: number; y1: number; coverage: number }[];
  suggestedBox: { x: number; y: number; width: number; height: number } | null;
}

const SCRIPT = path.join(process.cwd(), 'scripts', 'darkclips', 'clean_segments.py');

function pythonCandidates(): string[] {
  const fromEnv = process.env.DARKCLIPS_PYTHON;
  if (fromEnv) return [fromEnv];
  return process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python'];
}

export async function analyzeCleanSegments(
  videoPath: string,
  box?: { x: number; y: number; width: number; height: number } | null,
  fps = 4
): Promise<CleanSegmentsReport> {
  if (!fs.existsSync(SCRIPT)) throw new Error(`clean_segments.py não encontrado em ${SCRIPT}`);
  const outJson = path.join(path.dirname(videoPath), `${path.basename(videoPath).replace(/\.[^.]+$/, '')}_segments.json`);
  const args = ['-I', SCRIPT, videoPath, outJson, '--fps', String(fps)];
  if (box) args.push('--box', `${box.x},${box.y},${box.width},${box.height}`);

  let lastErr: any = null;
  for (const py of pythonCandidates()) {
    try {
      await execFilePromise(py, args, { timeout: 600000, maxBuffer: 16 * 1024 * 1024 });
      const report = JSON.parse(fs.readFileSync(outJson, 'utf-8')) as CleanSegmentsReport;
      try { fs.unlinkSync(outJson); } catch {}
      return report;
    } catch (err: any) {
      lastErr = err;
      if (err?.code !== 'ENOENT') break;
    }
  }
  throw new Error(`Face-Guard indisponível: ${lastErr?.stderr?.toString?.().trim().split('\n').pop() || lastErr?.message}`);
}

async function hasAudioStream(videoPath: string): Promise<boolean> {
  try {
    const { stdout } = await execFilePromise(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', videoPath],
      { timeout: 20000 }
    );
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
}

/** Keeps only the given time ranges (seconds), joined with hard cuts, re-encoding audio and video. */
export async function cutToKeepIntervals(
  inputPath: string,
  outputPath: string,
  intervals: [number, number][]
): Promise<string> {
  if (!intervals.length) throw new Error('Nenhum trecho para manter.');
  const audio = await hasAudioStream(inputPath);
  const parts: string[] = [];
  const labels: string[] = [];
  intervals.forEach(([s, e], i) => {
    parts.push(`[0:v]trim=start=${s.toFixed(3)}:end=${e.toFixed(3)},setpts=PTS-STARTPTS[v${i}]`);
    labels.push(`[v${i}]`);
    if (audio) {
      parts.push(`[0:a]atrim=start=${s.toFixed(3)}:end=${e.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`);
      labels.push(`[a${i}]`);
    }
  });
  const n = intervals.length;
  parts.push(`${labels.join('')}concat=n=${n}:v=1:a=${audio ? 1 : 0}[vout]${audio ? '[aout]' : ''}`);

  const args = [
    '-y', '-v', 'error',
    '-i', inputPath,
    '-filter_complex', parts.join(';'),
    '-map', '[vout]',
    ...(audio ? ['-map', '[aout]', '-c:a', 'aac', '-b:a', '192k'] : []),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    outputPath,
  ];
  await execFilePromise('ffmpeg', args, { timeout: 900000, maxBuffer: 16 * 1024 * 1024 });
  if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size < 1000) {
    throw new Error('FFmpeg não gerou o vídeo sem os trechos com rosto.');
  }
  return outputPath;
}
