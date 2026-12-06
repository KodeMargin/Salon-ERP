# Phase 1 (product) - To-Do

Source: [Feature list by phase.md](Feature%20list%20by%20phase.md), Phase 1, features 1.01-1.84. This list doesn't cover the reporting rows (R/O/S/A).
Status as of 2026-12-05, from comparing the feature list with the code on `feat/days-7-15`: **77 done, 5 partial, 2 not started.** §1 schema decisions, §2 foundations, §3 services, §7 staff, §8 inventory, §10 clients and §11 reports are done; §12 and §13 are done except phone OTP (1.03) and automatic charging (1.06); §6 POS is done except the gateway (1.50); §9 is done for email, and SMS and WhatsApp wait for a later stage.

Legend: `[x]` done · `[~]` partly done (only the open work is listed) · `[ ]` not started.
Size is a rough guess: **S** = up to 1 day, **M** = 2-4 days, **L** = 1-2 weeks.
The sections are in build order, because later sections depend on the tables from §1.

---

## 0. Launch blockers carried over from [aura-salon-todo.md](aura-salon-todo.md)

The features that are already built don't fully work in production until these are done.

- [x] Set `RESEND_API_KEY`.
- [x] Verify the sending domain in Resend.
- [x] Set `CRON_SECRET` in production.
- [x] Add a Vercel Firewall rate-limit rule on `POST /*/book` (10 per IP per 10 min, path `^/[^/]+/book/?$`).
- [x] Re-enable Neon Auth on the dev branch, then recreate the dev tenant fixture (`glamstudio` from `scripts/example-tenant.json`).
- [ ] Confirm the restore window and snapshot schedule (1.10).
- [ ] Get the privacy and terms pages reviewed (1.84).
- [ ] Run mobile QA at 360 px and Lighthouse mobile (aim for 85 or more) on `/[slug]` (1.11).
- [ ] Set `DATA_KEY` (32+ random characters) in Vercel and `.env.prod` **before** `npm run db:migrate:prod` runs migration 015 (1.81). Keep a copy somewhere safe: without it the encrypted notes, allergies and formulas can't be read.
- [ ] Add a Vercel Firewall rate-limit rule on `POST /signup` (1.02).
- [x] Make the `Promise.all` calls that share one `withUser` client run one after another (pg 9 will reject them). Done once in `transaction()` via `queued()` in `src/lib/db.ts`.

## 1. Schema decisions (settle before building)

Many features depend on these tables. Doing them first means live data only has to be migrated once. All of D1-D6 are in [006_schema_decisions.sql](../db/migrations/006_schema_decisions.sql).

- [x] **D1 Appointments with several lines**: `appointments` holds the customer, source, both notes, manage token, reminder time and `series_id` (recurrence, 1.22). Each `bookings` row is one service line with `appointment_id`, backfilled one-to-one with the booking's own id. `bookings.customer_id` stays (RLS reads it); a foreign key keeps it equal to the appointment's customer. Manage links still use the booking id. Unblocks 1.16, 1.17, 1.21, 1.22 and 1.42.
- [x] **D2 Statuses**: added `booked`, `arrived` and `in_service`. `no_overlap` and availability count every status except `cancelled` and `no_show`. Labels and colours are in `src/app/app/bookings/status.tsx`. New bookings start as `booked` (1.66). The `my-bookings:update` policy needed no change, because it doesn't check status. Unblocks 1.26 and 1.66.
- [x] **D3 Sales ledger**: `sales`, `sale_lines`, `payments` (a negative amount is a refund) and `tips`. They aren't granted to `app_user` yet: POS (1.42) adds the grants and policies together with the `sales:*` permissions. Reports keep using `bookings.price` until sales are recorded. Unblocks 1.42-1.53, 1.57-1.58 and 1.71-1.77.
- [x] **D4 Tax**: `tax_rates` (written with `settings:update`), `tenants.prices_include_tax` (default true, so adding a rate never raises a price) and `services.tax_rate_id`. Products get a rate in 1.60. Unblocks 1.45 and 1.76.
- [x] **D5 Messaging log**: the `messages` table, and `send(db, channel, salon, mail)` in `src/lib/email.ts` logs every send. Only email for now; SMS and WhatsApp come with §9. Erasing a customer blanks their address in the log. Unblocks 1.12 and 1.65-1.69.
- [x] **D6 Locations**: one location per salon in Phase 1. Phase 3 adds `location_id` to every table at once, so don't add it to single tables before then.

