import { NextResponse } from 'next/server';
import { getFlowAgentUser } from '@/lib/flow-auth';
import { completeSocialJob } from '@/lib/social-agent-queue';

export const dynamic = 'force-dynamic';

/**
 * POST /api/social/agent/complete
 * Finaliza um job social em execução (ou devolve à fila marcado como ensaiado quando dryRun=true).
 */
export async function POST(request: Request) {
  try {
    const user = await getFlowAgentUser(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Não autenticado.' }, { status: 401 });
    }

    const body = await request.json();
    const jobId = String(body.jobId || '').trim();
    const status = body.status === 'completed' ? 'completed' : 'failed';

    if (!jobId) {
      return NextResponse.json({ success: false, error: 'jobId é obrigatório.' }, { status: 400 });
    }

    const job = await completeSocialJob(user.id, {
      jobId,
      status,
      publishedUrl: body.publishedUrl ? String(body.publishedUrl) : null,
      result: body.result && typeof body.result === 'object' ? body.result : null,
      error: body.error ? String(body.error) : null,
      dryRun: Boolean(body.dryRun),
    });

    if (!job) {
      return NextResponse.json({ success: false, error: 'Job não encontrado ou não está em execução.' }, { status: 404 });
    }

    return NextResponse.json({ success: true, job });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro ao finalizar job social.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
