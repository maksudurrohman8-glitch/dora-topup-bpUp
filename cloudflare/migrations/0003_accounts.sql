-- Optional customer accounts. An account's id is used as the client_id of its orders and wallet.
CREATE TABLE accounts (
  id TEXT PRIMARY KEY, -- 'acct_' + random
  phone TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  reset_hash TEXT, -- one-time password reset code
  reset_expires INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_account ON sessions (account_id);
