#!/usr/bin/env node
// Full local edit of a raw cut into a 1080x1920 clip, same model as the Criativos pipeline:
//   FFmpeg  = base (blurred background + crop that follows the speaking face + loudnorm)
//   HyperFrames = transparent overlay only (word-highlight captions + animated CTA) -> WebM alpha
//   FFmpeg  = composites overlay over base.
// CLI: node hf-build.mjs <raw.mp4> <project-dir> --account <id> [--cta "TITLE|sub"] [--out final.mp4]
// <project-dir> must be an initialised HyperFrames project (npx hyperframes init).
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { loadAccount, whisperWords, alignWordsToSilences, groupCaptionWords } from './produce.mjs'

const FFMPEG = process.env.FFMPEG_CMD || 'ffmpeg'
const run = (cmd, args, opts = {}) => new Promise((res, rej) => {
  const { live, ...spawnOpts } = opts
  const p = spawn(cmd, args, { windowsHide: true, ...spawnOpts })
  let err = ''
  if (live && p.stdout) p.stdout.on('data', (d) => process.stdout.write(d))
  p.stderr.on('data', (d) => { err += d; if (live) process.stderr.write(d) })
  p.on('error', rej)
  p.on('close', (c) => (c === 0 ? res(err) : rej(new Error(`${cmd} falhou: ${err.split('\n').slice(-5).join(' | ')}`))))
})
const duration = (f) => new Promise((res, rej) => {
  const p = spawn(FFMPEG, ['-i', f], { windowsHide: true })
  let s = ''
  p.stderr.on('data', (d) => (s += d))
  p.on('close', () => {
    const m = s.match(/Duration: (\d+):(\d+):(\d+\.\d+)/)
    m ? res(+m[1] * 3600 + +m[2] * 60 + +m[3]) : rej(new Error('sem duracao'))
  })
})
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

