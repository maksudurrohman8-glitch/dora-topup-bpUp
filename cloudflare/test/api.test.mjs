// Runs against a local server only: `npm run db:local`, `npm run dev`, then `npm test`.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const BASE = `http://127.0.0.1:${process.env.PORT || 8787}`;
const vars = Object.fromEntries(
  readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)])
);

const randomIp = () => `test-${crypto.randomUUID()}`;
const newKey = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex');
const newPhone = () => '017' + String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e8).padStart(8, '0');
const newGuest = () => ({ 'x-client-id': 'test_' + crypto.randomUUID() });
// Signs up or logs in, and returns the reply plus the headers of the logged-in customer.
async function auth(path, body, headers = {}) {
  const r = await call('POST', '/api/account/' + path, body, { 'CF-Connecting-IP': randomIp(), ...headers });
  return { ...r, as: { Cookie: (r.cookie || '').split(';')[0] } };
}
const newClient = async () => (await auth('signup', { phone: newPhone(), passkey: newKey() })).as;
const newTrx = () => crypto.randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase();

async function call(method, path, body, headers = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body && JSON.stringify(body)
  });
  return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie') };
}
const as = (client) => client;
const login = (password, ip) =>
  call('POST', '/api/admin/login', { username: vars.ADMIN_USER, password }, ip ? { 'CF-Connecting-IP': ip } : {});

const token = (await login(vars.ADMIN_PASS)).data.token;
const admin = (method, path, body) => call(method, '/api/admin' + path, body, { Authorization: `Bearer ${token}` });
const balance = async (client) => (await call('GET', '/api/wallet', null, as(client))).data.balance;
const pkg = (await call('GET', '/api/packages?category=uid')).data[0];

async function fund(client, amount) {
  const req = await call('POST', '/api/wallet/request', { amount, senderNumber: '01700000000', trxId: newTrx() }, as(client));
  assert.equal(req.status, 201);
  assert.equal((await admin('POST', `/wallet/${req.data._id}/review`, { action: 'approve' })).status, 200);
  return req.data._id;
}
const order = (client, extra) =>
  call('POST', '/api/orders', { packageId: pkg._id, playerId: '1234567', paymentMethod: 'Wallet', ...extra }, as(client));
const bkash = (trxId) => ({ paymentMethod: 'bKash', senderNumber: '01700000000', trxId });

test('default packages load, cheapest first', () => {
  assert.equal(pkg.price, 22);
});

test('wallet order charges once; rejecting refunds exactly once and is final', async () => {
  const c = await newClient();
  await fund(c, 100);
  const o = await order(c);
  assert.equal(o.status, 201);
  assert.equal(await balance(c), 100 - pkg.price);
  const reject = () => admin('PATCH', `/orders/${o.data._id}/status`, { status: 'Rejected' });
  const codes = (await Promise.all([reject(), reject(), reject()])).map((r) => r.status).sort();
  assert.deepEqual(codes, [200, 409, 409]);
  assert.equal(await balance(c), 100);
  assert.equal((await admin('PATCH', `/orders/${o.data._id}/status`, { status: 'Pending' })).status, 409);
});

test('parallel orders cannot overspend, and refused orders are not saved', async () => {
  const c = await newClient();
  await fund(c, pkg.price * 2);
  const codes = (await Promise.all(Array.from({ length: 6 }, () => order(c)))).map((r) => r.status);
  assert.equal(codes.filter((s) => s === 201).length, 2);
  assert.equal(codes.filter((s) => s === 400).length, 4);
  assert.equal(await balance(c), 0);
  assert.equal((await call('GET', '/api/orders', null, as(c))).data.length, 2);
});

test('approving a top-up twice pays once; rejecting pays nothing', async () => {
  const c = await newClient();
  const id = await fund(c, 50);
  assert.equal((await admin('POST', `/wallet/${id}/review`, { action: 'approve' })).status, 404);
  const other = await call('POST', '/api/wallet/request', { amount: 70, senderNumber: '01700000000', trxId: newTrx() }, as(c));
  await admin('POST', `/wallet/${other.data._id}/review`, { action: 'reject' });
  assert.equal(await balance(c), 50);
});

test('a TrxID works once across orders and top-ups, in any letter case', async () => {
  const c = await newClient();
  const trx = newTrx() + 'A';
  assert.equal((await order(c, bkash(trx))).status, 201);
  assert.equal((await order(newGuest(), bkash(trx.toLowerCase()))).status, 409);
  const topUp = await call('POST', '/api/wallet/request', { amount: 50, senderNumber: '01700000000', trxId: trx }, as(c));
  assert.equal(topUp.status, 409);
  // The refused order must have been rolled back.
  assert.equal((await call('GET', '/api/orders', null, as(c))).data.length, 1);
});

