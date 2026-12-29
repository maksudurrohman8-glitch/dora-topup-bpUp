// Design, home page and pages, banners, SEO, support, texts, images and settings.
const getSettings = (key) => api(`/settings/${key}`);
const putSettings = (key, body) => api(`/settings/${key}`, { method: 'PUT', body });

// ---- Preview of the real shop with the saved draft ----
function previewBox(path = '/') {
  return html`<div class="card stack preview mobile"><div class="row between"><b>Live Preview (Draft)</b>
    <span class="row">${[['mobile', '📱'], ['tablet', 'Tablet'], ['desktop', 'Desktop']].map(([size, label]) => html`<button type="button" class="btn tiny" data-size="${size}">${label}</button>`)}<button type="button" class="btn tiny" data-reload aria-label="রিলোড">⟳</button></span></div>
    <div class="frame"><iframe src="${path}?preview=1" title="preview" data-preview></iframe></div></div>`;
}
document.addEventListener('click', (e) => {
  const box = e.target.closest('.preview');
  if (!box) return;
  if (e.target.dataset.size) box.className = `card stack preview ${e.target.dataset.size}`;
  if (e.target.dataset.reload !== undefined) reloadPreview();
});
const reloadPreview = () => $$('[data-preview]').forEach((frame) => { frame.src = frame.getAttribute('src'); });

// ---- Design ----
const color = (name, label) => ({ name, label, type: 'color' });
const range = (name, label, min, max) => ({ name, label: `${label} (${min}–${max})`, type: 'number', min, max });
function designGroups(fonts) {
  const select = (name, label, options) => ({ name, label, type: 'select', options });
  return [
    ['ব্র্যান্ডিং', [{ name: 'siteName', label: 'Website Name' }, { name: 'tagline', label: 'Tagline' }, { name: 'logo', label: 'Logo', type: 'image' }, { name: 'favicon', label: 'Favicon', type: 'image' },
      select('mode', 'ডিফল্ট থিম', [['dark', 'Dark'], ['light', 'Light']]), { name: 'modeToggle', label: 'কাস্টমার Light/Dark বদলাতে পারবে', type: 'checkbox' }]],
    ['রং (Dark)', [color('brand', 'Primary'), color('secondary', 'Secondary'), color('page', 'Background'), color('ink', 'Text'), color('muted', 'হালকা Text'), color('card', 'Card Background'), color('raise', 'Highlight Background'), color('line', 'Border'), color('header', 'Header'), color('footer', 'Footer'), color('button1', 'Button (শুরু)'), color('button2', 'Button (শেষ)'), color('buttonText', 'Button Text')]],
    ['রং (Light)', [color('lightBrand', 'Primary'), color('lightPage', 'Background'), color('lightInk', 'Text'), color('lightMuted', 'হালকা Text'), color('lightCard', 'Card'), color('lightRaise', 'Highlight'), color('lightLine', 'Border'), color('lightHeader', 'Header')]],
    ['Typography', [select('font', 'Body Font', fonts), select('headingFont', 'Heading Font', fonts), range('fontSize', 'Font Size', 14, 20), select('bodyWeight', 'Body Weight', ['400', '500', '600']), select('headingWeight', 'Heading Weight', ['500', '600', '700', '800']), range('lineHeight', 'Line Height %', 120, 200)]],
    ['Layout', [select('headerStyle', 'Header Layout', [['split', 'দুই পাশে'], ['center', 'মাঝখানে']]), range('width', 'Container Width px', 768, 1440), range('spacing', 'Section Spacing px', 8, 56), select('buttonStyle', 'Button Style', [['cut', 'Cut corner'], ['rounded', 'Rounded'], ['pill', 'Pill'], ['square', 'Square']]), range('radius', 'Border Radius', 0, 24), select('shadow', 'Card Shadow', ['none', 'soft', 'strong']), select('columnsDesktop', 'Card সারি (Desktop)', ['3', '4', '5', '6'])]],
    ['Mobile ও Navigation', [select('columnsMobile', 'Card সারি (Mobile)', ['2', '3']), select('navStyle', 'Mobile Navigation', [['iconsText', 'আইকন ও লেখা'], ['icons', 'শুধু আইকন']]), { name: 'bottomNav', label: 'Mobile bottom navigation', type: 'checkbox' }, { name: 'chatButton', label: 'WhatsApp ভাসমান বাটন', type: 'checkbox' }, range('bannerMobile', 'Banner উচ্চতা (Mobile)', 180, 520), range('bannerDesktop', 'Banner উচ্চতা (Desktop)', 240, 680)]],
    ['Custom CSS', [{ name: 'customCss', label: 'CSS (url(), @import, < চলবে না)', type: 'textarea', rows: 8 }]]
  ];
}

