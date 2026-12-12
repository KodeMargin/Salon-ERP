import { parsePhoneNumberFromString } from "libphonenumber-js";
import Link from "next/link";
import { PageHeader, Panel, Tag, StickyHead } from "@/components/page-header";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { FeatureTogglesForm } from "@/components/feature-toggles";
import { FormDialog } from "@/components/form-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { HoursForm } from "./hours-form";
import { importKinds, ImportTabs } from "./import/import-tabs";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { requirePermission } from "@/lib/auth/server";
import { localDate } from "@/lib/availability";
import { countryOptions, formatPhone } from "@/lib/country";
import { withUser } from "@/lib/db";
import { appUrl, cancelled, confirmation, reminder, rescheduled, TEMPLATES, type BookingDetails, type Template, type TemplateEvent } from "@/lib/email";
import { ALL_FEATURES, type Feature } from "@/lib/features";
import { formatDate, formatDateTime, tzOptions } from "@/lib/format";
import {
  addClosure, addTaxRate, deleteClosure, deleteTaxRate, removeLogo, resetTemplate, saveDiscountLimit, saveLogo, saveProfile, saveReceipt,
  saveReminders, saveRules, saveSecurity, saveTaxMode, saveTemplate, saveTenantFeatures, setSupportAccess,
} from "./actions";

const currencyNames = new Intl.DisplayNames(["en"], { type: "currency" });
const currencyOptions = Intl.supportedValuesOf("currency").map((c) => ({ value: c, label: `${c} - ${currencyNames.of(c)}` }));
const SLOT_INTERVALS = [5, 10, 15, 20, 30, 60].map((m) => ({ value: String(m), label: `${m} minutes` }));

