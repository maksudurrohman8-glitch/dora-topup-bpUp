// Admin login, sessions, roles and logs.
import {
  HttpError, json, text, readBody, safeEqual, sha256, randomHex, nowSeconds, clientIp, cookie,
  limitAttempts, isDuplicate, paging
} from './lib.js';

export const SESSION_SECONDS = 12 * 60 * 60;
const MAX_LOGIN_ATTEMPTS = 5;

export const PERMISSIONS = [
  'dashboard', 'analytics', 'orders', 'orders.view', 'payments', 'wallet', 'users', 'products',
  'content', 'settings', 'backups', 'security'
];
export const ROLES = {
  super_admin: PERMISSIONS,
  manager: ['dashboard', 'analytics', 'orders', 'payments', 'wallet', 'users', 'products', 'content'],
  order_manager: ['dashboard', 'orders', 'payments'],
  support_manager: ['dashboard', 'orders.view', 'users']
};

export const can = (admin, permission) =>
  admin.permissions.includes(permission) || admin.permissions.includes(permission.replace('.view', ''));

export function need(admin, permission) {
  if (!can(admin, permission)) throw new HttpError(403, 'এই কাজের অনুমতি আপনার নেই।');
}

const permissionsOf = (role, custom) => {
  if (role === 'super_admin') return PERMISSIONS;
  let list = null;
  try {
    list = JSON.parse(custom);
  } catch {
    // No custom list.
  }
  return Array.isArray(list) ? list : ROLES[role] || [];
};

