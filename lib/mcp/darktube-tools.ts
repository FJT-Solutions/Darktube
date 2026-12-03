/**
 * Ferramentas (Tools) do MCP DarkTube para integração com agentes externos (ex: X1).
 * Suporta o Pipeline 3 (Híbrido):
 * - pipeline_mode: 'remotion' -> Renderiza o MP4 real via Remotion Server com timeout de 5 min e baixa para ./midia/criativos/.
 * - pipeline_mode: 'flow'     -> Cria o projeto no /flow, gera roteiro por IA, enfileira takes para o Google Flow e registra no PostgreSQL.
 * - pipeline_mode: 'script_only' -> Gera o roteiro estruturado e a copy do Meta Ads sem disparar renders.
 */

import fs from 'fs';
import { getMcpUserId } from '@/lib/mcp/context';
import path from 'path';
import { FLOW_TEMPLATES, getFlowTemplate, type FlowTemplate } from '@/lib/flow-templates';
import { VIDEO_MODELS, TAKE_SECONDS, allowedSecondsForModel, clampSecondsForModel, normalizeRealism, resolveTakeModel } from '@/lib/flow-template-base';
import {
  buildSystemPrompt,
  buildTakePrompt,
  takeReference,
  extractJson,
  normalizeScript,
  validateScript,
  type FlowParams,
  type FlowScript,
  type FlowCharacter,
} from '@/lib/flow-script';
import { buildSheetPrompt, isChromaKeyTemplate, isVoiceOnlyCharacter } from '@/lib/flow-characters';
import { callFlowLLM, FLOW_PROVIDERS, type FlowProvider } from '@/lib/flow-llm';
import { createFlowProject, updateFlowProject } from '@/lib/flow-projects';
import { createFlowJob, getFlowAgentState, normalizeStorageReference } from '@/lib/flow-jobs';
import { assembleFlowProject } from '@/lib/flow-assemble';
import { replaceVideoAudio, replaceProjectAudio } from '@/lib/flow-audio-replace';
import { getUserApiKey, getDarkClipPresets, saveDarkClipPost } from '@/lib/database';
import { VideoCaptureService } from '@/lib/video-capture';
import { sanitizeVideo } from '@/lib/video-sanitizer';
import { detectCleanCameraBox, cropToCleanBox, probeVideo, type CleanBox } from '@/lib/dark-clips-autocrop';
import { analyzeCleanSegments, cutToKeepIntervals } from '@/lib/dark-clips-faceguard';
import { uploadMediaFile } from '@/lib/storage';
import { generateAiRemodelForClip } from '@/app/api/dark-clips/remodel-ai/route';
import { pool } from '@/lib/db-client';
import { runQueuedRenderTask } from '@/lib/render-queue';
import { computeRenderTiming } from '@/lib/render-timing';

const DARKTUBE_BASE_URL = process.env.DARKTUBE_BASE_URL || 'https://darktube.fjt-solutions.com';

/**
 * URLs candidatas do serviço Remotion (Docker interno no Coolify ou local).
 */
const CANDIDATE_URLS = [
  'http://n8n-remotionservice-ry6eh9:3001',
  process.env.REMOTION_SERVICE_URL?.replace(/\/render\/?$/, ''),
  process.env.REMOTION_SERVER_URL,
  'http://localhost:3001',
  'http://127.0.0.1:3001',
  'http://remotion-service:3001',
].filter(Boolean) as string[];

export type PipelineMode = 'remotion' | 'flow' | 'script_only';

export interface CampaignCharacterInput {
  name?: string;
  description?: string;
  voice?: string;
  sheetUrl?: string; // Imagem/folha de referência já existente
  generateSheet?: boolean; // Se true e não houver sheetUrl, gera a folha via IA
}

export interface CampaignCreativeInput {
  offer: string;
  angle?: 'pao-frigideira' | 'doce-sem-culpa' | 'mosaico-365' | string;
  pipelineMode?: PipelineMode;
  templateId?: string;
  videoModel?: string;
  secondsPerTake?: number;
  quality?: string;
  format?: '9:16' | '1:1' | '16:9';
  takesCount?: number;
  benefits?: string;
  customIdea?: string;
  character?: CampaignCharacterInput;
  characters?: CampaignCharacterInput[];
  templateParams?: Record<string, string | number>;
  isDraft?: boolean;
  downloadLocal?: boolean;
  outputDir?: string;
  queueTakes?: boolean;
  waitForSeconds?: number;
}

export interface GetCreativeStatusInput {
  projectId: string;
  assembleIfReady?: boolean;
  downloadLocal?: boolean;
  outputDir?: string;
  waitForSeconds?: number;
}

export interface AssembleCreativeInput {
  projectId: string;
  downloadLocal?: boolean;
  outputDir?: string;
}

export interface RenderCreativeInput {
  templateId?: string;
  scenes: Array<{
    durationSeconds: number;
    captionText: string;
    mediaUrl?: string;
    animationStyle?: string;
    transitionIn?: string;
    textEffect?: string;
  }>;
  format?: 'vertical' | 'horizontal';
  isDraft?: boolean;
  captionStyle?: 'pop' | 'karaoke' | 'subtitle';
  primaryColor?: string;
  accentColor?: string;
  downloadLocal?: boolean;
  outputDir?: string;
}

/**
 * 1. Lista todos os templates oficiais disponíveis no DarkTube Flow com tempos e modelos.
 */
export async function listFlowTemplates() {
  return FLOW_TEMPLATES.map((t) => {
    const takes = t.defaults?.takes || 5;
    const seconds = t.defaults?.seconds || 6;
    return {
      id: t.id,
      name: t.name,
      description: t.description,
      niche: t.niche,
      subniche: t.subniche,
      length: t.length,
      trend: t.trend,
      videoModel: t.defaults?.model || 'Omni 1.2 Flash',
      secondsPerTake: seconds,
      defaultTakesCount: takes,
      totalDurationSeconds: takes * seconds,
      availableModels: VIDEO_MODELS.map((m) => m.value),
      availableSeconds: TAKE_SECONDS,
      beats: t.beats,
      defaults: t.defaults,
      fields: t.fields.map((f) => ({
        id: f.id,
        label: f.label,
        type: f.type,
        default: f.default,
        options: f.options,
      })),
    };
  });
}

/**
 * Resolve o usuário padrão no banco do DarkTube para vincular projetos.
 */
export async function resolveDefaultUserId(): Promise<string> {
  const mcpUser = getMcpUserId();
  if (mcpUser) return mcpUser;
  try {
    const { rows } = await pool.query('SELECT id FROM public.users ORDER BY created_at ASC LIMIT 1');
    if (rows && rows.length > 0) return rows[0].id;
  } catch (err: any) {
    console.warn('[MCP DarkTube] Não foi possível consultar tabela users:', err.message);
  }
  return '00000000-0000-0000-0000-000000000000';
}

/**
 * 2. Faz o download do arquivo de vídeo gerado para a pasta interna ./midia/criativos/ do projeto atual.
 */
export async function downloadCreativeToLocal(
  videoUrl: string,
  outputDir = './midia/criativos',
  preferredFileName?: string
): Promise<{ success: boolean; filePath: string; sizeBytes: number; error?: string }> {
  try {
    const resolvedUrl = videoUrl.startsWith('http')
      ? videoUrl
      : `${DARKTUBE_BASE_URL}${videoUrl.startsWith('/') ? '' : '/'}${videoUrl}`;

    const parsedUrl = new URL(resolvedUrl);
    const fileName =
      preferredFileName ||
      path.basename(parsedUrl.pathname) ||
      `criativo_${Date.now()}.mp4`;

    const targetDir = path.resolve(/*turbopackIgnore: true*/ process.cwd(), outputDir);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }

    const filePath = path.join(/*turbopackIgnore: true*/ targetDir, fileName);
    console.log(`[MCP DarkTube] Baixando vídeo de ${resolvedUrl} para ${filePath}...`);

    const res = await fetch(resolvedUrl);
    if (!res.ok) {
      throw new Error(`Falha ao baixar vídeo (${res.status} ${res.statusText}): ${resolvedUrl}`);
    }

    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    fs.writeFileSync(filePath, buffer);

    return {
      success: true,
      filePath,
      sizeBytes: buffer.length,
    };
  } catch (err: any) {
    console.error('[MCP DarkTube] Erro no download local:', err);
    return {
      success: false,
      filePath: '',
      sizeBytes: 0,
      error: err.message,
    };
  }
}

/**
 * 3. Renderiza a composição real no Remotion Server (com timeout de 5 minutos e pool de candidatos).
 */
