#!/usr/bin/env node
// Local end-to-end editor for podcast cuts: raw segment -> Whisper word timestamps ->
// one FFmpeg pass (9:16 blurred layout, animated word-highlight captions, CTA banner, loudnorm).
// Everything runs on this PC; the only network calls are yt-dlp and the Whisper API.
//
// CLI: node produce.mjs edit <raw.mp4> --account <id> [--cta "TITLE|sub"] [--out file.mp4]
//      node produce.mjs run <url> <start> <end> --account <id> [--cta "TITLE|sub"]
// Env: OPENAI_API_KEY, CUTS_DIR (default ~/darktube-cuts), FFMPEG_CMD (default ffmpeg)
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, basename, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cut, checkRange, registerRange } from './worker.mjs'

const DIR = process.env.CUTS_DIR || join(homedir(), 'darktube-cuts')
const FFMPEG = process.env.FFMPEG_CMD || 'ffmpeg'
const here = dirname(fileURLToPath(import.meta.url))
const OUT_DIR = join(DIR, 'out')
mkdirSync(OUT_DIR, { recursive: true })

const sh = (cmd, args, opts = {}) => new Promise((res, rej) => {
  const p = spawn(cmd, args, { windowsHide: true, ...opts })
  let err = ''
  p.stderr.on('data', (d) => (err += d))
  p.on('error', rej)
  p.on('close', (c) => (c === 0 ? res(err) : rej(new Error(err.split('\n').slice(-6).join('\n')))))
})

export function loadAccount(id) {
  const f = [join(DIR, 'accounts.json'), join(here, 'accounts.example.json')].find(existsSync)
  const all = JSON.parse(readFileSync(f, 'utf8'))
  if (!all[id]) throw new Error(`conta desconhecida: ${id} (veja ${f})`)
  return { id, wordsPerCaption: 3, captionColor: 'FFE600', ...all[id] }
}

export async function whisperWords(video, opts = {}) {
  const key = process.env.OPENAI_API_KEY
  if (!key) throw new Error('OPENAI_API_KEY ausente')
  const mp3 = join(DIR, `w_${Date.now()}.mp3`)
  await sh(FFMPEG, ['-y', '-i', video, '-vn', '-ac', '1', '-b:a', '48k', mp3])
  const fd = new FormData()
  fd.append('file', new Blob([readFileSync(mp3)]), 'a.mp3')
  fd.append('model', 'whisper-1')
  if (opts.language) fd.append('language', opts.language)
  if (opts.prompt) fd.append('prompt', String(opts.prompt).slice(0, 800))
  fd.append('response_format', 'verbose_json')
  fd.append('timestamp_granularities[]', 'word')
  fd.append('timestamp_granularities[]', 'segment')
  const r = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: fd })
  rmSync(mp3, { force: true })
  if (!r.ok) throw new Error(`whisper ${r.status}`)
  const data = await r.json()
  const HALLUCINATION = /(t[ií]tulos?\s+e\s+legendas|legendas?\s+(pela|por|em)|portugu[eê]s\s*(do\s*)?brasil|obrigado\s+por\s+assistir|inscreva-se\s+no\s+canal|amara\.org|subtitles?\s+by|tradu[cç][aã]o\s+e\s+revis[aã]o|se\s+inscreva\s+e\s+deixe)/i
  const badSegs = (data.segments || []).filter((s) =>
    (s.no_speech_prob ?? 0) > 0.62 ||
    (s.avg_logprob ?? 0) < -1.15 ||
    HALLUCINATION.test(s.text || '')
  )
  const words = (data.words || []).filter((w) => {
    const mid = (Number(w.start) + Number(w.end)) / 2
    if (badSegs.some((s) => mid >= s.start - 0.05 && mid <= s.end + 0.05)) return false
    return !HALLUCINATION.test(w.word || '')
  })
  return words
}

