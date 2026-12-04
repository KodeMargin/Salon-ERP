# Aura Salon — Implementation To-Do

Source: [aura-salon-mvp-spec.md](aura-salon-mvp-spec.md). **Supabase is replaced by Neon** throughout.
Stack: Next.js 16.4 (App Router, `cacheComponents` on) · Neon Postgres · Neon Auth · Neon object storage · Vercel · Resend.

> Before writing Next.js code, read the matching guide in `node_modules/next/dist/docs/` (this version has breaking changes, e.g. `proxy.ts` replaces `middleware.ts`).

---

## 0. Supabase → Neon mapping (read first)

| Spec says (Supabase) | Use instead (Neon) | Notes |
|---|---|---|
| Supabase Postgres | Neon Postgres (project `bold-mode-56117531`) | `btree_gist`, `pgcrypto` are available ✔ |
| Supabase Auth (`auth.users`, `auth.uid()`) | **Neon Auth** (managed Better Auth), already wired in `src/lib/auth/server.ts` | Users live in `neon_auth."user"` (id is `uuid`). Get the user with `auth.getSession()` |
| `platform_admins` table | `neon_auth."user".role = 'admin'` (Better Auth admin plugin, already in schema) | Drop the table from the schema |
| Impersonation (FR-05) | Better Auth admin plugin `impersonateUser` (`session.impersonatedBy` exists) | Built in, no custom code |
| Password reset (FR-09) | Neon Auth email & password + configure its email provider (SMTP through Resend) | Otherwise reset emails come from a default sender |
| RLS with `auth.uid()` | RLS with a session variable: `current_setting('app.user_id', true)::uuid` and a non-owner `app_user` role | See §2. The table owner bypasses RLS, so you have to `SET LOCAL ROLE` |
| Service-role key (public pages) | Default pooled `DATABASE_URL` connection (owner role), always filtered by `tenant_id` | Only on the server, never `NEXT_PUBLIC_` |
| Supabase Storage (logo, staff photo) | Neon bucket (`neon.ts` → `buckets`) with `public_read` | Or just a URL field in v1 (the spec only stores `logo_url`) |
| `pg_cron` | **Vercel Schedules** → `/api/cron/reminders` | `pg_cron` exists on Neon but needs a compute that never suspends |
| Supabase daily backups (NFR-08) | Neon point-in-time restore window + snapshot schedule | Check the restore window for your plan |
| Supabase migrations / CLI | `db/migrations/NNN_*.sql` + the existing `db/migrate.mjs` (unpooled URL) | Add a `schema_migrations` table that records which files ran |
| Preview DBs | Neon branches (`neon.ts` already sets a 7-day TTL on new branches) | One branch per PR/preview |

---

## 1. Spec gaps and decisions (settle these before Day 2)

All settled on 2026-12-03. Each item is built on the day shown.

- [x] **Slug vs. reserved routes** *(Day 2)*: static routes win over `[slug]` in Next.js, so a tenant slugged `login` would have an unreachable booking page. Reserved list: `app, admin, login, invite, api, privacy, terms, reset-password, _next, favicon.ico, robots.txt, sitemap.xml`. Check it in the create-tenant script and in a DB `check`.
- [x] **Cross-tenant foreign keys** *(Day 2)*: `bookings.staff_id` / `service_id` / `customer_id` can point at another tenant's rows. Add `unique (tenant_id, id)` on parent tables and composite FKs `(tenant_id, staff_id) → staff(tenant_id, id)` and the same for the others. The same goes for `staff_services` and `staff_hours`.
- [x] **Buffer isn't enforced by the DB** *(Day 7/9)*: **decided (a)**, buffer is app-only. Two bookings racing at the same moment could break the buffer but can never overlap.
- [x] **Phone numbers: always international (E.164), worldwide** *(Day 2 + Day 9)*:
  - Store only E.164 (`+94771234567`), never national formats like `0771234567`. Use `toE164()` / `formatPhone()` from `src/lib/country.ts` (`libphonenumber-js`).
  - Phone inputs: a country select (flag + calling code) plus the number; `toE164(number, country)` turns it into E.164, or rejects it.
  - DB: `check (phone ~ '^\+[1-9][0-9]{6,14}$')` on every phone column, plus a partial unique index on `customers (tenant_id, phone)`.
  - Customer matching: email first, then E.164 phone.
  - Country data (`countries` in `src/lib/country.ts`): name via `Intl.DisplayNames`, calling code, emoji flag, default currency (`country-to-currency`). Use the default currency to prefill the tenant's currency.
  - No city list: the address stays a free-text field (worldwide city datasets are 17 MB and still incomplete).
