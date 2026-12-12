# SalonERP — Workflow Fixes & Improvements To-Do

Created: 2026-12-12  
Goal: Fix all blocking workflow bugs, security gaps, missing flows, and UX rough edges across the codebase so every salon workflow runs end-to-end smoothly.

Legend: `[ ]` todo · `[~]` in progress · `[x]` done

---

## Batch 1 — Critical Workflow Bugs (Fix First)

### Calendar & Onboarding
- [x] **Fix calendar drag-and-drop & resize** (`src/app/app/calendar/page.tsx:192`, `src/app/app/calendar/dnd.tsx:49`): Change `!card?.dataset.editable` check to `card?.dataset.editable === undefined` (or pass `"1"` instead of `""`) so pointer drag/resize actually starts.
- [x] **Fix Onboarding HoursForm disabled submit on defaults** (`src/app/app/settings/hours-form.tsx:8`): Pass `allowUnchanged={hours.length === 0}` (or `allowUnchanged`) so new salons accepting default Mon–Sat 09:00–18:00 can save.
- [x] **Fix StylistSetup trapping stylists with pre-assigned services** (`src/app/app/me/my-services.tsx:15,32-48`): Pass `allowUnchanged` to `MyServicesForm` so stylists aren't stuck on the first-login screen.
- [x] **Fix Stylist saving own services wiping out add-ons & inactive services** (`src/app/app/me/actions.ts:20-21`): Scope the `delete from staff_services` to only active non-addon services (or include add-ons in `MyServicesForm`).
- [x] **Fix Staff "Invite to log in" button disabled when email is pre-filled** (`src/app/app/staff/[id]/page.tsx:145-154`): Pass `allowUnchanged` to the `inviteMember` `ActionForm`.
- [x] **Fix Team invite link disappearing immediately after creation** (`src/app/app/team/page.tsx:91`): Remove `key={invites.length}` (or store/display the generated invite link in a dedicated copyable box).

### Reports & POS Cart Bugs
- [x] **Fix Stock Report double-negation on "Units sold" & unit cost total** (`src/app/app/reports/data.ts:242,248-250,262`): Remove the extra negation on `sum(moves.rows, "sale")` and stop summing unit `cost` in the `On hand now` total row.
- [x] **Guard POS Cart against `NaN` on invalid numeric input** (`src/app/app/pos/cart.tsx:221-232`, `src/lib/money.ts:10`): Sanitize decimal inputs before `toCents()` so live totals/change don't break.
- [x] **Fix POS Cart `tipStaff` state bugs** (`src/app/app/pos/cart.tsx:203,428-439`): Auto-select stylists added to walk-in lines and prune removed stylists from `tipStaff`.
- [x] **Fix POS Cart level price not auto-updating for managers** (`src/app/app/pos/cart.tsx:330`): Update service unit price when changing stylist even if `can.price` is true (unless manually overridden).
- [x] **Prevent adding `0.00` payment row when `remaining === 0`** (`src/app/app/pos/cart.tsx:525`): Disable or no-op payment method buttons when balance due is `0`.
- [x] **Fix thermal receipt print race condition & stuck button** (`src/app/app/pos/sales/[id]/print-button.tsx:15,36-38`, `src/app/app/pos/sales/[id]/receipt/route.ts:39-44`): Ensure `@page` height is injected before `print()` runs and add an `onerror`/timeout fallback so the button never sticks on `"Preparing…"`.

---

## Batch 2 — Security, Auth & Permission Fixes

### PIN Switching & Session Security
- [x] **Block `/app/account` and account actions while PIN-switched** (`src/app/app/account/page.tsx`, `src/lib/auth/account-actions.ts:13-42`): Reject `revokeSession`, `revokeOtherSessions`, `turnOffTwoFactor`, and account page access when `device` / `ACTING_COOKIE` is active.
- [x] **Require PIN verification on "Switch back"** (`src/app/app/layout.tsx:67`, `src/app/app/switch/actions.ts:32-35`): Prevent a PIN-switched stylist from clicking "Switch back" to gain Owner access without entering the device owner's PIN.
- [x] **Clear `MFA_COOKIE` and `ACTING_COOKIE` on sign-out** (`src/app/login/actions.ts:22-25`).
- [x] **Fix `requestPasswordReset` origin header bug** (`src/app/login/actions.ts:31-32`): Use `appUrl()` instead of `(await headers()).get("origin")`.

