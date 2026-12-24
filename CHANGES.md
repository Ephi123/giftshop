# Changes — Music cards: songs with lyrics to send with a gift


## Android and iPhone app (Capacitor), first step

- New folder `mobile/`: a Capacitor 9 app (id `com.mesobgift.app`, name Mesob) that opens the website from `server.url` and shows `www/offline.html` when it can't reach it. Android and iOS projects, permissions (camera, microphone, location, notifications) with the iPhone's reasons, and icons and splash screens from the Mesob logo. See mobile/README.md.
- Website: `app/lib/nativeApp.ts` and `app/components/NativeApp.tsx` (in the layout) mark pages inside the app (`html.in-app`) and make Android's Back button close an open window first. Google sign-in is hidden in the app, because Google refuses it there.
- tsconfig.json leaves `mobile/` out of the website's code check.

## Spend discount: spend more, pay less

- Admin → Charges & shipping → **Spend discount**: up to 4 steps, e.g. from 2,000 birr 5% off, from 5,000 birr 10% off, with an on/off switch. It starts off.
- Counts the order's products, packages and service, after any promo code; shipping, the QR keepsake, rides and fees don't count. The highest step reached counts.
- Mesob gives it: shop and service owners still get their full price.
- The bag and checkout show the discount and a nudge: "Spend 500 birr more and get 5% off your order."
- The server works it out again when the order is placed and refuses the order if it changed. Each order keeps its percent and amount (migration 065, `orders.spend_percent`, `orders.spend_discount`); it shows in order details, My orders, Admin orders, the export and payment totals.

## Dark mode brought up to date

