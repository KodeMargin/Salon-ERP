# Phase 1 (product) — To-Do

Source: [Feature list by phase.md](Feature%20list%20by%20phase.md), Phase 1, features 1.01–1.84. This list doesn't cover the reporting rows (R/O/S/A).
Status as of 2026-12-04, from comparing the feature list with the code on `feat/days-7-15`: **13 done, 31 partial, 40 not started.** §1 schema decisions and §2 foundations are done.

Legend: `[x]` done · `[~]` partly done (only the open work is listed) · `[ ]` not started.
Size is a rough guess: **S** = up to 1 day, **M** = 2–4 days, **L** = 1–2 weeks.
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
- [x] Make the `Promise.all` calls that share one `withUser` client run one after another (pg 9 will reject them). Done once in `transaction()` via `queued()` in `src/lib/db.ts`.

## 1. Schema decisions (settle before building)

Many features depend on these tables. Doing them first means live data only has to be migrated once. All of D1–D6 are in [006_schema_decisions.sql](../db/migrations/006_schema_decisions.sql).

- [x] **D1 Appointments with several lines**: `appointments` holds the customer, source, both notes, manage token, reminder time and `series_id` (recurrence, 1.22). Each `bookings` row is one service line with `appointment_id`, backfilled one-to-one with the booking's own id. `bookings.customer_id` stays (RLS reads it); a foreign key keeps it equal to the appointment's customer. Manage links still use the booking id. Unblocks 1.16, 1.17, 1.21, 1.22 and 1.42.
- [x] **D2 Statuses**: added `booked`, `arrived` and `in_service`. `no_overlap` and availability count every status except `cancelled` and `no_show`. Labels and colours are in `src/app/app/bookings/status.tsx`. New bookings are still created as `confirmed` until 1.66 uses `booked`. The `my-bookings:update` policy needed no change, because it doesn't check status. Unblocks 1.26 and 1.66.
- [x] **D3 Sales ledger**: `sales`, `sale_lines`, `payments` (a negative amount is a refund) and `tips`. They aren't granted to `app_user` yet: POS (1.42) adds the grants and policies together with the `sales:*` permissions. Reports keep using `bookings.price` until sales are recorded. Unblocks 1.42–1.53, 1.57–1.58 and 1.71–1.77.
- [x] **D4 Tax**: `tax_rates` (written with `settings:update`), `tenants.prices_include_tax` (default true, so adding a rate never raises a price) and `services.tax_rate_id`. Products get a rate in 1.60. Unblocks 1.45 and 1.76.
- [x] **D5 Messaging log**: the `messages` table, and `send(db, channel, salon, mail)` in `src/lib/email.ts` logs every send. Only email for now; SMS and WhatsApp come with §9. Erasing a customer blanks their address in the log. Unblocks 1.12 and 1.65–1.69.
- [x] **D6 Locations**: one location per salon in Phase 1. Phase 3 adds `location_id` to every table at once, so don't add it to single tables before then.

## 2. Foundations

All in [007_foundations.sql](../db/migrations/007_foundations.sql).

- [x] **1.04 Roles and permissions**: the model is built, and `audit:view` was added for 1.05. Each later permission is listed on the feature that needs it, so the role editor never shows a permission that does nothing yet. Add each one with the four-step checklist at the top of `src/lib/auth/permissions.ts`.
- [x] **1.05 Audit log**: a salon-level `audit_log` table (actor, action, entity, before/after `jsonb`). Only triggers write to it. It logs service price changes, cancelled, restored and deleted bookings, customer edits and erasures, and voided or refunded sales (once POS writes sales). Erasing a customer blanks their earlier entries. Shown at `/app/audit`, behind `audit:view` (Owner only by default). Discounts over the limit are logged by 1.44.
- [x] **1.08 Business settings**: Settings → Tax & receipts holds whether prices include tax, the tax rates, and the receipt template (header, footer, show logo, tax ID). Each service can be given a tax rate.
- [x] **1.12 Messaging layer**: built as D5, email only. SMS and WhatsApp are in §9.

## 3. Services

- [~] **1.13 Categories** (S): a `service_categories` table (name, sort order). Copy the existing free-text category values into it. Add up/down buttons for categories. The public page follows the same order.
- [~] **1.14 Service setup** (S): add `services.buffer_min`, where null means the salon default. The availability engine reads it.
- [ ] **1.15 Price by stylist level** (M):
  - Add `prices:update` and split price edits out of `services:manage`.
  - Tables: `staff_levels` (junior, senior, director…), `staff.level_id`, and `service_level_prices` (service, level, price, duration).
  - Price and duration are worked out per staff member, both when booking and in the availability engine.
  - The public page shows "from" when prices differ.
