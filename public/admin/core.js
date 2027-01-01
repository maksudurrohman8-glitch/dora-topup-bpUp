// Shared parts of the admin panel: safe HTML, API calls, dialogs, forms, tables, charts and routing.
// Every view is added to PAGES by the other files.
const PAGES = [];
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

// ---- HTML that escapes every value unless it is already HTML ----
class Html extends String {}
const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const part = (v) => (v instanceof Html ? v : Array.isArray(v) ? v.map(part).join('') : v === false || v == null ? '' : esc(v));
const html = (strings, ...values) => new Html(strings.reduce((out, s, i) => out + s + (i < values.length ? part(values[i]) : ''), ''));
const render = (node, content) => { node.innerHTML = part(content); return node; };

const money = (n) => '৳' + Number(n || 0).toLocaleString('en-IN');
const num = (n) => Number(n || 0).toLocaleString('en-IN');
const when = (iso) => (iso ? new Date(typeof iso === 'number' ? iso * 1000 : iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const pill = (status, label = status) => html`<span class="pill ${status}">${label}</span>`;

function toast(message, error) {
  const box = document.createElement('div');
  box.className = 'toast' + (error ? ' err' : '');
  box.textContent = message;
  $('#toasts').append(box);
  setTimeout(() => box.remove(), error ? 6000 : 3000);
}
addEventListener('unhandledrejection', (e) => toast(e.reason?.message || 'রিকোয়েস্ট ব্যর্থ হয়েছে।', true));

// ---- API ----
let me = null;
const can = (p) => me && (me.permissions.includes(p) || me.permissions.includes(p.replace('.view', '')));

async function api(path, { method = 'GET', body, raw } = {}) {
  const res = await fetch('/api/admin' + path, {
    method,
    headers: raw ? { 'Content-Type': raw.type || 'application/octet-stream' } : { 'Content-Type': 'application/json' },
    body: raw || (body && JSON.stringify(body))
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') {
    showLogin('আবার লগইন করুন।');
    throw new Error('আবার লগইন করুন।');
  }
  if (!res.ok) throw new Error(data.error || 'রিকোয়েস্ট ব্যর্থ হয়েছে।');
  return data;
}

// The same slow hash as the server expects for admins other than the owner.
async function passkey(username, password) {
  const encode = (v) => new TextEncoder().encode(v);
  const key = await crypto.subtle.importKey('raw', encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: encode('dsbd-admin:' + username.toLowerCase()), iterations: 600000 }, key, 256);
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
}

// ---- Dialogs ----
function dialog(title, content, { submit, submitLabel = 'সেভ করুন', danger } = {}) {
  const box = document.createElement('dialog');
  render(box, html`<form method="dialog">
    <div class="head"><h2>${title}</h2><button type="button" class="btn tiny" data-close aria-label="বন্ধ করুন">✕</button></div>
    <div class="body">${content}</div>
    ${submit ? html`<div class="foot"><button type="button" class="btn" data-close>বাতিল</button><button class="btn ${danger ? 'danger' : 'primary'}" data-submit>${submitLabel}</button></div>` : ''}
  </form>`);
  document.body.append(box);
  box.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) box.close(); });
  box.addEventListener('close', () => box.remove());
  $('form', box).addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = $('[data-submit]', box);
    if (!button) return;
    button.disabled = true;
    try {
      if ((await submit(box)) !== false) box.close();
    } catch (err) {
      toast(err.message, true);
    } finally {
      button.disabled = false;
    }
  });
  box.showModal();
  return box;
}

const confirmBox = (message, label = 'নিশ্চিত করুন', danger = true) =>
  new Promise((resolve) => {
    let yes = false;
    dialog('নিশ্চিত করুন', html`<p>${message}</p>`, { submit: () => { yes = true; }, submitLabel: label, danger })
      .addEventListener('close', () => resolve(yes));
  });

