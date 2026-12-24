-- The site footer (migration 059): contact numbers, emails, locations, social and other links,
-- set in Admin → Footer. One row; until it's saved the built-in footer shows.
CREATE TABLE IF NOT EXISTS site_footer (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  content jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
