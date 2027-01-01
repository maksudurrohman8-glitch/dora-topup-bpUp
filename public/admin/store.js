// Dashboard, analytics, orders, payments, customers and products.
const STATUSES = ['Pending', 'Processing', 'Completed', 'Rejected'];
const STATUS_NAMES = { Pending: 'Pending', Processing: 'Processing', Completed: 'Completed', Rejected: 'Cancelled / Rejected' };
const tile = (label, value, extra) =>
  html`<div class="tile"><div class="label">${label}</div><div class="value">${value}</div>${extra ? html`<div class="small muted">${extra}</div>` : ''}</div>`;
const customer = (row) => (row.phone ? html`📱 ${row.phone}` : html`<span class="small mono wrap">Guest: ${row.clientId}</span>`);
// The method, who sent, and which of the shop's numbers was to be paid.
const payment = (o) => html`<b>${o.paymentMethod}</b> ${o.senderNumber}${o.payTo ? html`<br><span class="small muted">গেছে: ${o.payTo}</span>` : ''}`;
const trx = (value) => (value ? html`<button type="button" class="btn tiny mono" data-copy="${value}" title="কপি করুন">${value} ⧉</button>` : '');
document.addEventListener('click', (e) => {
  const value = e.target.dataset?.copy;
  if (!value) return;
  navigator.clipboard?.writeText(value);
  toast('কপি হয়েছে: ' + value);
});

const SERIES_1 = 'var(--series-1)';
const SERIES_2 = 'var(--series-2)';

// Charts for a chosen grouping, used by the dashboard.
async function charts(box, group) {
  const rows = await api(`/series?group=${group}`);
  const card = (title, chart) => html`<div class="card stack"><h3>${title}</h3>${chart}</div>`;
  render(box, html`
    ${can('analytics') ? card('ভিজিটর ও পেজ ভিউ', columns(rows, [{ key: 'visitors', label: 'ইউনিক ভিজিটর', color: SERIES_1 }, { key: 'views', label: 'পেজ ভিউ', color: SERIES_2 }])) : ''}
    ${can('orders.view') ? card('অর্ডার', columns(rows, [{ key: 'orders', label: 'অর্ডার', color: SERIES_1 }])) : ''}
    ${can('orders.view') ? card('বিক্রি (Completed)', columns(rows, [{ key: 'sales', label: 'বিক্রি', color: SERIES_1 }], { format: money })) : ''}`);
}