## 2. Foundations

All in [007_foundations.sql](../db/migrations/007_foundations.sql).

- [x] **1.04 Roles and permissions**: the model is built, and `audit:view` was added for 1.05. Each later permission is listed on the feature that needs it, so the role editor never shows a permission that does nothing yet. Add each one with the four-step checklist at the top of `src/lib/auth/permissions.ts`.
- [x] **1.05 Audit log**: a salon-level `audit_log` table (actor, action, entity, before/after `jsonb`). Only triggers write to it. It logs service price changes, cancelled, restored and deleted bookings, customer edits and erasures, and voided or refunded sales (once POS writes sales). Erasing a customer blanks their earlier entries. Shown at `/app/audit`, behind `audit:view` (Owner only by default). Discounts over the limit are logged by 1.44.
- [x] **1.08 Business settings**: Settings → Tax & receipts holds whether prices include tax, the tax rates, and the receipt template (header, footer, show logo, tax ID). Each service can be given a tax rate.
- [x] **1.12 Messaging layer**: built as D5, email only. SMS and WhatsApp are in §9.

## 3. Services

All in [008_services_calendar_booking.sql](../db/migrations/008_services_calendar_booking.sql).

- [x] **1.13 Categories**: `service_categories` (copied from the old free-text values), up/down buttons; the public page follows the order.
- [x] **1.14 Service setup**: `services.buffer_min` (blank = salon default), read by the availability engine.
- [x] **1.15 Price by stylist level**: `prices:update` (Owner and Manager; the `price_guard` trigger enforces it), `staff_levels`, `staff.level_id`, `service_level_prices` (price, optional duration). Booking and availability use the stylist's level; the public page shows "from".
- [x] **1.16 Add-ons**: `services.is_addon` and `service_addons`. "Extras" step on the public page and add-on rows in the desk form; each add-on is its own line, same stylist, right after its service.
- [x] **1.17 Bundles**: `bundles` and `bundle_services`. Booking one creates its lines, with the price split in proportion (`splitPrice`).
- [x] **1.18 Resources**: `resources` (room or equipment, quantity) and `service_resources`. Slots need a free unit; a trigger fills `booking_resources`, whose exclusion rule `resource_no_overlap` is the database guard.

## 4. Calendar and appointments

- [x] **1.19 Calendar views**
- [x] **1.25 Conflict prevention**: staff (`no_overlap`) and resources (`resource_no_overlap`).
- [x] **1.20 Create, edit, move**: click an empty slot to book; drag to move (also to another staff column), drag the bottom edge to resize, snapping to the slot interval. A clash puts the card back with a message. On touch, hold a booking for 0.4 s, then drag (1.11).
- [x] **1.21 Several services per visit**: up to 4 lines on the desk form and any number online, same or different staff, placed back to back.
- [x] **1.22 Recurring appointments**: every N weeks, for a count or until a date (at most 52), all created up front with clashes listed. Move or cancel "this one" or "this and following". Only the first visit is emailed.
- [x] **1.23 Walk-ins**: "Walk-in" on the calendar opens the form at the current time with "Next free stylist" (`rankStaff`). Selling without a booking is POS (§6).
- [x] **1.24 Blocked time**: `blocks` (one staff member or the whole salon; break, meeting or other), shown on the calendar and busy for availability.
- [x] **1.26 Appointment statuses**: Arrived → In service → Completed buttons; `appointments.arrived_at` is set by a trigger.
- [x] **1.27 Client alerts**: `customers.alerts` (allergy, VIP, late payer, or custom), edited on the client page, shown in the booking drawer, the new-booking form and as a dot on calendar cards.
- [~] **1.28 Cancellation and no-show policy**: the cancellation window, late-cancel fee and no-show fee are in Settings, the manage page enforces the window and both pages show the policy. Still open:
  - Add the fees to the client's balance (needs 1.53).
  - "Require a deposit after N no-shows" (needs 1.33).