- app/theme-dark.css was rebuilt (node scripts/build-dark-theme.mjs): it was last made on 19 Dec, so the footer, contact button, ♡ Saved, Invite friends, Dates to remember, reviews with photos, Admin → Reviews and @usernames had light-mode colours in dark mode.
- The builder now also sees the brand green written as var(--green, #314b3e), so white text on it turns dark in dark mode (Admin → Messages' chosen button, the Invite friends steps).
- The round contact button keeps Mesob's deep green in both modes, so its 💬 shows.

## @usernames for shops and services

- **Migration 064** (schema version 74): every shop and service owner has a unique @username (one list for both), like on Instagram or Telegram. Existing owners got one made from their business name (e.g. @hellokidscollection); new owners get one automatically.
- **/@username** opens their page (the old /sellers/… links still work). Shop cards and pages show the @username; the Shops page search finds @username.
- **My page** (My shop and My services): owners choose their username with a live "free / taken" check; after choosing, the next change waits 14 days. English letters, numbers, dots and underscores; names with "mesob", "admin", "support" and the like are kept for Mesob. "Copy the link" copies the short link.
- When Mesob clears a page (Admin → Shop owners or Services), a chosen username goes back to one made from the business name.
- Also fixed: the automatic database upgrade had been failing since version 69, because two older steps set an outdated list of notification kinds. They now add it without checking old rows; the last step still sets and checks the full list.

## Wishlist, refer a friend, reviews with photos, contact button

- **Contact button**: a round button at the bottom right of the home and product pages opens Telegram, WhatsApp, the footer's phone numbers (up to 4) and "Message us here" (Help). It uses what the admin saved in Admin → Footer.
- **Wishlist (migration 061)**: ♡ on every product card and product page; the header ♡ shows the count. Signed out, saves stay on the device and move to the account at sign-in. Account → Saved lists them with "Add to bag".
- **Refer a friend (migration 062)**: Account → Invite friends gives each customer an invite link and code. A friend's first order gets the friend's percent off; once it's paid (or delivered, on cash), the inviter gets a one-time thank-you code (email, Telegram, notification). Own code, returning buyers and someone else's reward code are refused. Settings in Admin → Charges & shipping → Refer a friend.
- **Reviews with photos (migration 063)**: Mesob's own products can now be rated from a delivered order too, with up to 3 photos (made smaller in the browser, stored in R2). Reviews show on every product page, and cards show ★ with the average. New Admin → Reviews (Catalog): totals, filters (1–2 stars, with photos, hidden), hide and show.

## Dates to remember, and a friendlier empty Packages section
- Account → My dates (/account/dates): customers save birthdays, anniversaries, graduations, holidays (one tap for Genna, Timket, Valentine's Day, Enkutatash, Meskel) of the people they love, with a reminder 1, 3, 7 or 14 days before. Soonest first; the ones coming up get a "Find a gift" button.
- The reminder (customer news run, every few minutes) is a date_reminder notification in English and Amharic, so it also goes by email and Telegram, once a year per date; it opens the shop.
- The shop shows the signed-in customer's next date when it's close ("Hanna's birthday is in 5 days — Find a gift for Hanna"), or once an invitation to add dates; both can be dismissed.
- Packages: with no ready-made packages, an inviting "Mix your own little basket" card with product pictures instead of an empty section.
- Migration 060: customer_dates; notification type date_reminder.

## Admin → Footer: contact numbers, places and links, set by the admin
- New Admin → Footer (People & settings): several phone numbers (with what each is for), emails, places (name, address, opening hours, map link), social media links, other links, the line under the logo, a few words about Mesob and the last line, each in English and optional Amharic, with a live preview.
- One shared footer (app/components/SiteFooter.tsx) on the home page and product pages; until saved it shows the built-in footer, and event looks can still change its built-in words.
- Migration 059: site_footer. Public GET /api/site-footer; admin GET/PUT /api/admin/site-footer (Settings area). Links must be https:// or a shop page (/…); phone numbers and emails are checked.

## Gift or for me, and the recipient's location link for every gift
- Checkout asks "A gift for someone" or "For me". For me fills in the buyer's own name and phone, hides the gift message and keepsake, and texts nobody.
- A gift without a gift message now also texts the recipient (SMS, and Telegram if their phone has a Mesob account with Telegram) right after payment, with a link to confirm or change the delivery location: /m/<code> opens the new /for-you/<order> page. The "Text them" tick moved from the message composer to checkout.
- Migration 058: orders.for_self, recipient_code, notify_recipient, recipient_notified_at.
- On delivery (the recipient's code confirmed), the recipient gets an SMS and Telegram saying what's waiting (video, voice message, song, note), with the QR or a link to see who sent it; a gift without a message links to /for-you. Not for "For me" orders (app/lib/server/giftArrival.ts).
- A location change that costs more shipping now sends the buyer one message (notification, email, Telegram) saying who moved it, the old and new km and the amount to pay, instead of two separate notices; the same for the admin.
- The recipient location code is shared in app/lib/server/recipientLocation.ts (gift and order links).
- **All messages from the same sender, on the gift page:** a gift's own QR still opens its own message;
  above it, when the same sender has sent that person other gifts already opened, a row "All messages from
  [sender] · N" lists them (🎬 video, 🎙 voice, ♪ song, ✉ note, with the date). Tap one to play it; the
  current one is marked "Now playing". Gifts not opened yet with their own QR aren't listed.
- **Gift messages → Sent to you:** someone signed in with a verified phone sees every gift sent to that
  number, from every sender, newest first. A gift's video, voice message and song play there once that gift
  has been opened with its own QR (and the texted code), and once its opening time has come; before that it
  shows "on its way", "opens on …" or "scan the QR to open it". Each QR still opens only its own message.
- **Extra shipping when the location moves (migration 057):** when the recipient or an admin moves the
  delivery spot, the fee is worked out again. If it costs more, the buyer gets a notification, email and
  Telegram to pay the difference in My orders (Pay button, Chapa or Payo as before), and the order can't be
  marked Shipped or picked up until it's paid; it also leaves "To ship". Paid on delivery: the delivery
  person collects it. Moving it back nearer clears what's owed. No refund when the new spot is nearer.
- **Messages right after payment:** as soon as an order is paid (or placed to pay on delivery), the gift
  recipient gets the "confirm or change where to deliver it" link by SMS, and on Telegram too when their phone
  belongs to a Mesob account with Telegram (before, only once a driver accepted). The buyer's confirmation
  says how to track the gift and goes out by email and Telegram at once. Admin → Orders has "✎ Change
  location" (address and map pin); the buyer and the delivery person are told.
- **Sales: who buys what, where and when (migration 056):** Admin → Sales adds plain suggestions from the
  figures, customer tiles (new, came back, ordered again, from abroad, never bought), sales by delivery city
  and buyer's country, best sellers, orders by weekday and hour, and sales by sex and age group with what each
  group buys most. Customers can give their sex and birth year (both optional) in Account → About you.
  Measured units (g, litre, metre) now count as one item, like kg.
- **Mesob's charge on the bag removed:** the "On the products' total" and "On the service's price" bands are
  gone from Charges & shipping and are no longer charged; Mesob earns through its percent on owners' prices.
  Orders already placed keep the charge they paid. Owners' and dealers' texts no longer mention it.
- **QR keepsake in epoxy (migration 055):** when a buyer adds a gift message, the message's QR code is set in
  epoxy for the recipient and a charge is added at checkout by the order's price, in 1 to 4 steps the admin
  sets in Charges & shipping (default: up to 1,000 → 150; up to 3,000 → 250; up to 7,000 → 350; above → 500 birr).
  It counts for Mesob's and every shop's and service's products, and shows on the order for buyer and admin.
- **Rides to a service gift (migration 054):** at checkout the buyer of a service can add a ride (Economy,
  Comfort or Luxury, fixed fare per class, "and home again" doubles it). The recipient pins the pickup spot on
  their booking page (`/s/…`), within the class's km of the service, and gets a reminder SMS on the day if they
  haven't. Admin sets fares and switches classes on in Charges & shipping, gives drivers a car class in
  Delivery people, assigns a driver (same class or better) on the order and can see where the driver is.
  Drivers see their rides on the delivery page with the map and step buttons; buyer and admin are told each step.
- **Mesob's percent on shops and services (migration 053):** Admin → Charges & shipping sets one percent added
  to shop owners' product prices and one to service prices. Customers see the price with it; owners keep
  their own price in their forms and sales, and are told when it changes.
- **Pickup confirmed by the delivery person:** the delivery card says "I received the items" (or "📷 Scan the
  parcel to confirm", which accepts only that order's QR; scanning an unconfirmed parcel from the page's
  scanner asks to confirm too). The order becomes Shipped, Admin is told and can follow the driver live
  (🛰 Track live), and the order leaves the QR sheet, print and PDF.
- **QR codes only for parcels still to ship:** the QR sheet (print and PDF) takes only orders in "To ship";
  shipped, delivered, cancelled and unpaid orders can't be added, and drop off the sheet if they change.
  On those orders' cards the QR still shows, but its Download PNG, Print card and Print QR buttons are gone.
- **Order groups, download and print:** Admin → Orders groups orders as Open, To ship (paid or cash on delivery,
  not shipped yet), Placed, Processing, Shipped, Delivered, Waiting for payment, Cancelled and All, each with
  its count. "Download (Excel)" saves the orders shown as a CSV (one row per product, Amharic kept, formulas
  blocked); "Print or save as PDF" prints a packing list: each product and choice to prepare with its picture,
  total and a tick box, then each order with where it goes (app/admin/orderExport.ts).
- **One parcel QR for everyone:** the gift QR (/g/…) now sends the delivery person of that order (signed in)
  to their delivery page with that order's map open full screen (address, route, Navigate), an admin who
  handles orders to the order in Admin (opened in full), and everyone else, the recipient included, to the
  gift page with the video or voice message and the song. ?gift=1 always opens the gift page. The tracking QR
  does the same for delivery people after sign-in. The delivery page has its own "📷 Scan a parcel"
  (only their own deliveries).
- **Orders in full, and Admin's parcel scanner:** customers and Admin open an order in a window with big
  pictures of each item (tap one to see it larger), the choices, who it goes to with the map pin, the gift
  message, the service, and every charge and the total (app/components/OrderDetails.tsx). Customers open it
  with "Details" or a picture; the tracking QR (/account?order=…) opens it by itself. Admin order lines now show
  pictures and a "Details" button. Admin → Orders → "📷 Scan a parcel" reads the QR on a parcel or gift card
  (gift link, message code, tracking link) or a typed order or tracking number, and opens that order
  (app/admin/OrderScanner.tsx, app/lib/orderLookup.ts); a city admin finds only their own orders. The camera
  code moved to app/components/useQrCamera.ts, shared with the gift scanner.
- **Messages to particular people (migration 052):** Admin → Send a message has a "Particular people" choice:
  find someone by name, email or phone and send to up to 20 people at once (100 such messages a day, apart
  from the 20 to groups). Every message, to people or groups, now shows as "📣 Mesob: …" (Amharic "📣 መሶብ፦ …"),
  not from the admin; the history and Activity still say which admin sent it and name the people.
- **Fix:** two older schema steps (dealers, holiday sale) put back an old list of notification kinds on every
  start, so Mesob messages and customer news were refused. The full list (NOTIFICATION_KINDS_SQL in db.ts) now
  runs as the last step.
- **News for customers (migration 051):** when a new product goes on sale (Mesob's, or a shop owner's once
  approved), customers who bought from that category before are told; a shop with a city only tells those who
  sent gifts to that city. When a shop's or a service's sale starts, its past buyers and customers who send gifts
  to its city are told. Each customer gets at most one such message in 12 hours with everything new (bell, and
  email or Telegram if they turned those on); it opens the shop. Customers who stopped sale emails get none.
  Products and sales that existed before count as told. Runs every 5 minutes on the notification timer
  (app/lib/server/shopNews.ts).
- **Send a message (migration 050):** Admin → Send a message, for super admins: write to everyone, or to customers,
  the admins and support team, delivery people, shop owners, service owners or dealers (any mix; someone in two
  groups gets it once). It can have an Amharic version. Each person gets it as a notification (bell, and email or
  Telegram if they turned those on) that opens their notifications page. Counts show who it reaches; it asks before
  sending; at most 20 a day; suspended accounts and the sender don't get it. Sent messages are listed there and in
  Activity.
- **Stock for each size, and ready-made size lists (migration 049):** a product's choices can each count their
  own stock (e.g. how many pairs of size 41); the product's stock is then their total. The product page crosses
  out sold-out sizes and limits the amount to the size's stock, the bag and the order check it, a paid order
  lowers it and a cancelled unpaid one gives it back. Shop owners change it in Edit. The form fills common lists
  with one tap: Shoes 36–45, Kids' shoes 24–35, Clothes XS–XXL, Small/Medium/Large. Also: the shop owner's quick
  stock box now accepts decimals for litre, metre and 100 g too; the database remembers its newest upgrade
  (mesob_schema_version), so older code still running can't undo a newer one.
- **Ways to sell and choices with prices (migration 048):** sellers pick how a product is sold: by the piece,
  pair, box, dozen, bunch or set (whole numbers), or by kg, 100 g, litre or metre, in steps they choose
  (e.g. 250 ml, 0.5 m). Prices show "per litre", "per dozen"… everywhere. A product's choices (Small, Big or
  1 L, 2 L) may each have their own price: the product page shows it on each choice, cards say "From …", and the
  bag, the order and the shop owner's earnings use it (a sale takes the same percent off). Changing either sends a
  shop owner's product back for approval.
- **Delivery by size, anywhere in Ethiopia from abroad (migration 047):** each product has a size for delivery
  (small, medium, large, very large), chosen in the admin's and shop owners' product forms (changing it sends an
  owner's product back for approval). Admin → Charges & shipping sets a starting price and a price per km for each
  size. Each item is measured from where it is sold (Mesob's shop pin, or the shop owner's city); the order pays
  the highest. Customers abroad may also choose "Another town in Ethiopia", write the town and pin it (checked to
  be inside Ethiopia); customers in Ethiopia keep the delivery cities. A recipient of such a gift may move the pin
  only within 15 km. The Gemini support helper knows the new rules.
- **Visitors abroad:** the near-me bar reads "🎁 Sending to: [city]" for visitors outside Ethiopia (they send gifts
  to someone there), without "Use my location", and says they pay from anywhere while Mesob delivers in Ethiopia.
- **Categories, delivery cities and the map:** Admin → Categories (for admins of products or shop
  owners) adds, renames and deletes categories; deleting a used one moves its products and shop owners to
  another category first. Admin → Delivery cities is its own page now (it was in Charges & shipping). At
  checkout and on the recipient's address page the city comes first; the map then goes there, shows how far
  deliveries reach, and searches inside that city first. The map is OpenStreetMap (free, Amharic and English
  names) with a Satellite switch (Esri World Imagery with place names), true colours in dark mode too.
- **Cities (migration 046):** a super admin can limit an admin to some delivery cities (Admin → Users,
  under "Only these parts"). They then see and change only orders whose recipient (or booked service) is
  in those cities, and only the delivery people, support conversations, shop and service owners, products,
  services, packages and payouts there; their counts and order notifications follow (app/lib/server/adminCities.ts:
  a place is in a city by its name or its pin inside the city's circle). Delivery people have a city (set
  in Admin → Delivery people); shop owners choose theirs in My shop → My page (shops and drivers from
  before got the first city). Customers choose their city or "Use my location" above the products and
  on Services: shop products from their city come first with "📍 Near you", and services nearest first with
  how far away; everything else still shows after (app/components/NearMe.tsx). Admin → Activity names each
  city admin's city, shows each order's city, and now records who gave an order to which delivery person.
- **QR codes with the Mesob logo:** every QR code (gift cards, the QR sheet, order tracking, the home page)
  has the logo in the middle, with the strongest error correction ("H") so phones still read it.
- **QR sheet:** Admin → Orders has "Add to QR sheet" on each order's QR (and "Add the orders shown"). The
  sheet puts 1, 2, 4, 6, 8 or 12 QR cards on one A4 page, and can be printed or saved as a PDF. Each card
  has the Mesob logo and name, the website, the recipient's full name, the QR code and the order number.
  The pages are drawn on a canvas (app/admin/QrSheet.tsx), so Amharic names print with the computer's
  own fonts and the print matches the PDF; the PDF is written by hand, with no new package.
- **Home page looks for events (migration 045):** Admin → Home page keeps looks (Genna, Valentine's…). A
  look changes any fixed word on the home page (English and Amharic; the list is made by
  scripts/extract-home-texts.mjs), its pictures (the "better heard" photo and the opening picture) and
  its colours (whole page, and each section's background and text; dark mode too if chosen). A live
  preview shows the home page with the look while it is edited; nothing changes for customers until it
  is saved and put on the home page. One look is live at a time; "Put back on the home page" restores
  the built-in look. /api/home-look (anyone), /api/admin/home-looks (the shipping and holiday sale part).
- **Videos up to 45 seconds:** admins and shop owners could add videos of up to 30 seconds to a product's
  pictures; now up to 45 seconds (and 40 MB), and the server reads the length from the MP4 or WebM
  itself instead of trusting the phone. Service owners can add videos to their services too (the main
  picture stays a photo); the service page plays them with sound, and Admin → Services shows them.
- **Admin side menu and Activity:** Admin's long row of tabs is now a grouped side menu (Overview,
  Every day, Sellers, Catalog, People & settings) with waiting counts; on phones it is one row that
  scrolls sideways. The site header makes room for eight links, so nothing runs off the screen. New
  **Activity** (super admin only; "Full admin" is now called "Super admin"): everything admins and
  support, delivery people, shop and service owners, dealers and customers did, newest first, read
  from what the database already records; filter by group or press a name. /api/admin/activity.
- **Dealers work by link only:** no dealer code to type at checkout ("Recommended by …" shows when
  their link brought the customer). The dealer page opens with sales from their link, earnings,
  balance and a Withdraw button, and shows their link to copy instead of a code.
- **Dealers and promo codes (migration 044):** anyone signed in can apply at /dealer ("Earn as a
  dealer"); Admin → Dealers approves, refuses or stops them (a new admin area, "Dealers and promo
  codes"). An approved dealer's Share links carry `?ref=CODE`, remembered for 30 days, or the buyer
  types the code at checkout. On orders with their code a dealer earns the admin's percent of the
  service charge (default 10%) and of Mesob's own products' price (default 3%), plus the percent each
  shop or service owner gives dealers (0–50%, default 0), taken from that owner's earnings. Their own
  orders don't count; earnings are ready once the order is delivered or its bookings are done, and
  dealers withdraw like owners do. Promo codes (percent off, optional use limit and last day): Mesob's
  take off everything in the bag and Mesob pays; a shop or service owner's (their "Dealers & promo
  codes" tab) take off only their items and come from their earnings. One promo code per order.
- **Tilet instead of the flag stripe:** the green-yellow-red stripes (under the active menu item, the
  band at the top of the home and product pages, and the small marks on product pages) are now Mesob's
  woven tilet border, the same pattern as the holiday sale banner. A sale's own look doesn't change them.
- **Gemini helper on the Help page:** a new message starts with "Ask Mesob's helper". Google Gemini
  answers easy questions (where is my order, delivery cities and fee, how to pay, gift messages) from
  Mesob's own facts and the customer's last 5 orders (number, status and payment only). Refunds,
  problems, complaints and anything it doesn't know go to the support team: "Talk to the support team"
  opens the message form with the question, a subject and the order filled in. Customers can skip
  the helper at any time. 8 questions a person in 10 minutes; nothing is saved. /api/support/helper.
- **Customer support (Help):** a Help link in the menu opens /support, where signed-in customers
  (and shop or service owners) write to the Mesob team, optionally about one of their orders, and
  answer back in the same conversation; at most 5 new conversations a day. Admin → Support is the
  team inbox: Waiting for an answer, Mine, All open, Closed, search, the customer's latest orders,
  Take it / Answered by and Close. Admins given the new "Customer support" part in Users are the team
  (any number of them; full admins too). The team is told when a customer writes, and the customer
  gets a notification, an email and a Telegram message when the team answers. Migration 043.
- **Say the delivery place in your own words:** the map's search box at checkout (and on the gift
  recipient's page) takes a description in English or Amharic, like "behind Edna Mall, the yellow
  building". Google Gemini gives a few "Did you mean…?" readings; the customer picks one, the pin is
  put where OpenStreetMap finds that place (or near it, marked "check the pin"), and the street and
  sub-city are filled in their words. Places outside the delivery cities aren't offered, and the
  usual map results still show below. /api/place-help, with Gemini's limits per person.
- **Payo for customers in Ethiopia, Chapa as a choice:** customers in Ethiopia pay with Payo by
  default (telebirr or a bank transfer into Mesob's account, no fee). They can choose Chapa instead
  for other wallets, banks or a card; Chapa's transaction fee (Admin → Charges & shipping, at first
  3.5%) is then added and shown before they pay. Customers abroad pay with Chapa in US dollars, with
  nothing added. Where a customer is comes from the visitor's country the host adds to each request.
  Payo opens in a new tab and the shop's page waits for Payo's signed approval
  (/api/payments/payo/webhook). A payment that arrives after its order expired tells the admin to
  refund it. Set PAYO_API_KEY to turn Payo on. Migration 042.
- **Mesob loading screen:** while a page or its list loads, the Mesob logo opens and closes its lid
  (app/components/MesobLoader.tsx, app/loading.tsx) in place of the small spinner and "Loading…".
- **Shops' own sales, and who shows at the top of the home page:** shop owners can put all or some of
  their products and packages on sale (My shop → Sale), as service owners already could. The prices and
  their own page change right away. Nothing shows at the top of the home page until the admin picks
  the sale and its template in Admin → Holiday sale; if the owner changes it, it has to be picked
  again. Owners earn the sale price. Mesob's own sale doesn't change owners' prices. Migration 041.
- **Shop owners' packages:** My shop → Packages mixes their approved products into one package with
  its own price. Mesob approves each (Admin → Shop owners), also after a change. They show with
  the shop's other packages and on the owner's page; the owner earns the package's price.
- **Music categories and musicians' pictures:** the admin writes the song categories (Admin → Music
  cards) instead of using the word cards', and can add the musician's picture. Customers see it on the
  music card and choose songs by category. Songs kept the category they had.
- **Ethiopian or Gregorian calendar:** every date people pick (booking a service, when a gift message
  opens, the owners' and the admin's sale days) has a switch between the two. The choice is
  remembered, and the other calendar's date shows underneath. Dates are still stored as Gregorian.
- **Delivery cities:** deliveries go only to the cities in Admin → Shipping → Delivery cities, at first
  Addis Ababa. A city has a centre and a distance, so a map pin outside it is refused too. The
  server checks it at checkout and when a gift's recipient changes the address. Migration 040.
- **Share every product and service:** a Share button on each card and page opens Telegram, WhatsApp,
  Facebook, X, LinkedIn and email, copies the link, saves the picture, and on phones shares the
  picture itself with any app. A posted link shows the name, price, description and photo (in the
  colour shared); /api/share-picture/… gives that photo as a small JPEG.
- **Withdrawing money asks for the bank details and two proofs:** shop and service owners enter the
  bank (or telebirr), account number and the name on the account, then their Mesob password, then a
  6-digit code sent to their phone (or email). A code works once, for 10 minutes and 5 tries, and
  only for that amount and account. Five wrong passwords stop withdrawing for 15 minutes. The owner
  is notified of each request, and the admin sees the account's name. Migration 039.
- **Every shop and service business has its own page** (/sellers/…): profile picture, background,
  description, rating and everything they sell, with + to add it to the bag. Their name leads there
  from product cards, product pages, services and orders; "Shops" in the menu and a row on the home
  page list them all. Owners fill it in under My shop / My services → My page. It shows as soon as
  they save; Admin → Shop owners / Services can open it and clear it. Only owners whose papers are
  accepted have an open page. Migration 038.
- **Pictures for each colour, and one product form for everyone:** adding a colour to a product now
  needs at least one picture of the product in it. Customers tap a colour on the shop's card or the
  product page and see those pictures; the bag and the order keep the chosen colour's picture. Shop
  owners use the same form as the admin (app/components/ProductForm.tsx): colours, sizes, selling by
  the kg, GIFs and videos, the moving picture, label, and who it suits, all checked by the same
  server code. Two things differ: their category is fixed by Mesob, and they upload pictures instead
  of linking to other websites. The admin sees all of it before approving. Up to 6 main pictures.
- **After signing in:** customers land on the shop's home page; admins, delivery people, shop
  owners and service owners land on their own dashboard (app/lib/afterSignIn.ts). Someone who was
  checking out or opening a gift goes back to that, and an order's QR code still opens the order.
- **New name and logo:** the English name is now Mesob and the Amharic name መሶብ everywhere (site,
  emails, Telegram bot). The logo is an open, colourful mesob with መሶብ on its bowl, whose lid
  lifts when the page loads (app/components/MesobMark.tsx); the browser-tab icon matches.
- **Notifications by email:** every notification for a customer, shop owner, service owner or
  driver is also emailed to them through Gmail (SMTP_USER / SMTP_PASSWORD), in English and
  Amharic, with an "Open in Mesbo" button that leads to what it's about. Admins' news stays in
  Admin, and the sale keeps its own email. Each email has "Stop these emails"; the profile page
  has "Email me my notifications". Sent every 20 seconds by a timer started in
  instrumentation.ts; only once NEXT_PUBLIC_SITE_URL is a public address. Notifications from
  before this aren't sent. Migration 035.
- **Only Telegram sign-up inside Telegram:** in the Mini App the email, phone and Google sign-up
  forms are gone. The name and the verified phone number come from Telegram, and a new account
  needs the number to be shared. People with a password can still sign in with it.
- **Notifications on Telegram:** everyone whose account is linked to Telegram also gets each
  notification from the Mesbo bot, in English and Amharic, with an "Open in Mesbo" button that
  opens what it's about inside Telegram. /stop in the bot turns it off, /notify back on; the
  profile page has "Send my notifications on Telegram". Same 20-second timer as the emails.
  Notifications from before this aren't sent. Migration 037.
- **Sign up with Telegram:** inside the Mini App, the account page shows "Continue with
  Telegram". One tap makes a Mesbo account from the Telegram account (Telegram's signed data is
  checked with the bot token); sharing the phone number when Telegram asks verifies it, so no
  SMS code is needed to order. A number that already has an account joins Telegram to it. Next
  time, opening the shop from the bot signs them in by itself. Migration 036.
- **Telegram Mini App:** the Mesbo bot answers /start, /shop and /help with a button that opens
  the shop inside Telegram, and its menu button "Shop" does the same. Inside Telegram the shop
  opens full height, uses Telegram's Back button, and hides Google sign-in (Google blocks it in
  apps). Set TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET, then run
  `node scripts/setup-telegram.mjs`.
- **✨ Songs that fit the note:** as soon as the customer finishes the gift note (or picks a word card), a pop-up asks "Send {name} a song that fits your note?" and shows up to 3 songs, with "See all songs" and "No, thanks". A "Suggest songs for my note" button under the note asks again after changes. Up to 3 songs that fit it, each with a short reason in English and Amharic. With GEMINI_API_KEY set, Google Gemini picks them (the pop-up says the note is sent to Google); without a key, or if Gemini fails, a built-in matcher that knows feeling words in both languages answers instead.
- **Files in Cloudflare R2:** with the R2_* settings in .env.local, new files go to Cloudflare R2
  instead of Postgres. Private bucket: gift videos and voice notes, thank-you recordings, owners'
  papers and withdrawal bills, opened only through the app (which checks who asks, then sends a
  link that works for a few minutes). Public bucket: product, package, service and profile
  photos, product GIFs and videos, and songs. Addresses the shop already used keep working.
  Without the settings, everything stays in Postgres as before. Files saved before move with
  `node scripts/move-media-to-r2.mjs` (try `--dry-run` first). Migration 034.
- **Notifications have their own page:** /account/notifications lists every update, with
  "Mark all read"; tapping one opens what it's about. The bell and the profile menu lead there;
  My orders shows only the orders now.
- **Admin → Charges & shipping:** one tab for everything added on top of prices: Mesbo's charge
  on the products' total, Mesbo's charge on a booked service (its own bands, on the service's
  price), and shipping (initial price, price per km, where the shop is). Services now show the
  owner's own price too; the service's charge is added at checkout with the product charge, in
  the "Mesbo service charge" line. The service bands start as the one amount Mesbo used to add.
  The charge settings left Admin → Shop owners and Admin → Services.
- **Mesbo's service charge is added once, on the whole bag:** products no longer carry the
  charge; customers see each shop owner's own price. At checkout everything in the bag
  (products and packages) is added up, and the charge is worked out once from that total by the
  admin's bands (e.g. 300 birr below 5,000, 10% up to 7,000, 700 above). It shows as its own
  "Mesbo service charge" line in the bag, at checkout and on every order, before shipping. A
  booked service isn't counted (it has its own Mesbo amount). Each order keeps the charge it
  paid (migration 033), and each owner's sale carries its share so Admin still shows Mesbo's part.
- **Clicking a notification opens what it's about:** in My orders, Admin, My shop and My services,
  each notification is clickable (it's also marked read). Order news scrolls to that order (in
  Admin it finds it in the orders list); owner news opens the right tab (sales, products,
  bookings, services, money, papers); admin news opens its tab (shop owners, services,
  withdrawals, reports); thank-you replies open Gift messages; a sale opens the shop. The pop-up
  under the bell leads to the same place.
- **Notifications for every change, and counts in Admin:** owners are told when Mesbo turns
  their account off or on, changes their details, hides or shows a product or service, resets
  their password, changes its charge, or hides a rating, and when a product sells out. Users are
  told when they're suspended or restored, and when their admin or delivery access changes.
  Admins are told when an owner agrees to the policy, sends papers, asks to withdraw, gets 1–2
  stars, or sells out, and when the AI doubts an ID. A limited admin only gets the news of their
  parts. Admin's top shows "Needs you": services and products to approve, papers to check,
  withdrawals to send and reports to answer, each opening its tab; the tabs carry the same counts
  and refresh every 30 seconds.
- **Admin → Withdrawals:** one tab for every withdrawal, shops and services together, with the
  number waiting on the tab. Filter by shops or services; each request shows the owner's
  balance now and after sending. The admin's notification points there. A limited admin sees
  only the kinds they may answer (shops part, services part).
- **Admin sees every owner's sales:** Admin → Sales has an "Owners' sales" part under the
  shop's own figures: every shop sale and service booking with what the customer paid, the
  owner's part and Mesbo's part, who sells most, and each owner's balance now, what they asked
  for and what was sent. Filter by shops or services, time range, or one owner.
- **Withdrawals with a transaction number and the bill:** service owners now have a Money tab
  too (money from finished bookings), like shop owners (money from delivered orders). Asking
  holds the amount so it can't be asked for twice; it leaves the balance when the admin marks
  it sent (the admin sees the balance now and after sending). To mark it sent, the admin must enter the
  transaction number and attach the bill (a photo or PDF of the receipt); the owner sees both
  in their withdrawals and is told the number and their new balance. Not sending it frees the
  amount to ask for again.
- **Seller policy:** shop owners and service owners must read Mesbo's seller policy and tick
  "I agree" before their page opens; until then the server refuses their papers, products and
  services. The admin sees on each owner's card when they agreed. Change `sellerPolicyVersion`
  in `app/lib/sellerPolicy.ts` when the text changes, and every owner is asked to agree again.
- **AI check of national IDs:** when an owner sends their national ID, Google Gemini takes a
  first look (with `GEMINI_API_KEY` set): whether it looks like a real Ethiopian ID, the name on
  it and whether it matches the owner, and what it noticed. The admin sees this beside the ID
  in "Papers to check", can ask it to check again, and still decides. Owners are told Google's
  AI looks at their ID.
- **Admin access levels:** in Admin → Users a full admin makes someone a full admin, or an
  admin for only some parts of Admin (orders and delivery, products and packages, services,
  shop owners, reports, sales numbers, shipping and holiday sale, users). A limited admin sees
  only those tabs, and the server refuses the rest. Only a full admin gives or changes admin
  access or edits another admin; nobody can limit themselves, and the last full admin can't be
  removed or limited. Existing admins stay full admins.
- **Owners' papers, before anything else:** shop owners and service owners both send their
  business licence and national ID (a photo or a PDF) in the Papers tab of `/shop-owner` or
  `/service-owner`. They can add products or services only after the admin accepts both
  papers ("Papers to check" in Admin → Shop owners or Admin → Services), and each product or
  service is still approved one by one before customers see it. The admin can send papers back
  with a reason, or ask for new ones later, which takes what the owner sells off the shop again.
- **Ratings of shop owners' products:** once an order is delivered, the buyer rates each shop
  owner's product in it (1–5 stars, a few words) from their orders page, and can change it.
  The product page shows "Sold by …", the stars and what buyers said; the owner sees their
  rating and the latest ones on their Sales tab; the admin can hide a rating.
- **Reports on sellers:** on their orders page a customer can report a shop owner or the
  service's owner they bought from (what went wrong, what happened). Admin → Reports lists
  them with the owner's record (reports, rating) and both phone numbers. The admin answers with
  no action, a warning, taking the reported products or service off the shop, or turning the
  owner off (with the reason, which the owner sees); the customer is told the answer.
  Migration `031-trust.sql` (applied by the app itself).
- **Kinds of product for shop owners:** Admin → Shop owners has a "Kinds of product" box:
  the admin adds a new kind (any language), renames one, or deletes one that no shop owner or
  product uses. New kinds can be chosen when creating a shop owner, and show to customers as a
  shop category once they have products.
- **Shop owners who sell products:** Admin → Shop owners creates accounts for sellers with
  their business name and the kind of product they sell. At `/shop-owner` they add products
  (photos, price, description, stock), change stock or hide a product without waiting, and
  see their sales: today, 7 and 30 days, all time, a chart per day, per weekday and per hour,
  and which products sell most. New products and changes to name, price, description or photos
  wait for the admin's approval (one by one or "Approve all"). Mesbo adds a service charge to the
  owner's price by price band: 300 birr below 5,000 birr, 10% from 5,000 to 7,000 birr, and
  700 birr above 7,000 birr. The admin can change all five numbers any time in Admin → Shop
  owners, and every owner price follows. Shipping is the normal fee by distance (km) at checkout.
  Owners withdraw money from delivered orders to telebirr or a bank; it leaves their balance
  when the admin marks it sent, or the admin refuses it and it can be asked for again. The admin can
  turn an owner off, change their category, hide a product and reset their password. Owner
  products are left out of the holiday sale and of the admin's own product list. Migration
  `030-shop-owners.sql` (applied by the app itself).
- **Services:** Admin → Services creates accounts for service owners (spa, hair, photography…)
  with their kind of service. Owners have a dashboard at `/service-owner`: services and
  service packages with photos, price, description, place and opening hours, and their
  bookings. Customers choose one at `/services`, for themselves or someone else, with a date,
  a time and at least one flower or other product, which is brought to the service. When the
  order counts (paid, or placed without online payment) the admin and the owner are notified,
  and the owner and the recipient are texted; the recipient's SMS has their service code and a
  link (`/s/<code>`). The owner types that code after the service, and from then on the QR card
  on the flower opens the gift message. Migration `026-services.sql` (applied by the app itself).
- **Products with a service are optional, and only ones that go with it:** a service can be
  booked on its own, for yourself or for someone else; buying a product with it is the
  customer's choice. Each owner picks up to 12 shop products that go with their service
  (checked by the admin with the rest of it), and only those are offered when booking and
  allowed in the same order. A booking with no products has no shipping and nothing for a
  delivery person to bring. Migration `029-service-products.sql` (applied by the app itself).
- **One Mesbo amount for every service:** the admin sets what Mesbo adds once, at the top of
  Admin → Services, and every service's price changes with it at once (bookings already made
  keep their price). Approving a service no longer asks for an amount.
- **Approve all, and resetting service owners' passwords:** when several services wait, the
  admin can approve them all at once (one the owner changed meanwhile stays waiting). Each
  service owner in Admin → Services has "Reset password": the shop makes a new temporary
  password, the admin sees it once to give the owner privately, and the owner must choose
  their own at the next sign-in; the old password stops working.
- **Services are approved by the admin, and Mesbo adds its amount:** owners set their own
  price. A new service, or a change other than showing or hiding it, waits in Admin → Services
  (with photos, text, place and hours) until the admin approves it, or
  sends it back with a reason; the owner and admins are notified. Customers pay the owner's
  price plus Mesbo's amount; the owner's own sale only lowers their part. Each booking keeps
  both parts, so the admin sees what is owed to each owner and what Mesbo earned. Services
  already on sale stay approved.
  Migration `028-service-approval.sql` (applied by the app itself).
- **Services in the menu, with categories:** "Services" in the menu bar opens the kinds of
  services that can be booked now (with how many), packages and what is on sale; the phone menu
  shows them too, and the shop's Services section links to each kind. `/services` has category
  chips, search (English and Amharic), place, price, stars and sort, an "On sale" button, and a
  "Clear filters" link. The choices are kept in the address, so a kind can be linked to and
  going back from a service shows the same list.
- **Ratings of services:** when the owner finishes a booking, the person who had the service is
  texted a private link to give it 1–5 stars and a few words, and can change them later with the
  same link. Someone who booked for themselves also finds it in their orders. The owner is
  notified but never gets the link, so owners can't rate themselves. Cards and service pages
  show the average and what people said (first names only); the admin can hide a rating.
- **Service owners' own sales:** the Sale tab at `/service-owner` takes 1–90% off all or chosen
  services between two days, for a holiday or under the owner's own name. Customers see both
  prices, and orders use the sale price. Owners can stop, restart or delete it. The admin sees
  it in the Services tab. Migration `027-service-ratings-and-sales.sql` (applied by the app itself).
- **Gift messages in the customer's menu:** a page with every gift sent with a message: the
  thank-you replies to listen to, and the customer's own recording or song to play again.
  A new reply keeps its "New" badge until it is played. The menu shows how many replies are
  new, the page shows how many there are, and the notification opens the page.
- **Edit or delete the holiday sale:** Admin → Holiday sale shows the saved sale with "Edit
  sale" and "Delete sale". Deleting asks first, puts prices back right away, and cancels
  waiting emails and unread notifications. Orders already placed keep their price.
- **"Help me choose" a gift:** the customer says who the gift is for (who they are, sex, age),
  the occasion, what they love and the budget, and gets up to 4 gifts and packages with the
  reason, in English or Amharic. Admin → Products and Admin → Packages have "Who is it a good
  gift for?" (sex, all ages or from an age to an age, relation, occasions, interests). Gifts
  that don't suit the person are left out by rule; Google Gemini picks among the rest when
  `GEMINI_API_KEY` is set, otherwise the built-in matching does. Migration `025-gift-fit.sql`
  (applied by the app itself).
- **Holiday sale, set by the admin:** Admin → Holiday sale takes a holiday (one tap for the
  coming ones), a percent off, the first and last day, and the categories on sale. Products
  can be left out, and ready-made packages can be on sale too; all are picked from lists with a search. The shop then shows the usual price crossed out, "20% off" and a line
  at the top. Prices go back by themselves. If prices change while a bag is open, the order
  asks the customer to check the new total first. Orders remember the sale. Migration
  `023-holiday-sale.sql` (applied by the app itself).
- **Holiday sale slides on the main page:** at the top of the shop while a sale is on. With
  one category on sale each slide is a product; with several, each slide is a category with
  pictures of up to 4 of its products. They move by themselves and can be swiped.
- **The sale in tilet, with a holiday wish:** the slides, the card in the account and the
  products on sale have a woven Ethiopian border (green, gold and red). The admin can add a
  wish such as "Merry Christmas! / መልካም የገና በዓል!" (filled in for each holiday); customers see
  it with the slides, in their account, in the notification and in the email.
- **Sale templates:** the admin chooses the look of the sale from template cards (Tilet,
  Genna night, Adey Abeba, Timket blue, Moon and stars, Valentine), each with its own woven
  border and colours. Picking a holiday suggests one. "My own" lets the admin
  make a theme for any other holiday: one of six borders and three colours. The slides, the account card, the
  products on sale and the email all follow it.
- **"On sale" filter for customers:** a button next to price and sort shows only what is on
  sale. It works together with the categories, the price and the search.
- **Telling customers about the sale:** it shows at the top of the customer's account, and
  "Tell customers" sends a notification and an email in Amharic and English, once per sale.
  Emails have a "Stop sale emails" link. They need `SMTP_USER` and `SMTP_PASSWORD`. Migration
  `024-sale-announcements.sql` (applied by the app itself).
- **One main picture and up to three other sides:** the product form has a big box for the
  main picture and boxes for side, back and close-up, each with "Main" (make it the main picture) and ×.
  A main picture is now required (before, a stock photo was used). Customers tap the
  small pictures on the product page to look at each side.
- **A GIF from the photos, made by itself:** with two or more photos, the product form joins
  them (main, side, back, close-up) into a GIF and shows a preview. Customers can choose
  it on the product page: the small picture marked "GIF". It is remade when the photos
  change. Products saved earlier get theirs the next time they are saved. Migration
  `022-product-turn-gif.sql` (applied by the app itself).
- **GIFs and short videos of products:** Admin → Products uploads them next to photos
  (videos up to 30 seconds and 15 MB in MP4, MOV or WebM; GIFs up to 8 MB). Videos play silently while on screen, and with
  sound when opened on the product page. They are stored as files of their own, so the
  product list stays small. Migration `021-product-gifs-and-videos.sql`
  (applied by the app itself).
- **Shipping fee, set by the admin:** Admin → Shipping has an initial price, a price per
  kilometre and a map pin for the shop. Each order pays initial price + price per km ×
  the straight-line distance to the customer's pin. The checkout shows gifts, shipping
  (with the km) and the total, and Chapa charges the total. With a price per km, the pin
  is no longer optional. Both prices start at 0 (free shipping) until an admin sets them.
  Orders keep the fee they were placed with. Migration `020-shipping-fee.sql` (applied
  by the app itself).
- **Easier to read on phones:** small text is larger on every page (nothing under 11px,
  and typing boxes are 16px so iPhones do not zoom in). Gifts show one per row with a
  bigger photo and + button, and "More to make them smile" does too. Delivery updates,
  Admin tabs and the Sales page now fit narrow phones. Computers look the same; narrow windows use the menu button.
- **Turn-by-turn steps on the delivery map:** in full screen, a green panel shows the
  next turn ("In 200 m · Turn right onto Bole Road") and the one right after it. The
  steps, distance and time update as the driver moves, and a new route is asked for only
  when they leave the road. Written steps only: Navigate still opens Google Maps for
  spoken directions and traffic.
- **Full screen map for deliveries:** "⛶ Full screen map" on each delivery (and
  "⛶ Full screen" on the map) covers the whole phone with the route, the distance and
  time, and big Navigate, Call and Follow me buttons. Follow me keeps the driver in the
  middle until they drag the map. Close it with ✕, the phone's Back button or Escape. A
  short loss of signal no longer removes the route.
- **One password change, not two:** after a delivery person replaces the temporary
  password an admin gave them, they go straight to their deliveries. Before, they
  stayed on the page and saw an empty password form again. Delivery accounts also
  land on their deliveries when they sign in, not on the customer order page.
- **Show / Hide on every password field:** sign in, sign up, reset, change password,
  and the temporary password in Admin → Delivery.
- **Admin → Music cards:** add songs (MP3 or WAV, up to 25 MB) with title, artist,
  lyrics and words for the gift note.
- **Only a clip is kept, at most half the song:** the admin picks the start and end
  (or "First half", "Middle", "Second half") and plays the part before saving. The
  server cuts it and stores only that clip; the rest is never saved or played, and
  asking for more than half keeps half. MP3s are cut frame by frame at their original
  quality (tags and the full-length header removed); WAVs get a short fade-in and
  fade-out; the player fades the last seconds of every clip. Other formats (M4A, AAC…)
  must be converted to MP3 to be trimmed. Admin shows each clip, e.g. "Clip 0:30–2:10
  of 3:20".
- **Or keep the whole song:** a "Keep the whole song (no trimming)" tick box stores the
  file exactly as uploaded, in any audio format (MP3, M4A, AAC, OGG, WEBM, FLAC, WAV),
  for songs the shop owns or is licensed to share in full. Admin shows "Whole song". The word cards (ፍቅር,
  ናፍቆት, …) are the categories; "Use the card's words" copies a category's note.
  Play, edit, replace the file, reorder, hide or delete. A song already sent with a
  gift can't be deleted, only hidden, so its recipients can still play it.
- **Shop:** a "Send a song with your gift" section with category chips (የፍቅር, የናፍቆት,
  …), a player per song, its lyrics and "Send this song", which opens checkout at
  the message step with the song chosen and its words on the note.
- **Checkout:** opening "Add a message" pops up "🎶 Do you want to send a song to
  {name}?". "Yes" opens the song picker (categories, a player and lyrics per song,
  "Choose"); "No, thanks" goes on to the message. The message window shows the chosen
  song with Change / Remove, or "Add a song for {name}". With a song, recording a
  video or voice note is optional; a gift can carry a recording, a song, or both.