const PRESETS = {
  'Gold (ডিফল্ট)': { brand: '#ffc21a', page: '#0c0910', card: '#18131f', raise: '#251d2f', line: '#3a2f47', header: '#08060b', footer: '#0c0910', ink: '#ffffff', muted: '#b9aec6', button1: '#ffe04a', button2: '#ffa000', buttonText: '#160900', mode: 'dark' },
  'Ocean': { brand: '#38bdf8', page: '#07121f', card: '#0f2033', raise: '#163049', line: '#24486a', header: '#050d17', footer: '#07121f', ink: '#ffffff', muted: '#a9c3da', button1: '#67e8f9', button2: '#3b82f6', buttonText: '#03131f', mode: 'dark' },
  'Crimson': { brand: '#ff6b6b', page: '#120809', card: '#201011', raise: '#31181a', line: '#4d2629', header: '#0b0405', footer: '#120809', ink: '#ffffff', muted: '#d3b4b6', button1: '#ff8a65', button2: '#e11d48', buttonText: '#ffffff', mode: 'dark' },
  'Emerald': { brand: '#34d399', page: '#06110d', card: '#0d1f18', raise: '#132e23', line: '#1f4a38', header: '#040b08', footer: '#06110d', ink: '#ffffff', muted: '#a7cbbb', button1: '#a7f3d0', button2: '#10b981', buttonText: '#022c22', mode: 'dark' },
  'Light': { mode: 'light' }
};

PAGES.push({
  id: 'design', title: 'ডিজাইন', icon: '🎨', group: 'ওয়েবসাইট', perm: 'content',
  async show(view) {
    const s = await getSettings('design');
    const groups = designGroups(s.options.fonts);
    const fields = groups.flatMap(([, list]) => list);
    render(view, html`
      ${s.draft ? html`<div class="card warn">একটি অপ্রকাশিত Draft আছে। Publish না করা পর্যন্ত কাস্টমাররা দেখবে না।</div>` : ''}
      <div class="split"><form class="stack" data-form>
        <div class="card row"><b>Presets:</b>${Object.keys(PRESETS).map((name) => html`<button type="button" class="btn tiny" data-preset="${name}">${name}</button>`)}</div>
        ${groups.map(([title, list], i) => html`<details class="card" ${i < 2 ? new Html('open') : ''}><summary><b>${title}</b></summary><div style="margin-top:10px">${form(list, s.draft || s.value)}</div></details>`)}
        <div class="card row"><button type="button" class="btn" data-act="draft">Draft সেভ ও Preview</button><button type="button" class="btn primary" data-act="publish">Publish</button>
          <button type="button" class="btn" data-act="discard">Draft বাতিল</button><button type="button" class="btn danger" data-act="reset">Reset to Default</button></div>
      </form>${previewBox()}</div>`);
    const root = $('[data-form]', view);
    const save = async (action) => {
      await putSettings('design', { action, value: readForm(root, fields) });
      reloadPreview();
    };
    let timer, saving = Promise.resolve();
    // Every change is saved as a draft after a short pause, so the preview follows.
    root.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { saving = saving.then(() => save('draft')).catch((err) => toast(err.message, true)); }, 900);
    });
    root.addEventListener('click', async (e) => {
      const preset = PRESETS[e.target.dataset.preset];
      if (preset) {
        for (const [name, value] of Object.entries(preset)) {
          const input = $(`[name="${name}"]`, root);
          input.value = value;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        return;
      }
      const act = e.target.dataset.act;
      if (!act) return;
      clearTimeout(timer);
      await saving;
      if (act === 'reset' && !(await confirmBox('ডিজাইন আগের ডিফল্টে ফিরে যাবে, দোকানেও সঙ্গে সঙ্গে। চালিয়ে যাবেন?', 'Reset'))) return;
      if (act === 'draft' || act === 'publish') await save(act);
      else await putSettings('design', { action: act });
      toast({ draft: 'Draft সেভ হয়েছে।', publish: 'Publish হয়েছে।', discard: 'Draft বাতিল হয়েছে।', reset: 'ডিফল্ট করা হয়েছে।' }[act]);
      if (act !== 'draft') route();
    });
  }
});

// ---- Sections: the builder for the home page and for pages ----
const BUILTIN_NAMES = {
  slides: 'ব্যানার স্লাইড', buyAgain: 'আগের মতো আবার কিনুন', store: 'ক্যাটাগরি ও প্যাকেজ', hook: 'ডায়মন্ড স্লাইডার', rewardCard: 'রিওয়ার্ড কার্ড',
  idSale: 'Free Fire ID বিক্রি', howto: 'কীভাবে কিনবেন', recent: 'Recent Orders', help: 'সাহায্য ব্যানার', footer: 'ফুটার'
};
const BLOCK_NAMES = { heading: 'শিরোনাম', text: 'লেখা', image: 'ছবি', video: 'ভিডিও', button: 'বাটন', faq: 'FAQ', notice: 'নোটিশ বক্স', spacer: 'ফাঁকা জায়গা' };

