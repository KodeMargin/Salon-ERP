import Link from "next/link";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { createTenant, impersonate, setSubscription } from "../actions";

const STATUSES = ["trial", "active", "paused", "cancelled"].map((s) => ({ value: s, label: s }));
const tzOptions = Intl.supportedValuesOf("timeZone").map((z) => ({ value: z, label: z.replaceAll("_", " ") }));
const currencyOptions = Intl.supportedValuesOf("currency").map((c) => ({ value: c, label: c }));

/** FR-03/04/05: every salon, create, change subscription status, log in as owner. */
export default async function TenantsPage() {
  const admin = await requireAdmin();
  const { rows } = await pool.query(
    `select t.id, t.slug, t.name, t.subscription_status, t.created_at,
            (select string_agg(u.email, ', ') from tenant_members m join neon_auth."user" u on u.id = m.user_id
              where m.tenant_id = t.id and m.role = 'owner') owners,
            (select count(*) from bookings b where b.tenant_id = t.id) bookings
       from tenants t order by t.created_at desc`,
  );

  return (
    <main className="mx-auto grid w-full max-w-5xl gap-6 p-4">
      <h1 className="font-heading text-3xl">Salons <span className="text-base text-muted-foreground">· admin {admin.email}</span></h1>
      <Table>
        <TableHeader>
          <TableRow><TableHead>Salon</TableHead><TableHead>Owner</TableHead><TableHead className="text-right">Bookings</TableHead><TableHead>Status</TableHead><TableHead /></TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((t) => (
            <TableRow key={t.id}>
              <TableCell><Link href={`/${t.slug}`} className="font-medium hover:underline">{t.name}</Link> <span className="text-muted-foreground">/{t.slug}</span></TableCell>
              <TableCell>{t.owners ?? <span className="text-muted-foreground">invite pending</span>}</TableCell>
              <TableCell className="text-right">{t.bookings}</TableCell>
              <TableCell>
                <form action={setSubscription.bind(null, t.id)} className="flex items-center gap-1">
                  <select name="status" defaultValue={t.subscription_status} aria-label={`Status of ${t.name}`} className="h-7 rounded-md border border-input bg-transparent px-1 text-sm">
                    {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                  <Button type="submit" size="xs" variant="outline">Set</Button>
                </form>
              </TableCell>
              <TableCell>{t.owners && <ActionForm action={impersonate.bind(null, t.id)} submit="Log in as owner"><></></ActionForm>}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <section className="grid max-w-lg gap-4 rounded-lg border p-4">
        <h2 className="font-heading text-xl">New salon</h2>
        <p className="text-sm text-muted-foreground">Creates an empty salon. For a full preview (services, staff, demo bookings) use <code>npm run create-tenant</code>.</p>
        <ActionForm key={rows.length} action={createTenant} submit="Create salon">
          <Field label="Name" name="name" required maxLength={100} />
          <Field label="Slug (booking page address)" name="slug" required pattern="[a-z0-9\-]{3,40}" placeholder="glamstudio" />
          <SelectField label="Time zone" name="timezone" options={tzOptions} defaultValue="America/New_York" />
          <SelectField label="Currency" name="currency" options={currencyOptions} defaultValue="USD" />
          <Field label="Owner email (optional, sends an invite)" name="ownerEmail" type="email" />
        </ActionForm>
      </section>
    </main>
  );
}
