#!/usr/bin/env node
// For the top shorts of qualified channels (active + ypp + comments): real duration, opening hook (first ~3s of speech) and structure.
// Usage: node mine3.mjs <canais.json> <out.json>
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const [inp, out] = process.argv.slice(2)
const yt = (a, t = 60000) => spawnSync('python', ['-X', 'utf8', '-m', 'yt_dlp', '--js-runtimes', 'node', ...a], { encoding: 'utf8', timeout: t, maxBuffer: 1 << 26, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
const good = JSON.parse(readFileSync(inp, 'utf8')).filter((c) => c.active && c.ypp && c.commentsActive)
const tmp = mkdtempSync(join(tmpdir(), 'mine3-'))
const rows = []
for (const c of good) {
  for (const [kind, list] of [['top', c.top], ['bottom', c.bottom]]) {
    for (const v of list) {
      const m = yt(['--skip-download', '--print', '%(duration)s', `https://www.youtube.com/watch?v=${v.id}`], 40000)
      const dur = Number((m.stdout || '').trim()) || null
      yt(['--skip-download', '--write-auto-subs', '--write-subs', '--sub-langs', 'pt.*,pt', '--sub-format', 'vtt', '-o', join(tmp, v.id), '--', `https://www.youtube.com/watch?v=${v.id}`])
      const f = readdirSync(tmp).find((x) => x.startsWith(v.id) && x.endsWith('.vtt'))
      let hook = null, words = null
      if (f) {
        const raw = readFileSync(join(tmp, f), 'utf8').split('\n').filter((l) => l && !/-->|WEBVTT|Kind:|Language:/.test(l)).map((l) => l.replace(/<[^>]+>/g, '').trim())
        const txt = [...new Set(raw)].join(' ')
        hook = txt.split(/\s+/).slice(0, 14).join(' ')
        words = txt.split(/\s+/).length
      }
      rows.push({ channel: c.name, kind, id: v.id, views: v.views, dur, wps: dur && words ? +(words / dur).toFixed(2) : null, title: v.title, hook })
      console.error(`${c.name} ${kind} ${v.views} ${dur}s`)
    }
  }
}
writeFileSync(out, JSON.stringify(rows, null, 1))
console.log(JSON.stringify({ out, n: rows.length }))
