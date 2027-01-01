// Admin accounts, security logs and backups.
const ROLE_NAMES = { super_admin: 'Super Admin', manager: 'Manager', order_manager: 'Order Manager', support_manager: 'Support Manager' };
const PERMISSION_NAMES = {
  dashboard: 'ড্যাশবোর্ড', analytics: 'অ্যানালিটিক্স', orders: 'অর্ডার পরিচালনা', 'orders.view': 'অর্ডার দেখা', payments: 'পেমেন্ট',
  wallet: 'ওয়ালেট বদল', users: 'কাস্টমার', products: 'প্রোডাক্ট', content: 'ওয়েবসাইট কনটেন্ট', settings: 'সেটিংস', backups: 'ব্যাকআপ'
};

function adminDialog(admin, data, reload) {
  const fields = [
    ...(admin ? [] : [{ name: 'username', label: 'Username (a-z, 0-9)', required: true }]),
    { name: 'name', label: 'নাম' },
    { name: 'role', label: 'Role', type: 'select', options: Object.keys(data.roles).map((r) => [r, ROLE_NAMES[r]]) },
    { name: 'password', label: admin ? 'নতুন পাসওয়ার্ড (খালি = আগেরটা)' : 'পাসওয়ার্ড (কমপক্ষে ১০ অক্ষর)', type: 'password', required: !admin },
    ...(admin ? [{ name: 'active', label: 'অ্যাকাউন্ট চালু', type: 'checkbox' }] : []),
    { name: 'custom', label: 'আলাদা Permission দিন', type: 'checkbox' }
  ];
  const chosen = admin?.permissions || data.roles[admin?.role || 'order_manager'];
  const box = dialog(admin ? `@${admin.username}` : 'নতুন অ্যাডমিন',
    html`${form(fields, admin ? { ...admin, custom: Boolean(admin.permissions) } : { role: 'order_manager' })}
      <div class="checks" data-permissions>${data.permissions.map((p) => html`<label class="field check"><input type="checkbox" value="${p}" ${chosen.includes(p) ? new Html('checked') : ''}><span>${PERMISSION_NAMES[p]}</span></label>`)}</div>`,
    {
      submit: async (b) => {
        const { username, password, custom, active, ...body } = readForm(b, fields);
        const name = admin?.username || username.trim().toLowerCase();
        if (password && password.length < 10) throw new Error('পাসওয়ার্ড কমপক্ষে ১০ অক্ষরের দিন।');
        body.permissions = custom ? $$('[data-permissions] input:checked', b).map((i) => i.value) : null;
        if (password) body.passkey = await passkey(name, password);
        await api(admin ? `/admins/${admin.id}` : '/admins', {
          method: admin ? 'PATCH' : 'POST', body: admin ? { ...body, active } : { ...body, username: name }
        });
        toast('সেভ হয়েছে।');
        reload();
      }
    });
  const sync = () => $('[data-permissions]', box).classList.toggle('hidden', !$('[name=custom]', box).checked);
  $('[name=custom]', box).onchange = sync;
  sync();
}