test('a bKash order needs a real mobile number and a numeric Player ID', async () => {
  const buy = (extra) => order(newGuest(), { ...bkash(newTrx()), ...extra });
  for (const senderNumber of ['abc', '017', '01200000000']) assert.equal((await buy({ senderNumber })).status, 400);
  assert.equal((await buy({ playerId: 'abcde' })).status, 400);
  const ok = await buy({ senderNumber: '+880 1700-000000', playerId: '১২৩৪৫৬৭' });
  assert.equal(ok.status, 201);
  assert.equal(ok.data.senderNumber, '01700000000');
  assert.equal(ok.data.playerId, '1234567');
});

test('a rejected TrxID stays locked unless the owner releases it', async () => {
  const reject = (id, extra) => admin('PATCH', `/orders/${id}/status`, { status: 'Rejected', ...extra });
  const buy = (trxId) => order(newGuest(), bkash(trxId));

  const locked = newTrx() + 'L';
  const first = await buy(locked);
  await reject(first.data._id);
  assert.equal((await buy(locked)).status, 409);
  // It cannot be released later: a rejected order is final.
  assert.equal((await reject(first.data._id, { releaseTrx: true })).status, 409);
  assert.equal((await buy(locked)).status, 409);

  const released = newTrx() + 'R';
  const second = await buy(released);
  assert.equal((await reject(second.data._id, { releaseTrx: true })).status, 200);
  assert.equal((await buy(released)).status, 201);
  assert.equal((await buy(released)).status, 409);
});

test('rejecting a bKash order does not credit the wallet', async () => {
  const c = await newClient();
  const o = await order(c, bkash(newTrx()));
  assert.equal((await admin('PATCH', `/orders/${o.data._id}/status`, { status: 'Rejected' })).status, 200);
  assert.equal(await balance(c), 0);
});

test('recent orders show accepted orders only, without private details', async () => {
  const c = await newClient();
  const player = String(Date.now());
  const feed = async () => (await call('GET', '/api/recent-orders')).data;
  const mine = async () => (await feed()).filter((o) => o.createdAt === o1.data.createdAt);
  const o1 = await order(c, { ...bkash(newTrx()), playerId: player });
  const set = (status) => admin('PATCH', `/orders/${o1.data._id}/status`, { status });
  assert.equal((await mine()).length, 0);
  await set('Completed');
  assert.deepEqual(await mine(), [
    {
      playerId: player.slice(0, 4) + '****',
      packageName: pkg.name,
      price: pkg.price,
      status: 'Completed',
      createdAt: o1.data.createdAt
    }
  ]);
  assert.ok((await feed()).length <= 5);
  await set('Rejected');
  assert.equal((await mine()).length, 0);
});

test('missing or shared client IDs are refused', async () => {
  assert.equal((await call('GET', '/api/wallet')).status, 400);
  assert.equal((await call('GET', '/api/wallet', null, { 'x-client-id': 'guest_default' })).status, 400);
  assert.equal((await admin('POST', '/wallet/add-money', { amount: 50 })).status, 400);
  assert.equal((await admin('POST', '/wallet/add-money', { clientId: 'nobody_12345', amount: 50 })).status, 404);
});

test('admin can add money to a known customer', async () => {
  const phone = newPhone();
  const { as: c } = await auth('signup', { phone, passkey: newKey() });
  await fund(c, 10);
  assert.equal((await admin('POST', '/wallet/add-money', { clientId: phone, amount: 40 })).data.balance, 50);
  assert.equal((await admin('POST', '/wallet/add-money', { clientId: newPhone(), amount: 40 })).status, 404);
});

test('bad amounts, packages and players are refused', async () => {
  const c = await newClient();
  for (const amount of [-50, 0, 9, 10.5, 'abc', 1e12]) {
    const r = await call('POST', '/api/wallet/request', { amount, senderNumber: '01700000000', trxId: newTrx() }, as(c));
    assert.equal(r.status, 400, String(amount));
  }
  assert.equal((await order(c, { packageId: 'nope' })).status, 404);
  assert.equal((await order(c, { playerId: '12' })).status, 400);
});

test('admin can add, reprice and delete a package', async () => {
  const p = await admin('POST', '/packages', { category: 'test', name: 'T', price: 5 });
  assert.equal(p.status, 201);
  assert.equal((await admin('PATCH', `/packages/${p.data._id}`, { price: 7 })).data.price, 7);
  assert.equal((await admin('DELETE', `/packages/${p.data._id}`)).status, 200);
});