const ts = (s) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = (s % 60).toFixed(2).padStart(5, '0')
  return `${h}:${String(m).padStart(2, '0')}:${x}`
}
const bgr = (rgb) => rgb.slice(4, 6) + rgb.slice(2, 4) + rgb.slice(0, 2) // ASS colours are BGR
const esc = (t) => t.replace(/[{}\\]/g, '')

/** Trim Whisper words to real audio silences and cap absurdly stretched non-numeric words. */
export function alignWordsToSilences(words, silences = []) {
  const out = words.map((w) => ({ ...w, start: Number(w.start), end: Math.max(Number(w.start), Number(w.end)) }))
  for (let i = 0; i < out.length; i++) {
    const w = out[i], prev = out[i - 1], next = out[i + 1]
    for (const s of silences) {
      if (s.b <= w.start + 0.04 || s.a >= w.end - 0.04) continue
      const before = Math.max(0, s.a - w.start)
      const after = Math.max(0, w.end - s.b)
      if (before <= 0.10 && after >= 0.10) w.start = Math.max(w.start, s.b)
      else if (after <= 0.10 && before >= 0.10) w.end = Math.min(w.end, s.a)
      else if (before > 0.10 && after > 0.10) {
        const prevGap = prev ? w.start - prev.end : Infinity
        const nextGap = next ? next.start - w.end : Infinity
        if (prevGap <= 0.15) w.end = s.a
        else if (nextGap <= 0.15 && prevGap > 0.20) w.start = s.b
        else if (before >= after) w.end = s.a
        else w.start = s.b
      } else if (before <= 0.10 && after <= 0.10 && s.b - s.a >= 0.35 && w.end - w.start >= 0.35) {
        const prevGap = prev ? w.start - prev.end : Infinity
        const nextGap = next ? next.start - w.end : Infinity
        if (prevGap <= 0.15) w.end = Math.min(w.end, w.start + 0.25)
        else if (nextGap <= 0.15) w.start = Math.max(w.start, w.end - 0.25)
      }
    }
    const alphaLen = w.word.replace(/[^\p{L}\p{N}]/gu, '').length
    const plausibleMax = /\d/.test(w.word)
      ? Math.max(0.70, 0.35 + 0.20 * alphaLen)
      : Math.max(0.55, 0.35 + 0.08 * alphaLen)
    if (w.end - w.start > plausibleMax + 0.15) {
      const startsChunk = !prev || w.start - prev.end > 0.25
      if (startsChunk) w.start = Math.max(w.start, w.end - plausibleMax)
      else w.end = Math.min(w.end, w.start + plausibleMax)
    }
    if (w.end < w.start) w.end = w.start
  }
  return out
}

/** Group words into short chunks, splitting on speech pauses, sentence punctuation, length or word limit. */
export function groupCaptionWords(words, { maxWords = 3, maxChars = 16, maxGap = 0.24 } = {}) {
  const groups = []
  let cur = []
  for (const w of words) {
    const prev = cur[cur.length - 1]
    const len = [...cur, w].map((x) => x.word).join(' ').length
    const gap = prev ? w.start - prev.end : 0
    const punct = prev ? /[.!?;:…]$/.test(prev.word) : false
    if (cur.length && (cur.length >= maxWords || len > maxChars || gap >= maxGap || punct)) {
      groups.push(cur)
      cur = []
    }
    cur.push(w)
  }
  if (cur.length) groups.push(cur)
  return groups
}