- [x] **GDPR delete (FR-47)** *(Day 2 column + Day 13)*: `bookings.customer_id` is `not null`, so anonymise the customer instead of deleting it: name becomes `'Deleted customer'`, email/phone/notes are set to `null`, and `anonymised_at` is set. Also clear `bookings.customer_note`.
- [x] **Reminder window** *(Day 14)*: the `now()+23h45..24h15` window misses bookings whenever a cron run is skipped. Instead use `start_at between now() and now()+24h and reminder_sent_at is null and created_at < start_at - interval '24 hours'`. Claim the rows with `UPDATE … SET reminder_sent_at = now() … RETURNING` so they can't be sent twice.
- [x] **"Any available" race** *(Day 9)*: if the insert for the auto-picked staff member fails with `23P01`, retry with the next candidate before you show "slot taken".
- [x] **Staff invites** *(Day 2 + Day 3)*: keep your own `invites` table (hashed token, tenant, email, staff_id, expires_at). Neon Auth's organization plugin exists, but it would mean mapping tenants to orgs. Skip it.
- [x] **Rate limiting (FR-36)** *(Day 9)*: use a Vercel Firewall rate-limit rule on the booking POST path, plus a honeypot field. Fall back to a small Postgres counter table only if the Firewall isn't enough (check the Vercel plan's rate-limit rules on Day 9).
- [x] **Old Aura demo UI**: the old Vite app lives in `../Demo`, and the Next app now has its own repo (`KodeMargin/Salon-ERP`).

---

## 2. To-do by day

### Day 1 — Repo & infra
- [x] Remove scaffold demos you don't need: `notes` table, `/api/notes*`, `/api/ai`, `/api/hello`, `hello.ts`, `src/lib/realtime.ts`, `aiGateway`/`functions`/`realtime` in `neon.ts`, and the matching parts of `scripts/smoke.mjs`. (Neon `hello` function deleted too; `/api/files` kept as the storage demo.)
- [x] Keep: `src/lib/db.ts` (pg pool), `src/lib/auth/server.ts`, `/api/auth/[...path]`.
- [x] Add dependencies: `@date-fns/tz` + `date-fns` (time zones), `zod` (input validation at trust boundaries), `resend`.
- [x] shadcn/ui: add the components you need (`button` exists). Bring back the Aura demo styling from git. (Palette + Cormorant/Inter in `globals.css`; old app lives in `../Demo`.)
- [x] Link the Vercel project, connect Neon env vars (`vercel env pull`), deploy an empty app. (Repo `KodeMargin/Salon-ERP`, Vercel `kode-margin/salon-erp`, prod `salon-erp-nine.vercel.app`. Env vars were copied by hand from `.env.local`.)
- [ ] Set up a Neon branch for preview deployments (one branch per preview): **open**, needs the Neon ↔ Vercel integration's "branch per preview" setting in the dashboards.

### Day 2 — Schema, RLS, migrations
- [x] Turn `db/migrate.mjs` into a numbered-migrations runner (`schema_migrations` table, one transaction per file). `db/schema.sql` removed.
- [x] `001_schema.sql`: the §5 schema with these changes:
  - [x] `references auth.users(id)` → `references neon_auth."user"(id) on delete cascade` (uuid)
  - [x] drop `platform_admins`
  - [x] composite tenant FKs (see §1). `tenant_members.staff_id` uses `on delete set null (staff_id)` so the PK's `tenant_id` survives.
  - [x] `invites` table (with `role`, so the Day 14 owner invite fits too)
  - [x] `customers (tenant_id, phone)` partial unique index + E.164 check on `tenants.phone` / `customers.phone`
  - [x] slug check that also rejects reserved words
  - [x] keep the `no_overlap` exclusion constraint exactly as written
