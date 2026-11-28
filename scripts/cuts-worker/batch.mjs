#!/usr/bin/env node
// Cut + edit + QA one variation. Usage: node batch.mjs <name> <videoId> <start> <end>
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
const [name, id, s, e] = process.argv.slice(2)
const here = dirname(fileURLToPath(import.meta.url))
const base = join(homedir(), 'darktube-cuts', 'hf')
const B = join(base, 'batch', name)
mkdirSync(join(B, 'assets'), { recursive: true })
for (const f of ['AGENTS.md', 'CLAUDE.md', 'hyperframes.json', 'package.json', 'index.html']) copyFileSync(join(base, 'clip', f), join(B, f))
const step = (a) => { const r = spawnSync('node', a, { stdio: 'inherit' }); if (r.status) process.exit(r.status) }
step([join(here, 'worker.mjs'), 'cut', `https://www.youtube.com/watch?v=${id}`, s, e, '--out', join(B, 'assets', 'raw.mp4')])
step([join(here, 'hf-build.mjs'), join(B, 'assets', 'raw.mp4'), B])
step([join(here, 'qa.mjs'), join(B, 'final.mp4'), join(B, 'sheet.png')])
