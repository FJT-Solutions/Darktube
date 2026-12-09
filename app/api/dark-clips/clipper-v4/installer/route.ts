import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { getCurrentUser } from '@/lib/auth-helpers';
import { createMcpToken, listMcpTokens, revokeMcpToken } from '@/lib/mcp/tokens';

export const dynamic = 'force-dynamic';

// Gerador ZIP minimalista (método STORE, sem dependências externas, 100% compatível com Windows Explorer / macOS / Linux)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries: { name: string; data: Buffer }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const data = entry.data;
    const crc = crc32(data);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8
    local.writeUInt16LE(0, 8); // STORE
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    locals.push(local, data);
    centrals.push(central);
    offset += local.length + data.length;
  }

  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, centralBuf, eocd]);
}

async function issueAgentToken(userId: string): Promise<string> {
  const tokenName = 'Agente Local Clipper';
  try {
    const { token } = await createMcpToken(userId, tokenName);
    return token;
  } catch {
    // Se atingiu o teto de 10 tokens, revoga o mais antigo de Agente Local e gera um novo
    const existing = await listMcpTokens(userId).catch(() => []);
    const oldAgent = existing.filter((t) => t.name === tokenName).pop() || existing.pop();
    if (oldAgent) {
      await revokeMcpToken(userId, oldAgent.id).catch(() => {});
    }
    const { token } = await createMcpToken(userId, tokenName);
    return token;
  }
}

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: 'Faça login na sua conta para baixar o instalador.' }, { status: 401 });
    }

    const userId = String(user.id);
    const token = await issueAgentToken(userId);
    const proto = req.headers.get('x-forwarded-proto') || 'https';
    const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'darktube.fjt-solutions.com';
    const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || `${proto}://${host}`).replace(/\/$/, '');

    const configJson = JSON.stringify(
      {
        baseUrl,
        apiKey: token,
        accountEmail: user.email || '',
        generatedAt: new Date().toISOString(),
        pollIntervalMs: 5000,
      },
      null,
      2
    );

    const installBat = `@echo off
chcp 65001 >nul
title Instalador - Agente Local DarkTube
echo ========================================================
echo   INSTALADOR DO AGENTE LOCAL DARKTUBE (CLIPPER)
echo ========================================================
echo.
echo Sua conta ja veio vinculada automaticamente neste pacote!
echo Pasta de instalacao: %LOCALAPPDATA%\\DarkTubeAgent
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERRO] Node.js nao encontrado neste PC.
  echo Baixe e instale em https://nodejs.org (versao LTS) e rode este instalador novamente.
  pause
  exit /b 1
)

set "DEST=%LOCALAPPDATA%\\DarkTubeAgent"
if not exist "%DEST%" mkdir "%DEST%"
if not exist "%DEST%\\worker" mkdir "%DEST%\\worker"
if not exist "%DEST%\\profiles" mkdir "%DEST%\\profiles"
if not exist "%DEST%\\out" mkdir "%DEST%\\out"

echo [1/4] Copiando arquivos do Agente Local e chave da sua conta...
copy /Y "%~dp0config.json" "%DEST%\\config.json" >nul
copy /Y "%~dp0Iniciar-Agente.vbs" "%DEST%\\Iniciar-Agente.vbs" >nul
copy /Y "%~dp0Desinstalar-Agente-DarkTube.bat" "%DEST%\\Desinstalar-Agente-DarkTube.bat" >nul
xcopy /Y /I /Q "%~dp0worker\\*" "%DEST%\\worker\\" >nul

echo [2/4] Verificando yt-dlp (necessario para baixar trechos de lives)...
python -m yt_dlp --version >nul 2>&1
if errorlevel 1 (
  echo Instalando yt-dlp via pip...
  python -m pip install -U yt-dlp >nul 2>&1
)

echo [3/4] Registrando inicio automatico em segundo plano com o Windows...
powershell -NoProfile -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\DarkTube-Agente.lnk'); $s.TargetPath = 'wscript.exe'; $s.Arguments = '\"%DEST%\\Iniciar-Agente.vbs\"'; $s.WorkingDirectory = '%DEST%'; $s.Save()" >nul 2>&1

echo [4/4] Iniciando Agente Local DarkTube em segundo plano...
start "" wscript.exe "%DEST%\\Iniciar-Agente.vbs"

echo.
echo ========================================================
echo   PRONTO! Agente Local DarkTube instalado e conectado!
echo ========================================================
echo   - Ele roda silenciosamente em segundo plano.
echo   - Para desinstalar a qualquer momento, execute:
echo     %DEST%\\Desinstalar-Agente-DarkTube.bat
echo.
pause
`;

    const uninstallBat = `@echo off
chcp 65001 >nul
title Desinstalador - Agente Local DarkTube
echo ========================================================
echo   DESINSTALADOR DO AGENTE LOCAL DARKTUBE
echo ========================================================
echo.
echo [1/3] Encerrando processos do Agente Local...
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*DarkTubeAgent*auto-cuts.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1

echo [2/3] Removendo da inicializacao automatica do Windows...
if exist "%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\DarkTube-Agente.lnk" del /F /Q "%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\DarkTube-Agente.lnk"

echo [3/3] Removendo arquivos do Agente (%LOCALAPPDATA%\\DarkTubeAgent)...
if exist "%LOCALAPPDATA%\\DarkTubeAgent" rmdir /S /Q "%LOCALAPPDATA%\\DarkTubeAgent"

echo.
echo Agente Local DarkTube desinstalado com sucesso!
echo (Voce tambem pode revogar o token em Configuracoes ^> Tokens MCP na sua conta DarkTube.)
echo.
pause
`;

    const startVbs = `Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
cmd = "cmd /c set CUTS_DIR=" & dir & " && node """ & dir & "\\worker\\auto-cuts.mjs"" agent >> """ & dir & "\\agent.log"" 2>&1"
shell.Run cmd, 0, False
`;

    const readmeTxt = `AGENTE LOCAL DARKTUBE (CLIPPER)
================================

1. Extraia este arquivo ZIP em qualquer pasta.
2. De duplo clique em "Instalar-Agente-DarkTube.bat".
   -> A chave da sua conta DarkTube ja veio inserida automaticamente em config.json!
3. Pronto! O Agente fica ouvindo sua fila na VPS em segundo plano (sem janela preta)
   e executa os cortes pedidos pelo seu n8n, pelo MCP ou pela aba /dark-clips.

PARA DESINSTALAR:
- De duplo clique em "Desinstalar-Agente-DarkTube.bat" (aqui ou em %LOCALAPPDATA%\\DarkTubeAgent).
`;

    const entries: { name: string; data: Buffer }[] = [
      { name: 'config.json', data: Buffer.from(configJson, 'utf8') },
      { name: 'Instalar-Agente-DarkTube.bat', data: Buffer.from(installBat, 'utf8') },
      { name: 'Desinstalar-Agente-DarkTube.bat', data: Buffer.from(uninstallBat, 'utf8') },
      { name: 'Iniciar-Agente.vbs', data: Buffer.from(startVbs, 'utf8') },
      { name: 'README.txt', data: Buffer.from(readmeTxt, 'utf8') },
    ];

    const workerDir = path.join(process.cwd(), 'scripts', 'cuts-worker');
    const workerFiles = ['auto-cuts.mjs', 'commented_cut.py', 'worker.mjs', 'mine3.mjs', 'qa.mjs', 'speakers.py'];
    for (const f of workerFiles) {
      const fp = path.join(workerDir, f);
      if (fs.existsSync(fp)) {
        entries.push({ name: `worker/${f}`, data: fs.readFileSync(fp) });
      }
    }

    const zipBuf = buildZip(entries);
    return new NextResponse(new Uint8Array(zipBuf), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="DarkTube-Agente-Local-Instalador.zip"',
        'Content-Length': String(zipBuf.length),
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao gerar instalador do Agente Local.' },
      { status: 500 }
    );
  }
}
