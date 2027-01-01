// Every setting the owner can change, with its default and what is allowed in it.
import { HttpError } from './lib.js';
import { ACTIONS, withMethods } from './payments.js';

export const FONTS = ['Hind Siliguri', 'Anek Bangla', 'Noto Sans Bengali', 'Noto Serif Bengali', 'Baloo Da 2', 'Galada', 'Poppins', 'Inter', 'Roboto'];
export const TIMEZONES = ['Asia/Dhaka', 'Asia/Kolkata', 'Asia/Jakarta', 'Asia/Dubai', 'Asia/Riyadh', 'Asia/Kuala_Lumpur', 'UTC'];

const str = (def = '', max = 200) => ({ type: 'str', def, max });
const color = (def) => ({ type: 'color', def });
const int = (def, min, max) => ({ type: 'int', def, min, max });
const bool = (def) => ({ type: 'bool', def });
const pick = (def, options) => ({ type: 'pick', def, options });
const image = (def = '') => ({ type: 'image', def });
const url = (def = '') => ({ type: 'url', def });
const phone = (def) => ({ type: 'phone', def });
const list = (item, max = 50) => ({ type: 'list', def: [], item, max });

const BLOCK_TYPES = ['builtin', 'heading', 'text', 'image', 'video', 'button', 'faq', 'notice', 'spacer'];
export const BUILTIN_SECTIONS = ['slides', 'buyAgain', 'store', 'hook', 'rewardCard', 'idSale', 'howto', 'recent', 'help', 'footer'];

export const BLOCK = {
  id: str('', 40),
  type: pick('text', BLOCK_TYPES),
  key: pick('', ['', ...BUILTIN_SECTIONS]),
  hidden: bool(false),
  device: pick('all', ['all', 'mobile', 'desktop']),
  align: pick('left', ['left', 'center']),
  title: str('', 200),
  titleEn: str('', 200),
  body: str('', 5000),
  bodyEn: str('', 5000),
  image: image(),
  imageMobile: image(),
  link: url(),
  button: str('', 60),
  buttonEn: str('', 60)
};

export const SCHEMA = {
  design: {
    siteName: str('DIAMOND SHOP BD', 40),
    tagline: str('', 80),
    logo: image('/img/gem.webp'),
    favicon: image('/img/icon-192.png'),
    mode: pick('dark', ['dark', 'light']),
    modeToggle: bool(false),
    brand: color('#ffc21a'),
    secondary: color('#34d399'),
    page: color('#0c0910'),
    ink: color('#ffffff'),
    muted: color('#b9aec6'),
    card: color('#18131f'),
    raise: color('#251d2f'),
    line: color('#3a2f47'),
    header: color('#08060b'),
    footer: color('#0c0910'),
    button1: color('#ffe04a'),
    button2: color('#ffa000'),
    buttonText: color('#160900'),
    lightPage: color('#f6f5f9'),
    lightInk: color('#17121f'),
    lightMuted: color('#5d536b'),
    lightCard: color('#ffffff'),
    lightRaise: color('#efecf5'),
    lightLine: color('#d8d2e3'),
    lightHeader: color('#ffffff'),
    lightBrand: color('#8a5a00'),
    font: pick('Hind Siliguri', FONTS),
    headingFont: pick('Anek Bangla', FONTS),
    fontSize: int(16, 14, 20),
    bodyWeight: pick('400', ['400', '500', '600']),
    headingWeight: pick('800', ['500', '600', '700', '800']),
    lineHeight: int(150, 120, 200), // percent
    radius: int(3, 0, 24),
    buttonStyle: pick('cut', ['cut', 'rounded', 'pill', 'square']),
    shadow: pick('none', ['none', 'soft', 'strong']),
    width: int(1024, 768, 1440),
    spacing: int(24, 8, 56),
    headerStyle: pick('split', ['split', 'center']),
    navStyle: pick('iconsText', ['iconsText', 'icons']),
    bottomNav: bool(true),
    chatButton: bool(true),
    columnsMobile: pick('2', ['2', '3']),
    columnsDesktop: pick('4', ['3', '4', '5', '6']),
    bannerMobile: int(316, 180, 520),
    bannerDesktop: int(460, 240, 680),
    customCss: str('', 20000)
  },
  general: {
    status: pick('open', ['open', 'maintenance', 'closed']),
    statusMessage: str('আমরা কাজ করছি। একটু পরে আবার আসুন।', 300),
    statusMessageEn: str('We are working on the shop. Please come back soon.', 300),
    registration: bool(true),
    orders: bool(true),
    language: pick('bn', ['bn', 'en']),
    timezone: pick('Asia/Dhaka', TIMEZONES),
    announcement: str('', 300),
    announcementEn: str('', 300),
    footerText: str('', 300),
    footerTextEn: str('', 300),
    retentionDays: int(400, 30, 1100),
    autoBackup: pick('daily', ['off', 'daily', 'weekly'])
  },
  support: {
    whatsapp: phone('01767952819'),
    email: str('', 120),
    facebook: url(),
    telegram: url(),
    youtube: url(),
    hours: str('সকাল ৮টা থেকে রাত ১২টা', 100),
    hoursEn: str('8 AM to 12 midnight', 100),
    note: str('', 500),
    noteEn: str('', 500),
    faq: list({ q: str('', 200), qEn: str('', 200), a: str('', 1000), aEn: str('', 1000) }, 40)
  },
  payment: {
    bkash: phone('01767952819'),
    bkashEnabled: bool(true),
    walletEnabled: bool(true),
    addMoneyEnabled: bool(true),
    minTopUp: int(10, 10, 10000),
    instructions: str('', 800),
    instructionsEn: str('', 800),
    // The ways to send money. bkash and bkashEnabled above follow the bKash entry.
    methods: list({
      id: str('', 20), name: str('', 30), number: str('', 30), action: pick('send', ACTIONS), color: color('#e2136e'),
      enabled: bool(false), instructions: str('', 500), instructionsEn: str('', 500), qr: image()
    }, 10)
  },
  seo: {
    title: str('Free Fire Diamond Top Up BD | ফ্রি ফায়ার ডায়মন্ড টপ আপ - Diamond Shop BD', 120),
    description: str('বাংলাদেশে বিকাশ দিয়ে ফ্রি ফায়ার ডায়মন্ড, উইকলি ও মান্থলি টপ আপ করুন। Buy Free Fire diamonds in Bangladesh with bKash at Diamond Shop BD.', 320),
    keywords: str('', 300),
    ogImage: image('/img/icon-192.png'),
    siteUrl: url('https://store.diamondshop.workers.dev'),
    index: bool(true)
  },
  home: { sections: list(BLOCK, 60) },
  // Changes any text of the shop page. "from" is the text as it is written now.
  texts: { overrides: list({ from: str('', 600), bn: str('', 600), en: str('', 600) }, 400) }
};

