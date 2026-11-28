#!/usr/bin/env node
// DarkTube cuts worker: runs on the user's PC (residential IP, no proxy).
// Downloads YouTube transcripts and raw segments with yt-dlp, and keeps a registry of
// already-used ranges so the same part of a video is never cut twice.
//
// CLI:   node worker.mjs transcript <url> [lang]
//        node worker.mjs cut <url> <start> <end> [--out file.mp4]
//        node worker.mjs check <url> <start> <end>
//        node worker.mjs serve            (needs CUTS_WORKER_TOKEN)
// Env:   CUTS_DIR (default ~/darktube-cuts), YTDLP_CMD (default "python -m yt_dlp"),
//        CUTS_PORT (default 8787), CUTS_MAX_OVERLAP (default 0.25)
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, basename } from 'node:path'
import { randomUUID, timingSafeEqual } from 'node:crypto'

const DIR = process.env.CUTS_DIR || join(homedir(), 'darktube-cuts')
const YTDLP = (process.env.YTDLP_CMD || 'python -m yt_dlp').split(' ')
const MAX_OVERLAP = Number(process.env.CUTS_MAX_OVERLAP) || 0.25
const REGISTRY = join(DIR, 'used-ranges.json')
mkdirSync(DIR, { recursive: true })

const run = (cmd, args, timeout = 20 * 60 * 1000) =>
  new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true })
    let out = '', err = ''
    const t = setTimeout(() => { p.kill(); reject(new Error('timeout')) }, timeout)
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (err += d))
    p.on('error', reject)
    p.on('close', (code) => { clearTimeout(t); code === 0 ? resolve({ out, err }) : reject(new Error(((err.match(/^ERROR:.*$/gm) || err.split('\n').filter(Boolean).slice(-2)).slice(-2).join(' | ')).slice(0, 400) || `exit ${code}`)) })
  })
const ytdlp = (args, timeout) => run(YTDLP[0], [...YTDLP.slice(1), '--js-runtimes', 'node', ...args], timeout)