test('admin routes need a valid token', async () => {
  const [payload, sig] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ role: 'admin', exp: 9999999999 })).toString('base64url');
  for (const t of ['', 'x', 'x.y', `${forged}.${sig}`, `${payload}.`]) {
    const r = await call('GET', '/api/admin/overview', null, { Authorization: `Bearer ${t}` });
    assert.equal(r.status, 401, t);
  }
  assert.equal((await admin('GET', '/overview')).status, 200);
});

const setReward = (percent) => admin('PATCH', '/reward', { percent });
const startPercent = (await admin('GET', '/overview')).data.stats.rewardPercent;
after(() => setReward(startPercent));

test('the owner sets the reward percent, and 0 pays nothing', async () => {
  for (const bad of [-1, 11, 1.5, '1', null, undefined]) assert.equal((await setReward(bad)).status, 400);
  assert.equal((await call('PATCH', '/api/admin/reward', { percent: 5 })).status, 401);
  assert.equal((await setReward(0)).status, 200);
  const c = await newClient();
  const late = (await order(c, bkash(newTrx()))).data;
  await setStatus(late, 'Completed');
  assert.equal((await setReward(1)).data.rewardPercent, 1);
  // Turning rewards on later must not pay for an order that is already completed.
  await setStatus(late, 'Pending');
  await setStatus(late, 'Completed');
  const w = await wallet(c);
  assert.deepEqual([w.balance, w.rewardTotalPaisa, w.rewardPercent], [0, 0, 1]);
});

const setStatus = (o, status) => admin('PATCH', `/orders/${o._id}/status`, { status });
const wallet = async (client) => (await call('GET', '/api/wallet', null, client)).data;

test('a completed order pays its reward once, and paisa add up to whole taka', async () => {
  const c = await newClient();
  await fund(c, pkg.price * 5);
  const orders = [];
  for (let i = 0; i < 5; i++) orders.push((await order(c)).data); // 5 x 22 taka = 110 paisa
  assert.equal(await balance(c), 0);
  for (const o of orders) await Promise.all([setStatus(o, 'Completed'), setStatus(o, 'Completed')]);
  await setStatus(orders[0], 'Pending');
  await setStatus(orders[0], 'Completed');
  const w = await wallet(c);
  assert.equal(w.rewardPercent, 1);
  assert.equal(w.rewardTotalPaisa, pkg.price * 5);
  assert.equal(w.balance, 1);
});

test('only completed orders earn, and rejecting takes the reward back once', async () => {
  const c = await newClient();
  const big = (await call('GET', '/api/packages')).data.find((p) => p.price >= 300);
  await fund(c, big.price);
  const o = (await order(c, { packageId: big._id })).data;
  await setStatus(o, 'Processing');
  assert.equal(await balance(c), 0);
  await setStatus(o, 'Completed');
  assert.equal(await balance(c), Math.floor(big.price / 100));
  const codes = (await Promise.all([setStatus(o, 'Rejected'), setStatus(o, 'Rejected')])).map((r) => r.status).sort();
  assert.deepEqual(codes, [200, 409]);
  const w = await wallet(c);
  assert.equal(w.balance, big.price); // the full refund, and no reward
  assert.equal(w.rewardTotalPaisa, 0);
});

test('taking back a spent reward stops at zero', async () => {
  const c = await newClient();
  const big = (await call('GET', '/api/packages')).data.find((p) => p.price >= 700);
  const paid = (await order(c, { packageId: big._id, ...bkash(newTrx()) })).data;
  await setStatus(paid, 'Completed');
  await fund(c, pkg.price - Math.floor(big.price / 100));
  assert.equal((await order(c)).status, 201);
  assert.equal(await balance(c), 0);
  assert.equal((await setStatus(paid, 'Rejected')).status, 200);
  assert.equal(await balance(c), 0);
});

test('a guest keeps rewards, with their paisa, after signing up', async () => {
  const guest = newGuest();
  const packs = (await call('GET', '/api/packages')).data;
  const p = packs.find((x) => x.price % 100 >= 50);
  for (let i = 0; i < 2; i++) {
    const o = (await order(guest, { packageId: p._id, ...bkash(newTrx()) })).data;
    await setStatus(o, 'Completed');
    if (i === 0) {
      const me = await auth('signup', { phone: newPhone(), passkey: newKey() }, guest);
      assert.equal(await balance(me.as), Math.floor(p.price / 100));
      Object.assign(guest, me.as);
    }
  }
  assert.equal(await balance(guest), Math.floor((p.price * 2) / 100));
});

test('login locks after five wrong passwords', async () => {
  const ip = `test-${crypto.randomUUID()}`;
  for (let i = 0; i < 5; i++) assert.equal((await login('wrong', ip)).status, 401);
  assert.equal((await login('wrong', ip)).status, 429);
  assert.equal((await login(vars.ADMIN_PASS, ip)).status, 429);
});

