import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { uploadMediaFile } from '@/lib/storage';

export type SfxKind = 'sfx' | 'transition' | 'stinger' | 'music';

export interface SfxLicenseInfo {
  id: 'CC0-1.0';
  attribution_required: false;
  url: string;
}

export interface SfxCatalogItem {
  id: string;
  title: string;
  kind: SfxKind;
  category: string;
  tags: string[];
  roles?: string[];
  duration: number;
  sha256: string;
  sourcePath: string;
  license: SfxLicenseInfo;
}

export interface SfxCatalogFile {
  schemaVersion: number;
  generatedAt: string;
  sourceCatalogSha256: string;
  referenceRoot: string;
  totalSourceAssets: number;
  skippedNonCc0: number;
  totalAssets: number;
  assets: SfxCatalogItem[];
}

export interface ScoredSfxItem extends SfxCatalogItem {
  score: number;
  why: string[];
}

export interface SearchSfxParams {
  query?: string;
  kind?: SfxKind;
  category?: string;
  tags?: string[];
  roles?: string[];
  limit?: number;
  catalogPath?: string;
}

export interface EnsureSfxUploadedOptions {
  catalogPath?: string;
  cachePath?: string;
  baseUrl?: string;
  /** Permite injetar uploader customizado em testes sem alterar o banco de dados. */
  uploader?: (buffer: Buffer, filename: string, mimeType: string) => Promise<string>;
}

interface UploadCacheEntry {
  url: string;
  sha256: string;
  filename: string;
  uploadedAt: string;
}

const ALLOWED_KINDS = new Set<string>(['sfx', 'transition', 'stinger', 'music']);

const AUDIO_MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.webm': 'audio/webm',
};

let cachedCatalogState: { filePath: string; mtimeMs: number; data: SfxCatalogFile } | null = null;

export function resolveSfxCatalogPath(customPath?: string): string {
  return path.resolve(
    customPath || process.env.SFX_CATALOG_PATH || path.join(process.cwd(), 'data', 'sfx-library', 'catalog.json')
  );
}

export function resolveSfxUploadCachePath(customPath?: string): string {
  return path.resolve(
    customPath ||
      process.env.SFX_UPLOAD_CACHE_PATH ||
      path.join(process.cwd(), 'data', 'sfx-library', 'upload-cache.json')
  );
}

function resolveDarktubeBaseUrl(override?: string): string {
  return (
    override ||
    process.env.DARKTUBE_BASE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    'https://darktube.fjt-solutions.com'
  ).replace(/\/+$/, '');
}

export function loadSfxCatalog(customPath?: string): SfxCatalogFile {
  const catalogPath = resolveSfxCatalogPath(customPath);
  if (!fs.existsSync(catalogPath)) {
    throw new Error(
      `Índice de SFX CC0 não encontrado em ${catalogPath}. Gere-o antes com: node scripts/import-sfx-library.mjs`
    );
  }
  const stat = fs.statSync(catalogPath);
  if (
    cachedCatalogState &&
    cachedCatalogState.filePath === catalogPath &&
    cachedCatalogState.mtimeMs === stat.mtimeMs
  ) {
    return cachedCatalogState.data;
  }

  const raw = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as SfxCatalogFile;
  if (!raw || !Array.isArray(raw.assets)) {
    throw new Error(`Catálogo de SFX inválido em ${catalogPath}`);
  }
  const cc0Assets = raw.assets.filter(
    (a) => a?.license?.id === 'CC0-1.0' && a?.license?.attribution_required === false
  );
  const normalized: SfxCatalogFile = {
    ...raw,
    totalAssets: cc0Assets.length,
    assets: cc0Assets,
  };
  cachedCatalogState = { filePath: catalogPath, mtimeMs: stat.mtimeMs, data: normalized };
  return normalized;
}

export function getSfxById(id: string, customCatalogPath?: string): SfxCatalogItem | undefined {
  const cleanId = String(id || '').trim();
  if (!cleanId) return undefined;
  const catalog = loadSfxCatalog(customCatalogPath);
  return catalog.assets.find((item) => item.id === cleanId);
}

