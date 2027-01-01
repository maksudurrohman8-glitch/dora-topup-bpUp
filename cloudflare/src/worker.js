import {
  HttpError, json, text, readBody, parseAmount, encoder, randomHex, sha256, safeEqual, nowSeconds, clientIp,
  cookie, limitAttempts, isDuplicate, withLedger
} from './lib.js';
import { getConfig } from './config.js';
import * as admins from './admin-auth.js';
import * as catalog from './catalog.js';
import * as manage from './manage.js';
import * as analytics from './analytics.js';
import * as content from './content.js';
import * as backup from './backup.js';
import { findMethod } from './payments.js';

const SESSION_SECONDS = 30 * 24 * 60 * 60;
const RESET_CODE_SECONDS = 60 * 60;
const ORDER_STATUSES = ['Pending', 'Processing', 'Completed', 'Rejected'];

const ORDER_COLS = `id AS _id, order_code AS orderCode, client_id AS clientId, package_id AS packageId,
  package_name AS packageName, price, player_id AS playerId,
  COALESCE(NULLIF(pay_name, ''), payment_method) AS paymentMethod, pay_to AS payTo,
  sender_number AS senderNumber, trx_id AS trxId, status, reward_paisa AS rewardPaisa, created_at AS createdAt`;
const REQUEST_COLS = `id AS _id, client_id AS clientId, amount, sender_number AS senderNumber,
  COALESCE(NULLIF(pay_name, ''), CASE WHEN sender_number = 'ADMIN' THEN 'Admin' ELSE 'bKash' END) AS method, pay_to AS payTo,
  trx_id AS trxId, status, created_at AS createdAt`;
// Phone number of the customer, or null for a guest.
const PHONE_COL = '(SELECT phone FROM accounts WHERE accounts.id = client_id) AS phone';

// Money back on completed orders. The owner sets it in the admin page, and 0 turns it off.
const REWARD_PERCENT = "(SELECT value FROM settings WHERE key = 'reward_percent')";
const MAX_REWARD_PERCENT = 10;

// Adds taka and leftover paisa to a wallet. Every 100 paisa becomes 1 taka.
const ADD_TO_WALLET = `ON CONFLICT (client_id) DO UPDATE SET
  balance = balance + excluded.balance + (reward_paisa + excluded.reward_paisa) / 100,
  reward_paisa = (reward_paisa + excluded.reward_paisa) % 100`;

function parseClientId(value) {
  const id = String(value ?? '').trim();
  // guest_default was one wallet shared by everybody, so it is never accepted.
  // Account ids are only ever taken from a login session, never from the browser.
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(id) || id === 'guest_default' || id.startsWith('acct_')) {
    throw new HttpError(400, 'সঠিক Client ID পাওয়া যায়নি।');
  }
  return id;
}

// Accepts Bangla digits and spaces, as customers type them.
const toDigits = (value) =>
  String(value ?? '').replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d)).replace(/\s/g, '');

function parsePayment(body, method) {
  let sender = toDigits(body.senderNumber).replace(/-/g, '').replace(/^\+?88(?=01)/, '');
  const trxId = String(body.trxId ?? '').trim().toUpperCase();
  if (!sender || !trxId) throw new HttpError(400, 'যে নম্বর থেকে টাকা পাঠিয়েছেন সেটি এবং Transaction ID দিন।');
  if (!/^[A-Z0-9]{6,20}$/.test(trxId)) throw new HttpError(400, 'সঠিক Transaction ID দিন।');
  // Rocket numbers have one digit more than a mobile number.
  const digits = method.id === 'rocket' || method.number.length === 12 ? /^01[3-9]\d{8,9}$/ : /^01[3-9]\d{8}$/;
  if (method.action === 'bank') {
    if (!/^\d{4,24}$/.test(sender)) throw new HttpError(400, 'যে অ্যাকাউন্ট থেকে টাকা পাঠিয়েছেন তার নম্বর দিন।');
  } else if (!digits.test(sender)) throw new HttpError(400, 'সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।');
  return { sender, trxId };
}

function trxError(err) {
  return isDuplicate(err, 'used_trx.trx_id')
    ? new HttpError(409, 'এই Transaction ID আগে ব্যবহার করা হয়েছে।')
    : err;
}

// ---- Customer accounts (optional) ----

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

const sessionToken = (request) => cookie(request, 'dsbd_session');

