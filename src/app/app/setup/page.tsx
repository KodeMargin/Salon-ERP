import { parsePhoneNumberFromString } from "libphonenumber-js";
import Link from "next/link";
import { ActionForm, Field, SelectField, SuggestField } from "@/components/action-form";
import { PageHeader, Panel, Segmented } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/server";
import { countryOptions, formatPhone } from "@/lib/country";
import { withUser } from "@/lib/db";
import { formatPrice, tzOptions } from "@/lib/format";
import { MENU_CATEGORIES } from "@/lib/service-menu";
import { addTaxRate, saveTaxMode } from "../settings/actions";
import { HoursForm } from "../settings/hours-form";
import { addQuickService, addQuickStaff, saveBasics } from "./actions";

const STEPS = [["details", "Your salon"], ["hours", "Opening hours"], ["services", "Services"], ["staff", "Staff"], ["tax", "Tax"]] as const;
const currencyNames = new Intl.DisplayNames(["en"], { type: "currency" });
const currencyOptions = Intl.supportedValuesOf("currency").map((c) => ({ value: c, label: `${c} — ${currencyNames.of(c)}` }));

/** 1.02: the guided setup after signing up. Each step saves on its own; every step can be skipped and done later in Settings. */
export default async function SetupPage({ searchParams }: PageProps<"/app/setup">) {
  const { user, tenant } = await requirePermission("settings:update");
  const sp = await searchParams;
  const i = Math.max(0, STEPS.findIndex(([k]) => k === sp.step));
  const step = STEPS[i][0], next = STEPS[i + 1];
  const { t, hours, services, staff, rates } = await withUser(user.id, async (c) => {
    const [t, hours, services, staff, rates] = await Promise.all([
      c.query("select name, phone, address, timezone, currency, prices_include_tax from tenants where id = $1", [tenant.id]),
      c.query("select weekday, to_char(open_time, 'HH24:MI') open, to_char(close_time, 'HH24:MI') close from business_hours where tenant_id = $1 order by open_time", [tenant.id]),
      c.query("select id, name, duration_min, price from services where tenant_id = $1 order by sort_order", [tenant.id]),
      c.query("select id, name from staff where tenant_id = $1 order by sort_order", [tenant.id]),
      c.query("select id, name, rate::float8 rate from tax_rates where tenant_id = $1 order by name", [tenant.id]),
    ]);
    return { t: t.rows[0], hours: hours.rows, services: services.rows, staff: staff.rows, rates: rates.rows };
  });

  return (
    <Panel className="grid gap-6">
      <PageHeader title="Set up your salon" description={`Step ${i + 1} of ${STEPS.length}. Skip anything and come back to it in Settings.`}>
        <Segmented label="Setup steps" options={STEPS.map(([k, label]) => ({ href: `/app/setup?step=${k}`, label, active: k === step }))} />
      </PageHeader>

      <div className="grid max-w-3xl gap-6">
        {step === "details" && (
          <ActionForm action={saveBasics} submit="Save">
            <Field label="Salon name" name="name" defaultValue={t.name} required maxLength={100} />
            <div data-field className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
              <SelectField label="Country code" name="phoneCountry" options={countryOptions} defaultValue={t.phone ? parsePhoneNumberFromString(t.phone)?.country ?? "" : ""} />
              <Field label="Phone" name="phone" type="tel" defaultValue={t.phone ? formatPhone(t.phone) : ""} />
            </div>
            <Field label="Address" name="address" defaultValue={t.address ?? ""} maxLength={300} />
            <SelectField label="Time zone" name="timezone" options={tzOptions(t.timezone)} defaultValue={t.timezone} />
            <SelectField label="Currency" name="currency" options={currencyOptions} defaultValue={t.currency.trim()} />
          </ActionForm>
        )}

        {step === "hours" && <HoursForm hours={hours} timezone={t.timezone} />}

        {step === "services" && <>
          <List empty="No services yet. Add what customers can book." items={services.map((s) => `${s.name} · ${s.duration_min} min · ${formatPrice(s.price, t.currency)}`)} />
          <ActionForm key={services.length} action={addQuickService} submit="Add service">
            <Field label="Service" name="name" placeholder="Cut & blow-dry" required maxLength={100} />
            <SuggestField label="Category (optional)" name="category" suggestions={MENU_CATEGORIES} placeholder="Pick or type, e.g. Nails" maxLength={50}
              newHint="Not in the list yet: it becomes a new category." />
            <Field label="Minutes" name="duration" type="number" min={5} max={720} step={5} defaultValue={45} required />
            <Field label={`Price (${t.currency.trim()})`} name="price" type="number" inputMode="decimal" min={0} step={0.01} required />
          </ActionForm>
          <p className="text-sm text-muted-foreground">Offer many kinds of service? Tick them from the ready-made salon menu on the <Link className="underline" href="/app/services">Services</Link> page. Add-ons, packages and prices by level are there too.</p>
        </>}

        {step === "staff" && <>
          <List empty="No staff yet. Add everyone who takes bookings, including you if you do." items={staff.map((s) => s.name)} />
          <ActionForm key={staff.length} action={addQuickStaff} submit="Add staff member">
            <Field label="Name" name="name" required maxLength={100} />
            <Field label="Email (optional; for their booking alerts)" name="email" type="email" />
          </ActionForm>
          <p className="text-sm text-muted-foreground">
            Each new staff member does every service and works your opening hours; change that on the <Link className="underline" href="/app/staff">Staff</Link> page.
            Give them a login from <Link className="underline" href="/app/team">Team</Link>.
          </p>
        </>}

        {step === "tax" && <>
          <ActionForm action={saveTaxMode} submit="Save">
            <SelectField label="Your prices" name="pricesIncludeTax" defaultValue={t.prices_include_tax ? "yes" : "no"} options={[
              { value: "yes", label: "Include tax (tax is worked out of the price)" },
              { value: "no", label: "Exclude tax (tax is added at checkout)" },
            ]} />
          </ActionForm>
          <List empty="No tax rates. Skip this if you don't charge tax." items={rates.map((r) => `${r.name} ${r.rate}%`)} />
          <ActionForm key={rates.length} action={addTaxRate} submit="Add tax rate">
            <Field label="Name" name="name" placeholder="VAT" required maxLength={50} />
            <Field label="Rate (%)" name="rate" type="number" inputMode="decimal" min={0} max={99.99} step={0.01} required />
          </ActionForm>
          <p className="text-sm text-muted-foreground">Pick a rate on each service it applies to, on the Services page.</p>
        </>}

        <div className="flex gap-2 border-t pt-4">
          {next
            ? <Link href={`/app/setup?step=${next[0]}`} className={buttonVariants()}>Next: {next[1]} →</Link>
            : <Link href="/app" className={buttonVariants()}>Finish</Link>}
        </div>
      </div>
    </Panel>
  );
}

function List({ items, empty }: { items: string[]; empty: string }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return <ul className="grid gap-1 text-sm">{items.map((s, i) => <li key={i} className="border-t pt-1">{s}</li>)}</ul>;
}