function blockDialog(block, done) {
  const builtin = block.type === 'builtin';
  const text = ['heading', 'text', 'notice'].includes(block.type);
  const withTitle = !builtin && !['button', 'spacer'].includes(block.type);
  const fields = [
    ...(withTitle ? [{ name: 'title', label: 'শিরোনাম (বাংলা)' }, { name: 'titleEn', label: 'Title (English)' }] : []),
    ...(text ? [{ name: 'body', label: 'লেখা (বাংলা)', type: 'textarea', rows: 6, help: '## উপশিরোনাম, - তালিকা, **মোটা**, *বাঁকা*, [লিংক](https://...). দুই অনুচ্ছেদের মাঝে একটি খালি লাইন।' }, { name: 'bodyEn', label: 'Text (English)', type: 'textarea', rows: 6 }] : []),
    ...(block.type === 'image' ? [{ name: 'image', label: 'ছবি (Desktop)', type: 'image' }, { name: 'imageMobile', label: 'ছবি (Mobile, ঐচ্ছিক)', type: 'image' }] : []),
    ...(block.type === 'video' ? [{ name: 'link', label: 'YouTube / Facebook / Vimeo লিংক', wide: true }] : []),
    ...(['button', 'notice'].includes(block.type) ? [{ name: 'button', label: 'বাটনের লেখা (বাংলা)' }, { name: 'buttonEn', label: 'Button text (English)' }] : []),
    ...(['button', 'notice', 'image'].includes(block.type) ? [{ name: 'link', label: 'লিংক', wide: true, help: 'https://..., /p/পেজ, #categories, #cat:uid' }] : []),
    { name: 'device', label: 'কোথায় দেখাবে', type: 'select', options: [['all', 'সব ডিভাইস'], ['mobile', 'শুধু Mobile'], ['desktop', 'শুধু Desktop']] },
    ...(builtin ? [] : [{ name: 'align', label: 'সাজানো', type: 'select', options: [['left', 'বাম'], ['center', 'মাঝে']] }]),
    { name: 'hidden', label: 'লুকিয়ে রাখুন', type: 'checkbox' }
  ];
  dialog(builtin ? BUILTIN_NAMES[block.key] : BLOCK_NAMES[block.type],
    html`${form(fields, { device: 'all', align: 'left', ...block })}${builtin ? html`<p class="small muted">এই সেকশনের ভেতরের লেখা বদলাতে “লেখা ও অনুবাদ” পেজ ব্যবহার করুন।</p>` : ''}`,
    { submitLabel: 'ঠিক আছে', submit: (b) => done({ ...block, ...readForm(b, fields) }) });
}

// Draws the list of sections inside box, and calls changed() after every change.
function sectionBuilder(box, blocks, changed) {
  const name = (b) => (b.type === 'builtin' ? BUILTIN_NAMES[b.key] : `${BLOCK_NAMES[b.type]}${b.title ? ' — ' + b.title : ''}`);
  const draw = () => render(box, html`
    <div class="stack">${blocks.map((b, i) => html`<div class="sec-item ${b.hidden ? 'off' : ''}" draggable="true" data-index="${i}">
      <span aria-hidden="true">⋮⋮</span><span class="name">${name(b)}</span>
      <button type="button" class="btn tiny" data-up="${i}" aria-label="উপরে">↑</button><button type="button" class="btn tiny" data-down="${i}" aria-label="নিচে">↓</button>
      <button type="button" class="btn tiny" data-eye="${i}">${b.hidden ? 'দেখান' : 'লুকান'}</button><button type="button" class="btn tiny" data-edit="${i}">Edit</button>
      ${b.type === 'builtin' ? '' : html`<button type="button" class="btn tiny danger" data-remove="${i}">✕</button>`}</div>`)}
    ${blocks.length ? '' : html`<div class="empty">কোনো সেকশন নেই। নিচ থেকে যোগ করুন।</div>`}</div>
    <div class="row" style="margin-top:10px"><select data-type style="width:auto" aria-label="সেকশনের ধরন">${Object.entries(BLOCK_NAMES).map(([v, l]) => html`<option value="${v}">${l}</option>`)}</select><button type="button" class="btn" data-add>+ সেকশন যোগ</button></div>`);
  const move = (from, to) => {
    if (to < 0 || to >= blocks.length || from === to) return;
    blocks.splice(to, 0, ...blocks.splice(from, 1));
    update();
  };
  const update = () => { draw(); changed(); };
  box.onclick = (e) => {
    const d = e.target.dataset;
    if (d.up) move(+d.up, +d.up - 1);
    if (d.down) move(+d.down, +d.down + 1);
    if (d.eye) { blocks[d.eye].hidden = !blocks[d.eye].hidden; update(); }
    if (d.edit) blockDialog(blocks[d.edit], (value) => { blocks[d.edit] = value; update(); });
    if (d.remove) confirmBox('সেকশনটি সরাবেন?', 'সরান').then((yes) => { if (yes) { blocks.splice(+d.remove, 1); update(); } });
    if (d.add !== undefined) {
      blockDialog({ type: $('[data-type]', box).value, id: crypto.randomUUID() }, (value) => { blocks.push(value); update(); });
    }
  };
  let dragged = null;
  box.ondragstart = (e) => { const item = e.target.closest('[data-index]'); dragged = +item.dataset.index; item.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; };
  box.ondragover = (e) => { if (dragged !== null) e.preventDefault(); };
  box.ondrop = (e) => { e.preventDefault(); const item = e.target.closest('[data-index]'); if (item && dragged !== null) move(dragged, +item.dataset.index); };
  box.ondragend = () => { dragged = null; $$('.dragging', box).forEach((n) => n.classList.remove('dragging')); };
  draw();
}