export function videoId(url) {
  const m = String(url).match(/^https:\/\/(?:www\.)?(?:youtube\.com\/watch\?(?:[^#]*&)?v=|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[&#?].*)?$/)
  if (!m) throw new Error('URL do YouTube invalida')
  return m[1]
}
export function toSec(t) {
  if (typeof t === 'number' && t >= 0) return t
  const s = String(t).trim()
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s)
  const m = s.match(/^(\d{1,2}):(\d{2}):(\d{2})$/)
  if (!m) throw new Error(`tempo invalido: ${s}`)
  return +m[1] * 3600 + +m[2] * 60 + +m[3]
}
const hms = (n) => [Math.floor(n / 3600), Math.floor((n % 3600) / 60), Math.floor(n % 60)].map((x) => String(x).padStart(2, '0')).join(':')

// ---- registry of used ranges (same video, different parts is fine; overlapping is not)
const loadReg = () => (existsSync(REGISTRY) ? JSON.parse(readFileSync(REGISTRY, 'utf8')) : [])
export function checkRange(url, start, end, reg = loadReg()) {
  const id = videoId(url), a = toSec(start), b = toSec(end)
  if (!(b > a)) throw new Error('fim deve ser maior que inicio')
  const clashes = reg.filter((r) => r.videoId === id).map((r) => {
    const o = Math.min(b, r.end) - Math.max(a, r.start)
    return { ...r, ratio: o > 0 ? o / Math.min(b - a, r.end - r.start) : 0 }
  }).filter((r) => r.ratio >= MAX_OVERLAP)
  return { ok: clashes.length === 0, videoId: id, clashes }
}
export function registerRange(url, start, end, channel = '') {
  const c = checkRange(url, start, end)
  if (!c.ok) throw new Error(`trecho ja usado (${Math.round(c.clashes[0].ratio * 100)}% de sobreposicao)`)
  const reg = loadReg()
  reg.push({ videoId: c.videoId, start: toSec(start), end: toSec(end), channel, at: new Date().toISOString() })
  writeFileSync(REGISTRY, JSON.stringify(reg, null, 1))
  return { ok: true }
}

// ---- transcript via yt-dlp auto/manual subs (no proxy needed from a residential IP)
export async function transcript(url, lang = 'pt') {
  const id = videoId(url)
  const tmp = join(DIR, `sub_${id}_${randomUUID().slice(0, 6)}`)
  await ytdlp(['--skip-download', '--write-subs', '--write-auto-subs', '--sub-langs', `${lang},${lang}-orig`, '--sleep-subtitles', '1', '--ignore-errors', '--sub-format', 'vtt', '-o', tmp, '--', `https://www.youtube.com/watch?v=${id}`], 120000)
  const f = readdirSync(DIR).find((n) => n.startsWith(basename(tmp)) && n.endsWith('.vtt'))
  if (!f) throw new Error('sem legendas disponiveis para este video')
  const lines = []
  let cur = null, last = ''
  for (const raw of readFileSync(join(DIR, f), 'utf8').split(/\r?\n/)) {
    const t = raw.match(/^(\d{2}:\d{2}:\d{2})\.\d+ --> /)
    if (t) { cur = t[1]; continue }
    const txt = raw.replace(/<[^>]+>/g, '').trim()
    if (!cur || !txt || /^(WEBVTT|Kind:|Language:)/.test(txt) || txt === last) continue
    lines.push({ start: toSec(cur), text: txt }); last = txt
  }
  return { videoId: id, lines, text: lines.map((l) => `[${hms(l.start)}] ${l.text}`).join('\n') }
}

// ---- raw segment download (same flags the server-side yt-api used)
export async function cut(url, start, end, out) {
  const id = videoId(url), a = toSec(start), b = toSec(end)
  if (!(b > a) || b - a > 300) throw new Error('trecho deve ter entre 1 e 300 s')
  const file = out || join(DIR, `${id}_${a}-${b}.mp4`)
  await ytdlp(['--download-sections', `*${hms(a)}-${hms(b + 3)}`, '--force-keyframes-at-cuts', '-f', 'bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best', '--merge-output-format', 'mp4', '-o', file, '--', `https://www.youtube.com/watch?v=${id}`])
  if (!existsSync(file)) throw new Error('download nao gerou arquivo')
  return { file, bytes: statSync(file).size, videoId: id, start: a, end: b }
}

// ---- local HTTP API (binds to 127.0.0.1 only; token required)
function serve() {
  const token = process.env.CUTS_WORKER_TOKEN
  if (!token || token.length < 24) { console.error('defina CUTS_WORKER_TOKEN com 24+ caracteres'); process.exit(1) }
  const okTok = (h) => { const a = Buffer.from((h || '').replace(/^Bearer\s+/i, '')), b = Buffer.from(token); return a.length === b.length && timingSafeEqual(a, b) }
  const body = (req) => new Promise((r) => { let s = ''; req.on('data', (d) => (s += d)); req.on('end', () => r(s ? JSON.parse(s) : {})) })
  const send = (res, code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }
  createServer(async (req, res) => {
    try {
      if (req.url === '/health') return send(res, 200, { ok: true })
      if (!okTok(req.headers.authorization)) return send(res, 401, { error: 'nao autorizado' })
      if (req.method === 'GET' && req.url.startsWith('/file/')) {
        const f = join(DIR, basename(decodeURIComponent(req.url.slice(6))))
        if (!f.endsWith('.mp4') || !existsSync(f)) return send(res, 404, { error: 'arquivo nao encontrado' })
        res.writeHead(200, { 'content-type': 'video/mp4' }); return createReadStream(f).pipe(res)
      }
      const b = await body(req)
      if (req.url === '/transcript') return send(res, 200, await transcript(b.url, b.lang))
      if (req.url === '/ranges/check') return send(res, 200, checkRange(b.url, b.start, b.end))
      if (req.url === '/ranges/register') return send(res, 200, registerRange(b.url, b.start, b.end, b.channel))
      if (req.url === '/cut') { const r = await cut(b.url, b.start, b.end); return send(res, 200, { ...r, file: undefined, name: basename(r.file) }) }
      send(res, 404, { error: 'rota desconhecida' })
    } catch (e) { send(res, 400, { error: String(e.message || e) }) }
  }).listen(Number(process.env.CUTS_PORT) || 8787, '127.0.0.1', () => console.log('cuts-worker ouvindo em 127.0.0.1'))
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const [cmd, ...a] = process.argv.slice(2)
  const oi = a.indexOf('--out')
  const out = oi >= 0 ? a.splice(oi, 2)[1] : undefined
  const show = (o) => console.log(JSON.stringify(o, null, 1))
  const fn = { transcript: () => transcript(a[0], a[1]).then((r) => show({ videoId: r.videoId, linhas: r.lines.length, amostra: r.text.split('\n').slice(0, 6) })), cut: () => cut(a[0], a[1], a[2], out).then(show), check: () => show(checkRange(a[0], a[1], a[2])), serve: async () => serve() }[cmd]
  if (!fn) { console.error('uso: transcript|cut|check|serve'); process.exit(1) }
  Promise.resolve(fn()).catch((e) => { console.error('erro:', e.message); process.exit(1) })
}
