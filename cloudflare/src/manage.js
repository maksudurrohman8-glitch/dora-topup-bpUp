// Admin screens for the dashboard, orders, payments and customers.
import {
  HttpError, json, text, readBody, paging, likeTerm, localTime, addDays, nowSeconds, withLedger, parseAmount
} from './lib.js';
import { getConfig } from './config.js';
import { can } from './admin-auth.js';

export const LIVE_SECONDS = 150; // a visitor counts as live this long after the last sign of life

const PHONE = '(SELECT phone FROM accounts WHERE accounts.id = client_id) AS phone';
const ORDER = `id AS _id, order_code AS orderCode, client_id AS clientId, package_name AS packageName, price,
  player_id AS playerId, COALESCE(NULLIF(pay_name, ''), payment_method) AS paymentMethod,
  payment_method = 'Wallet' AS fromWallet, pay_to AS payTo, sender_number AS senderNumber, trx_id AS trxId, status,
  reward_paisa AS rewardPaisa, created_at AS createdAt, ${PHONE}`;
const REQUEST = `id AS _id, client_id AS clientId, amount, sender_number AS senderNumber, trx_id AS trxId, status,
  COALESCE(NULLIF(pay_name, ''), CASE WHEN sender_number = 'ADMIN' THEN 'Admin' ELSE 'bKash' END) AS method, pay_to AS payTo,
  created_at AS createdAt, ${PHONE}`;

