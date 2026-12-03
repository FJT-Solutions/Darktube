#!/usr/bin/env node
// Generic multi-tenant metrics & comments collector for DarkTube profiles (YouTube + TikTok).
// Saves snapshot to ~/darktube-cuts/metrics/<slug>.json and optionally Cockpit data/metrics/<slug>.json.
// CLI: node metrics-report.mjs --profile <slug|path.json> [--out <cockpit-metrics-dir>]
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname, basename, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const DIR = process.env.CUTS_DIR || join(homedir(), 'darktube-cuts')
const COCKPIT_METRICS = process.env.COCKPIT_METRICS_DIR || 'C:/Users/natha/Documents/project/Agentes de Desenvolvimento/cockpit/data/metrics'
const args = process.argv.slice(2)
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d }

const sh = (cmd, a) => new Promise((res, rej) => {
  const p = spawn(cmd, a, { windowsHide: true })
  let out = '', err = ''
  p.stdout.on('data', (d) => (out += d))
  p.stderr.on('data', (d) => (err += d))
  p.on('error', rej)
  p.on('close', (c) => (c === 0 ? res({ out, err }) : rej(new Error(`${basename(cmd)} ${c}: ${(err || out).slice(-300)}`))))
})

function resolveProfile(ref) {
  if (!ref) throw new Error('Informe --profile <slug|caminho.json>')
  const name = ref.endsWith('.json') ? ref : `${ref}.json`
  for (const p of [isAbsolute(ref) ? ref : '', join(DIR, 'profiles', name), join(here, 'profiles', name), ref]) {
    if (p && existsSync(p)) return JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''))
  }
  throw new Error(`Perfil nao encontrado: ${ref}`)
}

async function fetchYoutube(channelUrl) {
  if (!channelUrl) return { ok: false, videos: [] }
  const url = channelUrl.replace(/\/+$/, '') + '/shorts'
  const ytLang = ['--add-header', 'Accept-Language:pt-BR,pt;q=0.9', '--extractor-args', 'youtube:lang=pt']
  const { out } = await sh('python', ['-m', 'yt_dlp', '--flat-playlist', ...ytLang, '-J', '--playlist-end', '10', url])
  const d = JSON.parse(out.replace(/^\uFEFF/, '') || '{}')
  const entries = (d.entries || []).slice(0, 5)
  const videos = []
  for (const e of entries) {
    let title = e.title, views = e.view_count || 0, likes = null, commentsCount = null, topComments = [], uploadDate = null
    try {
      const det = await sh('python', ['-m', 'yt_dlp', '--skip-download', '--add-header', 'Accept-Language:pt-BR,pt;q=0.9', '--write-comments', '--extractor-args', 'youtube:lang=pt;max_comments=5,all,0,0', '-J', `https://youtube.com/shorts/${e.id}`])
      const j = JSON.parse(det.out.replace(/^\uFEFF/, '') || '{}')
      title = j.title || title
      views = j.view_count ?? views
      likes = j.like_count ?? null
      commentsCount = j.comment_count ?? null
      uploadDate = j.upload_date || null
      topComments = (j.comments || []).slice(0, 5).map((c) => ({ author: c.author, text: String(c.text || '').slice(0, 200), likes: c.like_count || 0 }))
    } catch (_) {}
    videos.push({ id: e.id, title, views, likes, commentsCount, uploadDate, topComments })
  }
  return { ok: true, channel: d.channel || d.uploader || '', followers: d.channel_follower_count || null, videos }
}

async function fetchTiktok(handle) {
  if (!handle) return { ok: false, videos: [] }
  const clean = handle.replace(/^@/, '')
  const { out } = await sh('python', ['-m', 'yt_dlp', '--flat-playlist', '-J', '--playlist-end', '10', `https://www.tiktok.com/@${clean}`])
  const d = JSON.parse(out.replace(/^\uFEFF/, '') || '{}')
  const videos = (d.entries || []).slice(0, 10).map((x) => ({
    id: x.id,
    title: String(x.title || x.description || '').slice(0, 90),
    views: x.view_count || 0,
    likes: x.like_count || 0,
    commentsCount: x.comment_count || 0,
    shares: x.repost_count || 0,
  }))
  return { ok: true, handle: `@${clean}`, videos }
}

async function main() {
  const profile = resolveProfile(opt('--profile'))
  const slug = profile.slug || basename(opt('--profile'), '.json')
  console.log(`@@progress 0/3\n[1/3] coletando YouTube (${profile.name})`)
  const youtube = await fetchYoutube(profile.youtubeChannelUrl).catch((e) => ({ ok: false, error: e.message, videos: [] }))
  console.log(`@@progress 1/3\n[2/3] coletando TikTok (${profile.name})`)
  const tiktok = await fetchTiktok(profile.tiktokHandle).catch((e) => ({ ok: false, error: e.message, videos: [] }))
  console.log('@@progress 2/3\n[3/3] salvando snapshot de metricas')
  const report = {
    profile: { name: profile.name, slug, topic: profile.topic },
    collectedAt: new Date().toISOString(),
    youtube,
    tiktok,
    facebook: { pageId: profile.facebookPageId || '', note: 'Metricas de pagina FB exigem sessao logada/Insights' },
  }
  const dir1 = join(DIR, 'metrics')
  mkdirSync(dir1, { recursive: true })
  const out1 = join(dir1, `${slug}.json`)
  writeFileSync(out1, JSON.stringify(report, null, 2), 'utf8')
  const outDir2 = opt('--out', COCKPIT_METRICS)
  if (outDir2) {
    mkdirSync(outDir2, { recursive: true })
    writeFileSync(join(outDir2, `${slug}.json`), JSON.stringify(report, null, 2), 'utf8')
  }
  console.log(`@@progress 3/3\nMETRICS_OK ${out1} yt=${youtube.videos.length} tt=${tiktok.videos.length}`)
}

main().catch((e) => { console.error('METRICS_FAIL', e.message); process.exit(1) })