PAGES.push({
  id: 'dashboard', title: 'ড্যাশবোর্ড', icon: '📊', group: 'ওভারভিউ', perm: 'dashboard',
  async show(view) {
    let group = 'day';
    render(view, html`<div data-numbers><p class="loading">লোড হচ্ছে...</p></div>
      <div class="row between"><h2>পরিসংখ্যান</h2><select data-group style="width:auto" aria-label="সময়কাল">
        <option value="day">Daily (৩০ দিন)</option><option value="week">Weekly (১২ সপ্তাহ)</option><option value="month">Monthly (১২ মাস)</option><option value="year">Yearly (৫ বছর)</option></select></div>
      <div class="grid cols-2" data-charts></div><div class="grid cols-2" data-lists></div>`);
    const load = async () => {
      const d = await api('/dashboard');
      const t = d.traffic, o = d.orders, m = d.money;
      render($('[data-numbers]', view), html`<div class="grid tiles">
        ${t ? [tile('🟢 Live Visitors', num(t.live), 'গত ২.৫ মিনিটে সক্রিয়'), tile('আজকের ভিজিটর', num(t.today)), tile('গতকালের ভিজিটর', num(t.yesterday)),
          tile('মোট ভিজিট', num(t.totalVisitors)), tile('মোট ইউনিক ভিজিটর', num(t.uniqueVisitors)), tile('মোট পেজ ভিউ', num(t.pageViews))] : ''}
        ${o ? [tile('মোট অর্ডার', num(o.total)), tile('Pending', num(o.pending)), tile('Processing', num(o.processing)), tile('Completed', num(o.completed)),
          tile('Cancelled / Rejected', num(o.rejected)), tile('মোট বিক্রি', money(o.sales), `আজ ${money(o.salesToday)}`), tile('রিওয়ার্ড দেওয়া হয়েছে', money(o.rewardsPaisa / 100))] : ''}
        ${m ? [tile('Pending Payments', num(m.pendingPayments), 'অনলাইন অর্ডার + Add Money'), tile('Completed Payments', num(m.completedPayments), 'অনলাইন অর্ডার + Add Money'),tile('মোট ওয়ালেট ব্যালেন্স', money(m.walletBalance))] : ''}
        ${d.users != null ? tile('রেজিস্টার্ড ইউজার', num(d.users)) : ''}
        ${t ? [tile('গড় পেজ লোড (৭ দিন)', t.avgLoadMs ? (t.avgLoadMs / 1000).toFixed(2) + ' s' : '—'), tile('সার্ভার এরর (৭ দিন)', num(t.errors7d))] : ''}
      </div>`);
      const card = (title, body, link) => html`<div class="card stack"><div class="row between"><h3>${title}</h3>${link ? html`<a class="small" href="${link}">সব দেখুন</a>` : ''}</div>${body}</div>`;
      render($('[data-lists]', view), html`
        ${can('orders.view') ? card('সাম্প্রতিক অর্ডার', table(['Order', 'Package', 'Status'], d.recentOrders.map((r) => [html`<b>#${r.orderCode}</b><br>${customer(r)}`, html`${r.packageName}<br>${money(r.price)}`, pill(r.status)]), 'কোনো অর্ডার নেই।'), '#/orders') : ''}
        ${can('users') ? card('নতুন রেজিস্ট্রেশন', table(['মোবাইল', 'সময়'], d.recentUsers.map((u) => [u.phone, when(u.createdAt)]), 'কোনো ইউজার নেই।'), '#/users') : ''}
        ${can('security') ? card('সাম্প্রতিক অ্যাডমিন কাজ', table(['অ্যাডমিন', 'কাজ', 'সময়'], d.activity.map((a) => [a.admin, html`${a.action} <span class="small muted">${a.target}</span>`, when(a.at)]), 'এখনো কিছু নেই।'), '#/security') : ''}`);
    };
    $('[data-group]', view).onchange = (e) => charts($('[data-charts]', view), (group = e.target.value));
    await Promise.all([load(), charts($('[data-charts]', view), group)]);
    every(30000, () => load().catch(() => {}));
  }
});

PAGES.push({
  id: 'analytics', title: 'ভিজিটর অ্যানালিটিক্স', icon: '📈', group: 'ওভারভিউ', perm: 'analytics',
  async show(view) {
    render(view, html`<div class="row between"><select data-range style="width:auto" aria-label="সময়কাল">
        <option value="today">আজ</option><option value="yesterday">গতকাল</option><option value="7" selected>শেষ ৭ দিন</option><option value="30">শেষ ৩০ দিন</option><option value="month">এই মাস</option><option value="365">শেষ ১ বছর</option></select>
      <span class="small muted">কোনো IP বা ব্যক্তিগত তথ্য রাখা হয় না। অ্যাডমিনের নিজের ব্রাউজার গোনা হয় না।</span></div><div data-report></div>`);
    const load = async () => {
      const r = await api(`/analytics?range=${$('[data-range]', view).value}`);
      const card = (title, body) => html`<div class="card stack"><h3>${title}</h3>${body}</div>`;
      const minutes = (s) => `${Math.floor(s / 60)}m ${s % 60}s`;
      render($('[data-report]', view), html`<div class="stack">
        <div class="grid tiles">${tile('🟢 Live', num(r.live))}${tile('ইউনিক ভিজিটর', num(r.unique))}${tile('ভিজিট', num(r.visits))}${tile('পেজ ভিউ', num(r.views))}
          ${tile('নতুন ভিজিটর', num(r.newVisitors))}${tile('ফিরে আসা', num(r.returning))}${tile('গড় ভিজিট সময়', minutes(r.avgSeconds))}${tile('Bounce', r.bouncePercent + '%', 'এক পেজ দেখে চলে গেছে')}</div>
        ${card('কোন সময়ে ভিজিটর বেশি (ঘণ্টা)', columns(r.hours.map((h) => ({ period: String(h.name).padStart(2, '0'), count: h.count })), [{ key: 'count', label: 'ভিজিট', color: SERIES_1 }]))}
        <div class="grid cols-2">
          ${card('সবচেয়ে বেশি দেখা পেজ', ranking(r.pages))}${card('ট্রাফিক সোর্স', ranking(r.referrers))}
          ${card('ল্যান্ডিং পেজ', ranking(r.landings))}${card('দেশ', ranking(r.countries))}
          ${card('ডিভাইস', ranking(r.devices))}${card('ব্রাউজার', ranking(r.browsers))}${card('অপারেটিং সিস্টেম', ranking(r.systems))}
        </div>
        ${card('এখন যারা আছে', table(['দেশ', 'ডিভাইস', 'ব্রাউজার', 'ঢুকেছে', 'পেজ', 'সময়'], r.liveVisits.map((v) => [v.country, `${v.device} · ${v.os}`, v.browser, v.landing, v.pages, minutes(v.seconds)]), 'এই মুহূর্তে কেউ নেই।'))}
      </div>`);
    };
    $('[data-range]', view).onchange = load;
    await load();
    every(20000, () => load().catch(() => {}));
  }
});

// ---- Orders ----
async function orderDialog(id, reload) {
  const { order: o, events } = await api(`/orders/${id}`);
  const box = dialog(`Order #${o.orderCode}`, html`
    <div class="fields">
      <div><b>কাস্টমার</b><br>${customer(o)}</div><div><b>প্যাকেজ</b><br>${o.packageName} · ${money(o.price)}</div>
      <div><b>Player ID</b><br><button type="button" class="btn tiny mono" data-copy="${o.playerId}">${o.playerId} ⧉</button></div>
      <div><b>পেমেন্ট</b><br>${payment(o)} ${trx(o.trxId)}</div>
      <div><b>স্ট্যাটাস</b><br>${pill(o.status, STATUS_NAMES[o.status])}</div><div><b>তারিখ</b><br>${when(o.createdAt)}</div>
    </div>
    <h3>ইতিহাস ও নোট</h3>
    ${table(['সময়', 'অ্যাডমিন', 'ঘটনা'], events.map((e) => [when(e.at), e.admin, e.toStatus ? html`${e.fromStatus} → <b>${e.toStatus}</b>` : e.note]), 'কোনো ইতিহাস নেই।')}
    ${can('orders') ? html`<label class="field"><span>নতুন নোট</span><textarea name="note" rows="2"></textarea></label>
      <label class="field check"><input type="checkbox" name="notify"><span>কাস্টমারকে নোটিফিকেশন হিসেবে পাঠান</span></label>` : ''}`,
    can('orders') ? { submitLabel: 'নোট যোগ করুন', submit: async (b) => {
      await api(`/orders/${id}/notes`, { method: 'POST', body: { note: $('[name=note]', b).value, notify: $('[name=notify]', b).checked } });
      toast('নোট যোগ হয়েছে।');
      reload?.();
    } } : {});
  return box;
}

async function changeStatus(order, status) {
  if (status === 'Rejected' && !(await confirmBox('Reject করলে অর্ডারটি আর পরিবর্তন করা যাবে না। Wallet অর্ডারের টাকা ওয়ালেটে ফেরত যাবে। Reject করবেন?', 'Reject'))) return;
  let releaseTrx = false;
  if (status === 'Rejected' && !order.fromWallet) {
    // Keeping the TrxID locked is the safe answer, so it is chosen unless the box is ticked.
    releaseTrx = await new Promise((resolve) => {
      let value = false;
      dialog('TrxID আবার ব্যবহার করা যাবে?', html`<p>টাকা আপনার কাছে আছে কিন্তু ফেরত দেননি, তাহলেই টিক দিন। টাকা ফেরত দিয়েছেন বা টাকা আসেনি হলে টিক দেবেন না।</p>
        <label class="field check"><input type="checkbox" name="release"><span>কাস্টমার এই TrxID দিয়ে আবার অর্ডার করতে পারবে</span></label>`,
      { submit: (b) => { value = $('[name=release]', b).checked; }, submitLabel: 'ঠিক আছে' }).addEventListener('close', () => resolve(value));
    });
  }
  await api(`/orders/${order._id}/status`, { method: 'PATCH', body: { status, releaseTrx } });
  toast(`#${order.orderCode}: ${status}`);
}

// A file that spreadsheet programs open. A value that looks like a formula is kept as text.
function downloadCsv(name, heads, rows) {
  const cell = (v) => `"${String(v ?? '').replace(/^(?=[=+\-@\t\r])/, "'").replace(/"/g, '""')}"`;
  const blob = new Blob(['﻿' + [heads, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function exportAll(path, query) {
  const all = [];
  for (let page = 1; ; page++) {
    query.set('page', page);
    query.set('size', 1000);
    const data = await api(`${path}?${query}`);
    all.push(...data.rows);
    if (all.length >= data.total || !data.rows.length) return all;
  }
}

const dateFilters = [{ name: 'from', label: 'তারিখ থেকে', type: 'date' }, { name: 'to', label: 'পর্যন্ত', type: 'date' }, { name: 'client', label: 'কাস্টমার', placeholder: 'মোবাইল / Client ID' }];

PAGES.push({
  id: 'orders', title: 'অর্ডার', icon: '🧾', group: 'দোকান', perm: 'orders.view',
  show(view, [status = '']) {
    render(view, html`<div class="tabs">${[['', 'সব'], ...STATUSES.map((s) => [s, STATUS_NAMES[s]])].map(([v, l]) => html`<a class="${v === status ? 'on' : ''}" href="#/orders/${v}">${l}</a>`)}</div><div data-body></div>`);
    let rows = [];
    const list = listView($('[data-body]', view), {
      path: '/orders',
      filters: [{ name: 'q', label: 'খুঁজুন', placeholder: 'Order, Player ID, TrxID, ফোন' }, ...dateFilters,
        { name: 'status', label: 'স্ট্যাটাস', type: 'select', options: [['', 'সব'], ...STATUSES.map((s) => [s, STATUS_NAMES[s]])] }],
      actions: html`<button type="button" class="btn" data-export>⬇ Export CSV</button>`,
      draw: (data) => {
        rows = data.rows;
        return html`<div class="small muted">মোট ${num(data.total)} অর্ডার · ${money(data.amount)}</div>${table(['Order', 'Package', 'Player ID', 'পেমেন্ট', 'স্ট্যাটাস', ''], data.rows.map((o) => [
          html`<b>#${o.orderCode}</b><br>${customer(o)}<br><span class="small muted">${when(o.createdAt)}</span>`,
          html`${o.packageName}<br><b>${money(o.price)}</b>${o.rewardPaisa ? html`<br><span class="small good">রিওয়ার্ড ${money(o.rewardPaisa / 100)}${o.status === 'Rejected' ? ' (ফেরত)' : ''}</span>` : ''}`,
          html`<button type="button" class="btn tiny mono" data-copy="${o.playerId}">${o.playerId} ⧉</button>`,
          html`${payment(o)}<br>${trx(o.trxId)}`,
          can('orders') && o.status !== 'Rejected'
            ? html`<select data-status="${o._id}" aria-label="স্ট্যাটাস">${STATUSES.map((s) => html`<option ${s === o.status ? new Html('selected') : ''}>${s}</option>`)}</select>`
            : pill(o.status),
          html`<button type="button" class="btn tiny" data-open="${o._id}">বিস্তারিত</button>`
        ]), 'কোনো অর্ডার পাওয়া যায়নি।')}`;
      }
    });
    const select = $('.filters [name=status]', view);
    if (status) { select.value = status; list.load(); }
    view.addEventListener('change', async (e) => {
      const order = rows.find((r) => r._id === e.target.dataset.status);
      if (!order) return;
      const value = e.target.value;
      e.target.blur();
      try {
        await changeStatus(order, value);
      } finally {
        list.load();
      }
    });
    view.addEventListener('click', async (e) => {
      if (e.target.dataset.open) await orderDialog(e.target.dataset.open, list.load);
      if (e.target.dataset.export !== undefined) {
        const all = await exportAll('/orders', list.query());
        downloadCsv(`orders-${new Date().toISOString().slice(0, 10)}.csv`,
          ['Order', 'Date', 'Customer', 'Package', 'Price', 'Player ID', 'Method', 'Sent to', 'Sender', 'TrxID', 'Status'],
          all.map((o) => [o.orderCode, o.createdAt, o.phone || o.clientId, o.packageName, o.price, o.playerId, o.paymentMethod, o.payTo, o.senderNumber, o.trxId, o.status]));
      }
    });
    every(20000, () => list.load(true));
  }
});

// ---- Payments ----
PAGES.push({
  id: 'payments', title: 'Add Money রিকোয়েস্ট', icon: '💳', group: 'দোকান', perm: 'payments',
  show(view) {
    render(view, html`${can('wallet') ? html`<div class="card stack" data-add><h3>ম্যানুয়াল Add Money</h3>
        <div class="filters"><label>মোবাইল অথবা Client ID<input name="clientId"></label><label>টাকা<input name="amount" type="number" min="1"></label><label>নোট<input name="note"></label><button class="btn primary" data-add-money>টাকা যোগ করুন</button></div></div>` : ''}
      <p class="small muted">সাইট TrxID আসল কি না জানতে পারে না। Approve করার আগে অবশ্যই যে অ্যাপে টাকা এসেছে সেখানে মিলিয়ে নিন।</p><div data-body></div>`);
    const list = listView($('[data-body]', view), {
      path: '/payments',
      filters: [{ name: 'q', label: 'খুঁজুন', placeholder: 'TrxID, নম্বর, ফোন' }, ...dateFilters,
        { name: 'status', label: 'স্ট্যাটাস', type: 'select', options: [['', 'সব'], ['Pending', 'Pending'], ['Completed', 'Approved'], ['Rejected', 'Rejected']] }],
      actions: html`<button type="button" class="btn" data-export>⬇ Report CSV</button>`,
      draw: (data) => html`<div class="small muted">রিপোর্ট: ${num(data.total)} টি · ${money(data.amount)}</div>${table(['কাস্টমার', 'টাকা', 'পেমেন্ট', 'TrxID', 'সময়', 'অ্যাকশন'], data.rows.map((r) => [
        customer(r), html`<b class="good">${money(r.amount)}</b>`, html`${r.method} ${r.senderNumber}${r.payTo ? html`<br><span class="small muted">গেছে: ${r.payTo}</span>` : ''}`, trx(r.trxId), when(r.createdAt),
        r.status === 'Pending'
          ? html`<span class="row"><button class="btn tiny ok" data-review="approve" data-id="${r._id}">Approve</button><button class="btn tiny danger" data-review="reject" data-id="${r._id}">Reject</button></span>`
          : pill(r.status)
      ]), 'কোনো রিকোয়েস্ট নেই।')}`
    });
    view.addEventListener('click', async (e) => {
      const { review, id } = e.target.dataset;
      if (review) {
        e.target.disabled = true;
        if (await confirmBox(review === 'approve' ? 'টাকা হাতে পেয়েছেন? Approve করলে ওয়ালেটে টাকা যোগ হবে।' : 'রিকোয়েস্টটি Reject করবেন?', review === 'approve' ? 'Approve' : 'Reject', review !== 'approve')) {
          await api(`/wallet/${id}/review`, { method: 'POST', body: { action: review } });
          toast('হয়েছে।');
        }
        list.load();
      }
      if (e.target.dataset.addMoney !== undefined) {
        const box = $('[data-add]', view);
        const body = { clientId: $('[name=clientId]', box).value.trim(), amount: Number($('[name=amount]', box).value), note: $('[name=note]', box).value.trim() };
        if (!body.clientId) return toast('মোবাইল নম্বর অথবা Client ID দিন।', true);
        if (!(await confirmBox(`${body.clientId}-এর ওয়ালেটে ${money(body.amount)} যোগ করবেন?`, 'যোগ করুন', false))) return;
        await api('/wallet/add-money', { method: 'POST', body });
        $('[name=amount]', box).value = '';
        $('[name=note]', box).value = '';
        toast('ওয়ালেটে টাকা যোগ হয়েছে।');
        list.load();
      }
      if (e.target.dataset.export !== undefined) {
        const all = await exportAll('/payments', list.query());
        downloadCsv(`payments-${new Date().toISOString().slice(0, 10)}.csv`, ['Date', 'Customer', 'Amount', 'Method', 'Sent to', 'Sender', 'TrxID', 'Status'],
          all.map((r) => [r.createdAt, r.phone || r.clientId, r.amount, r.method, r.payTo, r.senderNumber, r.trxId, r.status]));
      }
    });
    every(20000, () => list.load(true));
  }
});

// ---- Payment methods ----
const ACTION_NAMES = { send: 'Send Money', payment: 'Payment (Merchant)', cashout: 'Cash Out (Agent)', bank: 'ব্যাংক ট্রান্সফার' };
const NEW_METHODS = {
  nagad: { name: 'Nagad', color: '#d9531e' },
  rocket: { name: 'Rocket', color: '#8c3494' },
  upay: { name: 'Upay', color: '#0b5394' },
  bank: { name: 'Bank', color: '#075985', action: 'bank' },
  custom: { name: '', color: '#6d28d9' }
};

function methodDialog(current, save) {
  const fields = [
    { name: 'name', label: 'নাম (কাস্টমার দেখবে)', required: true },
    { name: 'action', label: 'কীভাবে টাকা পাঠাবে', type: 'select', options: Object.entries(ACTION_NAMES) },
    { name: 'number', label: current.action === 'bank' ? 'অ্যাকাউন্ট নম্বর' : 'নম্বর (01XXXXXXXXX)', placeholder: '01XXXXXXXXX' },
    { name: 'confirm', label: 'নম্বর আবার লিখুন', help: 'নম্বর বদলালে বা নতুন দিলে লাগবে' },
    { name: 'color', label: 'রং', type: 'color' },
    { name: 'enabled', label: 'দোকানে চালু', type: 'checkbox' },
    { name: 'instructions', label: 'অতিরিক্ত নির্দেশনা (বাংলা)', type: 'textarea', rows: 2 },
    { name: 'instructionsEn', label: 'Extra instructions (English)', type: 'textarea', rows: 2 },
    { name: 'qr', label: 'QR কোডের ছবি (ঐচ্ছিক)', type: 'image' }
  ];
  dialog(current.name || 'নতুন পেমেন্ট মেথড', html`<p class="small warn">ভুল নম্বর দিলে কাস্টমারের টাকা অন্যের কাছে যাবে। নম্বরটি ভালো করে মিলিয়ে নিন।</p>${form(fields, current)}`, {
    submit: async (b) => {
      const { confirm, ...next } = readForm(b, fields);
      next.number = next.number.trim();
      if (next.number !== current.number && next.number && confirm.trim() !== next.number) throw new Error('নম্বর দুইবার একই লিখুন।');
      await save({ ...current, ...next }, confirm.trim());
    }
  });
}

PAGES.push({
  id: 'paymethods', title: 'পেমেন্ট মেথড', icon: '💰', group: 'দোকান', perm: 'settings',
  async show(view) {
    let { value } = await getSettings('payment');
    const store = async (change, confirm) => {
      await putSettings('payment', { value: change, confirm });
      ({ value } = await getSettings('payment'));
      toast('সেভ হয়েছে। দোকানে এখনই দেখা যাবে।');
      draw();
    };
    const saveMethod = (method, confirm) => {
      const methods = value.methods.some((m) => m.id === method.id)
        ? value.methods.map((m) => (m.id === method.id ? method : m))
        : [...value.methods, method];
      return store({ methods }, { [method.id]: confirm });
    };
    const options = [
      { name: 'walletEnabled', label: 'ওয়ালেট দিয়ে কেনা চালু', type: 'checkbox' },
      { name: 'addMoneyEnabled', label: 'Add Money চালু', type: 'checkbox' },
      { name: 'minTopUp', label: 'সর্বনিম্ন Add Money (৳)', type: 'number', min: 10 },
      { name: 'instructions', label: 'সব মেথডের সাধারণ নির্দেশনা (বাংলা)', type: 'textarea', rows: 2 },
      { name: 'instructionsEn', label: 'Instructions for every method (English)', type: 'textarea', rows: 2 }
    ];
    function draw() {
      const live = value.methods.filter((m) => m.enabled).length;
      const missing = Object.entries(NEW_METHODS).filter(([id]) => id === 'custom' || id === 'bank' || !value.methods.some((m) => m.id === id));
      render(view, html`<p class="muted">কাস্টমার যেসব উপায়ে টাকা পাঠাতে পারবে। ${num(live)} টি চালু আছে।</p>
        <div class="grid methods">${value.methods.map((m, i) => html`<div class="card method ${m.enabled ? '' : 'is-off'}" data-id="${m.id}">
          <div class="row between nowrap">
            <div class="row nowrap grow"><span class="swatch" data-color="${m.color}">${m.name.slice(0, 1)}</span>
              <div class="grow"><b>${m.name}</b><div class="small muted">${ACTION_NAMES[m.action]}</div></div></div>
            <input type="checkbox" class="switch" data-toggle ${m.enabled ? new Html('checked') : ''} aria-label="${m.name} চালু">
          </div>
          <div class="method-number mono">${m.number || html`<span class="muted small">নম্বর দেওয়া হয়নি</span>`}</div>
          <div class="row nowrap"><button type="button" class="btn grow" data-edit>${m.number ? 'এডিট' : 'নম্বর দিন'}</button>
            <button type="button" class="btn" data-move="-1" aria-label="উপরে" ${i === 0 ? new Html('disabled') : ''}>↑</button>
            <button type="button" class="btn" data-move="1" aria-label="নিচে" ${i === value.methods.length - 1 ? new Html('disabled') : ''}>↓</button>
            <button type="button" class="btn danger" data-remove aria-label="মুছুন">✕</button></div>
        </div>`)}</div>
        <div class="card stack"><h3>+ নতুন মেথড যোগ করুন</h3><div class="row">${missing.map(([id, m]) => html`<button type="button" class="btn" data-new="${id}">${m.name || 'অন্য কিছু'}</button>`)}</div></div>
        <form class="card stack" data-options><h3>ওয়ালেট ও Add Money</h3>${form(options, value)}<div class="row"><button class="btn primary">সেভ করুন</button></div></form>
        <p class="small muted">সব টাকা BDT (৳), পূর্ণ সংখ্যায়। সাইট TrxID আসল কি না জানতে পারে না, তাই অর্ডার Completed বা Add Money Approve করার আগে টাকা এসেছে কি না দেখে নিন।</p>`);
      // Colours are set from code because the page's security rules are strict about inline HTML.
      $$('[data-color]', view).forEach((node) => { node.style.background = node.dataset.color; });
      $('[data-options]', view).onsubmit = async (e) => {
        e.preventDefault();
        await store(readForm(e.target, options));
      };
    }
    draw();
    view.addEventListener('click', async (e) => {
      const button = e.target.closest('button');
      if (!button) return;
      const id = button.closest('[data-id]')?.dataset.id;
      const method = value.methods.find((m) => m.id === id);
      if (button.dataset.new) {
        const preset = button.dataset.new;
        const unique = preset === 'custom' || preset === 'bank' ? preset.slice(0, 4) + Math.random().toString(36).slice(2, 8) : preset;
        methodDialog({ id: unique, number: '', action: 'send', enabled: true, instructions: '', instructionsEn: '', qr: '', ...NEW_METHODS[preset] }, saveMethod);
      } else if (!method) return;
      else if (button.dataset.edit !== undefined) methodDialog(method, saveMethod);
      else if (button.dataset.move) {
        const methods = [...value.methods];
        const from = methods.indexOf(method);
        methods.splice(from + Number(button.dataset.move), 0, methods.splice(from, 1)[0]);
        await store({ methods });
      } else if (button.dataset.remove !== undefined) {
        if (value.methods.length === 1) return toast('অন্তত একটি মেথড রাখুন। বন্ধ করতে চাইলে সুইচ বন্ধ করুন।', true);
        if (!(await confirmBox(`${method.name} মুছবেন? পুরোনো অর্ডারে এর নাম থেকে যাবে।`, 'মুছুন'))) return;
        await store({ methods: value.methods.filter((m) => m !== method) });
      }
    });
    view.addEventListener('change', async (e) => {
      if (e.target.dataset.toggle === undefined) return;
      const method = value.methods.find((m) => m.id === e.target.closest('[data-id]').dataset.id);
      const enabled = e.target.checked;
      if (enabled && !method.number) {
        e.target.checked = false;
        return methodDialog({ ...method, enabled: true }, saveMethod);
      }
      try {
        await store({ methods: value.methods.map((m) => (m === method ? { ...m, enabled } : m)) });
      } catch (err) {
        e.target.checked = !enabled;
        toast(err.message, true);
      }
    });
  }
});

// ---- Customers ----
const LEDGER_NAMES = { opening: 'শুরুর ব্যালেন্স', purchase: 'কেনাকাটা', order_status: 'রিফান্ড / রিওয়ার্ড', topup: 'Add Money', admin_add: 'অ্যাডমিন যোগ', admin_deduct: 'অ্যাডমিন কর্তন', merge: 'Guest থেকে', '': 'অন্যান্য' };

async function userPage(view, id) {
  const d = await api(`/users/${id}`);
  const u = d.user;
  render(view, html`<div class="row"><a class="btn tiny" href="#/users">‹ সব ইউজার</a></div>
    <div class="card row between"><div><h2>📱 ${u.phone}</h2><div class="small muted">রেজিস্ট্রেশন ${when(u.createdAt)} · শেষ লগইন ${when(u.lastLogin)} · ${u.devices} টি ডিভাইসে লগইন</div>
        ${u.blocked ? html`<div class="bad">ব্লক করা: ${u.blockReason}</div>` : ''}</div>
      <div class="row"><button class="btn ${u.blocked ? 'ok' : 'danger'}" data-block>${u.blocked ? 'Unblock' : 'Block'}</button><button class="btn" data-reset>পাসওয়ার্ড রিসেট</button></div></div>
    <div class="grid tiles">${tile('ওয়ালেট', money(d.wallet.balance), d.wallet.rewardPaisa ? `+ ${d.wallet.rewardPaisa} পয়সা` : '')}${tile('অর্ডার', num(d.orders.length))}</div>
    ${can('wallet') ? html`<div class="card row"><button class="btn ok" data-wallet="add">+ ব্যালেন্স যোগ</button><button class="btn danger" data-wallet="deduct">− ব্যালেন্স কাটুন</button></div>` : ''}
    <div class="card stack"><h3>Transaction Ledger</h3>${table(['সময়', 'ধরন', 'পরিবর্তন', 'ব্যালেন্স', 'কারণ', 'কে'], d.ledger.map((l) => [when(l.at), LEDGER_NAMES[l.type] || l.type, html`<b class="${l.delta < 0 ? 'bad' : 'good'}">${l.delta > 0 ? '+' : ''}${l.delta}</b>`, money(l.balanceAfter), l.reason, l.actor]), 'কোনো লেনদেন নেই।')}</div>
    <div class="card stack"><h3>অর্ডার ইতিহাস</h3>${table(['Order', 'Package', 'Player ID', 'Status', 'সময়'], d.orders.map((o) => [`#${o.orderCode}`, `${o.packageName} · ৳${o.price}`, o.playerId, pill(o.status), when(o.createdAt)]), 'কোনো অর্ডার নেই।')}</div>
    <div class="card stack"><h3>Add Money রিকোয়েস্ট</h3>${table(['টাকা', 'TrxID', 'Status', 'সময়'], d.requests.map((r) => [money(r.amount), r.trxId, pill(r.status), when(r.createdAt)]), 'কোনো রিকোয়েস্ট নেই।')}</div>`);

  $('[data-block]', view).onclick = () => {
    if (u.blocked) return api(`/users/${id}/block`, { method: 'POST', body: { blocked: false } }).then(() => userPage(view, id));
    dialog('ইউজার ব্লক', html`${form([{ name: 'reason', label: 'কারণ', wide: true, required: true }])}<p class="small muted">ব্লক করলে সব ডিভাইস থেকে লগআউট হবে এবং আর লগইন করতে পারবে না।</p>`, {
      submitLabel: 'Block', danger: true,
      submit: async (b) => { await api(`/users/${id}/block`, { method: 'POST', body: { blocked: true, reason: $('[name=reason]', b).value } }); userPage(view, id); }
    });
  };
  $('[data-reset]', view).onclick = () => resetCode(u.phone);
  $$('[data-wallet]', view).forEach((button) => {
    button.onclick = () => {
      const direction = button.dataset.wallet;
      const fields = [{ name: 'amount', label: 'টাকা', type: 'number', min: 1, required: true }, { name: 'reason', label: 'কারণ (ledger-এ থাকবে)', required: true }];
      dialog(direction === 'add' ? 'ব্যালেন্স যোগ' : 'ব্যালেন্স কাটুন', form(fields), {
        submit: async (b) => {
          await api(`/users/${id}/wallet`, { method: 'POST', body: { direction, ...readForm(b, fields) } });
          toast('ওয়ালেট আপডেট হয়েছে।');
          userPage(view, id);
        }
      });
    };
  });
}

async function resetCode(phone) {
  if (!(await confirmBox(`${phone} অ্যাকাউন্টের জন্য নতুন রিসেট কোড তৈরি করবেন?`, 'তৈরি করুন', false))) return;
  const { code } = await api('/reset-code', { method: 'POST', body: { phone } });
  dialog('রিসেট কোড', html`<p class="bad"><b>কোডটি শুধু ${phone} নম্বরের WhatsApp-এ পাঠাবেন। অন্য কাউকে দিলে সে ওয়ালেটের টাকা নিতে পারবে।</b></p>
    <p>কোড: <b class="mono" style="font-size:22px;user-select:all">${code}</b> (১ ঘণ্টা, একবার)</p>
    <p><a href="https://wa.me/88${phone}" target="_blank" rel="noopener noreferrer">${phone} নম্বরের WhatsApp খুলুন</a></p>`);
}

PAGES.push({
  id: 'users', title: 'কাস্টমার', icon: '👥', group: 'দোকান', perm: 'users',
  show(view, [id]) {
    if (id) return userPage(view, id);
    listView(view, {
      path: '/users',
      filters: [{ name: 'q', label: 'খুঁজুন', placeholder: 'মোবাইল নম্বর' }],
      draw: (data) => table(['মোবাইল', 'ওয়ালেট', 'অর্ডার', 'মোট খরচ', 'রেজিস্ট্রেশন', 'অবস্থা', ''], data.rows.map((u) => [
        u.phone, money(u.balance), num(u.orders), money(u.spent), when(u.createdAt),
        u.blocked ? pill('off', 'Blocked') : pill('on', 'Active'), html`<a class="btn tiny" href="#/users/${u.id}">প্রোফাইল</a>`
      ]), 'কোনো ইউজার নেই।')
    });
  }
});

// ---- Products ----
async function packageDialog(pack, categories, reload) {
  const fields = [
    { name: 'name', label: 'নাম', required: true, help: '"115 Diamond" ধরনের নাম দিলে ডায়মন্ডের ছবি ও সাশ্রয় নিজে থেকে দেখাবে' },
    { name: 'category', label: 'ক্যাটাগরি', type: 'select', options: categories.map((c) => [c.id, c.title]) },
    { name: 'price', label: 'দাম (৳)', type: 'number', min: 1, required: true },
    { name: 'discountPrice', label: 'ডিসকাউন্ট দাম (খালি = নেই)', type: 'number', min: 1 },
    { name: 'stock', label: 'স্টক (খালি = সীমাহীন)', type: 'number', min: 0 },
    { name: 'sort', label: 'ক্রম (ছোট আগে)', type: 'number', min: 0, def: 0 },
    { name: 'label', label: 'অফার ব্যাজ (যেমন: HOT)' },
    { name: 'description', label: 'বর্ণনা', wide: true },
    { name: 'image', label: 'ছবি (খালি = ডিফল্ট)', type: 'image' },
    { name: 'featured', label: 'Featured', type: 'checkbox' },
    { name: 'active', label: 'Active (দোকানে দেখাবে)', type: 'checkbox', def: true }
  ];
  dialog(pack ? 'প্রোডাক্ট এডিট' : 'নতুন প্রোডাক্ট', form(fields, pack || {}), {
    submit: async (b) => {
      await api(pack ? `/packages/${pack._id}` : '/packages', { method: pack ? 'PATCH' : 'POST', body: readForm(b, fields) });
      toast('সেভ হয়েছে।');
      reload();
    }
  });
}

function categoryDialog(category, reload) {
  const fields = [
    ...(category ? [] : [{ name: 'id', label: 'আইডি (a-z, 0-9, -)', required: true }]),
    { name: 'title', label: 'নাম', required: true }, { name: 'badge', label: 'বাংলা লেবেল' }, { name: 'badgeEn', label: 'English label' },
    { name: 'sort', label: 'ক্রম', type: 'number', min: 0, def: 0 }, { name: 'icon', label: 'আইকন', type: 'image' },
    { name: 'background', label: 'ব্যাকগ্রাউন্ড ছবি', type: 'image' }, { name: 'active', label: 'দোকানে দেখাবে', type: 'checkbox', def: true }
  ];
  dialog(category ? 'ক্যাটাগরি এডিট' : 'নতুন ক্যাটাগরি', form(fields, category || {}), {
    submit: async (b) => {
      await api(category ? `/categories/${category.id}` : '/categories', { method: category ? 'PATCH' : 'POST', body: readForm(b, fields) });
      toast('সেভ হয়েছে।');
      reload();
    }
  });
}

PAGES.push({
  id: 'products', title: 'প্রোডাক্ট', icon: '💎', group: 'দোকান', perm: 'products',
  async show(view, [tab]) {
    const categories = await api('/categories');
    render(view, html`<div class="tabs"><a class="${tab ? '' : 'on'}" href="#/products">প্যাকেজ</a><a class="${tab ? 'on' : ''}" href="#/products/categories">ক্যাটাগরি</a></div><div data-body></div>`);
    const body = $('[data-body]', view);
    if (tab === 'categories') {
      render(body, html`<div class="card stack"><div class="row"><button class="btn primary" data-new>+ নতুন ক্যাটাগরি</button></div>
        ${table(['', 'নাম', 'আইডি', 'প্যাকেজ', 'ক্রম', 'অবস্থা', ''], categories.map((c) => [html`<img class="thumb" src="${c.icon}" alt="">`, html`${c.title}<br><span class="small muted">${c.badge}</span>`, c.id, c.packages, c.sort,
          c.active ? pill('on', 'Active') : pill('off', 'Hidden'),
          html`<span class="row"><button class="btn tiny" data-edit="${c.id}">Edit</button><button class="btn tiny danger" data-delete="${c.id}">Delete</button></span>`]))}</div>`);
      body.onclick = async (e) => {
        if (e.target.dataset.new !== undefined) categoryDialog(null, route);
        if (e.target.dataset.edit) categoryDialog(categories.find((c) => c.id === e.target.dataset.edit), route);
        if (e.target.dataset.delete && (await confirmBox('ক্যাটাগরিটি মুছবেন?', 'মুছুন'))) {
          await api(`/categories/${e.target.dataset.delete}`, { method: 'DELETE' });
          route();
        }
      };
      return;
    }
    let rows = [];
    const list = listView(body, {
      path: '/packages',
      size: 50,
      filters: [{ name: 'q', label: 'খুঁজুন', placeholder: 'নাম' },
        { name: 'category', label: 'ক্যাটাগরি', type: 'select', options: [['', 'সব'], ...categories.map((c) => [c.id, c.title])] }],
      actions: html`<button type="button" class="btn primary" data-new>+ নতুন প্রোডাক্ট</button>`,
      draw: (data) => {
        rows = data.rows;
        return table(['', 'নাম', 'ক্যাটাগরি', 'দাম', 'স্টক', 'ক্রম', 'অবস্থা', ''], data.rows.map((p) => [
          p.image ? html`<img class="thumb" src="${p.image}" alt="">` : '', html`${p.name}${p.featured ? ' ★' : ''}${p.label ? html` <span class="pill">${p.label}</span>` : ''}`, p.category,
          html`<span class="row" style="flex-wrap:nowrap"><input type="number" min="1" value="${p.price}" data-price="${p._id}" style="width:90px" aria-label="দাম"><button class="btn tiny" data-save="${p._id}">Save</button></span>${p.discountPrice ? html`<span class="small good">এখন ${money(p.discountPrice)}</span>` : ''}`,
          p.stock ?? '∞', p.sort,
          html`<button class="btn tiny ${p.active ? 'ok' : 'danger'}" data-toggle="${p._id}">${p.active ? 'Active' : 'Inactive'}</button>`,
          html`<span class="row" style="flex-wrap:nowrap"><button class="btn tiny" data-edit="${p._id}">Edit</button><button class="btn tiny" data-copy-pack="${p._id}">Duplicate</button><button class="btn tiny danger" data-delete="${p._id}">Delete</button></span>`
        ]), 'কোনো প্যাকেজ নেই।');
      }
    });
    body.addEventListener('click', async (e) => {
      const d = e.target.dataset;
      const find = (id) => rows.find((p) => p._id === id);
      if (d.new !== undefined) return packageDialog(null, categories, list.load);
      if (d.edit) return packageDialog(find(d.edit), categories, list.load);
      if (d.save) await api(`/packages/${d.save}`, { method: 'PATCH', body: { price: Number($(`[data-price="${d.save}"]`, body).value) } });
      else if (d.toggle) await api(`/packages/${d.toggle}`, { method: 'PATCH', body: { active: !find(d.toggle).active } });
      else if (d.copyPack) await api(`/packages/${d.copyPack}/duplicate`, { method: 'POST', body: {} });
      else if (d.delete && (await confirmBox(`"${find(d.delete).name}" মুছবেন? পুরোনো অর্ডার থেকে যাবে।`, 'মুছুন'))) await api(`/packages/${d.delete}`, { method: 'DELETE' });
      else return;
      toast('হয়েছে।');
      list.load();
    });
  }
});
