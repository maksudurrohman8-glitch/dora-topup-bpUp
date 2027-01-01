// The admin platform. Runs like api.test.mjs: against a local server only.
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

const hex = (n = 32) => Buffer.from(crypto.getRandomValues(new Uint8Array(n))).toString('hex');
const newPhone = () => '017' + String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e8).padStart(8, '0');
const newGuest = () => ({ 'x-client-id': 'test_' + crypto.randomUUID() });
const newTrx = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
const ip = () => ({ 'CF-Connecting-IP': `test-${crypto.randomUUID()}` });

async function call(method, path, body, headers = {}) {
  const raw = body instanceof Uint8Array || typeof body === 'string';
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body == null ? undefined : raw ? body : JSON.stringify(body),
    redirect: 'manual'
  });
  const type = res.headers.get('content-type') || '';
  const data = res.status === 204 ? null : type.includes('json') ? await res.json() : type.startsWith('image/') ? new Uint8Array(await res.arrayBuffer()) : await res.text();
  return { status: res.status, data, headers: res.headers, cookie: res.headers.get('set-cookie') };
}

const loginAs = async (username, password, passkey) => {
  const r = await call('POST', '/api/admin/login', { username, password, passkey }, ip());
  return { ...r, as: { Cookie: (r.cookie || '').split(';')[0] } };
};
const owner = (await loginAs(vars.ADMIN_USER, vars.ADMIN_PASS)).as;
const admin = (method, path, body, who = owner, headers = {}) =>
  call(method, '/api/admin' + path, body, { ...who, ...headers });
const ok = async (promise, status = 200) => {
  const r = await promise;
  assert.equal(r.status, status, JSON.stringify(r.data).slice(0, 300));
  return r.data;
};

async function customer() {
  const phone = newPhone();
  const r = await call('POST', '/api/account/signup', { phone, passkey: hex() }, ip());
  const as = { Cookie: r.cookie.split(';')[0] };
  const { rows } = await ok(admin('GET', `/users?q=${phone}`));
  return { phone, as, id: rows[0].id };
}
const newPackage = async (extra = {}) =>
  ok(admin('POST', '/packages', { category: 'test', name: 'P ' + hex(3), price: 100, ...extra }), 201);
const buy = (who, packageId, extra = { paymentMethod: 'bKash', senderNumber: '01700000000', trxId: newTrx() }) =>
  call('POST', '/api/orders', { packageId, playerId: '1234567', ...extra }, who);
const balance = async (c) => (await call('GET', '/api/wallet', null, c.as)).data.balance;
const settings = (key, value, extra) => admin('PUT', `/settings/${key}`, { value, ...extra });
const resetSettings = (key) => admin('PUT', `/settings/${key}`, { action: 'reset' });

after(async () => {
  for (const key of ['design', 'general', 'payment', 'support', 'seo', 'home', 'texts']) await resetSettings(key);
});

test('admin login uses a locked-down cookie, and logout ends the session', async () => {
  const r = await loginAs(vars.ADMIN_USER, vars.ADMIN_PASS);
  assert.match(r.cookie, /HttpOnly; Secure; SameSite=Strict/);
  assert.equal((await ok(admin('GET', '/me', null, r.as))).role, 'super_admin');
  await ok(admin('POST', '/logout', {}, r.as));
  assert.equal((await admin('GET', '/me', null, r.as)).status, 401);
});

test('another website cannot make changes with the admin cookie', async () => {
  const r = await admin('POST', '/packages', { category: 'test', name: 'x', price: 1 }, owner, { Origin: 'https://evil.example' });
  assert.equal(r.status, 403);
});