/**
 * Busca sons CC0 combinando a filtragem textual de `selectAssets` e a pontuação de
 * `recommendAssets` do `audio-library.mjs` (tags * 2 + roles * 4 + category * 1 + relevância textual).
 */
export function searchSfx(params: SearchSfxParams = {}): ScoredSfxItem[] {
  const { query = '', kind, category, tags, roles, limit = 20, catalogPath } = params;

  if (kind && !ALLOWED_KINDS.has(kind)) {
    throw new Error(`Tipo de som inválido "${kind}". Use: sfx, transition, stinger ou music.`);
  }
  if (limit !== undefined && (!Number.isInteger(Number(limit)) || Number(limit) < 0)) {
    throw new Error('O parâmetro "limit" deve ser um inteiro não-negativo.');
  }

  const maxResults = limit === undefined ? 20 : Number(limit);
  if (maxResults === 0) return [];

  const catalog = loadSfxCatalog(catalogPath);
  const queryTerms = String(query || '')
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const categoryNorm = category ? String(category).trim().toLocaleLowerCase() : '';
  const filterTags = Array.isArray(tags)
    ? tags.map((t) => String(t || '').trim().toLocaleLowerCase()).filter(Boolean)
    : [];
  const filterRoles = Array.isArray(roles)
    ? roles.map((r) => String(r || '').trim().toLocaleLowerCase()).filter(Boolean)
    : [];

  const candidates: ScoredSfxItem[] = [];

  for (const asset of catalog.assets) {
    if (kind && asset.kind !== kind) continue;

    const assetCatLower = String(asset.category || '').toLocaleLowerCase();
    if (categoryNorm && assetCatLower !== categoryNorm) continue;

    const assetTags = Array.isArray(asset.tags) ? asset.tags : [];
    const assetRoles = Array.isArray(asset.roles) ? asset.roles : [];
    const tagSet = new Set(assetTags.map((t) => t.toLocaleLowerCase()));
    const roleSet = new Set(assetRoles.map((r) => r.toLocaleLowerCase()));

    const matchedFilterTags = filterTags.filter((t) => tagSet.has(t));
    if (filterTags.length > 0 && matchedFilterTags.length === 0) continue;

    const matchedFilterRoles = filterRoles.filter((r) => roleSet.has(r));
    if (filterRoles.length > 0 && matchedFilterRoles.length === 0) continue;

    const haystack = [
      asset.id,
      asset.title,
      asset.kind,
      asset.category,
      ...assetTags,
      ...assetRoles,
    ]
      .join(' ')
      .toLocaleLowerCase();

    if (queryTerms.length > 0 && !queryTerms.every((term) => haystack.includes(term))) {
      continue;
    }

    const matchedQueryTags = queryTerms.filter((term) => tagSet.has(term));
    const matchedQueryRoles = queryTerms.filter((term) => roleSet.has(term));
    const matchedQueryCat = queryTerms.some((term) => assetCatLower === term || assetCatLower.includes(term));
    const titleLower = asset.title.toLocaleLowerCase();
    const idLower = asset.id.toLocaleLowerCase();
    const titleHits = queryTerms.filter((term) => titleLower.includes(term) || idLower.includes(term));

    const uniqueTagMatches = Array.from(new Set([...matchedFilterTags, ...matchedQueryTags]));
    const uniqueRoleMatches = Array.from(new Set([...matchedFilterRoles, ...matchedQueryRoles]));
    const categoryMatched = Boolean(categoryNorm) || matchedQueryCat;

    const why: string[] = [];
    if (uniqueTagMatches.length > 0) why.push(`tags: ${uniqueTagMatches.join(', ')}`);
    if (uniqueRoleMatches.length > 0) why.push(`roles: ${uniqueRoleMatches.join(', ')}`);
    if (categoryMatched) why.push(`category: ${asset.category}`);
    if (titleHits.length > 0) why.push(`query: ${titleHits.join(', ')}`);

    // Mesmos pesos base do recommendAssets (audio-library.mjs): tags*2 + roles*4 + category*1 + match direto no título/id
    const score =
      uniqueTagMatches.length * 2 +
      uniqueRoleMatches.length * 4 +
      (categoryMatched ? 1 : 0) +
      titleHits.length * 2 +
      (queryTerms.length > 0 ? 1 : 0);

    candidates.push({
      ...asset,
      score,
      why,
    });
  }

  candidates.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return candidates.slice(0, maxResults);
}

