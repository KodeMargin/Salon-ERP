import { parsePhoneNumberFromString } from "libphonenumber-js";
import { z } from "zod";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { requireFeaturePermission } from "@/lib/auth/server";
import { localDate } from "@/lib/availability";
import { countryOptions } from "@/lib/country";
import { withUser } from "@/lib/db";
import { formatDuration, formatPrice } from "@/lib/format";
import { createManualBooking } from "../actions";
import { CustomerPicker, type PickerCustomer } from "./customer-picker";

const REPEAT = [{ value: "0", label: "Doesn’t repeat" }, ...[1, 2, 3, 4, 6, 8].map((n) => ({ value: String(n), label: n === 1 ? "Every week" : `Every ${n} weeks` }))];

type SP = Record<string, string | string[] | undefined>;
const one = (v: SP[string]) => (typeof v === "string" ? v : undefined);

/**
 * FR-39 / 1.21-1.23: walk-in or phone booking of up to four services (or packages) back to back. Shared by the full page and
 * the modal. Prefilled from the URL: ?date&time&staff (calendar click), ?walkin=1 (now, next free stylist), ?customer=id.
 */
export async function NewBookingForm({ sp }: { sp: SP }) {
  const { user, tenant, hasFeature } = await requireFeaturePermission("bookings", "bookings:create");
  const posOn = hasFeature("pos");
  const customerId = z.uuid().safeParse(one(sp.customer)).data;
  const { services, bundles, staff, country, customer, customers } = await withUser(user.id, async (c) => {
    const { rows: [row] } = await c.query<{
      services: { id: string; name: string; duration_min: number; is_active: boolean; is_addon: boolean }[];
      bundles: { id: string; name: string; price: string }[];
      staff: { id: string; name: string }[];
      tenant_phone: string | null;
      customer: PickerCustomer | null;
      customers: PickerCustomer[];
    }>(
      `select
         coalesce((
           select json_agg(row_to_json(x)) from (
             select v.id, v.name, v.duration_min, v.is_active, v.is_addon
               from services v
               left join service_categories c on c.tenant_id = v.tenant_id and c.id = v.category_id
              where v.tenant_id = $1
              order by v.is_addon, c.sort_order nulls last, v.sort_order, v.name
           ) x
         ), '[]'::json) services,
         coalesce((
           select json_agg(row_to_json(x)) from (
             select id, name, price from bundles
              where tenant_id = $1 and is_active order by sort_order, name
           ) x
         ), '[]'::json) bundles,
         coalesce((
           select json_agg(row_to_json(x)) from (
             select id, name from staff
              where tenant_id = $1 and is_active order by sort_order, name
           ) x
         ), '[]'::json) staff,
         (select phone from tenants where id = $1) tenant_phone,
         case when $2::uuid is null then null else (
           select row_to_json(x) from (
             select c.id, c.name, c.email, c.phone, c.alerts, unseal(c.allergies) allergies, c.preferred_staff_id,
                    ${posOn ? "coalesce((select sum(sale_owed(s)) from sales s where s.tenant_id = c.tenant_id and s.customer_id = c.id and s.status in ('paid','part_paid')), 0)::float8" : "0::float8"} owed
               from customers c where c.tenant_id = $1 and c.id = $2 and c.anonymised_at is null
           ) x
         ) end customer,
         coalesce((
           select json_agg(row_to_json(x)) from (
             select c.id, c.name, c.email, c.phone, c.alerts, unseal(c.allergies) allergies, c.preferred_staff_id,
                    ${posOn ? "coalesce((select sum(sale_owed(s)) from sales s where s.tenant_id = c.tenant_id and s.customer_id = c.id and s.status in ('paid','part_paid')), 0)::float8" : "0::float8"} owed
               from customers c where c.tenant_id = $1 and c.anonymised_at is null
              order by c.name limit 500
           ) x
         ), '[]'::json) customers`,
      [tenant.id, customerId ?? null],
    );
    return {
      services: row.services,
      bundles: row.bundles,
      staff: row.staff,
      customer: row.customer,
      customers: row.customers,
      country: row.tenant_phone ? parsePhoneNumberFromString(row.tenant_phone)?.country ?? "" : "",
    };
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
    ...(row ? [{ value: "same", label: "Same as above" }] : []),
    ...staff.map((s) => ({ value: s.id, label: s.name })),
  ];

  return (
    <ActionForm action={createManualBooking} submit={walkIn ? "Check in walk-in" : "Add booking"}>
      {walkIn && <input type="hidden" name="walkIn" value="1" />}
      <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-2">
        <SelectField
          label="Service"
          name="item_0"
          options={items}
          defaultValue=""
          placeholder="Select a service"
          required
        />
        <SelectField
          label="Staff"
          name="staff_0"
          options={staffOptions(0)}
          defaultValue={staffId}
        />
      </div>
      <details className="rounded-xl bg-muted/50 p-3">
        <summary className="cursor-pointer text-sm font-medium">Add more services</summary>
        <div className="grid gap-3 pt-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-2">
              <SelectField
                label={`Service ${i + 1}`}
                name={`item_${i}`}
                options={[{ value: "", label: "None" }, ...items]}
                defaultValue=""
                placeholder="Add another service"
              />
              <SelectField
                label="Staff"
                name={`staff_${i}`}
                options={staffOptions(i)}
                defaultValue="same"
              />
            </div>
          ))}
        </div>
      </details>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
        <Field label="Date" name="date" type="date" defaultValue={date} required />
        <Field label="Time" name="time" type="time" defaultValue={time} required />
      </div>
      <CustomerPicker
        customers={customers}
        initial={customer}
        country={country}
        countryOptions={countryOptions}
        currency={tenant.currency}
        walkIn={walkIn}
      />
      <Field label="Note" name="note" placeholder="Allergies, preferred style, or special requests" maxLength={500} />
      <details className="rounded-xl bg-muted/50 p-3">
        <summary className="cursor-pointer text-sm font-medium">Repeat</summary>
        <div className="grid gap-2 pt-3">
          <SelectField label="Repeats" name="repeatWeeks" options={REPEAT} />
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
            <Field label="Number of visits" name="repeatCount" type="number" placeholder="e.g. 4" min={2} max={52} />
            <Field label="Or until" name="repeatUntil" type="date" />
          </div>
        </div>
      </details>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="override" className="size-4 accent-primary" /> Book anyway if staff isn&apos;t free
      </label>
    </ActionForm>
  );
}
