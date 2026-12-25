const TOKEN_TTL_SECONDS = 12 * 60 * 60;
const LOGIN_WINDOW_SECONDS = 15 * 60;
const MAX_LOGIN_ATTEMPTS = 5;
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const RESET_CODE_SECONDS = 60 * 60;
const MAX_AMOUNT = 1000000;
const ORDER_STATUSES = ['Pending', 'Processing', 'Completed', 'Rejected'];

const PACKAGE_COLS = 'id AS _id, category, name, price, created_at AS createdAt';
const ORDER_COLS = `id AS _id, order_code AS orderCode, client_id AS clientId, package_id AS packageId,
  package_name AS packageName, price, player_id AS playerId, payment_method AS paymentMethod,
  sender_number AS senderNumber, trx_id AS trxId, status, reward_paisa AS rewardPaisa, created_at AS createdAt`;
const REQUEST_COLS = `id AS _id, client_id AS clientId, amount, sender_number AS senderNumber,
  trx_id AS trxId, status, created_at AS createdAt`;
// Phone number of the customer, or null for a guest.
const PHONE_COL = '(SELECT phone FROM accounts WHERE accounts.id = client_id) AS phone';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Money back on completed orders. The owner sets it in the admin page, and 0 turns it off.
const REWARD_PERCENT = "(SELECT value FROM settings WHERE key = 'reward_percent')";
const MAX_REWARD_PERCENT = 10;

// Adds taka and leftover paisa to a wallet. Every 100 paisa becomes 1 taka.
const ADD_TO_WALLET = `ON CONFLICT (client_id) DO UPDATE SET
  balance = balance + excluded.balance + (reward_paisa + excluded.reward_paisa) / 100,
  reward_paisa = (reward_paisa + excluded.reward_paisa) % 100`;

const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

const text = (value, max = 100) => String(value ?? '').trim().slice(0, max);

async function readBody(request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') throw new HttpError(400, 'সঠিক তথ্য দিন।');
  return body;
}

function parseClientId(value) {
  const id = String(value ?? '').trim();
  // guest_default was one wallet shared by everybody, so it is never accepted.
  // Account ids are only ever taken from a login session, never from the browser.
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(id) || id === 'guest_default' || id.startsWith('acct_')) {
    throw new HttpError(400, 'সঠিক Client ID পাওয়া যায়নি।');
  }
  return id;
}

function parseAmount(value, min, message) {
  const amount = Number(value);
  if (!Number.isInteger(amount) || amount < min || amount > MAX_AMOUNT) throw new HttpError(400, message);
  return amount;
}

// Accepts Bangla digits and spaces, as customers type them.
const toDigits = (value) =>
  String(value ?? '').replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d)).replace(/\s/g, '');

function parsePayment(body) {
  const sender = toDigits(body.senderNumber).replace(/-/g, '').replace(/^\+?88(?=01)/, '');
  const trxId = String(body.trxId ?? '').trim().toUpperCase();
  if (!sender || !trxId) throw new HttpError(400, 'bKash নম্বর এবং Transaction ID দিন।');
  if (!/^[A-Z0-9]{6,20}$/.test(trxId)) throw new HttpError(400, 'সঠিক bKash Transaction ID দিন।');
  if (!/^01[3-9]\d{8}$/.test(sender)) throw new HttpError(400, 'সঠিক bKash নম্বর দিন (01XXXXXXXXX)।');
  return { sender, trxId };
}

const isDuplicate = (err, column) =>
  String(err?.message).includes(`UNIQUE constraint failed: ${column}`);

function trxError(err) {
  return isDuplicate(err, 'used_trx.trx_id')
    ? new HttpError(409, 'এই Transaction ID আগে ব্যবহার করা হয়েছে।')
    : err;
}

// ---- Admin login ----

const encoder = new TextEncoder();
const toBase64Url = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (value) =>
  Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const signingKey = (env) =>
  crypto.subtle.importKey('raw', encoder.encode(env.JWT_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify'
  ]);