- [x] `002_rls.sql`:
  - [x] `create role app_user nologin;` grant it select/insert/update/delete on the business tables (explicit list, no default privileges, so a new table fails closed); grant `app_user` to the owner role
  - [x] `is_member(t)` / `is_owner(t)` / `my_staff_id(t)` use `current_app_user()` = `nullif(current_setting('app.user_id', true), '')::uuid` (the setting reverts to `''`, not null, after a transaction)
  - [x] `enable row level security` + policies on **every** business table (read: member, write: owner, bookings: owner all + staff select own + staff update own). `invites`: owner only. `tenants`: no insert/delete for `app_user` (admin path only). Staff update isn't limited to the `status` column (app-only, see the `ponytail:` note).
- [x] `src/lib/db.ts`: add `withUser(userId, fn)`. One transaction; `set_config('role', 'app_user', true)` + `set_config('app.user_id', $1, true)` in a single query; runs `fn(client)`; commits. Every `/app` query goes through it. Checked over the pooled connection: settings are gone after commit.
- [x] Public pages and cron use `pool` directly (bypasses RLS), and **always** filter with `where tenant_id = $1`. (Comment on `pool` in `db.ts`.)
- [x] Skeleton for `scripts/create-tenant.ts` (reads JSON, zod-validates, normalises phone to E.164, inserts the tenant). `npm run create-tenant -- file.json`. Reserved slugs are rejected by the DB check.
- [x] Check: `npm run db:check` (`db/check-rls.mjs`, rolled back, leaves no data): A sees 0 rows of B, can't write to B, staff sees/updates only own bookings, non-member sees nothing, cross-tenant FK / overlap / reserved slug / non-E.164 phone all rejected. Passes on `dev`.
- [x] Run on production: `neon snapshots create --branch production --name pre-001` → `npm run db:migrate:prod`. `db:check` passes on production too.

### Day 3 — Auth & tenant context
- [x] `/login`, `/reset-password` pages: server actions calling `auth.signIn.email` / `requestPasswordReset` / `resetPassword` (no Better Auth UI). Shared `ActionForm` in `src/components/action-form.tsx`.
- [ ] Neon Auth config:
  - [x] email & password on (both branches), localhost allowed, `https://salon-erp-nine.vercel.app` trusted on production
  - [ ] email provider → Resend SMTP (`smtp.resend.com:465`, user `resend`, password = API key) once `kodemargin.com` is verified (Day 10). Until then reset emails come from Neon's shared sender.
- [x] `/invite/[token]`: hashed-token lookup → sign up (or sign in if the account exists) → one statement marks the invite used and upserts `tenant_members` (an existing owner stays owner) → `/app`. Works for owner invites too.
- [x] `/app` layout: session read inside `<Suspense>` (Cache Components), first membership wins (`ponytail:` note).
- [x] `getTenantContext()` in `src/lib/auth/server.ts` (React `cache`, reads membership through `withUser`) → `{ user, tenant, role, staffId }`. No membership → `/login?error=no-salon`.
- [x] Route guards: `src/proxy.ts` (matcher `/app`, `/admin`) redirects signed-out users; `requireOwner()` / `requireAdmin()` (404 for non-admins) do the real check.
- Gotchas: server-side auth errors are normalised (`invalid_credentials`; "user exists" becomes `validation_failed`/422, so match the message). Pages that read the DB before any request API need `await connection()` or Cache Components tries to prerender them.