const sessionCookie = (token, maxAge) =>
  `dsbd_admin=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;

const tokenOf = (request) =>
  cookie(request, 'dsbd_admin') || (request.headers.get('Authorization') || '').replace(/^Bearer /, '');

// Returns the logged-in admin, or null.
export async function findAdmin(request, env) {
  const token = tokenOf(request);
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const row = await env.DB.prepare(
    `SELECT s.admin_id AS id, a.username, a.name, a.role, a.permissions, a.active
     FROM admin_sessions s LEFT JOIN admins a ON a.id = s.admin_id
     WHERE s.token_hash = ? AND s.expires_at > ?`
  )
    .bind(await sha256(token), nowSeconds())
    .first();
  if (!row) return null;
  if (row.id === 'owner') {
    return { id: 'owner', username: env.ADMIN_USER, name: 'Owner', role: 'super_admin', permissions: PERMISSIONS };
  }
  if (!row.active) return null;
  return { ...row, permissions: permissionsOf(row.role, row.permissions) };
}

export async function requireAdmin(request, env) {
  const admin = await findAdmin(request, env);
  if (!admin) throw new HttpError(401, 'Unauthorized');
  return admin;
}

export const logStatement = (env, admin, request, action, target = '', detail = '') =>
  env.DB.prepare('INSERT INTO admin_logs (admin, action, target, detail, ip) VALUES (?, ?, ?, ?, ?)').bind(
    admin.username,
    action,
    text(target, 100),
    text(typeof detail === 'string' ? detail : JSON.stringify(detail), 500),
    clientIp(request)
  );

export async function login({ request, env }) {
  const body = await readBody(request);
  const ip = clientIp(request);
  await limitAttempts(env, ip, MAX_LOGIN_ATTEMPTS);

  const username = text(body.username, 60);
  let adminId = null;
  const userOk = await safeEqual(username, env.ADMIN_USER);
  const passOk = await safeEqual(String(body.password ?? ''), env.ADMIN_PASS);
  if (userOk) {
    if (passOk) adminId = 'owner';
  } else {
    // Other admins: the browser sends a slow hash of the password (see public/admin/core.js).
    const row = await env.DB.prepare('SELECT id, salt, password_hash FROM admins WHERE username = ? AND active = 1')
      .bind(username.toLowerCase())
      .first();
    const hash = await sha256(`${row?.salt}:${String(body.passkey ?? '')}`);
    if (row && (await safeEqual(hash, row.password_hash))) adminId = row.id;
  }

  const agent = text(request.headers.get('User-Agent'), 150);
  const history = env.DB.prepare('INSERT INTO login_history (username, ok, ip, agent) VALUES (?, ?, ?, ?)').bind(
    username,
    adminId ? 1 : 0,
    ip,
    agent
  );
  if (!adminId) {
    await history.run();
    throw new HttpError(401, 'ভুল ইউজারনেম বা পাসওয়ার্ড!');
  }

  const token = randomHex(32);
  await env.DB.batch([
    history,
    env.DB.prepare('DELETE FROM login_attempts WHERE ip = ?').bind(ip),
    env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').bind(nowSeconds()),
    env.DB.prepare(
      'INSERT INTO admin_sessions (token_hash, admin_id, ip, agent, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(await sha256(token), adminId, ip, agent, nowSeconds(), nowSeconds() + SESSION_SECONDS),
    env.DB.prepare("UPDATE admins SET last_login = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?").bind(adminId)
  ]);
  return json({ token }, 200, { 'Set-Cookie': sessionCookie(token, SESSION_SECONDS) });
}

export async function logout({ request, env }) {
  await env.DB.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(await sha256(tokenOf(request))).run();
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', 0) });
}

export const me = ({ admin }) =>
  json({ username: admin.username, name: admin.name, role: admin.role, permissions: admin.permissions, owner: admin.id === 'owner' });

// ---- Own sessions and password ----

export async function listSessions({ request, env, admin }) {
  const current = await sha256(tokenOf(request));
  const { results } = await env.DB.prepare(
    `SELECT token_hash AS id, ip, agent, created_at AS createdAt, expires_at AS expiresAt
     FROM admin_sessions WHERE admin_id = ? AND expires_at > ? ORDER BY created_at DESC`
  )
    .bind(admin.id, nowSeconds())
    .all();
  return json(results.map((s) => ({ ...s, id: s.id.slice(0, 16), current: s.id === current })));
}

export async function endSessions({ request, env, admin, log }) {
  // Every other device of this admin is logged out.
  await env.DB.prepare('DELETE FROM admin_sessions WHERE admin_id = ? AND token_hash <> ?')
    .bind(admin.id, await sha256(tokenOf(request)))
    .run();
  await log('sessions.end_others');
  return json({ ok: true });
}

function parsePasskey(value) {
  if (!/^[0-9a-f]{64}$/.test(String(value ?? ''))) throw new HttpError(400, 'সঠিক পাসওয়ার্ড দিন।');
  return value;
}

async function hashed(passkey) {
  const salt = randomHex(16);
  return [salt, await sha256(`${salt}:${passkey}`)];
}

export async function changePassword({ request, env, admin, log }) {
  if (admin.id === 'owner') {
    throw new HttpError(400, 'Owner-এর পাসওয়ার্ড Cloudflare-এর ADMIN_PASS secret থেকে বদলাতে হয়।');
  }
  const body = await readBody(request);
  const row = await env.DB.prepare('SELECT salt, password_hash FROM admins WHERE id = ?').bind(admin.id).first();
  await limitAttempts(env, `adminpass:${admin.id}`, 10);
  if (!(await safeEqual(await sha256(`${row.salt}:${parsePasskey(body.current)}`), row.password_hash))) {
    throw new HttpError(400, 'বর্তমান পাসওয়ার্ড ভুল।');
  }
  const [salt, hash] = await hashed(parsePasskey(body.passkey));
  await env.DB.batch([
    env.DB.prepare('UPDATE admins SET salt = ?, password_hash = ? WHERE id = ?').bind(salt, hash, admin.id),
    env.DB.prepare('DELETE FROM admin_sessions WHERE admin_id = ? AND token_hash <> ?').bind(
      admin.id,
      await sha256(tokenOf(request))
    )
  ]);
  await log('password.change');
  return json({ ok: true });
}

// ---- Admin accounts (super admins only) ----

function needSuper(admin) {
  if (admin.role !== 'super_admin') throw new HttpError(403, 'শুধু Super Admin অ্যাডমিন অ্যাকাউন্ট পরিচালনা করতে পারেন।');
}

function parseRole(body) {
  if (!ROLES[body.role]) throw new HttpError(400, 'সঠিক Role দিন।');
  const custom = body.permissions;
  if (custom == null) return [body.role, null];
  if (!Array.isArray(custom) || custom.some((p) => !PERMISSIONS.includes(p) || p === 'security')) {
    throw new HttpError(400, 'সঠিক Permission দিন।');
  }
  return [body.role, JSON.stringify(custom)];
}

export async function listAdmins({ env, admin }) {
  needSuper(admin);
  const { results } = await env.DB.prepare(
    `SELECT id, username, name, role, permissions, active, created_at AS createdAt, last_login AS lastLogin
     FROM admins ORDER BY created_at`
  ).all();
  return json({
    admins: results.map((a) => ({ ...a, permissions: a.permissions && JSON.parse(a.permissions) })),
    roles: ROLES,
    permissions: PERMISSIONS.filter((p) => p !== 'security'),
    owner: env.ADMIN_USER
  });
}

export async function addAdmin({ request, env, admin, log }) {
  needSuper(admin);
  const body = await readBody(request);
  const username = text(body.username, 40).toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(username) || username === String(env.ADMIN_USER).toLowerCase()) {
    throw new HttpError(400, 'অন্য একটি ইউজারনেম দিন (৩-৪০টি অক্ষর: a-z, 0-9, . _ -)।');
  }
  const [role, permissions] = parseRole(body);
  const [salt, hash] = await hashed(parsePasskey(body.passkey));
  const id = crypto.randomUUID();
  try {
    await env.DB.prepare(
      'INSERT INTO admins (id, username, name, role, permissions, salt, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
      .bind(id, username, text(body.name, 60), role, permissions, salt, hash)
      .run();
  } catch (err) {
    if (isDuplicate(err, 'admins.username')) throw new HttpError(409, 'এই ইউজারনেম আগে থেকেই আছে।');
    throw err;
  }
  await log('admin.create', username, role);
  return json({ id }, 201);
}

export async function updateAdmin({ request, env, admin, id, log }) {
  needSuper(admin);
  const body = await readBody(request);
  if (id === admin.id) throw new HttpError(400, 'নিজের অ্যাকাউন্ট এখান থেকে বদলানো যাবে না।');
  const row = await env.DB.prepare('SELECT username FROM admins WHERE id = ?').bind(id).first();
  if (!row) throw new HttpError(404, 'অ্যাডমিন পাওয়া যায়নি।');
  const [role, permissions] = parseRole(body);
  const active = body.active === false ? 0 : 1;
  const statements = [
    env.DB.prepare('UPDATE admins SET name = ?, role = ?, permissions = ?, active = ? WHERE id = ?').bind(
      text(body.name, 60), role, permissions, active, id
    )
  ];
  if (body.passkey) {
    const [salt, hash] = await hashed(parsePasskey(body.passkey));
    statements.push(env.DB.prepare('UPDATE admins SET salt = ?, password_hash = ? WHERE id = ?').bind(salt, hash, id));
  }
  // A new password or a disabled account logs that admin out everywhere.
  if (body.passkey || !active) {
    statements.push(env.DB.prepare('DELETE FROM admin_sessions WHERE admin_id = ?').bind(id));
  }
  await env.DB.batch(statements);
  await log('admin.update', row.username, { role, active, newPassword: Boolean(body.passkey) });
  return json({ ok: true });
}

export async function deleteAdmin({ env, admin, id, log }) {
  needSuper(admin);
  if (id === admin.id) throw new HttpError(400, 'নিজেকে মুছতে পারবেন না।');
  const row = await env.DB.prepare('DELETE FROM admins WHERE id = ? RETURNING username').bind(id).first();
  if (!row) throw new HttpError(404, 'অ্যাডমিন পাওয়া যায়নি।');
  await env.DB.prepare('DELETE FROM admin_sessions WHERE admin_id = ?').bind(id).run();
  await log('admin.delete', row.username);
  return json({ ok: true });
}

export async function securityLog({ env, url }) {
  const { size, offset } = paging(url);
  const logins = url.searchParams.get('kind') === 'logins';
  const table = logins ? 'login_history' : 'admin_logs';
  const [rows, count] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM ${table} ORDER BY id DESC LIMIT ? OFFSET ?`).bind(size, offset),
    env.DB.prepare(`SELECT COUNT(*) AS total FROM ${table}`)
  ]);
  return json({ rows: rows.results, total: count.results[0].total });
}
