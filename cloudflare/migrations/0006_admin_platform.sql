-- Super admin platform. Only adds tables, columns and triggers: no existing data is changed.

-- ---- Admin accounts, sessions and logs ----
-- The owner (ADMIN_USER secret) is not stored here and always works.
CREATE TABLE admins (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL,
  permissions TEXT, -- JSON list that replaces the role's permissions, or NULL
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_login TEXT
);
CREATE TABLE admin_sessions (
  token_hash TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL, -- 'owner' or admins.id
  ip TEXT NOT NULL DEFAULT '',
  agent TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE login_history (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL,
  ok INTEGER NOT NULL,
  ip TEXT NOT NULL DEFAULT '',
  agent TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE TABLE admin_logs (
  id INTEGER PRIMARY KEY,
  admin TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ---- Settings, pages, banners and images ----
CREATE TABLE site_config (
  key TEXT PRIMARY KEY,
  value TEXT, -- published JSON
  draft TEXT, -- unpublished JSON
  updated_at TEXT,
  updated_by TEXT
);
CREATE TABLE pages (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  title_en TEXT NOT NULL DEFAULT '',
  draft TEXT NOT NULL DEFAULT '[]',
  published TEXT,
  seo_title TEXT NOT NULL DEFAULT '',
  seo_description TEXT NOT NULL DEFAULT '',
  og_image TEXT NOT NULL DEFAULT '',
  noindex INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE TABLE promos (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL, -- slide, banner, popup, notice, marquee, alert
  title TEXT NOT NULL DEFAULT '',
  title_en TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  body_en TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  image_mobile TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  button TEXT NOT NULL DEFAULT '',
  button_en TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT NOT NULL DEFAULT '',
  ends_at TEXT NOT NULL DEFAULT ''
);
-- The three banner slides that were written into the page, so they can now be edited.
INSERT INTO promos (id, kind, title, title_en, body, body_en, image, image_mobile, link, button, button_en, sort) VALUES
  ('slide-1', 'slide', 'ডায়মন্ড টপআপ', 'Diamond top-up', '⚡ ২ সেকেন্ডে টপআপ সার্ভিস', '⚡ Top-up service in 2 seconds',
   '/img/ff/slide-1.webp', '/img/ff/slide-1-m.webp', '#categories', 'প্যাকেজ দেখুন', 'See packages', 1),
  ('slide-2', 'slide', 'উইকলি ও মান্থলি মেম্বারশিপ', 'Weekly & Monthly membership', '৳{weeklyPrice} থেকে শুরু', 'From ৳{weeklyPrice}',
   '/img/ff/slide-2.webp', '/img/ff/slide-2-m.webp', '#cat:weekly', 'মেম্বারশিপ কিনুন', 'Get membership', 2),
  ('slide-3', 'slide', 'Free Fire ID কিনতে চান?', 'Want a Free Fire ID?', 'বাংলাদেশ ও ইন্দোনেশিয়া সার্ভার', 'Bangladesh and Indonesia servers',
   '/img/ff/slide-3.webp', '/img/ff/slide-3-m.webp', '#idSale', 'ID দেখুন', 'See IDs', 3);
CREATE TABLE media (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_by TEXT NOT NULL DEFAULT ''
);

-- ---- Products ----
CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  badge TEXT NOT NULL,
  badge_en TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '',
  background TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
INSERT INTO categories (id, title, badge, badge_en, icon, background, sort) VALUES
  ('uid', 'UID Topup [BD SERVER]', 'ইউ আইডি টপআপ', 'UID Topup', '/img/uid.webp', '/img/ff/uid.webp', 1),
  ('weekly', 'Weekly / Monthly', 'উইকলি মান্থলি', 'Weekly & Monthly', '/img/weekly.webp', '/img/ff/weekly.webp', 2),
  ('diamond', 'Diamond Packages', 'ডায়মন্ড প্যাক', 'Diamond Pack', '/img/diamond.webp', '/img/ff/diamond.webp', 3),
  ('weeklylite', 'Weekly Lite', 'উইকলি লাইট', 'Lite Pack', '/img/weeklylite.webp', '/img/ff/weeklylite.webp', 4),
  ('like', 'Like', '১০০ লাইক প্রতিদিন', '100 Likes a Day', '/img/like.webp', '/img/ff/like.webp', 5),
  ('indonesia', 'Indonesia Server', 'ইন্দোনেশিয়া সার্ভার', 'Indonesia', '/img/indonesia.webp', '/img/ff/indonesia.webp', 6),
  ('levelup', 'Level Up Pass', 'লেভেল আপ পাস', 'Level Pass', '/img/levelup.webp', '/img/ff/levelup.webp', 7);

ALTER TABLE packages ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE packages ADD COLUMN image TEXT NOT NULL DEFAULT '';
ALTER TABLE packages ADD COLUMN label TEXT NOT NULL DEFAULT ''; -- special offer text
ALTER TABLE packages ADD COLUMN discount_price INTEGER CHECK (discount_price IS NULL OR discount_price >= 1);
ALTER TABLE packages ADD COLUMN stock INTEGER CHECK (stock IS NULL OR stock >= 0); -- NULL = unlimited
ALTER TABLE packages ADD COLUMN featured INTEGER NOT NULL DEFAULT 0;
ALTER TABLE packages ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE packages ADD COLUMN sort INTEGER NOT NULL DEFAULT 0;

-- ---- Customers, orders and notifications ----
ALTER TABLE accounts ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE accounts ADD COLUMN block_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN last_login TEXT;

CREATE TABLE order_events (
  id INTEGER PRIMARY KEY,
  order_id TEXT NOT NULL,
  from_status TEXT NOT NULL DEFAULT '',
  to_status TEXT NOT NULL DEFAULT '', -- empty for a note
  note TEXT NOT NULL DEFAULT '',
  admin TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_order_events_order ON order_events (order_id, id);

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY,
  client_id TEXT NOT NULL,
  order_code TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '', -- the new order or payment status
  message TEXT NOT NULL DEFAULT '', -- written by an admin
  seen INTEGER NOT NULL DEFAULT 0,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_notifications_client ON notifications (client_id, id);

-- ---- Wallet ledger ----
-- Triggers write one row for every wallet change, so none can be missed. The server says why in
-- ledger_context, inside the same transaction as the change.
CREATE TABLE wallet_ledger (
  id INTEGER PRIMARY KEY,
  client_id TEXT NOT NULL,
  delta INTEGER NOT NULL, -- taka
  balance_after INTEGER NOT NULL,
  paisa_after INTEGER NOT NULL DEFAULT 0,
  type TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_wallet_ledger_client ON wallet_ledger (client_id, id);
CREATE TABLE ledger_context (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  type TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL DEFAULT ''
);
INSERT INTO ledger_context (id) VALUES (1);
INSERT INTO wallet_ledger (client_id, delta, balance_after, paisa_after, type, reason, actor)
  SELECT client_id, balance, balance, reward_paisa, 'opening', 'Balance when the ledger started', 'system'
  FROM wallets WHERE balance <> 0 OR reward_paisa <> 0;

CREATE TRIGGER wallet_ledger_insert AFTER INSERT ON wallets WHEN NEW.balance <> 0 OR NEW.reward_paisa <> 0
BEGIN
  INSERT INTO wallet_ledger (client_id, delta, balance_after, paisa_after, type, reason, actor)
  SELECT NEW.client_id, NEW.balance, NEW.balance, NEW.reward_paisa, type, reason, actor FROM ledger_context;
END;
CREATE TRIGGER wallet_ledger_update AFTER UPDATE ON wallets
WHEN NEW.balance <> OLD.balance OR NEW.reward_paisa <> OLD.reward_paisa
BEGIN
  INSERT INTO wallet_ledger (client_id, delta, balance_after, paisa_after, type, reason, actor)
  SELECT NEW.client_id, NEW.balance - OLD.balance, NEW.balance, NEW.reward_paisa, type, reason, actor FROM ledger_context;
END;
CREATE TRIGGER wallet_ledger_delete AFTER DELETE ON wallets WHEN OLD.balance <> 0 OR OLD.reward_paisa <> 0
BEGIN
  INSERT INTO wallet_ledger (client_id, delta, balance_after, paisa_after, type, reason, actor)
  SELECT OLD.client_id, -OLD.balance, 0, 0, type, reason, actor FROM ledger_context;
END;

-- ---- Visitor analytics. No IP address or other personal detail is kept. ----
CREATE TABLE visitors (
  id TEXT PRIMARY KEY, -- random, made by the browser
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  visits INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE visits (
  id TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  day TEXT NOT NULL, -- in the shop's time zone
  hour INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  is_new INTEGER NOT NULL,
  country TEXT NOT NULL,
  device TEXT NOT NULL,
  browser TEXT NOT NULL,
  os TEXT NOT NULL,
  referrer TEXT NOT NULL,
  landing TEXT NOT NULL,
  pages INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_visits_day ON visits (day);
CREATE INDEX idx_visits_seen ON visits (last_seen);
CREATE TABLE page_views (
  id INTEGER PRIMARY KEY,
  day TEXT NOT NULL,
  path TEXT NOT NULL
);
CREATE INDEX idx_page_views_day ON page_views (day, path);
CREATE TABLE daily_visitors (
  day TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  PRIMARY KEY (day, visitor_id)
) WITHOUT ROWID;
CREATE TABLE daily_stats (
  day TEXT PRIMARY KEY,
  visitors INTEGER NOT NULL DEFAULT 0,
  new_visitors INTEGER NOT NULL DEFAULT 0,
  visits INTEGER NOT NULL DEFAULT 0,
  page_views INTEGER NOT NULL DEFAULT 0,
  load_ms INTEGER NOT NULL DEFAULT 0,
  load_count INTEGER NOT NULL DEFAULT 0,
  errors INTEGER NOT NULL DEFAULT 0
);

-- ---- Backups ----
CREATE TABLE backups (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL, -- manual, auto, pre-restore, imported
  scope TEXT NOT NULL,
  manifest TEXT NOT NULL DEFAULT '{}', -- rows saved per table
  size INTEGER NOT NULL DEFAULT 0,
  verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_by TEXT NOT NULL
);
CREATE TABLE backup_chunks (
  backup_id TEXT NOT NULL,
  tbl TEXT NOT NULL,
  seq INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (backup_id, tbl, seq)
);
