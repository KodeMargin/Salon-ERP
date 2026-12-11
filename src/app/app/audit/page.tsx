import Link from "next/link";
import { PageHeader, Panel, Segmented, StickyHead } from "@/components/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireFeaturePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { formatDateTime, formatPrice } from "@/lib/format";

const ACTION: Record<string, string> = {
  "service.price_changed": "Changed price", "booking.cancelled": "Cancelled booking", "booking.restored": "Undid cancellation",
  "booking.deleted": "Deleted booking", "customer.updated": "Edited customer", "customer.erased": "Erased customer",
  "sale.voided": "Voided sale", "sale.refunded": "Refunded sale", "sale.discount_approved": "Approved a large discount",
  "attendance.added": "Added a shift", "attendance.changed": "Changed a shift", "attendance.deleted": "Deleted a shift",
  "data.exported": "Downloaded all data", "data.imported": "Imported", "support.access_granted": "Let support in",
  "support.access_revoked": "Ended support access", "support.accessed": "Support opened the salon",
  "tenant.features_changed": "Changed features",
};
const ENTITIES = {
  "": "Everything", service: "Prices", booking: "Bookings", customer: "Customers", sale: "Sales", attendance: "Attendance", tenant: "Data and support",
} as const;

type Row = {
  action: string; entity: string; entity_id: string; label: string | null; occurred_at: Date;
  before: Record<string, unknown> | null; after: Record<string, unknown> | null; actor: string | null; who: string | null; customer: string | null;
};

/** 1.05: what changed in the salon, written by the triggers in db/migrations/007_foundations.sql. Newest first. */
export default async function AuditPage({ searchParams }: PageProps<"/app/audit">) {
  const { user, tenant } = await requireFeaturePermission("audit_log", "audit:view");
  const sp = await searchParams;
  const entity = typeof sp.entity === "string" && sp.entity in ENTITIES ? sp.entity : "";
  // ponytail: newest 300 only; add date paging when the log grows.
  const rows = await withUser(user.id, async (c) => (await c.query<Row>(
    `select a.action, a.entity, a.entity_id, a.label, a.occurred_at, a.before, a.after, a.actor, p.name who, cu.name customer
       from audit_log a left join member_profiles($1) p on p.user_id = a.actor
       left join customers cu on cu.tenant_id = a.tenant_id
                             and cu.id = case a.entity when 'customer' then a.entity_id else (a.before ->> 'customer_id')::uuid end
      where a.tenant_id = $1 and ($2 = '' or a.entity = $2) order by a.occurred_at desc limit 300`,
    [tenant.id, entity],
  )).rows);

  const money = (v: unknown) => (v == null ? "-" : formatPrice(String(v), tenant.currency));
  const detail = (r: Row) => {
    const b = r.before ?? {}, a = r.after ?? {};
    if (r.action === "tenant.features_changed") {
      const prev = Array.isArray(b.disabled_features) ? (b.disabled_features as string[]) : [];
      const next = Array.isArray(a.disabled_features) ? (a.disabled_features as string[]) : [];
      const off = next.filter((f) => !prev.includes(f));
      const on = prev.filter((f) => !next.includes(f));
      return [on.length && `Enabled: ${on.join(", ")}`, off.length && `Disabled: ${off.join(", ")}`].filter(Boolean).join(" · ");
    }
    if (r.entity === "tenant") return "";
    if (r.entity === "service") return `${formatPrice(String(b.price), tenant.currency, !!b.price_from)} → ${formatPrice(String(a.price), tenant.currency, !!a.price_from)}`;
    if (r.entity === "booking") return `${formatDateTime(new Date(String(b.start_at)), tenant.timezone)} · ${b.status}${a.status ? ` → ${a.status}` : ""}`;
    if (r.action === "sale.discount_approved") return `${money(a.discount)} off ${money(b.subtotal)}`;
    if (r.entity === "sale") {
      const lines = Array.isArray(a.lines) ? ` (${a.lines.join(", ")})` : "";
      return `Total ${money(b.total)} · paid back ${money(a.amount)}${lines} · ${a.reason ?? ""}`;
    }
    if (r.entity === "attendance") {
      const shift = (x: Record<string, unknown>) =>
        `${formatDateTime(new Date(String(x.clock_in)), tenant.timezone)} - ${x.clock_out ? formatDateTime(new Date(String(x.clock_out)), tenant.timezone) : "still in"}`;
      return [r.before && shift(b), r.after && shift(a)].filter(Boolean).join(" → ");
    }
    if (r.action === "customer.erased") return "Personal details removed";
    if (!r.before) return "Details removed when the customer was erased";
    return Object.keys(b).map((k) => `${k}: ${b[k] ?? "-"} → ${a[k] ?? "-"}`).join("; ");
  };
  const customerId = (r: Row) => (r.entity === "customer" ? r.entity_id : (r.before?.customer_id as string | undefined));

  return (
    <div className="grid gap-3">
      <StickyHead>
      <PageHeader title="Audit log" description="Price changes, cancelled bookings, customer edits and erasures, voided and refunded sales, large discounts, attendance fixes." />
      <Segmented label="Show" options={Object.entries(ENTITIES).map(([e, label]) => ({
        href: e ? `/app/audit?entity=${e}` : "/app/audit", label, active: e === entity }))} />
      </StickyHead>
      <Panel className="grid gap-4">
      {rows.length === 0 ? <p className="rounded-2xl bg-muted p-6 text-center text-muted-foreground">Nothing logged yet.</p> : (
        <Table>
          <TableHeader>
            <TableRow><TableHead>When</TableHead><TableHead>Who</TableHead><TableHead>What</TableHead><TableHead>Item</TableHead><TableHead>Change</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r, i) => (
              <TableRow key={i}>
                <TableCell className="text-muted-foreground">{formatDateTime(r.occurred_at, tenant.timezone)}</TableCell>
                {/* No login: the customer's manage link, a scheduled job or the platform. */}
                <TableCell>{r.actor ? r.who ?? "Former team member" : r.action === "support.accessed" ? "Platform support" : "Customer or system"}</TableCell>
                <TableCell>{ACTION[r.action] ?? r.action}</TableCell>
                <TableCell>
                  {r.entity === "sale" ? <Link href={`/app/pos/sales/${r.entity_id}`} className="hover:underline">Invoice {r.label}</Link> : r.label}
                  {customerId(r) && (
                    <Link href={`/app/customers/${customerId(r)}`} className="block text-xs text-muted-foreground hover:underline">
                      {r.customer ?? "Customer"}
                    </Link>
                  )}
                </TableCell>
                <TableCell className="max-w-96 whitespace-normal text-muted-foreground">{detail(r)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      </Panel>
    </div>
  );
}
