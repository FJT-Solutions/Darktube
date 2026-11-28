import {
  ensureSfxUploaded,
  getSfxById,
  loadSfxCatalog,
  searchSfx,
  type EnsureSfxUploadedOptions,
  type SfxKind,
} from '@/lib/sfx-library';

export interface DarktubeSfxSearchMcpInput {
  action?: 'search' | 'use';
  /** ID do som CC0 no catálogo (obrigatório quando action="use") */
  id?: string;
  query?: string;
  kind?: SfxKind;
  category?: string;
  tags?: string[];
  roles?: string[];
  limit?: number;
}

export const DARKTUBE_SFX_SEARCH_TOOL_SCHEMA = {
  name: 'darktube_sfx_search',
  description:
    'Biblioteca local de efeitos sonoros, ambientes, transições e trilhas 100% livres (CC0-1.0, sem atribuição obrigatória). Em action="search" (padrão) busca e pontua itens por query, kind, category e tags; em action="use" sobe o arquivo local (por id) para o storage do DarkTube com cache e devolve a URL pública pronta para scenes[].sfx (Stage3DSfx) no palco 3D.',
  inputSchema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['search', 'use'],
        default: 'search',
        description: '"search" pesquisa no índice CC0; "use" envia o som (id) para o storage e retorna a URL pública.',
      },
      id: {
        type: 'string',
        description: 'ID do item no catálogo CC0 (obrigatório quando action="use").',
      },
      query: {
        type: 'string',
        description: 'Termos livres para busca (ex: "door knock", "rain", "paper", "footsteps").',
      },
      kind: {
        type: 'string',
        enum: ['sfx', 'transition', 'stinger', 'music'],
        description: 'Filtra pelo tipo de áudio.',
      },
      category: {
        type: 'string',
        description: 'Filtra pela categoria exata do catálogo (ex: "ui-feedback", "weather-rain", "drinking-foley").',
      },
      tags: {
        type: 'array',
        items: { type: 'string' },
        description: 'Lista de tags desejadas (pontua mais quem bate mais tags).',
      },
      roles: {
        type: 'array',
        items: { type: 'string' },
        description: 'Papéis narrativos opcionais (ex: "door-contact", "environment-bed", "paper-contact").',
      },
      limit: {
        type: 'number',
        default: 20,
        description: 'Quantidade máxima de resultados retornados na busca.',
      },
    },
  },
} as const;

export async function sfxSearchMcp(
  input: DarktubeSfxSearchMcpInput = {},
  internalOpts?: EnsureSfxUploadedOptions
) {
  const action = input?.action === 'use' ? 'use' : 'search';

  if (action === 'use') {
    const id = String(input?.id || '').trim();
    if (!id) {
      throw new Error('Informe o campo "id" do som CC0 quando usar action="use".');
    }
    const item = getSfxById(id, internalOpts?.catalogPath);
    if (!item) {
      throw new Error(`Som CC0 "${id}" não encontrado no catálogo.`);
    }
    const url = await ensureSfxUploaded(id, internalOpts);
    return {
      success: true,
      action: 'use' as const,
      id: item.id,
      url,
      stage3dSfx: {
        url,
        atSec: 0,
        volume: 0.8,
      },
      item: {
        id: item.id,
        title: item.title,
        kind: item.kind,
        category: item.category,
        tags: item.tags,
        duration: item.duration,
        license: item.license,
      },
    };
  }

  const catalog = loadSfxCatalog(internalOpts?.catalogPath);
  const hits = searchSfx({
    query: input?.query,
    kind: input?.kind,
    category: input?.category,
    tags: input?.tags,
    roles: input?.roles,
    limit: input?.limit ?? 20,
    catalogPath: internalOpts?.catalogPath,
  });

  return {
    success: true,
    action: 'search' as const,
    catalogTotal: catalog.totalAssets,
    count: hits.length,
    items: hits.map((h) => ({
      id: h.id,
      title: h.title,
      kind: h.kind,
      category: h.category,
      tags: h.tags,
      roles: h.roles,
      duration: h.duration,
      license: h.license,
      score: h.score,
      why: h.why,
    })),
  };
}