### Day 4 — Settings (FR-12–15, FR-16 S)
- [x] `/app/settings` (owner only, "Settings" link in the header) tabs: profile (name, logo, colour, address, phone, email, Instagram, about), timezone (IANA select from `Intl.supportedValuesOf('timeZone')`, plus the current value if it's an alias), currency (`Intl.supportedValuesOf('currency')`).
- [x] Business hours editor per weekday (0 = Sunday, shown Monday first), with closed days. One range per day (`ponytail:` note); saved as delete + insert in one transaction.
- [x] Booking rules: slot interval (5–60 min select), min notice (minutes), max advance days (1–365), buffer (0–240 min).
- [x] Closures list (date + reason) with add/remove (S).
- [x] Logo: **decided** https URL field for v1 (https only, since it ends up in `<img src>`). Upload can come later.
- [x] Server actions in `src/app/app/settings/actions.ts`: `requireOwner()` → zod → `withUser` → `refresh()`. Phone goes through `toE164` (country select + number). Instagram is stored as a bare handle (`@`/URL stripped).
- [x] `ActionForm` now dispatches by hand in `onSubmit`, so a validation error no longer wipes the form. It also shows an `ok` message.
- Checked: SQL run on `dev` as `app_user` with throwaway fixtures (rolled back), staff can't update `tenants`, `next build` passes. **Not yet clicked through in a browser**: dev has no tenant yet (the Day 14 create-tenant script creates one).

### Day 5 — Services (FR-18–20)
- [x] `/app/services` CRUD (owner only, "Services" link in the header): name, category (free text + `<datalist>` of existing ones), duration (5–720 min), price (string → `numeric`, max 2 decimals), description, bookable, `price_from` (S). Each row is a native `<details>` with its edit form; add form at the bottom.
- [x] Delete is refused with a friendly message when the service has bookings (`23503`, FK has no cascade): untick "Bookable" instead.
- [x] Sort order: ↑/↓ buttons swap with the neighbour **within the category**, then renumber that category 0..n (handles the default-0 ties). Categories sort alphabetically, uncategorised last (`ponytail:` note).
- [x] `formatPrice(amount, currency, from)` / `formatDuration(min)` in `src/lib/format.ts` (fixed `en` locale, `stripIfInteger`: `$25`, `from $12.50`, `LKR 1,500`). Reuse on the public page (Day 8).
- Checked: insert / move / delete SQL run on `dev` as `app_user` (rolled back): sort numbering, staff can read but not write, delete with a booking → `23503`. `next build` passes. **Not yet clicked through in a browser** (dev still has no tenant).

### Day 6 — Staff (FR-22–25)
- [x] `/app/staff` list (↑/↓ sort, service count, "has a login", add with name + email → redirects to the detail page) + `/app/staff/[id]` tabs. Profile: name, photo (https URL, like the logo), bio, email, active. Delete is refused with `23503` when the staff member has bookings (untick "Active" instead).
- [x] Service assignment (checkbox list → `staff_services`, delete + insert). The composite FK rejects another salon's service.
- [x] Weekly hours: a "works" checkbox + **two** ranges per day (second one optional, for split shifts; `ponytail:` note). Validated: end > start, no overlap. A staff member with no hours yet is prefilled from the business hours.
- [x] Time off: from date (+ optional time) → to date (blank = same day) (+ optional time). Blank times = whole days (`00:00` → `24:00`). Postgres converts to UTC with `'…'::timestamp at time zone tenants.timezone` (DST-aware, no JS date code). The list shows upcoming entries in salon time.
- [x] "Invite to log in": replaces any open invite for that staff member with a new one (7 days, sha256-hashed token) and **shows the link** for the owner to send. Emailing it waits for the Resend domain (Day 10).
- Shared zod helpers moved to `src/lib/validation.ts`; `formatDate` / `WEEK` moved to `src/lib/format.ts`.
- Checked: every Day 6 statement run on `dev` as `app_user` (rolled back). That covers sort numbering, the split shift, time off on the Chicago DST day (25 h), invite replacement, the cross-tenant service (23503), staff can read but not write, owner B deletes 0 rows, and delete with a booking (23503). `next build` passes. **Not yet clicked through in a browser** (dev still has no tenant).

### Day 7 — Availability engine (§6) ⚠ hardest part
- [x] `src/lib/availability.ts`: pure `getSlots(input)` → `{ start, staffIds[] }[]`, plus `rankStaff()` for "any" and `localToUtc` / `localDate` / `addDays`. No `@/` imports, so tests and scripts load it with plain node.
- [x] DB loader `loadAvailability(db, tenant, serviceId, staffId|null, date, excludeBookingId?)` in `src/lib/booking.ts`: one query per table, bookings and time off for the day ±1. Staff with no saved hours work the business hours (matches what the staff page shows them).
- [x] Local → UTC per date with `TZDate`. Slots sit on the interval grid of each working window, so they read 10:00, 10:15… even after an odd-length booking.
- [x] Steps as specced; max advance counted from today in salon tz.
- [x] "Any": union of staff; booking goes to the fewest-bookings-that-day staff member, ties in display order.
- [x] `src/lib/availability.test.mjs` (14 tests): DST spring forward (incl. a window across 02:00) and fall back, split shift, edge-touching booking, buffer, off-grid booking end, partial time off, min notice, closure, past day, max-advance edge, "any".
- [x] NFR-05: 10 staff, busy day, 5-min grid: ~1 ms.

### Day 8 — Public booking page (FR-27–29)
- [x] `/[slug]`: 404 for unknown slugs, "temporarily unavailable" for `paused`/`cancelled`. The layout sets the brand colour as `--primary` (text colour picked for contrast), logo, footer with privacy/terms. Lists only active services that an active staff member can do.
- [x] `/[slug]/book` stepper, all state in search params: staff (or "Any") → 14-day strip + `<input type="date">` → slots → details. Works without JS.
- [x] No slots route handler needed: slots are computed in the page render (dynamic, inside the layout's Suspense).
- [x] Mobile-first layout (single column, `max-w-xl`). **Not yet checked in a real browser at 360 px** (see Day 15).

### Day 9 — Booking submit (FR-30–31, FR-36, FR-44)
- [x] Form: name, email, phone (country + number → E.164), note, honeypot `website`. zod.
- [x] `book()` in `src/app/[slug]/book/actions.ts`: one transaction recomputes the exact slot → `findOrCreateCustomer` (email, then phone; `on conflict do nothing` + reselect for races) → `insertBooking` with price snapshot and hashed 32-byte token.
- [x] `23P01` → next "any" candidate (savepoint per try) → else "This slot was just taken — please pick another." A failed booking rolls back the new customer too.
- [x] Confirmation = the manage page with a "You're booked!" banner.
- [ ] Vercel Firewall rate-limit rule on the booking POST: **not done**, it changes production traffic handling. Rule to add: rate limit, path matches `/*/book`, method POST, e.g. 10 requests / 60 s per IP. Check the plan's rate-limit support first.
- Checked: 3 parallel submits for one "any" slot with 2 stylists → 2 bookings on different stylists, 1 friendly error. Honeypot rejects.

### Day 10 — Emails & manage page (FR-32–33, FR-54–57, FR-34 S)
- [ ] Resend: verify `kodemargin.com` (SPF, DKIM, DMARC), then set `RESEND_API_KEY` in Vercel. **Until then every email is skipped and logged** (`[email] RESEND_API_KEY not set…`).
- [x] `src/lib/email.ts`: confirmation (+ .ics attachment), owner new / cancelled / moved (to `tenants.email`), customer rescheduled / cancelled, reminder, owner + staff invites. All user text HTML-escaped. From `"{Salon}" <bookings@kodemargin.com>`, reply-to the salon email. Links use `appUrl()` (env), never the request's Origin header.
- [x] `.ics`: attachment + `/[slug]/booking/[id]/ics?t=` download.
- [x] `/[slug]/booking/[id]?t=`: constant-time token check; view, cancel, reschedule (same service + staff, own booking excluded from the clash check), both blocked inside min notice. Token rotates on reschedule; old links show "no longer valid".
- [x] Emails go out in `after()`, post-commit; failures are logged only.
- [x] Staff invite now emails the link (and still shows it).

### Day 11 — Calendar (FR-37, FR-41)
- [x] `/app/calendar?view=day|week&date=`: day view = a column per staff member on a CSS grid (axis = opening hours, stretched to fit bookings); week view = 7 day columns. Salon tz throughout.
- [x] Drawer = server-rendered `<aside>` opened by `?booking=id` (`src/app/app/bookings/panel.tsx`), shared with the bookings list: customer, service, notes, status buttons.
- [x] Staff see only their column (RLS + UI filter); staff can mark completed / no-show, only owners cancel.

### Day 12 — Bookings management (FR-38–40, FR-42, FR-43 S)
- [x] `/app/bookings` with from / to / staff / status filters in the URL (500-row cap).
- [x] `/app/bookings/new` manual booking: owner check ignores min notice, max advance and the slot grid (walk-ins, odd times) but warns on hours / time off / bookings + buffer / closures / unassigned service; "Book anyway" overrides; a real overlap is still refused by `23P01`. Confirmation email if an email is given.
- [x] Reschedule (date, time, staff) and cancel from the drawer → customer email with a fresh manage link.
- [x] Internal notes.
- [x] Staff status updates limited to their own bookings by RLS.

### Day 13 — Customers & dashboard (FR-45–47, FR-50–51, FR-48/52 S)
- [x] `/app/customers?q=` (name / email `ilike`, phone by digits with the trunk 0 dropped). Anonymised customers are hidden.
- [x] `/app/customers/[id]`: visits, total spent, no-shows, notes, history linking into the calendar.
- [x] GDPR anonymise with a required "I understand" checkbox. Also clears `internal_note` and `manage_token_hash` on their bookings (free text may hold PII; old links die), beyond the §1 decision.
- [x] `/app/customers/export` CSV (UTF-8 BOM, formula-injection guard that leaves E.164 phones alone). Built in memory, `ponytail:` note.
- [x] `/app` dashboard: today, this week (Mon–Sun) count / completed revenue / no-shows, top 5 services over 30 days. Same queries for staff, scoped by RLS.

### Day 14 — Cron, admin, onboarding script, legal (FR-03–05, FR-56, §9)
- [x] `/api/cron/reminders` + `schedules.reminders` (every 15 min, path target, `GET`) in `vercel.json`. Constant-time `CRON_SECRET` check, fails closed when unset. Claims with `UPDATE … RETURNING`; a fresh manage token per reminder (only the hash is stored; the email says older links stop working). `ponytail:` note on moving to a private `function` target.
- [ ] **Set `CRON_SECRET` in Vercel production env**, or every run gets 401.
- [x] `/admin/tenants`: list (owners, bookings), create (+ owner invite email), status select, "Log in as owner" via `auth.admin.impersonateUser`; `/app` shows a banner with "Stop impersonating". `/admin` redirects there.
- [ ] Make yourself admin, once per branch: `npm run create-admin -- <you> "Name"` (dev) / `node --env-file=.env.prod scripts/create-admin.ts <you> "Name"` (prod). It signs up through Neon Auth (the Console's "Create user" fails) and sets `role = 'admin'`. Then sign out and in again (the session cookie caches the role ~5 min). **Blocked on dev:** dev Neon Auth answers 404 "Project config not found"; re-enable Auth on the dev branch first and update `NEON_AUTH_*` in `.env.local` if they change.
- [x] `scripts/create-tenant.ts` finished: hours like `"tue-sat"`, `"fri-mon"`, `"mon,wed"`, split shifts `"09:00-13:00,14:00-18:00"`; services; staff by service name; ~10 demo bookings placed by `getSlots` (demo customers have no email/phone, reminder pre-marked, so nothing is ever sent); owner invite. One transaction. Example: `scripts/example-tenant.json`; `parseHours` tested in `scripts/create-tenant.test.mjs`.
- [x] `/privacy` and `/terms` (static, Twemoji credit). **Have them reviewed** before real customers rely on them.

### Day 15 — QA & launch
- [ ] Mobile QA at 360 px; Lighthouse mobile ≥ 85 on `/[slug]`: needs a browser run.
- [~] DST: engine tests cover both Chicago transitions; an end-to-end booking on a DST date is still to click through.
- [x] Two-tenant isolation: `npm run db:check` passes on dev.
- [x] Double-booking: parallel submits verified end to end against `next start` on dev (see Day 9).
- [ ] Email deliverability: blocked on the Resend domain (Day 10).
- [ ] Production: set `CRON_SECRET`, `RESEND_API_KEY` (and `APP_URL` if the domain differs), confirm the restore window / snapshot schedule, deploy. No new migration: Days 7–15 use the existing schema.
- [ ] Create 2 preview tenants from real leads (`npm run create-tenant`).
- Dev branch fixture: **gone** (checked 2026-12-03: the dev DB has no tenants and no users). Recreate with `npm run create-tenant -- scripts/example-tenant.json` once dev auth works.
- Known debt: several pages run `Promise.all` over one `withUser` client; pg 8 queues these but warns, and pg 9 will reject them. Make them sequential before upgrading pg.

**Every day:** 30–60 min of outreach.

---

## 3. Definition of Done (from spec §13, Neon edition)

- [ ] All **M** requirements built and tested by hand on mobile + desktop
- [ ] Availability engine tests pass (`node --test`), including DST
- [ ] Two tenants created; neither can see the other's data (RLS via `app_user` role)
- [ ] A double-booking attempt returns the friendly error (`23P01`)
- [ ] Confirmation, owner alert, reminder and cancel emails arrive (not in spam)
- [ ] A preview tenant can be created from JSON in < 30 min
- [ ] Privacy and terms pages live
- [ ] Deployed on Vercel with the Neon production branch and backups (PITR / snapshots) set up

## 4. Deferred (spec §11), don't build

SMS/WhatsApp, deposits, Google Calendar sync, cancellation-policy enforcement, review emails, embed widget, POS, payroll, loyalty, marketing, multi-branch, custom domains, mobile app, magic link (FR-10), staff price overrides (FR-26), realtime calendar updates.
