import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePermission } from "@/lib/auth/server";
import { formatPhone } from "@/lib/country";
import { withUser } from "@/lib/db";
import { formatDateTime } from "@/lib/format";

/** FR-45: list + search on name, email or phone. */
export default async function CustomersPage({ searchParams }: PageProps<"/app/customers">) {
  const { user, tenant, can } = await requirePermission("customers:view");
  const raw = (await searchParams).q;
  const q = typeof raw === "string" ? raw.trim().slice(0, 100) : "";
  const digits = q.replace(/[^\d+]/g, ""); // phones are E.164: "077 123" searches "77123" (trunk 0 dropped below)
  const rows = await withUser(user.id, async (c) => {
    // ponytail: ilike scan; add a pg_trgm index if a salon passes ~50k customers.
    const { rows } = await c.query(
      `select c.id, c.name, c.email, c.phone,
              count(*) filter (where b.status = 'completed') visits, count(*) filter (where b.status = 'no_show') no_shows,
              max(b.start_at) filter (where b.status = 'completed') last_visit
         from customers c left join bookings b on b.tenant_id = c.tenant_id and b.customer_id = c.id
        where c.tenant_id = $1 and c.anonymised_at is null
          and ($2 = '' or c.name ilike $3 or c.email ilike $3 or c.phone ilike $4)
        group by c.id order by c.name limit 200`,
      [tenant.id, q, `%${q.replace(/[\\%_]/g, "\\$&")}%`, digits ? `%${digits.replace(/^0+/, "")}%` : null],
    );
    return rows;
  });

  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-2">
        <h1 className="mr-auto font-heading text-3xl">Customers</h1>
        {can("customers:export") && <a href="/app/customers/export" download className={buttonVariants({ variant: "outline" })}>Export CSV</a>}
      </div>
      <form className="flex max-w-md gap-2">
        <Input name="q" type="search" placeholder="Name, email or phone" defaultValue={q} aria-label="Search customers" />
        <Button type="submit" variant="outline">Search</Button>
      </form>
      {rows.length === 0 ? <p className="text-muted-foreground">{q ? "No customers match." : "No customers yet. They're added when someone books."}</p> : (
        <Table>
          <TableHeader>
            <TableRow><TableHead>Name</TableHead><TableHead>Email</TableHead><TableHead>Phone</TableHead><TableHead className="text-right">Visits</TableHead><TableHead className="text-right">No-shows</TableHead><TableHead>Last visit</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((c) => (
              <TableRow key={c.id}>
                <TableCell><Link href={`/app/customers/${c.id}`} className="font-medium hover:underline">{c.name}</Link></TableCell>
                <TableCell>{c.email}</TableCell>
                <TableCell>{c.phone && formatPhone(c.phone)}</TableCell>
                <TableCell className="text-right">{c.visits}</TableCell>
                <TableCell className="text-right">{c.no_shows}</TableCell>
                <TableCell>{c.last_visit && formatDateTime(c.last_visit, tenant.timezone)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {rows.length === 200 && <p className="text-sm text-muted-foreground">Showing the first 200. Search to narrow it down.</p>}
    </div>
  );
}
