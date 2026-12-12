import Link from "next/link";
import { PageHeader, Panel, Segmented, StickyHead } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { formatDateTime } from "@/lib/format";

const ACTION: Record<string, string> = {
  "salon.created": "Created salon", "salon.owner_invited": "Invited owner", "salon.status_changed": "Changed status",
  "salon.impersonated": "Opened as owner", "billing.updated": "Changed billing", "billing.payment_recorded": "Recorded payment",
  "user.banned": "Banned user", "user.unbanned": "Unbanned user", "user.sessions_revoked": "Signed user out",
  "user.password_reset_sent": "Sent password reset", "user.2fa_reset": "Reset two-factor", "admin.granted": "Made admin", "admin.revoked": "Removed admin",
  "admin.invited": "Added admin", "role_template.updated": "Changed role template", "settings.updated": "Changed settings",
  "platform.features_changed": "Changed global features", "salon.flags_changed": "Changed salon features",
  "salon.plan_changed": "Changed salon plan", "plan.created": "Created plan", "plan.updated": "Updated plan",
  "permission.granted": "Granted permission", "permission.revoked": "Revoked permission",
};
const SOURCES = { "": "Everything", admin: "Platform admins", salon: "Salon permissions" } as const;

/** What platform admins did, plus every permission change inside salons. Newest first. */
export default async function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  await requireAdmin();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const source = sp.source === "admin" || sp.source === "salon" ? sp.source : "";
  // ponytail: newest 300 only; add date paging when the log grows.
  const { rows } = await pool.query(
    `select * from (
       select 'admin' source, a.occurred_at, a.actor_email actor, a.action, a.tenant_id, a.tenant_name salon,
              a.target_user_id, a.target_email target, a.detail
         from admin_audit a
       union all
       select 'salon', p.occurred_at, coalesce(u.email, 'system'), 'permission.' || p.action, p.tenant_id, t.name,
              null, null, p.role_name || ': ' || p.permission
         from role_permission_audit p join tenants t on t.id = p.tenant_id left join neon_auth."user" u on u.id = p.actor
     ) x
     where ($1 = '' or x.source = $1) and ($2 = '' or x.actor ilike $3 or x.salon ilike $3 or x.target ilike $3)
     order by x.occurred_at desc limit 300`,
    [source, q, `%${q.replace(/[\\%_]/g, "\\$&")}%`],
  );
  const link = (s: string) => `/admin/audit?${new URLSearchParams({ ...(q && { q }), ...(s && { source: s }) })}`;

  return (
    <div className="grid gap-3">
      <StickyHead>
      <PageHeader title="Audit log" description="Times in UTC. Salon permission changes made by the system (new salons) show “system”." />
      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Source" options={Object.entries(SOURCES).map(([s, label]) => ({ href: link(s), label, active: s === source }))} />
        <form className="ml-auto flex gap-2">
          {source && <input type="hidden" name="source" value={source} />}
          <Input name="q" type="search" placeholder="Who, salon or user" defaultValue={q} aria-label="Search the log" className="h-9 w-56" />
          <Button type="submit" variant="outline">Search</Button>
        </form>
      </div>
      </StickyHead>
      <Panel className="grid gap-4">
      {rows.length === 0 ? <p className="rounded-2xl bg-muted p-6 text-center text-muted-foreground">Nothing logged yet.</p> : (
        <Table>
          <TableHeader>
            <TableRow><TableHead>When</TableHead><TableHead>Who</TableHead><TableHead>What</TableHead><TableHead>Salon / user</TableHead><TableHead>Detail</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r, i) => (
              <TableRow key={i}>
                <TableCell className="text-muted-foreground">{formatDateTime(r.occurred_at, "UTC")}</TableCell>
                <TableCell>{r.actor}</TableCell>
                <TableCell>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.source === "admin" ? "bg-accent text-accent-foreground" : "bg-muted"}`}>
                    {ACTION[r.action] ?? r.action}
                  </span>
                </TableCell>
                <TableCell>
                  {r.tenant_id && <Link href={`/admin/tenants/${r.tenant_id}`} className="hover:underline">{r.salon}</Link>}
                  {!r.tenant_id && r.salon}
                  {r.target_user_id && <Link href={`/admin/users/${r.target_user_id}`} className="block text-xs text-muted-foreground hover:underline">{r.target}</Link>}
                </TableCell>
                <TableCell className="max-w-80 whitespace-normal text-muted-foreground">{r.detail}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      </Panel>
    </div>
  );
}
