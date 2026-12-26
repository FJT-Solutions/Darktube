import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { getCurrentUser } from '@/lib/auth-helpers';
import { getUserApiKey } from '@/lib/database';
import { enqueueClipperJob, listClipperJobs } from '@/lib/clipper-queue';
import { isVpsDirectScrapingAllowed, RESIDENTIAL_MEDIA_REQUIRED_MSG } from '@/lib/residential-guard';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

interface ClipperJob {
  id: string;
  action: 'run' | 'post';
  profile: string;
  dry: boolean;
  status: 'running' | 'done' | 'error';
  progressStep: number;
  progressTotal: number;
  startedAt: string;
  finishedAt?: string;
  exitCode?: number | null;
  outputFile?: string;
  postId?: string;
  logs: string[];
}

const g = globalThis as unknown as { __darktubeClipperV4Jobs?: ClipperJob[] };
if (!g.__darktubeClipperV4Jobs) g.__darktubeClipperV4Jobs = [];
const JOBS = g.__darktubeClipperV4Jobs;

function cutsDir(): string {
  return process.env.CUTS_DIR || path.join(os.homedir(), 'darktube-cuts');
}

function workerScript(): string {
  return path.join(process.cwd(), 'scripts', 'cuts-worker', 'auto-cuts.mjs');
}

function listProfiles() {
  const dirs = [
    path.join(cutsDir(), 'profiles'),
    path.join(process.cwd(), 'scripts', 'cuts-worker', 'profiles'),
  ];
  const seen = new Set<string>();
  const profiles: any[] = [];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.json')) continue;
      const slug = path.basename(f, '.json');
      if (seen.has(slug)) continue;
      seen.add(slug);
      try {
        const raw = fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\uFEFF/, '');
        const parsed = JSON.parse(raw);
        profiles.push({
          slug: parsed.slug || slug,
          filePath: path.join(dir, f),
          name: parsed.name || slug,
          topic: parsed.topic || '',
          language: parsed.language || 'pt-BR',
          voiceEngine: parsed.voiceEngine || (parsed.voiceId ? 'eleven' : 'edge'),
          voiceId: parsed.voiceId || '',
          stability: typeof parsed.stability === 'number' ? parsed.stability : 0.0,
          minScore: Number(parsed.minScore) || 80,
          minViews: Number(parsed.minViews) || 10000,
          minDurationSec: Number(parsed.minDurationSec) || 2700,
          nicheRules: parsed.nicheRules || '',
          hashtags: Array.isArray(parsed.hashtags) ? parsed.hashtags : ['#cortes', '#shorts'],
          accountMap: parsed.accountMap || {},
          facebookPageId: parsed.facebookPageId || '',
          scheduleEnabled: Boolean(parsed.scheduleEnabled),
          publishTimes: Array.isArray(parsed.publishTimes) ? parsed.publishTimes : [],
          youtubeChannelUrl: parsed.youtubeChannelUrl || '',
          tiktokHandle: parsed.tiktokHandle || '',
        });
      } catch {}
    }
  }
  return profiles;
}

function listOutputs() {
  const outDir = path.join(cutsDir(), 'out');
  if (!fs.existsSync(outDir)) return [];
  const files = fs
    .readdirSync(outDir)
    .filter((f) => f.endsWith('.mp4'))
    .map((f) => {
      const fullPath = path.join(outDir, f);
      const stat = fs.statSync(fullPath);
      const auditPath = fullPath.replace(/\.mp4$/, '_auditoria.json');
      const sheetName = f.replace(/\.mp4$/, '_quadros.png');
      const sheetPath = path.join(outDir, sheetName);
      let audit: { ok: boolean; score: number; fails?: string[]; issues?: string[] } | null = null;
      if (fs.existsSync(auditPath)) {
        try {
          audit = JSON.parse(fs.readFileSync(auditPath, 'utf8'));
        } catch {}
      }
      const m = f.match(/^([a-z0-9_-]+?)_([A-Za-z0-9_-]{11})_(.+)\.mp4$/i);
      return {
        filename: f,
        fullPath,
        sizeBytes: stat.size,
        modifiedAt: stat.mtime.toISOString(),
        profileSlug: m ? m[1] : '',
        liveId: m ? m[2] : '',
        slug: m ? m[3] : f.replace(/\.mp4$/, ''),
        streamUrl: `/api/dark-clips/clipper-v4?file=${encodeURIComponent(f)}`,
        sheetUrl: fs.existsSync(sheetPath)
          ? `/api/dark-clips/clipper-v4?file=${encodeURIComponent(sheetName)}`
          : null,
        audit,
      };
    })
    .sort((a, b) => new Date(b.modifiedAt).getTime() - new Date(a.modifiedAt).getTime())
    .slice(0, 30);
  return files;
}

