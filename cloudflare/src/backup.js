// Backups are made and restored inside the database, so they cost the Worker almost no time.
// A copy that survives the loss of the database is the downloaded file.
import { HttpError, json, text, readBody, localTime } from './lib.js';
import { getConfig } from './config.js';

// Columns per table. "big" tables have large rows, so fewer go into one piece.
const TABLES = {
  site_config: { cols: 'key value draft updated_at updated_by', size: 4 },
  settings: { cols: 'key value' },
  categories: { cols: 'id title badge badge_en icon background sort active' },
  packages: { cols: 'id category name price created_at description image label discount_price stock featured active sort' },
  pages: { cols: 'id slug title title_en draft published seo_title seo_description og_image noindex updated_at', size: 4 },
  promos: { cols: 'id kind title title_en body body_en image image_mobile link button button_en active sort starts_at ends_at', size: 40 },
  media: { cols: 'id name mime size data created_at created_by', size: 1, blob: 'data' },
  accounts: { cols: 'id phone salt password_hash reset_hash reset_expires created_at blocked block_reason last_login' },
  wallets: { cols: 'client_id balance reward_paisa' },
  orders: { cols: 'id order_code client_id package_id package_name price player_id payment_method sender_number trx_id status refund_ref created_at reward_paisa reward_ref pay_method pay_name pay_to' },
  wallet_requests: { cols: 'id client_id amount sender_number trx_id status review_ref created_at pay_method pay_name pay_to' },
  used_trx: { cols: 'trx_id used_for ref_id' },
  order_events: { cols: 'id order_id from_status to_status note admin at' },
  wallet_ledger: { cols: 'id client_id delta balance_after paisa_after type reason actor at' },
  admin_logs: { cols: 'id admin action target detail ip at' }
};

const CONTENT = ['site_config', 'settings', 'categories', 'packages', 'pages', 'promos', 'media'];
export const SCOPES = {
  full: Object.keys(TABLES),
  settings: ['site_config', 'settings', 'pages', 'promos', 'media'],
  products: ['categories', 'packages'],
  users: ['accounts', 'wallets', 'wallet_ledger'],
  orders: ['orders', 'wallet_requests', 'used_trx', 'order_events']
};
// Rows of these tables are only ever added back, never changed or removed. Wallets are left out
// on purpose: putting back an old balance, or a guest wallet that has since moved, creates money.
const RECOVER = ['accounts', 'orders', 'wallet_requests', 'used_trx', 'order_events'];

const columns = (table) => TABLES[table].cols.split(' ');

export async function createBackup(env, scope, kind, by) {
  const tables = SCOPES[scope];
  if (!tables) throw new HttpError(400, 'সঠিক ব্যাকআপ ধরন দিন।');
  const id = crypto.randomUUID();
  const statements = tables.map((table) => {
    const { size = 200, blob } = TABLES[table];
    const fields = columns(table).map((c) => `'${c}', ${c === blob ? `hex(${c})` : c}`).join(', ');
    return env.DB.prepare(
      `INSERT INTO backup_chunks (backup_id, tbl, seq, data)
       SELECT ?1, '${table}', n / ${size}, json_group_array(json_object(${fields}))
       FROM (SELECT *, row_number() OVER () - 1 AS n FROM ${table}) GROUP BY n / ${size}`
    ).bind(id);
  });
  statements.push(
    env.DB.prepare('INSERT INTO backups (id, kind, scope, created_by) VALUES (?, ?, ?, ?)').bind(id, kind, scope, by)
  );
  await env.DB.batch(statements);
  await verify(env, id);
  return id;
}