export async function dashboard({ env, admin }) {
  const { general } = await getConfig(env, ['general']);
  const { day, modifier } = localTime(general.timezone);
  const [traffic, live, orders, money, users, recentOrders, recentUsers, activity] = await env.DB.batch([
    env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM visitors) AS uniqueVisitors,
         COALESCE(SUM(visits), 0) AS totalVisitors, COALESCE(SUM(page_views), 0) AS pageViews,
         COALESCE(SUM(CASE WHEN day = ?1 THEN visitors END), 0) AS today,
         COALESCE(SUM(CASE WHEN day = ?2 THEN visitors END), 0) AS yesterday,
         COALESCE(SUM(CASE WHEN day > ?3 THEN load_ms END) / NULLIF(SUM(CASE WHEN day > ?3 THEN load_count END), 0), 0) AS avgLoadMs,
         COALESCE(SUM(CASE WHEN day > ?3 THEN errors END), 0) AS errors7d
       FROM daily_stats`
    ).bind(day, addDays(day, -1), addDays(day, -7)),
    env.DB.prepare('SELECT COUNT(DISTINCT visitor_id) AS live FROM visits WHERE last_seen > ?').bind(
      nowSeconds() - LIVE_SECONDS
    ),
    env.DB.prepare(
      `SELECT COUNT(*) AS total,
         COUNT(CASE WHEN status = 'Pending' THEN 1 END) AS pending,
         COUNT(CASE WHEN status = 'Processing' THEN 1 END) AS processing,
         COUNT(CASE WHEN status = 'Completed' THEN 1 END) AS completed,
         COUNT(CASE WHEN status = 'Rejected' THEN 1 END) AS rejected,
         COALESCE(SUM(CASE WHEN status = 'Completed' THEN price END), 0) AS sales,
         COALESCE(SUM(CASE WHEN status = 'Completed' AND date(created_at, ?2) = ?1 THEN price END), 0) AS salesToday,
         COALESCE(SUM(CASE WHEN status <> 'Rejected' THEN reward_paisa END), 0) AS rewardsPaisa,
         COUNT(CASE WHEN status = 'Pending' AND payment_method = 'bKash' THEN 1 END) AS bkashPending,
         COUNT(CASE WHEN status = 'Completed' AND payment_method = 'bKash' THEN 1 END) AS bkashDone
       FROM orders`
    ).bind(day, modifier),
    env.DB.prepare(
      `SELECT (SELECT COALESCE(SUM(balance), 0) FROM wallets) AS walletBalance,
         COUNT(CASE WHEN status = 'Pending' THEN 1 END) AS topUpPending,
         COUNT(CASE WHEN status = 'Completed' THEN 1 END) AS topUpDone,
         COALESCE(SUM(CASE WHEN status = 'Completed' AND sender_number <> 'ADMIN' THEN amount END), 0) AS topUpTotal
       FROM wallet_requests`
    ),
    env.DB.prepare('SELECT COUNT(*) AS total FROM accounts'),
    env.DB.prepare(`SELECT ${ORDER} FROM orders ORDER BY created_at DESC LIMIT 8`),
    env.DB.prepare('SELECT id, phone, created_at AS createdAt FROM accounts ORDER BY created_at DESC LIMIT 6'),
    env.DB.prepare('SELECT admin, action, target, at FROM admin_logs ORDER BY id DESC LIMIT 8')
  ]);
  const o = orders.results[0];
  const m = money.results[0];
  // Each part is sent only to an admin who may see it.
  return json({
    traffic: can(admin, 'analytics') ? { ...traffic.results[0], live: live.results[0].live } : null,
    orders: can(admin, 'orders.view') ? o : null,
    money: can(admin, 'payments')
      ? {
          walletBalance: m.walletBalance,
          pendingPayments: m.topUpPending + o.bkashPending,
          completedPayments: m.topUpDone + o.bkashDone,
          topUpTotal: m.topUpTotal
        }
      : null,
    users: can(admin, 'users') ? users.results[0].total : null,
    recentOrders: can(admin, 'orders.view') ? recentOrders.results : [],
    recentUsers: can(admin, 'users') ? recentUsers.results : [],
    activity: can(admin, 'security') ? activity.results : []
  });
}

// Numbers for the charts, grouped by day, week, month or year in the shop's time zone.
export async function series({ env, url, admin }) {
  const { general } = await getConfig(env, ['general']);
  const { day, modifier } = localTime(general.timezone);
  const [format, days] = {
    day: ['%Y-%m-%d', 30],
    week: ['%Y-W%W', 84],
    month: ['%Y-%m', 365],
    year: ['%Y', 1830]
  }[url.searchParams.get('group')] || ['%Y-%m-%d', 30];
  const from = addDays(day, 1 - days);
  const [traffic, uniques, sales] = await env.DB.batch([
    env.DB.prepare(
      `SELECT strftime('${format}', day) AS period, SUM(page_views) AS views, SUM(visits) AS visits
       FROM daily_stats WHERE day >= ? GROUP BY period`
    ).bind(from),
    env.DB.prepare(
      `SELECT strftime('${format}', day) AS period, COUNT(DISTINCT visitor_id) AS visitors
       FROM daily_visitors WHERE day >= ? GROUP BY period`
    ).bind(from),
    env.DB.prepare(
      `SELECT strftime('${format}', created_at, ?2) AS period, COUNT(*) AS orders,
         COALESCE(SUM(CASE WHEN status = 'Completed' THEN price END), 0) AS sales
       FROM orders WHERE date(created_at, ?2) >= ?1 GROUP BY period`
    ).bind(from, modifier)
  ]);
  // One row for every period, including the empty ones.
  const periods = await env.DB.prepare(
    `WITH RECURSIVE d(day) AS (SELECT ?1 UNION ALL SELECT date(day, '+1 day') FROM d WHERE day < ?2)
     SELECT DISTINCT strftime('${format}', day) AS period FROM d`
  )
    .bind(from, day)
    .all();
  const rows = new Map(periods.results.map((p) => [p.period, { period: p.period }]));
  const merge = (result, keys) => {
    for (const row of result.results) {
      const target = rows.get(row.period);
      if (target) for (const key of keys) target[key] = row[key];
    }
  };
  if (can(admin, 'analytics')) {
    merge(traffic, ['views', 'visits']);
    merge(uniques, ['visitors']);
  }
  if (can(admin, 'orders.view')) merge(sales, ['orders', 'sales']);
  return json([...rows.values()]);
}

// ---- Orders and payments ----

function filters(url, columns) {
  const q = text(url.searchParams.get('q'));
  const status = text(url.searchParams.get('status'));
  const from = text(url.searchParams.get('from'), 10);
  const to = text(url.searchParams.get('to'), 10);
  const client = text(url.searchParams.get('client'));
  const search = columns.map((c) => `${c} LIKE ?1 ESCAPE '\\'`).join(' OR ');
  return {
    where: `(?2 = '' OR status = ?2) AND (?3 = '' OR date(created_at, ?6) >= ?3) AND (?4 = '' OR date(created_at, ?6) <= ?4)
      AND (?5 = '' OR client_id = ?5 OR client_id IN (SELECT id FROM accounts WHERE phone = ?5))
      AND (?1 = '%%' OR ${search} OR client_id IN (SELECT id FROM accounts WHERE phone LIKE ?1 ESCAPE '\\'))`,
    values: [likeTerm(q), status, from, to, client]
  };
}

async function filteredList({ env, url }, table, cols, columns) {
  const { general } = await getConfig(env, ['general']);
  const { modifier } = localTime(general.timezone);
  const { size, offset } = paging(url, 1000);
  const f = filters(url, columns);
  const [rows, count] = await env.DB.batch([
    env.DB.prepare(`SELECT ${cols} FROM ${table} WHERE ${f.where} ORDER BY created_at DESC LIMIT ?7 OFFSET ?8`).bind(
      ...f.values, modifier, size, offset
    ),
    env.DB.prepare(
      `SELECT COUNT(*) AS total, COALESCE(SUM(${table === 'orders' ? 'price' : 'amount'}), 0) AS amount
       FROM ${table} WHERE ${f.where}`
    ).bind(...f.values, modifier)
  ]);
  return json({ rows: rows.results, ...count.results[0] });
}

export const listOrders = (ctx) =>
  filteredList(ctx, 'orders', ORDER, ['order_code', 'player_id', 'trx_id', 'sender_number', 'package_name', 'pay_name']);
export const listPayments = (ctx) => filteredList(ctx, 'wallet_requests', REQUEST, ['trx_id', 'sender_number', 'pay_name']);

export async function orderDetail({ env, id }) {
  const [order, events] = await env.DB.batch([
    env.DB.prepare(`SELECT ${ORDER} FROM orders WHERE id = ?`).bind(id),
    env.DB.prepare(
      'SELECT from_status AS fromStatus, to_status AS toStatus, note, admin, at FROM order_events WHERE order_id = ? ORDER BY id'
    ).bind(id)
  ]);
  if (!order.results.length) throw new HttpError(404, 'অর্ডার পাওয়া যায়নি।');
  return json({ order: order.results[0], events: events.results });
}

// A private note for the admins, or a message that the customer sees.
export async function addOrderNote({ request, env, id, admin, log }) {
  const body = await readBody(request);
  const note = text(body.note, 500);
  if (!note) throw new HttpError(400, 'নোট লিখুন।');
  const order = await env.DB.prepare('SELECT client_id, order_code FROM orders WHERE id = ?').bind(id).first();
  if (!order) throw new HttpError(404, 'অর্ডার পাওয়া যায়নি।');
  const statements = [
    env.DB.prepare('INSERT INTO order_events (order_id, note, admin) VALUES (?, ?, ?)').bind(
      id, (body.notify ? '[কাস্টমারকে পাঠানো] ' : '') + note, admin.username
    )
  ];
  if (body.notify) {
    statements.push(
      env.DB.prepare('INSERT INTO notifications (client_id, order_code, message) VALUES (?, ?, ?)').bind(
        order.client_id, order.order_code, note
      )
    );
  }
  await env.DB.batch(statements);
  await log('order.note', order.order_code);
  return json({ ok: true });
}

// ---- Customers ----

export async function listUsers({ env, url }) {
  const { size, offset } = paging(url);
  const q = likeTerm(text(url.searchParams.get('q')));
  const [rows, count] = await env.DB.batch([
    env.DB.prepare(
      `SELECT a.id, a.phone, a.blocked, a.created_at AS createdAt, a.last_login AS lastLogin,
         COALESCE(w.balance, 0) AS balance,
         (SELECT COUNT(*) FROM orders o WHERE o.client_id = a.id) AS orders,
         (SELECT COALESCE(SUM(price), 0) FROM orders o WHERE o.client_id = a.id AND o.status = 'Completed') AS spent
       FROM accounts a LEFT JOIN wallets w ON w.client_id = a.id
       WHERE a.phone LIKE ?1 ESCAPE '\\' ORDER BY a.created_at DESC LIMIT ?2 OFFSET ?3`
    ).bind(q, size, offset),
    env.DB.prepare("SELECT COUNT(*) AS total FROM accounts WHERE phone LIKE ? ESCAPE '\\'").bind(q)
  ]);
  return json({ rows: rows.results, total: count.results[0].total });
}

export async function userDetail({ env, id, admin }) {
  const [user, wallet, orders, requests, ledger] = await env.DB.batch([
    env.DB.prepare(
      `SELECT id, phone, blocked, block_reason AS blockReason, created_at AS createdAt, last_login AS lastLogin,
         (SELECT COUNT(*) FROM sessions WHERE account_id = accounts.id AND expires_at > ?2) AS devices
       FROM accounts WHERE id = ?1`
    ).bind(id, nowSeconds()),
    env.DB.prepare('SELECT balance, reward_paisa AS rewardPaisa FROM wallets WHERE client_id = ?').bind(id),
    env.DB.prepare(`SELECT ${ORDER} FROM orders WHERE client_id = ? ORDER BY created_at DESC LIMIT 50`).bind(id),
    env.DB.prepare(`SELECT ${REQUEST} FROM wallet_requests WHERE client_id = ? ORDER BY created_at DESC LIMIT 50`).bind(id),
    env.DB.prepare(
      `SELECT delta, balance_after AS balanceAfter, type, reason, actor, at
       FROM wallet_ledger WHERE client_id = ? ORDER BY id DESC LIMIT 100`
    ).bind(id)
  ]);
  if (!user.results.length) throw new HttpError(404, 'ইউজার পাওয়া যায়নি।');
  return json({
    user: user.results[0],
    wallet: wallet.results[0] || { balance: 0, rewardPaisa: 0 },
    orders: can(admin, 'orders.view') ? orders.results : [],
    requests: requests.results,
    ledger: ledger.results
  });
}

export async function blockUser({ request, env, id, log }) {
  const body = await readBody(request);
  const blocked = body.blocked === true;
  const reason = text(body.reason, 200);
  if (blocked && !reason) throw new HttpError(400, 'ব্লক করার কারণ লিখুন।');
  const statements = [
    env.DB.prepare('UPDATE accounts SET blocked = ?, block_reason = ? WHERE id = ? RETURNING phone').bind(
      blocked ? 1 : 0, blocked ? reason : '', id
    )
  ];
  if (blocked) statements.push(env.DB.prepare('DELETE FROM sessions WHERE account_id = ?').bind(id));
  const [row] = await env.DB.batch(statements);
  if (!row.results.length) throw new HttpError(404, 'ইউজার পাওয়া যায়নি।');
  await log(blocked ? 'user.block' : 'user.unblock', row.results[0].phone, reason);
  return json({ blocked });
}

// Adds or takes wallet money. The reason and the admin are kept in the ledger.
export async function adjustWallet({ request, env, id, admin, log }) {
  const body = await readBody(request);
  const reason = text(body.reason, 200);
  if (!reason) throw new HttpError(400, 'কারণ লিখুন।');
  if (!['add', 'deduct'].includes(body.direction)) throw new HttpError(400, 'অবৈধ অ্যাকশন।');
  const amount = parseAmount(body.amount, 1, 'সঠিক টাকার পরিমাণ পূর্ণ সংখ্যায় দিন।');
  const user = await env.DB.prepare('SELECT phone FROM accounts WHERE id = ?').bind(id).first();
  if (!user) throw new HttpError(404, 'ইউজার পাওয়া যায়নি।');

  const change =
    body.direction === 'add'
      ? env.DB.prepare(
          `INSERT INTO wallets (client_id, balance) VALUES (?, ?)
           ON CONFLICT (client_id) DO UPDATE SET balance = balance + excluded.balance RETURNING balance`
        ).bind(id, amount)
      : env.DB.prepare(
          'UPDATE wallets SET balance = balance - ?2 WHERE client_id = ?1 AND balance >= ?2 RETURNING balance'
        ).bind(id, amount);
  const [result] = await withLedger(
    env,
    { type: body.direction === 'add' ? 'admin_add' : 'admin_deduct', reason, actor: admin.username },
    [change]
  );
  if (!result.results.length) throw new HttpError(400, 'ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই।');
  await log(`wallet.${body.direction}`, user.phone, { amount, reason });
  return json({ balance: result.results[0].balance });
}
