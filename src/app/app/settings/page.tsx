import { parsePhoneNumberFromString } from "libphonenumber-js";
import { PageHeader, Panel } from "@/components/page-header";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { requirePermission } from "@/lib/auth/server";
import { countries, formatPhone } from "@/lib/country";
import { withUser } from "@/lib/db";
import { formatDate, WEEK } from "@/lib/format";
import { addClosure, addTaxRate, deleteClosure, deleteTaxRate, saveHours, saveProfile, saveReceipt, saveRules, saveTaxMode } from "./actions";

const currencyNames = new Intl.DisplayNames(["en"], { type: "currency" });
const currencyOptions = Intl.supportedValuesOf("currency").map((c) => ({ value: c, label: `${c} — ${currencyNames.of(c)}` }));
const countryOptions = [
  { value: "", label: "International (+…)" },
  ...countries.map((c) => ({ value: c.code, label: `${c.flag} ${c.name} ${c.callingCode}` })),
];
const SLOT_INTERVALS = [5, 10, 15, 20, 30, 60].map((m) => ({ value: String(m), label: `${m} minutes` }));

export default async function SettingsPage() {
  const { user, tenant, can } = await requirePermission("settings:view");
  const readOnly = !can("settings:update"); // a disabled <fieldset> disables every control in it
  const { t, hours, closures, rates } = await withUser(user.id, async (c) => {
    const [t, hours, closures, rates] = await Promise.all([
      c.query("select * from tenants where id = $1", [tenant.id]),
      c.query(
        `select weekday, to_char(open_time, 'HH24:MI') open, to_char(close_time, 'HH24:MI') close
           from business_hours where tenant_id = $1 order by open_time`,
        [tenant.id],
      ),
      // date::text: pg would turn a date into a Date at server-local midnight.
      c.query("select id, date::text date, reason from closures where tenant_id = $1 order by date", [tenant.id]),
      c.query("select id, name, rate::float8 rate from tax_rates where tenant_id = $1 order by name", [tenant.id]),
    ]);
    return { t: t.rows[0], hours: hours.rows, closures: closures.rows, rates: rates.rows };
  });
  const tzOptions = [...new Set([t.timezone, ...Intl.supportedValuesOf("timeZone")])].sort().map((z) => ({ value: z, label: z.replaceAll("_", " ") }));

  return (
    <Panel className="grid gap-6">
      <PageHeader title="Settings" description="Salon profile, opening hours, booking rules, closures, tax and receipts." />
      <Tabs defaultValue="profile">
        <TabsList>
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="hours">Hours</TabsTrigger>
          <TabsTrigger value="rules">Booking rules</TabsTrigger>
          <TabsTrigger value="closures">Closures</TabsTrigger>
          <TabsTrigger value="tax">Tax &amp; receipts</TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="pt-4">
          <fieldset disabled={readOnly} className="contents">
          <ActionForm action={saveProfile} submit="Save profile">
            <Field label="Salon name" name="name" defaultValue={t.name} required maxLength={100} />
            <Field label="Email (customers reply to this)" name="email" type="email" defaultValue={t.email ?? ""} />
            {/* data-field: the pair takes one column of the form's two */}
            <div data-field className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
              <SelectField label="Phone country" name="phoneCountry" options={countryOptions} defaultValue={t.phone ? parsePhoneNumberFromString(t.phone)?.country ?? "" : ""} />
              <Field label="Phone" name="phone" type="tel" autoComplete="tel" defaultValue={t.phone ? formatPhone(t.phone) : ""} />
            </div>
            <Field label="Address" name="address" defaultValue={t.address ?? ""} />
            <Field label="Instagram" name="instagram" placeholder="@yoursalon" defaultValue={t.instagram ? `@${t.instagram}` : ""} />
            <Field label="Logo URL" name="logoUrl" type="url" placeholder="https://…" defaultValue={t.logo_url ?? ""} />
            <SelectField label="Time zone" name="timezone" options={tzOptions} defaultValue={t.timezone} />
            <SelectField label="Currency" name="currency" options={currencyOptions} defaultValue={t.currency.trim()} />
            <Field label="Brand colour" name="brandColor" type="color" defaultValue={t.brand_color ?? "#111827"} className="w-16 p-1" />
            <div className="grid gap-2">
              <Label htmlFor="about">About</Label>
              <Textarea id="about" name="about" rows={4} maxLength={1000} defaultValue={t.about ?? ""} />
            </div>
          </ActionForm>
          </fieldset>
        </TabsContent>

        <TabsContent value="hours" className="pt-4">
          <fieldset disabled={readOnly} className="contents">
          <ActionForm action={saveHours} submit="Save hours">
            <p className="text-muted-foreground">Times are in {t.timezone.replaceAll("_", " ")}. Untick a day to close it.</p>
            {WEEK.map(([d, name]) => {
              const h = hours.find((r) => r.weekday === d);
              return (
                <fieldset key={d} className="grid grid-cols-[7rem_1fr_1fr] items-center gap-2 sm:grid-cols-[8rem_9rem_9rem]">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name={`open_${d}`} defaultChecked={!!h} className="size-4 accent-primary" />
                    {name}
                  </label>
                  <input type="time" name={`from_${d}`} aria-label={`${name} opens`} defaultValue={h?.open ?? "09:00"} className="h-8 rounded-lg border border-input px-2" />
                  <input type="time" name={`to_${d}`} aria-label={`${name} closes`} defaultValue={h?.close ?? "18:00"} className="h-8 rounded-lg border border-input px-2" />
                </fieldset>
              );
            })}
          </ActionForm>
          </fieldset>
        </TabsContent>

        <TabsContent value="rules" className="pt-4">
          <fieldset disabled={readOnly} className="contents">
          <ActionForm action={saveRules} submit="Save booking rules">
            <SelectField label="Slot interval" name="slotInterval" options={SLOT_INTERVALS} defaultValue={String(t.slot_interval_min)} />
            <Field label="Minimum notice (minutes)" name="minNotice" type="number" min={0} max={10080} step={15} defaultValue={t.min_notice_min} required />
            <Field label="Bookable up to (days ahead)" name="maxAdvance" type="number" min={1} max={365} defaultValue={t.max_advance_days} required />
            <Field label="Buffer between bookings (minutes)" name="buffer" type="number" min={0} max={240} step={5} defaultValue={t.buffer_min} required />
          </ActionForm>
          </fieldset>
        </TabsContent>

        <TabsContent value="closures" className="grid items-start gap-6 pt-4 lg:grid-cols-2">
          <fieldset disabled={readOnly} className="contents">
          {closures.length ? (
            <ul className="grid gap-2">
              {closures.map((c) => (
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
            <p className="text-muted-foreground">No closures. Add holidays and days off so nobody can book them.</p>
          )}
          {/* key: remount (clear the fields) once the new closure is in the list */}
          <ActionForm key={closures.length} action={addClosure} submit="Add closure">
            <Field label="Date" name="date" type="date" required />
            <Field label="Reason (optional)" name="reason" placeholder="Public holiday" maxLength={200} />
          </ActionForm>
          </fieldset>
        </TabsContent>

        <TabsContent value="tax" className="grid items-start gap-8 pt-4 lg:grid-cols-2">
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
                    <form action={deleteTaxRate.bind(null, r.id)} className="ml-auto">
                      <Button type="submit" variant="ghost" size="sm" aria-label={`Remove tax rate ${r.name}`}>Remove</Button>
                    </form>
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
          </div>

          <section className="grid gap-3">
            <h2 className="font-medium">Receipt</h2>
            <ActionForm action={saveReceipt} submit="Save receipt">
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
      </Tabs>
    </Panel>
  );
}