test('each role can do only its own work, and a disabled admin is logged out', async () => {
  const username = 'om-' + hex(4);
  const passkey = hex();
  const { id } = await ok(admin('POST', '/admins', { username, name: 'OM', role: 'order_manager', passkey }), 201);
  assert.equal((await loginAs(username, 'x', hex())).status, 401);
  const om = (await loginAs(username, 'x', passkey)).as;
  await ok(admin('GET', '/orders', null, om));
  for (const [method, path] of [['GET', '/admins'], ['GET', '/users'], ['GET', '/backups'], ['GET', '/logs']]) {
    assert.equal((await admin(method, path, null, om)).status, 403, path);
  }
  assert.equal((await admin('POST', '/packages', { category: 'test', name: 'x', price: 1 }, om)).status, 403);
  assert.equal((await admin('PUT', '/settings/payment', { value: {} }, om)).status, 403);
  assert.equal((await admin('POST', '/wallet/add-money', { clientId: 'x', amount: 1 }, om)).status, 403);
  const dash = await ok(admin('GET', '/dashboard', null, om));
  assert.equal(dash.traffic, null);
  assert.equal(dash.users, null);
  assert.equal((await admin('POST', '/admins', { username: 'x' + hex(3), role: 'super_admin', passkey }, om)).status, 403);
  await ok(admin('PATCH', `/admins/${id}`, { role: 'order_manager', active: false }));
  assert.equal((await admin('GET', '/orders', null, om)).status, 401);
  assert.equal((await loginAs(username, 'x', passkey)).status, 401);
  await ok(admin('DELETE', `/admins/${id}`));
});

test('discounts, hidden products and stock are enforced by the server', async () => {
  const p = await newPackage({ discountPrice: 80, stock: 2 });
  const listed = (await call('GET', '/api/packages?category=test')).data.find((x) => x._id === p._id);
  assert.deepEqual([listed.price, listed.regularPrice, listed.soldOut], [80, 100, false]);
  assert.equal((await admin('PATCH', `/packages/${p._id}`, { discountPrice: 100 })).status, 400);

  const results = await Promise.all(Array.from({ length: 5 }, () => buy(newGuest(), p._id)));
  assert.equal(results.filter((r) => r.status === 201).length, 2);
  assert.equal(results.filter((r) => r.status === 409).length, 3);
  const sold = results.find((r) => r.status === 201).data;
  assert.equal(sold.price, 80);
  // Rejecting puts the item back.
  await ok(admin('PATCH', `/orders/${sold._id}/status`, { status: 'Rejected' }));
  assert.equal((await buy(newGuest(), p._id)).status, 201);

  const copy = await ok(admin('POST', `/packages/${p._id}/duplicate`, {}), 201);
  assert.equal((await buy(newGuest(), copy._id)).status, 404);
  await ok(admin('DELETE', `/packages/${copy._id}`));
  await ok(admin('DELETE', `/packages/${p._id}`));
});

test('a refused order does not use up the TrxID', async () => {
  const p = await newPackage({ stock: 1 });
  const trx = { paymentMethod: 'bKash', senderNumber: '01700000000', trxId: newTrx() };
  await ok(buy(newGuest(), p._id), 201);
  assert.equal((await buy(newGuest(), p._id, trx)).status, 409);
  const other = await newPackage();
  await ok(buy(newGuest(), other._id, trx), 201);
});

test('every wallet change is in the ledger, with its reason', async () => {
  const c = await customer();
  const wallet = (body) => admin('POST', `/users/${c.id}/wallet`, body);
  assert.equal((await wallet({ direction: 'add', amount: 500 })).status, 400); // a reason is required
  await ok(wallet({ direction: 'add', amount: 500, reason: 'gift' }));
  assert.equal((await wallet({ direction: 'deduct', amount: 501, reason: 'too much' })).status, 400);
  await ok(wallet({ direction: 'deduct', amount: 100, reason: 'correction' }));
  const p = await newPackage();
  const order = await ok(buy(c.as, p._id, { paymentMethod: 'Wallet' }), 201);
  await ok(admin('PATCH', `/orders/${order._id}/status`, { status: 'Rejected' }));

  const detail = await ok(admin('GET', `/users/${c.id}`));
  assert.deepEqual(
    detail.ledger.map((l) => [l.type, l.delta, l.balanceAfter]),
    [['order_status', 100, 400], ['purchase', -100, 300], ['admin_deduct', -100, 400], ['admin_add', 500, 500]]
  );
  assert.equal(detail.ledger[3].reason, 'gift');
  assert.equal(detail.ledger[3].actor, vars.ADMIN_USER);
});