### 2FA, Password & Auth UX
- [x] **Add 2FA recovery / backup codes** (`src/lib/auth/totp.ts`, `src/app/login/2fa/page.tsx`, `src/app/login/2fa/actions.ts`): Generate hashed one-time backup codes on 2FA setup and allow verifying with a recovery code.
- [x] **Add "Change password" form in Account & Security** (`src/components/account.tsx`).
- [x] **Improve Login / 2FA / Reset Password navigation** (`src/app/login/2fa/page.tsx`, `src/app/login/2fa/actions.ts`, `src/app/login/actions.ts`, `src/app/reset-password/page.tsx`): Add Back/Cancel links, "Confirm new password" field, and preserve `next` redirect URL.

### Feature Flag & Permission Enforcement
- [x] **Gate Reports tabs & columns by module feature flags** (`src/app/app/reports/data.ts`, `src/app/app/reports/page.tsx`): Hide `Stock` (`inventory`), `Sales`/`Tax`/`Day end` (`pos`), `Closed drawers` (`cash_drawer`), `Commission` column (`commission`), and `Appointments` (`bookings`) when those features are off.
- [x] **Fix Clients Report sort order when user lacks `reports:sales`** (`src/app/app/reports/data.ts:208-221`): Sort by `visits desc` instead of hidden `spend desc`.
- [x] **Check both `reports:view` and `reports:sales` in nav & report loader** (`src/components/shell/nav.ts:26`, `src/app/app/reports/data.ts:327`).
- [x] **Gate Colour Formulas in Booking Drawer on `customer_formulas` feature** (`src/app/app/bookings/panel.tsx:264`).
- [x] **Gate `takePayment` & sale detail UI on `gift_cards` feature** (`src/app/app/pos/sales/actions.ts:243-263`, `src/app/app/pos/sales/[id]/page.tsx:14,55-58`).
- [x] **Gate "Book an appointment" CTA on public details thank-you page on `online_booking` feature** (`src/app/[slug]/(site)/details/[token]/page.tsx:35`).

---

## Batch 3 — Booking, Calendar & Reminders Workflows

### Multi-Service & Recurring Integrity
- [x] **Fix desk multi-service `"Same as above"` bypassing staff qualification** (`src/lib/booking.ts:49-53`, `src/app/app/bookings/actions.ts:244-258`): Only bypass `staff_services` when the line's service actually has `is_addon = true`.
- [x] **Keep multi-service visit lines together on desk move/cancel** (`src/app/app/bookings/actions.ts:60-68,127-220`): Move/cancel sibling lines of the same `appointment_id` together (or offer an explicit "this service vs whole visit" option) and keep add-ons attached.
- [x] **Reset `reminded_hours` on recurring `moveBooking(..., scope: "following")`** (`src/app/app/bookings/actions.ts:155-171`).

### Booking Form & Calendar UX
- [x] **Add Existing Customer search/picker to New Booking form** (`src/app/app/bookings/new/form.tsx`): Let desk staff pick returning clients, view their alerts/allergies, and auto-fill preferred stylist.
- [x] **Improve Walk-in & Bookings list UX** (`src/app/app/bookings/new/form.tsx`, `src/app/app/bookings/page.tsx:51-65`): Add "New booking" / "Walk-in" buttons and search input to `/app/bookings`; mark walk-ins as `arrived` (or offer quick guest option + live duration/price preview).
- [x] **Fix Calendar Week View overlapping bookings** (`src/app/app/calendar/page.tsx:178-207`): Add side-by-side lane layout for concurrent bookings so cards don't hide each other.
- [x] **Display approved `staff_time_off` and salon `closures` on Calendar** (`src/app/app/calendar/page.tsx:43-80`) and stop setting `data-editable` on past-day bookings.