// ---- Forms. A field is {name, label, type, options, wide, help, min, max, placeholder} ----
function field(f, value) {
  const wide = f.wide || ['textarea', 'image'].includes(f.type) ? 'wide' : '';
  const attrs = html`name="${f.name}" ${f.required ? new Html('required') : ''}`;
  if (f.type === 'checkbox') {
    return html`<label class="field check ${wide}"><input type="checkbox" ${attrs} ${value ? new Html('checked') : ''}><span>${f.label}</span></label>`;
  }
  let input;
  if (f.type === 'textarea') input = html`<textarea ${attrs} rows="${f.rows || 4}" placeholder="${f.placeholder}">${value}</textarea>`;
  else if (f.type === 'select') {
    input = html`<select ${attrs}>${f.options.map((o) => {
      const [v, label] = Array.isArray(o) ? o : [o, o];
      return html`<option value="${v}" ${String(v) === String(value ?? '') ? new Html('selected') : ''}>${label}</option>`;
    })}</select>`;
  } else if (f.type === 'color') {
    input = html`<div class="row" style="flex-wrap:nowrap"><input type="color" value="${value}" data-color-for="${f.name}" aria-label="${f.label}"><input ${attrs} value="${value}" pattern="#[0-9a-fA-F]{6}"></div>`;
  } else if (f.type === 'image') {
    input = html`<div class="row" style="flex-wrap:nowrap"><img class="thumb" src="${value || '/img/icon-192.png'}" alt="" data-thumb="${f.name}" style="opacity:${value ? 1 : 0.3}">
      <input ${attrs} value="${value}" placeholder="/img/... অথবা আপলোড করুন"><label class="btn">আপলোড<input type="file" accept="image/*" data-upload="${f.name}" hidden></label>
      <button type="button" class="btn" data-library="${f.name}">লাইব্রেরি</button></div>`;
  } else {
    input = html`<input type="${f.type || 'text'}" ${attrs} value="${value}" placeholder="${f.placeholder}" min="${f.min}" max="${f.max}" autocomplete="${f.type === 'password' ? 'new-password' : 'off'}">`;
  }
  return html`<label class="field ${wide}"><span>${f.label}</span>${input}${f.help ? html`<span class="small muted">${f.help}</span>` : ''}</label>`;
}
const form = (fields, values = {}) => html`<div class="fields">${fields.map((f) => field(f, values[f.name] ?? f.def ?? ''))}</div>`;

function readForm(root, fields) {
  return Object.fromEntries(fields.map((f) => {
    const input = $(`[name="${f.name}"]`, root);
    if (f.type === 'checkbox') return [f.name, input.checked];
    if (f.type === 'number') return [f.name, input.value === '' ? null : Number(input.value)];
    return [f.name, input.value];
  }));
}

function setImage(root, name, url) {
  const input = $(`[name="${name}"]`, root);
  input.value = url;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

// Large photos are made smaller in the browser before they are uploaded.
async function uploadImage(file) {
  let blob = file;
  if (file.type !== 'image/gif') {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    if (scale < 1 || file.size > 300 * 1024) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      blob = await new Promise((done) => canvas.toBlob(done, 'image/webp', 0.82));
    }
  }
  if (blob.size > 800 * 1024) throw new Error('ছবিটি অনেক বড় (৮০০ KB-এর মধ্যে দিন)।');
  return api(`/media?name=${encodeURIComponent(file.name)}`, { method: 'POST', raw: blob });
}

