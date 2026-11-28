/**
 * MCP surface for the DarkClips posting queue and the per-profile miners.
 */

import {
  listMiners,
  getMiner,
  saveMiner,
  deleteMiner,
  runMiner,
  listCandidates,
  setCandidateStatus,
  renderCandidate,
  ensureMinerTables,
  serverCanDownloadYouTube,
} from '@/lib/dark-clips-miner';
import { resolveDefaultUserId } from '@/lib/mcp/darktube-tools';
import { pool } from '@/lib/db-client';

export const DARKCLIP_POST_SCHEMA = {
  type: 'object',
  description:
    'Fila de postagem. Por padrão o MP4 vira um post "rendered" no /dark-clips (sem publicar). Com targetAccounts + scheduledAt (ou dispatchNow) ele é agendado e o scheduler publica sozinho.',
  properties: {
    enqueue: { type: 'boolean', description: 'false = não cria post na fila (default true)', default: true },
    title: { type: 'string' },
    caption: { type: 'string', description: 'Legenda do post' },
    hashtags: { type: 'array', items: { type: 'string' } },
    targetAccounts: {
      type: 'array',
      items: { type: 'string' },
      description: 'Redes de destino, ex: ["instagram","tiktok","youtube"]. Vazio = só fica na fila esperando agendamento manual.',
    },
    accountMap: { type: 'object', description: 'Contas por rede: {"instagram": "<id da conta>" | ["id1","id2"] | "all"}' },
    facebookPageId: { type: 'string' },
    scheduledAt: { type: 'string', description: 'Data ISO 8601 da publicação (ex: 2026-11-29T18:00:00-03:00)' },
    dispatchNow: { type: 'boolean', description: 'Publica logo após o render (exige targetAccounts)' },
  },
};

export const DARKCLIPS_MINER_TOOL_SCHEMA = {
  name: 'darktube_darkclips_miner',
  description:
    'Mineradores do DarkClips, um por perfil/estilo de página. Cada um tem suas fontes (perfis TikTok/YouTube/Instagram e termos de busca), corte de viralidade (views, engajamento, duração, idade) e o layout/fila que usa no render. Ações: list, get, save, delete, run, candidates, approve, reject, render.',
  inputSchema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['list', 'get', 'save', 'delete', 'run', 'candidates', 'approve', 'reject', 'render'] },
      miner: { type: 'string', description: 'Nome ou id do minerador (get, delete, run, candidates, render)' },
      config: {
        type: 'object',
        description: 'Para action="save" (cria ou atualiza pelo nome).',
        properties: {
          name: { type: 'string', description: 'Nome do perfil/estilo, ex: "Dicas da Casa"' },
          description: { type: 'string' },
          sources: {
            type: 'array',
            description: 'Perfis-modelo: "tiktok:@perfil", "youtube:@canal", "instagram:@perfil" ou URL do perfil',
            items: { type: 'string' },
          },
          search_terms: { type: 'array', items: { type: 'string' }, description: 'Termos de busca no YouTube Shorts' },
          min_views: { type: 'number', description: 'Views mínimas (default 1.000.000)' },
          min_engagement: { type: 'number', description: '(curtidas+comentários)/views mínimo, ex 0.02 = 2%' },
          max_duration_sec: { type: 'number', description: 'Duração máxima (default 90)' },
          max_age_days: { type: 'number', description: 'Idade máxima do vídeo em dias (default 365)' },
          per_source_limit: { type: 'number', description: 'Vídeos lidos por fonte (default 30)' },
          layout_name: { type: 'string', description: 'Preset do /dark-clips usado no render' },
          post_defaults: { ...DARKCLIP_POST_SCHEMA, description: 'Padrões da fila para os renders deste minerador (mesmo formato do "post" do render)' },
          auto_render: { type: 'boolean', description: 'Renderiza sozinho os melhores a cada execução (default false)' },
          renders_per_run: { type: 'number', description: 'Máximo de renders por execução (default 1, teto 5)' },
          run_every_hours: { type: 'number', description: 'Intervalo do daemon em horas (0 = só manual; default 24)' },
          active: { type: 'boolean' },
        },
      },
      render: { type: 'boolean', description: 'Para action="run": força renderizar (ou não) independente de auto_render' },
      maxRenders: { type: 'number', description: 'Para action="run"/"render": quantos renderizar' },
      status: { type: 'string', description: 'Para action="candidates": filtra (new, approved, rendered, rejected, failed)' },
      ids: { type: 'array', items: { type: 'string' }, description: 'Ids de candidatos (approve, reject, render)' },
      limit: { type: 'number' },
    },
    required: ['action'],
  },
};

export async function darkClipsMinerMcp(args: any) {
  const action = String(args?.action || '').toLowerCase();
  const needMiner = async () => {
    if (!args?.miner) throw new Error('Informe "miner" (nome ou id).');
    const m = await getMiner(String(args.miner));
    if (!m) throw new Error(`Minerador "${args.miner}" não encontrado.`);
    return m;
  };

  switch (action) {
    case 'list': {
      const miners = await listMiners();
      return {
        miners: miners.map((m) => ({
          id: m.id,
          name: m.name,
          active: m.active,
          sources: m.sources,
          search_terms: m.search_terms,
          min_views: m.min_views,
          min_engagement: m.min_engagement,
          layout_name: m.layout_name,
          auto_render: m.auto_render,
          run_every_hours: m.run_every_hours,
          last_run_at: m.last_run_at,
        })),
      };
    }
    case 'get':
      return { miner: await needMiner() };
    case 'save': {
      if (!args?.config?.name) throw new Error('config.name é obrigatório.');
      const userId = await resolveDefaultUserId().catch(() => undefined);
      return { miner: await saveMiner(args.config, userId) };
    }
    case 'delete':
      return { deleted: await deleteMiner(String(args?.miner || '')) };
    case 'run':
      return await runMiner(String((await needMiner()).id), { render: args?.render, maxRenders: args?.maxRenders });
    case 'candidates':
      return await listCandidates(String(args?.miner || ''), args?.status, args?.limit || 30);
    case 'approve':
    case 'reject': {
      const ids: string[] = Array.isArray(args?.ids) ? args.ids : [];
      if (!ids.length) throw new Error('Informe "ids" dos candidatos.');
      return { updated: await setCandidateStatus(ids, action === 'approve' ? 'approved' : 'rejected') };
    }
    case 'render': {
      const miner = await needMiner();
      await ensureMinerTables();
      const ids: string[] = Array.isArray(args?.ids) ? args.ids : [];
      const { rows } = ids.length
        ? await pool.query(`SELECT * FROM public.dark_clips_mined WHERE miner_id = $1 AND id = ANY($2::uuid[])`, [miner.id, ids])
        : await pool.query(
            `SELECT * FROM public.dark_clips_mined WHERE miner_id = $1 AND status IN ('new','approved')
               AND (platform <> 'youtube' OR $3)
             ORDER BY (status = 'approved') DESC, score DESC LIMIT $2`,
            [miner.id, Math.max(1, Math.min(args?.maxRenders || 1, 5)), serverCanDownloadYouTube()]
          );
      const rendered = [];
      for (const cand of rows) rendered.push(await renderCandidate(miner, cand));
      return { miner: miner.name, rendered };
    }
    default:
      throw new Error('action inválida. Use: list, get, save, delete, run, candidates, approve, reject, render.');
  }
}
