import { parsePhoneNumberFromString } from "libphonenumber-js";
import { Plus } from "lucide-react";
import Link from "next/link";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { FormDialog } from "@/components/form-dialog";
import { PageHeader, Panel, Tag, StickyHead } from "@/components/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireFeaturePermission } from "@/lib/auth/server";
import { countryOptions, formatPhone } from "@/lib/country";
import { withUser } from "@/lib/db";
import { formatDateTime, formatPrice } from "@/lib/format";
import { createCustomer } from "./actions";

/** Whitelisted ORDER BY per ?sort (never the raw value). */
const SORTS: Record<string, { label: string; sql: string }> = {
  name: { label: "Name", sql: "c.name, c.id" },
  recent: { label: "Last visit, newest", sql: "last_visit desc nulls last, c.name" },
  spent: { label: "Total spent, highest", sql: "spent desc, c.name" },
  visits: { label: "Visits, most", sql: "visits desc, c.name" },
  new: { label: "Newest customers", sql: "c.created_at desc" },
};
const field = "h-9 rounded-lg border border-input bg-card shadow-[0_1px_2px_rgb(60_20_30/0.04)] px-2 text-sm";

/** FR-45: list + search on name, email or phone. 1.39: filter by tag, last visit and spend; sort. */
export default async function CustomersPage({ searchParams }: PageProps<"/app/customers">) {
  const { user, tenant, can, hasFeature } = await requireFeaturePermission("customers", "customers:view");
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).trim().slice(0, 100) : "");
  const q = one("q");
  const digits = q.replace(/[^\d+]/g, ""); // phones are E.164: "077 123" searches "77123" (trunk 0 dropped below)
  const date = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(one(k)) ? one(k) : null);
  const money = (k: string) => (/^\d{1,8}(\.\d{1,2})?$/.test(one(k)) ? one(k) : null);
  const f = { tag: one("tag") || null, from: date("from"), to: date("to"), min: money("min"), max: money("max") };
  const sort = SORTS[one("sort")] ? one("sort") : "name";
  const filtered = Object.values(f).some(Boolean);

  const { rows, tags, salonCountry } = await withUser(user.id, async (c) => {
    // ponytail: ilike scan and spend summed per request; add a pg_trgm index or a stats table if a salon passes ~50k customers.
    const [{ rows }, { rows: tags }, { rows: [salon] }] = await Promise.all([
      c.query(
        `select c.id, c.name, c.email, c.phone, c.tags,
                count(*) filter (where b.status = 'completed') visits, count(*) filter (where b.status = 'no_show') no_shows,
                max(b.start_at) filter (where b.status = 'completed') last_visit,
                coalesce(sum(b.price) filter (where b.status = 'completed'), 0) spent
           from customers c left join bookings b on b.tenant_id = c.tenant_id and b.customer_id = c.id
          where c.tenant_id = $1 and c.anonymised_at is null
            and ($2 = '' or c.name ilike $3 or c.email ilike $3 or c.phone ilike $4)
            and ($5::text is null or $5 = any(c.tags))
          group by c.id
         having ($6::date is null or max(b.start_at) filter (where b.status = 'completed') >= $6::date::timestamp at time zone $10)
            and ($7::date is null or max(b.start_at) filter (where b.status = 'completed') < ($7::date + 1)::timestamp at time zone $10)
            and ($8::numeric is null or coalesce(sum(b.price) filter (where b.status = 'completed'), 0) >= $8)
            and ($9::numeric is null or coalesce(sum(b.price) filter (where b.status = 'completed'), 0) <= $9)
          order by ${SORTS[sort].sql} limit 200`,
        [tenant.id, q, `%${q.replace(/[\\%_]/g, "\\$&")}%`, digits ? `%${digits.replace(/^0+/, "")}%` : null,
          f.tag, f.from, f.to, f.min, f.max, tenant.timezone],
      ),
      c.query("select distinct unnest(tags) tag from customers where tenant_id = $1 and anonymised_at is null order by 1", [tenant.id]),
      c.query("select phone from tenants where id = $1", [tenant.id]),
    ]);
    return {
      rows,
      tags: tags.map((t) => t.tag as string),
      salonCountry: salon?.phone ? parsePhoneNumberFromString(salon.phone)?.country ?? "" : "",
    };
  });

  return (
    <div className="grid gap-3">
      <StickyHead>
      <PageHeader title="Customers">
        {can("customers:update") && (
          <FormDialog label={<><Plus className="size-4" /> Add customer</>} title="Add customer" description="Create a client profile directly without a booking.">
            <ActionForm action={createCustomer} submit="Add customer">
              <Field label="Full name" name="name" placeholder="e.g. Nethmi Perera" required maxLength={100} />
              <Field label="Email" name="email" type="email" placeholder="name@example.com" maxLength={200} />
              <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
                <SelectField label="Country code" name="phoneCountry" options={countryOptions} defaultValue={salonCountry} />
                <Field label="Phone" name="phone" type="tel" placeholder="77 123 4567" maxLength={30} />
              </div>
              <Field label="Notes (optional)" name="notes" placeholder="Preferences, referral, etc." maxLength={2000} />
            </ActionForm>
          </FormDialog>
        )}
        {hasFeature("data_import") && can("customers:update") &&
          <Link href="/app/settings/import?kind=clients" className={buttonVariants({ variant: "outline" })}>Import CSV</Link>}
        {hasFeature("customer_export") && can("customers:export") && <a href="/app/customers/export" download className={buttonVariants({ variant: "outline" })}>Export CSV</a>}
      </PageHeader>
      <form className="grid gap-3">
        <div className="flex max-w-xl flex-wrap gap-2">
          <Input name="q" type="search" placeholder="Name, email or phone" defaultValue={q} aria-label="Search customers" className="min-w-48 flex-1" />
          <SelectField label="Sort by" hideLabel name="sort" defaultValue={sort} className="w-48"
            options={Object.entries(SORTS).map(([k, s]) => ({ value: k, label: s.label }))} />
          <Button type="submit" variant="outline">Search</Button>
        </div>
        <details open={filtered} className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Filters{filtered && " (on)"}</summary>
          <div className="flex flex-wrap items-end gap-3 pt-2">
            <SelectField label="Tag" name="tag" defaultValue={f.tag ?? ""} className="w-44 gap-1"
              options={[{ value: "", label: "Any" }, ...tags.map((t) => ({ value: t, label: t }))]} />
            <label className="grid gap-1">Last visit from<input type="date" name="from" defaultValue={f.from ?? ""} className={field} /></label>
            <label className="grid gap-1">to<input type="date" name="to" defaultValue={f.to ?? ""} className={field} /></label>
            <label className="grid gap-1">Spent at least<input type="number" name="min" min={0} step="0.01" defaultValue={f.min ?? ""} className={`${field} w-28`} /></label>
            <label className="grid gap-1">at most<input type="number" name="max" min={0} step="0.01" defaultValue={f.max ?? ""} className={`${field} w-28`} /></label>
            <Button type="submit" variant="outline" size="sm">Apply</Button>
            {filtered && <Link href={`/app/customers${q ? `?q=${encodeURIComponent(q)}` : ""}`} className="text-muted-foreground underline">Clear filters</Link>}
          </div>
        </details>
      </form>
      </StickyHead>
      <Panel className="grid gap-4">
      {rows.length === 0 ? <p className="text-muted-foreground">{q || filtered ? "No customers match." : "No customers yet. They're added when someone books."}</p> : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead><TableHead>Email</TableHead><TableHead>Phone</TableHead><TableHead className="text-right">Visits</TableHead>
              <TableHead className="text-right">Spent</TableHead><TableHead className="text-right">No-shows</TableHead><TableHead>Last visit</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <Link href={`/app/customers/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                  {c.tags.length > 0 && <span className="ml-2 inline-flex flex-wrap gap-1">{c.tags.map((t: string) => <Tag key={t} tone="tone-slate">{t}</Tag>)}</span>}
                </TableCell>
                <TableCell>{c.email}</TableCell>
                <TableCell>{c.phone && formatPhone(c.phone)}</TableCell>
                <TableCell className="text-right">{c.visits}</TableCell>
                <TableCell className="text-right">{formatPrice(c.spent, tenant.currency)}</TableCell>
                <TableCell className="text-right">{c.no_shows}</TableCell>
                <TableCell>{c.last_visit && formatDateTime(c.last_visit, tenant.timezone)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {rows.length === 200 && <p className="text-sm text-muted-foreground">Showing the first 200. Search or filter to narrow it down.</p>}
      </Panel>
    </div>
  );
}
