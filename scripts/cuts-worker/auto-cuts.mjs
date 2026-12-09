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
const MODEL = process.env.CUTS_LLM_MODEL || 'gpt-5.4-mini'
const LLM_PROVIDER = (process.env.CUTS_LLM_PROVIDER || 'local').toLowerCase() // 'local' (usa a rotacao dinamica do Cockpit na maquina, custo $0 de API) ou 'openai' (servidor DarkTube)
const LOCAL_ENGINES_ALL = ['agy', 'agy-claude', 'claude']
const LOCAL_CHAIN_OVERRIDE = process.env.CUTS_LOCAL_CHAIN ? process.env.CUTS_LOCAL_CHAIN.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) : null
const COCKPIT_QUOTA_FILE = process.env.COCKPIT_QUOTA_FILE || join(homedir(), 'Documents', 'project', 'Agentes de Desenvolvimento', 'cockpit', 'data', 'quota.json')
const COCKPIT_URL = (process.env.COCKPIT_URL || 'http://127.0.0.1:3333').replace(/\/+$/, '')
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
  if (p.voiceEngine === 'eleven') {
    if (!p.voiceId) { console.error('AUTO_FAIL perfil com voiceEngine=eleven exige voiceId fixo (nunca usar voz alternativa)'); process.exit(1) }
    if (!process.env.ELEVENLABS_API_KEY) { console.error('AUTO_FAIL ELEVENLABS_API_KEY ausente — bloqueado fallback silencioso para outra voz'); process.exit(1) }
  }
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

function extractJson(txt) {
  const s = String(txt || '').trim()
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const raw = fenced ? fenced[1].trim() : s
  const i = raw.indexOf('{'), j = raw.lastIndexOf('}')
  return JSON.parse(i >= 0 && j > i ? raw.slice(i, j + 1) : raw)
}

