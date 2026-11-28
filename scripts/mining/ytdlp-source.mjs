// yt-dlp based data source for the miner: no virtual browser, no CAPTCHA.
// TikTok profile -> flat list with views/duration/timestamp.
// YouTube channel -> /shorts (9:16) and /videos (16:9) tabs; flat list has views, dates come from per-video JSON.
import { spawnSync } from 'node:child_process';

const PY = process.env.PYTHON_BIN || 'python';

export function ytdlpLines(args, timeoutMs = 90_000) {
  const r = spawnSync(PY, ['-m', 'yt_dlp', '--no-warnings', ...args], {
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 1024 * 1024 * 32,
    windowsHide: true,
  });
  const out = String(r.stdout || '');
  const items = [];
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith('{')) {
      try { items.push(JSON.parse(line)); } catch (_) {}
    }
  }
  return { items, error: r.status === 0 || items.length ? '' : String(r.stderr || '').trim().split(/\r?\n/).pop() };
}

const toAge = (ts, uploadDate) => {
  if (ts) return Math.max(1, (Date.now() - Number(ts) * 1000) / 86_400_000);
  if (/^\d{8}$/.test(uploadDate || '')) {
    const d = Date.UTC(+uploadDate.slice(0, 4), +uploadDate.slice(4, 6) - 1, +uploadDate.slice(6, 8));
    return Math.max(1, (Date.now() - d) / 86_400_000);
  }
  return 0;
};

const isoDate = (ageDays) => new Date(Date.now() - ageDays * 86_400_000).toISOString().slice(0, 10);

export function tiktokVideosViaYtdlp(handle, maxVideos = 12) {
  const h = handle.startsWith('@') ? handle : `@${handle}`;
  const { items, error } = ytdlpLines(['--flat-playlist', '--playlist-end', String(maxVideos), '--dump-json', `https://www.tiktok.com/${h}`]);
  const videos = items.map((v) => {
    const ageDays = toAge(v.timestamp, v.upload_date) || 30;
    const views = Number(v.view_count || 0);
    return {
      id: v.id,
      url: v.webpage_url || v.url,
      title: String(v.description || v.title || '').slice(0, 260),
      views,
      likes: Number(v.like_count || 0),
      comments: Number(v.comment_count || 0),
      uploadedAt: isoDate(ageDays),
      ageDays: Math.round(ageDays * 10) / 10,
      durationSec: Math.round(Number(v.duration || 0)),
      format: '9:16',
    };
  });
  return { videos, error, channelName: items[0]?.channel || h };
}

// format: 'shorts' (9:16) or 'videos' (16:9). channelRef: channel id (UC...), @handle or full URL.
export function youtubeVideosViaYtdlp(channelRef, format = 'shorts', maxVideos = 12, enrichTop = 6) {
  const base = /^https?:/.test(channelRef)
    ? channelRef.replace(/\/(shorts|videos|streams)?\/?$/, '')
    : (/^UC[\w-]{20,}$/.test(channelRef) ? `https://www.youtube.com/channel/${channelRef}` : `https://www.youtube.com/${channelRef.startsWith('@') ? channelRef : `@${channelRef}`}`);
  const { items, error } = ytdlpLines(['--flat-playlist', '--playlist-end', String(maxVideos), '--dump-json', `${base}/${format}`]);
  const videos = items.map((v) => ({
    id: v.id,
    url: format === 'shorts' ? `https://www.youtube.com/shorts/${v.id}` : `https://www.youtube.com/watch?v=${v.id}`,
    title: String(v.title || '').slice(0, 260),
    views: Number(v.view_count || 0),
    durationSec: Math.round(Number(v.duration || 0)),
    ageDays: 0,
    uploadedAt: '',
    format: format === 'shorts' ? '9:16' : '16:9',
  }));
  // dates are missing in the flat tab listing: fetch full JSON only for the most viewed ones
  const top = [...videos].sort((a, b) => b.views - a.views).slice(0, enrichTop);
  for (const v of top) {
    const r = ytdlpLines(['--skip-download', '--no-playlist', '--dump-json', v.url], 40_000).items[0];
    if (!r) continue;
    const age = toAge(r.timestamp, r.upload_date);
    if (age) { v.ageDays = Math.round(age * 10) / 10; v.uploadedAt = isoDate(age); }
    if (r.duration) v.durationSec = Math.round(Number(r.duration));
    v.subscribers = Number(r.channel_follower_count || 0);
    v.channelName = r.channel || '';
  }
  // videos without a date inherit no per-day number; the ranking ignores them
  const subscribers = top.find((v) => v.subscribers)?.subscribers || 0;
  const channelName = top.find((v) => v.channelName)?.channelName || channelRef;
  return { videos, error, subscribers, channelName };
}

// Search by term. Flat search has no channel/views, so only ids/durations come back; used just to collect channel candidates.
export function youtubeChannelsFromSearch(query, limit = 10) {
  const { items } = ytdlpLines(['--skip-download', '--dump-json', `ytsearch${limit}:${query}`], 120_000);
  const seen = new Map();
  for (const v of items) {
    const id = v.channel_id;
    if (id && !seen.has(id)) seen.set(id, { id, name: v.channel || id, url: v.channel_url || `https://www.youtube.com/channel/${id}`, subscribersHint: v.channel_follower_count || 0 });
  }
  return [...seen.values()];
}