document.addEventListener('input', (e) => {
  const name = e.target.dataset.colorFor;
  const root = e.target.closest('form, .card');
  if (name) {
    $(`[name="${name}"]`, root).value = e.target.value;
  } else if (e.target.pattern && /^#[0-9a-fA-F]{6}$/.test(e.target.value)) {
    const picker = $(`[data-color-for="${e.target.name}"]`, root);
    if (picker) picker.value = e.target.value;
  }
  const thumb = e.target.name && root && $(`[data-thumb="${e.target.name}"]`, root);
  if (thumb) { thumb.src = e.target.value || '/img/icon-192.png'; thumb.style.opacity = e.target.value ? 1 : 0.3; }
});
document.addEventListener('change', async (e) => {
  const name = e.target.dataset.upload;
  if (!name || !e.target.files[0]) return;
  const root = e.target.closest('form, .card');
  const { url } = await uploadImage(e.target.files[0]);
  setImage(root, name, url);
  toast('ছবি আপলোড হয়েছে।');
});
document.addEventListener('click', async (e) => {
  const name = e.target.dataset?.library;
  if (!name) return;
  const root = e.target.closest('form, .card');
  const files = await api('/media');
  const box = dialog('ছবি বাছুন', files.length
    ? html`<div class="media-grid">${files.map((m) => html`<figure><img src="${m.url}" alt="${m.name}" loading="lazy"><button type="button" class="btn tiny" data-url="${m.url}">বাছুন</button></figure>`)}</div>`
    : html`<p class="empty">কোনো ছবি আপলোড করা হয়নি।</p>`);
  box.addEventListener('click', (ev) => {
    if (!ev.target.dataset.url) return;
    setImage(root, name, ev.target.dataset.url);
    box.close();
  });
});

// ---- Tables ----
const table = (heads, rows, empty = 'কিছু নেই।') =>
  rows.length
    ? html`<div class="table-wrap"><table><thead><tr>${heads.map((h) => html`<th>${h}</th>`)}</tr></thead>
        <tbody>${rows.map((cells) => html`<tr>${cells.map((c, i) => html`<td data-label="${heads[i]}"><div>${c}</div></td>`)}</tr>`)}</tbody></table></div>`
    : html`<div class="empty">${empty}</div>`;

const pager = (page, size, total) => (total > size
  ? html`<div class="row between"><span class="small muted">${num((page - 1) * size + 1)}–${num(Math.min(page * size, total))} / ${num(total)}</span>
      <span class="row"><button class="btn tiny" data-page="${page - 1}" ${page <= 1 ? new Html('disabled') : ''}>‹ আগের</button>
      <button class="btn tiny" data-page="${page + 1}" ${page * size >= total ? new Html('disabled') : ''}>পরের ›</button></span></div>`
  : html`<div class="small muted">মোট ${num(total)}</div>`);

// A list with filters and pages. The draw function gets the rows of the answer.
function listView(root, { path, filters = [], draw, actions, size = 25 }) {
  render(root, html`<div class="card stack"><div class="filters">${filters.map((f) => html`<label>${f.label}${f.type === 'select'
      ? html`<select name="${f.name}">${f.options.map(([v, l]) => html`<option value="${v}">${l}</option>`)}</select>`
      : html`<input name="${f.name}" type="${f.type || 'search'}" placeholder="${f.placeholder}">`}</label>`)}${actions || ''}
      ${filters.length > 1 ? html`<button type="button" class="btn filter-toggle" aria-expanded="false">⚙ ফিল্টার</button>` : ''}</div>
    <div data-list><p class="loading">লোড হচ্ছে...</p></div></div>`);
  let page = 1, timer, latest = 0;
  const query = () => {
    const q = new URLSearchParams();
    for (const input of $$('.filters [name]', root)) if (input.value) q.set(input.name, input.value);
    return q;
  };
  async function load(quiet) {
    const ticket = ++latest;
    const q = query();
    q.set('page', page);
    q.set('size', size);
    const list = $('[data-list]', root);
    try {
      const data = await api(`${path}?${q}`);
      // A slower, older answer must not replace a newer one, or a choice being made.
      if (ticket !== latest || (quiet && list.contains(document.activeElement))) return data;
      render(list, html`${draw(data)}${pager(page, size, data.total)}`);
      return data;
    } catch (err) {
      if (!quiet) render(list, html`<div class="error">${err.message}</div>`);
    }
  }
  $('.filter-toggle', root)?.addEventListener('click', (e) => {
    e.target.setAttribute('aria-expanded', String($('.filters', root).classList.toggle('open')));
  });
  $('.filters', root).addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { page = 1; load(); }, 300);
  });
  $('[data-list]', root).addEventListener('click', (e) => {
    if (!e.target.dataset.page) return;
    page = Number(e.target.dataset.page);
    load();
  });
  load();
  return { load, query };
}