- [ ] **1.16 Add-ons** (M): `services.is_addon` and a `service_addons` table linking a main service to its add-ons. Add an "Add extras" step to the public and desk booking flows. Each add-on becomes another line (D1).
- [ ] **1.17 Bundles** (M): `bundles` (name, price) and `bundle_services` (in order). Booking a bundle creates several lines, with the bundle price split across them in proportion.
- [ ] **1.18 Resources** (L): `resources` (name, type, quantity) and `service_resources`.
  - A slot is only offered if a resource is free.
  - The database guard is an exclusion rule on `booking_resources`, the same idea as `no_overlap`.

## 4. Calendar and appointments

- [x] **1.19 Calendar views**
- [x] **1.25 Conflict prevention**: extend it to resources with 1.18.
- [~] **1.20 Create, edit, move** (M):
  - Clicking an empty slot opens a new booking for that staff member and time.
  - Dragging moves a booking; dragging its bottom edge resizes it. Both snap to the slot interval.
  - If the move clashes (`23P01`), put the booking back and show a message.
- [ ] **1.21 Several services per visit** (L, needs D1): the desk form and public flow take several services, one after another, with the same or different staff. The availability engine finds back-to-back slots.
- [ ] **1.22 Recurring appointments** (M, needs D1):
  - Repeat every N weeks, until a date or for a count (at most 52).
  - All occurrences are created up front, and any clashes are listed one by one.
  - Edit or cancel "this one" or "this and following".
- [~] **1.23 Walk-ins and quick sale** (S): a "Next free stylist" button that reuses `rankStaff`. Selling without a booking is covered by POS (§6).
- [~] **1.24 Blocked time** (S): a `blocks` table (one staff member or the whole salon, start/end, reason: break, meeting or other). Blocks show on the calendar and availability treats them as busy. Time off and closures already exist.
- [~] **1.26 Appointment statuses** (M, needs D2): buttons for Arrived → In service → Completed, recording the arrival time.
- [~] **1.27 Client alerts** (S): `customers.alerts text[]` (allergy, VIP, late payer, or custom). They show as a banner in the booking drawer and the new-booking form.
- [~] **1.28 Cancellation and no-show policy** (M):
  - Settings: cancellation window in hours, late-cancel fee, no-show fee, and "require a deposit after N no-shows".
  - The manage page enforces the window.
  - Until card on file (Phase 2, 2.04), a fee is added to the client's balance (1.53).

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
- [~] **1.34 Embed and social links** (S):
  - A `/[slug]/embed` layout that other sites can frame (`frame-ancestors`).
  - A copy-paste snippet and the Instagram, Facebook and Google links in Settings.

## 6. POS (all new; needs D3 and D4)

- [ ] **1.42 Checkout from appointment** (M): add `sales:create`, with the grants and policies on the D3 tables. A "Check out" button in the drawer opens a sale filled with the visit's services, staff and prices. Paying it marks the visit completed.
- [ ] **1.43 Mixed cart** (M): services, products (§8) and gift cards. Gift cards stay minimal (code and balance), redeemed as a payment method. Full gift cards come with 2.07.
- [ ] **1.44 Discounts** (M): % or fixed, per line or for the whole bill. Above the salon's limit, someone with `sales:discount-over-limit` must approve, entering their PIN (1.80). Add `sales:discount` and `sales:discount-over-limit`. Log each approval in `audit_log` (1.05), for example with a trigger on an `approved_by` column.
- [ ] **1.45 Tax calculation** (M): inclusive or exclusive, several rates, rounding per line. Add a `node --test` suite for the money maths, like `availability.test.mjs`.
- [ ] **1.46 Split payments** (S): cash, card, bank transfer, gift card and other; several methods on one bill. The wallet comes in Phase 2 (2.10).
- [ ] **1.47 Tips** (S): a tip at checkout, assigned to one staff member or split between several.
- [ ] **1.48 Refunds and voids** (M):
  - Void before the day is closed; refund after it.
  - Full or partial (chosen lines), with a reason and `sales:refund`.
  - Products go back into stock and the action is logged (1.05).
- [ ] **1.49 Receipts** (S): a printable page (80 mm print CSS) and email, with the salon's branding. WhatsApp comes after §9.
- [ ] **1.50 Payment gateway** (L):
  - Stripe plus one local gateway; decide which, e.g. PayHere for Sri Lanka.
  - Hosted checkout, with webhooks updating `payments`.
  - Only gateway tokens are stored, never card data (1.81).
  - Write a shared interface only once the second gateway is being built.
