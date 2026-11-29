/**
 * Normalized 1920x1080 30fps concatenator for episodic rendered MP4 parts.
 * Usage example:
 *   node merge_parts.mjs --config parts.json --out final.mp4
 * where parts.json is [{ "path": "p1.mp4", "cropTopBar": true }, ...]
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--') && argv[i + 1]) {
      args[argv[i].slice(2)] = argv[i + 1];
      i++;
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const outPath = args.out || 'merged_final.mp4';
const configPath = args.config;
if (!configPath) {
  console.error('Usage: node merge_parts.mjs --config parts.json [--out merged_final.mp4]');
  process.exit(1);
}

const parts = JSON.parse(fs.readFileSync(configPath, 'utf8'));
if (!Array.isArray(parts) || parts.length === 0) throw new Error('Config must be a non-empty array');

const ffArgs = [];
const fc = [];
for (let i = 0; i < parts.length; i++) {
  const p = parts[i];
  if (!fs.existsSync(p.path)) throw new Error(`Missing part file: ${p.path}`);
  ffArgs.push('-i', p.path);
  const cropPrefix = p.cropTopBar ? 'crop=1890:1063:15:17,' : '';
  fc.push(`[${i}:v]${cropPrefix}scale=1920:1080:flags=lanczos,setsar=1,fps=30,format=yuv420p[v${i}]`);
  fc.push(`[${i}:a]aresample=44100:async=1,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`);
}

const inputs = parts.map((_, i) => `[v${i}][a${i}]`).join('');
fc.push(`${inputs}concat=n=${parts.length}:v=1:a=1[vout][aout]`);

execFileSync(
  'ffmpeg',
  [
    '-y',
    ...ffArgs,
    '-filter_complex',
    fc.join(';'),
    '-map',
    '[vout]',
    '-map',
    '[aout]',
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-movflags',
    '+faststart',
    outPath,
  ],
  { stdio: 'inherit' },
);

const dur = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', outPath], {
  encoding: 'utf8',
}).trim();
console.log(`Merged ${parts.length} parts -> ${outPath} (${dur}s)`);