// ---- Charts ----
let tip;
document.addEventListener('pointermove', (e) => {
  const text = e.target.dataset?.tip;
  if (!text) { tip?.remove(); tip = null; return; }
  if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; document.body.append(tip); }
  tip.textContent = text;
  tip.style.left = Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8) + 'px';
  tip.style.top = e.clientY - tip.offsetHeight - 8 + 'px';
});

// Columns over time. series: [{key, label, color}]. One scale only.
function columns(rows, series, { format = num } = {}) {
  const W = 600, H = 200, left = 44, bottom = 20, top = 8;
  const max = Math.max(1, ...rows.flatMap((r) => series.map((s) => r[s.key] || 0)));
  const step = 10 ** Math.floor(Math.log10(max));
  let ceil = Math.max(2, Math.ceil(max / step) * step);
  if (ceil % 2) ceil += 1; // keeps the middle line on a whole number
  const band = (W - left) / Math.max(1, rows.length);
  const width = Math.max(2, Math.min(18, (band - 4) / series.length - 2));
  const y = (v) => top + (H - top - bottom) * (1 - v / ceil);
  const bar = (x, v, color) => {
    const h = y(0) - y(v), r = Math.min(4, h, width / 2);
    return h > 0 ? html`<path fill="${color}" d="M${x} ${y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>` : '';
  };
  const every = Math.ceil(rows.length / 7);
  const marks = rows.map((row, i) => {
    const x = left + band * i + (band - series.length * (width + 2)) / 2;
    return html`${series.map((s, j) => bar(x + j * (width + 2), row[s.key] || 0, s.color))}
      ${(rows.length - 1 - i) % every === 0 ? html`<text x="${left + band * (i + 0.5)}" y="${H - 5}" text-anchor="middle">${row.period.length > 7 ? row.period.slice(5) : row.period}</text>` : ''}
      <rect class="hit" x="${left + band * i}" y="${top}" width="${band}" height="${H - top - bottom}" data-tip="${[row.period, ...series.map((s) => `${s.label}: ${format(row[s.key] || 0)}`)].join('\n')}"/>`;
  });
  return html`<div class="chart">
    ${series.length > 1 ? html`<div class="legend">${series.map((s) => html`<span><i style="background:${s.color}"></i>${s.label}</span>`)}</div>` : ''}
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${series.map((s) => s.label).join(', ')}">
      ${[0, 0.5, 1].map((f) => html`<line class="grid-line" x1="${left}" x2="${W}" y1="${y(ceil * f)}" y2="${y(ceil * f)}"/><text x="${left - 6}" y="${y(ceil * f) + 4}" text-anchor="end">${num(Math.round(ceil * f))}</text>`)}
      ${marks}</svg>
    <details><summary class="small muted">টেবিল দেখুন</summary>${table(['সময়', ...series.map((s) => s.label)], rows.map((r) => [r.period, ...series.map((s) => format(r[s.key] || 0))]))}</details>
  </div>`;
}

// Ranked bars for "which one the most".
function ranking(rows, empty = 'এখনো তথ্য নেই।') {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return rows.length
    ? html`<div class="stack">${rows.map((r) => html`<div class="bar-row"><span class="name" title="${r.name}">${r.name}</span><span class="track"><i style="width:${(r.count / max) * 100}%"></i></span><b>${num(r.count)}</b></div>`)}</div>`
    : html`<div class="empty">${empty}</div>`;
}