PAGES.push({
  id: 'security', title: 'নিরাপত্তা ও অ্যাডমিন', icon: '🔐', group: 'সিস্টেম',
  async show(view, [tab = 'account']) {
    const tabs = [['account', 'আমার অ্যাকাউন্ট'], ...(can('security') ? [['admins', 'অ্যাডমিন ও Role'], ['activity', 'Activity Log'], ['logins', 'Login History']] : [])];
    render(view, html`<div class="tabs">${tabs.map(([v, l]) => html`<a class="${v === tab ? 'on' : ''}" href="#/security/${v}">${l}</a>`)}</div><div class="stack" data-body></div>`);
    const body = $('[data-body]', view);
    if (tab === 'admins' && can('security')) {
      const data = await api('/admins');
      render(body, html`<div class="card stack"><div class="row between"><button class="btn primary" data-new>+ নতুন অ্যাডমিন</button><span class="small muted">Owner “${data.owner}” সবসময় Super Admin, Cloudflare secret দিয়ে।</span></div>
        ${table(['Username', 'নাম', 'Role', 'অবস্থা', 'শেষ লগইন', ''], data.admins.map((a) => [a.username, a.name, html`${ROLE_NAMES[a.role]}${a.permissions ? ' (custom)' : ''}`, a.active ? pill('on', 'Active') : pill('off', 'Disabled'), when(a.lastLogin),
          html`<span class="row"><button class="btn tiny" data-edit="${a.id}">Edit</button><button class="btn tiny danger" data-delete="${a.id}">Delete</button></span>`]), 'আর কোনো অ্যাডমিন নেই।')}</div>
        <div class="card stack"><h3>Role অনুযায়ী Permission</h3>${table(['Permission', ...Object.keys(data.roles).map((r) => ROLE_NAMES[r])], data.permissions.map((p) => [PERMISSION_NAMES[p], ...Object.values(data.roles).map((list) => (list.includes(p) ? '✓' : ''))]))}</div>`);
      body.onclick = async (e) => {
        const d = e.target.dataset;
        if (d.new !== undefined) adminDialog(null, data, route);
        if (d.edit) adminDialog(data.admins.find((a) => a.id === d.edit), data, route);
        if (d.delete && (await confirmBox('অ্যাডমিনটি মুছবেন?', 'মুছুন'))) { await api(`/admins/${d.delete}`, { method: 'DELETE' }); route(); }
      };
      return;
    }
    if (tab === 'activity' || tab === 'logins') {
      const logins = tab === 'logins';
      listView(body, {
        path: '/logs',
        filters: logins ? [{ name: 'kind', label: 'ধরন', type: 'select', options: [['logins', 'Login']] }] : [],
        draw: (data) => logins
          ? table(['সময়', 'Username', 'ফলাফল', 'IP', 'ডিভাইস'], data.rows.map((r) => [when(r.at), r.username, r.ok ? pill('on', 'সফল') : pill('off', 'ব্যর্থ'), r.ip, html`<span class="small wrap">${r.agent}</span>`]))
          : table(['সময়', 'অ্যাডমিন', 'কাজ', 'লক্ষ্য', 'বিস্তারিত', 'IP'], data.rows.map((r) => [when(r.at), r.admin, r.action, r.target, html`<span class="small wrap">${r.detail}</span>`, r.ip]))
      });
      return;
    }
    const sessions = await api('/sessions');
    const fields = [{ name: 'current', label: 'বর্তমান পাসওয়ার্ড', type: 'password', required: true }, { name: 'next', label: 'নতুন পাসওয়ার্ড (কমপক্ষে ১০ অক্ষর)', type: 'password', required: true }];
    render(body, html`
      <div class="card stack"><h3>পাসওয়ার্ড</h3>${me.owner
        ? html`<p>Owner-এর পাসওয়ার্ড বদলাতে: Cloudflare → Workers & Pages → store → Settings → Variables and secrets → <b>ADMIN_PASS</b>। দৈনিক কাজের জন্য আলাদা অ্যাডমিন অ্যাকাউন্ট ব্যবহার করা ভালো।</p>`
        : html`<form class="stack" data-password>${form(fields)}<div><button class="btn primary">পাসওয়ার্ড বদলান</button></div></form>`}</div>
      <div class="card stack"><div class="row between"><h3>সক্রিয় Session</h3><button class="btn danger" data-end>অন্য সব ডিভাইস থেকে Logout</button></div>
        ${table(['ডিভাইস', 'IP', 'শুরু', 'মেয়াদ'], sessions.map((s) => [html`<span class="small wrap">${s.agent}</span> ${s.current ? pill('on', 'এই ডিভাইস') : ''}`, s.ip, when(s.createdAt), when(s.expiresAt)]))}</div>`);
    const password = $('[data-password]', body);
    if (password) {
      password.onsubmit = async (e) => {
        e.preventDefault();
        const { current, next } = readForm(password, fields);
        if (next.length < 10) return toast('পাসওয়ার্ড কমপক্ষে ১০ অক্ষরের দিন।', true);
        await api('/password', { method: 'POST', body: { current: await passkey(me.username, current), passkey: await passkey(me.username, next) } });
        toast('পাসওয়ার্ড বদলানো হয়েছে।');
        route();
      };
    }
    $('[data-end]', body).onclick = async () => { await api('/sessions/end-others', { method: 'POST', body: {} }); route(); };
  }
});

// ---- Backups ----
const SCOPE_NAMES = { full: 'সম্পূর্ণ Database', settings: 'Website Settings', products: 'Products', users: 'User Data', orders: 'Orders ও Payments' };
const KIND_NAMES = { manual: 'Manual', auto: 'Automatic', 'pre-restore': 'Restore-এর আগে', imported: 'আপলোড করা' };

async function importFile(file) {
  const data = JSON.parse(await file.text());
  if (data.shop !== 'dsbd' || !Array.isArray(data.chunks)) throw new Error('এটি এই দোকানের ব্যাকআপ ফাইল নয়।');
  const { id } = await api('/backups/import', { method: 'POST', body: { step: 'start', scope: data.scope } });
  const seq = {};
  for (const chunk of data.chunks) {
    seq[chunk.table] = (seq[chunk.table] ?? -1) + 1;
    await api('/backups/import', { method: 'POST', body: { step: 'piece', id, table: chunk.table, rows: chunk.rows, seq: seq[chunk.table] } });
  }
  await api('/backups/import', { method: 'POST', body: { step: 'finish', id } });
}

