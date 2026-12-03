# Aura Salon — MVP Specification

| Field | Value |
|---|---|
| Product | Aura — multi-tenant salon booking & management SaaS |
| Owner | Pathum Dissanayake — KodeMargin |
| Version | 1.0 (MVP) |
| Date | 2 December 2026 |
| Status | Draft |
| Target market | Independent salons in US / UK / AU / UAE that take bookings by DM or phone |
| Stack | Next.js (App Router) · Supabase (Postgres, Auth, RLS) · Vercel · Resend (email) |
| Build time | 15 working days (3 weeks) |

---

## Table of Contents

1. [Goal & Scope](#1-goal--scope)
2. [Users & Roles](#2-users--roles)
3. [Functional Requirements](#3-functional-requirements)
4. [Non-Functional Requirements](#4-non-functional-requirements)
5. [Database Schema](#5-database-schema)
6. [Slot Availability Engine](#6-slot-availability-engine)
7. [Routes & Screens](#7-routes--screens)
8. [Notifications](#8-notifications)
9. [Tenant Onboarding & Preview Script](#9-tenant-onboarding--preview-script)
10. [Day-by-Day Build Plan](#10-day-by-day-build-plan)
11. [Out of Scope (v1.1 / v2)](#11-out-of-scope-v11--v2)
12. [Risks & Mitigations](#12-risks--mitigations)
13. [Definition of Done](#13-definition-of-done)

---

## 1. Goal & Scope

**Goal:** Replace "DM / call to book" for small salons with an online booking page and a simple owner dashboard. Nothing more in v1.

**Success criteria for MVP**
- A new salon can be set up in **under 30 minutes** (by you, via the seed script).
- A customer can book on mobile in **under 60 seconds** without creating an account.
- Double booking of a staff member is **impossible** (enforced in the database).
- First 1–3 paying salons running on it.

**Business model:** Setup fee + monthly subscription (invoiced via Payoneer at first, Lemon Squeezy later). Salons take payment in person in v1.

---

## 2. Users & Roles

| Role | Who | Can do |
|---|---|---|
| **Platform Admin** | You (KodeMargin) | Create / pause tenants, impersonate owner for support, view all tenants |
| **Salon team** | Owner, managers, front desk, stylists | What their salon role allows (below) |
| **Customer** | Salon's clients | Book, cancel, reschedule via public page and email links — **no account** |

**Salon roles & permissions** (same model as AMS.API). Permissions are `resource:action` strings in a global `permissions` catalog (`src/lib/auth/permissions.ts`, checked against the table by `npm run db:check`). Each salon has its own roles; `role_permissions` links them, and every grant or revoke lands in `role_permission_audit` with who did it. Every team member has one role. Enforced twice: `requirePermission("x:y")` on every page, action and route (the `[Authorize(Policy = …)]` equivalent) and Postgres RLS via `has_perm()` (`db/migrations/004_permissions.sql`). Permissions are read live per request, so a change applies on the next click.

| Area | Permissions |
|---|---|
| Bookings | `bookings:view` (everyone's), `bookings:create`, `bookings:update` (reschedule, status, notes), `bookings:cancel` |
| Own bookings | `my-bookings:view`, `my-bookings:update` (mark completed / no-show) — the AMS `portal:*` idea |
| Customers | `customers:view`, `customers:update`, `customers:delete` (GDPR erasure), `customers:export` |
| Services / Staff | `services:view`, `services:manage`, `staff:view`, `staff:manage` |
| Settings / Reports | `settings:view`, `settings:update`, `reports:view` (salon-wide dashboard totals) |
| Team | `members:view`, `members:invite`, `members:update` (change role), `members:remove`, `roles:view`, `roles:manage` |

Built-in roles per salon (can't be renamed or deleted; their permissions can be edited): **Owner** (everything, can't be edited, only owners grant it, a salon always keeps one), **Manager**, **Receptionist**, **Stylist** (own bookings). Guards: nobody can remove `roles:manage` from their own role, or change their own role unless they are an owner.

---

## 3. Functional Requirements

Priority uses **MoSCoW**: **M** = Must (v1), **S** = Should (v1 if time allows), **C** = Could (v1.1), **W** = Won't (this release).

### 3.1 Platform & Multi-Tenancy

| ID | Feature | Priority | Notes |
|---|---|---|---|
| FR-01 | Tenant record per salon with unique slug | M | `book.kodemargin.com/{slug}` |
| FR-02 | `tenant_id` on every business table + RLS isolation | M | One codebase, one DB |
| FR-03 | Platform admin panel: list / create / pause tenants | M | Paused tenant → booking page shows "temporarily unavailable" |
| FR-04 | Subscription status field (`trial`, `active`, `paused`, `cancelled`) | M | Manually updated in v1 |
| FR-05 | Admin "log in as owner" (impersonation) | S | For support calls |
| FR-06 | Custom domain per salon | W | v2 |

### 3.2 Authentication & Users

| ID | Feature | Priority | Notes |
|---|---|---|---|
| FR-07 | Email + password login (Supabase Auth) for owner & staff | M | |
| FR-08 | Owner invites staff by email | M | Invite link creates staff login |
| FR-09 | Password reset | M | Supabase built-in |
| FR-10 | Magic-link login | C | |
| FR-11 | Google login | W | |

### 3.3 Salon Settings

| ID | Feature | Priority | Notes |
|---|---|---|---|
| FR-12 | Business profile: name, logo, brand colour, address, phone, Instagram, about text | M | Shown on booking page |
| FR-13 | Timezone & currency | M | Required for foreign clients |
| FR-14 | Business hours per weekday (open/close, closed days) | M | |
| FR-15 | Booking rules: slot interval (default 15 min), min notice (e.g. 2h), max advance days (e.g. 60), buffer between bookings | M | |
| FR-16 | Holiday / closure dates | S | |
| FR-17 | Cancellation policy text + cutoff hours | C | |

### 3.4 Services

| ID | Feature | Priority | Notes |
|---|---|---|---|
| FR-18 | CRUD services: name, category, duration, price, description, active flag | M | |
| FR-19 | Sort order & categories on booking page | M | e.g. Hair / Nails / Skin |
| FR-20 | "Price from" (variable price) flag | S | Common for colour services |
| FR-21 | Service add-ons | W | v2 |

### 3.5 Staff

| ID | Feature | Priority | Notes |
|---|---|---|---|
| FR-22 | CRUD staff: name, photo, bio, active flag | M | |
| FR-23 | Assign services each staff member can do | M | |
| FR-24 | Weekly working hours per staff (multiple ranges per day, e.g. 9–13, 14–18) | M | |
| FR-25 | Time off / blocked time per staff (date range or single slot) | M | Lunch, leave, personal |
| FR-26 | Staff-specific price/duration override | C | |

### 3.6 Public Booking Page (Core)

| ID | Feature | Priority | Notes |
|---|---|---|---|
| FR-27 | Branded booking page at `/{slug}` (logo, colour, services list) | M | Mobile-first |
| FR-28 | Flow: Service → Staff (or "Any available") → Date → Time slot → Details → Confirm | M | |
| FR-29 | Real-time available slots from the availability engine (§6) | M | |
| FR-30 | Customer details: name, phone, email, optional note | M | No account |
| FR-31 | Re-check availability on submit; DB constraint blocks double booking | M | Show "slot just taken" message |
| FR-32 | Confirmation screen + email with Manage link (cancel / reschedule) | M | Tokenised link |
| FR-33 | Customer self-cancel / reschedule via Manage link | M | Respects min notice |
| FR-34 | Add-to-calendar (.ics) download | S | |
| FR-35 | Embeddable widget / button for salon website | C | |
| FR-36 | Basic anti-spam (honeypot + rate limit per IP) | M | |

### 3.7 Booking Management (Owner / Staff)

| ID | Feature | Priority | Notes |
|---|---|---|---|
| FR-37 | Calendar view: day & week, columns per staff | M | |
| FR-38 | List view with filters (date, staff, status) | M | |
| FR-39 | Manual booking (walk-in / phone) | M | Can override availability with warning |
| FR-40 | Reschedule (drag or edit form), cancel | M | Triggers customer email |
| FR-41 | Status: `confirmed` → `completed` / `no_show` / `cancelled` | M | |
| FR-42 | Staff sees only own bookings | M | Enforced by RLS |
| FR-43 | Booking internal notes | S | |

### 3.8 Customers (Mini CRM)

| ID | Feature | Priority | Notes |
|---|---|---|---|
| FR-44 | Auto-create / match customer on booking (by email or phone) | M | |
| FR-45 | Customer list + search | M | |
| FR-46 | Customer profile: visit history, total spent, no-show count, notes | M | |
| FR-47 | Delete customer data (GDPR request) | M | Anonymise bookings, delete PII |
| FR-48 | Export customers CSV | S | |
| FR-49 | Tags / segments | W | |

### 3.9 Dashboard

| ID | Feature | Priority | Notes |
|---|---|---|---|
| FR-50 | Today's bookings list | M | |
| FR-51 | This week: bookings count, revenue (completed), no-shows | M | |
| FR-52 | Top services (last 30 days) | S | |
| FR-53 | Upcoming 7-day load per staff | C | |

### 3.10 Notifications

| ID | Feature | Priority | Notes |
|---|---|---|---|
| FR-54 | Email: booking confirmation to customer | M | |
| FR-55 | Email: new booking / cancellation alert to owner | M | |
| FR-56 | Email: reminder 24h before | M | Cron job |
| FR-57 | Email: reschedule / cancel confirmation to customer | M | |
| FR-58 | SMS / WhatsApp reminders | C | Paid add-on |

### 3.11 Payments (inside the product)

| ID | Feature | Priority | Notes |
|---|---|---|---|
| FR-59 | "Pay at salon" (no online payment) | M | Default |
| FR-60 | Deposits via salon's own Stripe / Square | C | v1.1 |
| FR-61 | POS / checkout | W | v2 |

---

## 4. Non-Functional Requirements

| ID | Requirement | Target |
|---|---|---|
| NFR-01 | Mobile-first booking page | Usable at 360px width; Lighthouse mobile ≥ 85 |
| NFR-02 | Timezones | Store all timestamps in UTC (`timestamptz`); display in salon timezone |
| NFR-03 | Tenant isolation | RLS on every table; no query without tenant scope |
| NFR-04 | Data integrity | Double booking blocked by Postgres exclusion constraint |
| NFR-05 | Performance | Slot lookup < 500ms for a salon with 10 staff |
| NFR-06 | Privacy | Privacy policy + terms pages; customer data deletion (FR-47) |
| NFR-07 | Security | Manage-link tokens random (32+ bytes), stored hashed; service-role key only server-side |
| NFR-08 | Backups | Supabase daily backups enabled |
| NFR-09 | Error tracking | Sentry (free tier) or Vercel runtime logs |
| NFR-10 | Currency formatting | `Intl.NumberFormat` with salon currency |

---

## 5. Database Schema

PostgreSQL (Supabase). Requires `btree_gist` for the double-booking constraint.

```sql
create extension if not exists btree_gist;
create extension if not exists pgcrypto;

-- ============ PLATFORM ============
create table tenants (
  id                 uuid primary key default gen_random_uuid(),
  slug               text unique not null check (slug ~ '^[a-z0-9-]{3,40}$'),
  name               text not null,
  logo_url           text,
  brand_color        text default '#111827',
  phone              text,
  email              text,
  address            text,
  instagram          text,
  about              text,
  timezone           text not null default 'America/New_York',
  currency           char(3) not null default 'USD',
  slot_interval_min  int  not null default 15,
  min_notice_min     int  not null default 120,
  max_advance_days   int  not null default 60,
  buffer_min         int  not null default 0,
  subscription_status text not null default 'trial'
    check (subscription_status in ('trial','active','paused','cancelled')),
  created_at         timestamptz not null default now()
);

create table platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

-- ============ MEMBERSHIP ============
create table tenant_members (
  tenant_id uuid references tenants(id) on delete cascade,
  user_id   uuid references auth.users(id) on delete cascade,
  role      text not null check (role in ('owner','staff')),
  staff_id  uuid,               -- set when role = staff
  primary key (tenant_id, user_id)
);

-- ============ SETTINGS ============
create table business_hours (
  id        uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  weekday   smallint not null check (weekday between 0 and 6), -- 0 = Sunday
  open_time  time not null,
  close_time time not null,
  check (close_time > open_time)
);

create table closures (
  id        uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  date      date not null,
  reason    text
);

-- ============ SERVICES ============
create table services (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants(id) on delete cascade,
  name         text not null,
  category     text,
  description  text,
  duration_min int  not null check (duration_min > 0),
  price        numeric(10,2) not null default 0,
  price_from   boolean not null default false,
  sort_order   int not null default 0,
  is_active    boolean not null default true
);

-- ============ STAFF ============
create table staff (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  name       text not null,
  photo_url  text,
  bio        text,
  email      text,
  is_active  boolean not null default true,
  sort_order int not null default 0
);

alter table tenant_members
  add constraint fk_member_staff foreign key (staff_id) references staff(id) on delete set null;

create table staff_services (
  staff_id   uuid references staff(id) on delete cascade,
  service_id uuid references services(id) on delete cascade,
  tenant_id  uuid not null references tenants(id) on delete cascade,
  primary key (staff_id, service_id)
);

create table staff_hours (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  staff_id   uuid not null references staff(id) on delete cascade,
  weekday    smallint not null check (weekday between 0 and 6),
  start_time time not null,
  end_time   time not null,
  check (end_time > start_time)
);

create table staff_time_off (
  id        uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  staff_id  uuid not null references staff(id) on delete cascade,
  start_at  timestamptz not null,
  end_at    timestamptz not null,
  reason    text,
  check (end_at > start_at)
);

-- ============ CUSTOMERS ============
create table customers (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  name        text not null,
  email       text,
  phone       text,
  notes       text,
  created_at  timestamptz not null default now(),
  anonymised_at timestamptz
);
create unique index customers_tenant_email on customers(tenant_id, lower(email)) where email is not null;

-- ============ BOOKINGS ============
create table bookings (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenants(id) on delete cascade,
  customer_id    uuid not null references customers(id),
  staff_id       uuid not null references staff(id),
  service_id     uuid not null references services(id),
  start_at       timestamptz not null,
  end_at         timestamptz not null,
  status         text not null default 'confirmed'
    check (status in ('confirmed','completed','no_show','cancelled')),
  price          numeric(10,2) not null,       -- snapshot at booking time
  source         text not null default 'online' check (source in ('online','manual')),
  customer_note  text,
  internal_note  text,
  manage_token_hash text,                      -- sha256 of token in email link
  reminder_sent_at  timestamptz,
  cancelled_at      timestamptz,
  created_at        timestamptz not null default now(),
  check (end_at > start_at),

  -- THE double-booking guard
  constraint no_overlap exclude using gist (
    staff_id with =,
    tstzrange(start_at, end_at, '[)') with &&
  ) where (status in ('confirmed','completed'))
);

create index bookings_tenant_start on bookings(tenant_id, start_at);
create index bookings_staff_start  on bookings(staff_id, start_at);
create index bookings_reminder     on bookings(start_at) where reminder_sent_at is null and status = 'confirmed';
```

### 5.1 RLS pattern

```sql
create or replace function is_member(t uuid) returns boolean
language sql stable security definer as $$
  select exists (select 1 from tenant_members where tenant_id = t and user_id = auth.uid())
$$;

create or replace function is_owner(t uuid) returns boolean
language sql stable security definer as $$
  select exists (select 1 from tenant_members
                 where tenant_id = t and user_id = auth.uid() and role = 'owner')
$$;

-- Example: services
alter table services enable row level security;
create policy services_read  on services for select using (is_member(tenant_id));
create policy services_write on services for all    using (is_owner(tenant_id)) with check (is_owner(tenant_id));

-- Example: bookings — staff see only their own
alter table bookings enable row level security;
create policy bookings_owner on bookings for all
  using (is_owner(tenant_id)) with check (is_owner(tenant_id));
create policy bookings_staff on bookings for select
  using (staff_id = (select staff_id from tenant_members
                     where tenant_id = bookings.tenant_id and user_id = auth.uid()));
```

Apply the same pattern to every table. **Public booking page does not use RLS** — it calls server actions / route handlers that use the service-role key, always filtering by `tenant_id` resolved from the slug.

---

## 6. Slot Availability Engine

The hardest part of the MVP. Implement as a pure, unit-tested TypeScript function.

**Input:** `tenant`, `serviceId`, `staffId | 'any'`, `date` (salon-local date)

**Algorithm**
1. Resolve candidate staff = active staff who can perform the service (or the one chosen).
2. If the date is a closure → return `[]`.
3. For each staff:
   1. Build working windows for that weekday = `staff_hours ∩ business_hours`, converted from salon-local time to UTC for that specific date (handles DST).
   2. Subtract `staff_time_off` overlapping the day.
   3. Subtract existing bookings (`confirmed`/`completed`), each expanded by `buffer_min`.
   4. Walk each free window in steps of `slot_interval_min`; a start time is valid if `start + duration ≤ window_end`.
   5. Drop slots earlier than `now + min_notice_min` and later than `today + max_advance_days`.
4. For "Any available": union of all staff slots; when booked, assign the staff with the fewest bookings that day.
5. Return slots in salon-local time for display, but submit UTC `start_at` to the server.

**On submit:** recompute availability for that exact slot, then insert. If the insert fails with exclusion-constraint error (`23P01`), return "This slot was just taken — please pick another."

**Libraries:** `date-fns` + `date-fns-tz` (or Luxon). Never use the server's local time.

**Test cases (minimum):** DST change day, split shifts, booking touching window edge, buffer, time-off overlapping partially, "any" staff assignment, min notice cut-off.

---

## 7. Routes & Screens

### Public
| Route | Screen |
|---|---|
| `/{slug}` | Booking page: salon header, services by category |
| `/{slug}/book` | Stepper: staff → date → slot → details → confirm |
| `/{slug}/booking/{id}?t={token}` | Manage booking: view, cancel, reschedule |
| `/privacy`, `/terms` | Legal pages |

### Owner / Staff (`/app`)
| Route | Screen |
|---|---|
| `/login`, `/reset-password`, `/invite/{token}` | Auth |
| `/app` | Dashboard |
| `/app/calendar` | Day / week calendar by staff |
| `/app/bookings` | List + filters; create manual booking |
| `/app/customers`, `/app/customers/{id}` | Customer list & profile |
| `/app/services` | Service CRUD |
| `/app/staff`, `/app/staff/{id}` | Staff CRUD, hours, time off, services |
| `/app/team` | People, invites, roles and their permissions |
| `/app/settings` | Profile, hours, booking rules, closures |

Shell: sidebar (collapses to icons, drawer on mobile) + header (New booking, user menu). Sidebar items come from `APP_NAV` in `src/components/shell/nav.ts`, each shown when the user holds any of its permissions; pages still call `requirePermission()` (403 page otherwise) and RLS guards the data.

### Platform Admin (`/admin`)
Login sends `role = 'admin'` users here. Same shell, `ADMIN_NAV`.

| Route | Screen |
|---|---|
| `/admin` | Overview: salons by status, new salons, bookings made, newest salons |
| `/admin/tenants` | List with search and status filter |
| `/admin/tenants/new` | Create salon, optionally invite its owner |
| `/admin/tenants/{id}` | Profile, counts, subscription status, billing (fees, trial end, paid until, payments), people and invites, invite owner, open as owner (impersonate) |
| `/admin/billing` | MRR, collected this month, overdue and trials ending; salon billing sorted by urgency; payment ledger; record payment |
| `/admin/reports` | Last 30 days mix; 12-month bookings, new salons and payments; busiest salons |
| `/admin/calendar` | Month grid of salons joining, trials ending, renewals due, payments; next 30 days list |
| `/admin/users` | Every login, filter by salon member / admin / no salon / banned; detail page: reset password, sign out everywhere, ban, make admin |
| `/admin/admins` | Platform admins; add (promote or invite) and remove (never yourself or the last one) |
| `/admin/roles` | Default Manager / Receptionist / Stylist permissions for new salons (`role_templates`) |
| `/admin/audit` | Admin actions (`admin_audit`) and salon role changes |
| `/admin/settings` | Platform name, support email, billing currency, new-salon defaults (fees, trial days, time zone, currency) |

Billing is manual: a subscription payment extends `paid_until` by its months and moves a trial or paused salon to active. Every admin write is logged to `admin_audit`. The platform tables (migration 005) are not granted to `app_user`.

---

## 8. Notifications

| Trigger | To | Template |
|---|---|---|
| Booking created (online) | Customer | Confirmation + Manage link + .ics |
| Booking created / cancelled | Owner | New booking / cancellation alert |
| Booking rescheduled / cancelled by salon | Customer | Updated details |
| 24h before `start_at` | Customer | Reminder + Manage link |

- Provider: **Resend** (free tier is enough to start). Send from `bookings@kodemargin.com` with the salon name as display name and the salon email as reply-to.
- Reminder job: Vercel Cron (or Supabase `pg_cron`) every 15 min → select bookings where `status='confirmed'` and `start_at` between `now()+23h45m` and `now()+24h15m` and `reminder_sent_at is null` → send → set `reminder_sent_at`.

---

## 9. Tenant Onboarding & Preview Script

`scripts/create-tenant.ts` — creates a salon from a JSON file in one command. This is what makes 24-hour previews possible.

```json
{
  "slug": "glamstudio",
  "name": "Glam Studio",
  "logo_url": "https://...",
  "brand_color": "#B76E79",
  "timezone": "America/Chicago",
  "currency": "USD",
  "phone": "+1 512 555 0100",
  "instagram": "glamstudio.atx",
  "hours": { "tue-sat": "09:00-18:00" },
  "services": [
    { "name": "Women's Cut", "category": "Hair", "duration": 60, "price": 65 },
    { "name": "Balayage", "category": "Colour", "duration": 180, "price": 220, "price_from": true }
  ],
  "staff": [
    { "name": "Ashley", "services": ["Women's Cut", "Balayage"], "hours": { "tue-sat": "09:00-18:00" } }
  ],
  "seed_demo_bookings": true,
  "owner_email": null
}
```

- `seed_demo_bookings: true` → adds ~10 fake bookings so the calendar & dashboard look alive in a preview.
- `owner_email` set → sends owner invite (used when the salon becomes a paying client).
- Fill the JSON from the salon's Instagram / website (~20 min per lead).

---

## 10. Day-by-Day Build Plan

15 working days. Each day ends with something deployed to Vercel.

| Day | Work | Output |
|---|---|---|
| **1** | Repo setup: Next.js, Tailwind, shadcn/ui, Supabase project, env, Vercel deploy. Reuse UI from Aura demo. | Empty app live |
| **2** | Full schema migration (§5), RLS policies, `is_member`/`is_owner`, seed script skeleton | DB ready |
| **3** | Auth: login, reset, owner/staff membership, protected `/app` layout, tenant context | Owner can log in |
| **4** | Settings: profile, timezone, currency, business hours, booking rules | FR-12–15 |
| **5** | Services CRUD + categories + sort | FR-18–20 |
| **6** | Staff CRUD, service assignment, weekly hours, time off | FR-22–25 |
| **7** | **Availability engine** + unit tests (all cases in §6) | Pure function, tested |
| **8** | Public booking page: header, service list, staff + date + slot steps | FR-27–29 |
| **9** | Booking submit: customer match/create, re-check, constraint error handling, confirmation screen, anti-spam | FR-30–31, FR-36 |
| **10** | Emails (Resend): confirmation, owner alert, manage link; manage page cancel/reschedule | FR-32–33, FR-54–57 |
| **11** | Calendar view (day/week by staff), booking detail drawer, status changes | FR-37, FR-41 |
| **12** | Bookings list + filters, manual booking, reschedule/cancel from dashboard; staff-only view | FR-38–40, FR-42 |
| **13** | Customers list/profile, GDPR delete; dashboard widgets | FR-44–47, FR-50–51 |
| **14** | Reminder cron, admin tenant panel, `create-tenant` script finished with demo seeding, privacy/terms | FR-03–04, FR-56, §9 |
| **15** | QA on mobile, DST/timezone test, fix bugs, create 2 preview tenants from real leads | MVP done |

**Parallel every day (30–60 min):** outreach from your lead list. By day 15 you should have salons waiting for a preview.

---

## 11. Out of Scope (v1.1 / v2)

**v1.1 — add when first clients ask**
- SMS / WhatsApp reminders (paid add-on)
- Deposits via salon's own Stripe / Square
- Google Calendar sync for staff
- Cancellation policy enforcement
- Review request + "book again" email after visit
- Embeddable website widget

**v2+**
- POS / checkout, product inventory
- Staff commission & payroll
- Loyalty, gift cards, packages
- Marketing campaigns
- Multi-branch, custom domains
- Mobile app

---

## 12. Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Timezone / DST bugs | Wrong slots, missed appointments | UTC everywhere, `date-fns-tz`, dedicated DST tests |
| Double booking race condition | Lost trust | DB exclusion constraint + re-check on submit |
| Scope creep from first client | Weeks lost | Only build v1.1 features if 2+ clients need it; otherwise paid custom work |
| Emails landing in spam | Customers miss confirmations | Verified domain in Resend (SPF, DKIM, DMARC) |
| Tenant data leak | Serious | RLS on every table; service role only server-side; test with 2 tenants |
| Building without buyers | Wasted 3 weeks | Outreach runs in parallel from Day 1 |

---

## 13. Definition of Done

- [ ] All **M** requirements implemented and manually tested on mobile + desktop
- [ ] Availability engine unit tests pass (incl. DST)
- [ ] Two tenants created; verified neither can see the other's data
- [ ] Double booking attempt returns friendly error
- [ ] Confirmation, owner alert, reminder and cancel emails received (not in spam)
- [ ] Preview tenant can be created from JSON in < 30 min
- [ ] Privacy & terms pages live
- [ ] Deployed on Vercel with production Supabase and daily backups
