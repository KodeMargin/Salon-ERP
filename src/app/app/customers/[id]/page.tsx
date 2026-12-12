import { parsePhoneNumberFromString } from "libphonenumber-js";
import Link from "next/link";
import { PageHeader, Panel, Tag } from "@/components/page-header";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { requireFeaturePermission } from "@/lib/auth/server";
import { countryOptions, formatPhone } from "@/lib/country";
import { DETAILS_LINK_DAYS, GENDERS, linkExpired, SOURCES } from "@/lib/customer-details";
import { withUser } from "@/lib/db";
import { formatDate, formatDateTime, formatPrice } from "@/lib/format";
import { ALERTS, Alerts, STATUS_LABEL, UPCOMING } from "../../bookings/status";
import { SALE_STATUS, SALE_TONE } from "../../pos/sales/data";
import { anonymiseCustomer, mergeCustomers, saveAlerts, saveConsents, saveCustomerNotes, saveProfile } from "../actions";
import { FORMULA_COLUMNS, FormulaForm, FormulaList } from "../formulas";
import { DetailsLink } from "../details-link";

const CHANNELS = [["email", "Email"], ["sms", "SMS"], ["whatsapp", "WhatsApp"]] as const;
const CONSENT_SOURCE: Record<string, string> = { online_booking: "when booking online", desk: "at the desk", details_form: "on their details form" };
const PHOTO_ERROR: Record<string, string> = {
  missing: "Choose a photo to upload.", "too-big": "The photo can be at most 4 MB.", type: "Upload a PNG, JPEG or WebP image.",
};
/** A select's options from a fixed list, keeping a stored value that isn't in it (e.g. from a merge). */
const opts = (list: string[], current: string | null) =>
  [{ value: "", label: "-" }, ...[...list, ...(current && !list.includes(current) ? [current] : [])].map((v) => ({ value: v, label: v }))];