const QUOTA_ERR_RE = /(you'?ve hit your[^\n]{0,40}limit|weekly limit|usage limit|rate limit|limit reached|quota (?:exceeded|exhausted)|resource[_ ]exhausted|out of credits|credit balance|insufficient (?:quota|credits)|cota (?:excedida|esgotada)|(?:http|status|error)[ :]*429|(?:individual )?quota reached|upgrade your subscription)/i
const skippedLocalEngines = new Set()

function resolveLocalExe(kind) {
  const pathDirs = String(process.env.PATH || '').split(process.platform === 'win32' ? ';' : ':').filter(Boolean)
  const candidates = []
  if (kind === 'agy') {
    if (process.env.COCKPIT_AGY_EXE) candidates.push(process.env.COCKPIT_AGY_EXE)
    if (process.env.LOCALAPPDATA) candidates.push(join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe'))
    candidates.push(join(homedir(), 'AppData', 'Local', 'agy', 'bin', 'agy.exe'))
    for (const d of pathDirs) candidates.push(join(d, process.platform === 'win32' ? 'agy.exe' : 'agy'))
  } else if (kind === 'claude') {
    if (process.env.COCKPIT_CLAUDE_EXE) candidates.push(process.env.COCKPIT_CLAUDE_EXE)
    if (process.env.APPDATA) candidates.push(join(process.env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'))
    for (const d of pathDirs) candidates.push(join(d, process.platform === 'win32' ? 'claude.exe' : 'claude'))
  }
  return candidates.find((p) => p && existsSync(p)) || null
}

function readCockpitQuotaBlocks() {
  try {
    if (!existsSync(COCKPIT_QUOTA_FILE)) return {}
    const d = JSON.parse(readFileSync(COCKPIT_QUOTA_FILE, 'utf8'))
    const now = Date.now(), out = {}
    for (const [k, v] of Object.entries(d || {})) if (v && v.until > now) out[k] = v
    return out
  } catch { return {} }
}

async function fetchCockpitLiveState() {
  const blocks = {}, usedPct = {}
  try {
    const r = await fetch(`${COCKPIT_URL}/api/usage`, { signal: AbortSignal.timeout(1500) })
    if (!r.ok) return { blocks, usedPct }
    const j = await r.json()
    for (const name of LOCAL_ENGINES_ALL) {
      const lim = j?.limits?.[name] || j?.[name]?.limit
      if (lim && lim.blocked) blocks[name] = lim.reason || 'cota esgotada'
      const pct = Number(lim?.pct ?? j?.[name]?.weekly?.pct ?? j?.[name]?.session?.pct)
      if (Number.isFinite(pct)) usedPct[name] = pct
    }
  } catch { /* Cockpit offline: usa apenas quota.json + deteccao reativa */ }
  return { blocks, usedPct }
}

function parseAgyOutput(raw) {
  const lines = String(raw || '').trim().split(/\r?\n/).reverse()
  for (const l of lines) {
    const t = l.trim()
    if (!t.startsWith('{')) continue
    try {
      const o = JSON.parse(t)
      const res = o?.event === 'result' && o.result ? o.result : o
      if (res && (res.status || res.response !== undefined)) return res
    } catch {}
  }
  return { status: 'SUCCESS', response: String(raw || '') }
}

async function runSingleLocalEngine(engine, prompt, tmpImgs) {
  const isAgy = engine === 'agy' || engine === 'agy-claude'
  const exe = resolveLocalExe(isAgy ? 'agy' : 'claude')
  if (!exe) throw new Error(`${engine} nao encontrado nesta maquina`)

  const cliArgs = isAgy
    ? [
        '-p', prompt,
        '--output-format', 'json',
        '--model', engine === 'agy-claude'
          ? (process.env.CUTS_AGY_CLAUDE_MODEL || 'claude-sonnet-4-6')
          : (process.env.CUTS_AGY_MODEL || 'gemini-4-hydrogen-medium'), // minimo Hydrogen (3.8 Flash removido)
        '--disable-slash-commands',
      ]
    : ['-p', prompt, '--output-format', 'text', ...(tmpImgs.length ? ['--allowedTools', 'Read'] : [])]

  const { out, err, code } = await new Promise((resolve, reject) => {
    const child = spawn(exe, cliArgs, { windowsHide: true, shell: false, cwd: DIR })
    let out = '', err = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    child.on('error', reject)
    child.on('close', (code) => resolve({ out, err, code }))
  })

  if (isAgy) {
    const parsed = parseAgyOutput(out)
    const errText = parsed.error || err || out
    if (code !== 0 || parsed.status === 'ERROR') {
      const e = new Error(`${engine} ${code}: ${String(errText).slice(-240)}`)
      e.isQuota = QUOTA_ERR_RE.test(String(errText))
      throw e
    }
    const resp = String(parsed.response || '').trim()
    if (!resp) throw new Error(`${engine} retornou response vazio${parsed.denied_actions?.length ? ' (acao negada)' : ''}`)
    return resp
  }
  if (code !== 0) {
    const errText = err || out
    const e = new Error(`claude ${code}: ${String(errText).slice(-240)}`)
    e.isQuota = QUOTA_ERR_RE.test(String(errText))
    throw e
  }
  const resp = String(out || '').trim()
  if (!resp) throw new Error('claude retornou saida vazia')
  return resp
}

async function llmLocalRotated(system, user, images = [], validate = null) {
  const tmpImgs = []
  let imgNote = ''
  if (images.length) {
    mkdirSync(join(DIR, 'tmp'), { recursive: true })
    for (let k = 0; k < images.length; k++) {
      const p = join(DIR, 'tmp', `llm_img_${Date.now()}_${k}.png`)
      writeFileSync(p, Buffer.from(images[k], 'base64'))
      tmpImgs.push(p)
    }
    imgNote = `\n\nLeia a(s) imagem(ns) do disco antes de responder: ${tmpImgs.join(', ')}`
  }
  const prompt = `${system}\n\n${user}${imgNote}\n\nResponda EXCLUSIVAMENTE com um objeto JSON valido, sem texto fora do JSON.`

  const fileBlocks = readCockpitQuotaBlocks()
  const { blocks: liveBlocks, usedPct } = await fetchCockpitLiveState()
  // Sem ordem fixa: segue dinamicamente a disponibilidade e menor uso de cota do Cockpit no momento
  const dynamicChain = LOCAL_CHAIN_OVERRIDE || [...LOCAL_ENGINES_ALL].sort((a, b) => (usedPct[a] ?? 50) - (usedPct[b] ?? 50))
  const errors = []

  for (const engine of dynamicChain) {
    if (skippedLocalEngines.has(engine)) continue
    if (fileBlocks[engine] || liveBlocks[engine]) {
      const why = liveBlocks[engine] || fileBlocks[engine]?.info || 'cota esgotada'
      log(`  [llm] pulando ${engine} (${String(why).slice(0, 80)}) -> proximo da rotacao`)
      continue
    }
    try {
      const raw = await runSingleLocalEngine(engine, prompt, tmpImgs)
      const data = extractJson(raw)
      if (validate) {
        const errMsg = validate(data)
        if (errMsg) throw new Error(`JSON incompleto (${errMsg})`)
      }
      return data
    } catch (e) {
      errors.push(`${engine}: ${e.message}`)
      if (e.isQuota || /nao encontrado/i.test(e.message)) skippedLocalEngines.add(engine)
      log(`  [llm] ${engine} falhou (${e.message.slice(0, 120)}) -> rotacionando...`)
    }
  }
  throw new Error(`Todos os motores locais da rotacao (${dynamicChain.join(' -> ')}) falharam: ${errors.join(' | ')}`)
}

async function llm(system, user, images = [], modelOverride = null, validate = null) {
  if (LLM_PROVIDER === 'local' || LLM_PROVIDER === 'auto') {
    return llmLocalRotated(system, user, images, validate)
  }
  const mdl = modelOverride || MODEL
  const content = images.length ? [{ type: 'text', text: user }, ...images.map((b64) => ({ type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } }))] : user
  const payload = { model: mdl, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content }] }
  if (!/^gpt-5/i.test(mdl)) payload.temperature = 0.45
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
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
  const ytdlpBase = [
    '--js-runtimes', `node:${process.execPath}`,
    ...(cookiesFile ? ['--cookies', cookiesFile] : []),
  ]
  for (const q of profile.queries) {
    const { out } = await sh('python', ['-m', 'yt_dlp', ...ytdlpBase, '--flat-playlist', '--add-header', 'Accept-Language:pt-BR,pt;q=0.9', '--extractor-args', 'youtube:lang=pt', '-J', q]).catch(() => ({ out: '{}' }))
    for (const e of JSON.parse(out.replace(/^\uFEFF/, '') || '{}').entries || []) if (e.id && !seen.has(e.id)) seen.set(e.id, e)
  }
  const isPt = /^pt/i.test(profile.language)
  const PT = /[ãõçáéíóúâêô]|\b(ao vivo|jogando|explorando|hoje|pra|voc[eê]|primeira|zerando|com|do|da|no|na|dia|inicio|in[ií]cio|vamos|parte|epis[oó]dio|pt-?br|br|alanzoka|gaules|cellbit|coringa|paulinho|jazzghost|loud|brksedu|davy\s*jones|smzinho|casimiro|games\s*eduuu|lipao|nobru|piuzinho|mount|felps)\b/i
  const NO_TRAILER = /\b(trailers?|teasers?|official reveal|react(?:ing)? (?:to|ao|do) trailer|an[aá]lise (?:do|de) trailer|trailer breakdown|vazamento|leaks?|rumor(?:es)?|contagem regressiva|esperando o lan[cç]amento|not[ií]cias?|gta\s*5|gta\s*v\b|gta\s*rp|fivem|cidade alta|compilado)\b/i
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
  const choice = await llm(`Voce e editor viral do canal "${profile.name}" (cortes curtos e comentados de altissima retencao sobre ${profile.topic}). Responda JSON.`,
    `Live: "${cj.title}" de ${cj.channel} (${Math.round(cj.duration / 60)} min).\nJanelas candidatas (inicio/fim em segundos, score de audiencia, texto da legenda automatica):\n${JSON.stringify(cands.map((c) => ({ start: c.start, end: c.end, score: c.score, heat: +c.heat.toFixed(2), peaks: c.peaks, text: c.text })))}\n\nEscolha UM momento CURTO, EXPLOSIVO e VIRAL de GAMEPLAY ATIVA de ${profile.topic} — priorize perseguicoes policiais, explosoes, acidentes absurdos, sustos, bugs bizarros, falhas hilarias ou reacoes explosivas onde o STREAMER ESTEJA FALANDO/GRITANDO/RINDO na legenda (text cheio de fala real + peaks altos). PROIBIDO escolher cutscenes, dialogos de personagens com o streamer mudo, caminhada lenta ou conversa com chat. O trecho precisa prender atencao nos 2 primeiros segundos e se entender sozinho. Defina inicio e fim CURTO: entre 24 e 32 segundos (queremos o video final completo por volta de 38 a 48 segundos, sempre abaixo de 1 minuto para maxima retencao). Titulo curto e honesto em ${profile.language} (max 42 caracteres). JSON: {"start":n,"end":n,"title":"...","slug":"palavra_curta","why":"..."}`, [])
  const start = Math.max(0, Math.round(choice.start)), end = Math.round(Math.min(cj.duration, Math.max(choice.end, start + 24), start + 34))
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
    ? 'com marcacao de emocao alegre/energetica do ElevenLabs no inicio de cada fala ([excited], [laughing] ou [amazed]);'
    : 'sem marcacoes entre colchetes;'
  const previewSheet = join(DIR, 'out', `cut_${name}_quadros.png`)
  const previewImg = existsSync(previewSheet) ? [readFileSync(previewSheet).toString('base64')] : []
  const firstName = cj.channel.split(' ')[0]
  const script = await llm(`Voce e roteirista viral brasileiro (estilo TikTok/Reels/Shorts de altissima energia e humor) do canal "${profile.name}". Escreva com alegria, carisma, ritmo rapido e entonacao empolgada — como um amigo contando uma cena hilaria, NUNCA robotico ou morno. Responda JSON.`,
    `Live de ${cj.channel}, titulo do corte: "${choice.title}". Duracao do trecho: ${dur} segundos.\nA imagem anexa e a prancha de quadros do corte (camera do criador em cima, cena do jogo embaixo). Baseie-se APENAS no que REALMENTE acontece nas imagens e na fala abaixo.\nFala do streamer com tempo (s, palavra):\n${JSON.stringify(words)}\n\nREGRAS DE OURO (se violar, o video e reprovado):\n- PROIBIDO abreviacoes, siglas ou numeros de tempo na fala: NUNCA escreva "40s", "sec", "seg", "min", "NPC", "00:30" ou cite segundos/timestamps no texto falado! Escreva tudo por extenso como se fala em voz alta.\n- PROIBIDO clichês de IA: nunca use "mostrando que", "o personagem principal", "o streamer", "tensao nas alturas", "confusao toda", "cacada frenetica", "momento imperdivel", "que final explosivo", "olha essa virada", "que doideira", "vibe".\n- CRONOLOGIA EXATA: a intro antecipa sem dar spoiler; a pausa comenta o exato instante em que pausou (logo antes do apice); o outro reage ao que ACABOU de acontecer no final (nunca fale no futuro ou fora de ordem sobre algo que ja passou!).\n- Tom alegre, vibrante, empolgado e direto com o espectador usando exclamacoes naturais ("Mano, olha a cara do ${firstName}!", "Voce nao vai acreditar no que ele fez agora!", "Cara, nao tinha como dar certo!").\n\nEscreva 3 falas BEM CURTAS, alegres e afiadas em ${profile.language}, ${voiceHint}\n- intro (8 a 13 palavras, ~3-4s): HOOK explosivo, curioso e empolgado que prende nos primeiros 2 segundos sem entregar o final;\n- pause (8 a 13 palavras, ~3-4s): comentario rapido, engracado e conectado ao segundo exato da pausa (entre 40% e 65% do corte, num fim de frase, preparando o climax);\n- outro (8 a 13 palavras, ~3-4s): reacao alegre/zoeira ao desfecho que acabou de passar + pergunta rapida pros comentarios.\nJSON: {"intro":"...","pause_at":n,"pause":"...","outro":"...","caption":"legenda do post (2 linhas, gancho forte + pergunta, emojis ok, credite ${credit})","hashtags":${JSON.stringify(profile.hashtags)}}`,
    previewImg,
    null,
    (d) => (!d || !String(d.intro || '').trim() || !String(d.pause || '').trim() || !String(d.outro || '').trim()) ? 'faltou intro/pause/outro' : null)
  const sanitizeSpokenPtBr = (txt) => String(txt || '')
    .replace(/\b(\d+)\s*(?:secs?|segs?|s)\b/gi, '$1 segundos')
    .replace(/\b(\d+)\s*mins?\b/gi, '$1 minutos')
    .replace(/\bNPCs\b/g, 'personagens')
    .replace(/\bNPC\b/g, 'personagem')
    .replace(/\(\s*\d{1,2}:\d{2}\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  script.intro = sanitizeSpokenPtBr(script.intro)
  script.pause = sanitizeSpokenPtBr(script.pause)
  script.outro = sanitizeSpokenPtBr(script.outro)
  if (!script.intro || !script.pause || !script.outro) throw new Error('roteiro retornou fala vazia apos sanitizacao')
  const at = Math.min(Math.max(Number(script.pause_at) || dur * 0.5, dur * 0.35), dur * 0.68)
  const rawStab = opt('--stability') ?? process.env.CUTS_ELEVEN_STABILITY ?? profile.stability ?? 0.0
  const stab = Number.isFinite(Number(rawStab)) ? Number(rawStab) : 0.0
  const plan = {
    voice: profile.voiceId, engine: profile.voiceEngine, stability: stab, seed: 4242, blur: 5, cam,
    segments: [{ say: script.intro, at: Math.min(dur - 1, dur * 0.55) }, { clip: [0, +at.toFixed(1)] }, { say: script.pause, at: +at.toFixed(1) }, { clip: [+at.toFixed(1), dur] }, { say: script.outro, at: dur - 0.8 }],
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
  if (d < 26 || d > 59) fails.push(`duracao fora de 26-59 s (${d.toFixed(0)} s)`)
  const det = (await sh('ffmpeg', ['-hide_banner', '-i', b.out, '-vf', 'blackdetect=d=1.5:pix_th=0.08', '-af', 'silencedetect=n=-45dB:d=2.5', '-f', 'null', '-'])).err
  if (/black_start/.test(det)) fails.push('tela preta >1,5 s')
  if (/silence_start/.test(det)) fails.push('silencio >2,5 s')
  const sheet = b.out.replace(/\.mp4$/, '_quadros.png')
  const img = existsSync(sheet) ? readFileSync(sheet).toString('base64') : null
  const verdict = await llm(`Voce e o auditor final do canal "${profile.name}". Seja rigoroso: na duvida, reprove. Contexto temporal: estamos em dezembro de 2026 e GTA 6 ja foi lancado oficialmente, portanto NAO reprove alegando que o jogo ainda nao lancou. Responda JSON.`,
    `Live original: "${b.cj.title}" (${b.cj.channel}). Titulo do corte: "${b.choice.title}". Narracao: ${JSON.stringify({ intro: b.script.intro, pause: b.script.pause, outro: b.script.outro })}. Legenda do post: ${JSON.stringify(b.script.caption)}. Fala do streamer: ${JSON.stringify(b.words.map((x) => x[1]).join(' ').slice(0, 1500))}.\nA imagem e uma prancha de quadros do video final (9:16: camera do streamer em cima, conteudo embaixo, legenda amarela/branca).\nCheque: (1) e conteudo real de ${profile.topic} (nao trailer/noticia); (2) a narracao comenta de verdade e nao inventa fatos; (3) sem spoiler de final/cinematica de historia; (4) titulo honesto; (5) credito ao streamer presente na legenda do post (nao exige credito dentro do video); (6) sem conteudo sexual, odio ou ofensa grave na fala/legenda; (7) layout ok (camera em cima, conteudo embaixo, legenda legivel, nada cortado de forma estranha); (8) idioma ${profile.language}; (9) o MOMENTO e de fato engracado, surpreendente ou impressionante e se entende sozinho (conversa banal, streamer falando da hora, lendo chat ou esperando = reprovar); (10) a narracao e especifica sobre o que acontece na tela (frases genericas tipo "imperdivel", "vibe", "momento perfeito" sem fato concreto = reprovar). Os itens 9 e 10 pesam tanto quanto os outros.\nJSON: {"approved":bool,"score":0-100,"issues":["..."]}`,
    img ? [img] : [],
    null,
    (d) => (!d || typeof d.approved !== 'boolean' || !Number.isFinite(Number(d.score))) ? 'faltou approved/score' : null)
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

async function postExisting() {
  const profile = loadProfile()
  const file = opt('--file')
  if (!file || !existsSync(file)) { console.error(`AUTO_FAIL arquivo nao encontrado: ${file}`); process.exit(1) }
  const title = opt('--title') || basename(file, '.mp4').replace(/[_-]+/g, ' ').trim()
  const caption = opt('--caption') || `${title} #shorts`
  const hashtags = opt('--hashtags') ? opt('--hashtags').split(',').map((s) => s.trim()).filter(Boolean) : profile.hashtags
  const networks = (opt('--networks') ? opt('--networks').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) : Object.keys(profile.accountMap)).filter((n) => profile.accountMap[n])
  if (!networks.length) { console.error(`AUTO_FAIL rede fora do perfil ${profile.name}: ${opt('--networks')}`); process.exit(1) }
  const accountsPayload = {
    targetAccounts: networks,
    accountMap: Object.fromEntries(networks.map((n) => [n, profile.accountMap[n]])),
    ...(networks.includes('facebook') && profile.facebookPageId ? { facebookPageId: profile.facebookPageId } : {}),
  }
  const b = { out: file, choice: { title }, script: { caption, hashtags } }
  const postId = await post(b, profile, accountsPayload)
  const { state, saveState } = loadState(profile.slug)
  state.posts.push({ postId, live: opt('--live') || '', file: basename(file), title, networks, at: new Date().toISOString() })
  saveState()
  log(`@@progress 5/5\nAUTO_OK postado postId=${postId} redes=${networks.join(',')} ${file}`)
}

async function runAgentLoop() {
  let localCfg = {}
  for (const cfgPath of [join(DIR, 'config.json'), join(dirname(process.argv[1]), '..', 'config.json'), join(dirname(process.argv[1]), 'config.json')]) {
    if (existsSync(cfgPath)) {
      try { localCfg = JSON.parse(readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, '')); break } catch {}
    }
  }
  const baseUrl = (opt('--base-url') || process.env.DARKTUBE_BASE_URL || localCfg.baseUrl || 'https://darktube.fjt-solutions.com').replace(/\/$/, '')
  const token = opt('--token') || process.env.DARKTUBE_API_KEY || process.env.DARKTUBE_MCP_SECRET || localCfg.apiKey || ''
  if (!token) { console.error('AUTO_FAIL defina DARKTUBE_API_KEY (token dtk_... da conta), --token ou config.json'); process.exit(1) }
  if (!process.env.DARKTUBE_API_KEY) process.env.DARKTUBE_API_KEY = token
  if (!process.env.DARKTUBE_BASE_URL) process.env.DARKTUBE_BASE_URL = baseUrl
  const workerId = opt('--worker-id') || `agent_${process.env.COMPUTERNAME || process.env.HOSTNAME || 'local'}`
  const pollMs = Math.max(2000, Number(opt('--interval-ms') || localCfg.pollIntervalMs || 5000))
  const once = flag('--once')
  const endpoint = `${baseUrl}/api/dark-clips/clipper-v4/worker`
  const headers = { 'content-type': 'application/json', authorization: `Bearer ${token}` }

  const callWorkerApi = async (payload) => {
    const r = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(payload) })
    const txt = await r.text()
    let data = {}
    try { data = JSON.parse(txt) } catch { data = { raw: txt } }
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${data.error || txt.slice(0, 200)}`)
    return data
  }

  log(`[Agente Local] Conectado em ${baseUrl} como "${workerId}" (polling ${pollMs}ms)...`)
  while (true) {
    try {
      const { job } = await callWorkerApi({ action: 'claim', workerId })
      if (!job) {
        if (once) { log('[Agente Local] Nenhum job na fila (--once). Encerrando.'); return }
        await new Promise((r) => setTimeout(r, pollMs))
        continue
      }

      log(`[Agente Local] Job assumido: ${job.id} (${job.action} · perfil=${job.profile})`)
      const p = job.payload || {}
      let profileArg = job.profile
      if (p.profileConfig && typeof p.profileConfig === 'object') {
        const profDir = join(DIR, 'profiles')
        mkdirSync(profDir, { recursive: true })
        const syncedPath = join(profDir, `${job.profile}.json`)
        writeFileSync(syncedPath, JSON.stringify(p.profileConfig, null, 2), 'utf8')
        profileArg = syncedPath
      }
      const childArgs = [process.argv[1], job.action, '--profile', profileArg]
      if (job.action === 'run') {
        if (p.dry !== false) childArgs.push('--dry')
        if (p.url) childArgs.push('--url', String(p.url))
        if (Array.isArray(p.networks) && p.networks.length) childArgs.push('--networks', p.networks.join(','))
        if (p.stability !== undefined && p.stability !== null) childArgs.push('--stability', String(p.stability))
      } else if (job.action === 'post') {
        const filePath = p.filename && existsSync(p.filename) ? p.filename : join(DIR, 'out', basename(String(p.filename || '')))
        childArgs.push('--file', filePath)
        if (p.title) childArgs.push('--title', String(p.title))
        if (p.caption) childArgs.push('--caption', String(p.caption))
        if (p.liveId) childArgs.push('--live', String(p.liveId))
        if (Array.isArray(p.hashtags) && p.hashtags.length) childArgs.push('--hashtags', p.hashtags.join(','))
        if (Array.isArray(p.networks) && p.networks.length) childArgs.push('--networks', p.networks.join(','))
      }

      let outputFile = null
      let postId = null
      let scheduledYoutube = null
      let lastStep = 0
      const bufferedLogs = []
      let lastFlush = Date.now()

      const flushProgress = async (force = false) => {
        if (!force && bufferedLogs.length < 4 && Date.now() - lastFlush < 4000) return
        const batch = bufferedLogs.splice(0, bufferedLogs.length)
        lastFlush = Date.now()
        if (!batch.length && !force) return
        await callWorkerApi({ action: 'progress', jobId: job.id, progressStep: lastStep, progressTotal: 5, logs: batch }).catch(() => {})
      }

      const exitCode = await new Promise((resolve) => {
        const child = spawn(process.execPath, childArgs, { cwd: DIR, env: process.env, windowsHide: true })
        const onData = (chunk) => {
          const lines = chunk.toString('utf8').split(/\r?\n/).filter((l) => l.trim())
          for (const line of lines) {
            log(`  [${job.id}] ${line}`)
            const pm = line.match(/@@progress\s+(\d+)\/(\d+)/)
            if (pm) { lastStep = Number(pm[1]); flushProgress(true); continue }
            const okm = line.match(/AUTO_OK.*?\s([^\s]+\.mp4)\s*$/)
            if (okm) outputFile = okm[1]
            const pidm = line.match(/postId=([A-Za-z0-9_-]+)/)
            if (pidm) postId = pidm[1]
            const schm = line.match(/agendamento YouTube definido para:\s*(.+)/)
            if (schm) scheduledYoutube = schm[1].trim()
            bufferedLogs.push(line.slice(0, 300))
          }
          flushProgress(false)
        }
        child.stdout.on('data', onData)
        child.stderr.on('data', onData)
        child.on('close', (code) => resolve(code ?? 1))
        child.on('error', (err) => { bufferedLogs.push(`Erro spawn: ${err.message}`); resolve(1) })
      })

      await flushProgress(true)
      let audit = null
      if (outputFile) {
        const auditPath = outputFile.replace(/\.mp4$/, '_auditoria.json')
        if (existsSync(auditPath)) {
          try { audit = JSON.parse(readFileSync(auditPath, 'utf8')) } catch {}
        }
      }

      await callWorkerApi({
        action: 'complete',
        jobId: job.id,
        status: exitCode === 0 ? 'done' : 'error',
        result: exitCode === 0 ? {
          outputFile: outputFile ? basename(outputFile) : null,
          audit,
          postId,
          scheduledYoutube,
        } : null,
        error: exitCode === 0 ? null : `Processo terminou com código ${exitCode}`,
        logs: bufferedLogs,
      })
      log(`[Agente Local] Job ${job.id} finalizado (${exitCode === 0 ? 'done' : 'error'}).`)
      if (once) return
    } catch (e) {
      log(`[Agente Local] Aviso no polling: ${e.message}`)
      if (once) process.exit(1)
      await new Promise((r) => setTimeout(r, pollMs * 2))
    }
  }
}

if (cmd === 'accounts') {
  listAccounts().catch((e) => { console.error('AUTO_FAIL', e.message); process.exit(1) })
} else if (cmd === 'run') {
  run().catch((e) => { console.error('AUTO_FAIL', e.message); process.exit(1) })
} else if (cmd === 'post') {
  postExisting().catch((e) => { console.error('AUTO_FAIL', e.message); process.exit(1) })
} else if (cmd === 'agent') {
  runAgentLoop().catch((e) => { console.error('AUTO_FAIL', e.message); process.exit(1) })
} else {
  console.error('uso: node auto-cuts.mjs accounts | run --profile <slug|caminho.json> [--networks youtube,facebook,tiktok] [--url <live>] [--dry] [--min-views N] | post --profile <slug> --file <mp4> --title "..." --caption "..." | agent [--base-url URL] [--token TOKEN] [--once]')
  process.exit(1)
}