PAGES.push({
  id: 'home', title: 'হোমপেজ', icon: '🏠', group: 'ওয়েবসাইট', perm: 'content',
  async show(view) {
    const s = await getSettings('home');
    let sections = (s.draft || s.value).sections;
    // The first time, the list is the page as it is written now.
    if (!sections.length) sections = s.options.builtins.map((key) => ({ id: key, type: 'builtin', key }));
    render(view, html`${s.draft ? html`<div class="card warn">অপ্রকাশিত Draft আছে।</div>` : ''}
      <div class="split"><div class="stack"><div class="card"><div data-sections></div></div>
        <div class="card row"><button class="btn primary" data-act="publish">Publish</button><button class="btn" data-act="discard">Draft বাতিল</button><button class="btn danger" data-act="reset">Reset to Default</button></div></div>${previewBox()}</div>`);
    let saving = Promise.resolve();
    const save = (action) => (saving = saving.then(() => putSettings('home', { action, value: { sections } })));
    sectionBuilder($('[data-sections]', view), sections, () => save('draft').then(reloadPreview, (err) => { saving = Promise.resolve(); toast(err.message, true); }));
    view.addEventListener('click', async (e) => {
      const act = e.target.dataset.act;
      if (!act) return;
      await saving;
      if (act === 'reset' && !(await confirmBox('হোমপেজ আগের সাজানোতে ফিরে যাবে। চালিয়ে যাবেন?', 'Reset'))) return;
      if (act === 'publish') await save('publish');
      else await putSettings('home', { action: act });
      toast('হয়েছে।');
      route();
    });
  }
});

async function pageEditor(view, id) {
  const page = id === 'new' ? { draft: [], slug: '', title: '' } : await api(`/pages/${id}`);
  const blocks = page.draft;
  const fields = [
    { name: 'title', label: 'Page Title (বাংলা)', required: true }, { name: 'titleEn', label: 'Title (English)' },
    { name: 'slug', label: 'URL Slug (/p/...)', required: true, help: 'a-z, 0-9, -' }
  ];
  const seo = [
    { name: 'seoTitle', label: 'SEO Title' }, { name: 'seoDescription', label: 'Meta Description', type: 'textarea', rows: 2 },
    { name: 'ogImage', label: 'Social Share ছবি', type: 'image' }, { name: 'noindex', label: 'সার্চ ইঞ্জিনে দেখাবে না (noindex)', type: 'checkbox' }
  ];
  render(view, html`<div class="row"><a class="btn tiny" href="#/pages">‹ সব পেজ</a>${page.published ? pill('on', 'Published') : pill('off', 'Draft')}</div>
    <div class="split"><form class="stack" data-form><div class="card">${form(fields, page)}</div><div class="card stack"><h3>সেকশন</h3><div data-sections></div></div>
      <details class="card"><summary><b>SEO</b></summary><div style="margin-top:10px">${form(seo, page)}</div></details>
      <div class="card row"><button type="button" class="btn" data-act="save">Save Draft ও Preview</button><button type="button" class="btn primary" data-act="publish">Publish</button>
        ${id !== 'new' && page.published ? html`<button type="button" class="btn danger" data-act="unpublish">Unpublish</button><a class="btn" href="/p/${page.slug}" target="_blank" rel="noopener">পেজ দেখুন ↗</a>` : ''}</div></form>
      ${id === 'new' ? html`<div class="card empty">প্রথমবার সেভ করলে Preview দেখা যাবে।</div>` : previewBox(`/p/${page.slug}`)}</div>`);
  const root = $('[data-form]', view);
  sectionBuilder($('[data-sections]', view), blocks, () => {});
  root.addEventListener('submit', (e) => e.preventDefault());
  root.addEventListener('click', async (e) => {
    const act = e.target.dataset.act;
    if (!act) return;
    const body = { ...readForm(root, [...fields, ...seo]), draft: blocks };
    const saved = await api(id === 'new' ? '/pages' : `/pages/${id}`, { method: id === 'new' ? 'POST' : 'PATCH', body });
    if (act !== 'save') await api(`/pages/${saved.id}/action`, { method: 'POST', body: { action: act } });
    toast({ save: 'Draft সেভ হয়েছে।', publish: 'Publish হয়েছে।', unpublish: 'Unpublish হয়েছে।' }[act]);
    if (location.hash === `#/pages/${saved.id}`) route();
    else location.hash = `#/pages/${saved.id}`;
  });
}

