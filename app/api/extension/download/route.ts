import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { getPythonCommand } from '@/lib/python-runtime';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const rootDir = process.cwd();
    const zipPath = path.join(rootDir, 'public', 'dark-clips-extension.zip');
    const extensionDir = path.join(rootDir, 'extension');
    const packScript = path.join(rootDir, 'scripts', 'pack-extension.py');

    // Reempacota dinamicamente quando a pasta extension/ estiver presente no servidor/host
    if (fs.existsSync(extensionDir) && fs.existsSync(packScript)) {
      try {
        execFileSync(getPythonCommand(), [packScript], { cwd: rootDir, timeout: 10000 });
      } catch (e) {
        console.warn('[Extension Download] Recompression warning:', e);
      }
    }

    if (!fs.existsSync(zipPath)) {
      return NextResponse.json({ success: false, error: 'Arquivo da extensão não encontrado.' }, { status: 404 });
    }

    let version = '1.3.38';
    const manifestPath = path.join(extensionDir, 'manifest.json');
    if (fs.existsSync(manifestPath)) {
      try {
        const m = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
        if (m?.version) version = String(m.version);
      } catch {
        // usa fallback
      }
    }

    const fileBuffer = fs.readFileSync(zipPath);

    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="dark-clips-extension-v${version}.zip"`,
        'Content-Length': fileBuffer.length.toString(),
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        Pragma: 'no-cache',
        Expires: '0',
      },
    });
  } catch (err: unknown) {
    console.error('Error serving extension zip:', err);
    const msg = err instanceof Error ? err.message : 'Erro ao gerar download da extensão.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
