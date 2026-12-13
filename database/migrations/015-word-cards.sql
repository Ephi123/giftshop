-- Word cards admins create and edit (Admin -> Word cards). Customers tap one to put
-- its words on their gift note. The app also applies this itself on start-up and
-- adds the six starting cards the first time the table is created.
CREATE TABLE IF NOT EXISTS word_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  symbol text NOT NULL DEFAULT '',
  word text NOT NULL CHECK (btrim(word) <> ''),
  sound text NOT NULL DEFAULT '',
  meaning_en text NOT NULL DEFAULT '',
  meaning_am text NOT NULL DEFAULT '',
  occasion_en text NOT NULL DEFAULT '',
  occasion_am text NOT NULL DEFAULT '',
  note text NOT NULL CHECK (btrim(note) <> ''),
  gloss text NOT NULL DEFAULT '',
  colour text NOT NULL DEFAULT 'green' CHECK (colour IN ('green', 'red', 'blue', 'gold')),
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS word_cards_order_idx ON word_cards(sort_order, created_at);