export default async function SettingsPage({ searchParams }: PageProps<"/app/settings">) {
  const { user, tenant, can, role, features, entitledFeatures, hasFeature } = await requirePermission("settings:view", "features:manage");
  const sp = await searchParams;
  const canViewSettings = can("settings:view");
  const canManageFeatures = can("features:manage");
  const hasSecurity = hasFeature("idle_logout") || hasFeature("pin_switching") || hasFeature("support_access");
  const imports = importKinds(features, can);
  const readOnly = !can("settings:update"); // a disabled <fieldset> disables every control in it
  const { t, hours, closures, rates, templates, plan } = await withUser(user.id, async (c) => {
    const [t, hours, closures, rates, templates, plan] = await Promise.all([
      c.query("select * from tenants where id = $1", [tenant.id]),
      c.query(
        `select weekday, to_char(open_time, 'HH24:MI') open, to_char(close_time, 'HH24:MI') close
           from business_hours where tenant_id = $1 order by open_time`,
        [tenant.id],
      ),
      // date::text: pg would turn a date into a Date at server-local midnight.
      c.query("select id, date::text date, reason from closures where tenant_id = $1 order by date", [tenant.id]),
      c.query("select id, name, rate::float8 rate from tax_rates where tenant_id = $1 order by name", [tenant.id]),
      c.query("select event, subject, body from message_templates where tenant_id = $1 and channel = 'email'", [tenant.id]),
      // 1.06: the plan's limits beside what the salon uses now
      c.query(
        `select p.name, p.max_staff, p.max_bookings_month, p.sms_credits,
                (select count(*)::int from staff where tenant_id = $1 and is_active) staff,
                (select count(*)::int from appointments where tenant_id = $1 and created_at >= date_trunc('month', now())) bookings
           from tenants t left join plans p on p.id = t.plan_id where t.id = $1`, [tenant.id]),
    ]);
    return { t: t.rows[0], hours: hours.rows, closures: closures.rows, rates: rates.rows, templates: templates.rows, plan: plan.rows[0] };
  });

  const lockedFeatures: Feature[] = ALL_FEATURES.filter((f) => !entitledFeatures.includes(f));
  const validTabs = new Set<string>([
    ...(canViewSettings ? [
      "profile", "hours", "rules", "closures", "plan",
      ...(hasFeature("pos") ? ["tax"] : []),
      ...(hasFeature("email_notifications") ? ["emails"] : []),
      ...(hasFeature("text_messages") ? ["texts"] : []),
      ...(hasFeature("online_booking") ? ["online"] : []),
      ...(hasSecurity ? ["security"] : []),
      ...(hasFeature("data_import") || hasFeature("data_export") ? ["data"] : []),
    ] : []),
    ...(canManageFeatures ? ["features"] : []),
  ]);
  const asked = typeof sp.tab === "string" ? sp.tab : "";
  const defaultTab = validTabs.has(asked) ? asked : canViewSettings ? "profile" : "features";
  const today = localDate(new Date(), tenant.timezone);
  const upcomingClosures = closures.filter((c) => c.date >= today);
  const pastClosures = closures.filter((c) => c.date < today);

  return (
    <Tabs defaultValue={defaultTab} className="gap-3">
        <StickyHead>
        <PageHeader title="Settings" />
        <TabsList>
          {canViewSettings && <>
            <TabsTrigger value="profile">Profile</TabsTrigger>
            <TabsTrigger value="hours">Hours</TabsTrigger>
            <TabsTrigger value="rules">Booking rules</TabsTrigger>
            <TabsTrigger value="closures">Closures</TabsTrigger>
            {hasFeature("pos") && <TabsTrigger value="tax">Tax &amp; checkout</TabsTrigger>}
            {hasFeature("email_notifications") && <TabsTrigger value="emails">Emails</TabsTrigger>}
            {hasFeature("text_messages") && <TabsTrigger value="texts">Text messages</TabsTrigger>}
            {hasFeature("online_booking") && <TabsTrigger value="online">Online booking</TabsTrigger>}
            {hasSecurity && <TabsTrigger value="security">Security</TabsTrigger>}
            <TabsTrigger value="plan">Your Plan</TabsTrigger>
            {(hasFeature("data_import") || hasFeature("data_export")) && <TabsTrigger value="data">Master Data</TabsTrigger>}
          </>}
          {canManageFeatures && <TabsTrigger value="features">Features</TabsTrigger>}
        </TabsList>
        </StickyHead>
        <Panel>

        <TabsContent value="profile" className="grid gap-6">
          <fieldset disabled={readOnly} className="contents">
          <section aria-labelledby="logo-heading" className="flex flex-wrap items-start gap-4 rounded-xl bg-muted/50 p-4">
            {t.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element -- an upload served by /api/logo, or an older https link
              <img src={t.logo_url} alt="Current logo" width={64} height={64} className="size-16 rounded-lg object-cover ring-1 ring-foreground/[0.07]" />
            ) : (
              <span aria-hidden className="grid size-16 place-items-center rounded-lg bg-primary text-2xl font-medium text-primary-foreground">{t.name.charAt(0).toUpperCase()}</span>
            )}
            <div className="grid min-w-0 flex-1 gap-1">
              <h2 id="logo-heading" className="text-sm font-medium">Logo</h2>
              <p className="text-xs text-muted-foreground">Square PNG, JPEG or WebP, up to 2 MB.</p>
              {/* ActionForm is a size container, so each one gets a block of its own width (not a flex item, which would collapse it) */}
              <div className="grid max-w-sm gap-2 pt-2">
                <ActionForm action={saveLogo} submit={t.logo_url ? "Replace logo" : "Upload logo"}>
                  <input type="file" name="logo" accept="image/png,image/jpeg,image/webp" required aria-label="Logo image"
                    className="text-sm text-muted-foreground file:mr-3 file:h-8 file:cursor-pointer file:rounded-lg file:border file:border-border file:bg-card file:shadow-[0_1px_2px_rgb(60_20_30/0.05)] file:px-3 file:text-sm file:font-medium file:text-foreground hover:file:bg-muted" />
                </ActionForm>
                {t.logo_url && <ActionForm action={removeLogo} submit="Remove logo" variant="outline"><></></ActionForm>}
              </div>
            </div>
          </section>
          <ActionForm action={saveProfile} submit="Save profile">
            <Field label="Salon name" name="name" defaultValue={t.name} required maxLength={100} />
            <Field label="Email" name="email" type="email" defaultValue={t.email ?? ""} required />
            {/* data-field: the pair takes one column of the form's two */}
            <div data-field className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
              <SelectField label="Country code" name="phoneCountry" options={countryOptions} defaultValue={t.phone ? parsePhoneNumberFromString(t.phone)?.country ?? "" : ""} />
              <Field label="Phone" name="phone" type="tel" autoComplete="tel" defaultValue={t.phone ? formatPhone(t.phone) : ""} required />
            </div>
            <Field label="Address" name="address" defaultValue={t.address ?? ""} required maxLength={300} />
            <Field label="Website" name="website" placeholder="yoursalon.com" defaultValue={t.website ?? ""} />
            <Field label="Instagram" name="instagram" placeholder="@yoursalon" defaultValue={t.instagram ? `@${t.instagram}` : ""} />
            <Field label="Facebook" name="facebook" placeholder="facebook.com/yoursalon" defaultValue={t.facebook ? `facebook.com/${t.facebook}` : ""} />
            <Field label="TikTok" name="tiktok" placeholder="@yoursalon" defaultValue={t.tiktok ? `@${t.tiktok}` : ""} />
            <SelectField label="Time zone" name="timezone" options={tzOptions(t.timezone)} defaultValue={t.timezone} />
            <SelectField label="Currency" name="currency" options={currencyOptions} defaultValue={t.currency.trim()} />
            <Field label="Brand colour" name="brandColor" type="color" defaultValue={t.brand_color ?? "#6b1f2e"} className="w-16 p-1" />
            <div className="grid gap-2">
              <Label htmlFor="about">About</Label>
              <Textarea id="about" name="about" rows={4} maxLength={1000} defaultValue={t.about ?? ""} />
            </div>
          </ActionForm>
          </fieldset>
        </TabsContent>

        <TabsContent value="hours">
          <fieldset disabled={readOnly} className="contents">
          <HoursForm hours={hours} timezone={t.timezone} />
          </fieldset>
        </TabsContent>

        <TabsContent value="rules">
          <fieldset disabled={readOnly} className="contents">
          <ActionForm action={saveRules} submit="Save booking rules">
            <SelectField label="Slot interval" name="slotInterval" options={SLOT_INTERVALS} defaultValue={String(t.slot_interval_min)} />
            <Field label="Minimum notice (minutes)" name="minNotice" type="number" min={0} max={10080} step={15} defaultValue={t.min_notice_min} required />
            <Field label="Bookable up to (days ahead)" name="maxAdvance" type="number" min={1} max={365} defaultValue={t.max_advance_days} required />
            <Field label="Buffer between bookings (minutes)" name="buffer" type="number" min={0} max={240} step={5} defaultValue={t.buffer_min} required />
            <h2 className="pt-2 font-medium">Cancellation policy</h2>
            {hasFeature("cancellation_policy") ? (
              <>
                <p className="text-xs text-muted-foreground">
                  Shown clearly to customers before they confirm a booking. Fees charged at the desk are added to the client&apos;s outstanding balance to collect at their next visit.
                </p>
                <Field label="Free cancellation stops (hours before appointment)" name="cancelWindow" type="number" min={0} max={336}
                  placeholder="e.g. 24" defaultValue={t.cancel_window_hours ?? ""} />
                <Field label={`Late cancellation fee (${t.currency.trim()})`} name="lateCancelFee" type="number" inputMode="decimal" min={0} step={0.01}
                  placeholder="0.00" defaultValue={t.late_cancel_fee ?? ""} />
                <Field label={`No-show fee (${t.currency.trim()})`} name="noShowFee" type="number" inputMode="decimal" min={0} step={0.01}
                  placeholder="0.00" defaultValue={t.no_show_fee ?? ""} />
              </>
            ) : (
              <>
                <input type="hidden" name="cancelWindow" value={t.cancel_window_hours ?? ""} />
                <input type="hidden" name="lateCancelFee" value={t.late_cancel_fee ?? ""} />
                <input type="hidden" name="noShowFee" value={t.no_show_fee ?? ""} />
                <p className="rounded-xl bg-muted/50 px-3 py-2.5 text-sm text-muted-foreground">
                  Late cancellation &amp; no-show fees are turned off for this salon.{" "}
                  {canManageFeatures && <Link href="/app/settings?tab=features" className="font-medium text-foreground underline">Turn on under Features</Link>}
                </p>
              </>
            )}
            <div className="grid gap-2">
              <Label htmlFor="bookingTerms">Booking terms</Label>
              <Textarea id="bookingTerms" name="bookingTerms" rows={5} maxLength={3000} defaultValue={t.booking_terms ?? ""}
                placeholder="e.g. Please arrive 10 minutes early. Patch tests are needed 48 hours before colour services." />
            </div>
          </ActionForm>
          </fieldset>
        </TabsContent>

        <TabsContent value="closures" className="grid items-start gap-6 lg:grid-cols-2">
          <fieldset disabled={readOnly} className="contents">
          {upcomingClosures.length ? (
            <ul className="grid gap-2">
              {upcomingClosures.map((c) => (
                <li key={c.id} className="flex items-center gap-3">
                  <span className="font-medium">{formatDate(c.date)}</span>
                  <span className="text-muted-foreground">{c.reason}</span>
                  <form action={deleteClosure.bind(null, c.id)} className="ml-auto">
                    <Button type="submit" variant="ghost" size="sm" aria-label={`Remove closure on ${formatDate(c.date)}`}>Remove</Button>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No upcoming closures. Add holidays and days off so nobody can book them.</p>
          )}
          {pastClosures.length > 0 && (
            <details className="rounded-xl bg-muted/40 p-3 text-sm">
              <summary className="cursor-pointer text-muted-foreground">Past closures ({pastClosures.length})</summary>
              <ul className="mt-2 grid gap-1.5">
                {pastClosures.toReversed().map((c) => (
                  <li key={c.id} className="flex items-center gap-3 text-muted-foreground">
                    <span>{formatDate(c.date)}</span>
                    <span>{c.reason}</span>
                    <form action={deleteClosure.bind(null, c.id)} className="ml-auto">
                      <Button type="submit" variant="ghost" size="xs" aria-label={`Remove closure on ${formatDate(c.date)}`}>Remove</Button>
                    </form>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {/* key: remount (clear the fields) once the new closure is in the list */}
          <ActionForm key={closures.length} action={addClosure} submit="Add closure">
            <Field label="Date" name="date" type="date" required />
            <Field label="Reason (optional)" name="reason" placeholder="Public holiday" maxLength={200} />
          </ActionForm>
          </fieldset>
        </TabsContent>

        <TabsContent value="tax" className="grid items-start gap-8 lg:grid-cols-2">
          <fieldset disabled={readOnly} className="contents">
          <div className="grid gap-8">
          <ActionForm action={saveTaxMode} submit="Save tax setting">
            <SelectField label="Your prices" name="pricesIncludeTax" defaultValue={t.prices_include_tax ? "yes" : "no"} options={[
              { value: "yes", label: "Include tax (tax is worked out of the price)" },
              { value: "no", label: "Exclude tax (tax is added at checkout)" },
            ]} />
          </ActionForm>

          <section className="grid gap-3">
            <h2 className="font-medium">Tax rates</h2>
            {rates.length ? (
              <ul className="grid gap-2">
                {rates.map((r) => (
                  <li key={r.id} className="flex items-center gap-3">
                    <span className="font-medium">{r.name}</span>
                    <span className="text-muted-foreground">{r.rate}%</span>
                    <span className="ml-auto">
                      <FormDialog label="Remove" title={`Remove ${r.name}?`} variant="ghost" size="sm"
                        description="Services using this tax rate will no longer have a tax rate assigned.">
                        <form action={deleteTaxRate.bind(null, r.id)}>
                          <Button type="submit" variant="destructive">Remove tax rate</Button>
                        </form>
                      </FormDialog>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">No tax rates. Add one, then pick it on each service it applies to.</p>
            )}
            <ActionForm key={rates.length} action={addTaxRate} submit="Add tax rate">
              <div className="grid grid-cols-2 gap-2">
                <Field label="Name" name="name" placeholder="VAT" required maxLength={50} />
                <Field label="Rate (%)" name="rate" type="number" inputMode="decimal" min={0} max={99.99} step={0.01} required />
              </div>
            </ActionForm>
          </section>

          {hasFeature("discounts") && (
          <ActionForm action={saveDiscountLimit} submit="Save discount limit">
            <Field label="Discount limit (% of the bill, blank = no limit)" name="limit" type="number" inputMode="decimal" min={0} max={100} step={0.01}
              defaultValue={t.discount_limit_pct ?? ""} />
            <p className="text-xs text-muted-foreground">Bigger discounts at checkout need someone who can approve large discounts. Each one is in the audit log.</p>
          </ActionForm>
          )}
          </div>

          <section className="grid gap-3">
            <h2 className="font-medium">Receipt</h2>
            <ActionForm action={saveReceipt} submit="Save receipt">
              <SelectField label="Paper size (match your receipt printer)" name="paper" defaultValue={t.receipt_paper} options={[
                { value: "80mm", label: "80 mm till roll (most receipt printers)" },
                { value: "58mm", label: "58 mm till roll (small and mobile printers)" },
                { value: "a4", label: "A4 or Letter sheet (office printer)" },
              ]} />
              <div className="grid gap-2">
                <Label htmlFor="header">Header text</Label>
                <Textarea id="header" name="header" rows={2} maxLength={500} defaultValue={t.receipt_header ?? ""} placeholder="Thank you for visiting!" />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="footer">Footer text</Label>
                <Textarea id="footer" name="footer" rows={2} maxLength={500} defaultValue={t.receipt_footer ?? ""} placeholder="Returns within 14 days with this receipt." />
              </div>
              <Field label="Tax ID (optional)" name="taxId" maxLength={50} defaultValue={t.tax_id ?? ""} />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="showLogo" defaultChecked={t.receipt_show_logo} className="size-4 accent-primary" />
                Show the logo
              </label>
            </ActionForm>
          </section>
          </fieldset>
        </TabsContent>

        <TabsContent value="emails" className="grid gap-8">
          <fieldset disabled={readOnly} className="contents">
            <Emails t={t} own={templates} />
          </fieldset>
        </TabsContent>

        <TabsContent value="texts" className="grid gap-4">
          <TextMessages t={t} />
        </TabsContent>

        <TabsContent value="online" className="grid items-start gap-6 lg:grid-cols-2">
          <OnlineBooking url={`${appUrl()}/${t.slug}`} name={t.name} siteBuilder={hasFeature("site_builder")} />
        </TabsContent>

        <TabsContent value="security" className="grid items-start gap-8 lg:grid-cols-2">
          <fieldset disabled={readOnly} className="contents">
            {(hasFeature("idle_logout") || hasFeature("pin_switching")) && (
            <ActionForm action={saveSecurity} submit="Save security settings">
              {hasFeature("idle_logout") ? (
                <Field label="Sign out after no activity for (minutes, blank = never)" name="idleLogout" type="number" min={5} max={720}
                  defaultValue={t.idle_logout_min ?? ""} />
              ) : <input type="hidden" name="idleLogout" value={t.idle_logout_min ?? ""} />}
              {hasFeature("pin_switching") ? <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="pinSwitching" defaultChecked={t.pin_switching} className="mt-0.5 size-4 accent-primary" />
                <span>Shared front-desk device: people switch who&apos;s working with a PIN (Switch user in the account menu). Each person sets their PIN under Account and security.</span>
              </label> : <input type="hidden" name="pinSwitching" value={t.pin_switching ? "on" : ""} />}
            </ActionForm>
            )}
          </fieldset>
          {hasFeature("support_access") && (
          <section className="grid gap-3">
            <h2 className="font-medium">Support access</h2>
            <p className="text-sm text-muted-foreground">
              {t.support_access_until && new Date(t.support_access_until) > new Date()
                ? `Platform support can open your salon until ${formatDateTime(new Date(t.support_access_until), t.timezone)}. Each visit is in your audit log.`
                : "Platform support can't open your salon. Let them in for a few days when you ask for help; each visit is in your audit log."}
            </p>
            {role.isOwner ? (
              <ActionForm action={setSupportAccess} submit="Save" allowUnchanged>
                <SelectField label="Let support in" name="days" defaultValue="0" options={[
                  { value: "0", label: "Not now (ends any access)" }, { value: "1", label: "For 1 day" },
                  { value: "3", label: "For 3 days" }, { value: "7", label: "For 7 days" }, { value: "14", label: "For 14 days" },
                ]} />
              </ActionForm>
            ) : <p className="text-xs text-muted-foreground">Only the owner can change this.</p>}
          </section>
          )}
        </TabsContent>

        <TabsContent value="plan" className="grid max-w-xl items-start gap-8">
          <section className="grid gap-3">
            <h2 className="font-medium">Your plan{plan.name ? `: ${plan.name}` : ""}</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Active staff</dt><dd>{plan.staff}{plan.max_staff ? ` of ${plan.max_staff}` : ""}</dd>
              <dt className="text-muted-foreground">Bookings this month</dt><dd>{plan.bookings}{plan.max_bookings_month ? ` of ${plan.max_bookings_month}` : ""}</dd>
              {plan.name && <><dt className="text-muted-foreground">SMS credits a month</dt><dd>{plan.sms_credits}</dd></>}
            </dl>
            <p role="note" className="rounded-xl bg-amber-100 px-4 py-2 text-sm font-medium text-amber-950">Need more staff or bookings? Contact support to upgrade your plan.</p>
          </section>
        </TabsContent>

        <TabsContent value="data" className="grid gap-8">
          {imports.length > 0 && (
            <section className="grid gap-3">
              <h2 className="font-medium">Bulk upload</h2>
              <ImportTabs kinds={imports} />
            </section>
          )}
          {hasFeature("data_export") && (
          <section className="grid gap-3">
            <h2 className="font-medium">Download all data</h2>
            {role.isOwner ? <>
              <p className="text-sm text-muted-foreground">Download everything your salon has: one CSV file per table, in a zip. The download is in your audit log.</p>
              <Link href="/app/settings/export" prefetch={false} className={buttonVariants({ variant: "outline", className: "w-fit" })}>Download all data</Link>
            </> : <p className="text-xs text-muted-foreground">Only the owner can download all data.</p>}
          </section>
          )}
        </TabsContent>

        {canManageFeatures && (
        <TabsContent value="features" className="grid gap-4">
          <div className="grid gap-1">
            <h2 className="font-medium">System features</h2>
            <p className="text-sm text-muted-foreground">
              Turn off modules your salon doesn&apos;t use to keep the workspace clean. Turning a feature off hides it without deleting any data; you can switch it back on at any time.
            </p>
          </div>
          <FeatureTogglesForm
            action={saveTenantFeatures}
            submit="Save features"
            initialEnabled={features}
            locked={lockedFeatures}
            badges={Object.fromEntries(lockedFeatures.map((f) => [f, { text: "Not in your plan", tone: "tone-sand" as const }]))}
          />
        </TabsContent>
        )}
        </Panel>
    </Tabs>
  );
}

const snippet = "h-auto w-full rounded-lg bg-muted p-2 font-mono text-xs";

/** 1.34: the booking link, the embed for the salon's own website, and where to paste the link on social profiles. */
function OnlineBooking({ url, name, siteBuilder }: { url: string; name: string; siteBuilder: boolean }) {
  const iframe = `<iframe src="${url}/embed" title="Book at ${name.replace(/["<>&]/g, "")}" style="width:100%;min-height:900px;border:0" loading="lazy"></iframe>`;
  return (
    <>
      {siteBuilder && (
      <section className="grid gap-2 lg:col-span-2">
        <h2 className="font-medium">Your booking page</h2>
        <p className="text-sm text-muted-foreground">Pick a theme, add a cover photo and gallery, and choose which sections show and in what order.</p>
        <Link href="/app/settings/site" className={buttonVariants({ className: "w-fit" })}>Customize your booking page</Link>
      </section>
      )}
      <section className="grid gap-2">
        <h2 className="font-medium">Your booking link</h2>
        <textarea readOnly rows={1} className={snippet} value={url} aria-label="Booking link" />
        <div className="flex flex-wrap items-center gap-3">
          <CopyButton text={url} label="Copy link" />
          <a href={url} target="_blank" className="text-sm underline">Open the booking page</a>
        </div>
      </section>
      <section className="grid gap-2">
        <h2 className="font-medium">Add booking to your website</h2>
        <p className="text-sm text-muted-foreground">Paste this where the booking page should appear. It has no salon header, so it sits inside your own page.</p>
        <textarea readOnly rows={4} className={snippet} value={iframe} aria-label="Embed code" />
        <CopyButton text={iframe} label="Copy embed code" />
      </section>
      <section className="grid gap-2 lg:col-span-2">
        <h2 className="font-medium">Social profiles</h2>
        <ul className="grid gap-1 text-sm text-muted-foreground">
          <li><span className="font-medium text-foreground">Instagram:</span> Edit profile → Action buttons → Book now → add your booking link (or put it in your bio).</li>
          <li><span className="font-medium text-foreground">Facebook:</span> on your Page, Add button → Book now → Link to website → your booking link.</li>
          <li><span className="font-medium text-foreground">Google:</span> in your Business Profile, Edit profile → Contact → Appointment links → your booking link.</li>
        </ul>
      </section>
    </>
  );
}

/** 1.66 reminder times and 1.69 the customer emails' wording, each with a preview of what's sent (sample booking). */
function Emails({ t, own }: {
  t: BookingDetails["tenant"] & { reminder_hours: number[] };
  own: (Template & { event: TemplateEvent })[] }) {
  const start = new Date(); // the sample visit: tomorrow
  start.setUTCDate(start.getUTCDate() + 1);
  const sample: BookingDetails = {
    id: "00000000-0000-0000-0000-000000000000", start_at: start, end_at: new Date(+start + 36e5), status: "booked", price: "45",
    customer_note: null, service_name: "Cut & blow-dry", price_from: false, staff_name: "Sam", customer_name: "Alex",
    customer_email: null, customer_phone: null, tenant: t,
  };
  const build: Record<TemplateEvent, (tpl?: Template) => { subject: string; html: string }> = {
    confirmation: (tpl) => confirmation(sample, "preview", tpl),
    reminder: (tpl) => reminder(sample, "preview", tpl),
    rescheduled: (tpl) => rescheduled(sample, "preview", tpl),
    cancelled: (tpl) => cancelled(sample, tpl),
  };
  return (
    <>
      <ActionForm action={saveReminders} submit="Save reminder times">
        <Field label="Reminder emails (hours before, e.g. 24, 2)" name="hours" defaultValue={t.reminder_hours.join(", ")} />
      </ActionForm>
      <p className="text-xs text-muted-foreground">
        Placeholders: {"{name} {service} {time} {stylist} {salon} {link}"}
      </p>
      {(Object.keys(TEMPLATES) as TemplateEvent[]).map((event) => {
        const d = TEMPLATES[event], mine = own.find((x) => x.event === event), mail = build[event](mine);
        return (
          <section key={event} className="grid items-start gap-4 border-t pt-6 lg:grid-cols-2">
            <div className="grid gap-2">
              <h2 className="font-medium">{d.label}{mine && <span className="font-normal text-muted-foreground"> · your wording</span>}</h2>
              <ActionForm key={`${mine?.subject}${mine?.body}`} action={saveTemplate.bind(null, event)} submit="Save">
                <Field label="Subject" name="subject" defaultValue={mine?.subject ?? d.subject} required maxLength={200} />
                <div className="grid gap-2">
                  <Label htmlFor={`body-${event}`}>Message</Label>
                  <Textarea id={`body-${event}`} name="body" rows={5} maxLength={2000} defaultValue={mine?.body ?? d.body} required />
                </div>
              </ActionForm>
              {mine && <ActionForm action={resetTemplate.bind(null, event)} submit="Use the default wording" variant="outline"><></></ActionForm>}
            </div>
            <figure className="grid gap-1">
              <figcaption className="text-sm text-muted-foreground">Preview · <span className="text-foreground">{mail.subject}</span></figcaption>
              {/* sandbox="": no scripts, links or forms; everything in it is already escaped (email.ts) */}
              <iframe title={`Preview: ${d.label}`} srcDoc={mail.html} sandbox="" className="h-96 w-full rounded-xl bg-white shadow-panel" />
            </figure>
          </section>
        );
      })}
    </>
  );
}

/** §9: SMS and WhatsApp, coming soon. View only: the fields show what salons will choose, and nothing can be saved yet. */
function TextMessages({ t }: { t: { text_channels: string[]; messaging_account: string | null } }) {
  const none = { value: "", label: "None" }, sms = { value: "sms", label: "SMS" }, wa = { value: "whatsapp", label: "WhatsApp" };
  return (
    <section className="grid max-w-3xl gap-4">
      <h2 className="flex items-center gap-2 font-medium">Text messages (SMS and WhatsApp) <Tag tone="tone-sand">Coming soon</Tag></h2>
      <p className="text-sm text-muted-foreground">
        Booking confirmations and reminders by SMS and WhatsApp are on the way; email works today. Once they&apos;re live, you&apos;ll
        choose here how they&apos;re sent: your first choice, a second channel if it isn&apos;t delivered, and whether we send them
        for you or through your own provider account.
      </p>
      <div className="grid gap-4 opacity-60 sm:grid-cols-2">
        <SelectField label="First choice" name="first" options={[none, wa, sms]} defaultValue={t.text_channels[0] ?? ""} disabled />
        <SelectField label="If it isn't delivered, send by" name="fallback" options={[none, sms, wa]} defaultValue={t.text_channels[1] ?? ""} disabled />
        <SelectField label="Sent through" name="account" defaultValue={t.messaging_account ?? ""} disabled options={[
          { value: "", label: "Not decided yet" },
          { value: "platform", label: "Aura messaging (we send them; a paid add-on to your plan)" },
          { value: "own", label: "My own provider account" },
        ]} />
      </div>
      <p className="text-xs text-muted-foreground">
        Popular choices: Sri Lanka and South Africa, WhatsApp then SMS. USA, SMS (it shows in the iPhone Messages app;
        businesses can&apos;t send iMessages).
      </p>
    </section>
  );
}