// Counts what is really stored in the backup, and checks that every piece can be read.
async function verify(env, id) {
  const backup = await env.DB.prepare('SELECT scope, manifest FROM backups WHERE id = ?').bind(id).first();
  if (!backup) throw new HttpError(404, 'ব্যাকআপ পাওয়া যায়নি।');
  const { results } = await env.DB.prepare(
    `SELECT tbl, SUM(json_array_length(data)) AS rows, SUM(length(data)) AS size, MIN(json_valid(data)) AS ok
     FROM backup_chunks WHERE backup_id = ? GROUP BY tbl`
  )
    .bind(id)
    .all();
  const found = Object.fromEntries(SCOPES[backup.scope].map((t) => [t, 0]));
  for (const row of results) found[row.tbl] = row.rows;
  const expected = JSON.parse(backup.manifest);
  const first = !Object.keys(expected).length;
  const ok = results.every((r) => r.ok) && (first || Object.entries(expected).every(([t, n]) => found[t] === n));
  await env.DB.prepare('UPDATE backups SET manifest = ?, size = ?, verified = ? WHERE id = ?')
    .bind(first ? JSON.stringify(found) : backup.manifest, results.reduce((s, r) => s + r.size, 0), ok ? 1 : 0, id)
    .run();
  return { ok, rows: found };
}

export async function listBackups({ env }) {
  const { results } = await env.DB.prepare(
    `SELECT id, kind, scope, manifest, size, verified, created_at AS createdAt, created_by AS createdBy
     FROM backups ORDER BY created_at DESC LIMIT 100`
  ).all();
  return json(results.map((b) => ({ ...b, manifest: JSON.parse(b.manifest) })));
}

export async function makeBackup({ request, env, admin, log }) {
  const { scope } = await readBody(request);
  const id = await createBackup(env, scope, 'manual', admin.username);
  await log('backup.create', scope);
  return json({ id }, 201);
}

export async function checkBackup({ env, id }) {
  return json(await verify(env, id));
}

export async function deleteBackup({ env, id, log }) {
  const [row] = await env.DB.batch([
    env.DB.prepare('DELETE FROM backups WHERE id = ? RETURNING scope, created_at').bind(id),
    env.DB.prepare('DELETE FROM backup_chunks WHERE backup_id = ?').bind(id)
  ]);
  if (!row.results.length) throw new HttpError(404, 'ব্যাকআপ পাওয়া যায়নি।');
  await log('backup.delete', row.results[0].created_at);
  return json({ ok: true });
}