async function createToken(env) {
  const exp = Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS;
  const payload = toBase64Url(encoder.encode(JSON.stringify({ role: 'admin', exp })));
  const signature = await crypto.subtle.sign('HMAC', await signingKey(env), encoder.encode(payload));
  return `${payload}.${toBase64Url(new Uint8Array(signature))}`;
}

async function requireAdmin(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const [payload, signature] = auth.replace(/^Bearer /, '').split('.');
  let session = null;
  try {
    const valid = await crypto.subtle.verify(
      'HMAC',
      await signingKey(env),
      fromBase64Url(signature),
      encoder.encode(payload)
    );
    if (valid) session = JSON.parse(new TextDecoder().decode(fromBase64Url(payload)));
  } catch {
    // A malformed token is handled the same way as an invalid one.
  }
  if (session?.role !== 'admin' || !(session.exp > Date.now() / 1000)) throw new HttpError(401, 'Unauthorized');
}

async function safeEqual(a, b) {
  const [hashA, hashB] = await Promise.all(
    [a, b].map((value) => crypto.subtle.digest('SHA-256', encoder.encode(value)))
  );
  return crypto.subtle.timingSafeEqual(hashA, hashB);
}

// Counts the attempt before it is checked, so parallel guesses cannot pass the limit.
async function limitAttempts(env, key, limit) {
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

const nowSeconds = () => Math.floor(Date.now() / 1000);
const clientIp = (request) => request.headers.get('CF-Connecting-IP') || 'unknown';

async function login({ request, env }) {
  const body = await readBody(request);
  const ip = clientIp(request);
  await limitAttempts(env, ip, MAX_LOGIN_ATTEMPTS);

  const userOk = await safeEqual(String(body.username ?? '').trim(), env.ADMIN_USER);
  const passOk = await safeEqual(String(body.password ?? ''), env.ADMIN_PASS);
  if (!userOk || !passOk) throw new HttpError(401, 'ভুল ইউজারনেম বা পাসওয়ার্ড!');

  await env.DB.prepare('DELETE FROM login_attempts WHERE ip = ?').bind(ip).run();
  return json({ token: await createToken(env) });
}

// ---- Customer accounts (optional) ----

const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (size) => toHex(crypto.getRandomValues(new Uint8Array(size)));
const sha256 = async (value) => toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));

function parsePhone(value) {
  const phone = String(value ?? '').trim();
  if (!/^01[3-9]\d{8}$/.test(phone)) throw new HttpError(400, 'সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।');
  return phone;
}

// The browser turns the password into this key with slow hashing (see derivePasskey in index.html),
// because the free plan has too little CPU time for it here. The password itself is never sent.
function parsePasskey(value) {
  if (!/^[0-9a-f]{64}$/.test(String(value ?? ''))) throw new HttpError(400, 'সঠিক তথ্য দিন।');
  return value;
}

