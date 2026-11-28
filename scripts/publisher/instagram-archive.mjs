// Archives the newest post of an Instagram profile in the Cockpit virtual browser (CDP).
// Default is a dry run that only opens the post menu and lists its options. Pass --confirm to click "Arquivar".
// Usage: node scripts/publisher/instagram-archive.mjs --profile instagram_contademo --user conta.demo01 [--confirm]
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? true : all[i + 1]]);
    return acc;
  }, []),
);
if (!args.profile || !args.user) {
  console.error('Uso: --profile <perfil> --user <@usuario> [--confirm]');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const COCKPIT = process.env.COCKPIT_URL || 'http://127.0.0.1:3333';
const status = await (await fetch(`${COCKPIT}/api/browser/status?profile=${args.profile}`)).json();
if (!status.active) throw new Error(`Perfil ${args.profile} fechado.`);
const tabs = await (await fetch(`http://127.0.0.1:${status.port}/json`)).json();
const tab = tabs.find((t) => t.type === 'page' && t.url.includes('instagram'));
if (!tab) throw new Error('Nenhuma aba do Instagram aberta no perfil.');

const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let seq = 0;
const pending = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  pending.get(m.id)?.(m);
};
const cdp = (method, params = {}) =>
  new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
const evalJs = async (expression) => (await cdp('Runtime.evaluate', { expression, returnByValue: true })).result?.value;
const clickText = (text) =>
  evalJs(`(()=>{const e=[...document.querySelectorAll('[role=dialog] *, [role=menu] *')].filter(x=>x.innerText&&x.innerText.trim()===${JSON.stringify(text)}).pop();if(!e)return false;e.click();return true})()`);
const step = (msg) => console.log(`[ig-arquivar] ${msg}`);

await cdp('Page.navigate', { url: `https://www.instagram.com/${args.user}/` });
await sleep(4000);

step('abrindo o post mais recente');
const opened = await evalJs(`(()=>{const a=document.querySelector('main a[href*="/reel/"], main a[href*="/p/"]');if(!a)return false;a.click();return true})()`);
if (!opened) throw new Error('Nenhum post no perfil (o agendado ainda nao foi publicado?).');
await sleep(3000);

await evalJs(`document.querySelector('[role=dialog] svg[aria-label="Mais opções"]').closest('div[role=button],button').click()`);
await sleep(1500);
const options = await evalJs(`[...document.querySelectorAll('[role=dialog] button')].map(b=>b.innerText.trim()).filter(Boolean).join(' | ')`);
step(`opcoes do menu: ${options}`);

if (args.confirm === true) {
  if (!(await clickText('Arquivar'))) throw new Error('Opcao Arquivar nao encontrada neste menu.');
  await sleep(3000);
  step('arquivado.');
} else {
  step('dry run: NAO arquivei.');
}
ws.close();
