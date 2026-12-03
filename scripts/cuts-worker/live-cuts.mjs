#!/usr/bin/env node
// Gameplay-live cuts (method from the GTA 6 clipping references): scan a long live cheaply
// (audio only + auto subs + heatmap + chat replay), rank 30 s windows, then build vertical
// cuts with the streamer cam on top and the game below, word-by-word captions and -14 LUFS.
//
// CLI: node live-cuts.mjs scan <url>
//      node live-cuts.mjs make <url> <start> <end> --title "TITULO" [--credit "@canal"] [--name slug]
// Env: OPENAI_API_KEY (Whisper words), CUTS_DIR (default ~/darktube-cuts), FFMPEG_CMD
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, copyFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { whisperWords, buildAss } from './produce.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const DIR = process.env.CUTS_DIR || join(homedir(), 'darktube-cuts')
const FFMPEG = process.env.FFMPEG_CMD || 'ffmpeg'
const COOKIES_FILE = [process.env.YTDLP_COOKIES, join(DIR, 'cookies.txt')].find((p) => p && existsSync(p))
const COOKIES_BROWSER = process.env.YTDLP_COOKIES_BROWSER || (!COOKIES_FILE && existsSync(join(process.env.LOCALAPPDATA || '', 'Vivaldi', 'User Data')) ? 'vivaldi' : '')
const YTDLP = [
  'python', '-m', 'yt_dlp',
  '--js-runtimes', `node:${process.execPath}`,
  ...(COOKIES_FILE ? ['--cookies', COOKIES_FILE] : COOKIES_BROWSER ? ['--cookies-from-browser', COOKIES_BROWSER] : []),
]
const vid = (url) => (url.match(/(?:v=|youtu\.be\/)([\w-]{11})/) || [])[1] || url

const sh = (cmd, args, opts = {}) => new Promise((res, rej) => {
  const p = spawn(cmd, args, { windowsHide: true, ...opts })
  let out = '', err = ''
  p.stdout.on('data', (d) => (out += d))
  p.stderr.on('data', (d) => (err += d))
  p.on('error', rej)
  p.on('close', (c) => (c === 0 ? res({ out, err }) : rej(new Error(`${cmd} ${c}: ${err.split('\n').slice(-4).join(' | ')}`))))
})

function parseVtt(file) {
  const cues = []
  let t = null
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = raw.match(/^(\d+):(\d+):(\d+\.\d+) -->/)
    if (m) { t = +m[1] * 3600 + +m[2] * 60 + +m[3]; continue }
    const s = raw.replace(/<[^>]+>/g, '').trim()
    if (t != null && s && !/-->/.test(s)) {
      if (!cues.length || cues[cues.length - 1].text !== s) cues.push({ t, text: s })
    }
  }
  return cues
}