export async function renderCreative(input: RenderCreativeInput) {
  const userId = await resolveDefaultUserId();
  const isVertical = (input.format || 'vertical') === 'vertical';
  const historyId = `mcp_${Date.now()}_${Math.random().toString(36).substring(7)}`;
  const templateId = input.templateId || 'ShortVideo';
  const kind = input.scenes?.length === 1 ? 'single_scene' : 'full_video';

  return await runQueuedRenderTask(
    {
      userId,
      engine: 'remotion',
      kind,
      title: `Remotion ${templateId} (${input.scenes?.length || 0} cenas)`,
      payload: { templateId, isDraft: Boolean(input.isDraft), scenesCount: input.scenes?.length || 0 },
    },
    async () => {
      const composition = {
        scenes: input.scenes,
        format: isVertical ? 'vertical' : 'horizontal',
        captionStyle: input.captionStyle || 'pop',
        primaryColor: input.primaryColor || '#EAB308',
        accentColor: input.accentColor || '#FFFFFF',
        showWatermark: false,
      };

      let res: Response | null = null;
      let lastError: Error | null = null;

      for (const base of CANDIDATE_URLS) {
        const cleanBase = base.replace(/\/+$/, '');
        const endpoint = input.isDraft
          ? `${cleanBase}/render-draft`
          : `${cleanBase}/render`;

        try {
          console.log(`[MCP DarkTube] Tentando Remotion Server em ${endpoint}...`);
          const attempt = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              historyId,
              templateId,
              composition,
              callbackUrl: `${DARKTUBE_BASE_URL}/api/mcp/callback`,
            }),
            signal: AbortSignal.timeout(300000),
          });

          if (attempt.ok) {
            res = attempt;
            console.log(`[MCP DarkTube] Remotion render concluído com sucesso em ${cleanBase}!`);
            break;
          } else {
            const text = await attempt.text().catch(() => attempt.statusText);
            console.warn(`[MCP DarkTube] Candidato ${cleanBase} retornou HTTP ${attempt.status}: ${text}`);
          }
        } catch (err: any) {
          console.warn(`[MCP DarkTube] Falha ao conectar em ${cleanBase}: ${err.message}`);
          lastError = err;
        }
      }

      if (!res) {
        throw new Error(`Falha ao conectar no Remotion Server: ${lastError?.message || 'Nenhum candidato respondeu'}`);
      }

      const result = await res.json();
      const rawVideoUrl = result.draftVideoUrl || result.videoUrl || result.outputUrl || '';

      const videoUrl = rawVideoUrl.startsWith('http')
        ? rawVideoUrl
        : `${DARKTUBE_BASE_URL}${rawVideoUrl.startsWith('/') ? '' : '/'}${rawVideoUrl}`;

      const sheetUrl = result.contactSheetUrl
        ? (result.contactSheetUrl.startsWith('http')
            ? result.contactSheetUrl
            : `${DARKTUBE_BASE_URL}${result.contactSheetUrl.startsWith('/') ? '' : '/'}${result.contactSheetUrl}`)
        : null;

      let localFile: { success: boolean; filePath: string; sizeBytes: number } | null = null;
      if (input.downloadLocal && videoUrl) {
        localFile = await downloadCreativeToLocal(videoUrl, input.outputDir);
      }

      return {
        success: true,
        historyId,
        videoUrl,
        contactSheetUrl: sheetUrl,
        isDraft: Boolean(input.isDraft),
        localFile,
      };
    }
  );
}

/** Roteiro de IA para a oferta pedida (mesmo caminho do flow): usado pelo flow e pela previa gratuita do script_only. */
async function generateAiScript(ctx: {
  offer: string; angle?: string; presetChosen: boolean; presetTitle: string; templateId: string; videoModel?: string;
  secondsPerTake?: number; quality?: string; format: string; takesCount?: number; benefits: string; customIdea: string;
  templateParams: Record<string, any>;
}) {
  const { offer, angle, presetChosen, presetTitle, templateId, videoModel, secondsPerTake, quality, format, takesCount, benefits, customIdea, templateParams } = ctx;
  const selectedPreset = { title: presetTitle };
  const TEMPLATE_ALIASES: Record<string, string> = {
    'historia-moral': 'novelinha-dramatica',
    'fabula': 'novelinha-dramatica',
    'fabula-moral': 'novelinha-dramatica',
    'drama': 'novelinha-dramatica',
    'romance': 'novelinha-dramatica',
    'novelinha': 'novelinha-dramatica',
  };
  const normalizedTemplateId = TEMPLATE_ALIASES[String(templateId || '').trim().toLowerCase()] || templateId;
  const resolved = getFlowTemplate(normalizedTemplateId);
  if (!resolved && templateId && !customIdea) {
    throw new Error(`Template "${templateId}" não encontrado no catálogo. Use um ID válido: ${FLOW_TEMPLATES.map((x) => x.id).join(', ')}`);
  }
  const t: FlowTemplate = resolved || getFlowTemplate('livre') || FLOW_TEMPLATES[0];
  const isProductOrRecipeTemplate = t.id === 'produto-tiktok-shop' || t.id === 'receita-viral' || t.id === 'receita-chromakey-expert';

  const resolvedTakesCount = takesCount || t.defaults?.takes || 4;
  const resolvedModel = videoModel || t.defaults?.model || 'Omni 1.2 Flash';
  const rawSeconds = secondsPerTake || t.defaults?.seconds || 6;
  const resolvedSeconds = clampSecondsForModel(rawSeconds, resolvedModel);
  const resolvedQuality = quality || t.defaults?.quality || '360p';

  const params: FlowParams = {
    tema: presetChosen ? `${offer} - ${selectedPreset.title}` : (customIdea ? `${offer} — ${customIdea}` : offer),
    produto: offer,
    beneficios: benefits || (isProductOrRecipeTemplate ? 'Sem glúten, sem açúcar, sem lactose, pronto em 5 minutos' : ''),
    estilo: angle === 'pao-frigideira' ? 'dor' : 'objecao',
    roteiro: String(templateParams?.roteiro || ''),
    idioma: 'pt-BR',
    realismo: t.defaults?.realismo || 'cinematografico',
    takes: resolvedTakesCount,
    seconds: resolvedSeconds,
    aspect: format === '9:16' ? '9:16' : '16:9',
    model: resolvedModel,
    quality: resolvedQuality,
    ...templateParams,
  };
  if (params.realismo) {
    params.realismo = normalizeRealism(String(params.realismo));
  }

  if (t.id === 'receita-viral') {
    if (!params.prato) params.prato = offer;
    if (!params.voz) params.voz = 'sem_voz';
    if (!params.tipo) params.tipo = 'tres_ingredientes';
    if (!params.cta) params.cta = 'RECEITA';
  }

  let script: FlowScript | null = null;
  const defaultUserId = await resolveDefaultUserId().catch(() => '');
  const userOpenAiKey = defaultUserId ? await getUserApiKey(defaultUserId, 'openai').catch(() => '') : '';
  const apiKey = userOpenAiKey;

  if (!apiKey) {
    throw new Error('Chave da OpenAI não configurada nas credenciais da conta (public.user_api_keys). Cadastre a chave no painel de credenciais para criar o roteiro.');
  }

  try {
    const system = buildSystemPrompt(t, params);
    const text = await callFlowLLM('openai', apiKey, system, `Gere o roteiro completo com exatamente ${resolvedTakesCount} takes conectados em sequência causal para "${offer}".`);
    const json = extractJson(text);
    if (json && typeof json === 'object') {
      script = normalizeScript(json, t, params);
      const errors = validateScript(script, t, params).filter((x) => x.level === 'erro');
      if (errors.length > 0) {
        try {
          const { buildRepairPrompt } = await import('@/lib/flow-script');
          const repairPrompt = buildRepairPrompt(script, errors);
          const repairedText = await callFlowLLM('openai', apiKey, system, repairPrompt);
          const repairedJson = extractJson(repairedText);
          if (repairedJson && typeof repairedJson === 'object') {
            script = normalizeScript(repairedJson, t, params);
          }
        } catch (repairErr: any) {
          console.warn(`[MCP DarkTube] Aviso no reparo de roteiro (${errors.length} erro(s)): ${repairErr.message}`);
        }
      }
    }
  } catch (err: any) {
    throw new Error(`Falha ao gerar roteiro via OpenAI LLM: ${err.message}`);
  }

  if (!script) {
    throw new Error('A IA da OpenAI não retornou um roteiro estruturado válido.');
  }

  // Duracao pedida de forma explicita: todos os takes saem com ela. O roteiro da IA devolve 5, 7 e 8 s por cima do
  // pedido, e a barra de duracao do Flow nem sempre aceita o ajuste. Sem pedido, vale a duracao de cada take do roteiro.
  if (secondsPerTake) {
    for (const k of script.takes) k.seconds = resolvedSeconds;
  }

  return { t, params, script, apiKey, resolvedTakesCount, resolvedModel, resolvedSeconds, resolvedQuality };
}

/**
 * 4. Pipeline 3 (Híbrido):
 * - pipelineMode: 'remotion' (Padrão) -> Renderiza na hora o MP4 real com cortes, legendas pop e baixa localmente.
 * - pipelineMode: 'flow'              -> Cria projeto oficial no /flow, gera prompts e enfileira no Google Flow.
 * - pipelineMode: 'script_only'       -> Gera o roteiro e copy para o Meta Ads sem disparar renders.
 */