// The file is sent piece by piece, as {"scope":..., "chunks":[{"table":..., "rows":[...]}]}.
export async function downloadBackup({ env, id, log }) {
  const backup = await env.DB.prepare('SELECT scope, created_at FROM backups WHERE id = ?').bind(id).first();
  if (!backup) throw new HttpError(404, 'ব্যাকআপ পাওয়া যায়নি।');
  const { results } = await env.DB.prepare('SELECT tbl, seq FROM backup_chunks WHERE backup_id = ? ORDER BY tbl, seq')
    .bind(id)
    .all();
  await log('backup.download', backup.created_at);
  const encoder = new TextEncoder();
  let i = -1;
  const stream = new ReadableStream({
    async pull(controller) {
      const send = (value) => controller.enqueue(encoder.encode(value));
      if (i < 0) {
        send(`{"shop":"dsbd","scope":"${backup.scope}","createdAt":"${backup.created_at}","chunks":[`);
        i = 0;
        return;
      }
      if (i >= results.length) {
        send(']}');
        return controller.close();
      }
      const { tbl, seq } = results[i];
      const row = await env.DB.prepare('SELECT data FROM backup_chunks WHERE backup_id = ? AND tbl = ? AND seq = ?')
        .bind(id, tbl, seq)
        .first();
      send(`${i ? ',' : ''}{"table":"${tbl}","rows":${row.data}}`);
      i++;
    }
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="dsbd-${backup.scope}-${backup.created_at.slice(0, 10)}.json"`,
      'Cache-Control': 'no-store'
    }
  });
}

// A downloaded file comes back one piece per request: start, pieces, then finish.
export async function importBackup({ request, env, admin, log }) {
  const body = await readBody(request);
  if (body.step === 'start') {
    if (!SCOPES[body.scope]) throw new HttpError(400, 'সঠিক ব্যাকআপ ফাইল দিন।');
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO backups (id, kind, scope, created_by) VALUES (?, 'imported', ?, ?)")
      .bind(id, body.scope, admin.username)
      .run();
    return json({ id }, 201);
  }
  const backup = await env.DB.prepare("SELECT scope, verified FROM backups WHERE id = ? AND kind = 'imported'")
    .bind(text(body.id))
    .first();
  if (!backup || backup.verified) throw new HttpError(404, 'ব্যাকআপ পাওয়া যায়নি।');
  if (body.step === 'finish') {
    const result = await verify(env, body.id);
    await log('backup.import', backup.scope);
    return json(result);
  }
  if (!SCOPES[backup.scope].includes(body.table) || !Array.isArray(body.rows) || !Number.isInteger(body.seq)) {
    throw new HttpError(400, 'সঠিক ব্যাকআপ ফাইল দিন।');
  }
  await env.DB.prepare('INSERT INTO backup_chunks (backup_id, tbl, seq, data) VALUES (?, ?, ?, ?)')
    .bind(body.id, body.table, body.seq, JSON.stringify(body.rows))
    .run();
  return json({ ok: true });
}

// mode "content" replaces settings, pages, banners, images and products with the saved ones.
// mode "recover" only adds back customers and orders that are missing.
export async function restoreBackup({ request, env, id, admin, log }) {
  const { mode, confirm } = await readBody(request);
  if (!['content', 'recover'].includes(mode)) throw new HttpError(400, 'অবৈধ অ্যাকশন।');
  if (confirm !== 'RESTORE') throw new HttpError(400, 'নিশ্চিত করতে RESTORE লিখুন।');
  const check = await verify(env, id);
  if (!check.ok) throw new HttpError(409, 'ব্যাকআপ যাচাইয়ে ব্যর্থ, তাই রিস্টোর করা হয়নি।');
  const tables = (mode === 'content' ? CONTENT : RECOVER).filter((t) => t in check.rows);
  if (!tables.length) throw new HttpError(400, 'এই ব্যাকআপে রিস্টোর করার মতো তথ্য নেই।');

  // The present data is saved first, so this restore can be undone.
  const safety = await createBackup(env, 'full', 'pre-restore', admin.username);

  const statements = [];
  for (const table of tables) {
    const { blob } = TABLES[table];
    const cols = columns(table);
    const values = cols.map((c) => {
      const value = `json_extract(j.value, '$.${c}')`;
      return c === blob ? `unhex(${value})` : value;
    });
    if (mode === 'content') statements.push(env.DB.prepare(`DELETE FROM ${table}`));
    statements.push(
      env.DB.prepare(
        `INSERT ${mode === 'recover' ? 'OR IGNORE ' : ''}INTO ${table} (${cols})
         SELECT ${values} FROM backup_chunks b, json_each(b.data) j WHERE b.backup_id = ? AND b.tbl = '${table}'`
      ).bind(id)
    );
  }
  await env.DB.batch(statements);
  await log(`backup.restore.${mode}`, id, { safety });
  return json({ ok: true, safety });
}

// Runs from the daily timer. Keeps the newest 7 automatic backups.
export async function autoBackup(env) {
  const { general } = await getConfig(env, ['general']);
  const weekday = new Date(localTime(general.timezone).day).getUTCDay();
  if (general.autoBackup === 'off' || (general.autoBackup === 'weekly' && weekday !== 5)) return;
  await createBackup(env, 'full', 'auto', 'system');
  const old = "SELECT id FROM backups WHERE kind = 'auto' ORDER BY created_at DESC LIMIT -1 OFFSET 7";
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM backup_chunks WHERE backup_id IN (${old})`),
    env.DB.prepare(`DELETE FROM backups WHERE id IN (${old})`)
  ]);
}
