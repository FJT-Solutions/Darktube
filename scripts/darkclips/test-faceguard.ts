/**
 * Local check of Borda-Zero + Face-Guard + burned-caption trim, without Remotion or upload.
 * Usage: npx tsx scripts/darkclips/test-faceguard.ts <video.mp4> [outDir]
 */
import fs from 'fs';
import path from 'path';
import { detectCleanCameraBox, cropToCleanBox } from '../../lib/dark-clips-autocrop';
import { analyzeCleanSegments, cutToKeepIntervals } from '../../lib/dark-clips-faceguard';

async function main() {
  const [input, outDirArg] = process.argv.slice(2);
  if (!input) throw new Error('uso: test-faceguard.ts <video.mp4> [outDir]');
  const outDir = outDirArg || path.join(process.cwd(), 'tmp', 'faceguard_test');
  fs.mkdirSync(outDir, { recursive: true });
  const stem = path.basename(input).replace(/\.[^.]+$/, '');

  let box = await detectCleanCameraBox(input);
  console.log('Borda-Zero:', box);
  const report = await analyzeCleanSegments(input, box);
  console.log('Rostos:', report.faceIntervals, '| mantém', report.keepSeconds, 's de', report.duration);
  console.log('Legenda queimada:', report.captionBands, '| caixa sugerida:', report.suggestedBox);
  if (report.suggestedBox) box = { ...box, ...report.suggestedBox, trimmed: true };

  let current = input;
  if (box.trimmed) current = await cropToCleanBox(current, path.join(outDir, `${stem}_bordazero.mp4`), box);
  if (report.faceIntervals.length && report.keepSeconds >= Math.max(3, report.duration * 0.3)) {
    current = await cutToKeepIntervals(current, path.join(outDir, `${stem}_faceless.mp4`), report.keepIntervals);
  }
  console.log('Saída:', current);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
