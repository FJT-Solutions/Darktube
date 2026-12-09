import { NextRequest, NextResponse } from 'next/server';
import { resolveMcpAuth } from '@/lib/mcp/auth';
import { resolveDefaultUserId } from '@/lib/mcp/darktube-tools';
import {
  claimNextClipperJob,
  reportClipperJobProgress,
  completeClipperJob,
  getClipperJob,
  listClipperJobs,
} from '@/lib/clipper-queue';

export const dynamic = 'force-dynamic';

async function resolveWorkerUserId(req: NextRequest): Promise<{ ok: boolean; userId?: string; error?: string }> {
  const auth = await resolveMcpAuth(req);
  if (!auth.authorized) {
    return { ok: false, error: auth.error || 'Não autorizado.' };
  }
  const userId = auth.userId || (await resolveDefaultUserId().catch(() => null));
  if (!userId) {
    return { ok: false, error: 'Não foi possível identificar o usuário do token.' };
  }
  return { ok: true, userId: String(userId) };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await resolveWorkerUserId(req);
    if (!auth.ok || !auth.userId) {
      return NextResponse.json({ success: false, error: auth.error }, { status: 401 });
    }
    const jobId = req.nextUrl.searchParams.get('jobId');
    if (jobId) {
      const job = await getClipperJob(jobId, auth.userId);
      if (!job) {
        return NextResponse.json({ success: false, error: `Job "${jobId}" não encontrado.` }, { status: 404 });
      }
      return NextResponse.json({ success: true, job });
    }
    const jobs = await listClipperJobs(auth.userId, 20);
    return NextResponse.json({ success: true, jobs });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Erro interno.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await resolveWorkerUserId(req);
    if (!auth.ok || !auth.userId) {
      return NextResponse.json({ success: false, error: auth.error }, { status: 401 });
    }
    const userId = auth.userId;
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '').trim().toLowerCase();

    if (action === 'claim') {
      const workerId = String(body?.workerId || 'local-agent').slice(0, 80);
      const job = await claimNextClipperJob(userId, workerId);
      return NextResponse.json({ success: true, job });
    }

    if (action === 'progress') {
      const jobId = String(body?.jobId || '').trim();
      if (!jobId) {
        return NextResponse.json({ success: false, error: 'Campo "jobId" obrigatório.' }, { status: 400 });
      }
      const job = await reportClipperJobProgress({
        jobId,
        userId,
        progressStep: typeof body?.progressStep === 'number' ? body.progressStep : undefined,
        progressTotal: typeof body?.progressTotal === 'number' ? body.progressTotal : undefined,
        logLines: Array.isArray(body?.logs) ? body.logs : body?.log ? [String(body.log)] : [],
      });
      if (!job) {
        return NextResponse.json({ success: false, error: `Job "${jobId}" não encontrado.` }, { status: 404 });
      }
      return NextResponse.json({ success: true, job });
    }

    if (action === 'complete') {
      const jobId = String(body?.jobId || '').trim();
      if (!jobId) {
        return NextResponse.json({ success: false, error: 'Campo "jobId" obrigatório.' }, { status: 400 });
      }
      const status = body?.status === 'error' ? 'error' : 'done';
      const job = await completeClipperJob({
        jobId,
        userId,
        status,
        result: body?.result && typeof body.result === 'object' ? body.result : null,
        error: body?.error ? String(body.error) : null,
        logLines: Array.isArray(body?.logs) ? body.logs : [],
      });
      if (!job) {
        return NextResponse.json({ success: false, error: `Job "${jobId}" não encontrado.` }, { status: 404 });
      }
      return NextResponse.json({ success: true, job });
    }

    return NextResponse.json(
      { success: false, error: `Ação inválida "${action}". Use: claim, progress ou complete.` },
      { status: 400 }
    );
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Erro interno.' }, { status: 500 });
  }
}