/** FR-46: visit history, total spent, no-shows, notes; FR-47 erasure; §10 profile, preferences, formulas, consent, merge. */
export default async function CustomerPage({ params, searchParams }: PageProps<"/app/customers/[id]">) {
  const { user, tenant, can, hasFeature } = await requireFeaturePermission("customers", "customers:view");
  const check = "size-4 accent-primary";
  const { id } = await params;
  const photoError = PHOTO_ERROR[String((await searchParams).photo)];
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await withUser(user.id, async (db) => {
    const q = (sql: string, args: unknown[]) => db.query(sql, args).then((r) => r.rows);
    const [[c], [salonRow], bookings, sales, products, formulas, consents, staff] = await Promise.all([
      q(`select c.*, unseal(c.notes) notes, unseal(c.allergies) allergies, unseal(c.sensitivities) sensitivities, c.birthday::text bday, ps.name preferred_staff from customers c left join staff ps on ps.tenant_id = c.tenant_id and ps.id = c.preferred_staff_id
          where c.tenant_id = $1 and c.id = $2`, [tenant.id, id]),
      q("select phone from tenants where id = $1", [tenant.id]),
      q(`select b.id, b.appointment_id, b.start_at, to_char(b.start_at at time zone $3, 'YYYY-MM-DD') local_date, b.status, b.price, v.name service, s.name staff
           from bookings b join services v on v.tenant_id = b.tenant_id and v.id = b.service_id
           join staff s on s.tenant_id = b.tenant_id and s.id = b.staff_id
          where b.tenant_id = $1 and b.customer_id = $2 order by b.start_at desc`, [tenant.id, id, tenant.timezone]),
      // 1.53: RLS returns none without sales:view.
      q("select s.id, s.number, s.created_at, s.status, s.total, sale_owed(s) owed from sales s where s.tenant_id = $1 and s.customer_id = $2 order by s.created_at desc",
        [tenant.id, id]),
      // 1.36: products bought, refunded and voided ones left out.
      q(`select l.name, sum(l.quantity)::int quantity, max(s.created_at) last
           from sale_lines l join sales s on s.tenant_id = l.tenant_id and s.id = l.sale_id
          where s.tenant_id = $1 and s.customer_id = $2 and l.kind = 'product' and s.status <> 'void' and l.refund_id is null
          group by l.name order by max(s.created_at) desc`, [tenant.id, id]),
      q(`select ${FORMULA_COLUMNS} from client_formulas f left join staff fs on fs.id = f.staff_id
          where f.tenant_id = $1 and f.customer_id = $2 order by f.created_at desc`, [tenant.id, id]),
      q("select channel, source, given_at from customer_consents where tenant_id = $1 and customer_id = $2", [tenant.id, id]),
      q("select id, name from staff where tenant_id = $1 and is_active order by sort_order, name", [tenant.id]),
    ]);
    // 1.40: likely duplicates, same name, same phone, or same email before the @.
    const dups = c && !c.anonymised_at && can("customers:delete") ? await q(
      `select id, name, email, phone from customers
        where tenant_id = $1 and id <> $2 and anonymised_at is null
          and (lower(name) = lower($3)
               or ($4::text is not null and email is not null and lower(split_part(email, '@', 1)) = lower(split_part($4, '@', 1)))
               or ($5::text is not null and phone = $5))
        order by name limit 20`, [tenant.id, id, c.name, c.email, c.phone]) : [];
    return { c, salonPhone: salonRow?.phone as string | null | undefined, bookings, sales, products, formulas, consents, staff, dups };
  });
  const { c, salonPhone, bookings, sales, products, formulas, consents, staff, dups } = data;
  if (!c) notFound();
  const completed = bookings.filter((b) => b.status === "completed");
  const spent = completed.reduce((sum, b) => sum + Number(b.price), 0);
  const noShows = bookings.filter((b) => b.status === "no_show").length;
  const balance = sales.reduce((sum, s) => sum + Number(s.owed), 0);
  const live = !c.anonymised_at;
  const canEdit = live && can("customers:update");
  const phoneCountry = (c.phone && parsePhoneNumberFromString(c.phone)?.country)
    || (salonPhone && parsePhoneNumberFromString(salonPhone)?.country)
    || "";
  const visits = [...new Map(bookings.filter((b) => b.status !== "cancelled").map((b) => [b.appointment_id, b])).values()].slice(0, 20);
  // 023: where the customer's own details form stands.
  const filledIn = c.details_submitted_at && `Filled in by the customer on ${formatDateTime(c.details_submitted_at, tenant.timezone)}${c.details_consent_at ? " (data storage consent given)" : ""}.`;
  const detailsStatus = !c.details_token_hash ? filledIn
    : linkExpired(c.details_requested_at)
      ? `The last link expired on ${formatDateTime(new Date(+c.details_requested_at + DETAILS_LINK_DAYS * 86_400_000), tenant.timezone)}.`
      : [`Link made on ${formatDateTime(c.details_requested_at, tenant.timezone)}, not filled in yet.`, filledIn].filter(Boolean).join(" ");

  return (
    <Panel className="grid gap-6">
      <PageHeader title={c.name} back={{ href: "/app/customers", label: "Customers" }} description={
        <p className="flex flex-wrap gap-x-3">
          {c.email && <a href={`mailto:${c.email}`} className="hover:underline">{c.email}</a>}
          {c.phone && <a href={`tel:${c.phone}`} className="hover:underline">{formatPhone(c.phone)}</a>}
          {c.bday && <span>Birthday {formatDate(c.bday)}</span>}
          {c.anonymised_at && <span>Personal data deleted on {formatDateTime(c.anonymised_at, tenant.timezone)}</span>}
        </p>
      }>
        {live && hasFeature("pos") && can("sales:create") && <Link href={`/app/pos?customer=${c.id}`} className={buttonVariants({ variant: "outline" })}>New sale</Link>}
        {live && hasFeature("bookings") && can("bookings:create") && <Link href={`/app/bookings/new?customer=${c.id}`} className={buttonVariants()}>New booking</Link>}
      </PageHeader>

      {/* Wide screens: figures, profile, notes, consent and erasure on the left; formulas and history on the right. */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="grid gap-6">
      {live && (
        <section aria-label="Photo" className="flex flex-wrap items-center gap-4">
          {c.photo_key ? (
            // eslint-disable-next-line @next/next/no-img-element -- served by /api/customer-photo behind RLS; the key in the URL busts the cache
            <img src={`/api/customer-photo?id=${c.id}&v=${c.photo_key.slice(-12)}`} alt={`Photo of ${c.name}`} width={80} height={80} className="size-20 rounded-full object-cover" />
          ) : (
            <span aria-hidden className="grid size-20 place-items-center rounded-full bg-muted text-2xl font-medium">{c.name.charAt(0).toUpperCase()}</span>
          )}
          {canEdit && (
            <div className="grid gap-2 text-sm">
              {/* A plain form to a route handler: up to 4 MB, no client code. */}
              <form action={`/api/customer-photo?id=${c.id}`} method="post" encType="multipart/form-data" className="flex flex-wrap items-center gap-2">
                <input type="file" name="photo" accept="image/png,image/jpeg,image/webp" required aria-label="Photo"
                  className="max-w-56 text-muted-foreground file:mr-2 file:h-8 file:cursor-pointer file:rounded-lg file:border file:border-border file:bg-card file:shadow-[0_1px_2px_rgb(60_20_30/0.05)] file:px-3 file:text-sm file:font-medium file:text-foreground" />
                <Button type="submit" variant="outline" size="sm">{c.photo_key ? "Replace" : "Upload"}</Button>
              </form>
              {c.photo_key && (
                <form action={`/api/customer-photo?id=${c.id}`} method="post" encType="multipart/form-data">
                  <input type="hidden" name="remove" value="1" />
                  <Button type="submit" variant="ghost" size="sm">Remove photo</Button>
                </form>
              )}
              {photoError && <p role="alert" className="text-destructive">{photoError}</p>}
            </div>
          )}
        </section>
      )}

      <dl className="grid grid-cols-3 gap-2 text-center">
        {[["Visits", completed.length], ["Total spent", formatPrice(spent, tenant.currency)], ["No-shows", noShows]].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-muted/50 p-3"><dt className="text-sm text-muted-foreground">{k}</dt><dd className="text-xl font-medium">{v}</dd></div>
        ))}
      </dl>

      {balance > 0 && (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-950">
          Owes <span className="font-medium">{formatPrice(balance, tenant.currency)}</span>. Take payment on the sale below.
        </p>
      )}
      <Alerts alerts={c.alerts} allergies={c.allergies} />
      {c.tags.length > 0 && <p className="flex flex-wrap gap-1">{c.tags.map((t: string) => <Tag key={t} tone="tone-slate">{t}</Tag>)}</p>}
      {canEdit && hasFeature("customer_self_update") && (
        <DetailsLink customerId={c.id} name={c.name} phone={c.phone} email={c.email} salon={tenant.name} status={detailsStatus || null} />
      )}
      {live && (
        <fieldset disabled={!canEdit} className={canEdit ? "contents" : "contents [&_button[type=submit]]:hidden"}>
        <details className="rounded-xl bg-muted/50 p-3" open={!c.phone || (!c.source && !c.tags.length && !c.birthday)}>
          <summary className="cursor-pointer font-medium">Profile and preferences</summary>
          <div className="pt-3">
            <ActionForm action={saveProfile.bind(null, c.id)} submit="Save profile">
              <Field label="Full name" name="name" defaultValue={c.name} required maxLength={100} />
              <Field label="Email" name="email" type="email" defaultValue={c.email ?? ""} maxLength={200} />
              <div data-field className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
                <SelectField label="Country code" name="phoneCountry" options={countryOptions} defaultValue={phoneCountry} />
                <Field label="Phone" name="phone" type="tel" autoComplete="tel" defaultValue={c.phone ? formatPhone(c.phone) : ""} maxLength={30} />
              </div>
              <Field label="Birthday" name="birthday" type="date" defaultValue={c.bday ?? ""} />
              <SelectField label="Gender" name="gender" options={opts(GENDERS, c.gender)} defaultValue={c.gender ?? ""} />
              <SelectField label="How they found you" name="source" options={opts(SOURCES, c.source)} defaultValue={c.source ?? ""} />
              <SelectField label="Preferred stylist" name="preferredStaff" defaultValue={c.preferred_staff_id ?? ""}
                options={[{ value: "", label: "No preference" }, ...staff.map((s) => ({ value: s.id, label: s.name })),
                  ...(c.preferred_staff_id && !staff.some((s) => s.id === c.preferred_staff_id) ? [{ value: c.preferred_staff_id, label: `${c.preferred_staff} (inactive)` }] : [])]} />
              <Field label="Tags" name="tags" maxLength={700} defaultValue={c.tags.join(", ")} placeholder="bridal, colour client" />
              <Field label="Drink" name="drink" maxLength={100} defaultValue={c.drink ?? ""} placeholder="Oat flat white" />
              <Field label="Allergies" name="allergies" maxLength={300} defaultValue={c.allergies ?? ""} placeholder="PPD hair dye" />
              <Field label="Sensitivities" name="sensitivities" maxLength={500} defaultValue={c.sensitivities ?? ""} placeholder="Sensitive scalp, no hot water" />
            </ActionForm>
          </div>
        </details>
        <ActionForm action={saveAlerts.bind(null, c.id)} submit="Save alerts">
          <fieldset className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
            <legend className="mb-2 font-medium">Alerts</legend>
            {ALERTS.map((a) => (
              <label key={a} className="flex items-center gap-2">
                <input type="checkbox" name="alert" value={a} defaultChecked={c.alerts.includes(a)} className={check} /> {a}
              </label>
            ))}
          </fieldset>
          <label className="grid gap-2 text-sm font-medium">
            Other alerts
            <input name="custom" maxLength={400} defaultValue={c.alerts.filter((a: string) => !ALERTS.includes(a)).join(", ")}
              placeholder="Nut allergy, needs a ramp" className="h-9 rounded-lg border border-input bg-card shadow-[0_1px_2px_rgb(60_20_30/0.04)] px-3 font-normal" />
          </label>
        </ActionForm>
        <ActionForm action={saveCustomerNotes.bind(null, c.id)} submit="Save notes">
          <label className="grid gap-2 text-sm font-medium">
            Notes
            <Textarea name="notes" rows={3} maxLength={2000} defaultValue={c.notes ?? ""} placeholder="Notes about this customer" className="font-normal" />
          </label>
        </ActionForm>
        {/* 1.41: marketing only. Booking confirmations and reminders are sent either way. */}
        <ActionForm action={saveConsents.bind(null, c.id)} submit="Save consent">
          <fieldset className="grid gap-2 text-sm">
            <legend className="mb-2 font-medium">Marketing consent</legend>
            {CHANNELS.map(([ch, label]) => {
              const given = consents.find((x) => x.channel === ch);
              return (
                <label key={ch} className="flex flex-wrap items-center gap-2">
                  <input type="checkbox" name="channel" value={ch} defaultChecked={!!given} className={check} /> {label}
                  {given && <span className="text-muted-foreground">· agreed {CONSENT_SOURCE[given.source]}, {formatDateTime(given.given_at, tenant.timezone)}</span>}
                </label>
              );
            })}
          </fieldset>
        </ActionForm>
        </fieldset>
      )}
      {live && can("customers:delete") && (
        <details className="rounded-xl bg-muted/50 p-3">
          <summary className="cursor-pointer font-medium">Merge a duplicate</summary>
          <div className="pt-3">
            <ActionForm action={mergeCustomers.bind(null, c.id)} submit="Merge profiles">
              {dups.length > 0 && (
                <SelectField label="Likely duplicate" name="other" options={[{ value: "", label: "-" }, ...dups.map((d) => ({
                  value: d.id, label: [d.name, d.email, d.phone && formatPhone(d.phone)].filter(Boolean).join(" · "),
                }))]} />
              )}
              <Field label={dups.length ? "Or paste the other profile's link" : "Paste the other profile's link"} name="link" placeholder="…/app/customers/…" />
              <SelectField label="Keep" name="keep" options={[{ value: "this", label: `This profile (${c.name})` }, { value: "other", label: "The other profile" }]} />
              <p className="text-xs text-muted-foreground">
                Moves all bookings, sales, and formulas to the kept profile and deletes the other. This can&apos;t be undone.
              </p>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="confirm" value="yes" required className="size-4 accent-destructive" /> I understand, merge them
              </label>
            </ActionForm>
          </div>
        </details>
      )}
      {live && can("customers:delete") && (
        <section className="grid gap-2 rounded-xl bg-destructive/5 p-4 ring-1 ring-destructive/15">
          <h2 className="font-heading text-xl">Delete personal data</h2>
          <ActionForm action={anonymiseCustomer.bind(null, c.id)} submit="Delete personal data">
            <p className="text-xs text-muted-foreground">
              Permanently erases personal data (GDPR). Visit history remains as “Deleted customer”. This can&apos;t be undone.
            </p>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="confirm" value="yes" required className="size-4 accent-destructive" /> I understand, delete {c.name}&apos;s data
            </label>
          </ActionForm>
        </section>
      )}
      </div>

      <div className="grid gap-6">
      {live && hasFeature("customer_formulas") && (
        <section className="grid gap-2">
          <h2 className="font-heading text-xl">Formulas</h2>
          <FormulaList formulas={formulas} tz={tenant.timezone} canDelete={canEdit} />
          {canEdit && (
            <details className="rounded-xl bg-muted/50 p-3">
              <summary className="cursor-pointer text-sm font-medium">Add a formula</summary>
              <div className="pt-3">
                <FormulaForm customerId={c.id}>
                  <SelectField label="Stylist" name="staffId" options={[{ value: "", label: "-" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} />
                  <SelectField label="Visit" name="appointmentId" options={[{ value: "", label: "-" }, ...visits.map((v) => ({
                    value: v.appointment_id, label: `${formatDateTime(v.start_at, tenant.timezone)} · ${v.service}`,
                  }))]} />
                </FormulaForm>
              </div>
            </details>
          )}
        </section>
      )}
      {hasFeature("pos") && sales.length > 0 && (
        <section className="grid gap-2">
          <h2 className="font-heading text-xl">Sales</h2>
          <ul className="grid gap-1">
            {sales.map((s) => (
              <li key={s.id}>
                <Link href={`/app/pos/sales/${s.id}`} className="flex flex-wrap items-center gap-2 rounded-md p-1 text-sm hover:bg-muted">
                  <span className="font-medium">Invoice {s.number}</span>
                  {formatDateTime(s.created_at, tenant.timezone)} · {formatPrice(s.total, tenant.currency)}
                  <Tag tone={SALE_TONE[s.status]}>{SALE_STATUS[s.status]}</Tag>
                  {Number(s.owed) > 0 && <span className="ml-auto text-destructive">{formatPrice(s.owed, tenant.currency)} owed</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {products.length > 0 && (
        <section className="grid gap-2">
          <h2 className="font-heading text-xl">Products bought</h2>
          <ul className="grid gap-1 text-sm">
            {products.map((p) => (
              <li key={p.name} className="flex gap-2 p-1">
                <span className="font-medium">{p.name}</span>{p.quantity > 1 && ` × ${p.quantity}`}
                <span className="ml-auto text-muted-foreground">last {formatDateTime(p.last, tenant.timezone)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="grid gap-2">
        <h2 className="font-heading text-xl">History</h2>
        {bookings.length === 0 && <p className="text-muted-foreground">No bookings.</p>}
        <ul className="grid gap-1">
          {bookings.map((b) => (
            <li key={b.id}>
              <Link href={`/app/bookings/${b.id}`} scroll={false} className="flex flex-wrap items-center gap-2 rounded-md p-1 text-sm hover:bg-muted">
                <span className="font-medium">{formatDateTime(b.start_at, tenant.timezone)}</span>
                {b.service} with {b.staff} · {formatPrice(b.price, tenant.currency)}
                <Badge variant={UPCOMING.includes(b.status) ? "default" : "secondary"}>{STATUS_LABEL[b.status]}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      </div>
      </div>
    </Panel>
  );
}
