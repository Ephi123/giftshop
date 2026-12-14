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
- For an existing installation, apply each numbered SQL file in
  `database/migrations/` once, in order. Migration
  `006-gift-opened-and-order-notifications.sql` adds gift "opened" tracking
  and the new notification types.
- **Shipping fee.** Set the initial price, the price per kilometre and the shop's
  location in Admin → Shipping. Until then shipping is free.
- **Services.** In Admin → Services create an account for a service owner and choose the kind
  of service. They add services and packages at `/service-owner` and finish each booking with
  the recipient's service code. Customers book at `/services`, on its own or with any of the
  shop products the owner offers with that service. Payments go to the shop; paying the owners is done outside the app (the Services tab
  shows what each owner's finished services are worth).
  When a booking is finished, the person who had the service is texted a private link to give
  it 1–5 stars; the admin can hide a rating. Owners run their own sale in the Sale tab of
  `/service-owner`; the shop's holiday sale doesn't apply to services.
  Owners set their own price; the admin approves each new or changed service in Admin →
  Services, and only then do customers see it. Customers pay the owner's price plus Mesbo's
  amount, which the admin sets once there for every service (change it, and all prices change).
- **Shop owners.** In Admin → Shop owners create an account for a seller with their business
  name and the kind of product they sell (it becomes or joins a shop category). The "Kinds of
  product" box there adds, renames and deletes (when unused) those kinds. They add
  products at `/shop-owner` and change stock any time; a new product, or a change to its
  name, price, description or photos, waits for the admin's approval in that tab. Customers
  pay the owner's price plus Mesbo's service charge by price band (to start: 300 birr below
  5,000 birr, 10% from 5,000 to 7,000, 700 birr above 7,000), which the admin can change any
  time for every owner product (all those prices change with it), plus the normal
  shipping fee by distance at checkout. The owner sees sales per
  day, weekday and hour and their best sellers. Money from delivered orders can be withdrawn
  (at least 50 birr) to telebirr or a bank: the amount is held, and leaves the balance when
  the admin marks it sent with the transaction number and the bill (photo or PDF), which the
  owner sees; or the admin refuses it with a reason and it can be asked for again. Service
  owners withdraw the same way from finished bookings; the admin answers both in Admin →
  Withdrawals. Admin → Sales → Owners' sales lists
  every owner's sales (customer price, owner's part, Mesbo's part) and their balances. The holiday sale doesn't
  apply to owner products. Migration `030-shop-owners.sql` (applied by the app itself).
  Owners send their business licence and national ID in the Papers tab; they can add products,
  and their products are for sale, only after the admin accepts them. Buyers rate shop owners' products after delivery.
- **Reports.** Customers report a shop owner or service owner from their orders page. Admin →
  Reports answers each one: no action, a warning, taking what was reported off the shop, or
  turning the owner off; the customer is told. Migration `031-trust.sql`.
- **Holiday sale.** In Admin → Holiday sale choose the categories, the products to leave
  out, the percent off, the dates, the wish and the template (the look). "Tell customers" sends a notification to every
  customer, and an email if email is set up. "Edit sale" and "Delete sale" change or remove it.
- **Email.** Sale emails need `SMTP_USER`, `SMTP_PASSWORD` and `NEXT_PUBLIC_SITE_URL`
  (the public address, for the links). With Gmail, use an app password from
  https://myaccount.google.com/apppasswords. See `.env.example` for other mailboxes.
- **Prices are in Ethiopian Birr.** Enter product prices in ETB in the admin.
  Buyers in Ethiopia see and pay ETB; buyers abroad see and pay the US dollar
  equivalent (see Payments below).
- For a local demo catalog, apply `database/seed.sql` after the schema. It adds
  six example products and can be re-run safely.
- Register this Google OAuth callback URL with Google:
  `http://localhost:3000/api/auth/callback/google` (use your production domain
  in deployment).
- Set `MESBO_ADMIN_EMAILS` to a comma-separated allowlist of Google account
  emails. Only those accounts receive admin access.
- Email/password customer registration is supported. Customers must still
  verify a phone number before checkout. Passwords require at least 12
  characters and are stored as salted scrypt hashes.
- To initialize an allowlisted admin without Google sign-in, set a unique
  `MESBO_ADMIN_INITIAL_PASSWORD`, create an email account using the admin
  email and that exact password, then immediately change it in Account
  Security. The first admin sign-in is forced to change its password before
  admin permissions are granted; remove the bootstrap value from `.env.local`
  afterward. Never use `admin` or another shared/default password.
- Until Google OAuth credentials and `NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED=true` are
  configured, phone sign-in is available but the admin portal remains locked.
- `SMS_PROVIDER=mock` sends no SMS and exposes development codes only outside
  production. For real phone verification and delivery codes, set
  `SMS_PROVIDER=afromessage` and configure the AfroMessage endpoint, token, and
  sender values. `AFROMESSAGE_SENDER` must be a sender name AfroMessage has
  approved for your account, and `AFROMESSAGE_IDENTIFIER_ID` is the identifier
  (short code) id from the dashboard; leave either empty to use the account
  default. Before switching, check the token with
  `node scripts/test-sms.mjs 0912345678`, which sends one SMS and prints
  AfroMessage's full reply. Failed sends are logged as `[mesbo] SMS to … failed`.
- Phone sign-up and Google sign-in both require a verified phone before
  checkout. Codes are HMAC-hashed in PostgreSQL, expire after ten minutes, and
  have attempt and resend limits.
- Phone sign-up has three steps: name + phone → SMS code → **create a
  password**. The account is only created once the password is set, and the
  person then signs in with phone number + password. Entering a number that
  already has an account goes through the same steps and sets a new password,
  which is also how "Forgot your password?" works. Gift recipients opening a
  message by SMS code are not asked for a password; if they later sign up with
  that number, they are asked to set one.

## Database mapping

- Orders are created in a transaction that locks product rows, checks stock,
  decrements inventory, and saves the delivery address, items, and optional
  gift. No payment processor is connected; configure one before accepting
  payments or treating an order as paid.
- Product and gift image/audio/video data is currently stored inline in
  PostgreSQL. GIFs and videos of products are rows in `product_media`, served by
  `/api/product-media/…`. Gift messages are limited to roughly 2 MB and protected by a
  password hash, scheduled unlock time, recipient phone match, account
  verification, and password-attempt limits. Use private object storage
  instead of database blobs before production scale.
- `/account` handles sign-in and signup. Signed-in users manage their name and
  profile picture at `/account/profile`, passwords at `/account/security`, and
  order tracking and delivery notifications at `/account/orders`. The profile
  menu links to each page. Profile pictures are stored as compressed JPEG data
  in PostgreSQL. Password sign-in accepts the account email or phone number.
- `/product/[id]` shows a product gallery, color/size choices, and related
  products.
- `/admin` is restricted to authorized administrator accounts. Admins can
  manage products and inventory, update order tracking/status, assign approved
  delivery people, create active delivery accounts with temporary passwords,
  approve delivery applications, and print order/gift QR codes. New delivery
  accounts must change their password at first sign-in. The paginated Users
  section lists accounts and lets admins update display names and access roles;
  contact details are read-only, delivery access requires a verified phone, and
  admins can also issue a one-time temporary password, suspend/restore accounts,
  or delete an account. Deletion disables sign-in and removes login/contact data
  while retaining order history; deleted accounts cannot be restored. The last
  full administrator cannot be suspended, deleted, removed or limited. A full admin can give
  another admin only some parts of Admin (orders, products, services, shop owners, reports,
  sales, shipping and holiday sale, users); they see only those tabs. Only full admins give or
  change admin access. Service owners, like shop owners, send their business licence and
  national ID first, and can add services only after the admin accepts them. Apply migration
  `005-user-account-status.sql` to existing databases before using these
  account controls. Add initial products after applying the schema; the database
  starts without a catalog seed.
- API access is role-based: administrators manage products, all orders, and
  delivery accounts; customers can place orders and access their own orders and
  recipient gifts; delivery users can view assigned active deliveries and
  confirm delivery. APIs enforce roles and ownership even if a client UI is
  bypassed.
- `/delivery` lets verified customers apply for delivery access. An admin must
  approve the application and assign shipped orders. Delivery people request a
  recipient code by SMS, enter the code provided at the destination, and only
  then can the order become delivered. Successful confirmation writes a
  status event and notifies the sender and admin in their accounts. Senders
  also receive account notifications when the admin changes an order's status
  or tracking number; the order page displays each delivery stage and tracking
  details.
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

## Gift message flow

1. The buyer adds products, enters the recipient's delivery details, and can
   attach a video or voice note with a password and an "opens on" time. They
   can record a short video with the phone or laptop camera (up to 30 s),
   record a voice note (up to 60 s), or upload a file. Limit 2 MB.
2. The admin sees a "new order" notification, prints the gift QR card, assigns
   a delivery person and marks the order shipped. An order can't be marked
   shipped without a delivery person.
3. The delivery person texts a 6-digit code to the recipient's phone and enters
   it when the recipient reads it back. The order becomes delivered, the buyer
   and admin are notified in their accounts, the buyer gets an SMS, and the
   recipient gets an SMS with the gift link.
4. The recipient scans the QR card. On the gift page they confirm their phone
   with a texted code (no separate account page needed), wait for the opening
   time if it hasn't passed, enter the password, and the message plays.
5. The first time the message is opened, the buyer and admin get a
   "gift opened" notification, and the buyer's order shows when it was opened.
6. Afterwards the recipient can replay the message any time: scanning the QR
   again asks only for their phone number and the gift password (no text
   code, no sign-in). Failed tries are limited to 8 per hour per gift.
7. Under the message, the recipient can **say thank you**: record a video or
   voice reply, or upload one from their phone, with an optional short note
   (up to 3 replies per gift). The buyer gets an account notification and an
   SMS, and My orders shows each reply tagged "Thank you from <name>" with
   the date, the note, a player and a "New" badge until they watch it.
   Admins see "Thank-you sent" on the order. The recipient can replay their
   own replies when they reopen the gift.

**Opening the message: photo of the gift and an unwrapping animation.** When
the recipient unlocks their message, a wrapped box drops in, wiggles, the bow
and lid pop off with a burst of light and confetti, and the photo of their
gift rises out (tap to skip). The message card then shows the gift photo as a
framed keepsake print with its name (several items fan out; tap to flip
through), the note, and the video or voice message in a shimmering frame,
which starts playing after the reveal. Petals and hearts drift in the
background, and hearts float up when the message ends. People who turn on
"reduce motion" on their phone see the same page without the animation.

**Gift is on its way (SMS) and the scanner.** Each gift gets a short message
code (e.g. `K7QM-3XHP`). When the order is placed, the recipient is texted:
who is sending a gift, their message code, and a link to `/scan` (the buyer
can untick this in the composer to keep it a complete surprise). `/scan` reads
the gift's QR with the phone camera (or from a photo), or takes the typed
message code (`/m/<code>`), and opens the gift page. It only opens Mesbo gift
links. The code only finds the gift: opening it still needs the recipient's
phone and the gift password. The printed QR card shows the code and the
`/scan` address too. Apply `database/migrations/009-gift-message-code-and-sms.sql`
(the server also adds the columns automatically and gives older gifts a code).

Apply `database/migrations/008-gift-thank-you-replies.sql` to existing
databases (the server also creates the table automatically when it can).
Gift and reply media are served with byte-range support so videos play on
iPhone Safari.

### QR codes
- Set `NEXT_PUBLIC_SITE_URL` to your real website address (for example
  `https://mesbo.et`). QR codes always print that address, so a card printed
  from any computer opens on a phone.
- The QR holds a short link (`/g/<22-character code>`) in black on white with a
  wide border and higher error correction, so phone cameras read it without a
  scanning app, even if the printed card gets a little scuffed.
- Admins can print a ready-made QR card or download it as a PNG; buyers can
  download it from My orders to send it themselves.

## Form validation

All forms share the rules in `app/lib/validation.ts`. The browser shows a
message under each field after the first submit and focuses the first problem;
the API routes run the same rules, so limits always match. Phone numbers
accept Ethiopian local formats (`0912 345 678`, `912345678`) as well as
international `+251…` and are stored in E.164 form.


## Payments (Chapa) and currency

- Set `CHAPA_SECRET_KEY` (test key `CHASECK_TEST-…` first, then the live key)
  to require online payment. Without it, orders are taken as before, unpaid.
- **Where is the buyer?** The site reads the visitor's country from the host:
  Cloudflare (`cf-ipcountry`), Vercel (`x-vercel-ip-country`), CloudFront or
  App Engine, or a header named in `GEO_COUNTRY_HEADER`. Ethiopia → ETB;
  anywhere else → USD. With no country header, `DEFAULT_BUYER_COUNTRY` (ET).
- **Exchange rate:** USD prices = birr price ÷ the National Bank of Ethiopia
  USD rate, from NBE's daily indicative rates feed
  (`https://api.nbe.gov.et/api/filter-exchange-rates?date=YYYY-MM-DD`, the
  data behind https://nbe.gov.et/exchange/). The **buying** rate is used by
  default (`NBE_RATE_TYPE` = buying | selling | weighted_average), rounded up
  to the cent. NBE publishes on working days only, so weekends and holidays
  use the last published day. Rates are saved in `exchange_rates`; if NBE
  can't be reached, the last saved rate (up to 10 days old) is used, and if
  there is none, buyers abroad are charged in birr rather than at a guessed rate.
- **Checkout:** placing an order reserves the stock and sends the buyer to
  Chapa's hosted checkout (telebirr, CBE Birr, M-Pesa, banks, cards). Chapa
  sends them back to `/checkout/complete`. An order counts as paid only after
  Chapa's verify API confirms a successful payment for the exact amount and
  currency. Callbacks (`/api/payments/chapa/callback`) and webhooks
  (`/api/payments/chapa/webhook`, signed with `CHAPA_WEBHOOK_SECRET`) only
  trigger that check.
- After payment: the admin is notified, the gift recipient gets their SMS,
  the gift message can be opened, and the order appears for delivery.
  Unpaid orders are held for 2 hours ("Pay now" in My orders), then cancelled
  and their stock returned.
- Apply `database/migrations/010-chapa-payments-and-nbe-rates.sql`.

## Help me choose a gift

In **Admin → Products** and **Admin → Packages**, "Who is it a good gift for?" says which
people each gift suits: sex, ages, who they are to the customer, occasions and what they
love. Anything left alone means everyone; a package that isn't
filled in is judged by the products in it. A package that matches the answers is always among
the suggestions. **✨ Help me choose** on the shop asks the customer
about the person and suggests up to 4 gifts. Wrong sex, age or relation, sold-out gifts and
gifts over the budget are always left out. With `GEMINI_API_KEY` set, Google Gemini picks
among up to 30 of the best matches and writes the reasons; the window tells the customer
their answers are sent to Google. Each person can ask Gemini 8 times in 10 minutes (120 for
all visitors together); after that, without a key or when Gemini fails, the built-in
matching answers. Answers are not saved.

## Music cards and song suggestions

Admins add songs in **Admin → Music cards**: the file, title, artist, lyrics and the
words for the gift note, grouped by the word cards as categories. By default only a
clip is kept (at most half the song, the part the admin chooses; MP3 or WAV); "Keep
the whole song" stores the file as uploaded. **Sync the lyrics with the song** records
when each line starts, so the recipient's page highlights the lyrics as they're sung.

When the customer adds a message at checkout, a pop-up offers a song for the
recipient, and **✨ Suggest songs for my note** recommends up to 3 songs for what
they wrote:

- With `GEMINI_API_KEY` set (free key from Google AI Studio), Google Gemini reads the
  note and picks songs with a short reason in English and Amharic. The page tells the
  customer their note is sent to Google. Each customer can ask Gemini 8 times in 10
  minutes. `GEMINI_MODEL` changes the model (default `gemini-flash-lite-latest`).
- The same key lets Gemini take a first look at a seller's national ID (does it look real,
  whose name is on it). The admin sees its opinion beside the ID and decides; owners are told.
- Without a key, when Gemini fails or after the limit, a built-in matcher finds
  feeling words in the note (Amharic and English: ፍቅር, ናፍቆት, love, miss you,
  congratulations, holidays, blessings…) and words shared with the songs.

Only add songs you have the right to share.