## 5. Online booking

- [x] **1.29 Public booking page**
- [x] **1.30 Any available staff**
- [x] **1.31 Booking rules**
- [x] **1.32 Manage booking link**
- [ ] **1.33 Deposits** (L, needs 1.50):
  - Fixed or % per service, optionally for new clients only.
  - The public flow pays through a hosted checkout before the booking is confirmed.
  - The slot is held as `pending_payment` for N minutes, then released if unpaid.
  - At checkout the deposit becomes a payment on the sale. Refunds follow the policy (1.28).
- [x] **1.34 Embed and social links**: `/[slug]/embed` (no header, `frame-ancestors *`; the rest of the site is `'self'`), and Settings → Online booking has the link, the iframe snippet and the Instagram, Facebook and Google steps.

## 6. POS

All in [010_pos.sql](../db/migrations/010_pos.sql). The money maths is `src/lib/money.ts`, with its tests in `money.test.mjs`. Pages: `/app/checkout`, `/app/sales`, `/app/sales/[id]` and `/app/cash`. A sale is written once, at checkout, already priced and numbered. Any later money is a `payments` row: positive for a payment, negative for a refund.

- [x] **1.42 Checkout from appointment**: `sales:view`, `sales:create` and the D3 grants and policies. "Check out" in the booking drawer opens the cart with the visit's services, staff and prices; a trigger completes the visit. One sale per visit (`sales_appointment_once`). Changing a price needs `prices:update`, except raising a "from" price.
- [x] **1.43 Mixed cart**: services, products and gift cards. `gift_cards` holds a code and a balance; a card is sold as a line and redeemed as a payment method, and a trigger takes the amount off the card. Only retail products are offered, and a trigger takes each one out of retail stock (`sale_line_stock`).
- [~] **1.44 Discounts**: % or fixed amount, per line or on the bill, typed as "10%" or "5". `sales:discount` covers discounts up to `tenants.discount_limit_pct` (Settings → Tax & checkout). Above the limit needs `sales:discount-over-limit`; a trigger records the approver and writes `sale.discount_approved` to the audit log. Still open:
  - Approving with a manager's PIN at the till: with PIN switching on (1.80) the manager switches in with their PIN, checks the sale out and switches back. A one-off PIN prompt inside checkout isn't built.
- [x] **1.45 Tax calculation**: inclusive or exclusive, several rates, rounded per line, with a bill discount shared in proportion. Each line keeps a snapshot of its rate; `sales.tax_inclusive` keeps the salon's setting at the time of sale.
- [x] **1.46 Split payments**: any mix of cash, card, bank, gift card and other. Cash can be more than what's due: the change is shown, and only the amount due is recorded.
- [x] **1.47 Tips**: one amount, for one stylist or split equally between several.
- [x] **1.48 Refunds and voids**: `sales:refund`. Void reverses the whole sale and every payment, and only while the sale's day is open (`sale_day_open`: same salon date, and the drawer not closed since). Refund takes chosen lines and pays back what was paid beyond what's still owed; tips aren't refunded. A gift card sold on the sale can be taken back only if it's unused. Both are logged with their reason (`refunds_audit`). Refunded and voided products go back into retail stock (`sale_lines_restock`, `sales_void_restock`).
- [x] **1.49 Receipts**: one HTML renderer (`receiptHtml` in `email.ts`), shown on the sale page, printed at 80 mm from there, and emailed from there.
- [ ] **1.50 Payment gateway** (L):
  - Stripe plus one local gateway; decide which, e.g. PayHere for Sri Lanka.
  - Hosted checkout, with webhooks updating `payments` (`gateway_ref`).
  - Only gateway tokens are stored, never card data (1.81).
  - Write a shared interface only once the second gateway is being built.
