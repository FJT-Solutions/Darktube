#!/usr/bin/env node
// Channel-level mining: discover channels via search, keep only ACTIVE ones (posted <=30d ago), rank by views, extract top-vs-rest patterns.
// Usage: node mine2.mjs <out.json> "query 1" "query 2" ...
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
const [out, ...queries] = process.argv.slice(2)
const yt = (a, t = 90000) => spawnSync('python', ['-X', 'utf8', '-m', 'yt_dlp', '--js-runtimes', 'node', ...a], { encoding: 'utf8', timeout: t, maxBuffer: 1 << 26, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
const channels = new Map()
for (const q of queries) {
  const r = yt(['--flat-playlist', '--print', '%(channel_id)s\t%(channel)s', `ytsearch50:${q}`])
  for (const l of (r.stdout || '').split('\n')) {
    const [cid, name] = l.split('\t')
    if (cid && cid !== 'NA' && !channels.has(cid)) channels.set(cid, { cid, name })
  }
  console.error(`busca "${q}": ${channels.size} canais`)
}
const daysAgo = (d) => (Date.now() - Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8))) / 864e5
const res = []
for (const c of channels.values()) {
  const r = yt(['--flat-playlist', '--playlist-end', '30', '--print', '%(id)s\t%(view_count)s\t%(duration)s\t%(title)s', `https://www.youtube.com/channel/${c.cid}/shorts`], 60000)
  const vids = (r.stdout || '').split('\n').map((l) => l.split('\t')).filter((x) => x[0] && x[1] && x[1] !== 'NA').map(([id, v, d, title]) => ({ id, views: +v, dur: +d, title }))
  if (vids.length < 8) { console.error(`skip ${c.name}: ${vids.length} shorts`); continue }
  // metadata of the 3 most recent shorts: date, followers, likes, comments (engagement + YPP proxy)
  const meta = vids.slice(0, 3).map((v) => {
    const j = yt(['--skip-download', '--print', '%(upload_date)s	%(channel_follower_count)s	%(like_count)s	%(comment_count)s	%(view_count)s', `https://www.youtube.com/watch?v=${v.id}`], 40000)
    const [d, f, l, cm, vw] = (j.stdout || '').trim().split('	')
    return { d, f: +f || 0, l: +l || 0, cm: +cm || 0, vw: +vw || 0 }
  })
  const last = meta[0]?.d || ''
  const subs = meta[0]?.f || 0
  const tv = meta.reduce((s, m) => s + m.vw, 0) || 1
  const commentRate = +(meta.reduce((s, m) => s + m.cm, 0) / tv * 1000).toFixed(2) // comments per 1k views
  const likeRate = +(meta.reduce((s, m) => s + m.l, 0) / tv * 100).toFixed(2) // likes per 100 views
  const age = /^\d{8}$/.test(last) ? Math.round(daysAgo(last)) : null
  // YPP proxy: >=1000 subs and ~10M shorts views in 90d, or recent 30 shorts averaging enough views to suggest qualification
  const ypp = subs >= 1000 && (vids.reduce((s, v) => s + v.views, 0) >= 100000)
  const sorted = [...vids].sort((a, b) => b.views - a.views)
  const avg = Math.round(vids.reduce((s, v) => s + v.views, 0) / vids.length)
  res.push({ ...c, shorts: vids.length, lastPostDaysAgo: age, active: age !== null && age <= 30, subs, ypp, commentRate, likeRate, commentsActive: commentRate >= 0.5, avgViews: avg, topViews: sorted[0].views, top: sorted.slice(0, 3), bottom: sorted.slice(-2) })
  console.error(`${c.name}: ${age}d, media ${avg}`)
}
res.sort((a, b) => b.avgViews - a.avgViews)
writeFileSync(out, JSON.stringify(res, null, 1))
console.log(JSON.stringify({ out, canais: res.length, ativos: res.filter((x) => x.active).length, bons: res.filter((x) => x.active && x.ypp && x.commentsActive).length }))
