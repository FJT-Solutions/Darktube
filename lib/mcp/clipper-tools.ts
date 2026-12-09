import { getMcpUserId } from '@/lib/mcp/context';
import { resolveDefaultUserId } from '@/lib/mcp/darktube-tools';
import {
  enqueueClipperJob,
  getClipperJob,
  listClipperJobs,
  listClipperProfileFiles,
  listUserClipperProfiles,
  saveUserClipperProfile,
} from '@/lib/clipper-queue';

export const DARKTUBE_CLIPPER_TOOL_SCHEMA = {
  name: 'darktube_clipper',
  description:
    'Clipper Piloto v4 unificado e autocontido (ponte VPS <-> Agente Local, sem dependência do Cockpit). Executa o ciclo completo de ponta a ponta vinculado aos perfis/fluxos automáticos da conta autenticada: mineração de lives pelo nicho -> seleção do melhor momento -> corte 9:16 Dual-Zoom (y=696) com narração ElevenLabs eleven_v3 (stability 0.0) -> auditoria -> postagem/agendamento nas redes daquela conta. Ações: profiles (lista perfis/fluxos da conta), save_profile (cria/atualiza perfil/fluxo vinculado à conta), run (enfileira para o Agente Local), status (consulta progresso/resultado) e post (publica corte de ensaio).',
  inputSchema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['run', 'status', 'post', 'profiles', 'save_profile'],
        description: 'Ação a executar: profiles (listar perfis/fluxos da conta), save_profile (criar/atualizar perfil/fluxo da conta), run (disparar ciclo completo), status (consultar jobId ou listar últimos), post (publicar MP4 já gerado).',
      },
      profile: {
        type: 'string',
        description: 'Slug do perfil/fluxo automático da conta (obtido em action="profiles"). Obrigatório para action="run", "post" e "save_profile".',
      },
      profileConfig: {
        type: 'object',
        description: 'Para action="save_profile": configuração do perfil/fluxo (name, topic, nicheRules, queries, voiceEngine, voiceId, stability, minScore, hashtags, accountMap, facebookPageId, scheduleEnabled, publishTimes, workflowRef).',
      },
      dry: {
        type: 'boolean',
        description: 'Para action="run": true = modo ensaio (gera MP4 e audita sem publicar); false = autopiloto (gera, audita e posta/agenda nas redes do perfil). Padrão: true.',
        default: true,
      },
      stability: {
        type: 'number',
        enum: [0, 0.5, 1],
        description: 'Expressividade da voz ElevenLabs eleven_v3: 0.0 (Creative/Animado, padrão Piloto v4), 0.5 (Natural) ou 1.0 (Robust).',
        default: 0,
      },
      url: {
        type: 'string',
        description: 'Opcional: URL específica de uma live do YouTube. Se omitida, minera automaticamente pelo nicho do perfil.',
      },
      networks: {
        type: 'array',
        items: { type: 'string' },
        description: 'Opcional: filtrar redes de destino (ex: ["youtube","facebook","tiktok"]). Padrão: todas as redes configuradas no perfil.',
      },
      jobId: {
        type: 'string',
        description: 'Para action="status": ID do job retornado por action="run" ou action="post".',
      },
      limit: {
        type: 'number',
        description: 'Para action="status" sem jobId: quantidade máxima de jobs recentes a retornar (padrão 10).',
        default: 10,
      },
      filename: {
        type: 'string',
        description: 'Para action="post": nome do arquivo MP4 gerado em modo ensaio.',
      },
      title: {
        type: 'string',
        description: 'Para action="post": título do vídeo para publicação.',
      },
      caption: {
        type: 'string',
        description: 'Para action="post": legenda opcional do post.',
      },
      hashtags: {
        type: 'array',
        items: { type: 'string' },
        description: 'Para action="post": lista opcional de hashtags.',
      },
      liveId: {
        type: 'string',
        description: 'Para action="post": ID da live de origem (para dar crédito automático).',
      },
    },
    required: ['action'],
  },
};

