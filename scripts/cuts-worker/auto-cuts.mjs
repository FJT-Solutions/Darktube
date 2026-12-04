#!/usr/bin/env node
// Generic multi-tenant live-cuts autopilot: mine -> build -> audit -> post.
// Nothing is posted unless both technical and LLM audits pass.
//   accounts : lists official connected accounts from DarkTube (/api/dark-clips/post-ready)
//   mine     : yt-dlp search for long, finished lives matching profile topic/queries, skipping used videos
//   build    : live-cuts.mjs scan + LLM picks moment + live-cuts.mjs make + LLM narration + commented_cut.py
//   audit    : technical gate (ffprobe/silence/black) + LLM gate on script and frames
//   post     : DarkTube /api/storage/upload + /api/dark-clips/post-ready
//
// CLI:
//   node auto-cuts.mjs accounts [--base https://darktube.fjt-solutions.com]
//   node auto-cuts.mjs run --profile <slug-or-json-path> [--networks youtube,facebook,tiktok]
//                          [--topic "..."] [--voice <id>] [--url <live>] [--dry] [--min-views N]
//
// Env: OPENAI_API_KEY, ELEVENLABS_API_KEY, DARKTUBE_TOKEN or DARKTUBE_MCP_SECRET (or darktube/.env.local),
//      DARKTUBE_BASE_URL, CUTS_DIR, CUTS_LLM_MODEL
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname, basename, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const DIR = process.env.CUTS_DIR || join(homedir(), 'darktube-cuts')
const MODEL = process.env.CUTS_LLM_MODEL || 'gpt-4.1-mini'
const args = process.argv.slice(2)
const cmd = args[0]
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d }
const flag = (k) => args.includes(k)
const log = (...m) => console.log(...m)
const BASE = (opt('--base') || process.env.DARKTUBE_BASE_URL || 'https://darktube.fjt-solutions.com').replace(/\/+$/, '')

