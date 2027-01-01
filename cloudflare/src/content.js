// Settings, pages, banners and images that the owner edits, and how they reach the shop page.
import { HttpError, json, text, readBody, isDuplicate, parseAmount } from './lib.js';
import { SCHEMA, DRAFTED, BLOCK, FONTS, TIMEZONES, BUILTIN_SECTIONS, clean, cleanSection, defaults, getConfig } from './config.js';
import { findAdmin, can, need } from './admin-auth.js';
import { categoryRows } from './catalog.js';
import { withMethods, mergePayment, checkConfirmed, publicPayment } from './payments.js';

// ---- Settings ----

// Which permission each group of settings needs.
const OWNERS = { design: 'content', home: 'content', texts: 'content', seo: 'content', support: 'content', general: 'settings', payment: 'settings' };

function groupOf(key, admin) {
  if (!SCHEMA[key]) throw new HttpError(404, 'সেটিং পাওয়া যায়নি।');
  need(admin, OWNERS[key]);
  return key;
}

export async function readSettings({ env, admin, id }) {
  const key = groupOf(id, admin);
  const row = await env.DB.prepare('SELECT value, draft, updated_at, updated_by FROM site_config WHERE key = ?').bind(key).first();
  const shape = (value) => (key === 'payment' ? withMethods(value) : value);
  const read = (value) => (value ? shape({ ...defaults(key), ...JSON.parse(value) }) : null);
  return json({
    value: read(row?.value) || shape(defaults(key)),
    draft: read(row?.draft),
    defaults: shape(defaults(key)),
    updatedAt: row?.updated_at || null,
    updatedBy: row?.updated_by || null,
    options: key === 'design' ? { fonts: FONTS } : key === 'general' ? { timezones: TIMEZONES } : key === 'home' ? { builtins: BUILTIN_SECTIONS } : {}
  });
}

const upsert = (env, key, column, value, admin) =>
  env.DB.prepare(
    `INSERT INTO site_config (key, ${column}, updated_at, updated_by) VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?3)
     ON CONFLICT (key) DO UPDATE SET ${column} = ?2, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = ?3`
  ).bind(key, value, admin.username);

export async function saveSettings({ request, env, admin, id, log }) {
  const key = groupOf(id, admin);
  const body = await readBody(request);
  const action = body.action || 'publish';
  if (action === 'reset' || action === 'discard') {
    await upsert(env, key, action === 'reset' ? 'value' : 'draft', null, admin).run();
    if (action === 'reset') await upsert(env, key, 'draft', null, admin).run();
    await log(`settings.${action}`, key);
    return json({ ok: true });
  }
  if (!['publish', 'draft'].includes(action) || (action === 'draft' && !DRAFTED.includes(key))) {
    throw new HttpError(400, 'অবৈধ অ্যাকশন।');
  }
  const value = cleanSection(key, body.value);
  const current = (await getConfig(env, [key]))[key];
  const merged = key === 'payment' ? mergePayment(current, value) : { ...current, ...value };
  if (key === 'payment') checkConfirmed(current, merged, body.confirm);
  const next = JSON.stringify(merged);
  if (next.length > 300000) throw new HttpError(400, 'তথ্য অনেক বড়।');
  if (action === 'draft') {
    await upsert(env, key, 'draft', next, admin).run();
  } else {
    await env.DB.batch([upsert(env, key, 'value', next, admin), upsert(env, key, 'draft', null, admin)]);
  }
  const detail = key === 'payment' || key === 'general' ? value : Object.keys(value).join(', ');
  await log(`settings.${action}`, key, detail);
  return json({ ok: true });
}

// ---- Banners, popups and notices ----

export const PROMO_KINDS = ['slide', 'banner', 'popup', 'notice', 'marquee', 'alert'];
const PROMO_COLS = `id, kind, title, title_en AS titleEn, body, body_en AS bodyEn, image, image_mobile AS imageMobile,
  link, button, button_en AS buttonEn, active, sort, starts_at AS startsAt, ends_at AS endsAt`;

export async function listPromos({ env }) {
  const { results } = await env.DB.prepare(`SELECT ${PROMO_COLS} FROM promos ORDER BY kind, sort, id`).all();
  return json(results);
}

