-- All money values are whole taka.
CREATE TABLE packages (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price >= 1),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_packages_category ON packages (category, price);

CREATE TABLE wallets (
  client_id TEXT PRIMARY KEY,
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0)
);

CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  order_code TEXT NOT NULL UNIQUE,
  client_id TEXT NOT NULL,
  package_id TEXT NOT NULL,
  package_name TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price >= 1),
  player_id TEXT NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('Wallet', 'bKash')),
  sender_number TEXT NOT NULL DEFAULT '',
  trx_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending', 'Processing', 'Completed', 'Rejected')),
  refund_ref TEXT, -- set once, when a wallet order is rejected and refunded
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_orders_client ON orders (client_id, created_at);
CREATE INDEX idx_orders_created ON orders (created_at);

CREATE TABLE wallet_requests (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 1),
  sender_number TEXT NOT NULL,
  trx_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending', 'Completed', 'Rejected')),
  review_ref TEXT, -- set once, by the review that approved or rejected it
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_wallet_requests_client ON wallet_requests (client_id, created_at);
CREATE INDEX idx_wallet_requests_created ON wallet_requests (created_at);

-- One row per bKash TrxID, shared by orders and top-ups, so a payment counts once.
CREATE TABLE used_trx (
  trx_id TEXT PRIMARY KEY,
  used_for TEXT NOT NULL,
  ref_id TEXT NOT NULL
);

CREATE TABLE login_attempts (
  ip TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);