async function getAccount(request, env) {
  const token = sessionToken(request);
  if (!token) return null;
  return env.DB.prepare(
    `SELECT accounts.id, accounts.phone FROM sessions JOIN accounts ON accounts.id = sessions.account_id
     WHERE sessions.token_hash = ? AND sessions.expires_at > ? AND accounts.blocked = 0`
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
    ),
    env.DB.prepare("UPDATE accounts SET last_login = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?").bind(account.id)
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
      env.DB.prepare('DELETE FROM wallets WHERE client_id = ?').bind(guestId),
      env.DB.prepare('UPDATE notifications SET client_id = ? WHERE client_id = ?').bind(account.id, guestId)
    );
  }
  await withLedger(env, { type: 'merge', reason: 'Guest wallet moved into the account', actor: 'customer' }, statements);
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
  const { general } = await getConfig(env, ['general']);
  if (general.status !== 'open' || !general.registration) {
    throw new HttpError(503, 'এখন নতুন অ্যাকাউন্ট খোলা বন্ধ আছে।');
  }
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

  const account = await env.DB.prepare('SELECT id, phone, salt, password_hash, blocked FROM accounts WHERE phone = ?')
    .bind(phone)
    .first();
  if (!account || !(await safeEqual(await sha256(`${account.salt}:${passkey}`), account.password_hash))) {
    throw new HttpError(401, 'মোবাইল নম্বর বা পাসওয়ার্ড ভুল।');
  }
  if (account.blocked) throw new HttpError(403, 'এই অ্যাকাউন্টটি বন্ধ করা হয়েছে। WhatsApp-এ যোগাযোগ করুন।');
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
     WHERE phone = ? AND reset_hash = ? AND reset_expires > ? AND blocked = 0 RETURNING id, phone`
  )
    .bind(salt, await sha256(`${salt}:${passkey}`), phone, await sha256(text(body.code, 20).toUpperCase()), nowSeconds())
    .first();
  if (!account) throw new HttpError(400, 'রিসেট কোড ভুল অথবা মেয়াদ শেষ।');
  await env.DB.prepare('DELETE FROM sessions WHERE account_id = ?').bind(account.id).run();
  await clearAttempts();
  return startSession(request, env, account);
}

// ---- Shop ----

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

// Refuses when the owner has switched the shop, ordering or this kind of payment off.
async function requireOpen(env, paymentSwitch) {
  const { general, payment } = await getConfig(env, ['general', 'payment']);
  if (general.status !== 'open' || !general.orders) throw new HttpError(503, 'এখন অর্ডার নেওয়া বন্ধ আছে।');
  if (paymentSwitch && !payment[paymentSwitch]) throw new HttpError(503, 'এই পেমেন্ট পদ্ধতি এখন বন্ধ আছে।');
  return payment;
}

async function createOrder({ request, env }) {
  const body = await readBody(request);
  const playerId = toDigits(body.playerId);
  if (!/^\d{5,20}$/.test(playerId)) throw new HttpError(400, 'সঠিক Player ID দিন।');
  if (typeof body.paymentMethod !== 'string') throw new HttpError(400, 'সঠিক পেমেন্ট মেথড দিন।');

  // 'bKash' in the payment_method column means money sent by hand, through any of the owner's methods.
  const method = body.paymentMethod === 'Wallet' ? 'Wallet' : 'bKash';
  const settings = await requireOpen(env, method === 'Wallet' ? 'walletEnabled' : null);
  const used = method === 'Wallet' ? null : findMethod(settings, body.paymentMethod);
  // Guests can buy by sending money. The wallet needs an account.
  const clientId = method === 'Wallet' ? await requireAccount(request, env) : await getOwnerId(request, env);
  const payment = used ? parsePayment(body, used) : { sender: '', trxId: '' };
  const pkg = await env.DB.prepare(
    `SELECT id, name, ${catalog.PRICE} AS price, stock FROM packages WHERE id = ? AND ${catalog.ON_SALE}`
  )
    .bind(String(body.packageId ?? ''))
    .first();
  if (!pkg) throw new HttpError(404, 'প্যাকেজ পাওয়া যায়নি।');
  const soldOut = () => new HttpError(409, 'এই প্যাকেজটির স্টক শেষ।');
  if (pkg.stock === 0) throw soldOut();
  await limitAttempts(env, `order:${clientId}`, 40);

  // Each batch is one transaction: the order, its payment and the stock are all saved, or none is.
  for (let attempt = 1; ; attempt++) {
    const id = crypto.randomUUID();
    const code = String(10000000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 90000000));
    const insertOrder = env.DB.prepare(
      `INSERT INTO orders (id, order_code, client_id, package_id, package_name, price, player_id,
         payment_method, sender_number, trx_id, pay_method, pay_name, pay_to)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13
       WHERE (?8 = 'bKash' OR EXISTS (SELECT 1 FROM wallets WHERE client_id = ?3 AND balance >= ?6))
         AND EXISTS (SELECT 1 FROM packages WHERE id = ?4 AND (stock IS NULL OR stock > 0))`
    ).bind(id, code, clientId, pkg.id, pkg.name, pkg.price, playerId, method, payment.sender, payment.trxId,
      used?.id ?? '', used?.name ?? '', used?.number ?? '');
    const takePayment =
      method === 'bKash'
        ? env.DB.prepare(
            `INSERT INTO used_trx (trx_id, used_for, ref_id)
             SELECT ?1, 'order', ?2 WHERE EXISTS (SELECT 1 FROM orders WHERE id = ?2)`
          ).bind(payment.trxId, id)
        : env.DB.prepare(
            `UPDATE wallets SET balance = balance - ?1
             WHERE client_id = ?2 AND EXISTS (SELECT 1 FROM orders WHERE id = ?3)`
          ).bind(pkg.price, clientId, id);

    try {
      const [, , , saved] = await withLedger(env, { type: 'purchase', reason: `Order #${code}`, actor: 'customer' }, [
        insertOrder,
        takePayment,
        env.DB.prepare(
          `UPDATE packages SET stock = stock - 1
           WHERE id = ?1 AND stock IS NOT NULL AND EXISTS (SELECT 1 FROM orders WHERE id = ?2)`
        ).bind(pkg.id, id),
        env.DB.prepare(`SELECT ${ORDER_COLS} FROM orders WHERE id = ?`).bind(id)
      ]);
      if (!saved.results.length) {
        const left = await env.DB.prepare('SELECT stock FROM packages WHERE id = ?').bind(pkg.id).first();
        if (left?.stock === 0) throw soldOut();
        throw new HttpError(400, 'ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই।');
      }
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
  const settings = await requireOpen(env, 'addMoneyEnabled');
  const { minTopUp } = settings;
  const body = await readBody(request);
  const used = findMethod(settings, body.method);
  const amount = parseAmount(body.amount, minTopUp, 'সর্বনিম্ন ১০ টাকা, পূর্ণ সংখ্যায় দিন।');
  await limitAttempts(env, `topup:${clientId}`, 20);
  const { sender, trxId } = parsePayment(body, used);
  const id = crypto.randomUUID();
  try {
    const [, , saved] = await env.DB.batch([
      env.DB.prepare("INSERT INTO used_trx (trx_id, used_for, ref_id) VALUES (?, 'wallet', ?)").bind(trxId, id),
      env.DB.prepare(
        `INSERT INTO wallet_requests (id, client_id, amount, sender_number, trx_id, pay_method, pay_name, pay_to)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(id, clientId, amount, sender, trxId, used.id, used.name, used.number),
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
    env.DB.prepare(`SELECT ${catalog.PACKAGE_COLS} FROM packages ORDER BY category, price`)
  ]);
  return json({
    stats: stats.results[0],
    orders: orders.results,
    walletRequests: walletRequests.results,
    packages: packages.results
  });
}

async function setOrderStatus({ request, env, id, admin, log }) {
  const { status, releaseTrx } = await readBody(request);
  if (!ORDER_STATUSES.includes(status)) throw new HttpError(400, 'অবৈধ স্ট্যাটাস।');

  // Rejected is final. The new ref proves that this call did the rejecting, so a refund happens once.
  // The reward works the same way: paid the first time an order is completed, and taken back if that
  // order is rejected later (never below zero, when the customer has already spent it).
  const ref = crypto.randomUUID();
  const results = await withLedger(env, { type: 'order_status', reason: `Order set to ${status}`, actor: admin.username }, [
    // History and the customer's notification, written before the status changes.
    env.DB.prepare(
      `INSERT INTO order_events (order_id, from_status, to_status, admin)
       SELECT id, status, ?2, ?3 FROM orders WHERE id = ?1 AND status <> 'Rejected' AND status <> ?2`
    ).bind(id, status, admin.username),
    env.DB.prepare(
      `INSERT INTO notifications (client_id, order_code, status)
       SELECT client_id, order_code, ?2 FROM orders WHERE id = ?1 AND status <> 'Rejected' AND status <> ?2`
    ).bind(id, status),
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
    env.DB.prepare(
      `UPDATE packages SET stock = stock + 1 WHERE stock IS NOT NULL
       AND id = (SELECT package_id FROM orders WHERE id = ? AND reward_ref = ? AND status = 'Rejected')`
    ).bind(id, ref),
    env.DB.prepare(`SELECT ${ORDER_COLS} FROM orders WHERE id = ?`).bind(id)
  ]);
  const updated = results[2];
  const saved = results.at(-1);
  if (!saved.results.length) throw new HttpError(404, 'অর্ডার পাওয়া যায়নি।');
  if (!updated.meta.changes) throw new HttpError(409, 'Rejected অর্ডার আর পরিবর্তন করা যাবে না।');
  await log('order.status', saved.results[0].orderCode, status);
  return json(saved.results[0]);
}

// Changes only orders completed from now on. Rewards already paid stay as they are.
async function setRewardPercent({ request, env, log }) {
  const { percent } = await readBody(request);
  if (!Number.isInteger(percent) || percent < 0 || percent > MAX_REWARD_PERCENT) {
    throw new HttpError(400, 'রিওয়ার্ড 0 থেকে 10 এর মধ্যে পূর্ণ সংখ্যায় দিন।');
  }
  await env.DB.prepare("UPDATE settings SET value = ? WHERE key = 'reward_percent'").bind(percent).run();
  await log('settings.reward', 'reward_percent', percent);
  return json({ rewardPercent: percent });
}

async function reviewRequest({ request, env, id, admin, log }) {
  const { action } = await readBody(request);
  if (!['approve', 'reject'].includes(action)) throw new HttpError(400, 'অবৈধ অ্যাকশন।');

  const reviewRef = crypto.randomUUID();
  const [, updated, , saved] = await withLedger(env, { type: 'topup', reason: 'Add Money approved', actor: admin.username }, [
    env.DB.prepare(
      `INSERT INTO notifications (client_id, status)
       SELECT client_id, ? FROM wallet_requests WHERE id = ? AND status = 'Pending'`
    ).bind(action === 'approve' ? 'TopUpApproved' : 'TopUpRejected', id),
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
  await log(`payment.${action}`, saved.results[0].trxId, saved.results[0].amount);
  return json(saved.results[0]);
}

async function addMoney({ request, env, admin, log }) {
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

  const [wallet] = await withLedger(env, { type: 'admin_add', reason: note, actor: admin.username }, [
    env.DB.prepare(
      `INSERT INTO wallets (client_id, balance) VALUES (?, ?)
       ON CONFLICT (client_id) DO UPDATE SET balance = balance + excluded.balance RETURNING balance`
    ).bind(clientId, amount),
    env.DB.prepare(
      `INSERT INTO wallet_requests (id, client_id, amount, sender_number, trx_id, status)
       VALUES (?, ?, ?, 'ADMIN', ?, 'Completed')`
    ).bind(crypto.randomUUID(), clientId, amount, note)
  ]);
  await log('wallet.add', typed, { amount, note });
  return json({ balance: wallet.results[0].balance });
}

// Makes a one-time code. The admin must send it only to the WhatsApp of this same phone number.
async function createResetCode({ request, env, log }) {
  const phone = parsePhone((await readBody(request)).phone);
  const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789X';
  const code = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => letters[b % 32]).join('');
  const { meta } = await env.DB.prepare('UPDATE accounts SET reset_hash = ?, reset_expires = ? WHERE phone = ?')
    .bind(await sha256(code), nowSeconds() + RESET_CODE_SECONDS, phone)
    .run();
  if (!meta.changes) throw new HttpError(404, 'এই নম্বরে কোনো অ্যাকাউন্ট নেই।');
  await log('user.reset_code', phone);
  return json({ phone, code });
}

async function health({ env }) {
  await env.DB.prepare('SELECT 1').first();
  return json({ ok: true, dbConnected: true });
}

// ---- Notifications ----

async function listNotifications({ request, env }) {
  const clientId = await getOwnerId(request, env);
  const { results } = await env.DB.prepare(
    `SELECT id, order_code AS orderCode, status, message, seen, at
     FROM notifications WHERE client_id = ? ORDER BY id DESC LIMIT 20`
  )
    .bind(clientId)
    .all();
  return json(results);
}

async function seeNotifications({ request, env }) {
  const clientId = await getOwnerId(request, env);
  await env.DB.prepare('UPDATE notifications SET seen = 1 WHERE client_id = ? AND seen = 0').bind(clientId).run();
  return json({ ok: true });
}

// ---- Routing ----

const ID = '([\\w-]+)';
const route = (method, path, handler, permission) => [method, new RegExp(`^${path.replaceAll(':id', ID)}$`), handler, permission];
// Admin routes name the permission they need. 'any' is every logged-in admin.
const admin = (method, path, permission, handler) => route(method, '/api/admin' + path, handler, permission);

const ROUTES = [
  route('GET', '/api/health', health),
  route('GET', '/api/packages', catalog.listPackages),
  route('GET', '/api/orders', listOrders),
  route('POST', '/api/orders', createOrder),
  route('GET', '/api/recent-orders', recentOrders),
  route('GET', '/api/wallet', getWallet),
  route('POST', '/api/wallet/request', requestMoney),
  route('GET', '/api/account', accountInfo),
  route('POST', '/api/account/signup', signUp),
  route('POST', '/api/account/login', customerLogin),
  route('POST', '/api/account/logout', logout),
  route('POST', '/api/account/reset', resetPassword),
  route('GET', '/api/notifications', listNotifications),
  route('POST', '/api/notifications/seen', seeNotifications),
  route('POST', '/api/t', analytics.track),
  route('POST', '/api/admin/login', admins.login),

  admin('POST', '/logout', 'any', admins.logout),
  admin('GET', '/me', 'any', admins.me),
  admin('GET', '/sessions', 'any', admins.listSessions),
  admin('POST', '/sessions/end-others', 'any', admins.endSessions),
  admin('POST', '/password', 'any', admins.changePassword),
  admin('GET', '/admins', 'security', admins.listAdmins),
  admin('POST', '/admins', 'security', admins.addAdmin),
  admin('PATCH', '/admins/:id', 'security', admins.updateAdmin),
  admin('DELETE', '/admins/:id', 'security', admins.deleteAdmin),
  admin('GET', '/logs', 'security', admins.securityLog),

  admin('GET', '/dashboard', 'dashboard', manage.dashboard),
  admin('GET', '/series', 'dashboard', manage.series),
  admin('GET', '/analytics', 'analytics', analytics.report),

  admin('GET', '/overview', 'payments', overview),
  admin('GET', '/orders', 'orders.view', manage.listOrders),
  admin('GET', '/orders/:id', 'orders.view', manage.orderDetail),
  admin('POST', '/orders/:id/notes', 'orders', manage.addOrderNote),
  admin('PATCH', '/orders/:id/status', 'orders', setOrderStatus),
  admin('GET', '/payments', 'payments', manage.listPayments),
  admin('POST', '/wallet/:id/review', 'payments', reviewRequest),
  admin('POST', '/wallet/add-money', 'wallet', addMoney),
  admin('PATCH', '/reward', 'settings', setRewardPercent),

  admin('GET', '/users', 'users', manage.listUsers),
  admin('GET', '/users/:id', 'users', manage.userDetail),
  admin('POST', '/users/:id/block', 'users', manage.blockUser),
  admin('POST', '/users/:id/wallet', 'wallet', manage.adjustWallet),
  admin('POST', '/reset-code', 'users', createResetCode),

  admin('GET', '/packages', 'products', catalog.adminPackages),
  admin('POST', '/packages', 'products', catalog.addPackage),
  admin('PATCH', '/packages/:id', 'products', catalog.updatePackage),
  admin('POST', '/packages/:id/duplicate', 'products', catalog.duplicatePackage),
  admin('DELETE', '/packages/:id', 'products', catalog.deletePackage),
  admin('GET', '/categories', 'products', catalog.listCategories),
  admin('POST', '/categories', 'products', catalog.saveCategory),
  admin('PATCH', '/categories/:id', 'products', catalog.saveCategory),
  admin('DELETE', '/categories/:id', 'products', catalog.deleteCategory),

  // Which permission a settings group needs is checked in content.js.
  admin('GET', '/settings/:id', 'any', content.readSettings),
  admin('PUT', '/settings/:id', 'any', content.saveSettings),
  admin('GET', '/promos', 'content', content.listPromos),
  admin('POST', '/promos', 'content', content.savePromo),
  admin('PATCH', '/promos/:id', 'content', content.savePromo),
  admin('DELETE', '/promos/:id', 'content', content.deletePromo),
  admin('GET', '/pages', 'content', content.listPages),
  admin('POST', '/pages', 'content', content.savePage),
  admin('GET', '/pages/:id', 'content', content.readPage),
  admin('PATCH', '/pages/:id', 'content', content.savePage),
  admin('POST', '/pages/:id/action', 'content', content.pageAction),
  admin('GET', '/media', 'any', content.listMedia),
  admin('POST', '/media', 'any', content.uploadMedia),
  admin('DELETE', '/media/:id', 'content', content.deleteMedia),

  admin('GET', '/backups', 'backups', backup.listBackups),
  admin('POST', '/backups', 'backups', backup.makeBackup),
  admin('POST', '/backups/import', 'backups', backup.importBackup),
  admin('GET', '/backups/:id/download', 'backups', backup.downloadBackup),
  admin('POST', '/backups/:id/verify', 'backups', backup.checkBackup),
  admin('POST', '/backups/:id/restore', 'backups', backup.restoreBackup),
  admin('DELETE', '/backups/:id', 'backups', backup.deleteBackup)
];

async function api(request, env, url) {
  if (!env.JWT_SECRET || !env.ADMIN_USER || !env.ADMIN_PASS) {
    console.error('Missing secrets: JWT_SECRET, ADMIN_USER and ADMIN_PASS are all required');
    throw new HttpError(500, 'সার্ভার সেটআপ সম্পূর্ণ হয়নি।');
  }
  // Another website must not be able to make a visitor's browser change anything here.
  const origin = request.headers.get('Origin');
  if (request.method !== 'GET' && origin && origin !== url.origin) throw new HttpError(403, 'Forbidden');

  for (const [method, pattern, handler, permission] of ROUTES) {
    const match = request.method === method && url.pathname.match(pattern);
    if (!match) continue;
    const ctx = { request, env, url, id: match[1] };
    if (permission) {
      ctx.admin = await admins.requireAdmin(request, env);
      if (permission !== 'any') admins.need(ctx.admin, permission);
      ctx.log = (...what) => admins.logStatement(env, ctx.admin, request, ...what).run();
    }
    return handler(ctx);
  }
  return json({ error: 'Not Found' }, 404);
}

const ADMIN_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
    "font-src https://fonts.gstatic.com; img-src 'self' data: blob: https:; frame-src 'self'; frame-ancestors 'none'; " +
    "base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-cache'
};

async function handle(request, env, url) {
  const path = url.pathname;
  if (path.startsWith('/api/')) return api(request, env, url);
  if (path === '/' || path === '/index.html') return content.shopPage({ request, env, url });
  const slug = path.match(/^\/p\/([a-z0-9-]{1,60})\/?$/)?.[1];
  if (slug) return content.shopPage({ request, env, url, slug });
  const media = path.match(/^\/media\/([\w-]{1,60})$/)?.[1];
  if (media) return content.serveMedia({ env, id: media });
  if (path === '/sitemap.xml') return content.sitemap({ env, url });
  if (path === '/robots.txt') return content.robots({ env, url });

  const res = await env.ASSETS.fetch(request);
  if (!path.startsWith('/admin/') && path !== '/dsbd-secret-panel-8492') return res;
  const secured = new Response(res.body, res);
  for (const [name, value] of Object.entries(ADMIN_HEADERS)) secured.headers.set(name, value);
  return secured;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      return await handle(request, env, url);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      console.error(err);
      // Counted for the dashboard.
      ctx.waitUntil(
        env.DB.prepare(
          `INSERT INTO daily_stats (day, errors) VALUES (date('now', '+6 hours'), 1)
           ON CONFLICT (day) DO UPDATE SET errors = errors + 1`
        ).run().catch(() => {})
      );
      return json({ error: 'সার্ভারে সমস্যা হয়েছে। আবার চেষ্টা করুন।' }, 500);
    }
  },

  // Runs once a day (see "triggers" in wrangler.jsonc).
  async scheduled(event, env) {
    const now = nowSeconds();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
      env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').bind(now),
      env.DB.prepare('DELETE FROM login_attempts WHERE window_start <= ?').bind(now - 86400)
    ]);
    const { general } = await getConfig(env, ['general']);
    await analytics.forgetOld(env, general.retentionDays);
    await backup.autoBackup(env);
  }
};