- [x] **1.51 Invoices**: a gapless number per salon from `tenants.last_sale_number`, taken inside the sale's transaction. The invoice shows tax per rate and the salon's tax ID. Reprint from the sale page.
- [x] **1.52 Cash drawer and day close**: `cash:close`, `cash_sessions` (one open at a time) and `cash_movements`. On close, the DB stores the expected amount, so the variance is fixed. Each closed drawer lists its takings by payment method; this is the Z report for 1.77.
- [x] **1.53 Outstanding balances**: `sale_owed()` = lines not refunded + tips − payments. Part-paid sales need a customer. The balance shows on the client's profile and under Sales → Owed, and is paid off from the sale page. Fees join it with 1.28.

## 7. Staff

All in [011_staff_inventory.sql](../db/migrations/011_staff_inventory.sql). Staff clock in and request time off on `/app/me` ("My time").

- [x] **1.55 Working hours and rota**
- [x] **1.54 Staff profiles**: phone number (E.164) and level (1.15).
- [x] **1.56 Time off**: `staff_time_off.status` is pending, approved or rejected. Staff request their own (RLS allows only pending, only their own) and can withdraw it while it's pending; `staff:manage` approves or declines from the staff page, which lists every waiting request. Only approved time off blocks availability. The salon's email address gets each request. Each new request also reaches the bell of everyone with `staff:manage` (1.83).
- [x] **1.57 Commission setup**: `commission:manage` (Owner only by default). `commission_rules` holds one rule per staff member and target (a service, a product, a service category, or none for their default), as a percent or a fixed amount per item. A trigger works it out when the line is written at checkout, from the price after discounts and before tax, and stores it on `sale_lines.commission`: the item's rule wins, then its category's, then the default. Refunded lines and voided sales don't count in the report.
- [x] **1.58 Commission and tips report**: `/app/commission`, any date range, one staff member or everyone, with their lines; CSV export (`src/lib/csv.ts`, shared with the customer export).
- [x] **1.59 Attendance**: `attendance` (one open shift per staff member). Staff clock themselves in and out, only at the current time (`attendance_guard`), and see their hours on `/app/me`. `staff:manage` adds, fixes and deletes shifts on the staff page; each change is in the audit log.

## 8. Inventory

All in [011_staff_inventory.sql](../db/migrations/011_staff_inventory.sql). Pages: `/app/inventory` (products, low stock, suppliers) and `/app/inventory/[id]`.

- [x] **1.60 Product catalogue**: `inventory:manage` (Manager gets it). `products`: SKU and barcode (unique per salon), brand, cost, retail price, supplier, tax rate, use. The till and sales logins can read products; only `inventory:manage` writes them.
- [x] **1.61 Stock movements**: `stock_movements` is append-only (stock in, sale, refund, adjustment with a reason). A trigger moves stock on hand in the same transaction, and column grants stop anything else writing it. Opening stock is the first movement. Stock may go negative when more is sold than was counted in; it shows in red.
- [x] **1.62 Retail vs professional use**: a product is retail, professional or both, with `retail_stock` and `pro_stock`. Professional products are never offered at the till, and the sale trigger refuses them.
- [x] **1.63 Low-stock alerts**: `reorder_level` per product; low when retail + professional stock is at or below it. Low-stock list on the inventory page and a notice on the dashboard. Crossing the reorder level also notifies everyone with `inventory:manage` (1.83).
- [x] **1.64 Suppliers**: `suppliers` (name, contact, email, phone, notes), each listing the products it supplies.

## 9. Reminders and messaging (needs D5)

Email only for now: SMS and WhatsApp are a later stage. The email parts are in [012_messaging_clients.sql](../db/migrations/012_messaging_clients.sql), `src/lib/email.ts` (templates) and `src/app/api/cron/reminders/route.ts`.

- [~] **Text channels (decided, sending later)**: Settings → Text messages shows the choice as "Coming soon", view only (disabled fields, nothing saved yet). The columns are ready: `tenants.text_channels` is `[first choice, fallback]` (SMS and/or WhatsApp); the fallback goes out only when a delivery webhook reports the first wasn't delivered. `tenants.messaging_account` is `platform` (our paid service, billed through 1.06 plans and SMS credits) or `own` (the salon connects its own provider account). In the USA, SMS is the option: businesses can't send iMessages (Apple Messages for Business only works when the customer starts the chat), and an SMS shows in the iPhone Messages app. Still open:
  - Pick providers per country (they may differ), with WhatsApp templates approved by Meta, and delivery webhooks that update `messages` and trigger the fallback.
  - Enable the Settings form (a save action writing `text_channels` and `messaging_account`, `settings:update`).
  - Provider keys in Settings for `own` accounts; usage limits and billing for `platform`.
  - SMS wording in `message_templates` (channel `sms`).