function authToken() {
  if (process.env.DARKTUBE_TOKEN) return process.env.DARKTUBE_TOKEN
  if (process.env.DARKTUBE_MCP_SECRET) return process.env.DARKTUBE_MCP_SECRET
  const envPath = join(here, '..', '..', '.env.local')
  if (existsSync(envPath)) {
    const env = readFileSync(envPath, 'utf8')
    const m = env.match(/^DARKTUBE_MCP_SECRET=(.*)$/m)
    if (m) return m[1].trim().replace(/^["']|["']$/g, '')
  }
  return ''
}

function slugify(s) {
  return String(s || 'channel').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32) || 'channel'
}

function resolveProfilePath(ref) {
  if (!ref) return null
  if (isAbsolute(ref) && existsSync(ref)) return ref
  const name = ref.endsWith('.json') ? ref : `${ref}.json`
  const candidates = [
    join(DIR, 'profiles', name),
    join(here, 'profiles', name),
    ref,
  ]
  for (const p of candidates) if (existsSync(p)) return p
  return null
}

function loadProfile() {
  const ref = opt('--profile')
  let p = {}
  if (ref) {
    const fp = resolveProfilePath(ref)
    if (!fp) {
      console.error(`AUTO_FAIL perfil nao encontrado: ${ref} (busquei em ${join(DIR, 'profiles')} e ${join(here, 'profiles')})`)
      process.exit(1)
    }
    p = JSON.parse(readFileSync(fp, 'utf8').replace(/^\uFEFF/, ''))
  }
  const accountMapArg = opt('--account-map')
  if (accountMapArg) p.accountMap = JSON.parse(accountMapArg)
  if (opt('--name')) p.name = opt('--name')
  if (opt('--topic')) p.topic = opt('--topic')
  if (opt('--lang')) p.language = opt('--lang')
  if (opt('--voice')) p.voiceId = opt('--voice')
  if (opt('--facebook-page')) p.facebookPageId = opt('--facebook-page')
  if (opt('--queries')) p.queries = JSON.parse(opt('--queries'))
  if (opt('--min-score')) p.minScore = Number(opt('--min-score'))

  if (!p.accountMap || !Object.keys(p.accountMap).length) {
    console.error('AUTO_FAIL informe --profile <slug|caminho.json> ou --account-map \'{"youtube":["..."]}\'')
    process.exit(1)
  }
  p.name = p.name || ref || 'Canal'
  p.slug = p.slug || slugify(ref ? basename(ref, '.json') : p.name)
  p.topic = p.topic || 'gameplay'
  p.language = p.language || 'pt-BR'
  p.voiceEngine = p.voiceEngine || (p.voiceId ? 'eleven' : 'edge')
  p.voiceId = p.voiceId || 'pt-BR-AntonioNeural'
  p.minScore = Number(p.minScore) || 80
  p.minViews = Number(opt('--min-views') || p.minViews || 30000)
  p.minDurationSec = Number(p.minDurationSec) || 3600
  p.hashtags = Array.isArray(p.hashtags) && p.hashtags.length ? p.hashtags : ['#cortes', '#shorts']
  p.queries = Array.isArray(p.queries) && p.queries.length
    ? p.queries
    : [`ytsearch40:${p.topic} live`, `ytsearch40:${p.topic} ao vivo`, `ytsearchdate40:${p.topic} live ${p.language.toLowerCase()}`, `ytsearch30:gameplay ${p.topic} live completa`]
  return p
}

const sh = (cmdBin, a, o = {}) => new Promise((res, rej) => {
  const p = spawn(cmdBin, a, { windowsHide: true, ...o })
  let out = '', err = ''
  p.stdout.on('data', (d) => { out += d; if (o.echo) process.stdout.write(d) })
  p.stderr.on('data', (d) => (err += d))
  p.on('error', rej)
  p.on('close', (c) => (c === 0 ? res({ out, err }) : rej(new Error(`${basename(cmdBin)} ${c}: ${(err || out).split('\n').slice(-5).join(' | ')}`))))
})

async function llm(system, user, images = []) {
  const content = images.length ? [{ type: 'text', text: user }, ...images.map((b64) => ({ type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } }))] : user
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, temperature: 0.4, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content }] }),
  })
  const j = await r.json()
  if (!r.ok) throw new Error(`LLM ${r.status}: ${JSON.stringify(j).slice(0, 300)}`)
  return JSON.parse(j.choices[0].message.content)
}

// ---------- 0. list official connected accounts from DarkTube ----------
async function listAccounts() {
  const token = authToken()
  if (!token) throw new Error('DARKTUBE_TOKEN ou DARKTUBE_MCP_SECRET ausente')
  const r = await fetch(`${BASE}/api/dark-clips/post-ready`, { headers: { Authorization: `Bearer ${token}` } })
  const j = await r.json()
  if (!r.ok || !j.success) throw new Error(`Falha ao consultar contas (${r.status}): ${JSON.stringify(j).slice(0, 200)}`)
  console.log(JSON.stringify(j, null, 2))
}

function loadState(slug) {
  const stateDir = join(DIR, 'state')
  mkdirSync(stateDir, { recursive: true })
  const statePath = join(stateDir, `${slug}.json`)
  const legacyPath = join(DIR, `${slug}_state.json`)
  let data = { used: {}, posts: [] }
  if (existsSync(statePath)) data = JSON.parse(readFileSync(statePath, 'utf8').replace(/^\uFEFF/, ''))
  else if (existsSync(legacyPath)) data = JSON.parse(readFileSync(legacyPath, 'utf8').replace(/^\uFEFF/, ''))
  const save = () => writeFileSync(statePath, JSON.stringify(data, null, 1))
  return { state: data, saveState: save, statePath }
}

