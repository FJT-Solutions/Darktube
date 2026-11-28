import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const W = 'C:/Users/natha/Documents/project/darktube/scripts/cuts-worker'
const B = 'C:/Users/natha/darktube-cuts/hf/batch'
const FFMPEG = process.env.FFMPEG_CMD || 'ffmpeg'

const cuts = ['X1', 'X2', 'X3']
let step = 0
const total = cuts.length * 2

for (const n of cuts) {
  const dir = join(B, n)
  // Remove stale HyperFrames transaction lock dirs if any
  for (const ent of readdirSync(dir)) {
    if (ent.includes('hf-transaction')) rmSync(join(dir, ent), { recursive: true, force: true })
  }
  console.log(`@@progress ${step}/${total}`)
  console.log(`=== [${n}] Renderizando legendas + composite v6 ===`)
  const out = join(dir, 'final_v6.mp4')
  const r = spawnSync('node', [join(W, 'hf-build.mjs'), join(dir, 'assets/raw.mp4'), dir, '--out', out], { stdio: 'inherit' })
  if (r.status !== 0 || !existsSync(out)) {
    console.error(`[${n}] falhou com exit ${r.status}`)
    process.exit(r.status || 1)
  }
  step += 1
  console.log(`@@progress ${step}/${total}`)
  console.log(`=== [${n}] Extraindo quadros + checando audio/video ===`)
  const sheet = join(dir, 'sheet_v6.png')
  spawnSync(FFMPEG, ['-y', '-i', out, '-vf', 'fps=1/5,scale=216:-1,tile=5x5', '-frames:v', '1', sheet], { stdio: 'inherit' })
  step += 1
  console.log(`@@progress ${step}/${total}`)
}
console.log('V6_ALL_DONE')
