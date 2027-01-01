// Visitor counting. Each browser makes a random ID; no IP address or name is stored.
import { json, text, localTime, addDays, nowSeconds } from './lib.js';
import { getConfig } from './config.js';
import { LIVE_SECONDS } from './manage.js';

const VISIT_GAP_SECONDS = 30 * 60; // a quiet time this long starts a new visit

const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|curl|wget|python|monitor/i;

function describe(agent) {
  const find = (list, other) => list.find(([, pattern]) => pattern.test(agent))?.[0] || other;
  return {
    device: /ipad|tablet|android(?!.*mobile)/i.test(agent) ? 'Tablet' : /mobi|iphone|android/i.test(agent) ? 'Mobile' : 'Desktop',
    browser: find([['Facebook', /FBAN|FBAV/], ['Edge', /Edg/], ['Opera', /OPR|Opera/], ['Samsung', /SamsungBrowser/],
      ['UC Browser', /UCBrowser/], ['Firefox', /Firefox|FxiOS/], ['Chrome', /Chrome|CriOS/], ['Safari', /Safari/]], 'Other'),
    os: find([['Android', /Android/], ['iOS', /iPhone|iPad|iPod/], ['Windows', /Windows/], ['macOS', /Mac OS/], ['Linux', /Linux/]], 'Other')
  };
}

const referrerHost = (value, ownHost) => {
  try {
    const host = new URL(value).hostname.replace(/^www\./, '');
    return host === ownHost ? 'Direct' : text(host, 80);
  } catch {
    return 'Direct';
  }
};

export async function track({ request, env, url }) {
  const agent = request.headers.get('User-Agent') || '';
  const body = await request.json().catch(() => null);
  const done = () => new Response(null, { status: 204 });
  if (!body || BOT.test(agent) || !/^[0-9a-f]{32}$/.test(body.v) || !/^[0-9a-f]{32}$/.test(body.s)) return done();

  const now = nowSeconds();
  const path = /^\/[\w\-./]{0,120}$/.test(body.p) ? body.p : '/';
  const visit = await env.DB.prepare('SELECT visitor_id, last_seen FROM visits WHERE id = ?').bind(body.s).first();
  if (visit && visit.visitor_id !== body.v) return done();
  const current = visit && visit.last_seen > now - VISIT_GAP_SECONDS;

  if (body.t === 'ping') {
    if (current) await env.DB.prepare('UPDATE visits SET last_seen = ? WHERE id = ?').bind(now, body.s).run();
    return done();
  }

  const { general } = await getConfig(env, ['general']);
  const { day, hour } = localTime(general.timezone);
  const newVisit = current ? 0 : 1;
  // A visit that went quiet keeps its row; the browser starts a new one with a new ID.
  const id = visit && !current ? crypto.randomUUID().replaceAll('-', '') : body.s;
  const load = Number.isInteger(body.load) && body.load > 0 && body.load < 120000 ? body.load : 0;
  const info = describe(agent);

  await env.DB.batch([
    env.DB.prepare('INSERT INTO daily_stats (day) VALUES (?) ON CONFLICT (day) DO NOTHING').bind(day),
    env.DB.prepare(
      `UPDATE daily_stats SET page_views = page_views + 1, visits = visits + ?3,
         visitors = visitors + (NOT EXISTS (SELECT 1 FROM daily_visitors WHERE day = ?1 AND visitor_id = ?2)),
         new_visitors = new_visitors + (NOT EXISTS (SELECT 1 FROM visitors WHERE id = ?2)),
         load_ms = load_ms + ?4, load_count = load_count + (?4 > 0)
       WHERE day = ?1`
    ).bind(day, body.v, newVisit, load),
    env.DB.prepare('INSERT OR IGNORE INTO daily_visitors (day, visitor_id) VALUES (?, ?)').bind(day, body.v),
    env.DB.prepare(
      `INSERT INTO visits (id, visitor_id, day, hour, started_at, last_seen, is_new, country, device, browser, os, referrer, landing)
       VALUES (?1, ?2, ?3, ?4, ?5, ?5, NOT EXISTS (SELECT 1 FROM visitors WHERE id = ?2), ?6, ?7, ?8, ?9, ?10, ?11)
       ON CONFLICT (id) DO UPDATE SET last_seen = ?5, pages = pages + 1`
    ).bind(id, body.v, day, hour, now, request.cf?.country || 'Unknown', info.device, info.browser, info.os,
      referrerHost(body.r, url.hostname), path),
    env.DB.prepare(
      `INSERT INTO visitors (id, first_seen, last_seen) VALUES (?1, ?2, ?2)
       ON CONFLICT (id) DO UPDATE SET last_seen = ?2, visits = visits + ?3`
    ).bind(body.v, now, newVisit),
    env.DB.prepare('INSERT INTO page_views (day, path) VALUES (?, ?)').bind(day, path)
  ]);
  return json({ s: id });
}

