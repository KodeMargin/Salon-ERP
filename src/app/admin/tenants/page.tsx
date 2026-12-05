import { SelectField } from "@/components/action-form";
import Link from "next/link";
import { PageHeader, Panel, StickyHead } from "@/components/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { STATUSES, StatusBadge } from "../status";

/** FR-03/04: every salon, searchable by name or slug, filterable by subscription status. */
export default async function TenantsPage({ searchParams }: PageProps<"/admin/tenants">) {
  await requireAdmin();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const status = STATUSES.find((s) => s === sp.status) ?? "";
  // ponytail: no paging; add limit/offset when the platform passes a few hundred salons.
  const { rows } = await pool.query(
    `select t.id, t.slug, t.name, t.subscription_status, t.created_at::date::text created,
            (select string_agg(u.email, ', ') from tenant_members m join neon_auth."user" u on u.id = m.user_id
               join roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
              where m.tenant_id = t.id and r.is_owner) owners,
            (select count(*) from bookings b where b.tenant_id = t.id) bookings
       from tenants t
      where ($1 = '' or t.name ilike $2 or t.slug ilike $2) and ($3 = '' or t.subscription_status = $3)
      order by t.created_at desc`,
    [q, `%${q.replace(/[\\%_]/g, "\\$&")}%`, status],
  );

  return (
    <div className="grid gap-3">
      <StickyHead>
      <PageHeader title="Salons" description={`${rows.length} ${rows.length === 1 ? "salon" : "salons"}${q || status ? " match" : ""}`} />

      <form className="flex flex-wrap gap-2">
        <Input name="q" type="search" placeholder="Name or slug" defaultValue={q} aria-label="Search salons" className="h-9 max-w-xs" />
        <SelectField label="Status" hideLabel name="status" defaultValue={status} className="w-40"
          options={[{ value: "", label: "All statuses" }, ...STATUSES.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))]} />
        <Button type="submit" variant="outline">Filter</Button>
        {(q || status) && <Link href="/admin/tenants" className={buttonVariants({ variant: "ghost" })}>Clear</Link>}
      </form>
      </StickyHead>
      <Panel className="grid gap-4">

      {rows.length === 0 ? <p className="text-muted-foreground">No salons found.</p> : (
        <Table>
          <TableHeader>
            <TableRow><TableHead>Salon</TableHead><TableHead>Owner</TableHead><TableHead className="text-right">Bookings</TableHead><TableHead>Status</TableHead><TableHead>Created</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((t) => (
              <TableRow key={t.id}>
                <TableCell>
                  <Link href={`/admin/tenants/${t.id}`} className="font-medium hover:underline">{t.name}</Link>{" "}
                  <span className="text-muted-foreground">/{t.slug}</span>
                </TableCell>
                <TableCell>{t.owners ?? <span className="text-muted-foreground">no owner yet</span>}</TableCell>
                <TableCell className="text-right">{t.bookings}</TableCell>
                <TableCell><StatusBadge status={t.subscription_status} /></TableCell>
                <TableCell className="text-muted-foreground">{formatDate(t.created)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      </Panel>
    </div>
  );
}