test('a blocked customer is logged out and cannot log in', async () => {
  const phone = newPhone();
  const passkey = hex();
  const signed = await call('POST', '/api/account/signup', { phone, passkey }, ip());
  const as = { Cookie: signed.cookie.split(';')[0] };
  const { rows } = await ok(admin('GET', `/users?q=${phone}`));
  assert.equal((await admin('POST', `/users/${rows[0].id}/block`, { blocked: true })).status, 400);
  await ok(admin('POST', `/users/${rows[0].id}/block`, { blocked: true, reason: 'fraud' }));
  assert.equal((await call('GET', '/api/account', null, as)).data.account, null);
  assert.equal((await call('POST', '/api/account/login', { phone, passkey }, ip())).status, 403);
  await ok(admin('POST', `/users/${rows[0].id}/block`, { blocked: false }));
  assert.equal((await call('POST', '/api/account/login', { phone, passkey }, ip())).status, 200);
});

test('order history and customer notifications follow every change', async () => {
  const guest = newGuest();
  const p = await newPackage();
  const order = await ok(buy(guest, p._id), 201);
  await ok(admin('PATCH', `/orders/${order._id}/status`, { status: 'Processing' }));
  await ok(admin('PATCH', `/orders/${order._id}/status`, { status: 'Processing' }));
  await ok(admin('POST', `/orders/${order._id}/notes`, { note: 'private' }));
  await ok(admin('POST', `/orders/${order._id}/notes`, { note: 'hello', notify: true }));
  const detail = await ok(admin('GET', `/orders/${order._id}`));
  assert.equal(detail.events.length, 3);
  const notes = (await call('GET', '/api/notifications', null, guest)).data;
  assert.deepEqual(notes.map((n) => [n.status, n.message]), [['', 'hello'], ['Processing', '']]);
  assert.equal((await call('GET', '/api/notifications', null, newGuest())).data.length, 0);
  await call('POST', '/api/notifications/seen', {}, guest);
  assert.ok((await call('GET', '/api/notifications', null, guest)).data.every((n) => n.seen));

  const search = await ok(admin('GET', `/orders?q=${order.orderCode}&status=Processing`));
  assert.equal(search.total, 1);
  assert.equal((await ok(admin('GET', `/orders?q=${order.orderCode}&status=Pending`))).total, 0);
  assert.equal((await ok(admin('GET', '/orders?from=2000-01-01&to=2000-01-02'))).total, 0);
});

test('settings are checked before they are saved', async () => {
  assert.equal((await settings('design', { brand: 'red' })).status, 400);
  assert.equal((await settings('design', { customCss: 'a{background:url(x)}' })).status, 400);
  assert.equal((await settings('design', { customCss: '</style><script>1</script>' })).status, 400);
  assert.equal((await settings('design', { logo: 'javascript:alert(1)' })).status, 400);
  assert.equal((await settings('support', { facebook: 'javascript:alert(1)' })).status, 400);
  assert.equal((await settings('payment', { bkash: '123' })).status, 400);
  assert.equal((await settings('payment', { bkash: '01811111111' })).status, 400);
  assert.equal((await settings('nothing', {})).status, 404);
});