// ---- Icons ----
const ICONS = {
  dashboard: 'M3 13h8V3H3zM13 21h8V11h-8zM13 3v6h8V3zM3 21h8v-6H3z',
  analytics: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  orders: 'M6 2h12v20l-3-2-3 2-3-2-3 2zM9 7h6M9 11h6M9 15h4',
  payments: 'M3 6h18v12H3zM3 10h18M7 15h4',
  paymethods: 'M12 2v20M17 6H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H6',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  products: 'M6 3h12l4 6-10 12L2 9zM2 9h20M9 3 8 9l4 12 4-12-1-6',
  design: 'M12 3a9 9 0 1 0 0 18c1.7 0 2-1.2 1.4-2.3-.7-1.3.1-2.7 1.6-2.7H18a3 3 0 0 0 3-3c0-5.5-4-10-9-10zM7.5 12h.01M9.5 7.5h.01M14.5 7.5h.01',
  home: 'M3 11 12 3l9 8M5 10v10h5v-6h4v6h5V10',
  pages: 'M6 2h8l6 6v14H6zM14 2v6h6M9 13h6M9 17h6',
  promos: 'M3 11v2a2 2 0 0 0 2 2h2l5 5V4L7 9H5a2 2 0 0 0-2 2zM16 8a5 5 0 0 1 0 8M19 5a9 9 0 0 1 0 14',
  seo: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  support: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v5H5a1 1 0 0 1-1-1zM20 14h-3v5h2a1 1 0 0 0 1-1zM17 19c0 2-2 3-5 3',
  texts: 'M4 6V4h16v2M12 4v16M9 20h6',
  media: 'M3 4h18v16H3zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 16l-5-5L5 20',
  settings: 'M4 6h10M18 6h2M4 12h2M10 12h10M4 18h12M20 18h0M16 4v4M8 10v4M18 16v4',
  security: 'M12 2 4 5v6c0 5 3.4 9 8 11 4.6-2 8-6 8-11V5zM9 12l2 2 4-4',
  backups: 'M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3zM4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  menu: 'M4 6h16M4 12h16M4 18h16'
};
const icon = (name) => new Html(`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name] || ICONS.menu}"/></svg>`);
// The pages in the bar at the bottom of a phone. The rest are behind "আরও".
const TABBAR = { dashboard: 'হোম', orders: 'অর্ডার', payments: 'Add Money', paymethods: 'পেমেন্ট' };

// ---- Shell and routing ----
let timers = [];
const every = (ms, fn) => timers.push(setInterval(() => { if (!document.hidden) fn(); }, ms));

function showLogin(message = '') {
  me = null;
  timers.forEach(clearInterval);
  $$('dialog').forEach((d) => d.close());
  render($('#app'), html`<div class="login"><form class="card" id="loginForm">
    <img src="/img/gem.webp" alt="" style="width:64px;margin:0 auto"><h1>Private Admin Login</h1>
    <input name="username" autocomplete="username" placeholder="Username" required>
    <input name="password" type="password" autocomplete="current-password" placeholder="Password" required>
    <div class="bad small">${message}</div><button class="btn primary">Login</button></form></div>`);
  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault();
    const { username, password } = Object.fromEntries(new FormData(e.target));
    const button = $('button', e.target);
    button.disabled = true;
    try {
      await api('/login', { method: 'POST', body: { username: username.trim(), password, passkey: await passkey(username.trim(), password) } });
      await start();
    } catch (err) {
      showLogin(err.message);
    }
  };
}

const allowed = () => PAGES.filter((p) => !p.perm || can(p.perm));