const sessionCookie = (token, maxAge) =>
  `dsbd_session=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;

const sessionToken = (request) =>
  (request.headers.get('Cookie') || '').match(/(?:^|;\s*)dsbd_session=([0-9a-f]{64})(?:;|$)/)?.[1];

async function getAccount(request, env) {
  const token = sessionToken(request);
  if (!token) return null;
  return env.DB.prepare(
    `SELECT accounts.id, accounts.phone FROM sessions JOIN accounts ON accounts.id = sessions.account_id
     WHERE sessions.token_hash = ? AND sessions.expires_at > ?`
  )
    .bind(await sha256(token), nowSeconds())
    .first();
}

// A logged-in customer is known by the session, a guest by the ID saved in the browser.
async function getOwnerId(request, env) {
  const account = await getAccount(request, env);
  return account ? account.id : parseClientId(request.headers.get('x-client-id'));
}

async function requireAccount(request, env) {
  const account = await getAccount(request, env);
  if (!account) throw new HttpError(401, 'ওয়ালেট ব্যবহার করতে লগইন করুন।');
  return account.id;
}

// Logs in, and moves this browser's guest orders and wallet into the account in one transaction.
async function startSession(request, env, account) {
  const token = randomHex(32);
  const statements = [
    env.DB.prepare('DELETE FROM sessions WHERE account_id = ? AND expires_at <= ?').bind(account.id, nowSeconds()),
    env.DB.prepare('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)').bind(
      await sha256(token),
      account.id,
      nowSeconds() + SESSION_SECONDS
    )
  ];
  let guestId = null;
  try {
    guestId = parseClientId(request.headers.get('x-client-id'));
  } catch {
    // No guest data to move.
  }
  if (guestId) {
    statements.push(
      env.DB.prepare('UPDATE orders SET client_id = ? WHERE client_id = ?').bind(account.id, guestId),
      env.DB.prepare('UPDATE wallet_requests SET client_id = ? WHERE client_id = ?').bind(account.id, guestId),
      env.DB.prepare(
        `INSERT INTO wallets (client_id, balance, reward_paisa)
         SELECT ?1, balance, reward_paisa FROM wallets WHERE client_id = ?2 ${ADD_TO_WALLET}`
      ).bind(account.id, guestId),
      env.DB.prepare('DELETE FROM wallets WHERE client_id = ?').bind(guestId)
    );
  }
  await env.DB.batch(statements);
  return json({ account: { phone: account.phone } }, 200, { 'Set-Cookie': sessionCookie(token, SESSION_SECONDS) });
}

async function accountInfo({ request, env }) {
  const account = await getAccount(request, env);
  return json({ account: account && { phone: account.phone } });
}

async function signUp({ request, env }) {
  const body = await readBody(request);
  const phone = parsePhone(body.phone);
  const passkey = parsePasskey(body.passkey);
  // Many mobile customers share one IP address, so this limit is generous.
  await limitAttempts(env, `signup:${clientIp(request)}`, 30);

  const account = { id: `acct_${crypto.randomUUID()}`, phone };
  const salt = randomHex(16);
  try {
    await env.DB.prepare('INSERT INTO accounts (id, phone, salt, password_hash) VALUES (?, ?, ?, ?)')
      .bind(account.id, phone, salt, await sha256(`${salt}:${passkey}`))
      .run();
  } catch (err) {
    if (isDuplicate(err, 'accounts.phone')) {
      throw new HttpError(409, 'এই নম্বরে আগেই অ্যাকাউন্ট আছে। লগইন করুন।');
    }
    throw err;
  }
  return startSession(request, env, account);
}

async function limitCustomerAttempts(request, env, phone) {
  const keys = [`phone:${phone}|${clientIp(request)}`, `phone:${phone}`];
  await limitAttempts(env, keys[0], 10);
  await limitAttempts(env, keys[1], 50);
  return () => env.DB.prepare('DELETE FROM login_attempts WHERE ip IN (?, ?)').bind(...keys).run();
}

async function customerLogin({ request, env }) {
  const body = await readBody(request);
  const phone = parsePhone(body.phone);
  const passkey = parsePasskey(body.passkey);
  const clearAttempts = await limitCustomerAttempts(request, env, phone);

  const account = await env.DB.prepare('SELECT id, phone, salt, password_hash FROM accounts WHERE phone = ?')
    .bind(phone)
    .first();
  if (!account || !(await safeEqual(await sha256(`${account.salt}:${passkey}`), account.password_hash))) {
    throw new HttpError(401, 'মোবাইল নম্বর বা পাসওয়ার্ড ভুল।');
  }
  await clearAttempts();
  return startSession(request, env, account);
}

async function logout({ request, env }) {
  const token = sessionToken(request);
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', 0) });
}

// Sets a new password with the one-time code that the admin sent, and logs out every other device.
async function resetPassword({ request, env }) {
  const body = await readBody(request);
  const phone = parsePhone(body.phone);
  const passkey = parsePasskey(body.passkey);
  const clearAttempts = await limitCustomerAttempts(request, env, phone);

  const salt = randomHex(16);
  const account = await env.DB.prepare(
    `UPDATE accounts SET salt = ?, password_hash = ?, reset_hash = NULL, reset_expires = NULL
     WHERE phone = ? AND reset_hash = ? AND reset_expires > ? RETURNING id, phone`
  )
    .bind(salt, await sha256(`${salt}:${passkey}`), phone, await sha256(text(body.code, 20).toUpperCase()), nowSeconds())
    .first();
  if (!account) throw new HttpError(400, 'রিসেট কোড ভুল অথবা মেয়াদ শেষ।');
  await env.DB.prepare('DELETE FROM sessions WHERE account_id = ?').bind(account.id).run();
  await clearAttempts();
  return startSession(request, env, account);
}

// ---- Shop ----

async function listPackages({ env, url }) {
  const category = url.searchParams.get('category');
  const { results } = await env.DB.prepare(
    `SELECT ${PACKAGE_COLS} FROM packages WHERE ?1 IS NULL OR category = ?1 ORDER BY price, created_at`
  )
    .bind(category)
    .all();
  return json(results);
}

async function listOrders({ request, env }) {
  const clientId = await getOwnerId(request, env);
  const { results } = await env.DB.prepare(
    `SELECT ${ORDER_COLS} FROM orders WHERE client_id = ? ORDER BY created_at DESC LIMIT 50`
  )
    .bind(clientId)
    .all();
  return json(results);
}

// Public feed: only orders the admin has accepted, and never a full Player ID.
async function recentOrders({ env }) {
  const { results } = await env.DB.prepare(
    `SELECT substr(player_id, 1, 4) || '****' AS playerId, package_name AS packageName, price, status,
       created_at AS createdAt
     FROM orders WHERE status IN ('Processing', 'Completed') ORDER BY created_at DESC LIMIT 5`
  ).all();
  return json(results);
}

async function createOrder({ request, env }) {
  const body = await readBody(request);
  const playerId = toDigits(body.playerId);
  if (!/^\d{5,20}$/.test(playerId)) throw new HttpError(400, 'সঠিক Player ID দিন।');
  if (!['bKash', 'Wallet'].includes(body.paymentMethod)) throw new HttpError(400, 'সঠিক পেমেন্ট মেথড দিন।');

  const method = body.paymentMethod;
  // Guests can buy with bKash. The wallet needs an account.
  const clientId = method === 'Wallet' ? await requireAccount(request, env) : await getOwnerId(request, env);
  const payment = method === 'bKash' ? parsePayment(body) : { sender: '', trxId: '' };
  const pkg = await env.DB.prepare('SELECT id, name, price FROM packages WHERE id = ?')
    .bind(String(body.packageId ?? ''))
    .first();
  if (!pkg) throw new HttpError(404, 'প্যাকেজ পাওয়া যায়নি।');

  // Each batch is one transaction: the order and its payment are both saved, or neither is.
  for (let attempt = 1; ; attempt++) {
    const id = crypto.randomUUID();
    const code = String(10000000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 90000000));
    const insertOrder = env.DB.prepare(
      `INSERT INTO orders (id, order_code, client_id, package_id, package_name, price, player_id,
         payment_method, sender_number, trx_id)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10
       WHERE ?8 = 'bKash' OR EXISTS (SELECT 1 FROM wallets WHERE client_id = ?3 AND balance >= ?6)`
    ).bind(id, code, clientId, pkg.id, pkg.name, pkg.price, playerId, method, payment.sender, payment.trxId);
    const takePayment =
      method === 'bKash'
        ? env.DB.prepare("INSERT INTO used_trx (trx_id, used_for, ref_id) VALUES (?, 'order', ?)").bind(
            payment.trxId,
            id
          )
        : env.DB.prepare(
            `UPDATE wallets SET balance = balance - ?1
             WHERE client_id = ?2 AND EXISTS (SELECT 1 FROM orders WHERE id = ?3)`
          ).bind(pkg.price, clientId, id);

    try {
      const [, , saved] = await env.DB.batch([
        insertOrder,
        takePayment,
        env.DB.prepare(`SELECT ${ORDER_COLS} FROM orders WHERE id = ?`).bind(id)
      ]);
      if (!saved.results.length) throw new HttpError(400, 'ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই।');
      return json(saved.results[0], 201);
    } catch (err) {
      if (attempt < 5 && isDuplicate(err, 'orders.order_code')) continue;
      throw trxError(err);
    }
  }
}

async function getWallet({ request, env }) {
  const clientId = await getOwnerId(request, env);
  const [wallet, requests, rewards] = await env.DB.batch([
    env.DB.prepare('SELECT balance FROM wallets WHERE client_id = ?').bind(clientId),
    env.DB.prepare(
      `SELECT ${REQUEST_COLS} FROM wallet_requests WHERE client_id = ? ORDER BY created_at DESC LIMIT 30`
    ).bind(clientId),
    env.DB.prepare(
      `SELECT COALESCE(SUM(reward_paisa), 0) AS total, ${REWARD_PERCENT} AS percent
       FROM orders WHERE client_id = ? AND status <> 'Rejected'`
    ).bind(clientId)
  ]);
  return json({
    balance: wallet.results[0]?.balance ?? 0,
    requests: requests.results,
    rewardPercent: rewards.results[0].percent,
    rewardTotalPaisa: rewards.results[0].total
  });
}

async function requestMoney({ request, env }) {
  const clientId = await requireAccount(request, env);
  const body = await readBody(request);
  const amount = parseAmount(body.amount, 10, 'সর্বনিম্ন ১০ টাকা, পূর্ণ সংখ্যায় দিন।');
  const { sender, trxId } = parsePayment(body);
  const id = crypto.randomUUID();
  try {
    const [, , saved] = await env.DB.batch([
      env.DB.prepare("INSERT INTO used_trx (trx_id, used_for, ref_id) VALUES (?, 'wallet', ?)").bind(trxId, id),
      env.DB.prepare(
        'INSERT INTO wallet_requests (id, client_id, amount, sender_number, trx_id) VALUES (?, ?, ?, ?, ?)'
      ).bind(id, clientId, amount, sender, trxId),
      env.DB.prepare(`SELECT ${REQUEST_COLS} FROM wallet_requests WHERE id = ?`).bind(id)
    ]);
    return json(saved.results[0], 201);
  } catch (err) {
    throw trxError(err);
  }
}

// ---- Admin ----

async function overview({ env }) {
  const [stats, orders, walletRequests, packages] = await env.DB.batch([
    env.DB.prepare(
      `SELECT COUNT(*) AS totalOrders,
         COALESCE(SUM(CASE WHEN status = 'Completed' THEN price END), 0) AS completedSales,
         COUNT(CASE WHEN status = 'Pending' THEN 1 END) AS pendingOrders,
         COALESCE(SUM(CASE WHEN status <> 'Rejected' THEN reward_paisa END), 0) AS rewardsPaisa,
         ${REWARD_PERCENT} AS rewardPercent,
         (SELECT COUNT(*) FROM packages) AS totalPackages
       FROM orders`
    ),
    env.DB.prepare(`SELECT ${ORDER_COLS}, ${PHONE_COL} FROM orders ORDER BY created_at DESC LIMIT 200`),
    env.DB.prepare(`SELECT ${REQUEST_COLS}, ${PHONE_COL} FROM wallet_requests ORDER BY created_at DESC LIMIT 200`),
    env.DB.prepare(`SELECT ${PACKAGE_COLS} FROM packages ORDER BY category, price`)
  ]);
  return json({
    stats: stats.results[0],
    orders: orders.results,
    walletRequests: walletRequests.results,
    packages: packages.results
  });
}

async function setOrderStatus({ request, env, id }) {
  const { status, releaseTrx } = await readBody(request);
  if (!ORDER_STATUSES.includes(status)) throw new HttpError(400, 'অবৈধ স্ট্যাটাস।');

  // Rejected is final. The new ref proves that this call did the rejecting, so a refund happens once.
  // The reward works the same way: paid the first time an order is completed, and taken back if that
  // order is rejected later (never below zero, when the customer has already spent it).
  const ref = crypto.randomUUID();
  const [updated, , , , , saved] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE orders SET status = ?1,
         refund_ref = CASE WHEN ?1 = 'Rejected' AND payment_method = 'Wallet' THEN ?2 END,
         reward_paisa = CASE WHEN ?1 = 'Completed' AND reward_ref IS NULL THEN price * ${REWARD_PERCENT} ELSE reward_paisa END,
         reward_ref = CASE WHEN ?1 = 'Rejected' OR (?1 = 'Completed' AND reward_ref IS NULL) THEN ?2 ELSE reward_ref END
       WHERE id = ?3 AND status <> 'Rejected'`
    ).bind(status, ref, id),
    env.DB.prepare(
      `UPDATE wallets SET balance = balance + (SELECT price FROM orders WHERE id = ?1)
       WHERE client_id = (SELECT client_id FROM orders WHERE id = ?1 AND refund_ref = ?2)`
    ).bind(id, ref),
    env.DB.prepare(
      `INSERT INTO wallets (client_id, balance, reward_paisa)
       SELECT client_id, reward_paisa / 100, reward_paisa % 100 FROM orders
       WHERE id = ? AND reward_ref = ? AND status = 'Completed' AND reward_paisa > 0 ${ADD_TO_WALLET}`
    ).bind(id, ref),
    env.DB.prepare(
      `UPDATE wallets SET
         balance = MAX(0, balance * 100 + wallets.reward_paisa - o.reward_paisa) / 100,
         reward_paisa = MAX(0, balance * 100 + wallets.reward_paisa - o.reward_paisa) % 100
       FROM (SELECT client_id, reward_paisa FROM orders
             WHERE id = ? AND reward_ref = ? AND status = 'Rejected' AND reward_paisa > 0) AS o
       WHERE wallets.client_id = o.client_id`
    ).bind(id, ref),
    // Only when the owner asks, for money that was not refunded: the customer can then use that
    // bKash payment for a new order. reward_ref = ref proves that this call did the rejecting.
    env.DB.prepare(
      `DELETE FROM used_trx WHERE used_for = 'order' AND ref_id = ?1 AND ?3 = 1
       AND EXISTS (SELECT 1 FROM orders WHERE id = ?1 AND reward_ref = ?2 AND status = 'Rejected')`
    ).bind(id, ref, releaseTrx === true ? 1 : 0),
    env.DB.prepare(`SELECT ${ORDER_COLS} FROM orders WHERE id = ?`).bind(id)
  ]);
  if (!saved.results.length) throw new HttpError(404, 'অর্ডার পাওয়া যায়নি।');
  if (!updated.meta.changes) throw new HttpError(409, 'Rejected অর্ডার আর পরিবর্তন করা যাবে না।');
  return json(saved.results[0]);
}

