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
- [ ] Set up a Neon branch for preview deployments (one branch per preview).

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
- [ ] `src/lib/availability.ts`: a **pure** function `getSlots({ tenant, service, staff[], businessHours, staffHours, timeOff, bookings, closures, date, now })` that returns `{ startUtc, staffIds[] }[]`.
- [ ] Keep the DB loader separate (`loadAvailabilityInput(tenantId, serviceId, staffId|'any', date)`). Load in one round trip per table for the day ±1 (for tz edges).
- [ ] Turn local times into UTC per date with `TZDate` (`@date-fns/tz`). Never use the server's local time.
- [ ] Steps: staff_hours ∩ business_hours → subtract time off → subtract bookings ± buffer → walk the windows by interval → apply min-notice / max-advance cut-offs (max-advance counted from "today" in salon tz).
- [ ] "Any": union of all staff; at booking time assign the staff member with the fewest bookings that day.
- [ ] Tests with `node --test` (built in, Node 24 runs TS directly): DST spring-forward and fall-back days, split shift, booking touching a window edge, buffer, partial time-off overlap, "any" assignment, min-notice cut-off, closure day, max-advance edge.
- [ ] Check NFR-05: 10 staff, one day, under 500 ms (log the timing once).

### Day 8 — Public booking page (FR-27–29)
- [ ] `/[slug]` page: resolve the tenant by slug (404 if not found; "temporarily unavailable" if `paused`/`cancelled`), header with logo and brand colour (CSS variable), services grouped by category.
- [ ] `/[slug]/book` stepper (state kept in the URL search params): staff (or "Any") → date (`<input type="date">` or a 14-day strip) → slots → details → confirm.
- [ ] Slots route handler / server action. It must not be cached (check the `cacheComponents` docs for dynamic data).
- [ ] Mobile-first at 360 px.

### Day 9 — Booking submit (FR-30–31, FR-36, FR-44)
- [ ] Form: name, phone, email, note, plus a honeypot field. zod validation.
- [ ] Server: recompute that exact slot → find or create the customer (email first, then normalised phone) → insert the booking with a price snapshot and `manage_token_hash = sha256(token)` where `token = randomBytes(32)`.
- [ ] Catch `23P01` → "This slot was just taken — please pick another." Retry with the next staff member when the choice was "any".
- [ ] Confirmation screen.
- [ ] Vercel Firewall rate-limit rule on the booking POST.

### Day 10 — Emails & manage page (FR-32–33, FR-54–57, FR-34 S)
- [ ] Resend: verify the `kodemargin.com` sending domain (SPF, DKIM, DMARC). From `"{Salon} <bookings@kodemargin.com>"`, reply-to set to the salon email.
- [ ] Templates (plain HTML strings are enough): customer confirmation, owner new booking, owner cancellation, customer reschedule/cancel, reminder, **staff invite** (`inviteStaff` in `src/app/app/staff/actions.ts` only shows the link for now).
- [ ] `.ics` attachment / download (S). The VEVENT text is about 15 lines, no library needed.
- [ ] `/[slug]/booking/[id]?t=`: compare the token hash with a constant-time check → view / cancel / reschedule, respecting min notice. Rotate the token on reschedule.
- [ ] Send emails after the DB commit. A failed email never rolls back the booking (log it).

### Day 11 — Calendar (FR-37, FR-41)
- [ ] `/app/calendar` day and week view, one column per staff member, rendered in salon tz (CSS grid, no calendar library).
- [ ] Booking detail drawer: customer, service, notes, status buttons (`completed` / `no_show` / `cancelled`).
- [ ] Staff role: only their own column (RLS already enforces this; the UI hides the rest).

### Day 12 — Bookings management (FR-38–40, FR-42, FR-43 S)
- [ ] `/app/bookings` list with filters (date range, staff, status) in search params.
- [ ] Manual booking (`source='manual'`): runs the availability check and shows a warning, with an override checkbox. The exclusion constraint still blocks a real overlap.
- [ ] Reschedule (edit form; drag can wait) and cancel → customer email.
- [ ] Internal notes (S).
- [ ] Staff can update the status of their own bookings only (RLS update policy).

### Day 13 — Customers & dashboard (FR-45–47, FR-50–51, FR-48/52 S)
- [ ] `/app/customers` list + search (`ilike` on name/email/phone).
- [ ] `/app/customers/[id]`: visit history, total spent (sum of completed), no-show count, notes.
- [ ] GDPR anonymise action (see §1), with a confirm dialog.
- [ ] CSV export (S): a route handler that streams `text/csv`.
- [ ] `/app` dashboard: today's bookings; this week's count, revenue (completed), no-shows; top services over 30 days (S). One SQL query per widget.

### Day 14 — Cron, admin, onboarding script, legal (FR-03–05, FR-56, §9)
- [ ] `/api/cron/reminders` + Vercel Schedule every 15 min. Protect it with a `CRON_SECRET` header. Use the claim query from §1.
- [ ] `/admin/tenants`: list, create, change `subscription_status`, impersonate (Better Auth admin `impersonateUser` → `/app`, with a banner and a "stop impersonating" button).
- [ ] Make yourself admin: set `neon_auth."user".role = 'admin'` for your user.
- [ ] Finish `scripts/create-tenant.ts`: parse the `"tue-sat": "09:00-18:00"` hours format, services, staff with service names → ids, `seed_demo_bookings` (~10 bookings over the next 7 days, not overlapping), `owner_email` → invite. Run everything in one transaction.
- [ ] `/privacy` and `/terms` pages (static). Include the credit for the flag font: "Flag emoji by Twemoji (Twitter, Inc.), CC-BY 4.0".

### Day 15 — QA & launch
- [ ] Mobile QA at 360 px; Lighthouse mobile ≥ 85 on `/[slug]`.
- [ ] DST check: a tenant in `America/Chicago` on a DST-change date, end to end.
- [ ] Two-tenant isolation test (owner A can't read B; staff only sees their own bookings).
- [ ] Double-booking test: two parallel submits → one succeeds, the other gets the friendly error.
- [ ] Email deliverability: confirmation, owner alert, reminder and cancel all land in the inbox (Gmail + Outlook).
- [ ] Production: Neon production branch, restore window / snapshot schedule set, Vercel production env, error tracking (Vercel runtime logs; add Sentry only if they're not enough).
- [ ] Create 2 preview tenants from real leads.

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