### Public Booking & Cron Reminders
- [x] **Fix public booking add-on deduplication UI/backend mismatch** (`src/app/[slug]/book-view.tsx:403-417`, `src/lib/booking.ts:149-156`): Scope add-ons per service index or prevent duplicate selection highlights.
- [x] **Show stylist level pricing & duration on public Stylist step** (`src/app/[slug]/book-view.tsx:243-274`).
- [x] **Allow "Any available" bookings to reschedule to any free stylist** (`src/app/[slug]/manage-view.tsx:52`, `src/app/[slug]/(site)/booking/[id]/actions.ts:63`).
- [x] **Fix Reminders Cron reliability & midnight auto-cancel** (`src/app/api/cron/reminders/route.ts`):
  - Only mark `reminded_hours` after email send succeeds (or support retry on failure).
  - Exclude `paused` / `cancelled` tenants from reminders and auto-cancellation.
  - Rework midnight auto-cancel so forgotten check-ins don't automatically send confusing `"Booking cancelled"` emails or lock out next-day completion/checkout (`src/lib/availability.ts:189-194`, `src/app/app/bookings/panel.tsx:184`).
  - Avoid rotating `manage_token_hash` on every reminder (or keep previous valid tokens) so confirmation email links don't break.

---

## Batch 4 — CRM, Staff, Services & Setup Workflows

### Team, Staff & Customers
- [x] **Add Login ↔ Staff Profile link/unlink UI & action** (`src/app/app/team/`, `src/app/app/staff/[id]/page.tsx`): Let owners link/unlink existing `tenant_members` rows to unlinked `staff` profiles (unblocks working owners for `/app/me` and `/app/profile`).
- [x] **Add manual "Add customer" flow on `/app/customers`** (`src/app/app/customers/page.tsx`, `src/app/app/customers/actions.ts`).
- [x] **Include phone number in duplicate customer detection** (`src/app/app/customers/[id]/page.tsx:61-65`).
- [x] **Decouple Client CSV import from `bookings:create` permission** (`src/app/app/customers/page.tsx:65`, `src/app/app/settings/import/import-tabs.tsx:14`) and hide Save buttons on read-only customer profiles (`src/app/app/customers/[id]/page.tsx:149-209`).
- [x] **Add country code selector to Staff & Profile phone inputs** (`src/app/app/staff/[id]/page.tsx:106`, `src/app/app/profile/page.tsx:64`) and pass tenant country to `toE164` for Supplier phones (`src/app/app/inventory/actions.ts:139`).
- [x] **Notify/email staff when time-off request is approved or declined** (`src/app/app/staff/actions.ts:243-248`).
- [x] **Add Copy button & Resend action for Team/Staff invites** (`src/app/app/team/page.tsx`, `src/app/app/staff/[id]/page.tsx`).

### Services & Setup Wizard
- [x] **Fix `MenuPicker` hidden tab validation & default staff selection** (`src/app/app/services/menu-picker.tsx:44,62,92,139`): Pre-select active staff (matching "Add service") and validate/show errors across tabs instead of silently failing native HTML5 validation on hidden inputs.
- [x] **Fix level custom duration ignored when level price is blank** (`src/app/app/services/actions.ts:53-60`).
- [x] **Services polish** (`src/app/app/services/actions.ts`, `src/app/app/services/page.tsx`):
  - Deduplicate services in `saveBundle`.
  - Prevent creating `$0` active services/packages without `prices:update` (or default to inactive).
  - Add reorder UI for packages (`moveBundle`).
  - Fix delete-service error label (`"Bookable"` → `"Show on the booking page"`).
  - Allow editing add-on staff assignments from the Services page.
- [x] **Fix Setup Wizard & Dashboard Checklist** (`src/app/app/setup/`, `src/app/app/checklist.tsx`, `src/app/app/page.tsx`):
  - Auto-assign existing staff when adding a service in `addQuickService`.
  - Respect feature flags & `prices:update` in Setup Wizard.
  - Align Checklist `details` condition with Onboarding (`email AND phone AND address`).
  - Add quick `"New booking"` CTA in Dashboard's `"No bookings today"` empty state.

---

## Batch 5 — POS, Cash Drawer, Commissions & Inventory Workflows