/** Measure adaptive audio silence spans [a, b] in seconds so speech pauses never leave upcoming words on screen. */
async function detectSilences(raw) {
  let thr = -36
  try {
    const v = await run(FFMPEG, ['-hide_banner', '-nostats', '-i', raw, '-af', 'volumedetect', '-f', 'null', '-'])
    const mean = Number((v.match(/mean_volume:\s*(-?[\d.]+)/) || [])[1])
    if (Number.isFinite(mean)) thr = Math.max(-45, Math.min(-33, Math.round(mean - 16)))
  } catch { /* fallback to -36 dB */ }
  const ff = await run(FFMPEG, ['-hide_banner', '-nostats', '-i', raw, '-af', `silencedetect=n=${thr}dB:d=0.25`, '-f', 'null', '-'])
  const sils = []
  let curS = null
  for (const line of ff.split('\n')) {
    const m1 = line.match(/silence_start:\s*(-?[\d.]+)/)
    const m2 = line.match(/silence_end:\s*(-?[\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)/)
    if (m1) curS = Math.max(0, Number(m1[1]))
    if (m2 && curS !== null) {
      const a = curS, b = Number(m2[1])
      if (sils.length && a - sils[sils.length - 1].b <= 0.12) sils[sils.length - 1].b = Math.max(sils[sils.length - 1].b, b)
      else sils.push({ a, b })
      curS = null
    }
  }
  return sils
}

export function buildHtml({ words, dur: rawDur, acc, cta, speakers, silences = [] }) {
  const n = acc.wordsPerCaption || 3
  const MAX_CHARS = 16 // one line per group, so a word is never wrapped or cut
  // a cut may end mid-word: keep only words that finished before the end and end 0.5 s after the last one
  words = words.filter((w) => w.end <= rawDur - 0.05 && !(w.start < 0.05 && w.end - w.start < 0.12))
  // stutter ("do, do", "e e e"): collapse immediate repeats of short words, keeping the first timing start and the last end
  const norm = (x) => x.word.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '')
  words = words.reduce((acc, w) => {
    const p = acc[acc.length - 1]
    if (p && norm(p) && norm(p) === norm(w) && norm(w).length <= 4 && w.start - p.end < 0.5) { p.end = w.end; return acc }
    acc.push({ ...w })
    return acc
  }, [])
  const dur = Math.min(rawDur, words.length ? words[words.length - 1].end + 0.5 : rawDur)
  words = alignWordsToSilences(words, silences)
  const groups = groupCaptionWords(words, { maxWords: n, maxChars: MAX_CHARS, maxGap: 0.24 })
  const hi = `#${acc.captionColor || 'FFE600'}`

  // Caption groups: split at speech pauses and hide shortly after the last word on pauses so upcoming words stay hidden until spoken.
  const gHtml = groups.map((grp, gi) => {
    const spans = grp.map((w, wi) => `<span id="w${gi}_${wi}" class="w">${esc(w.word.toUpperCase())}</span>`).join(' ')
    const letters = grp.reduce((a, w) => a + w.word.length, 0)
    const emW = letters * 0.8 + (grp.length - 1) * 0.8 + 0.3 // glyphs + flex gaps + scale/stroke slack
    const fs = Math.max(44, Math.min(78, Math.floor(940 / emW)))
    return `<div id="g${gi}" class="grp" style="font-size:${fs}px">${spans}</div>`
  }).join('\n      ')
  const gData = groups.map((grp, gi) => {
    const start = Math.max(0.1, grp[0].start)
    const last = grp[grp.length - 1]
    const lastEnd = Math.max(last.end, last.start + 0.16)
    const next = groups[gi + 1]
    const gapToNext = next ? next[0].start - lastEnd : Infinity
    let end = gapToNext <= 0.30
      ? Math.min(dur, Math.max(start + 0.18, next[0].start - 0.02))
      : Math.min(dur, next ? Math.min(next[0].start - 0.02, Math.max(start + 0.22, lastEnd + 0.18)) : Math.max(start + 0.25, lastEnd + 0.30))
    if (next && end > next[0].start - 0.02) end = Math.max(start + 0.08, next[0].start - 0.02)
    const wordStarts = []
    for (const w of grp) {
      const minT = wordStarts.length ? wordStarts[wordStarts.length - 1] + 0.04 : start
      wordStarts.push(Math.min(end - 0.03, Math.max(minT, w.start)))
    }
    return { start, end, words: wordStarts }
  })

  // Pan keyframes: follow the speaking face (cx = 0..1 of source width); the stage shows 1080 of 1742 px.
  const SW = 1742, VW = 1080
  const offs = []
  let lastOff = null
  const toOff = (cx) => Math.round(Math.min(SW - VW, Math.max(0, cx * SW - VW / 2)))
  // only trust samples taken while someone is actually speaking (Whisper words) and where one face clearly dominates
  const speaking = (t) => words.some((w) => w.start - 0.1 <= t && t <= w.end + 0.25)
  const sp = (speakers || []).filter((r) => r.t <= dur && r.cx !== null && speaking(r.t))
  sp.forEach((r) => {
    const off = toOff(r.cx)
    if (lastOff !== null && Math.abs(off - lastOff) <= 110) return
    // accept a switch only if the new speaker holds (>= 4 confident samples, all agreeing) over the next 2 s
    const win = sp.filter((q) => q.t >= r.t && q.t < r.t + 2)
    const holds = win.length >= 4 && win.every((q) => Math.abs(toOff(q.cx) - off) <= 110)
    if (lastOff === null || holds) { offs.push({ t: lastOff === null ? 0 : r.t, off }); lastOff = off }
  })
  if (!offs.length) offs.push({ t: 0, off: Math.round((SW - VW) / 2) })
  // wide shots: when 2+ faces are too far apart for one 1080 crop (window ~50% of frame width), show the whole frame instead of cutting people in half
  const all = speakers || []
  const isWide = all.map((r) => (r.faces || []).length >= 2 && Math.max(...r.faces) - Math.min(...r.faces) > 0.3)
  const wideSm = isWide.map((_, i) => { const w = isWide.slice(Math.max(0, i - 3), i + 4); return w.filter(Boolean).length * 2 > w.length })
  let wide = []
  all.forEach((r, i) => {
    if (!wideSm[i] || r.t > dur) return
    const last = wide[wide.length - 1]
    if (last && r.t - last.b <= 1.0) last.b = r.t + 0.2
    else wide.push({ a: r.t, b: r.t + 0.2 })
  })
  wide = wide.filter((s) => s.b - s.a >= 1.5)
  const ctaStart = Math.max(1, dur - 4.5)
  const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=1080, height=1920" />
<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
<style>
  :root { --ink:#fff; --hi:${hi}; --font: 'Montserrat', sans-serif; }
  * { margin:0; padding:0; box-sizing:border-box; }
  html, body { width:1080px; height:1920px; overflow:hidden; background:transparent; }
  #root { position:relative; width:1080px; height:1920px; overflow:hidden; font-family:var(--font); }
  #bg { position:absolute; left:0; top:0; width:1080px; height:1920px; }
  #bgdim { position:absolute; inset:0; background:rgba(0,0,0,.25); }
  #stage { position:absolute; left:0; top:340px; width:1080px; height:980px; overflow:hidden; }
  #pan { position:absolute; left:0; top:0; width:1742px; height:980px; }
  #fg { position:absolute; left:0; top:0; width:1742px; height:980px; object-fit:cover; }
  #caps { position:absolute; left:0; top:1210px; width:1080px; height:200px; }
  .grp { position:absolute; left:0; top:0; width:1080px; padding:0 70px; overflow:visible; display:flex; justify-content:center; gap:0.8em; text-align:center; opacity:0; visibility:hidden;
         font-weight:900; line-height:1.1; white-space:nowrap; color:var(--ink);
         -webkit-text-stroke:6px #000; paint-order:stroke fill; text-shadow:0 6px 0 rgba(0,0,0,.55); }
  .w { display:inline-block; }
  #cta { position:absolute; left:70px; top:170px; width:940px; height:150px; background:var(--hi); border-radius:20px;
         color:#000; text-align:center; display:flex; flex-direction:column; justify-content:center; opacity:0; }
  #ctaT { font-weight:900; font-size:64px; line-height:1.05; }
  #ctaS { font-weight:700; font-size:36px; margin-top:8px; }
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${dur.toFixed(2)}" data-width="1080" data-height="1920">
  <div id="caps" data-track-kind="captions" data-layout-allow-overflow>
      ${gHtml}
  </div>
  ${cta?.title ? `<div id="cta"><div id="ctaT">${esc(cta.title)}</div>${cta.sub ? `<div id="ctaS">${esc(cta.sub)}</div>` : ''}</div>` : ''}
</div>
<script>
  const tl = gsap.timeline({ paused: true });
  const G = ${JSON.stringify(gData)};
  const HI = "${hi}";
  G.forEach((g, gi) => {
    const el = "#g" + gi;
    const span = Math.max(0.08, g.end - g.start);
    const inDur = Math.min(0.1, span * 0.35);
    const outDur = Math.min(0.08, span * 0.35);
    const outAt = Math.max(g.start + inDur, g.end - outDur);
    tl.set(el, { visibility: "visible" }, g.start);
    tl.fromTo(el, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: inDur, ease: "power2.out" }, g.start);
    g.words.forEach((t, wi) => {
      const w = "#w" + gi + "_" + wi;
      tl.to(w, { color: HI, scale: 1.08, duration: Math.min(0.09, span * 0.35), ease: "back.out(2)" }, Math.max(t, g.start));
      if (wi < g.words.length - 1) tl.to(w, { color: "#ffffff", scale: 1, duration: 0.08 }, g.words[wi + 1]);
    });
    tl.to(el, { opacity: 0, duration: outDur, ease: "power2.in" }, outAt);
    tl.set(el, { opacity: 0, visibility: "hidden" }, g.end);
  });
  ${cta?.title ? `tl.fromTo("#cta", { opacity: 0, y: -80 }, { opacity: 1, y: 0, duration: 0.45, ease: "back.out(1.6)" }, ${ctaStart.toFixed(2)});
  tl.to("#cta", { scale: 1.04, duration: 0.35, yoyo: true, repeat: 3, ease: "sine.inOut" }, ${(ctaStart + 0.6).toFixed(2)});
  tl.to("#cta", { opacity: 0, duration: 0.25 }, ${(dur - 0.35).toFixed(2)});` : ''}
  window.__timelines = window.__timelines || {};
  window.__timelines["main"] = tl;
  tl.seek(0);
</script>
</body>
</html>
`
  return { html, offs, dur, wide }
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const a = process.argv.slice(2)
  const opt = (k) => { const i = a.indexOf(k); return i >= 0 ? a.splice(i, k === '--reuse-overlay' ? 1 : 2)[0 + (k === '--reuse-overlay' ? 0 : 1)] ?? '' : undefined }
  const acc = loadAccount(opt('--account') || 'cortesmania1')
  const c = opt('--cta')
  const wf = opt('--words')
  const [raw, dir] = a
  const cta = c ? { title: c.split('|')[0], sub: c.split('|')[1] } : acc.cta
  const go = async () => {
    mkdirSync(join(dir, 'assets'), { recursive: true })
    const dur0 = await duration(raw)
    const here = dirname(fileURLToPath(import.meta.url))
    // 1. speaker track (local face detection), cached per project
    const sp = join(dir, 'assets', 'speakers.json')
    if (!existsSync(sp)) await run('python', ['-I', join(here, 'speakers.py'), raw, sp, '5'])
    const speakers = JSON.parse(readFileSync(sp, 'utf8')).track
    // 2. word timestamps (Whisper) + real audio silences, cached
    const wp = wf || join(dir, 'assets', 'words.json')
    let words
    if (existsSync(wp)) words = JSON.parse(readFileSync(wp, 'utf8'))
    else { words = await whisperWords(raw); writeFileSync(wp, JSON.stringify(words)) }
    words = words.filter((w) => w.word && w.start < dur0)
    const silPath = join(dir, 'assets', 'silences.json')
    let silences
    if (existsSync(silPath)) silences = JSON.parse(readFileSync(silPath, 'utf8'))
    else { silences = await detectSilences(raw); writeFileSync(silPath, JSON.stringify(silences)) }
    // 3. transparent HyperFrames overlay (captions + CTA only) -> WebM with alpha
    const { html, offs, dur, wide } = buildHtml({ words, dur: dur0, acc, cta, speakers, silences })
    writeFileSync(join(dir, 'index.html'), html)
    const ov = join(dir, 'overlay.webm')
    if (!(existsSync(ov) && opt('--reuse-overlay') !== undefined)) {
      await run('npx', ['hyperframes', 'render', '--format', 'webm', '--workers', '2', '-o', ov], { cwd: dir, shell: true, live: true })
    }
    // 4. FFmpeg: blurred background + speaker-following crop + overlay + loudnorm
    // smoothstep-eased pan: x(t) = off0 + sum_i delta_i * ss(clamp((t - t_i)/0.4))
    const ss = (t0) => `(pow(min(1\\,max(0\\,(t-${t0.toFixed(2)})/0.4))\\,2)*(3-2*min(1\\,max(0\\,(t-${t0.toFixed(2)})/0.4))))`
    const xe = String(offs[0].off) + offs.slice(1).map((o, i) => `+(${o.off - offs[i].off})*${ss(o.t)}`).join('')
    // no zoom (Nathan asked for a steady frame). Wide shots show the full frame when 2+ faces are too far apart for one crop.
    const inW = wide.map((w) => `between(t\,${w.a.toFixed(2)}\,${w.b.toFixed(2)})`).join('+')
    const fc = '[0:v]split=3[a][b][c];' +
      '[a]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,gblur=sigma=6,eq=brightness=-0.12,scale=1080:1920:flags=bicubic[bg];' +
      `[b]eq=contrast=1.05:saturation=1.1,scale=-2:980,crop=1080:980:x='max(0\,${xe})':y=0[fg];` +
      (wide.length
        ? `[c]eq=contrast=1.05:saturation=1.1,scale=1080:608:flags=bicubic[wd];[bg][fg]overlay=0:340:enable='not(${inW})'[b1];[b1][wd]overlay=0:526:enable='${inW}'[base];`
        : '[c]nullsink;[bg][fg]overlay=0:340[base];') +
      '[base][1:v]overlay=0:0:format=auto:eof_action=pass[v]'
    const out = opt('--out') || join(dir, 'final.mp4')
    writeFileSync(join(dir, 'fc.txt'), fc)
    await run(FFMPEG, ['-y', '-i', raw, '-c:v', 'libvpx-vp9', '-i', ov, '-/filter_complex', join(dir, 'fc.txt'), '-map', '[v]', '-map', '0:a?', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11',
      '-t', dur.toFixed(2), '-c:v', 'libx264', '-crf', '20', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out])
    return { out, words: words.length, seconds: dur, pans: offs.length, wide: wide.length }
  }
  go().then((r) => console.log(JSON.stringify(r))).catch((e) => { console.error('erro:', e.message); process.exit(1) })
}