export async function createCampaignCreative(input: CampaignCreativeInput) {
  const {
    offer,
    angle: rawAngle,
    pipelineMode: rawMode,
    templateId = 'produto-tiktok-shop',
    videoModel,
    secondsPerTake,
    quality,
    format = '9:16',
    takesCount,
    benefits = '',
    customIdea = '',
    templateParams = {},
    isDraft = true,
    downloadLocal = true,
    outputDir = './midia/criativos',
    queueTakes = true,
    waitForSeconds: rawWaitForSeconds,
  } = input;
  // Sem angulo de preset o criativo e da oferta pedida: o preset de pao nunca vale por padrao. Sem modo, o padrao e a
  // previa gratuita do roteiro (script_only), nao um render.
  const angle = rawAngle || 'pao-frigideira';
  const pipelineMode: PipelineMode = rawMode || 'script_only';
  const waitForSeconds = rawWaitForSeconds ?? (pipelineMode === 'flow' && queueTakes ? 600 : 0);

  const presets: Record<string, any> = {
    'pao-frigideira': {
      title: 'Pão de Frigideira Fofinho (Café da Manhã em 5 min)',
      hook: 'Você não precisa cortar o pão quentinho de manhã para desinchar a barriga...',
      copy: {
        headline: 'Pão de Frigideira Low Carb em 5 Minutos',
        body: 'Coma pão quentinho todos os dias sem estufar a barriga. Pegue o livro completo com 365 receitas sem açúcar, sem glúten e sem leite.',
        cta: 'Chamar no WhatsApp',
      },
      scenes: [
        {
          index: 0,
          durationSeconds: 4,
          captionText: 'Você não precisa cortar o pão quentinho de manhã para desinchar...',
          animationStyle: 'kenburns-center',
          transitionIn: 'fade',
          textEffect: 'pop',
          action: 'Mãos partindo um pãozinho dourado e fofinho recém-saído da frigideira. Vapor quente subindo da massa aerada.',
          camera: 'macro close-up on hands opening the steaming bread',
          line: 'Você não precisa cortar o pão quentinho de manhã para desinchar a barriga...',
        },
        {
          index: 1,
          durationSeconds: 4,
          captionText: 'Essa receita leva só 3 ingredientes e fica pronta em 5 minutos na frigideira!',
          animationStyle: 'kenburns-right',
          transitionIn: 'slide-right',
          textEffect: 'pop',
          action: 'Massa cremosa caindo na frigideira antiaderente untada, dourando rapidamente com bolhas suaves.',
          camera: 'medium overhead angle of skillet on small stove',
          line: 'Essa receita leva só 3 ingredientes simples e fica pronta em 5 minutos na frigideira!',
        },
        {
          index: 2,
          durationSeconds: 4,
          captionText: 'Sem glúten, sem açúcar e sem lactose, tão fofinho que derrete a manteiga.',
          animationStyle: 'kenburns-left',
          transitionIn: 'fade',
          textEffect: 'pop',
          action: 'Uma fatia de manteiga derretendo sobre o pão ainda quente no prato rústico.',
          camera: 'close-up shot on melting butter dripping down bread crust',
          line: 'É 100% sem glúten, sem açúcar e sem leite. Tão macio que derrete na boca.',
        },
        {
          index: 3,
          durationSeconds: 5,
          captionText: 'Toque em Saiba Mais para receber as 365 receitas direto no seu WhatsApp!',
          animationStyle: 'kenburns-center',
          transitionIn: 'slide-up',
          textEffect: 'bounce',
          action: 'Smartphone na mão exibindo a capa digital das 365 Receitas com botão verde de WhatsApp.',
          camera: 'medium eye-level shot pointing down towards screen',
          line: 'Toque no botão abaixo agora e me manda um oi no WhatsApp para receber o livro completo!',
        },
      ],
    },
    'doce-sem-culpa': {
      title: 'Doce Sem Culpa (Brownie Cremoso Sem Açúcar)',
      hook: 'Pare de passar vontade de comer doce achando que vai estragar a sua dieta...',
      copy: {
        headline: 'Brownie e Sobremesas Saudáveis Sem Açúcar',
        body: 'Mata a vontade de doce sem peso na consciência e sem glúten. Mais de 365 opções práticas para a família toda.',
        cta: 'Chamar no WhatsApp',
      },
      scenes: [
        {
          index: 0,
          durationSeconds: 4,
          captionText: 'Pare de passar vontade de comer doce achando que vai engordar...',
          animationStyle: 'kenburns-center',
          transitionIn: 'fade',
          textEffect: 'pop',
          action: 'Pedaço generoso de brownie de chocolate escuro e úmido com morangos frescos ao redor.',
          camera: 'macro push-in on rich dark chocolate brownie texture',
          line: 'Pare de passar vontade de comer doce achando que vai engordar...',
        },
        {
          index: 1,
          durationSeconds: 4,
          captionText: 'Esse brownie cremoso de cacau não leva nem um grama de açúcar refinado ou trigo.',
          animationStyle: 'kenburns-right',
          transitionIn: 'slide-right',
          textEffect: 'pop',
          action: 'Colher afundando lentamente na textura macia do brownie revelando o centro cremoso.',
          camera: 'slow tilt-down following dessert spoon cutting the slice',
          line: 'Esse brownie cremoso de cacau não leva nem um grama de açúcar refinado ou trigo.',
        },
        {
          index: 2,
          durationSeconds: 4,
          captionText: 'Mata a fissura por doce sem dar pico de glicose e ajuda a manter o foco.',
          animationStyle: 'kenburns-left',
          transitionIn: 'fade',
          textEffect: 'pop',
          action: 'Prato gourmet pronto com calda de cacau 70% brilhante sobre a mesa elegante.',
          camera: 'steady eye-level close-up with appetizing natural light',
          line: 'Mata a fissura por doce sem dar pico de glicose e ajuda a manter o foco.',
        },
        {
          index: 3,
          durationSeconds: 5,
          captionText: 'Toque em Saiba Mais para ter sobremesas saudáveis todos os dias!',
          animationStyle: 'kenburns-center',
          transitionIn: 'slide-up',
          textEffect: 'bounce',
          action: 'Apostila aberta na tela do celular com botão verde em destaque.',
          camera: 'medium shot pointing down towards the CTA link',
          line: 'Toque em Saiba Mais para ter sobremesas saudáveis todos os dias!',
        },
      ],
    },
    'mosaico-365': {
      title: 'Mosaico 365 Dias (Variedade e Praticidade)',
      hook: 'Nunca mais passe pelo estresse de não saber o que cozinhar para manter a saúde...',
      copy: {
        headline: 'Guia 365 Receitas Fáceis Sem Glúten e Sem Leite',
        body: 'Um prato novo para cada dia do ano. Receitas práticas de até 15 minutos para desinchar e comer bem.',
        cta: 'Chamar no WhatsApp',
      },
      scenes: [
        {
          index: 0,
          durationSeconds: 4,
          captionText: 'Cansada de comer sempre a mesma comida sem graça na dieta?',
          animationStyle: 'kenburns-center',
          transitionIn: 'fade',
          textEffect: 'pop',
          action: 'Mesa farta e colorida com 3 pratos diferentes: salada vibrante, quiche e sobremesa saudável.',
          camera: 'wide overhead dynamic shot panning over healthy food layout',
          line: 'Cansada de comer sempre a mesma comida sem graça na dieta?',
        },
        {
          index: 1,
          durationSeconds: 4,
          captionText: 'São 365 receitas completas: café da manhã, almoço, lanche e jantar.',
          animationStyle: 'kenburns-right',
          transitionIn: 'slide-right',
          textEffect: 'pop',
          action: 'Páginas do livro de receitas sendo folheadas com fotos de pratos reais apetitosos.',
          camera: 'close-up tracking hands flipping through recipe handbook',
          line: 'São 365 receitas completas: café da manhã, almoço, lanche e jantar.',
        },
        {
          index: 2,
          durationSeconds: 4,
          captionText: 'Tudo com ingredientes simples que você já tem em casa.',
          animationStyle: 'kenburns-left',
          transitionIn: 'fade',
          textEffect: 'pop',
          action: 'Mãos preparando uma receita em apenas 10 minutos na bancada da cozinha.',
          camera: 'quick medium cut showing fast assembly in frying pan',
          line: 'Tudo com ingredientes simples que você já tem em casa.',
        },
        {
          index: 3,
          durationSeconds: 5,
          captionText: 'Toque abaixo e receba o material completo com valor promocional!',
          animationStyle: 'kenburns-center',
          transitionIn: 'slide-up',
          textEffect: 'bounce',
          action: 'Apresentação visual da oferta com celular e mensagem do WhatsApp.',
          camera: 'medium presenter shot pointing to WhatsApp link',
          line: 'Toque abaixo e receba o material completo com valor promocional!',
        },
      ],
    },
  };

  const selectedPreset = presets[angle] || presets['pao-frigideira'];
  // Os presets sao da oferta "365 receitas". So valem quando o chamador escolheu o angulo; sem ele, o padrao
  // (pao-frigideira) vazaria titulo, gancho e copy de outra oferta para o criativo.
  const presetChosen = !!input.angle && !!presets[input.angle];

  // ── CAMINHO 1: REMOTION RENDER (Vídeo Real em MP4 entregue na hora) ──
  if (pipelineMode === 'remotion') {
    if (!presetChosen) {
      throw new Error(`O modo "remotion" so renderiza os presets prontos (angle: ${Object.keys(presets).join(', ')}). Para a oferta "${offer}" use pipelineMode "flow" (gera os takes) ou "script_only" (roteiro e copy gratis, sem gastar credito).`);
    }
    console.log(`[MCP DarkTube] Disparando Pipeline 3 (Remotion MP4) para oferta=${offer}, angulo=${angle}...`);

    const renderResult = await renderCreative({
      templateId: 'ShortVideo',
      scenes: selectedPreset.scenes,
      format: format === '9:16' ? 'vertical' : 'horizontal',
      isDraft,
      downloadLocal,
      outputDir,
    });

    const totalDuration = selectedPreset.scenes.reduce((sum: number, sc: any) => sum + (sc.durationSeconds || 4), 0);

    return {
      success: true,
      pipelineMode: 'remotion',
      engine: 'Remotion Render Server (:3001)',
      offer,
      angle,
      videoModel: 'Remotion React / Chromium Headless',
      totalDurationSeconds: totalDuration,
      scenesCount: selectedPreset.scenes.length,
      format,
      title: selectedPreset.title,
      copyMetaAds: selectedPreset.copy,
      videoUrl: renderResult.videoUrl,
      contactSheetUrl: renderResult.contactSheetUrl,
      isDraft,
      localFile: renderResult.localFile,
      status: 'video_delivered',
    };
  }

  // ── CAMINHO 2: NATIVO DO /FLOW (Google Flow Takes + Fila + Whisper) ──
  if (pipelineMode === 'flow') {
    console.log(`[MCP DarkTube] Disparando Pipeline 3 (Nativo do /flow) para oferta=${offer}...`);
    const { t, params, script, apiKey, resolvedTakesCount, resolvedModel, resolvedSeconds, resolvedQuality } = await generateAiScript({
      offer, angle, presetChosen, presetTitle: selectedPreset.title, templateId, videoModel, secondsPerTake, quality, format, takesCount, benefits, customIdea, templateParams,
    });
    const finalScript: FlowScript = script;

    // Copy do Meta Ads da oferta pedida: a do preset so entra se o angulo foi escolhido de proposito.
    const flowCopy = presetChosen
      ? selectedPreset.copy
      : {
          headline: finalScript.seo?.title || finalScript.title || offer,
          body: [finalScript.seo?.caption, (finalScript.seo?.hashtags || []).join(' ')].filter(Boolean).join('\n\n'),
          cta: String(templateParams.cta || 'Saiba mais'),
        };
    const flowHook = finalScript.seo?.hook || (presetChosen ? selectedPreset.hook : '');

    const explicitChars: CampaignCharacterInput[] = Array.isArray(input.characters) && input.characters.length > 0
      ? input.characters
      : (input.character ? [input.character] : []);

    for (let idx = 0; idx < explicitChars.length; idx++) {
      const charInput = explicitChars[idx];
      const charId = `c${idx + 1}`;
      const existingCharIndex = finalScript.characters.findIndex((c) => c.id === charId);
      const prevChar = existingCharIndex >= 0 ? finalScript.characters[existingCharIndex] : finalScript.characters[idx];
      const normUrl = charInput.sheetUrl ? (normalizeStorageReference(charInput.sheetUrl, `characters[${idx}].sheetUrl`) || undefined) : undefined;
      const newChar: FlowCharacter = {
        id: charId,
        name: charInput.name || prevChar?.name || `Personagem ${idx + 1}`,
        description: charInput.description || prevChar?.description || 'Pessoa comunicativa e expressiva',
        voice: charInput.voice || prevChar?.voice || 'natural',
        sheetUrl: normUrl,
        sheetStatus: normUrl ? 'aprovada' : (charInput.generateSheet ? (queueTakes ? 'gerando' : 'aguardando') : undefined),
      };

      if (existingCharIndex >= 0) {
        finalScript.characters[existingCharIndex] = newChar;
      } else {
        finalScript.characters.push(newChar);
      }
    }

    const shouldGenerateSheets = Boolean(input.character?.generateSheet || explicitChars.some((c) => c.generateSheet));
    if (shouldGenerateSheets) {
      finalScript.characters = finalScript.characters.map((c) => {
        if (isVoiceOnlyCharacter(c) || c.sheetUrl) return c;
        return {
          ...c,
          sheetStatus: queueTakes ? 'gerando' : 'aguardando',
        };
      });
    }

    let savedProject = null;
    try {
      const userId = await resolveDefaultUserId();
      savedProject = await createFlowProject({
        userId,
        templateId: t.id,
        params,
        script: finalScript,
        provider: apiKey ? 'openai' : 'preset',
      });

      if (queueTakes) {
        // Se pediu para gerar as folhas dos personagens por IA, gera para TODOS os personagens visuais sem foto anexada:
        if (shouldGenerateSheets) {
          for (let idx = 0; idx < finalScript.characters.length; idx++) {
            const charToGenerate = finalScript.characters[idx];
            if (isVoiceOnlyCharacter(charToGenerate) || charToGenerate.sheetUrl) continue;
            const sheetPrompt = buildSheetPrompt(charToGenerate, String(params.realismo || ''), isChromaKeyTemplate(t.id));
            await createFlowJob({
              userId,
              kind: 'image',
              prompt: sheetPrompt,
              params: {
                aspectRatio: String(params.aspect || '9:16'),
                model: 'Nano Banana Pro',
                characterId: charToGenerate.id,
              },
              projectId: savedProject.id,
              takeIndex: idx,
              role: 'character_sheet',
              deadlineMinutes: 720,
            });
          }
        }

        for (const take of finalScript.takes) {
          const ref = takeReference(finalScript, take, params);
          const prompt = buildTakePrompt(finalScript, take, params, t, ref);
          await createFlowJob({
            userId,
            kind: 'video',
            prompt,
            params: {
              aspectRatio: String(params.aspect),
              duration: take.seconds || resolvedSeconds,
              resolution: resolvedQuality,
              model: take.model || resolvedModel,
              ...(ref.refImageUrl ? { refImageUrl: normalizeStorageReference(ref.refImageUrl, 'refImageUrl') } : {}),
            },
            projectId: savedProject.id,
            takeIndex: take.n,
            role: 'take',
            deadlineMinutes: 720,
          });
        }
        await updateFlowProject(userId, savedProject.id, { status: 'queued' });
      }
    } catch (dbErr: any) {
      console.error(`[MCP DarkTube] Falha ao enfileirar takes/jobs no Flow: ${dbErr.message}`); throw dbErr;
    }

    const totalDuration = finalScript.takes.reduce((sum, tk) => sum + (tk.seconds || resolvedSeconds), 0);

    // Se o solicitante pediu para aguardar a conclusão no Flow:
    if (waitForSeconds > 0 && savedProject?.id && queueTakes) {
      console.log(`[MCP DarkTube] Aguardando até ${waitForSeconds}s para conclusão dos takes no Google Flow...`);
      const startWait = Date.now();
      const maxMs = waitForSeconds * 1000;
      while (Date.now() - startWait < maxMs) {
        await new Promise((r) => setTimeout(r, 5000));
        try {
          const statusResult = await getCreativeStatus({
            projectId: savedProject.id,
            assembleIfReady: true,
            downloadLocal,
            outputDir,
          });
          if (statusResult.awaitingCharacterApproval || (statusResult.isComplete && statusResult.finalVideoUrl)) {
            return {
              success: true,
              pipelineMode: 'flow',
              engine: 'DarkTube Flow Engine (/flow + Google Flow Queue)',
              offer,
              angle,
              projectId: savedProject.id,
              flowUrl: `${DARKTUBE_BASE_URL}/flow`,
              videoModel: resolvedModel,
              totalDurationSeconds: totalDuration,
              title: finalScript.title,
              hook: flowHook,
              copyMetaAds: flowCopy,
              awaitingCharacterApproval: statusResult.awaitingCharacterApproval,
              character: statusResult.character,
              characters: statusResult.characters,
              finalVideoUrl: statusResult.finalVideoUrl,
              srtUrl: statusResult.srtUrl,
              takes: statusResult.takes,
              localFiles: statusResult.localFiles,
              status: statusResult.awaitingCharacterApproval ? 'awaiting_character_approval' : 'video_delivered',
            };
          }
        } catch (pollErr: any) {
          console.warn(`[MCP DarkTube] Polling status: ${pollErr.message}`);
        }
      }
    }

    return {
      success: true,
      pipelineMode: 'flow',
      engine: 'DarkTube Flow Engine (/flow + Google Flow Queue)',
      offer,
      angle,
      projectId: savedProject?.id || `flow_${Date.now()}`,
      flowUrl: `${DARKTUBE_BASE_URL}/flow`,
      videoModel: resolvedModel,
      secondsPerTake: resolvedSeconds,
      takesCount: finalScript.takes.length,
      totalDurationSeconds: totalDuration,
      aspectRatio: String(params.aspect),
      quality: resolvedQuality,
      title: finalScript.title,
      hook: flowHook,
      copyMetaAds: flowCopy,
      character: finalScript.characters[0]
        ? {
            id: finalScript.characters[0].id,
            name: finalScript.characters[0].name,
            description: finalScript.characters[0].description,
            voice: finalScript.characters[0].voice,
            sheetUrl: finalScript.characters[0].sheetUrl || null,
            sheetStatus: finalScript.characters[0].sheetStatus || (input.character?.generateSheet ? 'gerando' : 'nenhuma'),
          }
        : undefined,
      characters: finalScript.characters.map((c) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        voice: c.voice,
        sheetUrl: c.sheetUrl || null,
        sheetStatus: c.sheetStatus || (input.character?.generateSheet && !isVoiceOnlyCharacter(c) ? 'gerando' : 'nenhuma'),
        isVoiceOnly: isVoiceOnlyCharacter(c),
      })),
      takes: finalScript.takes.map((take) => {
        const ref = takeReference(finalScript, take, params);
        return {
          n: take.n,
          seconds: take.seconds || resolvedSeconds,
          model: take.model || resolvedModel,
          line: take.line,
          action: take.action,
          prompt: buildTakePrompt(finalScript, take, params, t, ref),
          referenceImage: ref.refImageUrl ? (normalizeStorageReference(ref.refImageUrl, 'refImageUrl') || null) : null,
          transition: take.transition || 'cut',
          sfx: take.sfx || 'none',
          mediaType: take.mediaType || 'ai_flow',
          assetUrl: take.assetUrl || null,
        };
      }),
      status: queueTakes ? 'queued_for_google_flow' : 'created_in_flow',
    };
  }

  // ── CAMINHO 3: SCRIPT ONLY (Apenas roteiro e copy) ──
  if (!presetChosen) {
    // Previa gratuita: roteiro, gancho e copy da oferta pedida gerados pela IA, sem criar projeto nem jobs.
    const { script, params: aiParams } = await generateAiScript({
      offer, angle: undefined, presetChosen, presetTitle: '', templateId, videoModel, secondsPerTake, quality, format, takesCount, benefits, customIdea, templateParams,
    });
    return {
      success: true,
      pipelineMode: 'script_only',
      offer,
      title: script.seo?.title || script.title || offer,
      hook: script.seo?.hook || '',
      copyMetaAds: {
        headline: script.seo?.title || script.title || offer,
        body: [script.seo?.caption, (script.seo?.hashtags || []).join(' ')].filter(Boolean).join('\n\n'),
        cta: String(templateParams.cta || 'Saiba mais'),
      },
      model: aiParams.model,
      secondsPerTake: aiParams.seconds,
      totalDurationSeconds: script.takes.reduce((sum, k) => sum + (Number(k.seconds) || Number(aiParams.seconds) || 0), 0),
      takes: script.takes,
      characters: script.characters,
      status: 'script_ready',
      note: 'Previa gratuita (sem projeto e sem creditos). Para gerar os videos use pipelineMode "flow".',
    };
  }
  const totalDuration = selectedPreset.scenes.reduce((sum: number, sc: any) => sum + (sc.durationSeconds || 4), 0);

  return {
    success: true,
    pipelineMode: 'script_only',
    offer,
    angle,
    totalDurationSeconds: totalDuration,
    scenesCount: selectedPreset.scenes.length,
    title: selectedPreset.title,
    copyMetaAds: selectedPreset.copy,
    scenes: selectedPreset.scenes,
    status: 'script_ready',
  };
}