test('guests can buy with bKash but not use the wallet', async () => {
  const g = newGuest();
  assert.equal((await order(g, bkash(newTrx()))).status, 201);
  assert.equal((await call('GET', '/api/orders', null, g)).data.length, 1);
  assert.equal((await order(g)).status, 401);
  const topUp = await call('POST', '/api/wallet/request', { amount: 50, senderNumber: '01700000000', trxId: newTrx() }, g);
  assert.equal(topUp.status, 401);
});

test('sign up, log in on another device, and log out', async () => {
  const [phone, passkey] = [newPhone(), newKey()];
  const first = await auth('signup', { phone, passkey });
  assert.equal(first.status, 200);
  assert.match(first.cookie, /HttpOnly; Secure; SameSite=Lax/);
  assert.equal((await auth('signup', { phone, passkey: newKey() })).status, 409);
  assert.equal((await auth('login', { phone, passkey: newKey() })).status, 401);
  assert.equal((await auth('login', { phone: newPhone(), passkey })).status, 401);
  await fund(first.as, 60);
  const second = await auth('login', { phone, passkey });
  assert.equal(await balance(second.as), 60);
  assert.equal((await call('GET', '/api/account', null, second.as)).data.account.phone, phone);
  await call('POST', '/api/account/logout', null, second.as);
  assert.equal((await call('GET', '/api/account', null, second.as)).data.account, null);
  assert.equal((await call('GET', '/api/account', null, first.as)).data.account.phone, phone);
});

test('guest orders and money move into the account exactly once', async () => {
  const g = newGuest();
  const o = await order(g, bkash(newTrx()));
  await admin('POST', '/wallet/add-money', { clientId: g['x-client-id'], amount: 80 });
  assert.equal(await balance(g), 80);
  const [phone, passkey] = [newPhone(), newKey()];
  const a = await auth('signup', { phone, passkey }, g);
  assert.equal(await balance(a.as), 80);
  assert.equal((await call('GET', '/api/orders', null, a.as)).data[0]._id, o.data._id);
  assert.equal(await balance(g), 0);
  await Promise.all([auth('login', { phone, passkey }, g), auth('login', { phone, passkey }, g)]);
  assert.equal(await balance(a.as), 80);
  const other = await auth('signup', { phone: newPhone(), passkey: newKey() }, g);
  assert.equal(await balance(other.as), 0);
});

test('nobody can open an account by its id or a made-up session', async () => {
  const c = await newClient();
  const o = await order(c, bkash(newTrx()));
  const id = o.data.clientId;
  assert.match(id, /^acct_/);
  assert.equal((await call('GET', '/api/wallet', null, { 'x-client-id': id })).status, 400);
  assert.equal((await call('GET', '/api/wallet', null, { Cookie: `dsbd_session=${newKey()}` })).status, 400);
  // Logging in while claiming another account's id must not take its orders.
  const thief = await auth('signup', { phone: newPhone(), passkey: newKey() }, { 'x-client-id': id });
  assert.equal((await call('GET', '/api/orders', null, thief.as)).data.length, 0);
  assert.equal((await call('GET', '/api/orders', null, c)).data.length, 1);
});

test('a reset code works once, and logs out other devices', async () => {
  const [phone, oldKey, key] = [newPhone(), newKey(), newKey()];
  const old = await auth('signup', { phone, passkey: oldKey });
  assert.equal((await call('POST', '/api/admin/reset-code', { phone })).status, 401);
  const { code } = (await admin('POST', '/reset-code', { phone })).data;
  assert.equal((await auth('reset', { phone, passkey: key, code: 'WRONG123' })).status, 400);
  assert.equal((await auth('reset', { phone: newPhone(), passkey: key, code })).status, 400);
  assert.equal((await auth('reset', { phone, passkey: key, code: code.toLowerCase() })).status, 200);
  assert.equal((await auth('reset', { phone, passkey: newKey(), code })).status, 400);
  assert.equal((await call('GET', '/api/account', null, old.as)).data.account, null);
  assert.equal((await auth('login', { phone, passkey: oldKey })).status, 401);
  assert.equal((await auth('login', { phone, passkey: key })).status, 200);
});

test('customer login locks after ten wrong passwords from one place', async () => {
  const [phone, passkey, ip] = [newPhone(), newKey(), { 'CF-Connecting-IP': randomIp() }];
  await auth('signup', { phone, passkey });
  for (let i = 0; i < 10; i++) assert.equal((await auth('login', { phone, passkey: newKey() }, ip)).status, 401);
  assert.equal((await auth('login', { phone, passkey }, ip)).status, 429);
  // The real customer, somewhere else, is not locked out.
  assert.equal((await auth('login', { phone, passkey })).status, 200);
});