function sanitizeFilename(raw: string): string | null {
  const base = path.basename(raw || '').trim();
  if (!base || base !== raw || base.includes('..')) return null;
  if (!/\.(mp4|png)$/i.test(base)) return null;
  return base;
}

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }

    const fileParam = req.nextUrl.searchParams.get('file');
    if (fileParam) {
      const safe = sanitizeFilename(fileParam);
      if (!safe) {
        return NextResponse.json({ success: false, error: 'Arquivo inválido.' }, { status: 400 });
      }
      const fp = path.join(cutsDir(), 'out', safe);
      if (!fs.existsSync(fp)) {
        return NextResponse.json({ success: false, error: 'Arquivo não encontrado.' }, { status: 404 });
      }
      const stat = fs.statSync(fp);
      const isPng = safe.toLowerCase().endsWith('.png');
      const contentType = isPng ? 'image/png' : 'video/mp4';

      const range = req.headers.get('range');
      if (range && !isPng) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? Math.min(stat.size - 1, parseInt(parts[1], 10)) : stat.size - 1;
        const chunkSize = end - start + 1;
        const buf = Buffer.alloc(chunkSize);
        const fd = fs.openSync(fp, 'r');
        try {
          fs.readSync(fd, buf, 0, chunkSize, start);
        } finally {
          fs.closeSync(fd);
        }
        return new NextResponse(buf, {
          status: 206,
          headers: {
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(chunkSize),
            'Content-Type': contentType,
            'Cache-Control': 'no-store',
          },
        });
      }

      const buf = fs.readFileSync(fp);
      return new NextResponse(buf, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(stat.size),
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store',
        },
      });
    }

    const dbJobs = await listClipperJobs(String(user.id), 15).catch(() => []);
    const mappedDbJobs = dbJobs.map((j) => ({
      id: j.id,
      action: j.action,
      profile: j.profile,
      dry: j.payload?.dry !== false,
      status: j.status,
      progressStep: j.progressStep,
      progressTotal: j.progressTotal,
      startedAt: j.startedAt || j.createdAt,
      finishedAt: j.finishedAt || undefined,
      outputFile: j.result?.outputFile || undefined,
      postId: j.result?.postId || undefined,
      workerId: j.workerId || undefined,
      logs: j.logs,
    }));
    const mergedJobs = [...mappedDbJobs, ...JOBS]
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
      .slice(0, 15);

    return NextResponse.json({
      success: true,
      cutsDir: cutsDir(),
      workerAvailable: fs.existsSync(workerScript()),
      queueMode: process.env.CLIPPER_QUEUE_MODE === 'true',
      profiles: listProfiles(),
      outputs: listOutputs(),
      jobs: mergedJobs,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao carregar dados do Clipper Piloto v4.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }
    const userId = String(user.id);
    const body = await req.json();
    const action = String(body?.action || '').trim();

    if (action === 'save_profile') {
      const slug = String(body?.slug || '').trim();
      const profiles = listProfiles();
      const found = profiles.find((p) => p.slug === slug);
      if (!found) {
        return NextResponse.json({ success: false, error: `Perfil "${slug}" não encontrado.` }, { status: 404 });
      }
      const current = JSON.parse(fs.readFileSync(found.filePath, 'utf8').replace(/^\uFEFF/, ''));
      if (body.minScore !== undefined) current.minScore = Math.max(50, Math.min(99, Number(body.minScore) || 80));
      if (body.stability !== undefined) {
        const rawStab = Number(body.stability);
        current.stability = ([0.0, 0.5, 1.0] as const).reduce(
          (best, cur) => (Math.abs(cur - rawStab) < Math.abs(best - rawStab) ? cur : best),
          0.0
        );
      }
      if (body.scheduleEnabled !== undefined) current.scheduleEnabled = Boolean(body.scheduleEnabled);
      if (Array.isArray(body.publishTimes)) {
        current.publishTimes = body.publishTimes.map((s: any) => String(s).trim()).filter(Boolean);
      }
      if (Array.isArray(body.hashtags)) {
        current.hashtags = body.hashtags.map((s: any) => String(s).trim()).filter(Boolean);
      }
      if (typeof body.topic === 'string' && body.topic.trim()) current.topic = body.topic.trim();
      fs.writeFileSync(found.filePath, JSON.stringify(current, null, 2), 'utf8');
      return NextResponse.json({ success: true, profile: current });
    }

    if (!fs.existsSync(workerScript())) {
      return NextResponse.json(
        { success: false, error: 'Script scripts/cuts-worker/auto-cuts.mjs não encontrado no servidor.' },
        { status: 500 }
      );
    }

    const env: NodeJS.ProcessEnv = { ...process.env, PYTHONIOENCODING: 'utf-8' };
    if (!env.ELEVENLABS_API_KEY) {
      const userKey = await getUserApiKey(userId, 'elevenlabs').catch(() => null);
      if (userKey) env.ELEVENLABS_API_KEY = userKey;
    }
    if (!env.OPENAI_API_KEY) {
      const openaiKey = await getUserApiKey(userId, 'openai').catch(() => null);
      if (openaiKey) env.OPENAI_API_KEY = openaiKey;
    }

    if (action === 'run') {
      const profile = String(body?.profile || '').trim();
      if (!profile) {
        return NextResponse.json({ success: false, error: 'Selecione um perfil para executar.' }, { status: 400 });
      }
      const dry = body?.dry !== false;
      const useQueue = !isVpsDirectScrapingAllowed() || body?.mode === 'queue' || process.env.CLIPPER_QUEUE_MODE === 'true';
      if (useQueue) {
        const queued = await enqueueClipperJob({
          userId,
          profile,
          action: 'run',
          payload: {
            dry,
            url: body?.url ? String(body.url).trim() : undefined,
            networks: Array.isArray(body?.networks)
              ? body.networks.map((n: any) => String(n).trim()).filter(Boolean)
              : undefined,
            stability:
              body?.stability !== undefined && body?.stability !== null && body?.stability !== ''
                ? Number(body.stability)
                : 0.0,
          },
        });
        return NextResponse.json({
          success: true,
          queued: true,
          job: {
            id: queued.id,
            action: queued.action,
            profile: queued.profile,
            dry,
            status: queued.status,
            progressStep: queued.progressStep,
            progressTotal: queued.progressTotal,
            startedAt: queued.createdAt,
            logs: queued.logs,
          },
        });
      }

      const args = [workerScript(), 'run', '--profile', profile];
      if (dry) args.push('--dry');
      if (body?.url && String(body.url).trim()) args.push('--url', String(body.url).trim());
      if (Array.isArray(body?.networks) && body.networks.length) {
        args.push('--networks', body.networks.map((n: any) => String(n).trim()).filter(Boolean).join(','));
      }
      if (body?.stability !== undefined && body?.stability !== null && body?.stability !== '') {
        args.push('--stability', String(Number(body.stability)));
      }

      const job: ClipperJob = {
        id: `clipv4_${Date.now().toString(36)}`,
        action: 'run',
        profile,
        dry,
        status: 'running',
        progressStep: 0,
        progressTotal: 5,
        startedAt: new Date().toISOString(),
        logs: [`Iniciando Clipper Piloto v4 (${profile}${dry ? ' · modo ensaio' : ' · autopiloto'})...`],
      };
      JOBS.unshift(job);
      if (JOBS.length > 20) JOBS.length = 20;

      const child = spawn(process.execPath, args, {
        cwd: cutsDir(),
        env,
        windowsHide: true,
      });

      const appendChunk = (chunk: Buffer) => {
        const lines = chunk.toString('utf8').split(/\r?\n/).filter((l) => l.trim().length > 0);
        for (const line of lines) {
          const prog = line.match(/@@progress\s+(\d+)\/(\d+)/);
          if (prog) {
            job.progressStep = Number(prog[1]);
            job.progressTotal = Number(prog[2]);
            continue;
          }
          const okMatch = line.match(/AUTO_OK.*?\s([^\s]+\.mp4)\s*$/);
          if (okMatch) job.outputFile = path.basename(okMatch[1]);
          const postMatch = line.match(/postId=([A-Za-z0-9_-]+)/);
          if (postMatch) job.postId = postMatch[1];
          job.logs.push(line.slice(0, 300));
          if (job.logs.length > 80) job.logs.shift();
        }
      };

      child.stdout.on('data', appendChunk);
      child.stderr.on('data', appendChunk);
      child.on('close', (code) => {
        job.exitCode = code;
        job.status = code === 0 ? 'done' : 'error';
        if (code === 0) job.progressStep = job.progressTotal;
        job.finishedAt = new Date().toISOString();
      });
      child.on('error', (err) => {
        job.status = 'error';
        job.logs.push(`Erro ao iniciar processo: ${err.message}`);
        job.finishedAt = new Date().toISOString();
      });

      return NextResponse.json({ success: true, job });
    }

    if (action === 'post') {
      if (!isVpsDirectScrapingAllowed()) {
        return NextResponse.json(
          { success: false, error: RESIDENTIAL_MEDIA_REQUIRED_MSG },
          { status: 403 },
        );
      }
      const profile = String(body?.profile || '').trim();
      const safeFile = sanitizeFilename(String(body?.filename || ''));
      if (!profile || !safeFile) {
        return NextResponse.json({ success: false, error: 'Informe perfil e arquivo MP4 válidos.' }, { status: 400 });
      }
      const fullPath = path.join(cutsDir(), 'out', safeFile);
      if (!fs.existsSync(fullPath)) {
        return NextResponse.json({ success: false, error: `Arquivo "${safeFile}" não encontrado.` }, { status: 404 });
      }
      const title = String(body?.title || '').trim();
      const caption = String(body?.caption || '').trim();
      if (!title) {
        return NextResponse.json({ success: false, error: 'Informe um título para o corte.' }, { status: 400 });
      }

      const args = [
        workerScript(),
        'post',
        '--profile', profile,
        '--file', fullPath,
        '--title', title,
        '--caption', caption || `${title} #shorts`,
      ];
      if (body?.liveId) args.push('--live', String(body.liveId).trim());
      if (Array.isArray(body?.hashtags) && body.hashtags.length) {
        args.push('--hashtags', body.hashtags.map((h: any) => String(h).trim()).filter(Boolean).join(','));
      }
      if (Array.isArray(body?.networks) && body.networks.length) {
        args.push('--networks', body.networks.map((n: any) => String(n).trim()).filter(Boolean).join(','));
      }

      const result = await new Promise<{ code: number; out: string; err: string }>((resolve) => {
        const child = spawn(process.execPath, args, {
          cwd: cutsDir(),
          env,
          windowsHide: true,
        });
        let out = '';
        let err = '';
        child.stdout.on('data', (d) => { out += d.toString('utf8'); });
        child.stderr.on('data', (d) => { err += d.toString('utf8'); });
        child.on('close', (code) => resolve({ code: code ?? 1, out, err }));
        child.on('error', (e) => resolve({ code: 1, out, err: e.message }));
      });

      if (result.code !== 0) {
        return NextResponse.json(
          { success: false, error: (result.err || result.out || 'Falha ao publicar corte.').slice(0, 400) },
          { status: 500 }
        );
      }

      const postIdMatch = result.out.match(/postId=([A-Za-z0-9_-]+)/);
      const schedMatch = result.out.match(/agendamento YouTube definido para:\s*(.+)/);
      return NextResponse.json({
        success: true,
        postId: postIdMatch ? postIdMatch[1] : null,
        scheduledYoutube: schedMatch ? schedMatch[1].trim() : null,
        log: result.out.trim(),
      });
    }

    return NextResponse.json({ success: false, error: `Ação desconhecida: ${action}` }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao executar ação no Clipper Piloto v4.' },
      { status: 500 }
    );
  }
}