PAGES.push({
  id: 'pages', title: 'পেজ বিল্ডার', icon: '📄', group: 'ওয়েবসাইট', perm: 'content',
  async show(view, [id]) {
    if (id) return pageEditor(view, id);
    const pages = await api('/pages');
    render(view, html`<div class="card stack"><div class="row"><a class="btn primary" href="#/pages/new">+ Create New Page</a></div>
      ${table(['শিরোনাম', 'URL', 'অবস্থা', 'আপডেট', ''], pages.map((p) => [p.title, `/p/${p.slug}`,
        p.live ? (p.changed ? pill('Pending', 'Published (পরিবর্তন বাকি)') : pill('on', 'Published')) : pill('off', 'Draft'), when(p.updatedAt),
        html`<span class="row"><a class="btn tiny" href="#/pages/${p.id}">Edit</a><button class="btn tiny" data-action="duplicate" data-id="${p.id}">Duplicate</button><button class="btn tiny danger" data-action="delete" data-id="${p.id}">Delete</button></span>`]), 'এখনো কোনো পেজ নেই।')}</div>`);
    view.addEventListener('click', async (e) => {
      const { action, id: pageId } = e.target.dataset;
      if (!action) return;
      if (action === 'delete' && !(await confirmBox('পেজটি স্থায়ীভাবে মুছবেন?', 'মুছুন'))) return;
      await api(`/pages/${pageId}/action`, { method: 'POST', body: { action } });
      route();
    });
  }
});

// ---- Banners, popups and notices ----
const PROMO_NAMES = { slide: 'হোমপেজ স্লাইড', banner: 'প্রমোশনাল ব্যানার', popup: 'পপআপ ঘোষণা', notice: 'নোটিশ বোর্ড / অফার', marquee: 'চলমান লেখা (Marquee)', alert: 'জরুরি Alert' };

function promoDialog(promo, reload) {
  const fields = [
    { name: 'kind', label: 'ধরন', type: 'select', options: Object.entries(PROMO_NAMES) },
    { name: 'sort', label: 'ক্রম', type: 'number', min: 0, def: 0 },
    { name: 'title', label: 'শিরোনাম (বাংলা)' }, { name: 'titleEn', label: 'Title (English)' },
    { name: 'body', label: 'লেখা (বাংলা)', help: '{weeklyPrice} লিখলে সাপ্তাহিকের সর্বনিম্ন দাম বসবে (স্লাইডে)' }, { name: 'bodyEn', label: 'Text (English)' },
    { name: 'image', label: 'Desktop ছবি', type: 'image' }, { name: 'imageMobile', label: 'Mobile ছবি', type: 'image' },
    { name: 'button', label: 'বাটন (বাংলা)' }, { name: 'buttonEn', label: 'Button (English)' },
    { name: 'link', label: 'লিংক', wide: true, help: 'https://..., /p/পেজ, #categories, #cat:weekly, #idSale' },
    { name: 'startsAt', label: 'শুরু (UTC, ঐচ্ছিক)', type: 'datetime-local' }, { name: 'endsAt', label: 'শেষ (UTC, ঐচ্ছিক)', type: 'datetime-local' },
    { name: 'active', label: 'চালু', type: 'checkbox', def: true }
  ];
  dialog(promo ? 'এডিট' : 'নতুন কনটেন্ট', form(fields, promo || { kind: 'banner' }), {
    submit: async (b) => {
      await api(promo ? `/promos/${promo.id}` : '/promos', { method: promo ? 'PATCH' : 'POST', body: readForm(b, fields) });
      toast('সেভ হয়েছে।');
      reload();
    }
  });
}

PAGES.push({
  id: 'promos', title: 'ব্যানার ও নোটিশ', icon: '📣', group: 'ওয়েবসাইট', perm: 'content',
  async show(view) {
    const promos = await api('/promos');
    render(view, html`<div class="card stack"><div class="row"><button class="btn primary" data-new>+ নতুন</button><span class="small muted">Maintenance নোটিশ: সেটিংস → Website Status।</span></div>
      ${table(['', 'ধরন', 'শিরোনাম', 'ক্রম', 'অবস্থা', ''], promos.map((p) => [p.image || p.imageMobile ? html`<img class="thumb" src="${p.imageMobile || p.image}" alt="">` : '', PROMO_NAMES[p.kind], html`${p.title}<br><span class="small muted">${p.body}</span>`, p.sort,
        html`<button class="btn tiny ${p.active ? 'ok' : 'danger'}" data-toggle="${p.id}">${p.active ? 'Enabled' : 'Disabled'}</button>`,
        html`<span class="row"><button class="btn tiny" data-edit="${p.id}">Edit</button><button class="btn tiny danger" data-delete="${p.id}">Delete</button></span>`]), 'কিছু নেই।')}</div>`);
    view.addEventListener('click', async (e) => {
      const d = e.target.dataset;
      const find = (i) => promos.find((p) => p.id === i);
      if (d.new !== undefined) return promoDialog(null, route);
      if (d.edit) return promoDialog(find(d.edit), route);
      if (d.toggle) await api(`/promos/${d.toggle}`, { method: 'PATCH', body: { ...find(d.toggle), active: !find(d.toggle).active } });
      else if (d.delete && (await confirmBox('মুছবেন?', 'মুছুন'))) await api(`/promos/${d.delete}`, { method: 'DELETE' });
      else return;
      route();
    });
  }
});