function shell() {
  let group = '';
  render($('#app'), html`<div class="shell">
    <nav class="side"><div class="brandline"><img src="/img/gem.webp" alt=""> Super Admin</div>
      ${allowed().map((p) => {
        const heading = p.group !== group ? html`<div class="group">${p.group}</div>` : '';
        group = p.group;
        return html`${heading}<a class="nav" href="#/${p.id}" data-id="${p.id}">${icon(p.id)}<span>${p.title}</span></a>`;
      })}</nav>
    <div class="scrim"></div>
    <div style="min-width:0">
      <header class="top"><span class="row"><button class="btn menu-btn" data-menu aria-label="মেনু">☰</button><h1 id="title"></h1></span>
        <span class="row"><span class="small muted who">${me.name || me.username} · ${me.role}</span><a class="btn tiny" href="/" target="_blank" rel="noopener">দোকান ↗</a><button class="btn tiny danger" data-logout>Logout</button></span></header>
      <main id="view"></main>
    </div>
    <nav class="tabbar">${allowed().filter((p) => TABBAR[p.id]).map((p) => html`<a href="#/${p.id}" data-id="${p.id}">${icon(p.id)}<span>${TABBAR[p.id]}</span><b class="badge hidden" data-badge="${p.id}"></b></a>`)}
      <button type="button" data-more>${icon('menu')}<span>আরও</span></button></nav></div>`);
  $('[data-more]').onclick = () => $('.shell').classList.toggle('open');
  $('[data-menu]').onclick = () => $('.shell').classList.toggle('open');
  $('.scrim').onclick = () => $('.shell').classList.remove('open');
  $('[data-logout]').onclick = async () => {
    await api('/logout', { method: 'POST', body: {} });
    showLogin();
  };
}

// The address is #/page/sub. Each page draws into #view.
function route() {
  if (!me) return;
  timers.forEach(clearInterval);
  timers = [];
  watchOrders();
  const [, id, ...rest] = location.hash.split('/');
  const page = allowed().find((p) => p.id === id) || allowed()[0];
  $('.shell').classList.remove('open');
  $$('.side a.nav, .tabbar a').forEach((a) => a.classList.toggle('on', a.dataset.id === page.id));
  scrollTo(0, 0);
  $('#title').textContent = page.title;
  const view = document.createElement('main');
  view.id = 'view';
  $('#view').replaceWith(view);
  render(view, html`<p class="loading">লোড হচ্ছে...</p>`);
  Promise.resolve(page.show(view, rest)).catch((err) => render(view, html`<div class="error">${err.message}</div>`));
}
addEventListener('hashchange', route);

// Beeps and shows a count in the tab title when a new order or payment waits.
let seenPending = null;
let sound = null;
// Browsers allow sound only after a tap, so get it ready on the first one.
addEventListener('pointerdown', () => { sound = sound || new AudioContext(); sound.resume(); });
function beep() {
  if (!sound) return;
  const tone = sound.createOscillator();
  tone.frequency.value = 880;
  tone.connect(sound.destination);
  tone.start();
  tone.stop(sound.currentTime + 0.4);
}
function watchOrders() {
  if (!can('orders.view')) return;
  const check = async () => {
    const [orders, payments] = await Promise.all([
      api('/orders?status=Pending&size=100'),
      can('payments') ? api('/payments?status=Pending&size=100') : { rows: [], total: 0 }
    ]);
    const ids = [...orders.rows, ...payments.rows].map((r) => r._id);
    if (seenPending && ids.some((i) => !seenPending.has(i))) beep();
    seenPending = new Set(ids);
    const count = orders.total + payments.total;
    for (const [id, n] of [['orders', orders.total], ['payments', payments.total]]) {
      const badge = $(`[data-badge="${id}"]`);
      if (badge) { badge.textContent = n > 99 ? '99+' : n; badge.classList.toggle('hidden', !n); }
    }
    document.title = (count ? `(${count}) ` : '') + 'Private Admin - Diamond Shop BD';
  };
  check().catch(() => {});
  timers.push(setInterval(() => check().catch(() => {}), 20000));
}

async function start() {
  me = await api('/me');
  // This browser belongs to the shop, so its visits are not counted.
  localStorage.setItem('dsbd_admin_here', '1');
  shell();
  route();
}
addEventListener('DOMContentLoaded', () => start().catch(() => showLogin()));