// ---------- 1. mine ----------
async function mine(profile, state) {
  log(`@@progress 0/5\n[1/5] mineracao (${profile.name}): lives de ${profile.topic} com muita visualizacao`)
  const seen = new Map()
  const cookiesFile = [process.env.YTDLP_COOKIES, join(DIR, 'cookies.txt')].find((p) => p && existsSync(p))
  const cookiesBrowser = process.env.YTDLP_COOKIES_BROWSER || (!cookiesFile && existsSync(join(process.env.LOCALAPPDATA || '', 'Vivaldi', 'User Data')) ? 'vivaldi' : '')
  const ytdlpBase = [
    '--js-runtimes', `node:${process.execPath}`,
    ...(cookiesFile ? ['--cookies', cookiesFile] : cookiesBrowser ? ['--cookies-from-browser', cookiesBrowser] : []),
  ]
  for (const q of profile.queries) {
    const { out } = await sh('python', ['-m', 'yt_dlp', ...ytdlpBase, '--flat-playlist', '--add-header', 'Accept-Language:pt-BR,pt;q=0.9', '--extractor-args', 'youtube:lang=pt', '-J', q]).catch(() => ({ out: '{}' }))
    for (const e of JSON.parse(out.replace(/^\uFEFF/, '') || '{}').entries || []) if (e.id && !seen.has(e.id)) seen.set(e.id, e)
  }
  const isPt = /^pt/i.test(profile.language)
  const PT = /[ãõçáéíóúâêô]|\b(ao vivo|jogando|explorando|hoje|pra|voc[eê]|primeira|zerando|com|do|da|no|na|dia|inicio|in[ií]cio|vamos|parte|epis[oó]dio|pt-?br|br|alanzoka|gaules|cellbit|coringa|paulinho|jazzghost|loud|brksedu|davy\s*jones|smzinho|casimiro|games\s*eduuu|lipao|nobru|piuzinho|mount|felps)\b/i
  const NO_TRAILER = /\b(trailers?|teasers?|official reveal|react(?:ing)? (?:to|ao|do) trailer|an[aá]lise (?:do|de) trailer|trailer breakdown)\b/i
  const pool = [...seen.values()].filter((e) =>
    !NO_TRAILER.test(e.title || '') &&
    (!isPt || PT.test(`${e.title || ''} ${e.channel || ''} ${e.uploader || ''}`)) &&
    (e.duration || 0) >= profile.minDurationSec &&
    (e.view_count || 0) >= profile.minViews &&
    e.live_status !== 'is_live' &&
    !(state.used[e.id]?.skip || (state.used[e.id]?.ranges?.length || 0) >= 3)
  )
  pool.sort((a, b) => b.view_count - a.view_count)
  log(`  ${seen.size} videos vistos, ${pool.length} lives elegiveis (>=${Math.round(profile.minDurationSec / 60)}m, >=${profile.minViews} views, nao usadas)`)
  if (!pool.length) throw new Error('mineracao sem live elegivel')
  const limit = Number(opt('--pool') || 25)
  const perChannel = new Map()
  const diverse = []
  for (const e of pool) {
    const ch = (e.channel || e.uploader || e.id).toLowerCase()
    const n = perChannel.get(ch) || 0
    if (n < 2) { diverse.push(e); perChannel.set(ch, n + 1) }
    if (diverse.length >= limit) break
  }
  const top = (diverse.length ? diverse : pool.slice(0, limit)).map((e) => ({ id: e.id, title: e.title, channel: e.channel || e.uploader, views: e.view_count, min: Math.round(e.duration / 60) }))
  const extraRules = profile.nicheRules ? ` ${profile.nicheRules}` : ''
  const maxPick = Math.max(5, Number(opt('--tries') || 6))
  const pick = await llm(`Voce escolhe lives para o canal "${profile.name}" (cortes comentados sobre ${profile.topic} em ${profile.language}). Responda JSON.`,
    `Candidatos:\n${JSON.stringify(top)}\n\nRegras: somente live de conteudo real de ${profile.topic} (nao trailer, nao react de trailer, nao noticia, nao outro jogo/tema), falada em ${profile.language} (outros idiomas = EXCLUIR, mesmo com muitas views).${extraRules} Diversifique os canais/streamers (evite repetir sempre o mesmo criador). Ordene da melhor para a pior pela chance de render cortes engracados/virais (views altas ajudam). JSON: {"ranked":[{"id":"...","why":"..."}]} com no maximo ${maxPick}.`)
  const ranked = (pick.ranked || []).filter((r) => seen.has(r.id))
  if (!ranked.length) throw new Error(`nenhuma live de ${profile.topic} em ${profile.language} aprovada na mineracao`)
  log('  escolhidas:', ranked.map((r) => `${r.id} (${seen.get(r.id).title?.slice(0, 50)})`).join(' | '))
  return ranked.map((r) => seen.get(r.id))
}