const activePromos = (env) =>
  env.DB.prepare(
    `SELECT ${PROMO_COLS} FROM promos WHERE active = 1
       AND (starts_at = '' OR starts_at <= strftime('%Y-%m-%dT%H:%M', 'now'))
       AND (ends_at = '' OR ends_at >= strftime('%Y-%m-%dT%H:%M', 'now'))
     ORDER BY sort, id`
  )
    .all()
    .then((r) => r.results);

export async function savePromo({ request, env, id, log }) {
  const body = await readBody(request);
  if (!PROMO_KINDS.includes(body.kind)) throw new HttpError(400, 'সঠিক ধরন দিন।');
  const checked = clean(BLOCK, {
    title: body.title ?? '', titleEn: body.titleEn ?? '', body: body.body ?? '', bodyEn: body.bodyEn ?? '',
    image: body.image ?? '', imageMobile: body.imageMobile ?? '', link: body.link ?? '',
    button: body.button ?? '', buttonEn: body.buttonEn ?? ''
  });
  const when = (value) => {
    const out = text(value, 16);
    if (out && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(out)) throw new HttpError(400, 'সঠিক সময় দিন।');
    return out;
  };
  const values = [
    body.kind, checked.title, checked.titleEn, checked.body, checked.bodyEn, checked.image, checked.imageMobile,
    checked.link, checked.button, checked.buttonEn, body.active === false || body.active === 0 ? 0 : 1,
    parseAmount(body.sort || 0, 0, 'সঠিক ক্রম দিন।'), when(body.startsAt), when(body.endsAt)
  ];
  const cols = 'kind, title, title_en, body, body_en, image, image_mobile, link, button, button_en, active, sort, starts_at, ends_at';
  if (id) {
    const { meta } = await env.DB.prepare(`UPDATE promos SET (${cols}) = (${values.map(() => '?')}) WHERE id = ?`)
      .bind(...values, id)
      .run();
    if (!meta.changes) throw new HttpError(404, 'পাওয়া যায়নি।');
  } else {
    id = crypto.randomUUID();
    await env.DB.prepare(`INSERT INTO promos (${cols}, id) VALUES (${values.map(() => '?')}, ?)`).bind(...values, id).run();
  }
  await log('promo.save', `${body.kind} ${checked.title}`);
  return json({ id });
}

export async function deletePromo({ env, id, log }) {
  const row = await env.DB.prepare('DELETE FROM promos WHERE id = ? RETURNING kind, title').bind(id).first();
  if (!row) throw new HttpError(404, 'পাওয়া যায়নি।');
  await log('promo.delete', `${row.kind} ${row.title}`);
  return json({ ok: true });
}

// ---- Pages ----

const PAGE_COLS = `id, slug, title, title_en AS titleEn, draft, published, seo_title AS seoTitle,
  seo_description AS seoDescription, og_image AS ogImage, noindex, updated_at AS updatedAt`;

export async function listPages({ env }) {
  const { results } = await env.DB.prepare(
    `SELECT id, slug, title, noindex, updated_at AS updatedAt, published IS NOT NULL AS live,
       published IS NOT NULL AND published <> draft AS changed
     FROM pages ORDER BY updated_at DESC`
  ).all();
  return json(results);
}

export async function readPage({ env, id }) {
  const page = await env.DB.prepare(`SELECT ${PAGE_COLS} FROM pages WHERE id = ?`).bind(id).first();
  if (!page) throw new HttpError(404, 'পেজ পাওয়া যায়নি।');
  return json({ ...page, draft: JSON.parse(page.draft), published: page.published !== null });
}

function cleanBlocks(blocks) {
  if (!Array.isArray(blocks) || blocks.length > 60) throw new HttpError(400, 'সেকশন ঠিক নেই।');
  const value = JSON.stringify(blocks.map((b) => clean(BLOCK, b, 'section')));
  if (value.length > 100000) throw new HttpError(400, 'পেজের লেখা অনেক বড়।');
  return value;
}

