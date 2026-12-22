-- Looks for the home page (one per event: Genna, Valentine's…), made in Admin → Home page: any of
-- its fixed words (English and Amharic), its pictures and its colours. At most one is live; with
-- none live the home page shows its built-in look.
CREATE TABLE IF NOT EXISTS home_looks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  content jsonb NOT NULL DEFAULT '{}',
  live boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES app_users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS home_looks_one_live ON home_looks (live) WHERE live;
-- Replaced by home_looks before it was ever used.
DROP TABLE IF EXISTS home_story;