### POS Checkout & Sales
- [x] **Add Existing Customer search/picker in POS Checkout** (`src/app/app/pos/page.tsx`, `src/app/app/pos/cart.tsx:277-291`): Show customer alerts and enable putting balances on account for returning walk-ins.
- [x] **Search across both Services & Products + SKU/Barcode/Brand in POS** (`src/app/app/pos/page.tsx:44`, `src/app/app/pos/cart.tsx:47-51,77-107`).
- [x] **Fix booked lines in POS cart** (`src/app/app/pos/cart.tsx:316,332-352`): Allow removing a skipped booked service at checkout and disable `+` quantity on booked lines; add oversell warning when product `quantity > retail_stock`.
- [ ] **Add in-checkout Manager PIN override for over-limit discounts** (`src/app/app/pos/cart.tsx:470`, `src/app/app/pos/sales/actions.ts:200-203`).
- [ ] **Add Gift Card balance lookup UI** (`src/app/app/pos/cart.tsx:512-515`) and optional payment reference/approval code field for Card/Bank payments.
- [x] **Improve Sales & Receipts** (`src/app/app/pos/sales/`):
  - [x] Add WhatsApp receipt share link (`wa.me`) on Sale detail page.
  - [x] Surface email receipt failure / disabled status instead of silent `after()` success message.
  - [ ] Support partial-quantity line refunds, refund payout preview, and refund to store credit/gift card.
  - [x] Revert linked booking status (`completed` → `arrived`) when voiding a sale.
  - [x] Add date range and status filters + totals to `/app/pos/sales`.

### Cash Drawer / Day Close
- [x] **Warn on Cash checkout when Cash Drawer is closed** (`src/app/app/pos/page.tsx`, `src/app/app/pos/cart.tsx`) so cash sales are never silently dropped from Z-reports.
- [x] **Fix Cash Drawer UI & Z-report workflow** (`src/app/app/pos/cash/page.tsx`, `src/app/app/pos/cash/actions.ts`):
  - [x] Include `Cash sales / refunds` as its own row in the expected-cash `<dl>` breakdown.
  - [x] Warn when cash-out makes drawer negative + add Close Drawer confirmation dialog.
  - [ ] Add variance reason/note column + Z-report detail view, print support, and pagination for past closed sessions.

### Commissions & Inventory
- [x] **Fix Commissions accuracy & UX** (`src/app/app/commission/`):
  - [x] Sum `l.quantity` instead of `count(*)` for service counts (`commission/data.ts:25`).
  - [x] Format CSV timestamps in salon timezone (`commission/export/route.ts:18`).
  - [x] Show individual tip records in per-staff drill-down & CSV, add empty state, date presets, and link to commission rule setup.
  - [ ] Add commission/tip payout tracking (mark period as paid) and a stylist self-service earnings view.
- [x] **Fix Inventory bugs & add Retail ↔ Pro transfer** (`src/app/app/inventory/`):
  - [x] Validate `openingRetail`/`openingPro` and `recordStock` against product `usage`; fix low-stock check so hidden stock or `both` products with 0 retail stock aren't masked.
  - [x] Escape SQL LIKE wildcards in product search (`inventory/page.tsx:33`), handle missing product FK error in `recordStock`, and check `rowCount` in `saveProduct`.
  - [x] Keep search bar visible on Low Stock tab; add usage filter and cost valuation display.
  - [x] Add Retail ↔ Professional stock transfer flow (`transferStock`).
  - [ ] Add bulk Purchase Order (PO) & multi-item delivery receiving flow (Phase 2: 2.37).

---

## Batch 6 — UX Safety, Settings, Scaling & Admin Polish

### Destructive Action Confirmations
- [x] **Add confirmation dialogs before destructive actions**:
  - [x] Public booking one-tap Cancel (`src/app/[slug]/manage-view.tsx:145`)
  - [x] POS Void Sale (`src/app/app/pos/sales/[id]/page.tsx`)
  - [x] Close Cash Drawer (`src/app/app/pos/cash/page.tsx`)
  - [x] Delete Staff member & Staff Level (`src/app/app/staff/`)
  - [x] Delete Supplier (`src/app/app/inventory/page.tsx`), Tax Rate (`src/app/app/settings/page.tsx`), Colour Formula (`src/app/app/customers/formulas.tsx`)
  - [x] Admin user actions: `revokeSessions`, `resetTwoFactor`, `setPlatformAdmin` (`src/app/admin/users/[id]/page.tsx`)