export async function savePage({ request, env, id, log }) {
  const body = await readBody(request);
  const slug = text(body.slug, 60).toLowerCase();
  const title = text(body.title, 120);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || !title) throw new HttpError(400, 'শিরোনাম ও URL (a-z, 0-9, -) দিন।');
  const values = [
    slug, title, text(body.titleEn, 120), cleanBlocks(body.draft || []), text(body.seoTitle, 120),
    text(body.seoDescription, 320), clean(BLOCK, { image: body.ogImage || '' }).image, body.noindex ? 1 : 0
  ];
  const cols = 'slug, title, title_en, draft, seo_title, seo_description, og_image, noindex';
  try {
    if (id) {
      const { meta } = await env.DB.prepare(
        `UPDATE pages SET (${cols}) = (${values.map(() => '?')}), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`
      )
        .bind(...values, id)
        .run();
      if (!meta.changes) throw new HttpError(404, 'পেজ পাওয়া যায়নি।');
    } else {
      id = crypto.randomUUID();
      await env.DB.prepare(`INSERT INTO pages (${cols}, id) VALUES (${values.map(() => '?')}, ?)`).bind(...values, id).run();
    }
  } catch (err) {
    if (isDuplicate(err, 'pages.slug')) throw new HttpError(409, 'এই URL আগে থেকেই আছে।');
    throw err;
  }
  await log('page.save', slug);
  return json({ id });
}

export async function pageAction({ request, env, id, log }) {
  const { action } = await readBody(request);
  let row;
  if (action === 'publish' || action === 'unpublish') {
    row = await env.DB.prepare(
      `UPDATE pages SET published = ${action === 'publish' ? 'draft' : 'NULL'} WHERE id = ? RETURNING slug`
    )
      .bind(id)
      .first();
  } else if (action === 'duplicate') {
    row = await env.DB.prepare(
      `INSERT INTO pages (id, slug, title, title_en, draft, seo_title, seo_description, og_image, noindex)
       SELECT ?1, substr(slug, 1, 50) || '-' || ?2, substr(title || ' (copy)', 1, 120), title_en, draft, seo_title,
         seo_description, og_image, noindex FROM pages WHERE id = ?3 RETURNING slug`
    )
      .bind(crypto.randomUUID(), crypto.randomUUID().slice(0, 4), id)
      .first();
  } else if (action === 'delete') {
    row = await env.DB.prepare('DELETE FROM pages WHERE id = ? RETURNING slug').bind(id).first();
  } else {
    throw new HttpError(400, 'অবৈধ অ্যাকশন।');
  }
  if (!row) throw new HttpError(404, 'পেজ পাওয়া যায়নি।');
  await log(`page.${action}`, row.slug);
  return json({ ok: true });
}

// ---- Images ----

