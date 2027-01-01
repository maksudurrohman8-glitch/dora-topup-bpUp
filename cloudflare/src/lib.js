// Helpers shared by the shop and the admin API.

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

export const text = (value, max = 100) => String(value ?? '').trim().slice(0, max);

export async function readBody(request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') throw new HttpError(400, 'সঠিক তথ্য দিন।');
  return body;
}

export const MAX_AMOUNT = 1000000;

export function parseAmount(value, min, message) {
  const amount = Number(value);
  if (!Number.isInteger(amount) || amount < min || amount > MAX_AMOUNT) throw new HttpError(400, message);
  return amount;
}

export const encoder = new TextEncoder();
export const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
export const randomHex = (size) => toHex(crypto.getRandomValues(new Uint8Array(size)));
export const sha256 = async (value) =>
  toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));

export async function safeEqual(a, b) {
  const [hashA, hashB] = await Promise.all(
    [a, b].map((value) => crypto.subtle.digest('SHA-256', encoder.encode(value)))
  );
  return crypto.subtle.timingSafeEqual(hashA, hashB);
}

export const nowSeconds = () => Math.floor(Date.now() / 1000);
export const clientIp = (request) => request.headers.get('CF-Connecting-IP') || 'unknown';

export const cookie = (request, name) =>
  (request.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([0-9a-f]{64})(?:;|$)`))?.[1];

const LOGIN_WINDOW_SECONDS = 15 * 60;

// Counts the attempt before it is checked, so parallel guesses cannot pass the limit.
export async function limitAttempts(env, key, limit) {
  const { attempts } = await env.DB.prepare(
    `INSERT INTO login_attempts (ip, attempts, window_start) VALUES (?1, 1, ?2)
     ON CONFLICT (ip) DO UPDATE SET
       attempts = CASE WHEN window_start <= ?2 - ?3 THEN 1 ELSE attempts + 1 END,
       window_start = CASE WHEN window_start <= ?2 - ?3 THEN ?2 ELSE window_start END
     RETURNING attempts`
  )
    .bind(key, nowSeconds(), LOGIN_WINDOW_SECONDS)
    .first();
  if (attempts > limit) {
    throw new HttpError(429, 'অনেকবার ভুল চেষ্টা হয়েছে। ১৫ মিনিট পরে আবার চেষ্টা করুন।');
  }
}

// Runs statements that change wallets in one transaction, and tells the ledger why.
// Returns the results of the given statements only.
export async function withLedger(env, { type, reason = '', actor = '' }, statements) {
  const context = (t, r, a) =>
    env.DB.prepare('UPDATE ledger_context SET type = ?, reason = ?, actor = ? WHERE id = 1').bind(t, r, a);
  const results = await env.DB.batch([context(type, reason, actor), ...statements, context('', '', '')]);
  return results.slice(1, -1);
}

export const isDuplicate = (err, column) => String(err?.message).includes(`UNIQUE constraint failed: ${column}`);

// The date and hour in the shop's time zone, and the offset that SQL needs for the same.
export function localTime(timezone, date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(date).map((p) => [p.type, p.value])
  );
  const day = `${parts.year}-${parts.month}-${parts.day}`;
  const local = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  const offset = Math.round((local - date.getTime()) / 60000);
  return { day, hour: Number(parts.hour), modifier: `${offset >= 0 ? '+' : ''}${offset} minutes` };
}

export const addDays = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);

// Where a list page starts. 25 rows a page unless asked otherwise.
export function paging(url, max = 100) {
  const size = Math.min(max, Math.max(1, Number(url.searchParams.get('size')) || 25));
  const page = Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1));
  return { size, page, offset: (page - 1) * size };
}

export const likeTerm = (value) => `%${value.replace(/[\\%_]/g, '\\$&')}%`;