function restoreDialog(backup, reload) {
  const fields = [
    { name: 'mode', label: 'কী রিস্টোর করবেন', type: 'select', wide: true, options: [['content', 'সেটিংস, পেজ, ব্যানার, ছবি, প্রোডাক্ট (আগের অবস্থায় ফিরবে)'], ['recover', 'হারানো কাস্টমার ও অর্ডার ফিরিয়ে আনা (কিছু বদলাবে না)']] },
    { name: 'confirm', label: 'নিশ্চিত করতে RESTORE লিখুন', wide: true, required: true }
  ];
  dialog('ব্যাকআপ রিস্টোর', html`<p>${when(backup.createdAt)} · ${SCOPE_NAMES[backup.scope]}</p>
    <p class="small">রিস্টোরের আগে বর্তমান ডেটার সম্পূর্ণ ব্যাকআপ নিজে থেকে নেওয়া হবে। <b>ওয়ালেট ব্যালেন্স কখনো রিস্টোর করা হয় না</b>, যাতে টাকা দুইবার তৈরি না হয়।</p>${form(fields)}`, {
    submitLabel: 'Restore', danger: true,
    submit: async (b) => {
      await api(`/backups/${backup.id}/restore`, { method: 'POST', body: readForm(b, fields) });
      toast('রিস্টোর হয়েছে।');
      reload();
    }
  });
}

PAGES.push({
  id: 'backups', title: 'ব্যাকআপ', icon: '🗄️', group: 'সিস্টেম', perm: 'backups',
  async show(view) {
    const backups = await api('/backups');
    render(view, html`<div class="card stack"><div class="row"><select data-scope style="width:auto" aria-label="ধরন">${Object.entries(SCOPE_NAMES).map(([v, l]) => html`<option value="${v}">${l}</option>`)}</select>
        <button class="btn primary" data-make>ব্যাকআপ নিন</button><label class="btn">ফাইল থেকে আপলোড<input type="file" accept="application/json" data-file hidden></label></div>
      <p class="small muted">ব্যাকআপ Database-এর ভেতরেই থাকে। Database নষ্ট হলেও বাঁচার জন্য নিয়মিত <b>Download</b> করে নিরাপদ জায়গায় রাখুন। ফাইলে কাস্টমারদের তথ্য থাকে, কাউকে দেবেন না। Automatic Backup: সেটিংস → Website।</p></div>
      <div class="card">${table(['সময়', 'ধরন', 'উৎস', 'আকার', 'যাচাই', ''], backups.map((b) => [when(b.createdAt), html`${SCOPE_NAMES[b.scope]}<br><span class="small muted">${Object.entries(b.manifest).filter(([, n]) => n).map(([t, n]) => `${t}: ${n}`).join(', ')}</span>`,
        html`${KIND_NAMES[b.kind]}<br><span class="small muted">${b.createdBy}</span>`, `${Math.ceil(b.size / 1024)} KB`, b.verified ? pill('on', 'Verified') : pill('off', 'ব্যর্থ / অসম্পূর্ণ'),
        html`<span class="row"><a class="btn tiny" href="/api/admin/backups/${b.id}/download">Download</a><button class="btn tiny" data-verify="${b.id}">Verify</button><button class="btn tiny" data-restore="${b.id}">Restore</button><button class="btn tiny danger" data-delete="${b.id}">✕</button></span>`]), 'এখনো কোনো ব্যাকআপ নেই।')}</div>`);
    $('[data-file]', view).onchange = async (e) => {
      await importFile(e.target.files[0]);
      toast('ফাইল আপলোড হয়েছে।');
      route();
    };
    view.addEventListener('click', async (e) => {
      const d = e.target.dataset;
      if (d.make !== undefined) {
        e.target.disabled = true;
        await api('/backups', { method: 'POST', body: { scope: $('[data-scope]', view).value } });
        toast('ব্যাকআপ নেওয়া হয়েছে।');
        route();
      }
      if (d.verify) {
        const { ok } = await api(`/backups/${d.verify}/verify`, { method: 'POST', body: {} });
        toast(ok ? 'ব্যাকআপ ঠিক আছে।' : 'ব্যাকআপে সমস্যা!', !ok);
        route();
      }
      if (d.restore) restoreDialog(backups.find((b) => b.id === d.restore), route);
      if (d.delete && (await confirmBox('ব্যাকআপটি মুছবেন?', 'মুছুন'))) { await api(`/backups/${d.delete}`, { method: 'DELETE' }); route(); }
    });
  }
});