// ---------- 2. build ----------
function assWords(file) {
  const secs = (t) => { const [h, m, s] = t.split(':'); return +h * 3600 + +m * 60 + +s }
  const words = []
  for (const l of readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!l.startsWith('Dialogue: 2,')) continue
    const p = l.split(','); const m = l.match(/\\c&H00E6FF&[^}]*\}([^{]+)/)
    if (m) words.push([+secs(p[1]).toFixed(2), m[1].trim()])
  }
  return words
}

async function build(live, profile, state) {
  const url = `https://www.youtube.com/watch?v=${live.id}`
  log(`@@progress 1/5\n[2/5] varredura da live ${live.id}: ${live.title}`)
  await sh('node', [join(here, 'live-cuts.mjs'), 'scan', url])
  const cj = JSON.parse(readFileSync(join(DIR, 'live', live.id, 'candidates.json'), 'utf8'))
  if (/^pt/i.test(profile.language) && !cj.subs) throw new Error(`live ${live.id} sem legenda automatica em portugues (provavelmente outro idioma)`)
  const usedRanges = state.used[live.id]?.ranges || []
  const cands = cj.cand.filter((c) => !usedRanges.some(([a, b]) => c.start < b && c.end > a)).slice(0, 15)
  const choice = await llm(`Voce e editor viral do canal "${profile.name}" (cortes comentados de alto impacto sobre ${profile.topic}). Responda JSON.`,
    `Live: "${cj.title}" de ${cj.channel} (${Math.round(cj.duration / 60)} min).\nJanelas candidatas (inicio/fim em segundos, score de audiencia, texto da legenda automatica):\n${JSON.stringify(cands.map((c) => ({ start: c.start, end: c.end, score: c.score, heat: +c.heat.toFixed(2), peaks: c.peaks, text: c.text })))}\n\nEscolha UM momento REALMENTE IMPACTANTE e VIRAL de GAMEPLAY de ${profile.topic} — priorize perseguicoes policiais, explosoes, acidentes absurdos, sustos, bugs bizarros, falhas hilarias ou reacoes explosivas com score/heat/peaks altos (EVITE minigames mornos, cutscenes paradas, dialogos lentos ou conversa com chat). O trecho precisa prender atencao nos 3 primeiros segundos e se entender sozinho. Defina inicio e fim (45 a 70 s, pode estender a janela para antes/depois). Titulo curto e chamativo em ${profile.language} (max 45 caracteres, sem mentir). JSON: {"start":n,"end":n,"title":"...","slug":"palavra_curta","why":"..."}`)
  const start = Math.max(0, Math.round(choice.start)), end = Math.round(Math.min(cj.duration, Math.max(choice.end, start + 45), start + 75))
  const slug = String(choice.slug || 'corte').toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24)
  const name = `auto_${slug}`
  log(`  momento: ${start}-${end}s "${choice.title}" (${choice.why})`)
  log('@@progress 2/5\n[3/5] construcao: corte 9:16 + narracao comentada')
  const credit = '@' + String(cj.channel || 'streamer').replace(/\s+/g, '').toLowerCase()
  const mk = await sh('node', [join(here, 'live-cuts.mjs'), 'make', url, String(start), String(end), '--title', choice.title, '--name', name])
  const cam = (() => { try { return JSON.parse(mk.out.match(/rosto: (.*)/)[1]).cam || null } catch { return null } })()
  const w = join(DIR, 'live', live.id, name)
  const words = assWords(join(w, 'c.ass'))
  const dur = end - start
  const voiceHint = profile.voiceEngine === 'eleven'
    ? 'com marcacao de emocao do ElevenLabs no inicio de cada uma ([excited]); sem [laughs];'
    : 'sem marcacoes entre colchetes;'
  const previewSheet = join(DIR, 'out', `cut_${name}_quadros.png`)
  const previewImg = existsSync(previewSheet) ? [readFileSync(previewSheet).toString('base64')] : []
  const script = await llm(`Voce escreve a narracao viral do canal "${profile.name}": um narrador jovem, energico e direto em ${profile.language} que cria retencao nos 3 primeiros segundos e comenta o que aparece na tela. Responda JSON.`,
    `Live de ${cj.channel}, titulo do corte: "${choice.title}". Duracao ${dur}s.\nA imagem anexa e a prancha de quadros do corte (camera do streamer em cima, cena do jogo embaixo). Descreva acoes, veiculos, personagens e reacoes CONCRETAS que voce ve nos quadros e na fala — NUNCA use frases vagas como "momento imperdivel", "que doideira", "vibe" ou "olha a treta" sem explicar o fato especifico da tela.\nFala do streamer com tempo (s, palavra):\n${JSON.stringify(words)}\n\nEscreva 3 falas curtas e impactantes em ${profile.language} (cada uma 14 a 28 palavras), ${voiceHint} sem inventar fatos que nao estao na imagem nem na fala:\n- intro: gancho forte de retencao nos primeiros 3s mostrando a tensao/acao concreta da tela sem entregar o desfecho;\n- pause: comentario energico no meio sobre o detalhe visual ou erro/virada concreta antes do climax; diga em que segundo pausar (entre 35% e 65% do corte, num fim de frase do streamer);\n- outro: reacao forte ao desfecho concreto + pergunta direta/provocativa para gerar comentarios.\nJSON: {"intro":"...","pause_at":n,"pause":"...","outro":"...","caption":"legenda do post (2 linhas, gancho forte + pergunta, emojis ok, credite ${credit})","hashtags":${JSON.stringify(profile.hashtags)}}`, previewImg)
  const at = Math.min(Math.max(Number(script.pause_at) || dur / 2, dur * 0.3), dur * 0.7)
  const plan = {
    voice: profile.voiceId, engine: profile.voiceEngine, stability: 0.5, seed: 4242, blur: 5, cam,
    segments: [{ say: script.intro, at: Math.min(dur - 1, dur * 0.6) }, { clip: [0, +at.toFixed(1)] }, { say: script.pause, at: +at.toFixed(1) }, { clip: [+at.toFixed(1), dur] }, { say: script.outro, at: dur - 1 }],
  }
  writeFileSync(join(w, 'plan_auto.json'), JSON.stringify(plan, null, 1))
  const outDir = join(DIR, 'out')
  mkdirSync(outDir, { recursive: true })
  const out = join(outDir, `${profile.slug}_${live.id}_${slug}.mp4`)
  await sh('python', ['-I', join(here, 'commented_cut.py'), w, join(w, 'plan_auto.json'), out], { env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
  return { live, cj, choice, script, plan, out, start, end, w, credit, words }
}

// ---------- 3. audit (blocks posting) ----------
async function audit(b, profile) {
  log('@@progress 3/5\n[4/5] auditoria')
  const fails = []
  const probe = JSON.parse((await sh('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', b.out])).out)
  const v = probe.streams.find((s) => s.codec_type === 'video'), d = +probe.format.duration
  if (!v || v.width !== 1080 || v.height !== 1920) fails.push('resolucao diferente de 1080x1920')
  if (!probe.streams.some((s) => s.codec_type === 'audio')) fails.push('sem audio')
  if (d < 50 || d > 150) fails.push(`duracao fora de 50-150 s (${d.toFixed(0)} s)`)
  const det = (await sh('ffmpeg', ['-hide_banner', '-i', b.out, '-vf', 'blackdetect=d=1.5:pix_th=0.08', '-af', 'silencedetect=n=-45dB:d=2.5', '-f', 'null', '-'])).err
  if (/black_start/.test(det)) fails.push('tela preta >1,5 s')
  if (/silence_start/.test(det)) fails.push('silencio >2,5 s')
  const sheet = b.out.replace(/\.mp4$/, '_quadros.png')
  const img = existsSync(sheet) ? readFileSync(sheet).toString('base64') : null
  const verdict = await llm(`Voce e o auditor final do canal "${profile.name}". Seja rigoroso: na duvida, reprove. Contexto temporal: estamos em dezembro de 2026 e GTA 6 ja foi lancado oficialmente, portanto NAO reprove alegando que o jogo ainda nao lancou. Responda JSON.`,
    `Live original: "${b.cj.title}" (${b.cj.channel}). Titulo do corte: "${b.choice.title}". Narracao: ${JSON.stringify({ intro: b.script.intro, pause: b.script.pause, outro: b.script.outro })}. Legenda do post: ${JSON.stringify(b.script.caption)}. Fala do streamer: ${JSON.stringify(b.words.map((x) => x[1]).join(' ').slice(0, 1500))}.\nA imagem e uma prancha de quadros do video final (9:16: camera do streamer em cima, conteudo embaixo, legenda amarela/branca).\nCheque: (1) e conteudo real de ${profile.topic} (nao trailer/noticia); (2) a narracao comenta de verdade e nao inventa fatos; (3) sem spoiler de final/cinematica de historia; (4) titulo honesto; (5) credito ao streamer presente na legenda do post (nao exige credito dentro do video); (6) sem conteudo sexual, odio ou ofensa grave na fala/legenda; (7) layout ok (camera em cima, conteudo embaixo, legenda legivel, nada cortado de forma estranha); (8) idioma ${profile.language}; (9) o MOMENTO e de fato engracado, surpreendente ou impressionante e se entende sozinho (conversa banal, streamer falando da hora, lendo chat ou esperando = reprovar); (10) a narracao e especifica sobre o que acontece na tela (frases genericas tipo "imperdivel", "vibe", "momento perfeito" sem fato concreto = reprovar). Os itens 9 e 10 pesam tanto quanto os outros.\nJSON: {"approved":bool,"score":0-100,"issues":["..."]}`, img ? [img] : [])
  if (!verdict.approved || verdict.score < profile.minScore) fails.push(...(verdict.issues?.length ? verdict.issues : [`auditoria IA reprovou (nota ${verdict.score})`]))
  const report = { ok: !fails.length, score: verdict.score, fails, issues: verdict.issues || [] }
  writeFileSync(b.out.replace(/\.mp4$/, '_auditoria.json'), JSON.stringify(report, null, 1))
  log(`  auditoria: ${report.ok ? 'APROVADO' : 'REPROVADO'} (nota ${verdict.score})${fails.length ? ' -> ' + fails.join('; ') : ''}`)
  return report
}

