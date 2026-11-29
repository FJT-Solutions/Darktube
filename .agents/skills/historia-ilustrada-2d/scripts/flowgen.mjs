/**
 * Sequential Google Flow runner with Postgres status polling and anti-throttle cooldown.
 * Requires DATABASE_URL in environment (pass via `node --env-file=.env`).
 */
import pg from 'pg';
import { call } from './mcp_client.mjs';

export const U = process.env.DARKTUBE_BASE_URL || 'https://darktube.fjt-solutions.com';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function generate(refs, prompt, opts = {}) {
  const res = await call('darktube_generate_image', {
    prompt,
    aspectRatio: opts.aspectRatio || '16:9',
    model: opts.model || 'nano-banana-2',
    referenceImageUrls: refs,
  });
  if (!res.jobId) throw new Error(`No jobId: ${JSON.stringify(res)}`);
  return wait(res.jobId, opts);
}

export async function wait(id, opts = {}) {
  const start = Date.now();
  const maxWaitMs = opts.maxWaitMs || 30 * 60 * 1000;
  const pollMs = opts.pollMs || 15000;
  while (Date.now() - start < maxWaitMs) {
    const r = await pool.query(
      "SELECT status, result_url, error_message, (params->>'unusualRetries')::int AS retries FROM flow_jobs WHERE id = $1",
      [id],
    );
    const row = r.rows[0];
    if (!row) throw new Error(`job ${id} missing`);
    if (row.retries >= 1) {
      await pool.query("UPDATE flow_jobs SET status='failed', error_message='paused_on_unusual' WHERE id=$1", [id]);
      console.error(`UNUSUAL_DETECTED on ${id}, paused and aborted`);
      process.exit(3);
    }
    if (row.status === 'completed') return { id, url: row.result_url };
    if (row.status === 'failed') throw new Error(`job ${id} failed: ${row.error_message}`);
    await sleep(pollMs);
  }
  throw new Error(`job ${id} timeout`);
}

export async function generateSequential(items, stateObj, saveFn, cooldownMs = 18000) {
  const out = {};
  for (const item of items) {
    if (stateObj[item.key]?.url) {
      out[item.key] = stateObj[item.key];
      continue;
    }
    console.log(`[flow] generating ${item.key}...`);
    const res = await generate(item.refs || [], item.prompt, item.opts || {});
    stateObj[item.key] = { ...res, savedAt: new Date().toISOString() };
    out[item.key] = stateObj[item.key];
    if (typeof saveFn === 'function') saveFn(stateObj);
    console.log(`[flow] done ${item.key}: ${res.url}`);
    if (cooldownMs > 0) await sleep(cooldownMs);
  }
  return out;
}

export async function closePool() {
  await pool.end();
}