// These are previewed before they go live.
export const DRAFTED = ['design', 'home'];

const IMAGE = /^(\/(img|media)\/[\w./-]{1,200}|https:\/\/[^\s"'<>()\\]{1,400})?$/;
const URL_OK = /^((https:\/\/|tel:|mailto:|#|\/(?!\/))[^\s"'<>\\]{0,500})?$/;

function cleanValue(rule, value, name) {
  const bad = () => {
    throw new HttpError(400, `সঠিক মান দিন: ${name}`);
  };
  switch (rule.type) {
    case 'str':
      if (typeof value !== 'string') bad();
      if (value.length > rule.max) bad();
      return value;
    case 'color':
      return /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : bad();
    case 'int':
      return Number.isInteger(value) && value >= rule.min && value <= rule.max ? value : bad();
    case 'bool':
      return typeof value === 'boolean' ? value : bad();
    case 'pick':
      return rule.options.includes(value) ? value : bad();
    case 'image':
      return typeof value === 'string' && IMAGE.test(value) ? value : bad();
    case 'url':
      return typeof value === 'string' && URL_OK.test(value) ? value : bad();
    case 'phone':
      return /^01[3-9]\d{8}$/.test(value) ? value : bad();
    case 'list':
      if (!Array.isArray(value) || value.length > rule.max) bad();
      return value.map((item) => clean(rule.item, item, name));
    default:
      return bad();
  }
}

// Keeps only known fields, and checks each one. Missing fields are left out.
export function clean(shape, input, name = '') {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, `সঠিক তথ্য দিন। ${name}`);
  const out = {};
  for (const [key, rule] of Object.entries(shape)) {
    if (input[key] !== undefined) out[key] = cleanValue(rule, input[key], key);
  }
  return out;
}

export function cleanSection(key, input) {
  const value = clean(SCHEMA[key], input, key);
  const css = value.customCss;
  // CSS goes inside a <style> tag, so nothing that could leave it, load other files or run code.
  if (css && /<|@import|url\s*\(|expression\s*\(|javascript:|behavior\s*:|\\/i.test(css)) {
    throw new HttpError(400, 'Custom CSS-এ <, \\, @import, url() ব্যবহার করা যাবে না।');
  }
  return value;
}

export const defaults = (key) =>
  Object.fromEntries(Object.entries(SCHEMA[key]).map(([name, rule]) => [name, structuredClone(rule.def)]));

const parse = (value) => {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

// The settings in use: defaults, changed by what the owner saved. A preview uses drafts.
export async function getConfig(env, keys = Object.keys(SCHEMA), preview = false) {
  const { results } = await env.DB.prepare(
    `SELECT key, value, draft FROM site_config WHERE key IN (${keys.map(() => '?').join(',')})`
  )
    .bind(...keys)
    .all();
  const saved = Object.fromEntries(results.map((row) => [row.key, row]));
  return Object.fromEntries(
    keys.map((key) => {
      const row = saved[key];
      const stored = parse((preview && row?.draft) || row?.value);
      const value = { ...defaults(key), ...stored };
      return [key, key === 'payment' ? withMethods(value) : value];
    })
  );
}