// Changes only orders completed from now on. Rewards already paid stay as they are.
async function setRewardPercent({ request, env }) {
  const { percent } = await readBody(request);
  if (!Number.isInteger(percent) || percent < 0 || percent > MAX_REWARD_PERCENT) {
    throw new HttpError(400, 'রিওয়ার্ড 0 থেকে 10 এর মধ্যে পূর্ণ সংখ্যায় দিন।');
  }
  await env.DB.prepare("UPDATE settings SET value = ? WHERE key = 'reward_percent'").bind(percent).run();
  return json({ rewardPercent: percent });
}

async function reviewRequest({ request, env, id }) {
  const { action } = await readBody(request);
  if (!['approve', 'reject'].includes(action)) throw new HttpError(400, 'অবৈধ অ্যাকশন।');

  const reviewRef = crypto.randomUUID();
  const [updated, , saved] = await env.DB.batch([
    env.DB.prepare(
      "UPDATE wallet_requests SET status = ?, review_ref = ? WHERE id = ? AND status = 'Pending'"
    ).bind(action === 'approve' ? 'Completed' : 'Rejected', reviewRef, id),
    env.DB.prepare(
      `INSERT INTO wallets (client_id, balance)
       SELECT client_id, amount FROM wallet_requests WHERE id = ? AND review_ref = ? AND status = 'Completed'
       ON CONFLICT (client_id) DO UPDATE SET balance = balance + excluded.balance`
    ).bind(id, reviewRef),
    env.DB.prepare(`SELECT ${REQUEST_COLS} FROM wallet_requests WHERE id = ?`).bind(id)
  ]);
  if (!updated.meta.changes) throw new HttpError(404, 'Pending রিকোয়েস্ট পাওয়া যায়নি।');
  return json(saved.results[0]);
}