export async function report({ env, url }) {
  const { general } = await getConfig(env, ['general']);
  const { day } = localTime(general.timezone);
  const [from, to] = {
    today: [day, day],
    yesterday: [addDays(day, -1), addDays(day, -1)],
    7: [addDays(day, -6), day],
    30: [addDays(day, -29), day],
    month: [day.slice(0, 8) + '01', day],
    365: [addDays(day, -364), day]
  }[url.searchParams.get('range')] || [addDays(day, -6), day];

  const top = (column) =>
    env.DB.prepare(
      `SELECT ${column} AS name, COUNT(*) AS count FROM visits WHERE day BETWEEN ?1 AND ?2
       GROUP BY ${column} ORDER BY count DESC LIMIT 12`
    ).bind(from, to);
  const [totals, unique, live, countries, devices, browsers, systems, referrers, landings, hours, pages, recent] =
    await env.DB.batch([
      env.DB.prepare(
        `SELECT COUNT(*) AS visits, COALESCE(SUM(pages), 0) AS views,
           COALESCE(AVG(last_seen - started_at), 0) AS avgSeconds,
           COUNT(DISTINCT CASE WHEN is_new = 1 THEN visitor_id END) AS newVisitors,
           COUNT(CASE WHEN pages = 1 THEN 1 END) AS onePage
         FROM visits WHERE day BETWEEN ?1 AND ?2`
      ).bind(from, to),
      env.DB.prepare('SELECT COUNT(DISTINCT visitor_id) AS unique_count FROM daily_visitors WHERE day BETWEEN ?1 AND ?2').bind(from, to),
      env.DB.prepare('SELECT COUNT(DISTINCT visitor_id) AS live FROM visits WHERE last_seen > ?').bind(nowSeconds() - LIVE_SECONDS),
      top('country'), top('device'), top('browser'), top('os'), top('referrer'), top('landing'),
      env.DB.prepare('SELECT hour AS name, COUNT(*) AS count FROM visits WHERE day BETWEEN ?1 AND ?2 GROUP BY hour').bind(from, to),
      env.DB.prepare(
        'SELECT path AS name, COUNT(*) AS count FROM page_views WHERE day BETWEEN ?1 AND ?2 GROUP BY path ORDER BY count DESC LIMIT 12'
      ).bind(from, to),
      env.DB.prepare(
        `SELECT country, device, browser, os, landing, pages, last_seen - started_at AS seconds
         FROM visits WHERE last_seen > ? ORDER BY last_seen DESC LIMIT 20`
      ).bind(nowSeconds() - LIVE_SECONDS)
    ]);
  const t = totals.results[0];
  const uniqueCount = unique.results[0].unique_count;
  return json({
    from,
    to,
    live: live.results[0].live,
    liveVisits: recent.results,
    visits: t.visits,
    views: t.views,
    unique: uniqueCount,
    newVisitors: t.newVisitors,
    returning: Math.max(0, uniqueCount - t.newVisitors),
    avgSeconds: Math.round(t.avgSeconds),
    bouncePercent: t.visits ? Math.round((t.onePage / t.visits) * 100) : 0,
    countries: countries.results,
    devices: devices.results,
    browsers: browsers.results,
    systems: systems.results,
    referrers: referrers.results,
    landings: landings.results,
    pages: pages.results,
    hours: Array.from({ length: 24 }, (_, h) => ({ name: h, count: hours.results.find((r) => r.name === h)?.count || 0 }))
  });
}

export async function forgetOld(env, days) {
  const limit = addDays(new Date().toISOString().slice(0, 10), -days);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM page_views WHERE day < ?').bind(limit),
    env.DB.prepare('DELETE FROM visits WHERE day < ?').bind(limit)
  ]);
}