- **Recipient:** after opening, the gift page plays the song with its lyrics following
  along: the line being sung is highlighted and kept in the middle, and tapping a line
  plays from there. It starts by itself when the gift has no recording.
- **Admin → Music cards → Sync the lyrics with the song:** play the saved song and tap
  (or press Space) as each line starts; the times are saved in the lyrics as
  "[0:12.40] a line". Lyrics that aren't synced are spread over the song by line length.
- **My orders** shows the song sent with each gift.
- Database: `music_cards` table; `gifts.music_card_id`; a gift's recording columns may
  be empty when it has a song (`database/migrations/017-music-cards.sql`, applied by
  the app itself on start-up). Songs are stored in the database and stream with
  byte ranges so phones can seek.
- Only add songs and lyrics you have the right to share.
# Changes — The home page picture shows the best sellers

- The "A little something that says a lot" picture is now a slideshow of the 4
  best-selling gifts of the last 30 days (90 days, then all time when there are too
  few sales; topped up with the newest gifts). Only products on sale and in stock.
- Each slide shows "★ Best seller this month" (or "this season" / "Best seller" /
  "New in"), the gift's name and price, and links to the product. It changes every
  5 s, pauses on hover or focus, has dots to pick a slide, and stays still for
  visitors who prefer reduced motion. The old wrapped-gift photo shows until it loads.
