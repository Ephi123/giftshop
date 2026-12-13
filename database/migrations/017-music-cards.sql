-- Music cards (songs with lyrics) and songs sent with gifts. The app also applies this itself on start-up.
-- Music cards: songs admins add (Admin -> Music cards). Each may sit under a word
-- card (ፍቅር, ናፍቆት, ...) as its category. Customers send a song with a gift; the
-- recipient hears it and reads its lyrics after opening.
CREATE TABLE IF NOT EXISTS music_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (btrim(title) <> ''),
  artist text NOT NULL DEFAULT '',
  word_card_id uuid REFERENCES word_cards(id) ON DELETE SET NULL,
  lyrics text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  audio_content_type text NOT NULL CHECK (audio_content_type LIKE 'audio/%'),
  audio_file_name text NOT NULL,
  audio_data bytea NOT NULL,
  audio_size_bytes integer NOT NULL CHECK (audio_size_bytes > 0),
  audio_updated_at timestamptz NOT NULL DEFAULT now(),
  -- Only a clip of the uploaded song is stored, at most half of it, chosen by the
  -- admin: how long it plays, how long the original was, and where the clip starts.
  audio_seconds real,
  original_seconds real,
  clip_start_seconds real,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS music_cards_order_idx ON music_cards(sort_order, created_at);

-- A gift carries a recorded video or voice message, a song, or both. A song that
-- was sent can't be deleted (hide it instead), so recipients can still play it.
ALTER TABLE gifts ADD COLUMN IF NOT EXISTS music_card_id uuid REFERENCES music_cards(id) ON DELETE RESTRICT;
ALTER TABLE gifts ALTER COLUMN media_type DROP NOT NULL;
ALTER TABLE gifts ALTER COLUMN media_content_type DROP NOT NULL;
ALTER TABLE gifts ALTER COLUMN media_file_name DROP NOT NULL;
ALTER TABLE gifts ALTER COLUMN media_storage_key DROP NOT NULL;
ALTER TABLE gifts ALTER COLUMN media_data_base64 DROP NOT NULL;
ALTER TABLE gifts ALTER COLUMN media_size_bytes DROP NOT NULL;
ALTER TABLE gifts DROP CONSTRAINT IF EXISTS gifts_content_check;
ALTER TABLE gifts ADD CONSTRAINT gifts_content_check CHECK (
  (media_type IS NOT NULL AND media_content_type IS NOT NULL AND media_file_name IS NOT NULL
     AND media_data_base64 IS NOT NULL AND media_size_bytes IS NOT NULL)
  OR (media_type IS NULL AND media_content_type IS NULL AND media_file_name IS NULL
     AND media_data_base64 IS NULL AND media_size_bytes IS NULL AND music_card_id IS NOT NULL)
);