const MAX_IMAGE_BYTES = 800 * 1024;
const starts = (bytes, ...expected) => expected.every((b, i) => b === null || bytes[i] === b);
// The real file type, read from its first bytes.
function imageType(b) {
  if (starts(b, 0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (starts(b, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(b, 0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (starts(b, 0x52, 0x49, 0x46, 0x46, null, null, null, null, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  return null;
}

export async function listMedia({ env }) {
  const { results } = await env.DB.prepare(
    'SELECT id, name, mime, size, created_at AS createdAt FROM media ORDER BY created_at DESC LIMIT 200'
  ).all();
  return json(results.map((m) => ({ ...m, url: `/media/${m.id}` })));
}

export async function uploadMedia({ request, env, url, admin, log }) {
  if (!can(admin, 'content')) need(admin, 'products');
  const data = await request.arrayBuffer();
  if (!data.byteLength || data.byteLength > MAX_IMAGE_BYTES) throw new HttpError(400, 'ছবি ৮০০ KB-এর মধ্যে দিন।');
  const mime = imageType(new Uint8Array(data.slice(0, 16)));
  if (!mime) throw new HttpError(400, 'শুধু PNG, JPG, WEBP বা GIF ছবি দিন।');
  const id = crypto.randomUUID();
  const name = text(url.searchParams.get('name'), 100) || 'image';
  await env.DB.prepare('INSERT INTO media (id, name, mime, size, data, created_by) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, name, mime, data.byteLength, data, admin.username)
    .run();
  await log('media.upload', name);
  return json({ id, url: `/media/${id}` }, 201);
}

export async function deleteMedia({ env, id, log }) {
  const row = await env.DB.prepare('DELETE FROM media WHERE id = ? RETURNING name').bind(id).first();
  if (!row) throw new HttpError(404, 'ছবি পাওয়া যায়নি।');
  await log('media.delete', row.name);
  return json({ ok: true });
}

export async function serveMedia({ env, id }) {
  const row = await env.DB.prepare('SELECT mime, data FROM media WHERE id = ?').bind(id).first();
  if (!row) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(row.data), {
    headers: {
      'Content-Type': row.mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

// ---- The shop page ----

const escapeHtml = (v) =>
  String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');

const COLOR_VARS = ['brand', 'secondary', 'page', 'ink', 'muted', 'card', 'raise', 'line', 'header', 'footer', 'button1', 'button2', 'buttonText'];
const LIGHT_VARS = ['page', 'ink', 'muted', 'card', 'raise', 'line', 'header', 'brand'];

export function designCss(d) {
  const colors = COLOR_VARS.map((name) => `--c-${name}:${rgb(d[name])}`).join(';');
  const light = LIGHT_VARS.map((name) => `--c-${name}:${rgb(d['light' + name[0].toUpperCase() + name.slice(1)])}`).join(';');
  const shadow = { none: 'none', soft: '0 4px 14px #0003', strong: '0 10px 30px #0008' }[d.shadow];
  return `:root{${colors};--radius:${d.radius}px;--shadow:${shadow};--width:${d.width}px;--space:${d.spacing}px;` +
    `--font:'${d.font}';--heading-font:'${d.headingFont}';--font-size:${d.fontSize}px;--body-weight:${d.bodyWeight};` +
    `--heading-weight:${d.headingWeight};--line-height:${d.lineHeight / 100};--banner-m:${d.bannerMobile}px;--banner-d:${d.bannerDesktop}px}` +
    `:root[data-mode=light]{${light};--c-footer:${rgb(d.lightPage)};color-scheme:light}\n${d.customCss}`;
}

// The page that the shop shows while it is switched off.
function closedPage({ design, general, support }) {
  const html = `<!DOCTYPE html><html lang="${general.language}"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${escapeHtml(design.siteName)}</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:${design.page};color:${design.ink};font-family:system-ui,sans-serif;text-align:center;padding:24px}
img{width:88px}h1{color:${design.brand}}a{display:inline-block;margin-top:18px;padding:12px 24px;border-radius:8px;background:#059669;color:#fff;font-weight:700;text-decoration:none}
p{max-width:28em;line-height:1.6}</style></head><body><main>
<img src="${escapeHtml(design.logo || '/img/gem.webp')}" alt=""><h1>${escapeHtml(design.siteName)}</h1>
<p>${escapeHtml(general.statusMessage)}</p><p lang="en">${escapeHtml(general.statusMessageEn)}</p>
<a href="https://wa.me/88${support.whatsapp}">WhatsApp</a></main></body></html>`;
  return new Response(html, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '3600', 'Cache-Control': 'no-store' }
  });
}

const footerPages = (env) =>
  env.DB.prepare('SELECT slug, title, title_en AS titleEn FROM pages WHERE published IS NOT NULL ORDER BY title LIMIT 20')
    .all()
    .then((r) => r.results);

// Serves index.html with the owner's settings put into it.
export async function shopPage({ request, env, url, slug }) {
  const asset = () => env.ASSETS.fetch(new Request(new URL('/', url), request));
  let config, categories, promos, page = null, admin = null;
  try {
    const wantsPreview = url.searchParams.has('preview');
    admin = await findAdmin(request, env);
    const preview = wantsPreview && admin && can(admin, 'content');
    config = await getConfig(env, Object.keys(SCHEMA), preview);
    if (config.general.status !== 'open' && !admin) return closedPage(config);
    let published;
    [categories, promos, published] = await Promise.all([categoryRows(env, false), activePromos(env), footerPages(env)]);
    config.pages = published;
    if (slug) {
      const row = await env.DB.prepare(`SELECT ${PAGE_COLS} FROM pages WHERE slug = ?`).bind(slug).first();
      const blocks = row && (preview ? row.draft : row.published);
      if (blocks) page = { ...row, blocks: JSON.parse(blocks), draft: undefined, published: undefined };
    }
    config.preview = Boolean(preview);
  } catch (err) {
    // If the database cannot be read, the shop still opens as it was written.
    console.error(err);
    return asset();
  }

  const { design, general, support, payment, seo, home, texts, preview } = config;
  const site = {
    design: { ...design, customCss: undefined },
    general, support, payment: publicPayment(payment), texts: texts.overrides, home: home.sections, preview,
    categories: categories.map(({ packages, active, sort, ...c }) => c),
    promos: promos.map(({ active, sort, startsAt, endsAt, ...p }) => p),
    page,
    pages: config.pages,
    missing: Boolean(slug && !page)
  };
  const base = (seo.siteUrl || url.origin).replace(/\/$/, '');
  const title = page ? page.seoTitle || `${page.title} - ${design.siteName}` : seo.title;
  const description = page?.seoDescription || seo.description;
  const canonical = base + (page ? `/p/${page.slug}` : '/');
  const absolute = (path) => (path.startsWith('/') ? base + path : path);
  const ogImage = absolute(page?.ogImage || seo.ogImage || '/img/icon-192.png');
  const noindex = !seo.index || page?.noindex || site.missing || preview;
  const structured = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', name: design.siteName, url: base + '/', inLanguage: ['bn', 'en'] },
      {
        '@type': 'OnlineStore', name: design.siteName, url: base + '/', logo: absolute(design.favicon), description: seo.description,
        telephone: `+88${support.whatsapp}`, areaServed: 'BD', email: support.email || undefined,
        sameAs: [support.facebook, support.telegram, support.youtube].filter(Boolean)
      }
    ]
  };
  const safeJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, ' ');
  const fonts = [...new Set([design.font, design.headingFont])]
    .map((f) => `family=${f.replace(/ /g, '+')}`)
    .join('&');
  const attr = (name, value) => ({ element: (el) => el.setAttribute(name, value) });

  const rewriter = new HTMLRewriter()
    .on('html', {
      element(el) {
        el.setAttribute('data-mode', design.mode);
        el.setAttribute('lang', general.language);
      }
    })
    .on('title', { element: (el) => el.setInnerContent(title) })
    .on('meta[name="description"]', attr('content', description))
    .on('meta[property="og:title"]', attr('content', title))
    .on('meta[property="og:description"]', attr('content', description))
    .on('meta[property="og:url"]', attr('content', canonical))
    .on('meta[property="og:image"]', attr('content', ogImage))
    .on('meta[property="og:site_name"]', attr('content', design.siteName))
    .on('meta[name="theme-color"]', attr('content', design.header))
    .on('link[rel="canonical"]', attr('href', canonical))
    .on('link[rel="icon"]', attr('href', design.favicon))
    .on('link[rel="apple-touch-icon"]', attr('href', design.favicon))
    .on('script[type="application/ld+json"]', { element: (el) => el.setInnerContent(safeJson(structured), { html: true }) })
    .on('head', {
      element(el) {
        el.append(
          `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${fonts}&display=swap">` +
            (noindex ? '<meta name="robots" content="noindex">' : '') +
            (seo.keywords ? `<meta name="keywords" content="${escapeHtml(seo.keywords)}">` : '') +
            `<style id="siteStyle">${designCss(design)}</style><script>window.SITE=${safeJson(site)}</script>`,
          { html: true }
        );
      }
    });
  const res = rewriter.transform(await env.ASSETS.fetch(new URL('/', url)));
  const headers = new Headers(res.headers);
  headers.delete('ETag');
  headers.set('Cache-Control', 'no-cache');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  return new Response(res.body, { status: site.missing ? 404 : 200, headers });
}

export async function sitemap({ env, url }) {
  const { seo } = await getConfig(env, ['seo']);
  const base = (seo.siteUrl || url.origin).replace(/\/$/, '');
  const { results } = await env.DB.prepare(
    'SELECT slug, updated_at FROM pages WHERE published IS NOT NULL AND noindex = 0 ORDER BY slug'
  ).all();
  const entry = (path, date) =>
    `<url><loc>${escapeHtml(base + path)}</loc>${date ? `<lastmod>${date.slice(0, 10)}</lastmod>` : ''}</url>`;
  const urls = seo.index ? [entry('/'), ...results.map((p) => entry(`/p/${p.slug}`, p.updated_at))].join('') : '';
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`,
    { headers: { 'Content-Type': 'application/xml' } }
  );
}

export async function robots({ env, url }) {
  const { seo } = await getConfig(env, ['seo']);
  const base = (seo.siteUrl || url.origin).replace(/\/$/, '');
  const rules = seo.index ? 'Allow: /\nDisallow: /api/' : 'Disallow: /';
  return new Response(`User-agent: *\n${rules}\n\nSitemap: ${base}/sitemap.xml\n`, {
    headers: { 'Content-Type': 'text/plain' }
  });
}
