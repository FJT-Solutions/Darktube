#!/usr/bin/env node
/**
 * Importa apenas os itens CC0-1.0 (attribution_required: false) do acervo de referência
 * stickman-video-director, confere o SHA-256 de cada arquivo de áudio local (sem copiar os ~250 MB)
 * e gera um índice enxuto em data/sfx-library/catalog.json.
 *
 * Uso:
 *   node scripts/import-sfx-library.mjs [--source <dir|catalog.json>] [--out <catalog.json>]
 */

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

export const DEFAULT_REFERENCE_LIBRARY =
  process.env.SFX_REFERENCE_DIR ||
  'C:/Users/natha/Documents/project/referencias/stickman-video-director/skills/directing-stickman-videos/assets/b-audio-library';

export const DEFAULT_OUTPUT_CATALOG =
  process.env.SFX_CATALOG_PATH ||
  path.join(REPO_ROOT, 'data', 'sfx-library', 'catalog.json');

const ALLOWED_KINDS = new Set(['sfx', 'transition', 'stinger', 'music']);
const SHA256_RE = /^[a-f0-9]{64}$/i;

function sha256Buffer(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function inside(root, target) {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel));
}

function portableRelativePath(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error('Asset path inválido ou vazio');
  }
  const normalized = value.replaceAll('\\', '/');
  if (
    /^[a-z][a-z0-9+.-]*:/i.test(normalized) ||
    normalized.startsWith('/') ||
    normalized.includes('\0') ||
    normalized.split('/').some((part) => !part || part === '.' || part === '..')
  ) {
    throw new Error(`Caminho relativo inseguro no catálogo: ${value}`);
  }
  return normalized;
}

export function importCc0SfxLibrary({
  source = DEFAULT_REFERENCE_LIBRARY,
  out = DEFAULT_OUTPUT_CATALOG,
} = {}) {
  const resolvedSource = path.resolve(source);
  const sourceCatalogPath =
    fs.existsSync(resolvedSource) && fs.statSync(resolvedSource).isDirectory()
      ? path.join(resolvedSource, 'catalog.json')
      : resolvedSource;

  if (!fs.existsSync(sourceCatalogPath)) {
    throw new Error(`Catálogo de referência não encontrado: ${sourceCatalogPath}`);
  }

  const libraryRoot = path.dirname(sourceCatalogPath);
  const realRoot = fs.realpathSync(libraryRoot);
  const rawBytes = fs.readFileSync(sourceCatalogPath);
  const parsed = JSON.parse(rawBytes.toString('utf8'));

  if (parsed?.schema_version !== 1 || !Array.isArray(parsed?.assets)) {
    throw new Error(`Formato inesperado em ${sourceCatalogPath}: esperado schema_version=1 e array assets`);
  }

  const imported = [];
  let skippedNonCc0 = 0;

  for (const asset of parsed.assets) {
    const lic = asset?.license;
    const isPureCc0 =
      lic &&
      lic.id === 'CC0-1.0' &&
      lic.attribution_required === false &&
      lic.commercial_use !== false &&
      lic.redistribution !== false &&
      lic.modifications_allowed !== false;

    if (!isPureCc0) {
      skippedNonCc0++;
      continue;
    }

    if (typeof asset.id !== 'string' || !asset.id.trim()) {
      throw new Error('Item CC0 sem id válido');
    }
    if (!ALLOWED_KINDS.has(asset.kind)) {
      throw new Error(`Tipo de áudio desconhecido em ${asset.id}: ${asset.kind}`);
    }
    if (!SHA256_RE.test(asset.sha256 || '')) {
      throw new Error(`SHA-256 inválido no catálogo para ${asset.id}`);
    }

    const relPath = portableRelativePath(asset.path);
    const localTarget = path.resolve(libraryRoot, ...relPath.split('/'));
    if (!inside(libraryRoot, localTarget)) {
      throw new Error(`Caminho escapa da biblioteca de referência: ${relPath}`);
    }
    if (!fs.existsSync(localTarget) || !fs.statSync(localTarget).isFile()) {
      throw new Error(`Arquivo de áudio ausente para ${asset.id}: ${localTarget}`);
    }
    const realTarget = fs.realpathSync(localTarget);
    if (!inside(realRoot, realTarget)) {
      throw new Error(`Symlink escapa da biblioteca de referência: ${relPath}`);
    }

    const actualHash = sha256Buffer(fs.readFileSync(realTarget));
    const expectedHash = asset.sha256.toLowerCase();
    if (actualHash !== expectedHash) {
      throw new Error(
        `Divergência de SHA-256 em ${asset.id} (${relPath}): esperado ${expectedHash}, obtido ${actualHash}`
      );
    }

    const item = {
      id: asset.id,
      title: String(asset.title || asset.id),
      kind: asset.kind,
      category: String(asset.category || 'misc'),
      tags: Array.isArray(asset.tags) ? asset.tags.filter((t) => typeof t === 'string') : [],
      ...(Array.isArray(asset.roles) && asset.roles.length
        ? { roles: asset.roles.filter((r) => typeof r === 'string') }
        : {}),
      duration: Number(Number(asset.duration || 0).toFixed(4)),
      sha256: expectedHash,
      sourcePath: realTarget.replaceAll('\\', '/'),
      license: {
        id: 'CC0-1.0',
        attribution_required: false,
        url: String(lic.url || 'https://creativecommons.org/publicdomain/zero/1.0/'),
      },
    };

    imported.push(item);
  }

  imported.sort((a, b) => a.id.localeCompare(b.id));

  const outputCatalog = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    sourceCatalogSha256: sha256Buffer(rawBytes),
    referenceRoot: realRoot.replaceAll('\\', '/'),
    totalSourceAssets: parsed.assets.length,
    skippedNonCc0,
    totalAssets: imported.length,
    assets: imported,
  };

  const outPath = path.resolve(out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(outputCatalog, null, 2)}\n`, 'utf8');

  return {
    outputPath: outPath,
    totalSourceAssets: parsed.assets.length,
    skippedNonCc0,
    importedCount: imported.length,
  };
}

function parseCliArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--source' && argv[i + 1]) {
      opts.source = argv[++i];
    } else if (arg === '--out' && argv[i + 1]) {
      opts.out = argv[++i];
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else {
      throw new Error(`Argumento desconhecido: ${arg}`);
    }
  }
  return opts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      process.stdout.write(
        'Uso: node scripts/import-sfx-library.mjs [--source <dir|catalog.json>] [--out <catalog.json>]\n'
      );
      process.exit(0);
    }
    const summary = importCc0SfxLibrary(opts);
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  } catch (err) {
    process.stderr.write(`import-sfx-library: ${err?.message || err}\n`);
    process.exitCode = 1;
  }
}
