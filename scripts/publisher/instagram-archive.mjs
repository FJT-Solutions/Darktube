// Wrapper unificado para arquivar/desarquivar/listar Reels e Posts de qualquer conta Instagram via instagrapi (sessão Android isolada).
// Delega para scripts/social-uploader/instagram_archive.py (funciona no DarkTube com sessão/proxy residencial ou IP local).
// Uso:
//   node scripts/publisher/instagram-archive.mjs --account conta.demo01 [--vault-key INSTAGRAM_CONTADEMO] [--shortcode DgOnIjNBfQn | --url ... | --latest] [--confirm] [--unarchive] [--proxy ...]
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pyScript = resolve(__dirname, '../social-uploader/instagram_archive.py');

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? true : all[i + 1]]);
    return acc;
  }, []),
);

const account = args.account || args.user || 'default';
const action = args.unarchive === true ? 'unarchive' : (args.confirm === true ? 'archive' : (args.action || 'list'));

const pyArgs = [pyScript, '--account', String(account), '--action', String(action)];
if (args['vault-key']) pyArgs.push('--vault-key', String(args['vault-key']));
if (args.username) pyArgs.push('--username', String(args.username));
if (args['password-env']) pyArgs.push('--password-env', String(args['password-env']));
if (args.url) pyArgs.push('--url', String(args.url));
if (args.shortcode) pyArgs.push('--shortcode', String(args.shortcode));
if (args['media-id']) pyArgs.push('--media-id', String(args['media-id']));
if (args.latest === true || (action === 'archive' && !args.url && !args.shortcode && !args['media-id'])) pyArgs.push('--latest');
if (args.proxy) pyArgs.push('--proxy', String(args.proxy));
if (args['dry-run'] === true) pyArgs.push('--dry-run');

const res = spawnSync('python', pyArgs, { stdio: 'inherit', encoding: 'utf-8' });
process.exit(res.status ?? 1);
