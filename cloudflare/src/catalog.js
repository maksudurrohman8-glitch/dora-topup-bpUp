// Products (packages) and their categories.
import { HttpError, json, text, readBody, parseAmount, isDuplicate, paging, likeTerm } from './lib.js';
import { cleanSection } from './config.js';

// The price a customer pays. The discount price wins when there is one.
export const PRICE = 'COALESCE(discount_price, price)';
export const PACKAGE_COLS = 'id AS _id, category, name, price, created_at AS createdAt';
const ADMIN_COLS = `id AS _id, category, name, price, discount_price AS discountPrice, stock, description,
  image, label, featured, active, sort, created_at AS createdAt`;
// A package can be bought when it, and its category, are switched on.
export const ON_SALE = 'active = 1 AND category NOT IN (SELECT id FROM categories WHERE active = 0)';

export async function listPackages({ env, url }) {
  const category = url.searchParams.get('category');
  const { results } = await env.DB.prepare(
    `SELECT id AS _id, category, name, ${PRICE} AS price, price AS regularPrice, stock, description, image, label,
       featured, created_at AS createdAt
     FROM packages WHERE (?1 IS NULL OR category = ?1) AND ${ON_SALE}
     ORDER BY sort, featured DESC, ${PRICE}, created_at`
  )
    .bind(category)
    .all();
  // Customers only need to know that something is sold out, not how many are left.
  return json(results.map(({ stock, ...p }) => ({ ...p, soldOut: stock === 0 })));
}

export async function adminPackages({ env, url }) {
  const { size, offset } = paging(url, 500);
  const q = text(url.searchParams.get('q'));
  const category = text(url.searchParams.get('category'));
  const where = `(?1 = '' OR name LIKE ?2 ESCAPE '\\') AND (?3 = '' OR category = ?3)`;
  const [rows, count] = await env.DB.batch([
    env.DB.prepare(
      `SELECT ${ADMIN_COLS} FROM packages WHERE ${where} ORDER BY category, sort, price LIMIT ?4 OFFSET ?5`
    ).bind(q, likeTerm(q), category, size, offset),
    env.DB.prepare(`SELECT COUNT(*) AS total FROM packages WHERE ${where}`).bind(q, likeTerm(q), category)
  ]);
  return json({ rows: rows.results, total: count.results[0].total });
}

const image = (value) => cleanSection('design', { logo: String(value ?? '') }).logo;
const optionalInt = (value, min, message) =>
  value === null || value === '' ? null : parseAmount(value, min, message);

// Reads only the fields that were sent, as [column, value] pairs.
function packageFields(body) {
  const fields = [];
  const add = (key, column, read) => {
    if (body[key] !== undefined) fields.push([column, read(body[key])]);
  };
  const required = (value) => {
    const out = text(value);
    if (!out) throw new HttpError(400, 'ক্যাটাগরি, নাম ও সঠিক দাম দিন।');
    return out;
  };
  add('category', 'category', required);
  add('name', 'name', required);
  add('price', 'price', (v) => parseAmount(v, 1, 'সঠিক দাম পূর্ণ সংখ্যায় দিন।'));
  add('discountPrice', 'discount_price', (v) => optionalInt(v, 1, 'সঠিক ডিসকাউন্ট দাম দিন।'));
  add('stock', 'stock', (v) => optionalInt(v, 0, 'সঠিক স্টক সংখ্যা দিন।'));
  add('description', 'description', (v) => text(v, 500));
  add('label', 'label', (v) => text(v, 30));
  add('image', 'image', image);
  add('featured', 'featured', (v) => (v ? 1 : 0));
  add('active', 'active', (v) => (v ? 1 : 0));
  add('sort', 'sort', (v) => parseAmount(v || 0, 0, 'সঠিক ক্রম দিন।'));
  return fields;
}

function checkDiscount(row) {
  if (row.discountPrice !== null && row.discountPrice >= row.price) {
    throw new HttpError(400, 'ডিসকাউন্ট দাম আসল দামের চেয়ে কম হতে হবে।');
  }
}

export async function addPackage({ request, env, log }) {
  const body = await readBody(request);
  const fields = packageFields({ category: '', name: '', price: null, ...body });
  const value = Object.fromEntries(fields);
  checkDiscount({ price: value.price, discountPrice: value.discount_price ?? null });
  const created = await env.DB.prepare(
    `INSERT INTO packages (id, ${fields.map((f) => f[0])}) VALUES (?, ${fields.map(() => '?')}) RETURNING ${ADMIN_COLS}`
  )
    .bind(crypto.randomUUID(), ...fields.map((f) => f[1]))
    .first();
  await log('package.create', created.name, { price: created.price });
  return json(created, 201);
}

