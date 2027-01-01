-- Money back on completed orders. Rewards are counted in paisa (1 taka = 100 paisa).
ALTER TABLE orders ADD COLUMN reward_paisa INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN reward_ref TEXT; -- set when the reward is paid, and again if it is taken back
-- The part of a taka that is not in the balance yet. Always 0 to 99.
ALTER TABLE wallets ADD COLUMN reward_paisa INTEGER NOT NULL DEFAULT 0;
