# Mesbo (መስቦ)

An Ethiopian-inspired gift shop built with Next.js. The application includes a
PostgreSQL-backed catalog and checkout, customer accounts, gift messages, an
admin portal, delivery assignments, and recipient-confirmed delivery.

## Run locally

```sh
npm install
npm run dev
```

Open `http://localhost:3000`.

## Configure the server

- Copy `.env.example` to `.env.local`. Set `DATABASE_URL`, `AUTH_SECRET`,
  `OTP_HASH_SECRET`, and Google OAuth credentials. Keep secrets only in
  `.env.local` or your deployment's secret manager.
- `database/schema.sql` is the complete starting schema for PostgreSQL 13+.
  Apply it once to a **new, empty database** before starting the application.
  It is not an incremental migration for a database with an older schema.
- For a local demo catalog, apply `database/seed.sql` after the schema. It adds
  six example products and can be re-run safely.
- Register this Google OAuth callback URL with Google:
  `http://localhost:3000/api/auth/callback/google` (use your production domain
  in deployment).
- Set `MESBO_ADMIN_EMAILS` to a comma-separated allowlist of Google account
  emails. Only those accounts receive admin access.
- Until Google OAuth credentials and `NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED=true` are
  configured, phone sign-in is available but the admin portal remains locked.
- `SMS_PROVIDER=mock` sends no SMS and exposes development codes only outside
  production. For real phone verification and delivery codes, set
  `SMS_PROVIDER=afromessage` and configure the AfroMessage endpoint, token, and
  sender values.
- Phone sign-up and Google sign-in both require a verified phone before
  checkout. Codes are HMAC-hashed in PostgreSQL, expire after ten minutes, and
  have attempt and resend limits.

## Database mapping

- Orders are created in a transaction that locks product rows, checks stock,
  decrements inventory, and saves the delivery address, items, and optional
  gift. No payment processor is connected; configure one before accepting
  payments or treating an order as paid.
- Product and gift image/audio/video data is currently stored inline in
  PostgreSQL. Gift messages are limited to roughly 2 MB and protected by a
  password hash, scheduled unlock time, recipient phone match, account
  verification, and password-attempt limits. Use private object storage
  instead of database blobs before production scale.
- `/account` provides Google/phone sign-in, database-backed order history, and
  delivery notifications.
- `/product/[id]` shows a product gallery, color/size choices, and related
  products.
- `/admin` is restricted to the configured admin email allowlist. Admins can
  manage products and inventory, update order tracking/status, assign approved
  delivery people, approve delivery applications, and print order/gift QR
  codes. Add initial products after applying the schema; the database starts
  without a catalog seed.
- `/delivery` lets verified customers apply for delivery access. An admin must
  approve the application and assign shipped orders. Delivery people request a
  recipient code by SMS, enter the code provided at the destination, and only
  then can the order become delivered. Successful confirmation writes a
  status event and notifies the sender and admin in their accounts.
- Gift recipients scan the QR, sign in with a verified phone matching the
  delivery recipient phone, wait until the scheduled time, and enter the
  password to view the media. A functioning recipient account must use the
  recipient's delivery phone number.
- Product pages use an original Ethiopian-inspired green, gold, and red accent
  palette; this is a design reference, not a claim about product origin.
- Live PostgreSQL, Google OAuth, and AfroMessage configuration is required for
  end-to-end testing. Payment processing, carrier/shipping integrations,
  production-grade media object storage, and operational deployment hardening
  remain separate setup work.
- In the admin product editor, add gallery URLs or upload photos from your
  device. Add color options with the visual color picker, then add URLs or
  upload photos for each option; the detail page switches galleries when a
  buyer selects a color.