test('a draft shows only in the admin preview until it is published', async () => {
  await ok(settings('design', { brand: '#123456', siteName: 'DRAFT NAME' }, { action: 'draft' }));
  assert.doesNotMatch((await call('GET', '/')).data, /DRAFT NAME/);
  assert.doesNotMatch((await call('GET', '/?preview=1')).data, /DRAFT NAME/);
  assert.match((await call('GET', '/?preview=1', null, owner)).data, /DRAFT NAME/);
  await ok(settings('design', { brand: '#123456', siteName: 'LIVE NAME' }));
  const page = (await call('GET', '/')).data;
  assert.match(page, /LIVE NAME/);
  assert.match(page, /--c-brand:18 52 86/);
  await ok(resetSettings('design'));
  assert.doesNotMatch((await call('GET', '/')).data, /LIVE NAME/);
});

test('owner text cannot break out of the page script', async () => {
  await ok(settings('general', { announcement: '</script><img src=x onerror=alert(1)>' }));
  const page = (await call('GET', '/')).data;
  assert.doesNotMatch(page, /<img src=x onerror/);
  await ok(resetSettings('general'));
});

test('maintenance mode closes the shop to customers but not to the admin', async () => {
  const p = await newPackage();
  await ok(settings('general', { status: 'maintenance' }));
  assert.equal((await call('GET', '/')).status, 503);
  assert.equal((await call('GET', '/', null, owner)).status, 200);
  assert.equal((await buy(newGuest(), p._id)).status, 503);
  assert.equal((await call('POST', '/api/account/signup', { phone: newPhone(), passkey: hex() }, ip())).status, 503);
  await ok(resetSettings('general'));
  await ok(settings('payment', { bkashEnabled: false }));
  assert.equal((await buy(newGuest(), p._id)).status, 503);
  await ok(resetSettings('payment'));
  await ok(buy(newGuest(), p._id), 201);
});

test('pages publish, unpublish, and appear in the sitemap', async () => {
  const slug = 'about-' + hex(3);
  const draft = [{ type: 'heading', title: 'Secret Heading' }];
  const { id } = await ok(admin('POST', '/pages', { slug, title: 'About', draft, seoDescription: 'about us page' }));
  assert.equal((await call('GET', `/p/${slug}`)).status, 404);
  await ok(admin('POST', `/pages/${id}/action`, { action: 'publish' }));
  const live = await call('GET', `/p/${slug}`);
  assert.equal(live.status, 200);
  assert.match(live.data, /Secret Heading/);
  assert.match(live.data, /content="about us page"/);
  assert.match((await call('GET', '/sitemap.xml')).data, new RegExp(slug));
  await ok(admin('POST', `/pages/${id}/action`, { action: 'duplicate' }));
  assert.equal((await admin('POST', '/pages', { slug, title: 'again' })).status, 409);
  await ok(admin('POST', `/pages/${id}/action`, { action: 'unpublish' }));
  assert.equal((await call('GET', `/p/${slug}`)).status, 404);
  for (const page of await ok(admin('GET', '/pages'))) {
    if (page.slug.startsWith(slug)) await ok(admin('POST', `/pages/${page.id}/action`, { action: 'delete' }));
  }
});

test('banners respect their switch and dates', async () => {
  const title = 'Offer ' + hex(4);
  const { id } = await ok(admin('POST', '/promos', { kind: 'notice', title }));
  assert.match((await call('GET', '/')).data, new RegExp(title));
  await ok(admin('PATCH', `/promos/${id}`, { kind: 'notice', title, endsAt: '2000-01-01T00:00' }));
  assert.doesNotMatch((await call('GET', '/')).data, new RegExp(title));
  await ok(admin('DELETE', `/promos/${id}`));
});

const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpMIQAAAABJRU5ErkJggg==', 'base64'));

test('only real images are accepted and served', async () => {
  const upload = (data) => admin('POST', '/media?name=a.png', data, owner, { 'Content-Type': 'image/png' });
  assert.equal((await upload('<svg onload=alert(1)>')).status, 400);
  const m = await ok(upload(png), 201);
  const served = await call('GET', m.url);
  assert.equal(served.headers.get('content-type'), 'image/png');
  assert.deepEqual(served.data, png);
  await ok(admin('DELETE', `/media/${m.id}`));
});

