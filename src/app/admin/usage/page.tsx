import Link from "next/link";
import { PageHeader, Panel } from "@/components/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth/server";
import { pool } from "@/lib/db";

/** 1.07: what each salon uses this calendar month (UTC) against its plan's limits. */
export default async function UsagePage() {
  await requireAdmin();
  const { rows } = await pool.query(
    `select t.id, t.name, t.subscription_status, p.name plan, p.max_staff, p.max_bookings_month,
            (select count(*)::int from staff s where s.tenant_id = t.id and s.is_active) staff,
            (select count(*)::int from appointments a where a.tenant_id = t.id and a.created_at >= date_trunc('month', now())) bookings,
            (select count(*)::int from messages m where m.tenant_id = t.id and m.created_at >= date_trunc('month', now())) messages,
            (select count(*)::int from tenant_members m where m.tenant_id = t.id) logins
       from tenants t left join plans p on p.id = t.plan_id
      order by bookings desc, t.name`);
  const of = (n: number, max: number | null) => (
    <span className={max !== null && n >= max ? "font-medium text-destructive" : undefined}>{n}{max !== null ? ` / ${max}` : ""}</span>
  );

  return (
    <Panel className="grid gap-4">
      <PageHeader title="Usage" description="This month so far. Red = at the plan's limit." />
      <div className="overflow-x-auto">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Salon</TableHead><TableHead>Plan</TableHead><TableHead className="text-right">Bookings</TableHead>
            <TableHead className="text-right">Active staff</TableHead><TableHead className="text-right">Messages sent</TableHead><TableHead className="text-right">Logins</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell><Link href={`/admin/tenants/${r.id}`} className="font-medium hover:underline">{r.name}</Link> <span className="text-xs text-muted-foreground">{r.subscription_status}</span></TableCell>
                <TableCell>{r.plan ?? <span className="text-muted-foreground">None</span>}</TableCell>
                <TableCell className="text-right tabular-nums">{of(r.bookings, r.max_bookings_month)}</TableCell>
                <TableCell className="text-right tabular-nums">{of(r.staff, r.max_staff)}</TableCell>
                <TableCell className="text-right tabular-nums">{r.messages}</TableCell>
                <TableCell className="text-right tabular-nums">{r.logins}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Panel>
  );
}
