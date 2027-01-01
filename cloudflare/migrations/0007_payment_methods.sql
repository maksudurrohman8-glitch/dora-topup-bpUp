-- Which payment method a customer used, and the number they were told to pay.
-- payment_method stays 'Wallet' or 'bKash', where 'bKash' now means any money sent by hand.
-- Nullable on purpose: older rows and older backups have none, and they were all bKash.
ALTER TABLE orders ADD COLUMN pay_method TEXT;
ALTER TABLE orders ADD COLUMN pay_name TEXT;
ALTER TABLE orders ADD COLUMN pay_to TEXT;
ALTER TABLE wallet_requests ADD COLUMN pay_method TEXT;
ALTER TABLE wallet_requests ADD COLUMN pay_name TEXT;
ALTER TABLE wallet_requests ADD COLUMN pay_to TEXT;