- `/api/products/bestsellers` shares only the order, never how many were sold, and
  can be cached for 5 minutes.

# Changes — Search and filters for customers and admins

- **Shop:** a search box above the categories finds gifts by name, description,
  category or label, in English or Amharic whichever language is shown ("roses" and
  "ጽጌረዳ" find the same gifts). Plus a price filter (under 1,000 / 1,000–2,500 /
  2,500–5,000 / over 5,000 birr, shown in the buyer's currency) and sorting (newest,
  price low→high, high→low). They combine with the category chips; "Show all gifts"
  clears everything when nothing matches.
- **Admin → Products:** search by name, category, description or tag; filter by
  category and by stock (low stock 1–3, sold out).
- **Admin → Orders:** search by order number, customer (name, email, phone),
  recipient (name, phone), city or address, product or tracking number; filter by
  payment (paid, pay on delivery, waiting, cancelled). Works with Open/Delivered/All.
- **Admin → Users:** search by name, email or phone (any format: 0911…, +251 911…)
  and filter by role; searched on the server, so it covers every page.
- **Admin → Delivery people:** search by name or phone.

# Changes — Admin sales dashboard

- **Admin → Sales** (new tab), for the last 30 days, 90 days, 12 months or all time:
  - Tiles: products sold, orders, sales in birr, best category, best holiday, and
    how many products are sold out right now.
  - **Products sold per day** (per week past ~3 months), with orders and sales on hover.
  - **Holidays that sell most** (all time): products sold in the 7 days up to
    Enkutatash, Meskel, Genna, Timket, Valentine's Day, Adwa, Fasika, Eid al-Fitr
    and Eid al-Adha, with how that compares to a usual week (e.g. "2.1× usual") and
    each year's figure on hover. A holiday shows once its week has passed since the
    first sale.
  - **Categories that sell most**, with their share.
  - Every chart has "Show as table"; colours work in light and dark mode.
