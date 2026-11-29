/**
 * Reusable DarkTube MCP HTTP client.
 * Reads optional DARKTUBE_MCP_URL from env (defaults to production DarkTube endpoint).
 */
const MCP_URL = process.env.DARKTUBE_MCP_URL || 'https://darktube.fjt-solutions.com/api/mcp';

export async function call(name, args, timeoutMs = 600000) {
  const res = await fetch(MCP_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method: 'tools/call',
      params: { name, arguments: args },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = await res.json();
  if (json.error) throw new Error(`${name}: ${JSON.stringify(json.error)}`);
  const text = json.result?.content?.[0]?.text || '{}';
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

export async function storageUpload(filename, buffer, mimeType = 'application/octet-stream') {
  const baseUrl = MCP_URL.replace(/\/api\/mcp\/?$/, '');
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimeType }), filename);
  const res = await fetch(`${baseUrl}/api/storage/upload`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) throw new Error(`storageUpload ${filename}: HTTP ${res.status}`);
  return res.json();
}
