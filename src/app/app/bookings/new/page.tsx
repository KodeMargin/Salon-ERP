import { parsePhoneNumberFromString } from "libphonenumber-js";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { requirePermission } from "@/lib/auth/server";
import { localDate } from "@/lib/availability";
import { countries } from "@/lib/country";
import { withUser } from "@/lib/db";
import { formatDuration } from "@/lib/format";
import { createManualBooking } from "../actions";

const countryOptions = [
  { value: "", label: "International (+…)" },
  ...countries.map((c) => ({ value: c.code, label: `${c.flag} ${c.name} ${c.callingCode}` })),
];

/** FR-39: walk-in or phone booking. */
export default async function NewBookingPage() {
  const { user, tenant } = await requirePermission("bookings:create");
  const { services, staff, country } = await withUser(user.id, async (c) => {
    const [{ rows: services }, { rows: staff }, { rows: [t] }] = await Promise.all([
      c.query("select id, name, duration_min, is_active from services where tenant_id = $1 order by category nulls last, sort_order, name", [tenant.id]),
      c.query("select id, name from staff where tenant_id = $1 and is_active order by sort_order, name", [tenant.id]),
      c.query("select phone from tenants where id = $1", [tenant.id]),
    ]);
    return { services, staff, country: t.phone ? parsePhoneNumberFromString(t.phone)?.country ?? "" : "" };
  });
  if (!services.length || !staff.length) return <p className="text-muted-foreground">Add services and staff first.</p>;

  return (
    <div className="mx-auto grid max-w-lg gap-4">
      <h1 className="font-heading text-3xl">New booking</h1>
      <ActionForm action={createManualBooking} submit="Add booking">
        <SelectField label="Service" name="serviceId" options={services.map((s) => ({ value: s.id, label: `${s.name} (${formatDuration(s.duration_min)})${s.is_active ? "" : " · hidden"}` }))} />
        <SelectField label="Staff" name="staffId" options={staff.map((s) => ({ value: s.id, label: s.name }))} />
        <div className="grid grid-cols-2 gap-2">
          <Field label="Date" name="date" type="date" defaultValue={localDate(new Date(), tenant.timezone)} required />
          <Field label="Time" name="time" type="time" required />
        </div>
        <Field label="Customer name" name="name" required maxLength={100} />
        <Field label="Email (optional, sends a confirmation)" name="email" type="email" maxLength={200} />
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
          <SelectField label="Country" name="phoneCountry" options={countryOptions} defaultValue={country} />
          <Field label="Phone (optional)" name="phone" type="tel" maxLength={30} />
        </div>
        <Field label="Note (optional)" name="note" maxLength={500} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="override" className="size-4 accent-primary" /> Book anyway if the staff member isn&apos;t free
        </label>
        <p className="text-xs text-muted-foreground">Times are in {tenant.timezone.replaceAll("_", " ")}. Existing customers are matched by email, then phone.</p>
      </ActionForm>
    </div>
  );
}