// ---------- 4. post ----------
function resolveNextPublishAt(timesVal) {
  const arr = Array.isArray(timesVal) ? timesVal : String(timesVal || '').split(/[\r\n,]+/)
  const list = arr.map((s) => s.trim().match(/^(\d{1,2}):(\d{2})$/)).filter(Boolean).map((m) => ({ h: Math.min(23, +m[1]), m: Math.min(59, +m[2]) }))
  if (!list.length) return ''
  const now = new Date(), minTarget = new Date(now.getTime() + 15 * 60000), cands = []
  for (let day = 0; day <= 1; day++) for (const { h, m } of list) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, h, m, 0, 0)
    if (d >= minTarget) cands.push(d)
  }
  cands.sort((a, b) => a - b)
  return cands[0] ? cands[0].toISOString() : ''
}

function saveScheduleHint(postId, publishAt) {
  if (!postId || !publishAt) return
  const fp = join(DIR, 'schedule_queue.json')
  let list = []
  try { if (existsSync(fp)) list = JSON.parse(readFileSync(fp, 'utf8')) } catch {}
  const cutoff = Date.now() - 48 * 3600000
  list = (Array.isArray(list) ? list : []).filter((x) => x && x.postId !== postId && new Date(x.at || 0).getTime() > cutoff)
  list.push({ postId, publishAt, at: new Date().toISOString() })
  writeFileSync(fp, JSON.stringify(list, null, 1))
}