- [~] **1.65 Booking confirmation** (M): email is done. Add SMS and WhatsApp with the provider, following the salon's channel settings. Booking messages don't depend on marketing consent (1.41).
- [x] **1.66 Automated reminders**: `tenants.reminder_hours` (up to 3, e.g. 24 and 2; Settings → Emails), one email per offset, tracked in `appointments.reminded_hours`, which a move clears. An offset is skipped when the visit was booked inside it. New bookings start as `booked`; the reminder links to the manage page, where "Confirm I'm coming" sets the whole visit to `confirmed`, and the desk can mark it Confirmed in the booking drawer. Reply buttons come with WhatsApp templates.
- [x] **1.67 Change notices**: done for email; add the new channels when 1.65 lands.
- [x] **1.68 Staff alerts**: what the customer books, cancels or moves also goes to each stylist on the visit with a `staff.email`, besides the salon's address. Online bookings also reach the bell of everyone with `bookings:view` (1.83).
- [x] **1.69 Message templates**: `message_templates` (event, channel, subject, body), email only for now, for the confirmation, reminder, booking-moved and cancelled emails. Placeholders `{name} {service} {time} {stylist} {salon} {link}`. No row = the default wording (`TEMPLATES` in `email.ts`). Settings → Emails edits them, with a preview of each, and resets to the default. The salon's text is plain text: everything is HTML-escaped. Tested in `email.test.mjs`.

## 10. Clients

All in [012_messaging_clients.sql](../db/migrations/012_messaging_clients.sql); RLS checks in `db/check-rls.mjs`.

- [x] **1.35 Client profiles**: birthday, gender, source ("how they found you"), tags and a photo. The photo is in the uploads bucket under `customers/<salon>/`, uploaded (up to 4 MB) and served by `/api/customer-photo` to whoever may see the customer. Erasure and merges delete it.
- [x] **1.36 Visit and purchase history**: the profile lists visits, sales, what they owe and the products they bought (refunded and voided ones left out).
- [x] **1.37 Notes and preferences**: preferred stylist (the default in the new-booking form), drink, sensitivities and allergies. Allergies set the "Allergy" alert (1.27), which shows the allergy text. The booking drawer shows them too.
- [x] **1.38 Formula records**: `client_formulas` (visit, staff, product, ratio, developer, processing time, notes). Shown on the profile and the latest three in the booking drawer. A stylist records one for their own visit from the drawer; `customers:update` records and deletes any.
- [x] **1.39 Client search and filters**: by tag, last-visit range and spend range, sorted by name, last visit, spend, visits or newest.
- [x] **1.40 Duplicate merge**: `merge_customers()` in one transaction (needs `customers:delete`): visits, sales, formulas and consent move to the profile kept, its blank fields are filled from the other, notes, alerts and tags are combined, the other profile is erased, and `customer.merged` goes to the audit log. The profile suggests likely duplicates (same name or email before the @), or takes a pasted profile link.
- [x] **1.41 Marketing consent**: `customer_consents`, one row per channel opted in to, with when, where (online booking or desk) and who. Checkboxes on the public booking form and the profile; unticking withdraws. Booking messages are sent with or without consent. Included in the customer CSV.

## 11. Reports

All on `/app/reports` (one filter bar: period and staff; one tab per report), with the queries in `src/app/app/reports/data.ts` and the read policies in [014_reports.sql](../db/migrations/014_reports.sql). `reports:view` covers bookings and clients (the dashboard, appointments and client reports) and reads every booking, visit and customer; `reports:sales` (Manager gets it) covers money (sales, staff, stock, tax, day end) and reads every sale, payment, drawer and stock movement. Sales count like the commission report: voided sales and refunded lines are left out, on the day of the sale.