- Sales = paid orders plus orders placed to pay on delivery; unpaid online orders
  and cancelled ones are left out. Days are Addis Ababa days.
- Holiday dates: Ethiopian holidays by their Gregorian dates (moving a day in
  Ethiopian leap years), Fasika calculated, Eid dates listed for 2023–2030 in
  `app/lib/holidays.ts` (add later years there).

# Changes — Automatic delivery updates and live tracking

- **Assigning a driver** (Admin → order → Delivery person) texts them "new delivery
  for you" with a link, and notifies them and the customer in the app.
- **Driver accepts** → as before, plus the sender gets an SMS with a link to track
  the delivery live.
- **The delivery screen shares the driver's live location** by itself while they
  have an accepted delivery on the way (every ~10 s, or after 40 m), and keeps the
  screen awake where the browser allows. A bar shows that it's sharing, or why not.
- **Automatic "nearly there" and "arrived"** from that position and the recipient's
  map pin: within ~1 km the customer and admins are notified and the recipient is
  texted to get ready; within ~150 m (with GPS precise to 200 m) it's "arrived".
  Each happens once. Orders without a map pin skip these two steps.
- **Live tracking for customers and admins** (My orders; Admin → "Track live"):
  every step with its time (placed, paid, assigned, picked up, location confirmed,
  nearly there, arrived, delivered, message opened, thank-you) and, while on the way,
  a map with the driver's dot and the distance. It refreshes by itself. Customers
  see the driver's first name; admins also see the phone number.
