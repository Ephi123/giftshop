-- Dates to remember (migration 060): a customer's birthdays, anniversaries and holidays of the
-- people they love. A few days before each one, Mesob reminds them (notification, email, Telegram)
-- with a link to find a gift. month/day: the Gregorian date it comes back on every year.
CREATE TABLE IF NOT EXISTS customer_dates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  person_name text NOT NULL CHECK (char_length(person_name) BETWEEN 1 AND 60),
  occasion text NOT NULL CHECK (occasion IN ('birthday', 'anniversary', 'holiday', 'graduation', 'other')),
  label text NOT NULL DEFAULT '' CHECK (char_length(label) <= 60),
  month smallint NOT NULL CHECK (month BETWEEN 1 AND 12),
  day smallint NOT NULL CHECK (day BETWEEN 1 AND 31),
  remind_days smallint NOT NULL DEFAULT 7 CHECK (remind_days IN (1, 3, 7, 14)),
  -- The occurrence last reminded about, so each comes once a year.
  reminded_for date,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_dates_user_idx ON customer_dates(user_id);
