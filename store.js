// Small helpers for the free Redis database (Upstash, added from Vercel's Storage tab).
// Without the database the site still works: no visitor limits across servers, no check codes.
import { randomInt, createHash } from 'node:crypto';

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
export const hasDb = !!(URL_ && TOKEN);

// One Redis command, e.g. redis('SET', 'key', 'value').
export async function redis(...cmd) {
  const r = await fetch(URL_, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd)
  });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error('Database: ' + (j.error || r.status));
  return j.result;
}

// Counts one use of `key`; ok is false once `limit` is passed within `windowSec` seconds.
const memory = new Map(); // fallback when there is no database (per server instance only)
export async function hit(key, limit, windowSec) {
  if (hasDb) {
    try {
      const n = await redis('INCR', 'rl:' + key);
      if (n === 1) await redis('EXPIRE', 'rl:' + key, windowSec);
      return { ok: n <= limit, count: n };
    } catch (e) {
      console.error('Rate limit check failed:', e.message); // never block grading because of the database
    }
  }
  const now = Date.now();
  const m = memory.get(key);
  if (!m || m.reset < now) { memory.set(key, { n: 1, reset: now + windowSec * 1000 }); return { ok: true, count: 1 }; }
  m.n++;
  return { ok: m.n <= limit, count: m.n };
}

// The visitor's IP address, scrambled with a secret (privacy: the database never stores real IP
// addresses; the scrambled value is only used to count requests for the visitor limits).
export function clientIp(req) {
  const f = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = f || String(req.headers?.['x-real-ip'] || 'unknown');
  return createHash('sha256').update((TOKEN || 'gradeit') + '|' + ip).digest('hex').slice(0, 24);
}

export function randomCode(n, alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789') {
  let s = '';
  for (let i = 0; i < n; i++) s += alphabet[randomInt(alphabet.length)];
  return s;
}

export const YEAR = 365 * 24 * 3600;