- [x] **1.70 Owner dashboard**: sales this week before tax (from sale lines, `reports:sales`), bookings, occupancy, new clients and no-shows. Occupancy is booked hours ÷ the hours staff could work: their hours (or the salon's) inside opening hours, less closures, approved time off and blocked time (`OCCUPANCY`).
- [x] **1.71 Sales report**: by day, by service and product, by staff (before and with tax), and by payment method (money in and refunded, by the day it moved).
- [x] **1.72 Staff performance**: services, service and retail sales, commission (shown with `commission:manage`), tips, booked and available hours and occupancy, per staff member.
- [x] **1.73 Appointments report**: online vs desk (visits, services, cancellation and no-show rates, and all together), and services by status with each one's share.
- [x] **1.74 Client report**: new (first visit ever in the period) vs returning, and the top 20 clients by spend, then visits (by visits only without `reports:sales`).
- [x] **1.75 Stock report**: on hand now with value at cost, and stock in, sold, returned and adjusted per product in the period.
- [x] **1.76 Tax report**: before tax, tax and with tax per month and rate, from each line's rate when sold. A refund comes off the sale's own month, not the month it was given; add a refund-date view if a tax filing needs it.
- [x] **1.77 Day-end report**: takings per day by payment method, and each closed drawer: float, takings by method, cash in/out, expected, counted and variance (the Z report from 1.52).
- [x] **1.78 Export**: "Export CSV" downloads the tab on screen (`/app/reports/export`, each section a title row, a header row and its rows) through `csvResponse`, whose byte-order mark makes it open in Excel. "Print" prints only the report, which also saves it as PDF. Add real `.xlsx` or a PDF library only if someone asks.

## 12. Platform

- [x] **1.01 Multi-tenant architecture**
- [x] **1.02 Salon onboarding wizard**: `/signup` (name, salon, booking link, email, password; turned off in Admin → Settings) creates the salon on the platform's default plan, fees and trial and makes the user its Owner. `/app/setup` then walks through details → hours → services → staff → tax, and the dashboard shows the 1.82 checklist.
- [~] **1.03 Authentication** (M): 2FA is done: authenticator-app codes (TOTP) built in the app, because Neon Auth has no server-side two-factor plugin. Owners and platform admins must use it while Admin → Settings requires it; others can turn it on in Account and security. Each device asks once (30 days), 5 wrong codes lock it for 15 minutes, and a platform admin can reset it (Admin → Users). There are no recovery codes. Still open:
  - Phone OTP login: needs the SMS provider (§9).
- [~] **1.06 SaaS subscription billing** (L, needs 1.50): plans (Admin → Plans: fee, staff, bookings per month, SMS credits), a plan per salon and the default plan for signups are done. Staff and bookings-per-month limits are enforced by triggers (error `PL001`), and Settings → Plan & data shows usage. Still open:
  - Automatic monthly charging, invoices to salons, and upgrade/downgrade.
  - Failed payments retry, then the salon is moved to `paused`. The `failed_payment` notification kind is ready for it.
  - Count SMS credits once texts are sent.
- [x] **1.07 Super-admin console**: Admin → Plans and the salon page set the plan and feature flags (`data_import`, `pin_switching`, in `src/lib/plans.ts`). Admin → Usage shows bookings this month, staff and messages per salon against the plan. Support access: the owner grants 1-14 days in Settings → Plan & data, "Open as owner" works only during that time, and each visit is written to the salon's audit log as "Platform support".
- [x] **1.09 Data import**: Settings → Plan & data → Import. CSV for clients, services and products (Excel: save as CSV). Columns are matched by name and can be changed, with a preview, a dry run and per-row errors. Existing clients (email or phone), services (name) and products (name, SKU or barcode) are skipped, never overwritten. Up to 2,000 rows a time; logged as `data.imported`.
- [x] **1.10 Backups and data export**: the owner's "Download all data" in Settings → Plan & data is a zip with one CSV per table (encrypted fields decrypted; hashes, secrets and tokens left out), logged as `data.exported`. Backup confirmation is in §0.
- [x] **1.11 Responsive web app**: the calendar takes touch drag (hold, then drag) and the screens work at tablet widths. The 360 px QA is in §0.

## 13. Security, support, legal

- [x] **1.79 Session and device control**: Account and security lists each signed-in device with "Sign out" and "Sign out everywhere else". Settings → Security sets auto-logout after 5-720 idle minutes (all tabs share the timer).
- [x] **1.80 PIN switching at front desk**: turn it on in Settings → Security. Each member sets a 4-6 digit PIN (scrypt hash) in Account and security; "Switch user (PIN)" in the user menu lets them work as themselves on the shared login, with a banner and "Switch back". 5 wrong PINs lock it for 15 minutes.
- [x] **1.81 Encryption**: customer notes, allergies, sensitivities and formula notes are stored encrypted (`pgcrypto`, key from `DATA_KEY` set per connection by `withUser`). The audit log records "(encrypted)" for them. TOTP secrets are encrypted with the same key. Gateway tokens only, when 1.50 lands.
- [x] **1.82 In-app help**: Help centre and Contact support in the user menu (Admin → Settings: help URL and support email), and a "Getting started" checklist on the dashboard (8 steps, from the salon's own data; owners can hide it).
- [x] **1.83 Notifications centre**: a bell in the header, one `notifications` row per person (RLS: only your own). Sources: low stock, new online booking, time-off request (triggers); `failed_payment` waits for 1.06. Rows older than 90 days are deleted by the reminders cron. No personal data in the titles.
- [x] **1.84 Terms and privacy**: Settings → Booking rules has a booking-terms text, shown on the booking page with the policy. The booking page and embed say they set no cookies or tracking (true: no analytics, and the session cookie is only for staff), so no consent banner is needed. Legal review is in §0.

---

## Suggested order

1. §0 blockers, then put the current MVP in front of the first salons.
2. §1 schema decisions D1-D5 (migrations 006 onwards).
3. ~~§2 foundations, §3 services, §4 calendar, 1.34 embed~~ (done).
4. ~~§6 POS~~ (done except 1.50 gateway), ~~1.57-1.58 commission and §8 inventory~~ (done).
5. ~~§9 templates and reminders, §10 clients~~ (done; SMS and WhatsApp later); 1.33 deposits and the rest of 1.28.
6. ~~§11 reports~~ (done).
7. ~~§12 and §13 platform and security~~ (done except phone OTP and 1.06 charging, which wait for SMS and 1.50).

---

## Not done yet

The 7 features that are not started or only partly done, with what each is waiting for. The details are in each feature's own section.

| Feature | Status | What's left | Waiting for |
|---|---|---|---|
| **1.50 Payment gateway** (§6) | Not started | Stripe plus one local gateway, hosted checkout, webhooks updating `payments`, gateway tokens only | Choosing the gateways |
| **1.33 Deposits** (§5) | Not started | Deposit per service, paid before the booking is confirmed, slot held as `pending_payment`, refunds by the policy | 1.50 |
| **1.06 SaaS subscription billing** (§12) | Partial | Automatic monthly charging, invoices to salons, upgrade/downgrade, failed-payment retries then `paused`, counting SMS credits | 1.50 (SMS credits: the SMS provider) |
| **1.28 Cancellation and no-show policy** (§4) | Partial | Add late-cancel and no-show fees to the client's balance; require a deposit after N no-shows | Fees: nothing (1.53 is done); deposit rule: 1.33 |
| **1.03 Authentication** (§12) | Partial | Phone OTP login | The SMS provider (§9) |
| **1.65 Booking confirmation** (§9) | Partial | SMS and WhatsApp, following the salon's channel settings | The SMS and WhatsApp providers (§9) |
| **1.44 Discounts** (§6) | Partial | A one-off manager PIN prompt inside checkout (PIN switching covers it for now) | Nothing; build it if salons ask |

The text channels (§9) are also partly done: choose the providers, turn on the Settings form, and add provider keys and the SMS wording. 1.65, 1.03 and the SMS part of 1.06 depend on this.