const mask = (v: unknown) =>
  String(v ?? '')
    .replace(/https?:\/\/\S+/gi, '[link]')
    .replace(/\/api\/storage\/\S+/gi, '[arquivo]')
    .replace(/(eyJ[\w-]{10,}|sk-[\w-]{10,}|Bearer\s+\S+)/g, '[segredo]')
    .replace(/\s+/g, ' ')
    .slice(0, 300);

async function readExtensionDiagnostics(userId: string, projectId: string, jobIds: string[]) {
  try {
    const state: any = await getFlowAgentState(userId);
    const { rows } = await pool.query(
      `SELECT created_at, level, message FROM public.flow_logs
        WHERE user_id = $1 AND (project_id = $2 OR job_id::text = ANY($3::text[]))
        ORDER BY created_at DESC LIMIT 30`,
      [userId, projectId, jobIds]
    );
    const lastSeen = state?.last_seen ? new Date(state.last_seen) : null;
    return {
      version: state?.info?.version || null,
      build: state?.info?.build || null,
      mode: state?.info?.mode || null,
      lastHeartbeat: lastSeen ? lastSeen.toISOString() : null,
      secondsSinceHeartbeat: lastSeen ? Math.round((Date.now() - lastSeen.getTime()) / 1000) : null,
      pausedReason: state?.pause_reason ? mask(state.pause_reason) : null,
      logs: rows.reverse().map((r: any) => ({ at: new Date(r.created_at).toISOString(), level: r.level, message: mask(r.message) })),
    };
  } catch (e: any) {
    return { error: 'Não foi possível ler o diagnóstico da extensão.' };
  }
}