async function post(b, profile, accountsPayload) {
  log('@@progress 4/5\n[5/5] postagem pelo DarkTube')
  const publishAt = opt('--publish-at') || (profile.scheduleEnabled ? resolveNextPublishAt(profile.publishTimes) : '')
  const fd = new FormData(); const name = basename(b.out)
  fd.append('file', new Blob([readFileSync(b.out)], { type: 'video/mp4' }), name); fd.append('filename', name)
  const up = await (await fetch(`${BASE}/api/storage/upload`, { method: 'POST', body: fd })).json()
  if (!up.success) throw new Error('upload falhou: ' + JSON.stringify(up).slice(0, 200))
  const title = `${b.choice.title} #shorts`.slice(0, 100)
  const r = await fetch(`${BASE}/api/dark-clips/post-ready`, {
    method: 'POST', headers: { Authorization: `Bearer ${authToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ videoUrl: `/api/storage/${up.filename}`, title, caption: b.script.caption, hashtags: b.script.hashtags || profile.hashtags, ...accountsPayload, ...(publishAt ? { publishAt } : {}), dispatchNow: true }),
  })
  const j = await r.json()
  if (!j.success) throw new Error('post-ready falhou: ' + JSON.stringify(j).slice(0, 200))
  if (publishAt) {
    saveScheduleHint(j.postId, publishAt)
    log(`  agendamento YouTube definido para: ${new Date(publishAt).toLocaleString('pt-BR')}`)
  }
  return j.postId
}

// ---------- run ----------
async function run() {
  const profile = loadProfile()
  const networks = (opt('--networks') ? opt('--networks').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) : Object.keys(profile.accountMap)).filter((n) => profile.accountMap[n])
  if (!networks.length) { console.error(`AUTO_FAIL rede fora do perfil ${profile.name}: ${opt('--networks')}`); process.exit(1) }
  const accountsPayload = {
    targetAccounts: networks,
    accountMap: Object.fromEntries(networks.map((n) => [n, profile.accountMap[n]])),
    ...(networks.includes('facebook') && profile.facebookPageId ? { facebookPageId: profile.facebookPageId } : {}),
  }
  const { state, saveState } = loadState(profile.slug)
  const lives = opt('--url') ? [{ id: (opt('--url').match(/(?:v=|youtu\.be\/|live\/)([\w-]{11})/) || [])[1], title: '(manual)' }] : await mine(profile, state)
  let last
  for (const live of lives.slice(0, Number(opt('--tries') || 3))) {
    try {
      const b = await build(live, profile, state)
      const rep = await audit(b, profile)
      state.used[live.id] = { ranges: [...(state.used[live.id]?.ranges || []), [b.start, b.end]], at: new Date().toISOString() }
      saveState()
      if (!rep.ok) {
        const reason = rep.fails.join('; ')
        if (/nao e|não é de GTA|outro jogo|outro idioma/i.test(reason)) {
          state.used[live.id].skip = 'tema_ou_idioma'
          saveState()
        }
        last = `auditoria reprovou ${basename(b.out)}: ${reason}`
        log('  NAO POSTADO.')
        continue
      }
      if (flag('--dry')) { log(`AUTO_OK (ensaio, nao postado) ${b.out}`); return }
      const postId = await post(b, profile, accountsPayload)
      state.posts.push({ postId, live: live.id, file: basename(b.out), title: b.choice.title, networks, at: new Date().toISOString() }); saveState()
      log(`@@progress 5/5\nAUTO_OK postado postId=${postId} ${b.out}`)
      return
    } catch (e) {
      last = e.message
      if (/Sign in to confirm your age|sem legenda automatica/i.test(last)) {
        state.used[live.id] = { ...(state.used[live.id] || { ranges: [] }), skip: /age/i.test(last) ? 'idade' : 'sem_legenda', at: new Date().toISOString() }
        saveState()
      }
      log('  falha:', e.message)
    }
  }
  throw new Error(last || 'nada produzido')
}

if (cmd === 'accounts') {
  listAccounts().catch((e) => { console.error('AUTO_FAIL', e.message); process.exit(1) })
} else if (cmd === 'run') {
  run().catch((e) => { console.error('AUTO_FAIL', e.message); process.exit(1) })
} else {
  console.error('uso: node auto-cuts.mjs accounts | run --profile <slug|caminho.json> [--networks youtube,facebook,tiktok] [--url <live>] [--dry] [--min-views N]')
  process.exit(1)
}