// Word-by-word captions: each word shows its whole group with the active word highlighted and popped.
export function buildAss(words, dur, acc, cta) {
  const hi = bgr(acc.captionColor)
  const ev = []
  const n = acc.wordsPerCaption
  for (const grp of groupCaptionWords(words, { maxWords: n, maxChars: 999 })) {
    grp.forEach((w, i) => {
      const end = i === grp.length - 1 ? Math.max(w.end, w.start + 0.2) : grp[i + 1].start
      const txt = grp.map((x, j) => (j === i
        ? `{\\c&H${hi}&\\fscx118\\fscy118\\t(0,90,\\fscx100\\fscy100)}${esc(x.word.toUpperCase())}{\\c&HFFFFFF&}`
        : esc(x.word.toUpperCase()))).join(' ')
      ev.push(`Dialogue: 2,${ts(w.start)},${ts(end)},Cap,,0,0,0,,{\\fad(40,0)}${txt}`)
    })
  }
  if (cta?.title) {
    const s = Math.max(0, dur - 4.5), e = Math.max(s + 1, dur - 0.2)
    const slide = (x, y0, y1) => `\\move(${x},${y0},${x},${y1},0,350)\\fad(0,250)`
    ev.push(`Dialogue: 3,${ts(s)},${ts(e)},Cap,,0,0,0,,{\\an7${slide(70, 2150, 1560)}\\bord0\\shad0\\1c&H${hi}&\\p1}m 0 0 l 940 0 940 190 0 190`)
    ev.push(`Dialogue: 4,${ts(s)},${ts(e)},Cap,,0,0,0,,{\\an5${slide(540, 2245, 1655)}\\fs76\\c&H000000&\\bord0}${esc(cta.title)}`)
    if (cta.sub) ev.push(`Dialogue: 4,${ts(s)},${ts(e)},Cap,,0,0,0,,{\\an5${slide(540, 2318, 1728)}\\fs44\\c&H000000&\\bord0\\b0}${esc(cta.sub)}`)
  }
  return `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,Arial Black,84,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,7,2,5,60,60,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${ev.join('\n')}
`
}

async function probe(f) {
  const e = await new Promise((res) => {
    const p = spawn(FFMPEG, ['-i', f], { windowsHide: true })
    let s = ''
    p.stderr.on('data', (d) => (s += d))
    p.on('close', () => res(s))
  })
  const m = e.match(/Duration: (\d+):(\d+):(\d+\.\d+)/)
  if (!m) throw new Error('nao li a duracao')
  return +m[1] * 3600 + +m[2] * 60 + +m[3]
}

export async function edit(raw, acc, cta, out) {
  const dur = await probe(raw)
  const words = await whisperWords(raw)
  const work = join(DIR, `edit_${Date.now()}`)
  mkdirSync(work, { recursive: true })
  writeFileSync(join(work, 'c.ass'), buildAss(words, dur, acc, cta))
  copyFileSync(raw, join(work, 'in.mp4'))
  const o = out || join(OUT_DIR, `${basename(raw, '.mp4')}_${acc.id}.mp4`)
  // relative file names + cwd avoid Windows drive-letter escaping inside the ass filter
  const fc = '[0:v]split[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=32:6,eq=brightness=-0.18[bg];' +
    '[b]scale=1080:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2-120,ass=c.ass[v]'
  try {
    await sh(FFMPEG, ['-y', '-i', 'in.mp4', '-filter_complex', fc, '-map', '[v]', '-map', '0:a?', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', o], { cwd: work })
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  return { file: o, words: words.length, seconds: dur }
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const [cmd, ...a] = process.argv.slice(2)
  const opt = (k) => { const i = a.indexOf(k); return i >= 0 ? a.splice(i, 2)[1] : undefined }
  const acc = loadAccount(opt('--account') || 'cortesmania1')
  const c = opt('--cta')
  const out = opt('--out')
  const cta = c ? { title: c.split('|')[0], sub: c.split('|')[1] } : acc.cta
  const go = async () => {
    if (cmd === 'edit') return edit(a[0], acc, cta, out)
    if (cmd === 'run') {
      const [url, s, e] = a
      if (!checkRange(url, s, e).ok) throw new Error('trecho ja usado neste video')
      const raw = await cut(url, s, e)
      const r = await edit(raw.file, acc, cta, out)
      registerRange(url, s, e, acc.id)
      return r
    }
    throw new Error('uso: edit|run')
  }
  go().then((r) => console.log(JSON.stringify(r, null, 1))).catch((e) => { console.error('erro:', e.message); process.exit(1) })
}
