// Copies the Toon 3D engine (Cockpit Stage) into public/toon3d so DarkTube serves and renders it on its own.
// Usage: node scripts/sync-toon3d-engine.mjs [path/to/stage.html]
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = process.argv[2] || path.resolve(root, '..', 'Agentes de Desenvolvimento', 'cockpit', 'stage.html');
const threeSrc = path.join(path.dirname(src), 'data', 'stage_assets', 'three.min.js');
const outDir = path.join(root, 'public', 'toon3d');
fs.mkdirSync(path.join(outDir, 'assets'), { recursive: true });

let html = fs.readFileSync(src, 'utf8');
// keep only the relative three.js loader (public/toon3d/assets); drop the Cockpit proxy/CDN fallback chain
html = html.replace(/(<script src="assets\/three\.min\.js"><\/script>)[\s\S]*?cdnjs[^<]*<\\\/script>'\);\s*}\s*<\/script>/, '$1');
if (!html.includes('<script src="assets/three.min.js"></script>')) throw new Error('three.js loader not found in stage.html');
const bridge = fs.readFileSync(path.join(root, 'scripts', 'toon3d-embed-bridge.js'), 'utf8');
html = html.replace('</body>', '<script id="toon3d-embed">\n' + bridge + '\n</script>\n</body>');

fs.writeFileSync(path.join(outDir, 'engine.html'), html);
fs.copyFileSync(threeSrc, path.join(outDir, 'assets', 'three.min.js'));
console.log('toon3d engine synced:', path.join(outDir, 'engine.html'), Math.round(html.length / 1024) + ' KB');
