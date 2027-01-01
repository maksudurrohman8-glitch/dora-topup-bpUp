-- Settings the owner changes in the admin page.
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
-- Percent of each completed order that goes back to the customer's wallet. 0 = off.
INSERT INTO settings (key, value) VALUES ('reward_percent', 0);