export async function updatePackage({ request, env, id, log }) {
  const fields = packageFields(await readBody(request));
  if (!fields.length) throw new HttpError(400, 'সঠিক দাম পূর্ণ সংখ্যায় দিন।');
  const before = await env.DB.prepare(`SELECT ${ADMIN_COLS} FROM packages WHERE id = ?`).bind(id).first();
  if (!before) throw new HttpError(404, 'প্যাকেজ পাওয়া যায়নি।');
  const next = Object.fromEntries(fields);
  checkDiscount({
    price: next.price ?? before.price,
    discountPrice: next.discount_price !== undefined ? next.discount_price : before.discountPrice
  });
  const updated = await env.DB.prepare(
    `UPDATE packages SET ${fields.map((f) => `${f[0]} = ?`)} WHERE id = ? RETURNING ${ADMIN_COLS}`
  )
    .bind(...fields.map((f) => f[1]), id)
    .first();
  await log('package.update', updated.name, { from: before.price, ...next });
  return json(updated);
}

export async function duplicatePackage({ env, id, log }) {
  // The copy starts switched off, so it is not sold before it is edited.
  const copy = await env.DB.prepare(
    `INSERT INTO packages (id, category, name, price, discount_price, stock, description, image, label, featured, sort, active)
     SELECT ?, category, substr(name || ' (copy)', 1, 100), price, discount_price, stock, description, image, label, featured, sort, 0
     FROM packages WHERE id = ? RETURNING ${ADMIN_COLS}`
  )
    .bind(crypto.randomUUID(), id)
    .first();
  if (!copy) throw new HttpError(404, 'প্যাকেজ পাওয়া যায়নি।');
  await log('package.duplicate', copy.name);
  return json(copy, 201);
}

export async function deletePackage({ env, id, log }) {
  const row = await env.DB.prepare('DELETE FROM packages WHERE id = ? RETURNING name').bind(id).first();
  if (!row) throw new HttpError(404, 'প্যাকেজ পাওয়া যায়নি।');
  await log('package.delete', row.name);
  return json({ ok: true });
}

export const categoryRows = (env, all) =>
  env.DB.prepare(
    `SELECT id, title, badge, badge_en AS badgeEn, icon, background, sort, active,
       (SELECT COUNT(*) FROM packages WHERE category = categories.id) AS packages
     FROM categories WHERE ${all ? '1' : 'active = 1'} ORDER BY sort, id`
  )
    .all()
    .then((r) => r.results);

export const listCategories = async ({ env }) => json(await categoryRows(env, true));

export async function saveCategory({ request, env, id, log }) {
  const body = await readBody(request);
  const slug = id || text(body.id, 30).toLowerCase();
  const title = text(body.title, 60);
  if (!/^[a-z0-9-]{2,30}$/.test(slug) || !title) throw new HttpError(400, 'ক্যাটাগরির আইডি (a-z, 0-9, -) ও নাম দিন।');
  const values = [
    title, text(body.badge, 40) || title, text(body.badgeEn, 40), image(body.icon), image(body.background),
    parseAmount(body.sort || 0, 0, 'সঠিক ক্রম দিন।'), body.active === false || body.active === 0 ? 0 : 1
  ];
  if (id) {
    const { meta } = await env.DB.prepare(
      'UPDATE categories SET title = ?, badge = ?, badge_en = ?, icon = ?, background = ?, sort = ?, active = ? WHERE id = ?'
    )
      .bind(...values, slug)
      .run();
    if (!meta.changes) throw new HttpError(404, 'ক্যাটাগরি পাওয়া যায়নি।');
  } else {
    try {
      await env.DB.prepare(
        'INSERT INTO categories (title, badge, badge_en, icon, background, sort, active, id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
        .bind(...values, slug)
        .run();
    } catch (err) {
      if (isDuplicate(err, 'categories.id')) throw new HttpError(409, 'এই আইডির ক্যাটাগরি আছে।');
      throw err;
    }
  }
  await log(id ? 'category.update' : 'category.create', slug);
  return json({ id: slug }, id ? 200 : 201);
}

export async function deleteCategory({ env, id, log }) {
  const { meta } = await env.DB.prepare(
    'DELETE FROM categories WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM packages WHERE category = ?1)'
  )
    .bind(id)
    .run();
  if (!meta.changes) throw new HttpError(409, 'আগে এই ক্যাটাগরির সব প্যাকেজ সরান।');
  await log('category.delete', id);
  return json({ ok: true });
}