/**
 * 5. Consulta o status de um projeto no /flow (takes prontos, erros, folha de personagem e vídeo final montado).
 */
export async function getCreativeStatus(input: GetCreativeStatusInput): Promise<any> {
  const { projectId: rawProjectId, assembleIfReady = false, downloadLocal = false, outputDir = './midia/criativos', waitForSeconds = 0 } = input;

  if (waitForSeconds > 0) {
    const startWait = Date.now();
    const maxMs = waitForSeconds * 1000;
    while (Date.now() - startWait < maxMs) {
      // Evita baixar imagens/arquivos repetidamente a cada 5s durante o polling; baixa só ao retornar.
      const current = await getCreativeStatus({
        projectId: rawProjectId,
        assembleIfReady,
        downloadLocal: false,
        outputDir,
        waitForSeconds: 0,
      });
      if (
        current.finalVideoUrl ||
        current.awaitingCharacterApproval ||
        (current.progress.failedTakes > 0 && current.progress.inProgressTakes === 0)
      ) {
        return downloadLocal
          ? await getCreativeStatus({
              projectId: rawProjectId,
              assembleIfReady: false,
              downloadLocal: true,
              outputDir,
              waitForSeconds: 0,
            })
          : current;
      }
      await new Promise((r) => setTimeout(r, 5000));
    }
  }

  const { rows: projRows } = await pool.query(
    'SELECT * FROM public.flow_projects WHERE id::text = $1 OR id::text LIKE $2 ORDER BY created_at DESC LIMIT 1',
    [rawProjectId, `${rawProjectId}%`]
  );
  if (!projRows || projRows.length === 0) {
    throw new Error(`Projeto "${rawProjectId}" não foi encontrado no banco de dados.`);
  }
  const project = projRows[0];
  const projectId = String(project.id);
  const userId = project.user_id;

  const { rows: jobs } = await pool.query(
    'SELECT id, take_index, kind, role, status, params, result_url, error_message, claimed_at, finished_at, created_at FROM public.flow_jobs WHERE project_id = $1 ORDER BY take_index ASC NULLS FIRST, created_at ASC',
    [projectId]
  );

  const charJobs = jobs.filter((j: any) => j.role === 'character_sheet');
  const charJob = charJobs[0];
  const takeJobs = jobs.filter((j: any) => j.role === 'take' || j.kind === 'video');

  const rawCharacters: FlowCharacter[] = Array.isArray(project.script?.characters) ? project.script.characters : [];
  const characters = rawCharacters.map((c: FlowCharacter, idx: number) => {
    const matching = charJobs.filter(
      (j: any) => (j.params && j.params.characterId === c.id) || j.take_index === idx
    );
    const latestJob = matching[matching.length - 1];
    const rawUrl = c.sheetUrl || latestJob?.result_url || null;
    const absSheetUrl = rawUrl
      ? rawUrl.startsWith('http')
        ? rawUrl
        : `${DARKTUBE_BASE_URL}${rawUrl}`
      : null;
    const voiceOnly = isVoiceOnlyCharacter(c);
    return {
      id: c.id || `c${idx + 1}`,
      name: c.name || `Personagem ${idx + 1}`,
      description: c.description || '',
      voice: c.voice || 'natural',
      isVoiceOnly: voiceOnly,
      sheetUrl: absSheetUrl,
      sheetStatus: c.sheetStatus || (absSheetUrl ? 'aguardando' : 'nenhuma'),
      status: latestJob?.status || (absSheetUrl ? 'done' : voiceOnly ? 'voice_only' : 'none'),
      error:
        latestJob?.status === 'draft' || latestJob?.status === 'cancelled'
          ? latestJob.error_message || null
          : null,
    };
  });

  const charSheetUrl =
    characters[0]?.sheetUrl ||
    (charJob?.result_url
      ? charJob.result_url.startsWith('http')
        ? charJob.result_url
        : `${DARKTUBE_BASE_URL}${charJob.result_url}`
      : null);

  const inProgressSheets = charJobs.filter(
    (j: any) => j.status === 'running' || j.status === 'queued' || j.status === 'collecting'
  ).length;
  const visualCharacters = characters.filter((c) => !c.isVoiceOnly);
  const awaitingCharacterApproval =
    inProgressSheets === 0 &&
    visualCharacters.some((c) => c.sheetStatus === 'aguardando' && Boolean(c.sheetUrl));

  const totalTakes = project.script?.takes?.length || takeJobs.length;
  const completedTakes = takeJobs.filter((j: any) => j.status === 'done' && j.result_url).length;
  const failedTakes = takeJobs.filter((j: any) => j.status === 'draft' || j.error_message).length;
  const inProgressTakes = takeJobs.filter((j: any) => j.status === 'running' || j.status === 'queued' || j.status === 'collecting').length;

  const allTakesDone = totalTakes > 0 && completedTakes === totalTakes;

  let finalUrl = project.final_url
    ? (project.final_url.startsWith('http') ? project.final_url : `${DARKTUBE_BASE_URL}${project.final_url}`)
    : null;
  let srtUrl = project.srt_url
    ? (project.srt_url.startsWith('http') ? project.srt_url : `${DARKTUBE_BASE_URL}${project.srt_url}`)
    : null;

  let assembleDurationMs: number | null = null;
  let assembleDurationLabel: string | null = null;
  if (allTakesDone && !finalUrl && assembleIfReady) {
    try {
      console.log(`[MCP DarkTube] Todos os ${totalTakes} takes prontos! Montando projeto ${projectId}...`);
      const asmResult = await assembleFlowProject(userId, projectId);
      finalUrl = asmResult.finalUrl.startsWith('http') ? asmResult.finalUrl : `${DARKTUBE_BASE_URL}${asmResult.finalUrl}`;
      srtUrl = asmResult.srtUrl ? (asmResult.srtUrl.startsWith('http') ? asmResult.srtUrl : `${DARKTUBE_BASE_URL}${asmResult.srtUrl}`) : null;
      assembleDurationMs = asmResult.assembleDurationMs;
      assembleDurationLabel = asmResult.assembleDurationLabel;
    } catch (asmErr: any) {
      console.warn(`[MCP DarkTube] Erro na montagem automática: ${asmErr.message}`);
    }
  }

  let localFiles: Record<string, any> = {};
  if (downloadLocal) {
    if (finalUrl) {
      localFiles.finalVideo = await downloadCreativeToLocal(finalUrl, outputDir, `flow_final_${projectId}.mp4`);
    }
    if (charSheetUrl) {
      localFiles.characterSheet = await downloadCreativeToLocal(charSheetUrl, outputDir, `character_${projectId}.jpg`);
    }
    const characterSheets: Record<string, any> = {};
    for (const c of characters) {
      if (c.sheetUrl) {
        characterSheets[c.id] = await downloadCreativeToLocal(
          c.sheetUrl,
          outputDir,
          `character_${projectId}_${c.id}.jpg`
        );
      }
    }
    if (Object.keys(characterSheets).length > 0) {
      localFiles.characterSheets = characterSheets;
    }
  }

  // So leitura, para acompanhar sem acesso a VPS: ultimo sinal da extensao e as ultimas linhas do log dos jobs do projeto.
  // Sem cookie, token, URL nem os dados anexos do log; so a mensagem (com links e segredos mascarados).
  const extension = await readExtensionDiagnostics(userId, projectId, jobs.map((j: any) => String(j.id)));

  const projectTiming = computeRenderTiming({
    createdAt: project.created_at,
    finishedAt: finalUrl ? project.assembled_at || new Date().toISOString() : null,
  });

  return {
    success: true,
    projectId,
    title: project.title,
    status: awaitingCharacterApproval ? 'awaiting_character_approval' : project.status,
    awaitingCharacterApproval,
    timing: {
      totalDeliveryMs: projectTiming.totalDeliveryMs,
      totalDeliveryLabel: projectTiming.totalDeliveryLabel,
      assembleDurationMs,
      assembleDurationLabel,
      isRunning: projectTiming.isRunning,
    },
    extension,
    isComplete: Boolean(finalUrl) || allTakesDone,
    progress: {
      totalTakes,
      completedTakes,
      failedTakes,
      inProgressTakes,
      inProgressSheets,
      percent: totalTakes > 0 ? Math.round((completedTakes / totalTakes) * 100) : 0,
    },
    character: {
      id: characters[0]?.id || 'c1',
      name: characters[0]?.name || project.script?.characters?.[0]?.name || 'Apresentador',
      sheetUrl: charSheetUrl,
      sheetStatus: characters[0]?.sheetStatus || (charSheetUrl ? 'aguardando' : 'nenhuma'),
      status: characters[0]?.status || charJob?.status || (charSheetUrl ? 'done' : 'none'),
      error: characters[0]?.error || (charJob?.status === 'draft' || charJob?.status === 'cancelled' ? (charJob.error_message || null) : null),
    },
    characters,
    // Retrato do personagem falhou: os takes ficam parados (nao gastam credito); o motivo aparece aqui em vez de "na fila 0/N".
    failureReason: project.status === 'failed'
      ? (takeJobs.find((j: any) => j.error_message)?.error_message || charJobs.find((j: any) => j.error_message)?.error_message || 'O projeto falhou.')
      : null,
    finalVideoUrl: finalUrl,
    srtUrl,
    takes: takeJobs.map((j: any) => {
      const takeMeta = project.script?.takes?.find((t: any) => t.n === j.take_index);
      const tInfo = computeRenderTiming({
        createdAt: j.created_at,
        startedAt: j.claimed_at || j.created_at,
        finishedAt: j.finished_at,
      });
      return {
        takeIndex: j.take_index,
        kind: j.kind,
        status: j.status,
        durationMs: tInfo.renderDurationMs ?? tInfo.totalDeliveryMs,
        durationLabel: tInfo.renderDurationLabel ?? tInfo.totalDeliveryLabel,
        videoUrl: j.result_url ? (j.result_url.startsWith('http') ? j.result_url : `${DARKTUBE_BASE_URL}${j.result_url}`) : null,
        error: j.error_message || null,
        transition: takeMeta?.transition || 'cut',
        sfx: takeMeta?.sfx || 'none',
        mediaType: takeMeta?.mediaType || 'ai_flow',
        assetUrl: takeMeta?.assetUrl || null,
      };
    }),
    localFiles: Object.keys(localFiles).length > 0 ? localFiles : undefined,
  };
}

