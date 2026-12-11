import { parsePhoneNumberFromString } from "libphonenumber-js";
import Link from "next/link";
import { z } from "zod";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { requireFeaturePermission } from "@/lib/auth/server";
import { localDate } from "@/lib/availability";
import { countryOptions } from "@/lib/country";
import { withUser } from "@/lib/db";
import { formatDuration, formatPrice } from "@/lib/format";
import { createManualBooking } from "../actions";
import { Alerts } from "../status";

const REPEAT = [{ value: "0", label: "Doesn’t repeat" }, ...[1, 2, 3, 4, 6, 8].map((n) => ({ value: String(n), label: n === 1 ? "Every week" : `Every ${n} weeks` }))];

type SP = Record<string, string | string[] | undefined>;
const one = (v: SP[string]) => (typeof v === "string" ? v : undefined);

/**
 * FR-39 / 1.21-1.23: walk-in or phone booking of up to four services (or packages) back to back. Shared by the full page and
 * the modal. Prefilled from the URL: ?date&time&staff (calendar click), ?walkin=1 (now, next free stylist), ?customer=id.
 */
export async function NewBookingForm({ sp }: { sp: SP }) {
  const { user, tenant } = await requireFeaturePermission("bookings", "bookings:create");
  const customerId = z.uuid().safeParse(one(sp.customer)).data;
  const { services, bundles, staff, country, customer } = await withUser(user.id, async (c) => {
    const [{ rows: services }, { rows: bundles }, { rows: staff }, { rows: [t] }, { rows: [customer] }] = await Promise.all([
      c.query(
        `select v.id, v.name, v.duration_min, v.is_active, v.is_addon from services v
           left join service_categories c on c.tenant_id = v.tenant_id and c.id = v.category_id
          where v.tenant_id = $1 order by v.is_addon, c.sort_order nulls last, v.sort_order, v.name`, [tenant.id]),
      c.query("select id, name, price from bundles where tenant_id = $1 and is_active order by sort_order, name", [tenant.id]),
      c.query("select id, name from staff where tenant_id = $1 and is_active order by sort_order, name", [tenant.id]),
      c.query("select phone from tenants where id = $1", [tenant.id]),
      c.query("select id, name, email, phone, alerts, unseal(allergies) allergies, preferred_staff_id from customers where tenant_id = $1 and id = $2 and anonymised_at is null", [tenant.id, customerId ?? null]),
    ]);
    return { services, bundles, staff, customer, country: t.phone ? parsePhoneNumberFromString(t.phone)?.country ?? "" : "" };
  });
  if (!services.length || !staff.length) return <p className="text-muted-foreground">Add services and staff first.</p>;

  const walkIn = sp.walkin === "1";
  // A walk-in starts now, rounded down to 5 minutes.
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: tenant.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  const nowRounded = `${now.slice(0, 3)}${String(Math.floor(Number(now.slice(3)) / 5) * 5).padStart(2, "0")}`;
  const date = z.iso.date().safeParse(one(sp.date)).data ?? localDate(new Date(), tenant.timezone);
  const time = /^\d{2}:\d{2}$/.test(one(sp.time) ?? "") ? one(sp.time) : walkIn ? nowRounded : undefined;
  // 1.37: the customer's preferred stylist, unless the calendar click picked a column.
  const staffId = [one(sp.staff), customer?.preferred_staff_id].find((id) => staff.some((s) => s.id === id)) ?? "any";

  const items = [
    ...services.map((s) => ({ value: s.id, label: `${s.is_addon ? "Add-on: " : ""}${s.name} (${formatDuration(s.duration_min)})${s.is_active ? "" : " · hidden"}` })),
    ...bundles.map((b) => ({ value: `b:${b.id}`, label: `Package: ${b.name} (${formatPrice(b.price, tenant.currency)})` })),
  ];
  const staffOptions = (row: number) => [
    { value: "any", label: row === 0 && walkIn ? "Next free stylist" : "Any available" },
    ...(row ? [{ value: "same", label: "Same as the line above" }] : []),
    ...staff.map((s) => ({ value: s.id, label: s.name })),
  ];

  return (
    <ActionForm action={createManualBooking} submit="Add booking">
      {customer && <Alerts alerts={customer.alerts} allergies={customer.allergies} />}
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-2">
          <SelectField label={i ? `Then (optional)` : "Service"} name={`item_${i}`} options={i ? [{ value: "", label: "-" }, ...items] : items} />
          <SelectField label="Staff" name={`staff_${i}`} options={staffOptions(i)} defaultValue={i ? "same" : staffId} />
        </div>
      ))}
      <p className="text-xs text-muted-foreground">Services run back to back. Add-ons usually go with “Same as the line above”.</p>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Date" name="date" type="date" defaultValue={date} required />
        <Field label="Time" name="time" type="time" defaultValue={time} required />
      </div>
      {customer ? (
        <p className="text-sm">
          For <span className="font-medium">{customer.name}</span>{customer.email && ` · ${customer.email}`}
          <input type="hidden" name="customerId" value={customer.id} />
          {" · "}<Link href="/app/bookings/new" className="underline">Someone else</Link>
        </p>
      ) : (
        <>
          <Field label="Customer name" name="name" required maxLength={100} />
          <Field label="Email (optional, sends a confirmation)" name="email" type="email" maxLength={200} />
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
            <SelectField label="Country code" name="phoneCountry" options={countryOptions} defaultValue={country} />
            <Field label="Phone (optional)" name="phone" type="tel" maxLength={30} />
          </div>
        </>
      )}
      {/* The schema expects every contact field; with a known customer they're blank and unused. */}
      {customer && ["name", "email", "phone", "phoneCountry"].map((n) => <input key={n} type="hidden" name={n} value="" />)}
      <Field label="Note (optional)" name="note" maxLength={500} />
      <details className="rounded-xl bg-muted/50 p-3">
        <summary className="cursor-pointer text-sm font-medium">Repeat</summary>
        <div className="grid gap-2 pt-3">
          <SelectField label="Repeats" name="repeatWeeks" options={REPEAT} />
          <div className="grid grid-cols-2 gap-2">
            <Field label="Number of visits" name="repeatCount" type="number" min={2} max={52} />
            <Field label="Or until" name="repeatUntil" type="date" />
          </div>
          <p className="text-xs text-muted-foreground">Every visit is booked now (at most 52). Dates that aren’t free are listed and skipped.</p>
        </div>
      </details>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="override" className="size-4 accent-primary" /> Book anyway if the staff member isn&apos;t free
      </label>
      <p className="text-xs text-muted-foreground">Times are in {tenant.timezone.replaceAll("_", " ")}. Existing customers are matched by email, then phone.</p>
    </ActionForm>
  );
}