// A page that edits one group of settings and publishes it.
function settingsForm(view, key, value, fields, { before = '', extra = () => ({}) } = {}) {
  render(view, html`${before}<form class="card stack" data-form>${form(fields, value)}
    <div class="row"><button class="btn primary">সেভ ও Publish</button><button type="button" class="btn danger" data-reset>Reset to Default</button></div></form>`);
  const root = $('[data-form]', view);
  root.onsubmit = async (e) => {
    e.preventDefault();
    const next = readForm(root, fields);
    await putSettings(key, { value: next, ...(await extra(next)) });
    toast('সেভ হয়েছে।');
    route();
  };
  $('[data-reset]', view).onclick = async () => {
    if (!(await confirmBox('এই সেটিংস ডিফল্টে ফিরে যাবে। চালিয়ে যাবেন?', 'Reset'))) return;
    await putSettings(key, { action: 'reset' });
    route();
  };
}

PAGES.push({
  id: 'seo', title: 'SEO', icon: '🔍', group: 'ওয়েবসাইট', perm: 'content',
  async show(view) {
    const { value } = await getSettings('seo');
    settingsForm(view, 'seo', value, [
      { name: 'title', label: 'Meta Title', wide: true }, { name: 'description', label: 'Meta Description', type: 'textarea', rows: 3 },
      { name: 'keywords', label: 'Meta Keywords (ঐচ্ছিক)', wide: true }, { name: 'siteUrl', label: 'Canonical URL (সাইটের ঠিকানা)', wide: true },
      { name: 'ogImage', label: 'Open Graph ছবি', type: 'image' }, { name: 'index', label: 'সার্চ ইঞ্জিনে দেখাবে (indexing)', type: 'checkbox' }
    ], { before: html`<div class="card small">প্রতিটি পেজের SEO “পেজ বিল্ডার”-এ আলাদা। <a href="/sitemap.xml" target="_blank" rel="noopener">sitemap.xml</a> · <a href="/robots.txt" target="_blank" rel="noopener">robots.txt</a> · Structured data নিজে থেকে তৈরি হয়।</div>` });
  }
});

PAGES.push({
  id: 'support', title: 'সাপোর্ট ও যোগাযোগ', icon: '🎧', group: 'ওয়েবসাইট', perm: 'content',
  async show(view) {
    const { value } = await getSettings('support');
    const fields = [
      { name: 'whatsapp', label: 'WhatsApp নম্বর (01XXXXXXXXX)' }, { name: 'email', label: 'Support Email', type: 'email' },
      { name: 'facebook', label: 'Facebook Page (https://)' }, { name: 'telegram', label: 'Telegram (https://)' }, { name: 'youtube', label: 'YouTube (https://)' },
      { name: 'hours', label: 'সাপোর্টের সময় (বাংলা)' }, { name: 'hoursEn', label: 'Support hours (English)' },
      { name: 'note', label: 'সাপোর্ট নোটিশ (বাংলা)' }, { name: 'noteEn', label: 'Support notice (English)' }
    ];
    const faq = value.faq.map((f) => ({ ...f }));
    const faqFields = [{ name: 'q', label: 'প্রশ্ন (বাংলা)' }, { name: 'qEn', label: 'Question (English)' }, { name: 'a', label: 'উত্তর (বাংলা)', type: 'textarea' }, { name: 'aEn', label: 'Answer (English)', type: 'textarea' }];
    render(view, html`<form class="card" data-form>${form(fields, value)}</form><div class="card stack"><h3>FAQ</h3><div class="stack" data-faq></div><div class="row"><button class="btn" data-add>+ প্রশ্ন যোগ</button></div></div>
      <div class="row"><button class="btn primary" data-save>সেভ ও Publish</button></div>`);
    const draw = () => render($('[data-faq]', view), faq.length
      ? faq.map((f, i) => html`<div class="sec-item"><span class="name">${f.q || f.qEn}</span><button class="btn tiny" data-up="${i}" aria-label="উপরে">↑</button><button class="btn tiny" data-edit="${i}">Edit</button><button class="btn tiny danger" data-remove="${i}">✕</button></div>`)
      : html`<div class="empty">কোনো প্রশ্ন নেই।</div>`);
    draw();
    const edit = (i) => dialog('FAQ', form(faqFields, faq[i] || {}), { submitLabel: 'ঠিক আছে', submit: (b) => { faq[i ?? faq.length] = readForm(b, faqFields); draw(); } });
    view.addEventListener('click', async (e) => {
      const d = e.target.dataset;
      if (d.add !== undefined) edit(faq.length);
      if (d.edit) edit(+d.edit);
      if (d.up > 0) { faq.splice(d.up - 1, 0, ...faq.splice(+d.up, 1)); draw(); }
      if (d.remove) { faq.splice(+d.remove, 1); draw(); }
      if (d.save !== undefined) {
        const next = readForm($('[data-form]', view), fields);
        await putSettings('support', { value: { ...next, faq } });
        toast('সেভ হয়েছে। (FAQ-ও)');
      }
    });
  }
});

