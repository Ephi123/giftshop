-- 031: trust. Shop owners and service owners upload a business licence and a national ID, which the admin checks
-- before their products are for sale; buyers rate shop owners' products; customers report a
-- shop owner or service owner, and the admin answers (no action, a warning, hiding, or
-- turning the owner off). The app applies this itself on start-up.

ALTER TABLE user_notifications DROP CONSTRAINT IF EXISTS user_notifications_event_type_check;
ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_event_type_check
  CHECK (event_type IN ('order_placed', 'order_status_updated', 'delivery_completed', 'gift_opened', 'gift_replied',
                        'delivery_location_confirmed', 'delivery_assigned', 'driver_nearby', 'driver_arrived', 'holiday_sale',
                        'service_booked', 'service_gift_arrived', 'service_done', 'service_rated', 'service_submitted', 'service_reviewed',
                        'product_submitted', 'product_reviewed', 'shop_sale', 'withdrawal_requested', 'withdrawal_decided',
                        'documents_submitted', 'documents_reviewed', 'shop_rated', 'owner_reported', 'report_decided', 'owner_warned'));

-- Shop owners' and service owners' papers: a business licence and a national ID (a photo or
-- a PDF). They can add products or services, and customers can buy them, only once the admin
-- has checked both.
CREATE TABLE IF NOT EXISTS owner_documents (
  owner_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('licence', 'national_id')),
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'application/pdf')),
  file_name text NOT NULL,
  data_base64 text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0),
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, kind)
);
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS documents_status text NOT NULL DEFAULT 'missing'
  CHECK (documents_status IN ('missing', 'waiting', 'approved', 'not-approved'));
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS documents_note text;
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS documents_checked_at timestamptz;
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS documents_status text NOT NULL DEFAULT 'missing'
  CHECK (documents_status IN ('missing', 'waiting', 'approved', 'not-approved'));
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS documents_note text;
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS documents_checked_at timestamptz;
-- Papers sent before service owners had them too were kept in shop_owner_documents.
DO $$ BEGIN
  IF to_regclass('shop_owner_documents') IS NOT NULL THEN
    INSERT INTO owner_documents (owner_id, kind, content_type, file_name, data_base64, size_bytes, uploaded_at)
    SELECT owner_id, kind, content_type, file_name, data_base64, size_bytes, uploaded_at FROM shop_owner_documents
    ON CONFLICT (owner_id, kind) DO NOTHING;
    DROP TABLE shop_owner_documents;
  END IF;
END $$;
-- Admins: none of these rows means full access. A row limits an admin to these parts of the
-- admin area (see app/lib/adminAccess.ts); only full admins give or change admin access.
CREATE TABLE IF NOT EXISTS admin_permissions (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  areas text[] NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES app_users(id) ON DELETE SET NULL
);
-- What Google Gemini thought of an uploaded national ID (an opinion for the admin, who decides).
ALTER TABLE owner_documents ADD COLUMN IF NOT EXISTS ai_check jsonb;
ALTER TABLE owner_documents ADD COLUMN IF NOT EXISTS ai_checked_at timestamptz;
-- Which version of Mesbo's seller policy the owner agreed to, and when.
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS policy_version text;
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS policy_agreed_at timestamptz;
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS policy_version text;
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS policy_agreed_at timestamptz;
-- Why the admin turned an owner off (after a report), shown to the owner.
ALTER TABLE shop_owner_profiles ADD COLUMN IF NOT EXISTS off_reason text;
ALTER TABLE service_owner_profiles ADD COLUMN IF NOT EXISTS off_reason text;
-- Products of owners whose papers aren't checked yet are not for sale.
UPDATE products SET is_active = false
 WHERE owner_id IS NOT NULL AND is_active
   AND NOT EXISTS (SELECT 1 FROM shop_owner_profiles owners WHERE owners.user_id = products.owner_id AND owners.documents_status = 'approved');
-- Buyers rate a shop owner's product once their order is delivered; the admin can hide one.
CREATE TABLE IF NOT EXISTS shop_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  stars integer NOT NULL CHECK (stars BETWEEN 1 AND 5),
  review text,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, product_id)
);
CREATE INDEX IF NOT EXISTS shop_ratings_product_idx ON shop_ratings(product_id, updated_at DESC) WHERE NOT hidden;
CREATE INDEX IF NOT EXISTS shop_ratings_owner_idx ON shop_ratings(owner_id, updated_at DESC);
-- A customer reports a shop owner or service owner they bought from; the admin answers it.
CREATE TABLE IF NOT EXISTS owner_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  owner_kind text NOT NULL CHECK (owner_kind IN ('shop', 'service')),
  business_name text NOT NULL,
  reporter_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('not-as-described', 'poor-quality', 'not-delivered', 'rude-or-unsafe', 'fraud', 'other')),
  details text NOT NULL CHECK (btrim(details) <> ''),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  action text CHECK (action IN ('none', 'warned', 'hidden', 'suspended')),
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  UNIQUE (order_id, owner_id, reporter_id)
);
CREATE INDEX IF NOT EXISTS owner_reports_open_idx ON owner_reports(status, created_at DESC);
CREATE INDEX IF NOT EXISTS owner_reports_owner_idx ON owner_reports(owner_id);
