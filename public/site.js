// Puts the owner's design, banners, pages and notices into the shop, and counts visits.
// Runs after the main script of index.html and uses its functions (t, translate, switchTab, ...).
(() => {
  const { design, general, support, payment } = SITE;
  const $ = (id) => document.getElementById(id);
  const pick = (item, name) => (lang === 'en' && item[name + 'En']) || item[name] || '';
  const esc = escapeHtml;
  const safeLink = (link) => (/^(https:\/\/|tel:|mailto:|#|\/(?!\/))/.test(link || '') ? link : '');
  const el = (html) => {
    const box = document.createElement('template');
    box.innerHTML = html.trim();
    return box.content.firstElementChild;
  };

  // A link from a banner or button: a place in the shop, a page or another website.
  function open(link) {
    if (!safeLink(link)) return;
    if (link.startsWith('#cat:')) showStore(link.slice(5));
    if (link.startsWith('#')) {
      switchTab('home');
      return goTo(link.startsWith('#cat:') || !$(link.slice(1)) ? 'categories' : link.slice(1));
    }
    if (link.startsWith('/')) location.href = link;
    else window.open(link, '_blank', 'noopener');
  }
  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-link]');
    if (target) open(target.dataset.link);
  });

  // ---- Design ----
  const root = document.documentElement;
  if (design.buttonStyle) root.dataset.buttons = design.buttonStyle;
  Object.assign(root.dataset, {
    colsM: design.columnsMobile || '2',
    colsD: design.columnsDesktop || '4',
    navStyle: design.navStyle || 'iconsText',
    bottomNav: design.bottomNav === false ? 'off' : 'on',
    chat: design.chatButton === false ? 'off' : 'on',
    header: design.headerStyle || 'split'
  });
  if (design.logo) $('siteLogo').src = design.logo;
  if (design.siteName && design.siteName !== 'DIAMOND SHOP BD') $('siteName').textContent = design.siteName;
  if (design.tagline) $('siteName').append(el(`<span class="block text-[12px] font-normal text-muted">${esc(design.tagline)}</span>`));

  if (design.modeToggle) {
    $('headerRow').classList.add('has-toggle');
    const saved = localStorage.getItem('dsbd_mode');
    if (saved) root.dataset.mode = saved;
    const button = el('<button type="button" class="border border-line rounded-lg h-11 md:h-10 w-11 md:w-10"><i class="fa-solid fa-circle-half-stroke"></i></button>');
    button.title = t('লাইট / ডার্ক');
    button.setAttribute('aria-label', button.title);
    button.onclick = () => {
      root.dataset.mode = root.dataset.mode === 'light' ? 'dark' : 'light';
      localStorage.setItem('dsbd_mode', root.dataset.mode);
    };
    $('langSwitch').before(button);
  }

  // ---- Banner slides ----
  const SLIDE_ART = {
    'slide-1': '<img src="/img/ff/logo.webp" alt="Free Fire" width="760" height="110" class="w-[190px] md:w-[340px] h-auto mb-1.5 md:mb-3" />',
    'slide-2': '<img src="/img/weekly.webp" alt="" class="w-16 md:w-28 mb-1" />'
  };
  let weeklyPrice = '';
  const slideText = (item, name) => pick(item, name).replace('{weeklyPrice}', weeklyPrice);

  function renderSlides() {
    if (!window.SITE) return;
    const slides = SITE.promos.filter((p) => p.kind === 'slide');
    const box = $('slides');
    box.classList.toggle('site-hidden', !slides.length);
    box.querySelectorAll('.slide, .dot').forEach((node) => node.remove());
    const dots = box.lastElementChild;
    slides.forEach((s, i) => {
      $('embers').before(el(`
        <div class="slide">
          <picture>
            ${s.imageMobile && s.image ? `<source media="(min-width: 768px)" srcset="${esc(s.image)}" />` : ''}
            <img src="${esc(s.imageMobile || s.image || '/img/ff/slide-1.webp')}" alt="" class="slide-art" />
          </picture>
          <div class="slide-text w-full max-w-5xl mx-auto px-4">
            ${SLIDE_ART[s.id] || ''}
            <h2 class="slide-title">${esc(slideText(s, 'title'))}</h2>
            <p class="font-bold">${esc(slideText(s, 'body'))}</p>
            ${s.button && s.link ? `<button type="button" data-link="${esc(s.link)}" class="brand-gradient display text-lg md:text-2xl px-6 md:px-8 h-12 md:h-14 mt-3">${esc(pick(s, 'button'))}</button>` : ''}
          </div>
        </div>`));
      const dot = el(`<button type="button" class="dot" aria-label="${i + 1}"><i></i></button>`);
      dot.onclick = () => showSlide(i, true);
      dots.append(dot);
    });
    if (slides.length) showSlide(0, slides.length < 2);
  }

  // ---- Blocks, used by the home page and by pages ----
  // A small safe markup: ## heading, - list, **bold**, *italic*, [text](link).
  function rich(source) {
    const inline = (line) => esc(line)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/\*(.+?)\*/g, '<i>$1</i>')
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, label, link) =>
        safeLink(link) ? `<a href="${link}" ${link.startsWith('https') ? 'target="_blank" rel="noopener noreferrer"' : ''}>${label}</a>` : all);
    return source.split(/\n{2,}/).map((part) => {
      const lines = part.split('\n').filter(Boolean);
      if (!lines.length) return '';
      if (lines.every((l) => l.startsWith('- '))) return `<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`;
      if (lines[0].startsWith('## ')) return `<h3>${inline(lines[0].slice(3))}</h3><p>${lines.slice(1).map(inline).join('<br>')}</p>`;
      return `<p>${lines.map(inline).join('<br>')}</p>`;
    }).join('');
  }

  function videoFrame(link) {
    const youtube = link.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/))([\w-]{11})/)?.[1];
    const vimeo = link.match(/vimeo\.com\/(\d+)/)?.[1];
    const src = youtube ? `https://www.youtube-nocookie.com/embed/${youtube}`
      : vimeo ? `https://player.vimeo.com/video/${vimeo}`
      : /^https:\/\/(www\.)?facebook\.com\//.test(link) ? `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(link)}`
      : '';
    return src ? `<iframe src="${src}" title="video" loading="lazy" allowfullscreen class="w-full aspect-video rounded-lg border border-line"></iframe>` : '';
  }

  function faqList() {
    return (support.faq || []).filter((f) => f.q).map((f) => `
      <details class="bg-card border border-line rounded-lg p-3">
        <summary class="font-bold cursor-pointer">${esc(pick(f, 'q'))}</summary>
        <div class="rich text-sm text-muted">${rich(pick(f, 'a'))}</div>
      </details>`).join('');
  }

  const button = (b) => (pick(b, 'button') && b.link
    ? `<button type="button" data-link="${esc(b.link)}" class="brand-gradient display text-lg px-8 h-12 mt-3">${esc(pick(b, 'button'))}</button>` : '');
  const picture = (b, alt) => (b.image || b.imageMobile
    ? `<picture>${b.imageMobile && b.image ? `<source media="(min-width: 768px)" srcset="${esc(b.image)}" />` : ''}<img src="${esc(b.imageMobile || b.image)}" alt="${esc(alt)}" loading="lazy" class="w-full rounded-lg ${safeLink(b.link) ? 'cursor-pointer' : ''}" ${safeLink(b.link) ? `data-link="${esc(b.link)}"` : ''} /></picture>` : '');
  const heading = (b) => (pick(b, 'title') ? `<h2 class="text-3xl leading-tight mb-2">${esc(pick(b, 'title'))}</h2>` : '');

  function block(b) {
    const body = () => `<div class="rich">${rich(pick(b, 'body'))}</div>`;
    const inner = {
      heading: () => `<h2 class="text-4xl leading-tight">${esc(pick(b, 'title'))}</h2>${b.body ? body() : ''}`,
      text: () => heading(b) + body(),
      image: () => heading(b) + picture(b, pick(b, 'title')),
      video: () => heading(b) + videoFrame(b.link || ''),
      button: () => button(b),
      faq: () => heading(b) + `<div class="space-y-2">${faqList()}</div>`,
      notice: () => `<div class="bg-raise border-l-4 border-brand p-3">${heading(b)}${body()}${button(b)}</div>`,
      spacer: () => '<div class="h-8"></div>'
    }[b.type];
    if (!inner) return null;
    const visible = b.device === 'mobile' ? 'only-mobile' : b.device === 'desktop' ? 'only-desktop' : '';
    return el(`<div class="site-block ${visible} ${b.align === 'center' ? 'text-center' : ''}">${inner()}</div>`);
  }

  // ---- Home page sections ----
  const BUILTINS = {
    slides: 'slides', buyAgain: 'buyAgain', store: 'categories', hook: 'hook', rewardCard: 'rewardCard',
    idSale: 'idSale', howto: 'howto', recent: 'recentBox', help: 'help', footer: 'siteFooter'
  };

  function renderHome() {
    const home = $('tab-home');
    home.querySelectorAll(':scope > .site-block').forEach((node) => node.remove());
    const used = new Set();
    for (const b of SITE.home) {
      if (b.type !== 'builtin') {
        const node = !b.hidden && block(b);
        if (node) home.append(node);
        continue;
      }
      const node = $(BUILTINS[b.key]);
      if (!node) continue;
      used.add(b.key);
      node.classList.toggle('site-hidden', b.hidden === true || (b.key === 'slides' && !SITE.promos.some((p) => p.kind === 'slide')));
      node.classList.toggle('only-mobile', b.device === 'mobile');
      node.classList.toggle('only-desktop', b.device === 'desktop');
      home.append(node);
    }
    // Sections that the saved layout does not name keep their place at the end.
    if (SITE.home.length) Object.keys(BUILTINS).filter((k) => !used.has(k)).forEach((k) => home.append($(BUILTINS[k])));

    // Banners and the notice board come right under the slides.
    const extra = [];
    for (const p of SITE.promos.filter((x) => x.kind === 'banner')) {
      extra.push(el(`<div class="site-block">${picture(p, pick(p, 'title'))}${heading(p)}${p.body ? `<p>${esc(pick(p, 'body'))}</p>` : ''}${button(p)}</div>`));
    }
    const notices = SITE.promos.filter((x) => x.kind === 'notice');
    if (notices.length) {
      extra.push(el(`<div class="site-block bg-card border border-line rounded-lg p-4 space-y-2">${notices.map((n) => `
        <div ${n.link ? `data-link="${esc(n.link)}" class="cursor-pointer"` : ''}>
          <div class="font-bold text-brand"><i class="fa-solid fa-bullhorn mr-1"></i> ${esc(pick(n, 'title'))}</div>
          <div class="text-sm">${esc(pick(n, 'body'))}</div>
        </div>`).join('')}</div>`));
    }
    const slides = $('slides');
    if (extra.length) slides.after(...extra);

    // The FAQ shows above the help banner, unless the layout places it itself.
    if ((support.faq || []).some((f) => f.q) && !SITE.home.some((b) => b.type === 'faq')) {
      const faq = block({ type: 'faq', title: t('সাধারণ প্রশ্ন') });
      $('help').before(faq);
    }
  }

  // ---- Alerts, scrolling text and popups ----
  function renderStrips() {
    document.querySelectorAll('.site-strip').forEach((node) => node.remove());
    const header = document.querySelector('header');
    const strips = [];
    for (const p of SITE.promos.filter((x) => x.kind === 'alert')) {
      strips.push(`<div class="bg-red-600 text-white text-sm font-bold px-4 py-2 text-center" ${p.link ? `data-link="${esc(p.link)}"` : ''}>${esc(pick(p, 'title'))} ${esc(pick(p, 'body'))}</div>`);
    }
    const announcement = pick(general, 'announcement');
    if (announcement) strips.push(`<div class="bg-raise text-ink text-sm font-semibold px-4 py-2 text-center">${esc(announcement)}</div>`);
    if (general.orders === false) strips.push(`<div class="bg-red-600 text-white text-sm font-bold px-4 py-2 text-center">${t('এখন অর্ডার নেওয়া বন্ধ আছে।')}</div>`);
    const moving = SITE.promos.filter((x) => x.kind === 'marquee').map((p) => `${pick(p, 'title')} ${pick(p, 'body')}`.trim());
    if (moving.length) strips.push(`<div class="marquee bg-raise text-brand text-sm font-semibold py-1.5"><span>${esc(moving.join('   •   '))}</span></div>`);
    header.after(...strips.map((html) => el(`<div class="site-strip">${html}</div>`)));
  }

  function showPopup() {
    const popup = SITE.promos.find((p) => p.kind === 'popup' && !sessionStorage.getItem('dsbd_popup_' + p.id));
    if (!popup || SITE.page || SITE.missing) return;
    const dialog = el(`
      <dialog class="bg-card text-ink w-[min(92vw,400px)] p-4 border-2 border-brand text-center rounded-lg">
        ${picture(popup, pick(popup, 'title'))}
        <h2 class="text-2xl text-brand mt-2">${esc(pick(popup, 'title'))}</h2>
        <p class="text-sm mt-1">${esc(pick(popup, 'body'))}</p>
        ${button(popup)}
        <button type="button" class="tap w-full justify-center font-bold mt-2">${t('বন্ধ করুন')}</button>
      </dialog>`);
    document.body.append(dialog);
    dialog.lastElementChild.onclick = () => dialog.close();
    dialog.addEventListener('click', (e) => { if (e.target.closest('[data-link]')) dialog.close(); });
    dialog.addEventListener('close', () => { sessionStorage.setItem('dsbd_popup_' + popup.id, '1'); dialog.remove(); });
    dialog.showModal();
  }

  // ---- Pages ----
  function renderPage() {
    const box = $('tab-page');
    if (SITE.page) {
      box.innerHTML = `<h1 class="text-4xl leading-tight">${esc(pick(SITE.page, 'title'))}</h1>`;
      box.append(...SITE.page.blocks.filter((b) => !b.hidden).map(block).filter(Boolean));
    } else if (SITE.missing) {
      box.innerHTML = `<p class="text-center font-bold py-10">${t('পেজটি পাওয়া যায়নি।')}</p>`;
    }
  }

  // ---- Footer ----
  const footerBase = $('siteFooter').innerHTML;
  function renderFooter() {
    const footer = $('siteFooter');
    footer.innerHTML = footerBase;
    translate(footer);
    if (pick(general, 'footerText')) footer.firstElementChild.textContent = pick(general, 'footerText');
    const links = [
      ...(SITE.pages || []).map((p) => [`/p/${p.slug}`, pick(p, 'title')]),
      support.facebook && [support.facebook, 'Facebook'],
      support.telegram && [support.telegram, 'Telegram'],
      support.youtube && [support.youtube, 'YouTube'],
      support.email && [`mailto:${support.email}`, support.email]
    ].filter(Boolean);
    const note = pick(support, 'note');
    footer.append(el(`<span class="block mt-2">${note ? `<span class="block mb-1">${esc(note)}</span>` : ''}${links.map(([href, label]) =>
      `<a class="underline mx-2 inline-block py-1" href="${esc(href)}" ${href.startsWith('https') ? 'target="_blank" rel="noopener noreferrer"' : ''}>${esc(label)}</a>`).join('')}</span>`));
  }

  // ---- Payment settings ----
  function applyPayment() {
    $('payOptWallet').classList.toggle('site-hidden', payment.walletEnabled === false);
    $('moneyForm').classList.toggle('site-hidden', payment.addMoneyEnabled === false);
    const note = pick(payment, 'instructions');
    $('payNote').textContent = note;
    $('payNote').classList.toggle('hidden', !note);
    selectPayMethod(state.payMethod);
  }

  // ---- Notifications about orders and payments ----
  const STATUS_TEXT = {
    Pending: 'অর্ডার #{code}: পেমেন্ট চেক হচ্ছে', Processing: 'অর্ডার #{code}: ডায়মন্ড পাঠানো হচ্ছে',
    Completed: 'অর্ডার #{code}: সম্পন্ন হয়েছে', Rejected: 'অর্ডার #{code}: বাতিল হয়েছে',
    TopUpApproved: 'আপনার Add Money অনুমোদন হয়েছে', TopUpRejected: 'আপনার Add Money বাতিল হয়েছে'
  };
  const message = (n) => n.message || t(STATUS_TEXT[n.status] || '', { code: n.orderCode });
  let notices = [];
  let announced = null;

  const bell = el(`<button type="button" class="relative border border-line rounded-lg h-11 md:h-10 w-11 md:w-10 hidden">
    <i class="fa-solid fa-bell text-brand"></i><span class="absolute -top-1 -right-1 bg-red-600 text-white text-[11px] rounded-full min-w-[18px] px-1 hidden"></span></button>`);
  const panel = el('<dialog class="bg-card text-ink w-[min(92vw,420px)] p-4 border border-line rounded-lg"></dialog>');
  $('headerWalletBalance').parentElement.before(bell);
  document.body.append(panel);

  function renderNotices() {
    const unseen = notices.filter((n) => !n.seen).length;
    bell.classList.toggle('hidden', !notices.length);
    // With an extra button the shop name needs to wrap on narrow phones.
    $('headerRow').classList.toggle('has-toggle', Boolean(design.modeToggle || notices.length));
    bell.setAttribute('aria-label', t('নোটিফিকেশন'));
    bell.lastElementChild.textContent = unseen;
    bell.lastElementChild.classList.toggle('hidden', !unseen);
  }

  bell.onclick = async () => {
    const ask = 'Notification' in window && Notification.permission === 'default';
    panel.innerHTML = `<h2 class="text-2xl mb-2">${t('নোটিফিকেশন')}</h2>
      <div class="space-y-2 max-h-[55vh] overflow-y-auto">${notices.map((n) => `
        <div class="border border-line rounded-lg p-2.5 ${n.seen ? '' : 'bg-raise'}">
          <div class="text-sm font-bold">${esc(message(n))}</div>
          <div class="text-[12px] text-muted">${timeAgo(n.at)}</div>
        </div>`).join('') || `<p>${t('এখনো কোনো নোটিফিকেশন নেই।')}</p>`}</div>
      ${ask ? `<button type="button" id="askNotify" class="tap font-bold text-brand underline">${t('ফোনে নোটিফিকেশন চালু করুন')}</button>` : ''}
      <button type="button" id="closeNotices" class="tap w-full justify-center font-bold">${t('বন্ধ করুন')}</button>`;
    panel.showModal();
    $('closeNotices').onclick = () => panel.close();
    if (ask) $('askNotify').onclick = (e) => Notification.requestPermission().then(() => e.target.remove());
    if (notices.some((n) => !n.seen)) {
      await apiFetch('/api/notifications/seen', { method: 'POST' }).catch(() => {});
      notices.forEach((n) => { n.seen = 1; });
      renderNotices();
    }
  };

  async function loadNotices() {
    try {
      notices = await apiFetch('/api/notifications');
    } catch {
      return;
    }
    // Phone or computer notification for what arrived while the page was open.
    const fresh = announced === null ? [] : notices.filter((n) => !n.seen && n.id > announced);
    announced = Math.max(announced ?? 0, ...notices.map((n) => n.id));
    fresh.forEach((n) => {
      showToast(message(n));
      try {
        if (Notification.permission === 'granted') new Notification(SITE.design.siteName || 'Diamond Shop BD', { body: message(n) });
      } catch {
        // Some phones only allow this from a service worker.
      }
    });
    renderNotices();
  }

  // ---- Visitor counting ----
  const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  // Not the Client ID: this one is only used to count visitors.
  function visitorId() {
    let id = localStorage.getItem('dsbd_vid');
    if (!id) localStorage.setItem('dsbd_vid', (id = randomId()));
    return id;
  }
  // The owner's own browser is not counted.
  const counting = () => !SITE.preview && window.SITE && !localStorage.getItem('dsbd_admin_here');
  let firstView = true;

  async function track(type, path) {
    if (!counting()) return;
    let session = sessionStorage.getItem('dsbd_sid');
    if (!session) sessionStorage.setItem('dsbd_sid', (session = randomId()));
    const timing = performance.getEntriesByType('navigation')[0];
    try {
      const res = await fetch('/api/t', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          t: type, v: visitorId(), s: session, p: path,
          r: firstView ? document.referrer : '',
          load: firstView && timing ? Math.round(timing.domContentLoadedEventEnd) : 0
        })
      });
      firstView = false;
      if (res.status === 200) sessionStorage.setItem('dsbd_sid', (await res.json()).s);
    } catch {
      // Counting never disturbs the shop.
    }
  }

  let lastPath = '';
  function currentPath() {
    if (currentTab === 'page') return location.pathname;
    if (currentTab === 'product') return `/c/${state.category}`;
    return currentTab === 'home' ? '/' : `/${currentTab}`;
  }
  function viewed() {
    const path = currentPath();
    if (path === lastPath) return;
    lastPath = path;
    track('view', path);
  }

  // ---- Start ----
  function renderAll() {
    renderSlides();
    renderPage();
    renderHome();
    renderStrips();
    renderFooter();
    applyPayment();
    renderNotices();
  }

  const usualSwitchTab = switchTab;
  // Leaving a /p/ page puts the usual address back.
  switchTab = (tab, ...rest) => {
    if (currentTab === 'page' && tab !== 'page') history.replaceState(history.state, '', '/');
    usualSwitchTab(tab, ...rest);
    viewed();
  };
  const usualSetLanguage = setLanguage;
  setLanguage = (code) => {
    usualSetLanguage(code);
    setTimeout(renderAll);
  };

  allPackages().then((all) => {
    const prices = all.filter((p) => p.category === 'weekly').map((p) => p.price);
    weeklyPrice = prices.length ? String(Math.min(...prices)) : '';
    renderSlides();
  }, () => {});

  if (window.SITE) renderAll();
  if (SITE.page || SITE.missing) {
    switchTab('page', true);
    history.replaceState({ tab: 'page' }, '');
  }
  addEventListener('popstate', () => { if (history.state?.tab === 'page') renderPage(); });
  viewed();
  showPopup();
  loadNotices();
  setInterval(() => {
    if (document.hidden) return;
    track('ping', currentPath());
  }, 60000);
  setInterval(() => { if (!document.hidden) loadNotices(); }, 30000);
})();