PAGES.push({
  id: 'texts', title: 'লেখা ও অনুবাদ', icon: '🔤', group: 'ওয়েবসাইট', perm: 'content',
  async show(view) {
    const { value } = await getSettings('texts');
    const overrides = new Map(value.overrides.map((o) => [o.from, o]));
    render(view, html`<p class="muted">দোকানের যেকোনো লেখা এখান থেকে বদলান। খালি রাখলে আগের লেখা থাকবে। {price} এর মতো অংশ মুছবেন না।</p>
      <div class="card stack"><div class="filters"><label>খুঁজুন<input type="search" data-q placeholder="বাংলা বা English"></label><label class="field check"><input type="checkbox" data-changed><span>শুধু বদলানো</span></label></div><div data-list></div></div>`);
    const draw = () => {
      const q = $('[data-q]', view).value.toLowerCase();
      const onlyChanged = $('[data-changed]', view).checked;
      const rows = window.TEXTS.filter((pair) => (!onlyChanged || overrides.has(pair[0])) && (!q || pair.join(' ').toLowerCase().includes(q)));
      render($('[data-list]', view), html`${table(['বাংলা', 'English', ''], rows.slice(0, 40).map(([bn, en]) => {
        const o = overrides.get(bn);
        return [o?.bn || bn, o?.en || en, html`<span class="row"><button class="btn tiny" data-edit="${bn}">Edit</button>${o ? html`<button class="btn tiny danger" data-clear="${bn}">আগেরটা</button>` : ''}</span>`];
      }), 'পাওয়া যায়নি।')}<div class="small muted">${num(rows.length)} টি লেখা${rows.length > 40 ? ' · প্রথম ৪০টি দেখাচ্ছে, খুঁজে নিন' : ''}</div>`);
    };
    const save = async () => {
      await putSettings('texts', { value: { overrides: [...overrides.values()] } });
      toast('সেভ হয়েছে।');
      draw();
    };
    view.addEventListener('input', draw);
    view.addEventListener('click', (e) => {
      const from = e.target.dataset.edit ?? e.target.dataset.clear;
      if (from === undefined) return;
      if (e.target.dataset.clear !== undefined) { overrides.delete(from); return save(); }
      const current = overrides.get(from) || {};
      const fields = [{ name: 'bn', label: 'বাংলা', type: 'textarea', rows: 2 }, { name: 'en', label: 'English', type: 'textarea', rows: 2 }];
      dialog('লেখা বদলান', html`<p class="small muted">${from}</p>${form(fields, current)}`, {
        submit: async (b) => {
          const next = readForm(b, fields);
          if (next.bn || next.en) overrides.set(from, { from, ...next });
          else overrides.delete(from);
          await save();
        }
      });
    });
    draw();
  }
});

PAGES.push({
  id: 'media', title: 'মিডিয়া', icon: '🖼️', group: 'ওয়েবসাইট', perm: 'content',
  async show(view) {
    const files = await api('/media');
    render(view, html`<div class="card stack"><div class="row"><label class="btn primary">+ ছবি আপলোড<input type="file" accept="image/*" multiple data-files hidden></label><span class="small muted">বড় ছবি নিজে থেকে ছোট করা হয়।</span></div>
      ${files.length ? html`<div class="media-grid">${files.map((m) => html`<figure><img src="${m.url}" alt="${m.name}" loading="lazy"><div class="small muted wrap">${m.name} · ${Math.ceil(m.size / 1024)} KB</div>
        <button class="btn tiny" data-copy="${m.url}">URL কপি</button> <button class="btn tiny danger" data-delete="${m.id}">✕</button></figure>`)}</div>` : html`<div class="empty">কোনো ছবি নেই।</div>`}</div>`);
    $('[data-files]', view).onchange = async (e) => {
      for (const file of e.target.files) await uploadImage(file);
      route();
    };
    view.addEventListener('click', async (e) => {
      if (!e.target.dataset.delete || !(await confirmBox('ছবিটি মুছবেন? যেখানে ব্যবহার হয়েছে সেখানে আর দেখাবে না।', 'মুছুন'))) return;
      await api(`/media/${e.target.dataset.delete}`, { method: 'DELETE' });
      route();
    });
  }
});

