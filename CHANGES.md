# Changes — UI polish, form validation and gift-flow completion

## Gift concept: what was completed
- **Recipient page (`/gift/[id]`)**: recipients verify their phone with a texted code
  right on the gift page instead of being sent to the account page. Shows who the
  message is from, a live countdown before the opening time, a show/hide password
  field, and "use another number" if they signed in with the wrong phone.
- **Gift opened tracking**: the first unlock records `gifts.opened_at` and notifies
  the buyer ("Hanna opened your gift message…") and admins. My orders shows a
  Message saved → Gift delivered → Opened progress line; admin order cards show
  "Opened"/"Not opened yet".
- **Delivery confirmation SMS**: after the code is confirmed, the buyer is texted
  that the gift arrived, and the recipient is texted the gift link (in case the QR
  card is lost). SMS failures never undo a confirmed delivery.
- **New-order notification** for admins, noting when a gift QR needs printing.
- **Gift composer**: record a voice note in the browser (up to 60 s), preview the
  file before attaching, quick "opens on" presets, character counter, password
  reminder on the review step, and an Edit button.
- **Delivery portal**: step-by-step instructions, gift-QR-card reminder, tap-to-call
  recipient phone, resend-code cooldown, separate busy states, a "Delivered by
  you" history, and a fix for the blank screen when all assignments were delivered.
- **Admin**: dashboard counters, Open/Delivered/All order filter, notification
  icons, and an order can no longer be marked Shipped without a delivery person.

## Validation (every form)
Shared rules in `app/lib/validation.ts`, used by both browser and API:
checkout delivery details, gift message (file type/size, password, opening time,
note length), sign-in, email sign-up, phone sign-up, phone code, profile name,
password change (with strength meter), recipient phone check and gift password,
delivery code, admin product editor, admin order update, admin delivery-account
form, and admin user editing.

## UI polish
- Readable text sizes (many labels and messages were 7–10 px), 16 px inputs on
  phones so iOS doesn't zoom, rounded inputs and buttons, visible keyboard focus.
- Red field highlighting with a message under each field; first error is focused.
- Loading spinners on every submit button, catalog loading skeleton and empty
  state, dismissible auto-hiding toast, Escape closes modals, page scroll locks
  behind modals, modals now sit above the profile menu.
- Styled the buyer's gift-message card on My orders (its CSS was missing).
- Prices use one formatter; set `NEXT_PUBLIC_CURRENCY=ETB` to show Birr.
- Checkout defaults to Addis Ababa / Ethiopia; postal code is optional.

## Bugs fixed
- Phone number + password sign-in failed for any account that also has an email,
  including every delivery account created by the admin.
- Users with a temporary password (new admins, new delivery staff) were sent to
  My orders instead of the password-change page.
- Delivered orders showed "4" instead of ✓ on the last tracker step; addresses
  without a postal code showed a stray space.

## Database
Run `database/migrations/006-gift-opened-and-order-notifications.sql` on existing
databases (`schema.sql` already includes it for new ones).

## Tested
`tsc` and `next build` pass. A browser test ran the full story against PostgreSQL:
buyer sign-up → checkout errors → voice message → order → admin ships → driver
confirms with code → recipient verifies inline, waits, unlocks and plays → buyer
and admin see delivered and opened notifications (24 checks passed).