- **Notifications arrive by themselves**: the bell (customers, admins and drivers)
  checks every 30 s and shows a pop-up for anything new; "Turn on delivery alerts"
  in the profile menu also shows phone/computer alerts while the site is open.
  Admin's order list refreshes when something new happens; the driver's list
  checks for new assignments every 30 s.
- Fixed: the "gift has arrived" SMS still told recipients to type a gift code.
- **Database:** `database/migrations/016-live-delivery-tracking.sql` (applied
  automatically on start-up).

# Changes — Admins make the word cards; anyone can use their words

- **Admin → Word cards** (new tab): add, edit, hide/show, reorder (↑ ↓) and delete
  the cards in "Say it the Ethiopian way". Each card has a title word, how it
  sounds, the words for the gift note, their English meaning, the feeling and who
  it's for (English and Amharic), a colour band and a symbol or emoji. A live
  preview shows the card as customers will see it.
- **The shop shows the admin's cards.** Tapping one still puts its words on the gift
  note. The checkout's note field also has "Or use words from a card:" chips, so
  anyone writing a note can use a card's words and still change them.
- The six original cards are added the first time the table is created; deleting
  one keeps it deleted. If the cards can't be loaded, the shop shows the six.
- **Database:** `database/migrations/015-word-cards.sql` adds the `word_cards`
  table. The app applies it itself on start-up.

# Changes — New photo for "A little note from you"

- The story section shows a wrapped bouquet of pink roses, with no people in it
  (Unsplash, photo-1523693916903-027d144a2b7d, Unsplash License).
- A real QR tag, black on white in both themes, sits on the photo with
  "📱 Scan to hear me / ቃኝተው ይስሙኝ". It leads to the site's scan page.

# Changes — Driver accepts the order; the QR scan texts the code that opens the gift

- **The "on its way" SMS goes out when the delivery person accepts the order**, not
  at payment. Admin still assigns the driver; the driver taps **Accept delivery**
  on the delivery screen. That marks the order shipped, tells the sender and the
  shop, and texts the recipient: "a gift from {sender} is on its way to you! Please
  confirm or change the delivery location: <link>". Reassigning the order to another
  driver means they have to accept it again.
- **The SMS link only lets the recipient confirm or change the location.** It no
  longer opens the gift, and the SMS no longer contains a gift code.
- **At delivery, the QR asks for a code we text right then.** After the order is
  delivered, scanning the QR shows "Your gift has arrived! 🎉" and "Text me the
  code". We text a 6-digit code to the phone the gift was addressed to (valid 10
  minutes, 5 tries, at most 3 codes per 15 minutes, 45 s between them). Entering it
  opens the video or voice message, out of the mesob.
- **After that first opening, the QR is the key.** Scanning it again, on any phone,
  plays the message without a code. The mesob animation plays only the first time;
  later scans go straight to the message, with the sender's photo and name above it,
  and start playing (if the browser blocks autoplay with sound, one tap on play).
- **The QR card never prints a code.**
- **Database:** `database/migrations/014-driver-accepts-and-gift-open-codes.sql` adds
  `orders.delivery_accepted_at` and the `gift_open_codes` table. The app applies it
  itself on start-up.

# Changes — The gift code opens the gift; it rises out of a mesob; text or voice thanks

- **The SMS link only says a gift is coming.** `/m/<code>` remembers the gift code
  in a cookie for that gift and opens a page in Amharic and English with emoji:
  "ስጦታ እየመጣልዎ ነው! / A gift is on its way to you". The recipient confirms or
  corrects the delivery location there. No sign-up and no text code are needed.
- **After delivery, the code opens it.** When the delivery person marks the order
  delivered, scanning the QR on the parcel asks for the gift code from the SMS.
  Before delivery the gift can't be opened. A browser that already gave the code
  just taps "ስጦታዬን ልክፈት · Open my gift". 10 wrong codes per hour per gift at most.