// ---- Global settings ----
PAGES.push({
  id: 'settings', title: 'সেটিংস', icon: '⚙️', group: 'সিস্টেম', perm: 'settings',
  async show(view, [tab = 'general']) {
    render(view, html`<div class="tabs">${[['general', 'Website'], ['payment', 'Payment'], ['reward', 'রিওয়ার্ড']].map(([v, l]) => html`<a class="${v === tab ? 'on' : ''}" href="#/settings/${v}">${l}</a>`)}</div><div class="stack" data-body></div>`);
    const body = $('[data-body]', view);
    if (tab === 'payment') {
      const { value } = await getSettings('payment');
      return settingsForm(body, 'payment', value, [
        { name: 'bkash', label: 'bKash নম্বর', help: 'ভুল নম্বর দিলে কাস্টমারের টাকা অন্যের কাছে যাবে' },
        { name: 'bkashEnabled', label: 'bKash পেমেন্ট চালু', type: 'checkbox' }, { name: 'walletEnabled', label: 'ওয়ালেট পেমেন্ট চালু', type: 'checkbox' },
        { name: 'addMoneyEnabled', label: 'Add Money চালু', type: 'checkbox' }, { name: 'minTopUp', label: 'সর্বনিম্ন Add Money (৳)', type: 'number', min: 10 },
        { name: 'instructions', label: 'অতিরিক্ত পেমেন্ট নির্দেশনা (বাংলা)', type: 'textarea' }, { name: 'instructionsEn', label: 'Payment instructions (English)', type: 'textarea' }
      ], {
        before: html`<p class="small muted">সব টাকা BDT (৳), পূর্ণ সংখ্যায়। সাধারণ ধাপ ও লেখা “লেখা ও অনুবাদ”-এ বদলানো যায়।</p>`,
        // The new number is typed a second time before it is used.
        extra: (next) => next.bkash === value.bkash ? {} : new Promise((resolve, reject) => {
          let answer = null;
          dialog('bKash নম্বর নিশ্চিত করুন', html`<p>নতুন নম্বরটি আবার লিখুন। কাস্টমাররা এই নম্বরে টাকা পাঠাবে।</p>${form([{ name: 'confirm', label: 'নতুন bKash নম্বর' }])}`,
            { submit: (b) => { answer = $('[name=confirm]', b).value.trim(); }, submitLabel: 'নিশ্চিত' })
            .addEventListener('close', () => (answer ? resolve({ confirm: answer }) : reject(new Error('নম্বর বদলানো হয়নি।'))));
        })
      });
    }
    if (tab === 'reward') {
      const { stats } = await api('/overview');
      render(body, html`<div class="card stack"><h3>🎁 রিওয়ার্ড (টাকা ফেরত): ${stats.rewardPercent ? html`<span class="good">চালু (${stats.rewardPercent}%)</span>` : html`<span class="bad">বন্ধ</span>`}</h3>
        <div class="row"><input type="number" min="0" max="10" step="1" value="${stats.rewardPercent}" style="width:90px" aria-label="রিওয়ার্ড শতাংশ" data-percent><b>%</b><button class="btn primary" data-save>সেভ করুন</button></div>
        <p class="small muted">0 দিলে বন্ধ। সর্বোচ্চ 10। এটি আপনার লাভ থেকে যাবে। এখন থেকে Completed হওয়া অর্ডারে কার্যকর।</p></div>`);
      $('[data-save]', body).onclick = async () => {
        const typed = $('[data-percent]', body).value.trim();
        if (!typed) return toast('একটি সংখ্যা দিন।', true);
        await api('/reward', { method: 'PATCH', body: { percent: Number(typed) } });
        toast('রিওয়ার্ড সেভ হয়েছে।');
        route();
      };
      return;
    }
    const s = await getSettings('general');
    settingsForm(body, 'general', s.value, [
      { name: 'status', label: 'Website Status', type: 'select', options: [['open', 'চালু'], ['maintenance', 'Maintenance Mode'], ['closed', 'বন্ধ']] },
      { name: 'timezone', label: 'Time Zone', type: 'select', options: s.options.timezones },
      { name: 'statusMessage', label: 'Maintenance বার্তা (বাংলা)' }, { name: 'statusMessageEn', label: 'Maintenance message (English)' },
      { name: 'orders', label: 'অর্ডার নেওয়া চালু', type: 'checkbox' }, { name: 'registration', label: 'নতুন রেজিস্ট্রেশন চালু', type: 'checkbox' },
      { name: 'language', label: 'ডিফল্ট ভাষা', type: 'select', options: [['bn', 'বাংলা'], ['en', 'English']] },
      { name: 'announcement', label: 'ঘোষণা (উপরে দেখাবে, বাংলা)', wide: true }, { name: 'announcementEn', label: 'Announcement (English)', wide: true },
      { name: 'footerText', label: 'Footer Copyright (বাংলা)' }, { name: 'footerTextEn', label: 'Footer copyright (English)' },
      { name: 'retentionDays', label: 'ভিজিটর বিস্তারিত রাখা হবে (দিন)', type: 'number', min: 30, max: 1100 },
      { name: 'autoBackup', label: 'Automatic Backup', type: 'select', options: [['off', 'বন্ধ'], ['daily', 'প্রতিদিন'], ['weekly', 'প্রতি শুক্রবার']] }
    ], {
      extra: async (next) => {
        if (next.status !== 'open' && s.value.status === 'open' && !(await confirmBox('কাস্টমাররা আর দোকান দেখতে বা অর্ডার করতে পারবে না। চালিয়ে যাবেন?', 'বন্ধ করুন'))) throw new Error('বাতিল করা হলো।');
        return {};
      }
    });
  }
});