### Settings & General Polish
- [x] **Support `?tab=` URL param in `/app/settings`** (`src/app/app/settings/page.tsx:27,59`) and deep-link Dashboard Checklist items to the right tab (`src/app/app/checklist.tsx:31,33`).
- [x] **Add Copy buttons for Online Booking URL & embed iframe** (`src/app/app/settings/page.tsx:366-373`).
- [x] **Settings polish**: Hide Security tab when all security features are disabled; handle duplicate closure dates (`23505`) and separate upcoming vs past closures.
- [x] **Improve IdleLogout UX** (`src/components/shell/idle-logout.tsx`): Show countdown warning banner before sign-out, throttle `scroll` writes, and wrap `localStorage` in `try/catch`.
- [ ] **Add multi-salon tenant switcher** (`src/lib/auth/server.ts:98`) for users belonging to more than one salon.

### Super-Admin & Scaling
- [x] **Super-Admin fixes** (`src/app/admin/`):
  - [x] Add `"user.2fa_reset"` label to `ACTION` map in `src/app/admin/audit/page.tsx:10-19`.
  - [x] Show 2FA enrollment status on user detail page and hide "Reset two-factor" when not enrolled; check error return in `inviteAdmin`.
  - [x] Link members to `/admin/users/[id]` on tenant detail page.
  - [x] Replace hardcoded `"Aura"` in `src/app/admin/layout.tsx` with `platform_settings.platform_name`.
  - [ ] Add revoke invite & void/delete mistaken payment actions, and optional "Sync features to existing salons" when editing a plan.
- [x] **Reports range cap & CSV polish**:
  - [x] Cap max date range (366 days) in `reportFilter` (`src/app/app/commission/data.ts`) and include Totals + formatted percentages in Reports CSV export (`src/app/app/reports/export/route.ts`).
  - [ ] Paginate Customers (200 cap), Sales (300 cap), Stock history (200 cap), and Admin tables when salons grow past those limits.

---

## Batch 7 — Deferred Phase 1 Integrations & Launch Readiness

### Integrations & Monetization
- [ ] **Payment Gateway integration (1.50)**: Stripe + local gateway (e.g. PayHere), hosted checkout, webhooks updating `payments.gateway_ref`, gateway tokens only.
- [ ] **Online Booking Deposits (1.33)**: Per-service fixed/% deposit, `pending_payment` slot hold, deposit applied at POS checkout.
- [x] **Late Cancel & No-Show Fee Enforcement (1.28 — opt-in balance flow)**: Opt-in `cancellation_policy` feature flag, prominent customer policy callout on booking & manage pages, desk cancel/no-show fee charging into client balance (`sale_lines.kind = 'fee'`), and outstanding balance alerts on future appointments & POS checkout. (Deposit rule after N no-shows remains waiting for 1.33/1.50.)
- [ ] **Automated SMS & WhatsApp Messaging (1.65 / 1.03)**: Integrate SMS/WhatsApp providers, delivery webhooks with fallback, enable Settings → Text messages form, SMS templates, and optional Phone OTP login.
- [ ] **SaaS Subscription Billing & Enforcement (1.06)**: Salon-facing Plan/Usage/Billing status view in Settings, automatic monthly charging/invoicing, upgrade/downgrade, and automatic trial/overdue enforcement.

### Production Launch Blockers
- [ ] Confirm Neon PITR restore window and snapshot schedule (1.10).
- [ ] Set `DATA_KEY` (32+ random chars) in Vercel & `.env.prod` and store a secure backup before running migration 015 in production (1.81).
- [ ] Add Vercel Firewall rate-limit rule on `POST /signup` (1.02).
- [ ] Run 360px mobile QA and Lighthouse mobile check (target ≥ 85) on `/[slug]` (1.11).
- [ ] Legal review of `/privacy` and `/terms` pages (1.84).