- **The gift rises out of a mesob (መሶብ).** A woven basket sways in, its pointed
  lid lifts away, and the gift photo rises out with the sender's profile picture
  and name. The page then shows "From {sender}, with love", the photos, the note
  and the video or voice message.
- **Thank you in writing or by voice.** The recipient writes up to 1,000
  characters, or records up to 5 minutes of voice (32 kbps, up to 6 MB). Video
  thank-yous are no longer offered; old ones still play.
- **No gift password any more.** Checkout no longer asks for one; the gift code
  replaces it. The phone-and-password re-entry route is gone.
- **The QR card prints the gift code only when no SMS was sent**, so the parcel
  alone can't open the gift. Admin says which case applies.
- **Fix:** the location API compared the order status with "Delivered", but the
  database stores "delivered", so a delivered gift's location could still be changed.
- **Database:** `database/migrations/013-gift-code-and-text-thanks.sql` lets a
  thank-you have no recording (text only). The app applies it itself on start-up.
# Changes — Recipient confirms the location; delivery map leads the driver there

- **New SMS.** When the sender allows it, the recipient gets a text with their
  gift code and a direct link, `/m/<code>`: "Please confirm where we should
  deliver it … When it arrives, scan the QR code on the parcel to open your
  message."
- **Recipient confirms or corrects the spot.** On the gift page, after
  confirming their phone with a text code, the recipient sees "Where should we
  bring it?". It shows the sender's pin and address. They can confirm it, or
  fix it with the map (search, current location, drag the pin) or the address
  boxes. The name and phone can't be changed there, because the phone is how
  the recipient is recognised. Changes are locked once the gift is delivered.
  The sender, the admins and the assigned driver get a notification
  ("… confirmed / changed the delivery location for order …").
- **Map that leads the driver.** On the delivery screen, each order has
  "📍 Map & route" and "➤ Navigate":
  - **Map & route** shows the recipient's pin and the driver's live position,
    with the road route, distance and travel time. It re-routes as they move.
  - **Navigate** opens turn-by-turn directions in Google Maps on the phone.
  - The screen says whether the recipient confirmed the spot or it's still the
    sender's pin.
- **Confirmed badge** on the Admin and My orders screens.
- **Database.** `order_deliveries.location_confirmed_at` and a new
  notification type. Run `database/migrations/012-recipient-confirms-location.sql`,
  or let the app add them itself.
- **Routing service.** Road routes come from the public OSRM demo server, which
  is meant for light use. For a busy delivery team, use a paid routing service
  (the URL is in `app/components/DeliveryRouteMap.tsx`).
- **Only for gifts with a message.** Only orders with a gift message (and the
  SMS allowed) have a gift code, so only their recipients can confirm the
  location. Other orders use the sender's pin.

# Changes — Gift catalogue with categories

- **46 new gifts in 11 categories:** Flowers, Coffee & ceremony, Treats,
  Habesha clothing, Jewelry, For him, Beauty & self-care, For the home,
  Little keepsakes, For kids and Gift hampers. They include a full coffee
  ceremony set, a clay jebena, sini cups, Yirgacheffe and Sidamo coffee,
  an embroidered Habesha kemis (S–XL), Enkutatash flowers and a holiday feast
  crate for Genna, Fasika or Eid. Prices are in birr. Cakes and hampers are
  tagged "Addis Ababa only".
- **One place to edit:** `scripts/gift-catalog.mjs` holds the whole catalogue
  in English and Amharic. Run `node scripts/gift-catalog.mjs` and it writes
  `database/seed-gift-catalog.sql` and `app/lib/i18n/am-catalog.ts`. Load the
  SQL with `psql -f database/seed-gift-catalog.sql`. It is safe to run again
  and doesn't change products that already exist, so edits made in Admin are
  kept.
- **Amharic product names and descriptions** now show in the shop, the bag,
  the product page, My orders and the recipient's gift page. Products added
  later in Admin show in English.
- **Shop:** category chips follow a fixed gift order, and the shop shows 12
  gifts at a time with a "Show more gifts" button.
- **Photos:** all from Unsplash, free under the Unsplash License. Every link
  was checked, and the traditional-clothing and coffee-ceremony photos were
  checked by eye.

# Changes — Delivery location on a map

- **Pin the recipient's location.** Checkout has a map (OpenStreetMap,
  starting over Addis Ababa). The customer zooms in and taps the exact spot,
  drags the pin to adjust it, or uses "Use my current location". The pin is
  optional, and the written address is still required.
- **Search the map.** A search box above the map finds places by name in
  English or Amharic ("Edna Mall", "መስቀል አደባባይ"), looking in Ethiopia
  first. Picking a result zooms there and drops the pin, which the customer
  then drags to the exact door. Searches run on Enter or the Search button,
  not on every keystroke, as OpenStreetMap's rules ask.
- **Address filled in for them.** After a pin is dropped, OpenStreetMap's
  address lookup fills the street/landmark, sub-city and city boxes. It only
  fills boxes the customer left empty; the city is replaced only while it
  still shows the default "Addis Ababa".
- **Where the pin shows.** The delivery screen, the Admin orders list and the
  customer's My orders show a "📍 location" link. It opens the spot in Google
  Maps on the phone, with directions available.
- **Database.** `order_deliveries.latitude` / `longitude` (both or neither).
  Run `database/migrations/011-delivery-map-pin.sql`, or let the app add them
  on its next start.
- **Map in dark mode.** The map tiles are darkened to match the dark theme.
- **Third-party services.** Map tiles and the address lookup use
  OpenStreetMap's free public servers, which are meant for light use. For a
  busy shop, switch to a paid tile and geocoding provider (the URLs are in
  `app/components/LocationPicker.tsx`).
- New dependency: `leaflet` (with `@types/leaflet`).

# Changes — Ethiopian feelings and Habesha photo

- **"Say it the Ethiopian way".** A new home-page section between the shop and
  the gift-message story, with six feeling cards: ፍቅር (love), ምስጋና
  (gratitude), እንኳን ደስ አለዎት (congratulations), ናፍቆት (missing someone),
  መልካም በዓል (holidays) and ምርቃት (blessing). Each shows the Amharic word, when
  to use it and a short Amharic note. Clicking a card puts that note on the gift
  message. If the bag has items, it opens checkout straight at the message
  step. If the bag is empty, it asks the customer to pick a gift first. The
  feelings live in `app/lib/feelings.ts`. Each card has a woven border band
  inspired by tibeb, and the band keeps its colours in dark mode.
- **Habesha friends photo.** The story section now shows a group of Ethiopian
  friends in Addis Ababa. Photo by Imani Manyara on Unsplash
  (https://unsplash.com/photos/GjpQMy_gFDM), under the Unsplash License.
- `tKey("...")` (in `app/lib/i18n`) marks English text that is translated later
  with `t(variable)`, so `scripts/check-translations.mjs` still finds it.

# Changes — Dark theme and Amharic

- **Dark theme.** A sun/moon switch in the header (and the mobile menu, and
  the payment, gift and scanner pages). It follows the device's light/dark
  setting until the visitor picks one, which is remembered in the browser.
  A script in `<head>` applies it before the page paints, so there's no flash.
- **How the dark colours are made.** `app/theme-dark.css` is generated from
  `globals.css` by `node scripts/build-dark-theme.mjs`: every rule that sets a
  colour gets a dark twin with the lightness flipped and the hue kept. QR
  codes and the Ethiopian flag stripes are left as they are. **Run the script
  again after changing colours in `globals.css`.**
- **Amharic (አማርኛ).** An EN / አማ switch next to the theme switch. The choice
  is kept in the `mesbo-lang` cookie, so pages, titles and `<html lang>` are
  rendered in Amharic from the server. Covers the shop, product page, bag and
  checkout, payment result, sign-in and account pages, My orders, the gift
  message pages, the thank-you reply and the scanner. Admin and delivery
  screens stay in English.
- **How translation works.** Text goes through `t("English text")`; the
  Amharic is in `app/lib/i18n/am.ts`, keyed by the English. Missing entries
  fall back to English. Form errors, server errors and My orders
  notifications are translated where they're shown (templated ones through
  `amPatterns`). `node scripts/check-translations.mjs` lists text that has no
  Amharic yet.
- Noto Sans/Serif Ethiopic are loaded for Amharic letters; Latin text keeps
  DM Sans and DM Serif Display.
- Fix: the automatic schema upgrade in `db.ts` contained stray lines from a
  SQL comment, so it failed and new orders couldn't be saved.

# Changes — Chapa payments in ETB or USD (NBE rate)

- **Chapa hosted checkout.** With `CHAPA_SECRET_KEY` set, placing an order
  opens Chapa's payment page. The order is confirmed only when Chapa's verify
  API reports a successful payment of the exact amount and currency.
- **Birr in Ethiopia, dollars abroad.** The buyer's country comes from the
  host's geo header (Cloudflare, Vercel, CloudFront, App Engine or a custom
  one). Ethiopia → ETB; elsewhere → USD = birr price ÷ NBE USD buying rate,
  rounded up to the cent. Prices across the shop, the bag and checkout show
  in the buyer's currency, with the NBE rate and date at checkout.
- **NBE rate service.** Reads NBE's daily indicative rates feed (the data
  behind nbe.gov.et/exchange), goes back to the last working day on weekends
  and holidays, stores rates in `exchange_rates`, falls back to the last saved
  rate if NBE is down, and to birr if there is none.
- **After payment:** admin notification (with the amount paid), gift
  recipient SMS, gift message unlocked, order visible to the driver.