- [ ] **1.51 Invoices** (S): a gapless number per salon, using a counter row locked inside the transaction (a Postgres sequence leaves gaps). Tax details on the document; reprint.
- [ ] **1.52 Cash drawer and day close** (M): add `cash:close`. A `cash_sessions` table (opening float, cash in and out with reasons, counted amount at close, variance). The Z report is the same as 1.77.
- [ ] **1.53 Outstanding balances** (S): part-paid sales and fees add to the client's balance, shown on their profile. The balance can be paid later.

## 7. Staff

- [x] **1.55 Working hours and rota**
- [~] **1.54 Staff profiles** (S): add a phone number (E.164 format) and a level (1.15).
- [~] **1.56 Time off** (M): staff request their own time off as pending, approved or rejected. Only approved time off blocks the calendar. The owner is notified (1.83).
- [ ] **1.57 Commission setup** (M), behind `commission:manage`:
  - A rule per staff member, for each service category, service or product: a percentage or a flat amount, with a default rate per staff member.
  - Commission is worked out when a sale line is paid and stored on that line, so later rule changes don't alter past pay.
- [ ] **1.58 Commission and tips report** (S): per staff member, for any period, with export.
- [ ] **1.59 Attendance** (M): staff clock themselves in and out (`attendance` table) and see the hours worked. Owner edits are logged (1.05).

## 8. Inventory

- [ ] **1.60 Product catalogue** (M), behind `inventory:manage`: SKU, barcode, brand, cost, retail price, supplier, tax rate, and a retail or professional flag.
- [ ] **1.61 Stock movements** (M): a `stock_movements` ledger (stock in, sale, refund, adjustment with a reason). Stock on hand is updated in the same transaction as each movement.
- [ ] **1.62 Retail vs professional use** (S): separate stock on hand for each kind. Professional stock can't be sold at the POS.
- [ ] **1.63 Low-stock alerts** (S): a reorder level per product, a low-stock list, and an alert in the notifications centre (1.83).
- [ ] **1.64 Suppliers** (S): supplier contacts and the products each one supplies.

## 9. Reminders and messaging (needs D5)

- [ ] Choose SMS and WhatsApp providers by cost in your target countries. WhatsApp needs message templates approved by Meta. Delivery webhooks update `messages`.
- [~] **1.65 Booking confirmation** (M): add SMS and WhatsApp, respecting the client's consent (1.41) and the salon's channel settings.
- [~] **1.66 Automated reminders** (M, needs D2): offsets set per salon, e.g. 24 h and 2 h before. A confirm link changes the status from `booked` to `confirmed`. Reply buttons come with WhatsApp templates.
- [x] **1.67 Change notices**: done for email; add the new channels when 1.65 lands.
- [~] **1.68 Staff alerts** (S): also send to the assigned stylist (`staff.email`), not only the salon's email address, and to the notifications centre (1.83).
- [ ] **1.69 Message templates** (M):
  - A `message_templates` table (event, channel, subject, body), with placeholders `{name} {time} {stylist} {salon} {link}`.
  - The defaults are the current wording in `email.ts`.
  - A preview; placeholder values are HTML-escaped.

## 10. Clients

- [~] **1.35 Client profiles** (S): add birthday, gender, source, tags and a photo (upload to a Neon bucket; `/api/files` already exists).
- [~] **1.36 Visit and purchase history** (S, needs §6): add products and payments to the history.
- [~] **1.37 Notes and preferences** (S): preferred stylist, structured preferences (drinks, sensitivities) and an allergy flag that feeds 1.27.
- [ ] **1.38 Formula records** (M): a `client_formulas` table (visit, staff, product, ratio, developer, processing time, notes). Shown on the profile and in the booking drawer.
- [~] **1.39 Client search and filters** (S): filters by tag, last-visit range and spend range, plus sorting.
- [ ] **1.40 Duplicate merge** (M): pick the profile to keep. In one transaction, move bookings, sales, formulas and notes to it, then anonymise the other profile and log the merge (1.05).
- [ ] **1.41 Marketing consent** (S):
  - An opt-in for each channel, stored with when and where it was given.
  - A checkbox on the public booking form.
  - Booking messages are sent with or without consent.

## 11. Reports (money figures need §6)

Build these as one page: a filter bar (date range, staff) above report tabs, with one query per report.