async function addMoney({ request, env }) {
  const body = await readBody(request);
  // The admin may type a customer's phone number or a guest's Client ID.
  const typed = text(body.clientId);
  const account = await env.DB.prepare('SELECT id FROM accounts WHERE phone = ?').bind(typed).first();
  const clientId = account ? account.id : parseClientId(typed);
  const amount = parseAmount(body.amount, 1, 'সঠিক টাকার পরিমাণ পূর্ণ সংখ্যায় দিন।');
  const note = text(body.note) || 'Admin Add Money';

  // Refuse unknown IDs, so a typing mistake does not send money to a wallet nobody owns.
  const known = await env.DB.prepare(
    `SELECT 1 FROM wallets WHERE client_id = ?1
     UNION SELECT 1 FROM orders WHERE client_id = ?1
     UNION SELECT 1 FROM wallet_requests WHERE client_id = ?1`
  )
    .bind(clientId)
    .first();
  if (!known) throw new HttpError(404, 'এই Client ID পাওয়া যায়নি।');

  const [wallet] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO wallets (client_id, balance) VALUES (?, ?)
       ON CONFLICT (client_id) DO UPDATE SET balance = balance + excluded.balance RETURNING balance`
    ).bind(clientId, amount),
    env.DB.prepare(
      `INSERT INTO wallet_requests (id, client_id, amount, sender_number, trx_id, status)
       VALUES (?, ?, ?, 'ADMIN', ?, 'Completed')`
    ).bind(crypto.randomUUID(), clientId, amount, note)
  ]);
  return json({ balance: wallet.results[0].balance });
}

// Makes a one-time code. The admin must send it only to the WhatsApp of this same phone number.
async function createResetCode({ request, env }) {
  const phone = parsePhone((await readBody(request)).phone);
  const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789X';
  const code = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => letters[b % 32]).join('');
  const { meta } = await env.DB.prepare('UPDATE accounts SET reset_hash = ?, reset_expires = ? WHERE phone = ?')
    .bind(await sha256(code), nowSeconds() + RESET_CODE_SECONDS, phone)
    .run();
  if (!meta.changes) throw new HttpError(404, 'এই নম্বরে কোনো অ্যাকাউন্ট নেই।');
  return json({ phone, code });
}

async function addPackage({ request, env }) {
  const body = await readBody(request);
  const category = text(body.category);
  const name = text(body.name);
  if (!category || !name) throw new HttpError(400, 'ক্যাটাগরি, নাম ও সঠিক দাম দিন।');
  const price = parseAmount(body.price, 1, 'সঠিক দাম পূর্ণ সংখ্যায় দিন।');
  const created = await env.DB.prepare(
    `INSERT INTO packages (id, category, name, price) VALUES (?, ?, ?, ?) RETURNING ${PACKAGE_COLS}`
  )
    .bind(crypto.randomUUID(), category, name, price)
    .first();
  return json(created, 201);
}

async function updatePackage({ request, env, id }) {
  const body = await readBody(request);
  const price = parseAmount(body.price, 1, 'সঠিক দাম পূর্ণ সংখ্যায় দিন।');
  const updated = await env.DB.prepare(`UPDATE packages SET price = ? WHERE id = ? RETURNING ${PACKAGE_COLS}`)
    .bind(price, id)
    .first();
  if (!updated) throw new HttpError(404, 'প্যাকেজ পাওয়া যায়নি।');
  return json(updated);
}

async function deletePackage({ env, id }) {
  const { meta } = await env.DB.prepare('DELETE FROM packages WHERE id = ?').bind(id).run();
  if (!meta.changes) throw new HttpError(404, 'প্যাকেজ পাওয়া যায়নি।');
  return json({ ok: true });
}

async function health({ env }) {
  await env.DB.prepare('SELECT 1').first();
  return json({ ok: true, dbConnected: true });
}

// ---- Routing ----

const ROUTES = [
  ['GET', /^\/api\/health$/, health],
  ['GET', /^\/api\/packages$/, listPackages],
  ['GET', /^\/api\/orders$/, listOrders],
  ['POST', /^\/api\/orders$/, createOrder],
  ['GET', /^\/api\/recent-orders$/, recentOrders],
  ['GET', /^\/api\/wallet$/, getWallet],
  ['POST', /^\/api\/wallet\/request$/, requestMoney],
  ['GET', /^\/api\/account$/, accountInfo],
  ['POST', /^\/api\/account\/signup$/, signUp],
  ['POST', /^\/api\/account\/login$/, customerLogin],
  ['POST', /^\/api\/account\/logout$/, logout],
  ['POST', /^\/api\/account\/reset$/, resetPassword],
  ['POST', /^\/api\/admin\/login$/, login],
  ['POST', /^\/api\/admin\/reset-code$/, createResetCode],
  ['GET', /^\/api\/admin\/overview$/, overview],
  ['PATCH', /^\/api\/admin\/orders\/([\w-]+)\/status$/, setOrderStatus],
  ['POST', /^\/api\/admin\/wallet\/([\w-]+)\/review$/, reviewRequest],
  ['POST', /^\/api\/admin\/wallet\/add-money$/, addMoney],
  ['PATCH', /^\/api\/admin\/reward$/, setRewardPercent],
  ['POST', /^\/api\/admin\/packages$/, addPackage],
  ['PATCH', /^\/api\/admin\/packages\/([\w-]+)$/, updatePackage],
  ['DELETE', /^\/api\/admin\/packages\/([\w-]+)$/, deletePackage]
];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (!env.JWT_SECRET || !env.ADMIN_USER || !env.ADMIN_PASS) {
        console.error('Missing secrets: JWT_SECRET, ADMIN_USER and ADMIN_PASS are all required');
        throw new HttpError(500, 'সার্ভার সেটআপ সম্পূর্ণ হয়নি।');
      }
      for (const [method, pattern, handler] of ROUTES) {
        const match = request.method === method && url.pathname.match(pattern);
        if (!match) continue;
        // Every admin route except login needs a valid session.
        if (url.pathname.startsWith('/api/admin/') && handler !== login) await requireAdmin(request, env);
        return await handler({ request, env, url, id: match[1] });
      }
      return json({ error: 'Not Found' }, 404);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      console.error(err);
      return json({ error: 'সার্ভারে সমস্যা হয়েছে। আবার চেষ্টা করুন।' }, 500);
    }
  }
};