test('a refresh adds a page view, not a visitor', async () => {
  const count = async () => ok(admin('GET', '/analytics?range=today'));
  const before = await count();
  const v = hex(16);
  const hit = (s, extra) =>
    call('POST', '/api/t', { v, s, p: '/', t: 'view', ...extra }, { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) Mobile Chrome/130' });
  const s = hex(16);
  await ok(hit(s, { r: 'https://facebook.com/x' }));
  await ok(hit(s));
  await ok(hit(hex(16))); // a second visit by the same person
  assert.equal((await hit(s, { t: 'ping' })).status, 204);
  const after_ = await count();
  assert.equal(after_.unique - before.unique, 1);
  assert.equal(after_.views - before.views, 3);
  assert.equal(after_.visits - before.visits, 2);
  assert.ok(after_.live >= 1);
  assert.ok(after_.devices.some((d) => d.name === 'Mobile'));
  assert.ok(after_.referrers.some((d) => d.name === 'facebook.com'));
  const bot = await call('POST', '/api/t', { v: hex(16), s: hex(16), p: '/', t: 'view' }, { 'User-Agent': 'Googlebot' });
  assert.equal(bot.status, 204);
  assert.equal((await count()).unique, after_.unique);
});

test('dashboard and charts return real numbers', async () => {
  const d = await ok(admin('GET', '/dashboard'));
  assert.ok(d.orders.total > 0 && d.users > 0 && d.traffic.pageViews > 0);
  for (const group of ['day', 'week', 'month', 'year']) {
    const rows = await ok(admin('GET', `/series?group=${group}`));
    assert.ok(rows.some((r) => r.orders > 0 && r.views > 0), group);
  }
});

test('a backup restores content, and never changes balances', async () => {
  const p = await newPackage();
  const c = await customer();
  await ok(admin('POST', `/users/${c.id}/wallet`, { direction: 'add', amount: 50, reason: 'before' }));
  const media = await ok(admin('POST', '/media?name=b.png', png, owner, { 'Content-Type': 'image/png' }), 201);
  const { id } = await ok(admin('POST', '/backups', { scope: 'full' }), 201);
  const made = (await ok(admin('GET', '/backups'))).find((b) => b.id === id);
  assert.equal(made.verified, 1);
  assert.ok(made.manifest.packages > 0 && made.manifest.accounts > 0);

  // Change things, then restore.
  await ok(admin('PATCH', `/packages/${p._id}`, { price: 999 }));
  await ok(admin('DELETE', `/media/${media.id}`));
  await ok(admin('POST', `/users/${c.id}/wallet`, { direction: 'add', amount: 25, reason: 'after' }));
  assert.equal((await admin('POST', `/backups/${id}/restore`, { mode: 'content' })).status, 400);
  await ok(admin('POST', `/backups/${id}/restore`, { mode: 'content', confirm: 'RESTORE' }));
  const restored = (await call('GET', '/api/packages?category=test')).data.find((x) => x._id === p._id);
  assert.equal(restored.price, 100);
  assert.deepEqual((await call('GET', media.url)).data, png);
  await ok(admin('POST', `/backups/${id}/restore`, { mode: 'recover', confirm: 'RESTORE' }));
  assert.equal(await balance(c), 75);

  // Download, then bring the file back in.
  const file = await ok(admin('GET', `/backups/${id}/download`));
  assert.equal(file.scope, 'full');
  const copy = await ok(admin('POST', '/backups/import', { step: 'start', scope: file.scope }), 201);
  const seq = {};
  for (const chunk of file.chunks) {
    seq[chunk.table] = (seq[chunk.table] ?? -1) + 1;
    await ok(admin('POST', '/backups/import', { step: 'piece', id: copy.id, seq: seq[chunk.table], ...chunk }));
  }
  const imported = await ok(admin('POST', '/backups/import', { step: 'finish', id: copy.id }));
  assert.deepEqual(imported.rows, made.manifest);
  for (const b of await ok(admin('GET', '/backups'))) await ok(admin('DELETE', `/backups/${b.id}`));
  await ok(admin('DELETE', `/media/${media.id}`));
});

test('the daily timer makes an automatic backup', async () => {
  assert.equal((await call('GET', '/__scheduled?cron=0+20+*+*+*')).status, 200);
  const list = await ok(admin('GET', '/backups'));
  assert.ok(list.some((b) => b.kind === 'auto' && b.verified));
  for (const b of list) await ok(admin('DELETE', `/backups/${b.id}`));
});

const nagad = (number) => [
  { id: 'bkash', name: 'bKash', number: '01767952819', action: 'send', color: '#e2136e', enabled: true },
  { id: 'nagad', name: 'Nagad', number, action: 'send', color: '#d9531e', enabled: true }
];

test('a new payment method needs its number typed twice, and then customers can use it', async () => {
  await ok(resetSettings('payment'));
  const p = await newPackage();
  const pay = (paymentMethod, extra = {}) => ({ paymentMethod, senderNumber: '01700000000', trxId: newTrx(), ...extra });
  assert.equal((await buy(newGuest(), p._id, pay('nagad'))).status, 503, 'Nagad starts switched off');
  assert.equal((await buy(newGuest(), p._id, pay('paypal'))).status, 400);

  const methods = nagad('01811111111');
  assert.equal((await settings('payment', { methods })).status, 400);
  assert.equal((await settings('payment', { methods }, { confirm: { nagad: '01899999999' } })).status, 400);
  await ok(settings('payment', { methods }, { confirm: { nagad: '01811111111' } }));

  const order = await ok(buy(newGuest(), p._id, pay('nagad')), 201);
  assert.equal(order.paymentMethod, 'Nagad');
  assert.equal(order.payTo, '01811111111');
  assert.equal((await ok(buy(newGuest(), p._id, pay('bKash')), 201)).paymentMethod, 'bKash');
  const page = (await call('GET', '/')).data;
  assert.match(page, /"number":"01811111111"/);

  // The same TrxID cannot be used again through another method.
  const trxId = newTrx();
  await ok(buy(newGuest(), p._id, pay('nagad', { trxId })), 201);
  assert.equal((await buy(newGuest(), p._id, pay('bKash', { trxId }))).status, 409);

  const c = await customer();
  const top = await ok(call('POST', '/api/wallet/request', { amount: 50, method: 'nagad', senderNumber: '01700000000', trxId: newTrx() }, c.as), 201);
  assert.equal(top.method, 'Nagad');
  await ok(resetSettings('payment'));
});

test('a switched-off method stays off the shop page, and bad entries are refused', async () => {
  const off = nagad('01822222222');
  off[1].enabled = false;
  await ok(settings('payment', { methods: off }, { confirm: { nagad: '01822222222' } }));
  assert.doesNotMatch((await call('GET', '/')).data, /01822222222/);
  assert.equal((await settings('payment', { methods: nagad('') })).status, 400, 'on without a number');
  assert.equal((await settings('payment', { methods: [...nagad('01822222222'), nagad('01822222222')[1]] })).status, 400, 'same id twice');
  await ok(resetSettings('payment'));
});

test('a bank account takes any account number as the sender', async () => {
  const p = await newPackage();
  const bank = { id: 'bank', name: 'City Bank', number: '1234567890123', action: 'bank', color: '#075985', enabled: true };
  await ok(settings('payment', { methods: [bank] }, { confirm: { bank: '1234567890123' } }));
  await ok(buy(newGuest(), p._id, { paymentMethod: 'bank', senderNumber: '998877665544', trxId: newTrx() }), 201);
  assert.equal((await buy(newGuest(), p._id)).status, 400, 'bKash was removed from the list');
  await ok(resetSettings('payment'));
});