- [~] **1.70 Owner dashboard** (S): add occupancy (booked hours ÷ available staff hours, reusing the availability inputs) and new clients. Take revenue from sales.
- [ ] **1.71 Sales report** (M), behind `reports:sales`: by day, service, product, staff and payment method.
- [ ] **1.72 Staff performance** (S): revenue, services, retail sold and commission for each staff member.
- [~] **1.73 Appointments report** (S): counts by status, no-show and cancellation rates, online vs desk.
- [~] **1.74 Client report** (S): new vs returning, and top clients.
- [ ] **1.75 Stock report** (S): stock on hand, stock value, movements.
- [ ] **1.76 Tax report** (S): tax collected per period, per rate.
- [ ] **1.77 Day-end report** (S): totals by payment method and cash variance (the Z report from 1.52).
- [~] **1.78 Export** (M):
  - CSV for every report, reusing the formula-injection guard in `customers/export`.
  - PDF from a print stylesheet first; add a PDF library only if that isn't good enough.
  - Excel: CSV with a byte-order mark opens in Excel. Add real `.xlsx` only if someone asks.

## 12. Platform

- [x] **1.01 Multi-tenant architecture**
- [~] **1.02 Salon onboarding wizard** (L): self-signup creates a salon, then walks through details → hours → services → staff → tax → currency. It ends on the onboarding checklist (1.82). Reuse the parsing in `scripts/create-tenant.ts`.
- [~] **1.03 Authentication** (M):
  - Phone OTP login (Neon Auth has a phone-number plugin).
  - 2FA (TOTP), required for owners and platform admins. Check that Neon Auth supports the two-factor plugin.
- [~] **1.06 SaaS subscription billing** (L, needs 1.50):
  - A `plans` table (price, and limits on staff, bookings per month and SMS credits) and a plan per salon, with the limits enforced.
  - Automatic monthly charging, invoices to salons, and upgrade/downgrade.
  - Failed payments retry, then the salon is moved to `paused`.
- [~] **1.07 Super-admin console** (M):
  - Plans and feature flags per salon.
  - A usage view: bookings, messages and staff per salon.
  - Support access that the salon consents to: the owner grants time-limited access, impersonation checks that grant, and every visit is logged.
- [ ] **1.09 Data import** (L): CSV/Excel files for clients, services and products. Column mapping, a preview, a dry run, and duplicate checks by email and phone.
- [~] **1.10 Backups and data export** (M): owners can download a full export (a zip with one CSV per table). Confirm the backups (§0).
- [~] **1.11 Responsive web app** (M): a tablet layout for the calendar and POS at the front desk. Run the 360 px QA (§0).

## 13. Security, support, legal

- [~] **1.79 Session and device control** (S): auto-logout after a time set by the salon, and an "Active sessions" page with log-out buttons (Better Auth `listSessions` / `revokeSession`).
- [ ] **1.80 PIN switching at front desk** (M):
  - Each member sets a 4–6 digit PIN, stored hashed.
  - In shared-device mode, a PIN switches who is acting at the till.
  - Lock out after N wrong tries.
- [~] **1.81 Encryption** (M): HTTPS and hashed tokens are done. Encrypt sensitive fields at rest (allergy flags, notes, formulas) with `pgcrypto` or an app key. Store gateway tokens only (1.50).
- [ ] **1.82 In-app help** (M): help centre links, an onboarding checklist, and a contact-support link (`platform_settings.support_email`).
- [ ] **1.83 Notifications centre** (M):
  - A `notifications` table (salon, user or role, kind, payload, `read_at`) and a bell in the app shell.
  - Sources: low stock, failed payment, new booking, time-off request.
- [~] **1.84 Terms and privacy** (S): a booking-terms text per salon, shown when booking (with the 1.28 policy), and a cookie notice on the booking page. Then the legal review (§0).

---

## Suggested order

1. §0 blockers, then put the current MVP in front of the first salons.
2. §1 schema decisions D1–D5 (migrations 006 onwards).
3. §2 foundations; §3 1.13 and 1.14; the quick wins in §4: 1.24, 1.26 and 1.27.
4. §6 POS with 1.50 gateway, then 1.57–1.58 commission and §8 inventory.
5. §9 messaging channels and templates; 1.33 deposits and 1.28 policy.
6. §11 reports, §10 clients, the rest of §3 and §4 (1.15–1.18, 1.21, 1.22).
7. §12 and §13 platform and security. Move 1.03 2FA earlier if you sell to larger salons.