/**
 * 6. Dispara a montagem de um projeto do /flow via ffmpeg, gerando o MP4 unificado com legendas.
 */
export async function assembleFlowCreative(input: AssembleCreativeInput) {
  const { projectId: rawProjectId, downloadLocal = true, outputDir = './midia/criativos' } = input;
  const { rows } = await pool.query(
    'SELECT id, user_id FROM public.flow_projects WHERE id::text = $1 OR id::text LIKE $2 ORDER BY created_at DESC LIMIT 1',
    [rawProjectId, `${rawProjectId}%`]
  );
  if (!rows || rows.length === 0) throw new Error(`Projeto "${rawProjectId}" não foi encontrado no banco de dados.`);
  const projectId = String(rows[0].id);
  const userId = rows[0].user_id;

  const asm = await assembleFlowProject(userId, projectId);
  const finalUrl = asm.finalUrl.startsWith('http') ? asm.finalUrl : `${DARKTUBE_BASE_URL}${asm.finalUrl}`;
  const srtUrl = asm.srtUrl ? (asm.srtUrl.startsWith('http') ? asm.srtUrl : `${DARKTUBE_BASE_URL}${asm.srtUrl}`) : null;

  let localFile = null;
  if (downloadLocal && finalUrl) {
    localFile = await downloadCreativeToLocal(finalUrl, outputDir, `flow_final_${projectId}.mp4`);
  }

  return {
    success: true,
    projectId,
    finalUrl,
    srtUrl,
    burned: asm.burned,
    takesCount: asm.takes,
    durationSeconds: asm.seconds,
    assembleDurationMs: asm.assembleDurationMs,
    assembleDurationLabel: asm.assembleDurationLabel,
    localFile,
  };
}

export interface ReplaceCreativeAudioInput {
  projectId?: string;
  videoPathOrUrl?: string;
  audioPathOrUrl?: string;
  voiceMode?: 'external' | 'changer' | 'native';
  voiceId?: string;
  lipsync?: boolean;
  layout?: 'expert' | 'split' | 'auto';
  scriptText?: string;
  outputDir?: string;
  filename?: string;
}

/**
 * 7. Substitui o áudio de um criativo ou projeto do /flow por um áudio gravado externo (.webm, .mp3),
 * aplicando a Tríade do Slot Atômico (início aos 0.14s, anti-buraco, forced alignment e Y adaptativo).
 */
export async function replaceCreativeAudio(input: ReplaceCreativeAudioInput) {
  const { projectId, videoPathOrUrl, audioPathOrUrl, voiceId, lipsync = false, layout, scriptText, outputDir = './midia/criativos', filename } = input;
  const voiceMode = input.voiceMode === 'native' || input.voiceMode === 'changer' ? input.voiceMode : 'external';

  if (projectId) {
    const { rows } = await pool.query(
      'SELECT id, user_id FROM public.flow_projects WHERE id::text = $1 OR id::text LIKE $2 ORDER BY created_at DESC LIMIT 1',
      [projectId, `${projectId}%`]
    );
    if (!rows || rows.length === 0) throw new Error(`Projeto "${projectId}" não foi encontrado no banco de dados.`);
    const realId = String(rows[0].id);
    const userId = rows[0].user_id;

    return await replaceProjectAudio({
      userId,
      projectId: realId,
      audioInput: audioPathOrUrl,
      voiceMode,
      voiceId,
      lipsync,
      layout,
      scriptText,
      outputDir,
      filename,
    });
  }

  if (!videoPathOrUrl) {
    throw new Error('É necessário fornecer pelo menos um "projectId" ou "videoPathOrUrl".');
  }

  const targetDir = path.resolve(/*turbopackIgnore: true*/ process.cwd(), outputDir);
  fs.mkdirSync(targetDir, { recursive: true });
  const outName = filename || `audio_replaced_${Date.now()}.mp4`;
  const outPath = path.join(/*turbopackIgnore: true*/ targetDir, outName);

  return await replaceVideoAudio({
    videoInput: videoPathOrUrl,
    audioInput: audioPathOrUrl,
    voiceMode,
    voiceId,
    outputPath: outPath,
    lipsync,
    layout,
    scriptText,
    syncWhisper: true,
  });
}

export interface RenderDarkClipInput {
  videoUrlOrLink: string;
  layoutName?: string;
  headline?: {
    remodelAi?: boolean;
    mainText?: string;
    subText?: string;
    primaryColor?: string;
    secondaryColor?: string;
  };
  videoPlacement?: {
    cropTop?: number;
    cropBottom?: number;
    fitMode?: 'contain' | 'cover';
    borderRadius?: number;
    scale?: number;
  };
  /** Borda-Zero: cut white/black borders and the original creator card before rendering (default true). */
  autoCleanBorders?: boolean;
  /** Face-Guard: drop the stretches where a human face shows up (default true). */
  removeFaces?: boolean;
  /** Trim burned-in caption bands sitting on the top/bottom of the footage (default true; ignored with cleanBox). */
  removeBurnedCaptions?: boolean;
  /** Manual clean area in source pixels; overrides the auto detector (e.g. to also drop burned-in text). */
  cleanBox?: { x: number; y: number; width: number; height: number };
  durationInSeconds?: number;
  downloadLocal?: boolean;
  outputDir?: string;
  preferredFileName?: string;
  /** Posting queue: the rendered MP4 becomes a dark_clips_posts row (default enqueue=true). */
  post?: DarkClipPostInput;
}

export interface DarkClipPostInput {
  /** false skips the queue entirely (default true). */
  enqueue?: boolean;
  title?: string;
  caption?: string;
  hashtags?: string[];
  /** Platforms to publish on (e.g. ["instagram","tiktok"]). Empty = stays as 'rendered', waiting for manual scheduling. */
  targetAccounts?: string[];
  /** Account ids per platform, or "all" (same shape as the /dark-clips scheduler). */
  accountMap?: Record<string, string | string[]>;
  facebookPageId?: string;
  /** ISO date; with targetAccounts the post becomes 'scheduled'. */
  scheduledAt?: string;
  /** With targetAccounts, publish right after the render. */
  dispatchNow?: boolean;
  /** Free tag of who produced it (e.g. miner profile id). */
  origin?: Record<string, any>;
}

/**
 * Writes the MCP render into dark_clips_posts so the scheduler/dispatcher can pick it up.
 * Without targetAccounts it never publishes: it shows up as 'rendered' in /dark-clips for manual scheduling.
 */
async function enqueueDarkClipPost(args: {
  userId: string;
  videoUrl: string;
  sourceLink: string;
  layoutName: string;
  headline: { mainText?: string; subText?: string };
  remodelData: any;
  post: DarkClipPostInput;
}) {
  const { userId, videoUrl, sourceLink, layoutName, headline, remodelData, post } = args;
  const targets = (post.targetAccounts || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean);
  const wantsSchedule = targets.length > 0 && (post.dispatchNow || post.scheduledAt);
  const scheduledAt = post.dispatchNow ? new Date() : post.scheduledAt ? new Date(post.scheduledAt) : null;
  if (scheduledAt && Number.isNaN(scheduledAt.getTime())) {
    throw new Error(`post.scheduledAt inválido: "${post.scheduledAt}" (use ISO 8601, ex: 2026-11-29T18:00:00-03:00).`);
  }

  const saved = await saveDarkClipPost({
    user_id: userId,
    title: post.title || headline.mainText || 'Dark Clip',
    rendered_video_url: videoUrl,
    remodel_data: {
      source: 'mcp',
      source_url: sourceLink,
      layout_name: layoutName,
      headline_main: headline.mainText,
      headline_sub: headline.subText,
      post_caption: post.caption || remodelData?.post_caption || undefined,
      hashtags: post.hashtags || remodelData?.hashtags || [],
      facebook_page_id: post.facebookPageId,
      selected_accounts_by_platform: post.accountMap,
      dispatch_now: Boolean(post.dispatchNow),
      origin: post.origin,
    },
    scheduled_at: wantsSchedule && scheduledAt ? scheduledAt.toISOString() : undefined,
    status: wantsSchedule ? 'scheduled' : 'rendered',
    target_accounts: targets,
  } as any);

  if (wantsSchedule) {
    // Same path as the /dark-clips schedule route: the daemon dispatches when scheduled_at is due.
    import('@/lib/dark-clips-scheduler')
      .then(({ checkDueScheduledPosts }) => checkDueScheduledPosts())
      .catch(() => {});
  }

  return {
    postId: saved.id,
    status: saved.status,
    scheduledAt: saved.scheduled_at || null,
    targetAccounts: targets,
    note: wantsSchedule
      ? 'Post agendado: o scheduler do DarkTube publica quando o horário chegar.'
      : 'Post salvo como "rendered" na fila do /dark-clips, sem redes de destino: nada será publicado até alguém agendar.',
  };
}

/**
 * 8. Renderiza Reels faceless no estilo card/perfil viral (DarkClips)
 * Toda a estilização (fundo preto/branco, cores, fontes, setas) é herdada
 * diretamente do layout configurado no frontend do DarkTube.
 */
