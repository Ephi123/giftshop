-- About the customer (migration 056): sex and birth year, both optional, given on the Account page.
-- Only Admin → Sales uses them, added up by group, so Mesob sees who buys what.
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS sex text CHECK (sex IN ('female', 'male'));
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS birth_year smallint CHECK (birth_year BETWEEN 1900 AND 2100);