async function scan(url) {
  const id = vid(url)
  const w = join(DIR, 'live', id)
  mkdirSync(w, { recursive: true })
  console.log('@@progress 0/4')
  console.log('[1/4] info + legenda automatica + chat')
  await sh(YTDLP[0], [...YTDLP.slice(1), '--skip-download', '--write-info-json', '--write-auto-subs', '--sub-langs', 'pt,live_chat', '--sub-format', 'vtt/json', '-o', join(w, 'src'), url]).catch((e) => console.log('  aviso:', e.message.slice(0, 200)))
  console.log('@@progress 1/4')
  console.log('[2/4] baixando so o audio')
  if (!existsSync(join(w, 'audio.m4a'))) await sh(YTDLP[0], [...YTDLP.slice(1), '-f', 'bestaudio[ext=m4a]/bestaudio', '-o', join(w, 'audio.%(ext)s'), url])
  const audio = readdirSync(w).find((f) => f.startsWith('audio.'))
  console.log('@@progress 2/4')
  console.log('[3/4] medindo volume por segundo')
  // RMS level per second (mono 8 kHz keeps this fast on CPU)
  const lv = await sh(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', join(w, audio), '-ac', '1', '-ar', '8000', '-af', 'asetnsamples=8000,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-', '-f', 'null', '-'])
  const rms = [...lv.out.matchAll(/RMS_level=(-?[\d.]+|-inf)/g)].map((m) => (m[1] === '-inf' ? -90 : +m[1]))
  console.log('@@progress 3/4')
  console.log('[4/4] juntando sinais em janelas de 30 s')
  const info = JSON.parse(readFileSync(join(w, 'src.info.json'), 'utf8'))
  const dur = info.duration || rms.length
  const heat = info.heatmap || []
  const sorted = [...rms].sort((a, b) => a - b)
  const med = sorted[Math.floor(sorted.length / 2)] || -30
  const loud = rms.map((v) => v - med) // dB above the live's median
  const subF = readdirSync(w).find((f) => /\.pt.*\.vtt$/.test(f))
  const cues = subF ? parseVtt(join(w, subF)) : []
  const chatF = readdirSync(w).find((f) => f.includes('live_chat'))
  const chat = []
  if (chatF) for (const l of readFileSync(join(w, chatF), 'utf8').split('\n')) {
    const m = l.match(/"videoOffsetTimeMsec":"(\d+)"/)
    if (m) chat.push(+m[1] / 1000)
  }
  const wins = []
  for (let s = 0; s + 30 <= dur; s += 15) {
    const seg = loud.slice(s, s + 30)
    const peaks = seg.filter((v) => v > 9).length
    const h = heat.filter((x) => x.end_time > s && x.start_time < s + 30).map((x) => x.value)
    wins.push({
      start: s, end: s + 30,
      heat: h.length ? Math.max(...h) : 0,
      peaks,
      maxDb: seg.length ? Math.max(...seg) : 0,
      chat: chat.filter((t) => t >= s && t < s + 30).length,
      text: cues.filter((c) => c.t >= s && c.t < s + 30).map((c) => c.text).join(' ').slice(0, 400),
    })
  }
  const norm = (k) => { const m = Math.max(1, ...wins.map((x) => x[k])); for (const x of wins) x[k + 'N'] = x[k] / m }
  norm('heat'); norm('peaks'); norm('chat')
  for (const x of wins) x.score = Math.round(100 * (0.45 * x.heatN + 0.35 * x.peaksN + 0.20 * x.chatN))
  // keep the best non-overlapping windows as candidates
  const cand = []
  for (const x of [...wins].sort((a, b) => b.score - a.score)) {
    if (cand.length >= 25) break
    if (cand.some((c) => Math.abs(c.start - x.start) < 90)) continue
    cand.push(x)
  }
  writeFileSync(join(w, 'candidates.json'), JSON.stringify({ id, title: info.title, channel: info.channel, duration: dur, heatmap: heat.length, chatMsgs: chat.length, subs: !!subF, cand }, null, 1))
  console.log('@@progress 4/4')
  console.log(`SCAN_OK ${id}: ${dur}s, heatmap=${heat.length}, chat=${chat.length}, legenda=${!!subF}, candidatos=${cand.length}`)
}

// Find the streamer's face over a few frames; returns the median box in source pixels.
async function findFace(raw, w) {
  const py = `
import cv2, sys, json, statistics as st
cap = cv2.VideoCapture(sys.argv[1]); n = int(cap.get(7)); W = int(cap.get(3)); H = int(cap.get(4))
det = cv2.FaceDetectorYN.create(sys.argv[2], "", (W, H), 0.7)
import numpy as np
boxes = []; acc = None
for i in range(24):
    cap.set(1, int(n * (i + 0.5) / 24)); ok, f = cap.read()
    if not ok: continue
    g = cv2.cvtColor(f, cv2.COLOR_BGR2GRAY).astype(np.float32)
    e = np.abs(cv2.Sobel(g, cv2.CV_32F, 1, 0)), np.abs(cv2.Sobel(g, cv2.CV_32F, 0, 1))
    acc = e if acc is None else (acc[0] + e[0], acc[1] + e[1])
    _, faces = det.detect(f)
    if faces is not None and len(faces):
        x, y, bw, bh = max(faces, key=lambda r: r[2] * r[3])[:4]; boxes.append((float(x), float(y), float(bw), float(bh)))
box = [st.median(b[k] for b in boxes) for k in range(4)] if boxes else None
cam = None
if box and acc is not None:
    # the webcam overlay border is a static straight line, so it survives averaging edges over frames while game edges blur out
    ex, ey = acc; fx, fy, fw, fh = box; cx, cy = fx + fw / 2, fy + fh / 2
    def edge(prof, lo, hi, rev, outer=True):
        lo, hi = max(1, int(lo)), int(hi)
        if hi - lo < 4: return None
        # outermost strong line wins: a static webcam background can draw lines inside the overlay too
        seg = prof[lo:hi]; hit = np.nonzero(seg > max(2.5 * np.median(prof), 0.5 * seg.max()))[0]
        if not len(hit) or seg.max() <= 2.5 * np.median(prof): return None
        return lo + int(hit[0] if rev else hit[-1]) if outer else lo + int(np.argmax(seg))
    ylo, yhi = int(max(0, fy - fh)), int(min(H, fy + 2 * fh)); xlo, xhi = int(max(0, fx - fw)), int(min(W, fx + 2 * fw))
    colp = ex[ylo:yhi].mean(0); rowp = ey[:, xlo:xhi].mean(1)
    L = edge(colp, cx - 5 * fw, fx - fw * 0.3, 1); R = edge(colp, fx + fw * 1.3, min(W - 1, cx + 5 * fw), 0)
    T = edge(rowp, cy - 4 * fh, fy - fh * 0.2, 1, False); B = edge(rowp, fy + fh * 1.2, min(H - 1, cy + 2.5 * fh), 0, False)
    if R is None and cx + 5 * fw >= W - 1: R = W
    if B is None and cy + 2.5 * fh >= H - 1: B = H
    if L is not None and R is not None and T is not None and B is not None and (R - L) > 2 * fw and (B - T) > 1.5 * fh:
        cam = [int(L) + 2, int(T) + 2, int(R - L) - 4, int(B - T) - 4]
print(json.dumps({"W": W, "H": H, "n": len(boxes), "box": box, "cam": cam}))
`
  writeFileSync(join(w, 'face.py'), py)
  const { out } = await sh('python', ['-I', join(w, 'face.py'), raw, join(here, 'yunet.onnx')])
  return JSON.parse(out.trim().split('\n').pop())
}

const even = (x) => Math.max(2, Math.round(x / 2) * 2)

async function make(url, start, end, title, credit, name) {
  const id = vid(url)
  const w = join(DIR, 'live', id, name)
  mkdirSync(w, { recursive: true })
  console.log('@@progress 0/4')
  console.log('[1/4] baixando so o trecho')
  const raw = join(w, 'raw.mp4')
  if (!existsSync(raw)) await sh(YTDLP[0], [...YTDLP.slice(1), '-f', 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080]', '--download-sections', `*${start}-${end}`, '--force-keyframes-at-cuts', '--merge-output-format', 'mp4', '-o', raw, url])
  console.log('@@progress 1/4')
  console.log('[2/4] achando a camera do streamer')
  const f = await findFace(raw, w)
  console.log('  rosto:', JSON.stringify(f))
  console.log('@@progress 2/4')
  console.log('[3/4] legenda palavra a palavra (Whisper)')
  const words = await whisperWords(raw, {
    language: 'pt',
    prompt: `Gameplay comentada em português do Brasil. Título: ${title}. Termos comuns: GTA 6, Vice City, Leonida, sinuca, listradas, polícia, carro, moto, fuga.`,
  })
  const dur = end - start
  const acc = { id: 'default', wordsPerCaption: 3, captionColor: 'FFE600' }
  // captions sit on the cam/game divider; title card for the first 3.5 s at the top of the game area
  let ass = buildAss(words, dur, acc, null).replace(/Style: Cap,Arial Black,84,(.*),5,60,60,0,1/, 'Style: Cap,Arial Black,76,$1,5,60,60,0,1')
  ass = ass.replace(/Dialogue: 2,([^,]+),([^,]+),Cap,,0,0,0,,\{\\fad\(40,0\)\}/g, 'Dialogue: 2,$1,$2,Cap,,0,0,0,,{\\fad(40,0)\\pos(540,1460)}')
  const tEsc = title.toUpperCase().replace(/[{}\\]/g, '')
  ass += `Dialogue: 5,0:00:00.00,0:00:03.50,Cap,,0,0,0,,{\\an8\\pos(540,742)\\fs62\\bord0\\shad0\\1c&H000000&\\3c&H00E6FF&\\p0}{\\bord14\\3c&H00E6FF&\\c&H000000&}${tEsc}\n`
  if (credit) ass += `Dialogue: 5,0:00:00.00,${'0:00:' + String(dur.toFixed(2)).padStart(5, '0')},Cap,,0,0,0,,{\\an3\\pos(1040,1890)\\fs30\\bord2\\b0\\c&HFFFFFF&}Créditos: ${credit.replace(/[{}\\]/g, '')}\n`
  writeFileSync(join(w, 'c.ass'), ass)
  console.log('@@progress 3/4')
  console.log('[4/4] montando 9:16 (camera em cima, jogo embaixo)')
  const { W, H, box, cam } = f
  let camV
  if (cam) {
    // whole webcam overlay, scaled to fill the 1080x700 top band (small edge trim if aspect differs)
    camV = `[a]crop=${even(cam[2])}:${even(cam[3])}:${even(cam[0])}:${even(cam[1])},scale=1080:700:force_original_aspect_ratio=increase,crop=1080:700[cam]`
  } else if (box) {
    // fallback when no overlay border is found: a 1080x700 window around the face (5 face widths wide), clamped to the frame
    const cw = Math.min(W, even(box[2] * 5)), ch = even(cw * 700 / 1080)
    const cx = Math.min(Math.max(0, box[0] + box[2] / 2 - cw / 2), W - cw), cy = Math.min(Math.max(0, box[1] + box[3] / 2 - ch * 0.45), H - ch)
    camV = `[a]crop=${cw}:${ch}:${even(cx)}:${even(cy)},scale=1080:700[cam]`
  } else {
    camV = `[a]scale=1080:700:force_original_aspect_ratio=increase,crop=1080:700[cam]`
  }
  // game: centre crop to 1080x1220 so the action stays big
  const fc = `[0:v]split[a][b];${camV};[b]scale=-2:1220,crop=1080:1220[game];[cam][game]vstack,drawbox=y=696:w=iw:h=8:color=0xFFE600:t=fill,ass=c.ass[v]`
  copyFileSync(raw, join(w, 'in.mp4'))
  const out = join(DIR, 'out', `cut_${name}.mp4`)
  mkdirSync(join(DIR, 'out'), { recursive: true })
  await sh(FFMPEG, ['-y', '-i', 'in.mp4', '-filter_complex', fc, '-map', '[v]', '-map', '0:a?', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out], { cwd: w })
  rmSync(join(w, 'in.mp4'), { force: true })
  await sh(FFMPEG, ['-y', '-i', out, '-vf', 'fps=1/4,scale=216:-1,tile=5x3', '-frames:v', '1', join(DIR, 'out', `cut_${name}_quadros.png`)])
  console.log('@@progress 4/4')
  console.log(`MAKE_OK ${out} (${words.length} palavras, rosto=${box ? 'sim' : 'nao'})`)
}

const [cmd, ...a] = process.argv.slice(2)
const opt = (k) => { const i = a.indexOf(k); return i >= 0 ? a.splice(i, 2)[1] : undefined }
const go = cmd === 'scan' ? () => scan(a[0])
  : cmd === 'make' ? () => { const t = opt('--title') || '', c = opt('--credit'), n = opt('--name') || `${a[1]}`; return make(a[0], +a[1], +a[2], t, c, n) }
  : () => Promise.reject(new Error('uso: scan <url> | make <url> <ini> <fim> --title T'))
go().catch((e) => { console.error('erro:', e.message); process.exit(1) })