export async function renderDarkClipMcp(input: RenderDarkClipInput) {
  const {
    videoUrlOrLink,
    layoutName,
    headline: headlineInput,
    videoPlacement: placementInput,
    autoCleanBorders = true,
    removeFaces = true,
    removeBurnedCaptions = true,
    cleanBox: cleanBoxInput,
    downloadLocal = true,
    outputDir = './midia/criativos',
    preferredFileName,
  } = input;

  if (!videoUrlOrLink) {
    throw new Error('O parâmetro "videoUrlOrLink" é obrigatório.');
  }

  const userId = await resolveDefaultUserId();
  const presets = await getDarkClipPresets(userId).catch(() => []);

  // 1. Localiza o layout especificado pelo usuário (ou default/primeiro)
  let selectedPreset: any = null;
  if (layoutName) {
    selectedPreset = presets.find((p: any) => p.name?.toLowerCase().trim() === layoutName.toLowerCase().trim());
  }
  if (!selectedPreset) {
    selectedPreset = presets.find((p: any) => p.is_default) || presets[0] || null;
  }

  // Fallback padrão se não houver preset criado no banco ainda
  const profileHeader = selectedPreset?.profile_header || {
    name: 'Dark Clips',
    handle: '@darkclips',
    avatarUrl: '',
    badgeType: 'blue',
    showHeader: true,
    scale: 120,
    paddingTop: 130,
  };

  const background = selectedPreset?.background_style || {
    type: 'solid',
    color: '#000000',
  };

  let headline = {
    mainText: 'QUANDO VOCÊ ACHA QUE FINALIZOU O CÓDIGO:',
    subText: 'O BUG SURGINDO NO PRIMEIRO TESTE:',
    primaryColor: '#FACC15',
    secondaryColor: '#FFFFFF',
    fontSize: 42,
    ...(selectedPreset?.headline_style || {}),
  };

  let videoPlacement = {
    fitMode: 'contain',
    cropTop: 0,
    cropBottom: 0,
    borderRadius: 24,
    scale: 92,
    yOffset: 57,
    ...(selectedPreset?.video_placement || {}),
  };

  const watermark = selectedPreset?.watermark_style || {};
  const footer = selectedPreset?.footer_style || {};
  const arrowsList = selectedPreset?.arrows_list || [];

  // 2. Ingestão de Mídia (Link Externo de Reels/TikTok, arquivo local ou Storage)
  let sourceVideoUrl = videoUrlOrLink;
  let localSourcePath = '';
  if (
    videoUrlOrLink.startsWith('http') &&
    !videoUrlOrLink.includes('/api/storage/') &&
    !/\.(mp4|webm|mov|jpg|jpeg|png)$/i.test(videoUrlOrLink)
  ) {
    let ingestReason = '';
    try {
      console.log(`[MCP DarkTube DarkClips] Ingestão de link externo: ${videoUrlOrLink}`);
      const dl = await VideoCaptureService.downloadFromUrl(videoUrlOrLink);
      if (dl.videoPath && fs.existsSync(dl.videoPath)) localSourcePath = dl.videoPath;
      else if (dl.isFallback) ingestReason = 'só as miniaturas vieram (download do vídeo bloqueado)';
    } catch (ingestErr: any) {
      ingestReason = ingestErr.message;
    }
    // A page link (YouTube/Instagram/TikTok) is not playable media: Remotion would fail after minutes.
    if (!localSourcePath) {
      const ytHint = /youtu\.?be/i.test(videoUrlOrLink)
        ? ' O YouTube bloqueia downloads vindos do IP da VPS; configure YOUTUBE_COOKIES no servidor ou mande o MP4 já baixado (/api/storage/...).'
        : '';
      throw new Error(`Não consegui baixar o vídeo do link no servidor (${ingestReason || 'sem arquivo de vídeo'}).${ytHint}`);
    }
  } else if (/^(https?:\/\/[^/]+)?\/api\/storage\/.+\.(mp4|webm|mov)$/i.test(videoUrlOrLink) || /^https?:.*\.(mp4|webm|mov)$/i.test(videoUrlOrLink)) {
    // Direct media (e.g. a clip downloaded on a residential IP and uploaded to storage): pull it so Borda-Zero/Face-Guard run.
    try {
      const mediaUrl = videoUrlOrLink.startsWith('http') ? videoUrlOrLink : `${DARKTUBE_BASE_URL}${videoUrlOrLink}`;
      const res = await fetch(mediaUrl, { signal: AbortSignal.timeout(180_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const baseTmp = process.env.NODE_ENV === 'production' ? '/app/tmp' : path.join(process.cwd(), 'tmp');
      if (!fs.existsSync(baseTmp)) fs.mkdirSync(baseTmp, { recursive: true });
      const dlPath = path.join(baseTmp, `direct_${Date.now()}.mp4`);
      fs.writeFileSync(dlPath, Buffer.from(await res.arrayBuffer()));
      localSourcePath = dlPath;
    } catch (dlErr: any) {
      console.warn(`[MCP DarkTube DarkClips] Não consegui baixar a mídia direta (${dlErr.message}); seguindo sem limpeza.`);
    }
  } else if (!videoUrlOrLink.startsWith('http') && /\.(mp4|webm|mov|mkv)$/i.test(videoUrlOrLink) && fs.existsSync(videoUrlOrLink)) {
    localSourcePath = path.resolve(videoUrlOrLink);
  }

  // 2b. Sanitização + Borda-Zero (corta bordas brancas/pretas e o card do criador original no pixel)
  let appliedCleanBox: CleanBox | null = null;
  let sourceDuration = 0;
  let keepIntervals: [number, number][] | null = null;
  let faceGuard: {
    faceIntervals: [number, number][];
    removedSeconds: number;
    keptIntervals: [number, number][] | null;
    captionBands: { y0: number; y1: number; coverage: number }[];
    captionTrimmed: boolean;
  } | null = null;
  if (localSourcePath) {
    try {
      const baseTmp = process.env.NODE_ENV === 'production' ? '/app/tmp' : path.join(process.cwd(), 'tmp');
      const sanitizedDir = path.join(baseTmp, 'sanitized_clips');
      if (!fs.existsSync(sanitizedDir)) fs.mkdirSync(sanitizedDir, { recursive: true });
      const stem = path.basename(localSourcePath).replace(/\.[^.]+$/, '');
      const sanitizedPath = path.join(sanitizedDir, `sanitized_${stem}_${Date.now()}.mp4`);
      await sanitizeVideo(localSourcePath, sanitizedPath);
      let finalPath = sanitizedPath;

      try {
        const probe = await probeVideo(sanitizedPath);
        sourceDuration = probe.duration;
        if (cleanBoxInput) {
          const x = Math.max(0, Math.min(Math.round(cleanBoxInput.x), probe.width - 2));
          const y = Math.max(0, Math.min(Math.round(cleanBoxInput.y), probe.height - 2));
          appliedCleanBox = {
            x,
            y,
            width: Math.min(Math.round(cleanBoxInput.width), probe.width - x) & ~1,
            height: Math.min(Math.round(cleanBoxInput.height), probe.height - y) & ~1,
            sourceWidth: probe.width,
            sourceHeight: probe.height,
            trimmed: true,
          };
        } else if (autoCleanBorders) {
          appliedCleanBox = await detectCleanCameraBox(sanitizedPath);
        }

        // 2c. Face-Guard + legenda queimada: analisa só dentro da área limpa.
        const scanCaptions = removeBurnedCaptions && !cleanBoxInput;
        if (removeFaces || scanCaptions) {
          try {
            const report = await analyzeCleanSegments(sanitizedPath, appliedCleanBox);
            let captionTrimmed = false;
            if (scanCaptions && report.suggestedBox) {
              appliedCleanBox = { ...report.suggestedBox, sourceWidth: probe.width, sourceHeight: probe.height, trimmed: true };
              captionTrimmed = true;
            }
            let removedSeconds = 0;
            if (removeFaces && report.faceIntervals.length) {
              // Clip centred on a person: cutting the faces would leave too little, so keep it whole.
              if (report.keepSeconds >= Math.max(3, report.duration * 0.3)) {
                keepIntervals = report.keepIntervals;
                removedSeconds = Math.round((report.duration - report.keepSeconds) * 100) / 100;
              } else {
                console.warn(
                  `[MCP DarkTube DarkClips] Face-Guard: rosto em ${report.faceSeconds}s de ${report.duration}s, sobraria pouco; vídeo mantido inteiro.`
                );
              }
            } else if (removeFaces) {
              console.log(`[MCP DarkTube DarkClips] Face-Guard: nenhum rosto encontrado (${report.samples} quadros analisados).`);
            }
            faceGuard = {
              faceIntervals: report.faceIntervals,
              removedSeconds,
              keptIntervals: keepIntervals,
              captionBands: report.captionBands,
              captionTrimmed,
            };
          } catch (fgErr: any) {
            console.warn(`[MCP DarkTube DarkClips] ${fgErr.message}; seguindo sem Face-Guard/legenda.`);
          }
        }

        if (appliedCleanBox?.trimmed) {
          const cleanPath = sanitizedPath.replace(/\.mp4$/, '_bordazero.mp4');
          finalPath = await cropToCleanBox(sanitizedPath, cleanPath, appliedCleanBox);
          console.log(
            `[MCP DarkTube DarkClips] Borda-Zero: ${appliedCleanBox.sourceWidth}x${appliedCleanBox.sourceHeight} -> ` +
              `${appliedCleanBox.width}x${appliedCleanBox.height} (x:${appliedCleanBox.x}, y:${appliedCleanBox.y})`
          );
        }
      } catch (cropErr: any) {
        appliedCleanBox = null;
        console.warn(`[MCP DarkTube DarkClips] Borda-Zero falhou (${cropErr.message}), seguindo com o vídeo sanitizado.`);
      }

      if (keepIntervals?.length) {
        try {
          const facelessPath = finalPath.replace(/\.mp4$/, '_faceless.mp4');
          finalPath = await cutToKeepIntervals(finalPath, facelessPath, keepIntervals);
          sourceDuration = keepIntervals.reduce((acc, [s, e]) => acc + (e - s), 0);
          console.log(`[MCP DarkTube DarkClips] Face-Guard: ${faceGuard?.removedSeconds}s com rosto removidos (${keepIntervals.length} trechos mantidos).`);
        } catch (cutErr: any) {
          if (faceGuard) faceGuard.removedSeconds = 0;
          console.warn(`[MCP DarkTube DarkClips] Corte dos trechos com rosto falhou (${cutErr.message}), seguindo com o vídeo inteiro.`);
        }
      }

      const fileBuffer = fs.readFileSync(finalPath);
      const filename = `clip_${Date.now()}_${Math.random().toString(36).substring(7)}.mp4`;
      sourceVideoUrl = await uploadMediaFile(fileBuffer, filename, 'video/mp4');
    } catch (ingestErr: any) {
      console.warn(`[MCP DarkTube DarkClips] Sanitização/upload falhou (${ingestErr.message}), mantendo a fonte original.`);
    }
  }

  // 3. Remodelagem de Headline com IA se solicitado
  let remodelData: any = null;
  if (headlineInput?.remodelAi) {
    try {
      const userGeminiKey = await getUserApiKey(userId, 'gemini').catch(() => null);
      const userOpenAiKey = await getUserApiKey(userId, 'openai').catch(() => null);
      remodelData = await generateAiRemodelForClip({
        theme: headlineInput.mainText || selectedPreset?.name || '',
        userGeminiKey,
        userOpenAiKey,
      });
      if (remodelData?.headline_main) {
        headline.mainText = remodelData.headline_main;
        headline.subText = remodelData.headline_sub || headline.subText;
      }
    } catch (aiErr: any) {
      console.warn(`[MCP DarkTube DarkClips] Aviso ao remodelar com IA: ${aiErr.message}`);
    }
  }

  if (headlineInput?.mainText) headline.mainText = headlineInput.mainText;
  if (headlineInput?.subText) headline.subText = headlineInput.subText;
  if (headlineInput?.primaryColor) headline.primaryColor = headlineInput.primaryColor;
  if (headlineInput?.secondaryColor) headline.secondaryColor = headlineInput.secondaryColor;

  if (placementInput?.cropTop !== undefined) videoPlacement.cropTop = placementInput.cropTop;
  if (placementInput?.cropBottom !== undefined) videoPlacement.cropBottom = placementInput.cropBottom;
  if (placementInput?.fitMode) videoPlacement.fitMode = placementInput.fitMode;
  if (placementInput?.borderRadius !== undefined) videoPlacement.borderRadius = placementInput.borderRadius;
  if (placementInput?.scale !== undefined) videoPlacement.scale = placementInput.scale;

  // Vídeo já chega limpo: sem corte percentual extra nem o auto-crop do servidor Remotion por cima.
  if (appliedCleanBox) {
    if (placementInput?.cropTop === undefined) videoPlacement.cropTop = 0;
    if (placementInput?.cropBottom === undefined) videoPlacement.cropBottom = 0;
    (videoPlacement as any).autoCrop = false;
  }

  // Duração: a do vídeo real (o servidor Remotion usa max(pedida, detectada), então 15s fixos esticavam clipes curtos).
  const durationInSeconds =
    input.durationInSeconds ?? (sourceDuration > 0 ? Math.min(sourceDuration, 180) : 15);

  // 4. Montar os inputProps da composição DarkClipsVideo
  const inputProps = {
    videoUrl: sourceVideoUrl,
    durationInSeconds,
    muted: false,
    profileHeader,
    headline,
    videoPlacement,
    background,
    watermark,
    footer,
    arrows: arrowsList[0] || {},
    arrowsList,
  };

  const historyId = `darkclip_mcp_${Date.now()}`;
  const durationInFrames = Math.max(1, Math.floor(durationInSeconds * 30));
  const callbackUrl = `${DARKTUBE_BASE_URL}/api/webhooks/production-complete`;

  let renderedVideoUrl = '';
  let renderBase = '';
  let lastError: Error | null = null;

  for (const base of CANDIDATE_URLS) {
    const cleanBase = base.replace(/\/+$/, '');
    const endpoint = `${cleanBase}/render`;
    renderBase = cleanBase;

    // The Remotion server answers 503 while it re-bundles after a deploy; wait for it instead of failing.
    for (let bundleWait = 0; bundleWait < 8; bundleWait++) {
      try {
        console.log(`[MCP DarkTube DarkClips] Despachando para Remotion em ${endpoint}...`);
        const attempt = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            compositionId: 'DarkClipsVideo',
            historyId,
            callbackUrl,
            inputProps,
            durationInFrames,
          }),
          signal: AbortSignal.timeout(300000),
        });

        if (attempt.ok) {
          const result = await attempt.json();
          const rawVideoUrl = result.videoUrl || result.url || result.outputUrl || '';
          renderedVideoUrl = rawVideoUrl.startsWith('http')
            ? rawVideoUrl
            : `${DARKTUBE_BASE_URL}${rawVideoUrl.startsWith('/') ? '' : '/'}${rawVideoUrl}`;
          console.log(`[MCP DarkTube DarkClips] Render concluído com sucesso: ${renderedVideoUrl}`);
          break;
        } else {
          const txt = await attempt.text().catch(() => attempt.statusText);
          console.warn(`[MCP DarkTube DarkClips] Candidato ${cleanBase} falhou HTTP ${attempt.status}: ${txt}`);
          lastError = new Error(`HTTP ${attempt.status} em ${cleanBase}: ${String(txt).slice(0, 200)}`);
          if (attempt.status === 503) {
            await new Promise((r) => setTimeout(r, 15000));
            continue;
          }
          break;
        }
      } catch (err: any) {
        // Long clips outlive Node fetch's 300s headers timeout while the server keeps rendering:
        // the server writes darkclip_<historyId>.mp4 when done, so wait for that file instead of failing.
        const code = err?.cause?.code || err?.code || '';
        if (/HEADERS_TIMEOUT|BODY_TIMEOUT|TimeoutError|ABORT/i.test(`${code} ${err?.name}`)) {
          console.warn(`[MCP DarkTube DarkClips] Render em ${cleanBase} passou de 5 min; aguardando o MP4 aparecer no storage...`);
          const fileUrl = `${cleanBase}/storage/darkclip_${historyId}.mp4`;
          const deadline = Date.now() + 25 * 60_000;
          while (Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 10_000));
            const head = await fetch(fileUrl, { method: 'HEAD', signal: AbortSignal.timeout(15_000) }).catch(() => null);
            if (head?.ok) {
              renderedVideoUrl = `/storage/darkclip_${historyId}.mp4`;
              break;
            }
          }
          if (renderedVideoUrl) {
            console.log(`[MCP DarkTube DarkClips] Render concluído (via storage): ${fileUrl}`);
            break;
          }
          lastError = new Error(`Render em ${cleanBase} não terminou em 30 min (${code || err.message})`);
          break;
        }
        // Keep the most informative error (an HTTP answer) over later unreachable fallbacks.
        if (!lastError || !lastError.message.startsWith('HTTP ')) lastError = err;
        console.warn(`[MCP DarkTube DarkClips] Falha ao conectar em ${cleanBase}: ${err.message}`);
        break;
      }
    }
    if (renderedVideoUrl) break;
  }

  if (!renderedVideoUrl) {
    throw new Error(`Falha ao renderizar clipe no Remotion Server: ${lastError?.message || 'Nenhum servidor respondeu'}`);
  }

  // The Remotion container has no persistent volume: its output is wiped on every deploy.
  // Copy the MP4 into storage_files (same store as the cleaned source) so the link survives.
  const renderedFileName = renderedVideoUrl.split('/storage/').pop()?.split('?')[0];
  if (renderedFileName) {
    try {
      const mp4 = await fetch(`${renderBase}/storage/${renderedFileName}`, { signal: AbortSignal.timeout(120000) });
      if (!mp4.ok) throw new Error(`HTTP ${mp4.status}`);
      const storedPath = await uploadMediaFile(Buffer.from(await mp4.arrayBuffer()), renderedFileName, 'video/mp4');
      renderedVideoUrl = `${DARKTUBE_BASE_URL}${storedPath}`;
      console.log(`[MCP DarkTube DarkClips] MP4 salvo no storage persistente: ${renderedVideoUrl}`);
    } catch (persistErr: any) {
      console.warn(`[MCP DarkTube DarkClips] Não consegui salvar o MP4 no storage (${persistErr.message}); link do Remotion é temporário.`);
    }
  }

  let localFileResult: any = null;
  if (downloadLocal && renderedVideoUrl) {
    const defaultName = `darkclip_${Date.now()}.mp4`;
    localFileResult = await downloadCreativeToLocal(renderedVideoUrl, outputDir, preferredFileName || defaultName);
  }

  const resolvedLayoutName = selectedPreset?.name || layoutName || 'Layout Padrão';
  let queuedPost: any = null;
  if (input.post?.enqueue !== false) {
    try {
      queuedPost = await enqueueDarkClipPost({
        userId,
        videoUrl: renderedVideoUrl,
        sourceLink: videoUrlOrLink,
        layoutName: resolvedLayoutName,
        headline,
        remodelData,
        post: input.post || {},
      });
      console.log(`[MCP DarkTube DarkClips] Post ${queuedPost.postId} criado na fila (${queuedPost.status}).`);
    } catch (queueErr: any) {
      queuedPost = { error: queueErr.message };
      console.warn(`[MCP DarkTube DarkClips] Não consegui criar o post na fila: ${queueErr.message}`);
    }
  }

  return {
    success: true,
    layoutName: resolvedLayoutName,
    queuedPost,
    videoUrl: renderedVideoUrl,
    localFile: localFileResult?.filePath || null,
    durationSeconds: durationInSeconds,
    cleanBox: appliedCleanBox,
    faceGuard,
    headline: {
      mainText: headline.mainText,
      subText: headline.subText,
    },
    postCaption: remodelData?.post_caption || null,
    hashtags: remodelData?.hashtags || [],
  };
}
