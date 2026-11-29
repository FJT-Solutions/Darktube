// node:https instead of fetch: fetch dies after 300s waiting for headers on long renders.
import https from 'https';
export async function call(name, args, timeoutMs = 600000) {
  const body = JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method: 'tools/call', params: { name, arguments: args } });
  const text = await new Promise((resolve, reject) => {
    const req = https.request('https://darktube.fjt-solutions.com/api/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'Content-Length': Buffer.byteLength(body) } }, (res) => {
      let d = ''; res.setEncoding('utf8'); res.on('data', (c) => (d += c)); res.on('end', () => resolve(d)); res.on('error', reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    req.on('error', reject); req.end(body);
  });
  const j = JSON.parse(text); if (j.error) throw new Error(JSON.stringify(j.error));
  const txt = j.result?.content?.map((c) => c.text).join('\n') ?? ''; if (j.result?.isError) throw new Error(txt.slice(0, 600)); return txt;
}