export async function clipperMcp(args: any) {
  const action = String(args?.action || '').trim().toLowerCase();
  const userId = getMcpUserId() || (await resolveDefaultUserId().catch(() => null));
  if (!userId) {
    throw new Error('Usuário não identificado no contexto MCP.');
  }

  if (action === 'profiles') {
    const dbProfiles = await listUserClipperProfiles(String(userId)).catch(() => []);
    const fileProfiles = listClipperProfileFiles();
    const seen = new Set(dbProfiles.map((p) => p.slug));
    const merged = [
      ...dbProfiles.map((p) => ({
        slug: p.slug,
        name: p.name,
        topic: p.topic,
        language: p.language,
        voiceEngine: p.voiceEngine,
        stability: p.stability,
        minScore: p.minScore,
        hashtags: p.hashtags,
        scheduleEnabled: p.scheduleEnabled,
        publishTimes: p.publishTimes,
        networks: Object.keys(p.accountMap || {}),
        workflowRef: p.workflowRef || '',
        source: 'account_db',
      })),
      ...fileProfiles
        .filter((p) => !seen.has(p.slug))
        .map((p) => ({ ...p, workflowRef: '', source: 'local_file' })),
    ];
    return {
      profiles: merged,
      hint: 'Cada conta tem seus próprios perfis/fluxos automáticos. Use o "slug" desejado em darktube_clipper(action="run", profile="<slug>"), ou crie/atualize com action="save_profile".',
    };
  }

  if (action === 'save_profile') {
    const slug = String(args?.profile || args?.profileConfig?.slug || '').trim();
    if (!slug) {
      throw new Error('Informe "profile" (slug do fluxo/perfil) para salvar.');
    }
    const saved = await saveUserClipperProfile(String(userId), {
      ...(args?.profileConfig || {}),
      slug,
    });
    return {
      profile: saved,
      message: `Perfil/fluxo "${saved.slug}" salvo na conta do usuário.`,
    };
  }

  if (action === 'status') {
    if (args?.jobId) {
      const job = await getClipperJob(String(args.jobId).trim(), String(userId));
      if (!job) {
        throw new Error(`Job "${args.jobId}" não encontrado.`);
      }
      return {
        jobId: job.id,
        profile: job.profile,
        action: job.action,
        status: job.status,
        done: job.status === 'done' || job.status === 'error',
        progress: `${job.progressStep}/${job.progressTotal}`,
        progressStep: job.progressStep,
        progressTotal: job.progressTotal,
        workerId: job.workerId,
        result: job.result,
        error: job.error,
        recentLogs: job.logs.slice(-10),
        createdAt: job.createdAt,
        startedAt: job.startedAt,
        finishedAt: job.finishedAt,
      };
    }
    const jobs = await listClipperJobs(String(userId), Number(args?.limit) || 10);
    return {
      jobs: jobs.map((j) => ({
        jobId: j.id,
        profile: j.profile,
        action: j.action,
        status: j.status,
        progress: `${j.progressStep}/${j.progressTotal}`,
        outputFile: j.result?.outputFile || null,
        score: j.result?.audit?.score ?? null,
        postId: j.result?.postId || null,
        error: j.error,
        createdAt: j.createdAt,
        finishedAt: j.finishedAt,
      })),
    };
  }

  if (action === 'run') {
    const profile = String(args?.profile || '').trim();
    if (!profile) {
      throw new Error('Campo "profile" é obrigatório (ex: "cortesmania").');
    }
    const dry = args?.dry !== false;
    const rawStab = args?.stability !== undefined ? Number(args.stability) : 0.0;
    const stability = ([0.0, 0.5, 1.0] as const).reduce(
      (best, cur) => (Math.abs(cur - rawStab) < Math.abs(best - rawStab) ? cur : best),
      0.0
    );

    const job = await enqueueClipperJob({
      userId: String(userId),
      profile,
      action: 'run',
      payload: {
        dry,
        stability,
        url: args?.url ? String(args.url).trim() : undefined,
        networks: Array.isArray(args?.networks)
          ? args.networks.map((n: any) => String(n).trim()).filter(Boolean)
          : undefined,
      },
    });

    return {
      jobId: job.id,
      profile: job.profile,
      dry,
      stability,
      status: job.status,
      message:
        'Job Clipper Piloto v4 enfileirado na VPS. O Agente Local do usuário assumirá automaticamente para minerar/baixar com IP residencial, montar o corte 9:16, auditar e publicar (se dry=false).',
      pollWith: {
        tool: 'darktube_clipper',
        args: { action: 'status', jobId: job.id },
      },
    };
  }

  if (action === 'post') {
    const profile = String(args?.profile || '').trim();
    const filename = String(args?.filename || '').trim();
    const title = String(args?.title || '').trim();
    if (!profile || !filename || !title) {
      throw new Error('Para action="post", informe "profile", "filename" e "title".');
    }
    const job = await enqueueClipperJob({
      userId: String(userId),
      profile,
      action: 'post',
      payload: {
        filename,
        title,
        caption: args?.caption ? String(args.caption).trim() : `${title} #shorts`,
        liveId: args?.liveId ? String(args.liveId).trim() : undefined,
        hashtags: Array.isArray(args?.hashtags)
          ? args.hashtags.map((h: any) => String(h).trim()).filter(Boolean)
          : undefined,
        networks: Array.isArray(args?.networks)
          ? args.networks.map((n: any) => String(n).trim()).filter(Boolean)
          : undefined,
      },
    });

    return {
      jobId: job.id,
      profile: job.profile,
      status: job.status,
      message: 'Publicação enfileirada para o Agente Local.',
      pollWith: {
        tool: 'darktube_clipper',
        args: { action: 'status', jobId: job.id },
      },
    };
  }

  throw new Error(`Ação desconhecida "${action}". Use: run, status, post ou profiles.`);
}
