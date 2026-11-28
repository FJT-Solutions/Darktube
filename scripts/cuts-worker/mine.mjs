#!/usr/bin/env node
// Mine top-performing short podcast cuts (pt-BR) via yt-dlp search: views, duration, title, opening lines.
// Usage: node mine.mjs <out.json> "query 1" "query 2" ...
import { spawnSync } from 'node:child_process'
import { writeFileSync, readFileSync, existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const [out, ...queries] = process.argv.slice(2)
const yt = (a, t = 120000) => spawnSync('python', ['-m', 'yt_dlp', '--js-runtimes', 'node', ...a], { encoding: 'utf8', timeout: t, maxBuffer: 1 << 26 })
const rows = new Map()
for (const q of queries) {
  const r = yt(['--flat-playlist', '--print', '%(id)s\t%(channel)s\t%(view_count)s\t%(duration)s\t%(title)s', `ytsearch40:${q}`])
  for (const l of r.stdout.split('\n')) {
    const [id, channel, v, d, title] = l.split('\t')
    if (!id || !title) continue
    const views = Number(v), dur = Number(d)
    if (views && dur >= 20 && dur <= 120) rows.set(id, { id, channel, views, dur, title, q })
  }
  console.error(`query "${q}": ${rows.size} candidatos`)
}
const top = [...rows.values()].sort((a, b) => b.views - a.views).slice(0, 25)
const tmp = mkdtempSync(join(tmpdir(), 'mine-'))
for (const t of top) {
  yt(['--skip-download', '--write-auto-subs', '--sub-langs', 'pt,pt-orig', '--sub-format', 'vtt', '-o', join(tmp, t.id), '--', `https://www.youtube.com/watch?v=${t.id}`], 60000)
  const f = readdirSync(tmp).find((x) => x.startsWith(t.id) && x.endsWith('.vtt'))
  if (f) {
    const txt = readFileSync(join(tmp, f), 'utf8').split('\n').filter((l) => l && !/-->|WEBVTT|Kind:|Language:/.test(l)).map((l) => l.replace(/<[^>]+>/g, '').trim())
    t.opening = [...new Set(txt)].slice(0, 4).join(' / ').slice(0, 260)
  }
  await new Promise((r) => setTimeout(r, 1500))
}
writeFileSync(out, JSON.stringify(top, null, 1))
console.log(JSON.stringify({ out, n: top.length }))