function readUploadCache(cachePath: string): Record<string, UploadCacheEntry> {
  if (!fs.existsSync(cachePath)) return {};
  try {
    const raw = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

function writeUploadCache(cachePath: string, cache: Record<string, UploadCacheEntry>): void {
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  fs.writeFileSync(cachePath, `${JSON.stringify(cache, null, 2)}\n`, 'utf8');
}

async function defaultStorageUpload(
  buffer: Buffer,
  filename: string,
  mimeType: string,
  baseUrl: string
): Promise<string> {
  if (process.env.DATABASE_URL) {
    const relOrAbs = await uploadMediaFile(buffer, filename, mimeType);
    return /^https?:\/\//i.test(relOrAbs) ? relOrAbs : `${baseUrl}${relOrAbs}`;
  }

  // Fallback HTTP para /api/storage/upload quando executado fora do contexto com DATABASE_URL local
  const form = new FormData();
  const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
  form.append('file', blob, filename);
  form.append('filename', filename);

  const res = await fetch(`${baseUrl}/api/storage/upload`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Falha ao subir SFX para ${baseUrl}/api/storage/upload (${res.status}): ${detail.slice(0, 200)}`);
  }
  const json = (await res.json()) as { url?: string; filename?: string };
  if (json?.url) return json.url;
  return `${baseUrl}/api/storage/${json?.filename || filename}`;
}

/**
 * Lê o arquivo CC0 local apontado pelo catálogo, confere o SHA-256, sobe para o storage do DarkTube,
 * persiste a URL pública em cache local e devolve a URL pronta para uso em `Stage3DSfx`.
 */
export async function ensureSfxUploaded(
  id: string,
  options: EnsureSfxUploadedOptions = {}
): Promise<string> {
  const cleanId = String(id || '').trim();
  if (!cleanId) {
    throw new Error('Informe o "id" do som CC0 para enviar ao storage.');
  }

  const item = getSfxById(cleanId, options.catalogPath);
  if (!item) {
    throw new Error(`Som CC0 "${cleanId}" não encontrado no catálogo.`);
  }

  const cachePath = resolveSfxUploadCachePath(options.cachePath);
  const cache = readUploadCache(cachePath);
  const existing = cache[item.id];
  if (existing && existing.url && existing.sha256 === item.sha256) {
    return existing.url;
  }

  const localPath = path.resolve(item.sourcePath);
  if (!fs.existsSync(localPath) || !fs.statSync(localPath).isFile()) {
    throw new Error(`Arquivo local de áudio não encontrado para "${item.id}": ${localPath}`);
  }

  const buffer = fs.readFileSync(localPath);
  const actualSha = createHash('sha256').update(buffer).digest('hex');
  if (actualSha !== item.sha256.toLowerCase()) {
    throw new Error(
      `SHA-256 divergente ao carregar "${item.id}": esperado ${item.sha256}, obtido ${actualSha}`
    );
  }

  const ext = (path.extname(localPath) || '.mp3').toLowerCase();
  const mimeType = AUDIO_MIME_BY_EXT[ext] || 'audio/mpeg';
  const safeId = item.id.replace(/[^a-zA-Z0-9._-]/g, '_');
  const filename = `sfx_cc0_${safeId}${ext}`;
  const baseUrl = resolveDarktubeBaseUrl(options.baseUrl);

  const rawUrl = options.uploader
    ? await options.uploader(buffer, filename, mimeType)
    : await defaultStorageUpload(buffer, filename, mimeType, baseUrl);

  const publicUrl = /^https?:\/\//i.test(rawUrl)
    ? rawUrl
    : `${baseUrl}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;

  cache[item.id] = {
    url: publicUrl,
    sha256: item.sha256,
    filename,
    uploadedAt: new Date().toISOString(),
  };
  writeUploadCache(cachePath, cache);

  return publicUrl;
}