- **Return page** `/checkout/complete`: confirms with Chapa and shows "Payment
  received" (with confetti), "didn't go through → Try paying again", or
  "order expired".
- **Unpaid orders** are held 2 hours with "Pay now" in My orders, then
  cancelled with stock returned (checked with Chapa first).
- **Security:** callbacks and webhooks never mark an order paid by
  themselves; the webhook signature is checked with `CHAPA_WEBHOOK_SECRET`.
- Admin shows each order's payment ("Paid $… with Chapa · NBE rate …",
  "Waiting for payment", "cancelled"). The product price field says ETB.
- `NEXT_PUBLIC_CURRENCY` is no longer used: catalog prices are birr.
- Migration 010: payment columns on orders, `payment_attempts`,
  `exchange_rates`, `gifts.notify_recipient`. Existing orders become ETB.

Tested against local stand-ins for Chapa and NBE (this sandbox can't reach
them), with PostgreSQL 16 and headless Chrome: 26 checks passed (ETB buyer
with gift, USD buyer, amount = birr ÷ NBE rate, forged callback refused, wrong
amount refused, webhook signature, cancel then pay again, unpaid order expiry
and stock return), plus weekend rate, NBE outage with saved rate, NBE outage
with no rate, and no geo header. Migration 010 tested on an existing database.

---

# Changes — gift photo and unwrapping animation for the recipient

- Unlocking a gift message now also returns the order's product names and
  photos (`items`), from both the phone-code and the phone + password routes.
- **Unwrapping:** a full-screen moment: a wrapped box drops in and wiggles,
  the bow and lid fly off with light rays and a confetti/heart burst, and the
  gift's photo rises out of the box. About 4 seconds; tap anywhere to skip.
- **Gift photo on the message card:** a framed "keepsake print" with
  "YOUR GIFT" and the product name (and options), floating gently with
  sparkles. With several items the photos fan out with dots; tap to flip.
- The video/voice message sits in a softly shimmering frame and starts
  playing after the reveal; voice messages get animated sound bars.
- Petals and hearts drift behind the card; hearts float up when the message
  finishes. The card's contents fade in one after another.
- `prefers-reduced-motion` is respected: no overlay, petals or confetti.
- No new libraries and no database change.

Tested in headless Chrome against PostgreSQL 16 (15 checks passed): each
phase of the reveal, confetti, overlay closing, photo + caption, fanned second
item, tap to flip, video starting after the reveal, hearts at the end, petals,
no page errors, and the reduced-motion version.

---

# Changes — "gift on its way" SMS and the gift scanner

- **Message code:** every gift gets an 8-character code (no 0/O/1/I), e.g.
  `K7QM-3XHP`. It's shown under the printed QR card and in the SMS.
- **SMS to the recipient** when the order is placed: "Hi Hanna, Abebe is
  sending you a gift with a private message. It will arrive soon. Your message
  code: K7QM-3XHP. When it arrives, scan its QR code here: <site>/scan".
  On by default, with a checkbox in the composer to keep it a surprise. Sent
  after the order is saved; an SMS failure never blocks the order.
- **Scanner page `/scan`:** live camera scanning (built-in BarcodeDetector
  where the browser has it, jsQR otherwise), "take or choose a photo of the
  QR", and a box to type the message code. Only Mesbo gift links are opened;
  other QR codes are refused.
- `/m/<code>` finds a gift by its message code and opens the gift page.
- Buyer's order shows "✓ Hanna was texted" (or "Not texted (surprise)"); admin
  sees "Recipient texted <date>".
- In development the mock SMS provider logs messages to the server console.
- Migration 009 adds `gifts.message_code` (unique) and
  `gifts.recipient_notified_at`, and gives existing gifts a code.

Tested with headless Chrome against PostgreSQL 16 (14 checks passed): order
with SMS (text, code and link checked), surprise order with no SMS, QR card
code, scanning a photo of the printed QR, live camera scan (fake camera fed
the printed QR), refusing a non-Mesbo QR, typed code, unknown code. Migration
009 tested on a database with an existing gift.

---

# Changes — phone sign-up sets a password

- Phone sign-up now asks the person to **create a password** after the SMS
  code is verified (with confirmation and strength meter). The account is
  created only when the password is saved; afterwards they sign in with phone
  number + password.
- New `POST /api/phone/verify-code` checks the code without using it up (wrong
  codes still count toward the 5-try limit). The `phone-otp` sign-in accepts a
  `password` and saves it, in the same transaction that uses the code.
- A number that already has an account (including older code-only accounts, or
  an email/Google account with that verified phone) is told so and sets a new
  password: this doubles as **Forgot your password?**, now linked from sign-in.
- Gift recipients opening a message with an SMS code are not asked for a
  password.
- My orders shows "Signed in with phone and password" for these accounts.

Tested with a headless browser against PostgreSQL 16: wrong code, short and
mismatched passwords, account creation, sign-in with phone + password, wrong
password, reset via code (old password stops working), code-only gift sign-in,
and an older code-only account setting a password (18 checks passed).

---

# Changes — video recording and thank-you replies

## Packages: Asbeza, Valentine and the customer's own

- **Admin → Packages:** mix products into a package with one price (e.g. Asbeza: 5 kg tef, 2 kg shiro, 500 g berbere; Valentine: roses, candle, chocolate). The editor shows what the items cost separately and offers 5% off. Reorder, hide, show and delete; orders keep their own list of contents.
- **Budget (Asbeza-style):** when the admin allows it, a customer types a budget (e.g. 3,000 birr) and the amounts scale to fit it, in each product's steps and at the package's discount; any budget left is spent a step at a time. Too small a budget shows the minimum. The shop and the server use the same calculation.
- **Make your own package:** customers mix products, set amounts with − / +, name it ("For Mom") and add it to the bag. It costs what its items cost.
- **Orders:** a package is one line priced per package, with its contents listed in My orders, Admin orders and the delivery screen. Its products' stock is checked and taken (and given back if an online payment is never completed). The server prices every package again.
- **Sales:** packages appear as their own "Packages" row in sales by category.
- **Database:** migration 019 (`packages`, `package_items`, and `package_id` / `package_contents` on order items) runs automatically.
## Products sold by the kilogram (tef, shiro, berbere…)

- **Admin → Products:** a new "Sold by" choice, the piece or the kilogram. For kg products the price is per kg, stock is in kg (to the gram, e.g. 12.5), and the admin picks the step customers buy in: 250 g, 500 g or 1 kg.
- **Shop:** kg prices show "per kg". The product page has a weight picker (quick choices such as 500 g, 1 kg, 2 kg, 5 kg, plus − / +) and shows "120 birr per kg × 2.5 kg = 300 birr".
- **Bag, checkout, My orders, Admin orders, delivery screen and the gift reveal** show the weight (e.g. 2.5 kg) and the line price is price × kg, rounded to the cent.
- **Server checks:** amounts must be whole pieces or multiples of the product's step; stock is checked in kg; the order total is computed on the server.
- **Sales figures:** a kg line counts as one product sold.
- **Database:** migration 018 (decimal quantities, `sale_unit`, `unit_step`) runs automatically, now also before product lists load.
## Gifter: record a video
- The gift composer now has **Record a video** next to **Record a voice note**
  and the file upload. Video opens a live camera preview first (with Flip
  camera for phones), records up to 30 seconds, and stops early before the
  2 MB limit. Recording is tuned (about 640×480, low bitrate) so a full clip fits.
- `app/components/MessageRecorder.tsx` replaces `VoiceRecorder.tsx` and handles
  both kinds.

## Recipient: say thank you
- After the message plays, the gift page shows **Send a little love back**:
  record a video, record a voice note, or upload a file from the phone, add an
  optional note, and send. Up to 3 thank-yous per gift.
- Works for both ways of opening: first time with the SMS code, and later with
  phone number + gift password. Unlocking returns a signed reply token
  (HMAC with `AUTH_SECRET`, valid 3 hours), so no password is needed again to
  send or replay replies.
- Returning recipients see the thank-yous they already sent and can replay them.

## Gifter: see the reply
- My orders shows each reply under the gift message, tagged with the
  recipient's name, the date, their note, a video/audio player and a **New**
  badge until it is played. The progress line adds "♥ They said thank you".
- The buyer gets a "gift_replied" notification and an SMS with a link to My
  orders; admins get a notification and see "✉ Thank-you sent" on the order.

## Server
- New table `gift_replies` and notification type `gift_replied`
  (`database/migrations/008-gift-thank-you-replies.sql`; `schema.sql` and the
  automatic schema upgrade include it).
- `POST /api/gifts/[id]/replies` saves a reply (token required, gift must be
  opened, same file rules as gift messages).
- `GET /api/gifts/[id]/replies/[replyId]/media` plays a reply for the buyer's
  account or the recipient's token only.
- Gift and reply media now answer HTTP Range requests (206), which iPhone
  Safari needs to play video.

## Tested
`tsc` and `next build` pass. A headless Chrome test with a fake camera and
microphone ran against PostgreSQL 16: buyer records a video in the composer and
orders → recipient unlocks, records a video thank-you with a note, uploads an
audio thank-you → returning recipient (phone + password) sees both → buyer sees
both tagged replies, plays the video, gets the notification → strangers and
forged tokens are refused (18 checks passed). Migration 008 also applied
cleanly to a database built from the previous schema.

---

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
