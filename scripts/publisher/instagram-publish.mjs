// Instagram Reel publisher driven by the Cockpit virtual browser profile (CDP).
// Default is a dry run: it stops on the final "Novo reel" screen. Pass --share to click "Compartilhar".
// Usage: node scripts/publisher/instagram-publish.mjs --profile instagram_contademo --video <file> --caption "text" [--hour 22 --minute 30] [--share]
import { resolve } from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? true : all[i + 1]]);
    return acc;
  }, []),
);
if (!args.profile || !args.video) {
  console.error('Uso: --profile <perfil> --video <arquivo> [--caption "..."] [--hour H --minute M] [--share]');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const COCKPIT = process.env.COCKPIT_URL || 'http://127.0.0.1:3333';

const status = await (await fetch(`${COCKPIT}/api/browser/status?profile=${args.profile}`)).json();
if (!status.active) throw new Error(`Perfil ${args.profile} fechado. Abra-o no Cockpit antes.`);
const tabs = await (await fetch(`http://127.0.0.1:${status.port}/json`)).json();
const tab = tabs.find((t) => t.type === 'page' && t.url.includes('instagram'));
if (!tab) throw new Error('Nenhuma aba do Instagram aberta no perfil.');

const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let seq = 0;
const pending = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (pending.has(m.id)) pending.get(m.id)(m);
};
const cdp = (method, params = {}) =>
  new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
const evalJs = async (expression) => (await cdp('Runtime.evaluate', { expression, returnByValue: true })).result?.value;
const clickDialogText = (text) =>
  evalJs(`(()=>{const e=[...document.querySelectorAll('[role=dialog] *')].filter(x=>x.innerText&&x.innerText.trim()===${JSON.stringify(text)}).pop();if(!e)return false;e.click();return true})()`);
const step = (msg) => console.log(`[ig] ${msg}`);

const loggedIn = await evalJs(`!!document.querySelector('svg[aria-label="Novo post"]')`);
if (!loggedIn) {
  await cdp('Page.navigate', { url: 'https://www.instagram.com/' });
  await sleep(4000);
  if (!(await evalJs(`!!document.querySelector('svg[aria-label="Novo post"]')`)))
    throw new Error('Sessao nao esta logada. Faca o login (modo assistido) e rode de novo.');
}

step('abrindo Criar > Postar');
await evalJs(`document.querySelector('svg[aria-label="Novo post"]').closest('a,div[role=button],button,span').click()`);
await sleep(1500);
await evalJs(`(()=>{const e=[...document.querySelectorAll('a,div[role=menuitem],span')].filter(x=>x.innerText&&x.innerText.trim()==='Postar').pop();e&&e.click()})()`);
await sleep(2500);

step('anexando video');
const { root } = await cdp('DOM.getDocument');
const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' });
if (!nodeId) throw new Error('Campo de arquivo nao encontrado.');
await cdp('DOM.setFileInputFiles', { nodeId, files: [resolve(String(args.video))] });
await sleep(8000);

await clickDialogText('OK'); // reels notice, when present
await sleep(1500);
for (let i = 0; i < 2; i++) {
  if (!(await clickDialogText('Avançar'))) throw new Error('Botao Avançar nao encontrado.');
  await sleep(3000);
}

if (args.caption && args.caption !== true) {
  step('preenchendo legenda');
  await evalJs(`document.querySelector('[role=dialog] [contenteditable=true]').focus()`);
  await cdp('Input.insertText', { text: String(args.caption) });
  await sleep(800);
}

if (args.hour !== undefined) {
  step('ativando Programar conteudo');
  // second checkbox is the schedule switch; the first is the AI label
  await evalJs(`document.querySelectorAll('[role=dialog] input[type=checkbox]')[1].click()`);
  await sleep(1500);
  // spinbuttons only commit on real key events, insertText is ignored
  const key = async (k, code) => {
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, text: k.length === 1 ? k : undefined });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code });
  };
  for (const [label, val] of [['Hours', args.hour], ['Minutes', args.minute ?? 0]]) {
    await evalJs(`(()=>{const i=document.querySelector('input[aria-label=${JSON.stringify(label)}]');i.focus();i.select()})()`);
    for (const ch of String(val).padStart(2, '0')) await key(ch, `Digit${ch}`);
    await key('Tab', 'Tab');
  }
}

const summary = await evalJs(`document.querySelector('[role=dialog]').innerText.slice(0, 400)`);
step(`tela final: ${summary.replace(/\n+/g, ' | ')}`);

if (args.share === true) {
  step('compartilhando');
  await clickDialogText('Compartilhar');
  await sleep(15000);
  step(`resultado: ${(await evalJs(`document.body.innerText.slice(0, 200)`)).replace(/\n+/g, ' | ')}`);
} else {
  step('dry run: NAO cliquei em Compartilhar.');
}
ws.close();
