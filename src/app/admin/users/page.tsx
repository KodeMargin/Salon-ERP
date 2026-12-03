import Link from "next/link";
import { PageHeader, Panel, Segmented } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { formatDate } from "@/lib/format";

const FILTERS = { all: "All", salon: "Salon users", admins: "Admins", none: "No salon", banned: "Banned" } as const;
type Filter = keyof typeof FILTERS;

/** Every login on the platform, with the salons they belong to. */
export default async function UsersPage({ searchParams }: PageProps<"/admin/users">) {
  await requireAdmin();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const filter: Filter = typeof sp.filter === "string" && sp.filter in FILTERS ? (sp.filter as Filter) : "all";
  const member = "exists (select 1 from tenant_members m where m.user_id = u.id)";
  // ponytail: first 500 only; add paging past a few thousand users.
  const { rows } = await pool.query(
    `select u.id, u.name, u.email, u.role, coalesce(u.banned, false) banned, u."createdAt"::date::text joined,
            (select string_agg(t.name || ' · ' || r.name, ', ' order by t.name)
               from tenant_members m join tenants t on t.id = m.tenant_id
               join roles r on r.tenant_id = m.tenant_id and r.id = m.role_id where m.user_id = u.id) salons,
            (select count(*)::int from neon_auth.session s where s."userId" = u.id and s."expiresAt" > now()) sessions
       from neon_auth."user" u
      where ($1 = '' or u.name ilike $2 or u.email ilike $2)
        and case $3 when 'admins' then u.role = 'admin'
                    when 'banned' then coalesce(u.banned, false)
                    when 'salon' then ${member}
                    when 'none' then not ${member} and u.role is distinct from 'admin'
                    else true end
      order by u."createdAt" desc limit 500`,
    [q, `%${q.replace(/[\\%_]/g, "\\$&")}%`, filter],
  );
  const link = (f: Filter) => `/admin/users?${new URLSearchParams({ ...(q && { q }), ...(f !== "all" && { filter: f }) })}`;

  return (
    <Panel className="grid gap-4">
      <PageHeader title="Users" description="Everyone who can sign in: salon owners and staff, and platform admins." />
      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Filter" options={(Object.keys(FILTERS) as Filter[]).map((f) => ({ href: link(f), label: FILTERS[f], active: f === filter }))} />
        <form className="ml-auto flex gap-2">
          {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
          <Input name="q" type="search" placeholder="Name or email" defaultValue={q} aria-label="Search users" className="h-9 w-56" />
          <Button type="submit" variant="outline">Search</Button>
        </form>
      </div>

      {rows.length === 0 ? <p className="rounded-2xl bg-muted p-6 text-center text-muted-foreground">No users found.</p> : (
        <Table>
          <TableHeader>
            <TableRow><TableHead>User</TableHead><TableHead>Access</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Active sessions</TableHead><TableHead>Joined</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((u) => (
              <TableRow key={u.id}>
                <TableCell>
                  <Link href={`/admin/users/${u.id}`} className="flex items-center gap-3 hover:underline">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold text-accent-foreground">{(u.name || u.email).charAt(0).toUpperCase()}</span>
                    <span className="grid">
                      <span className="font-medium">{u.name || "—"}</span>
                      <span className="text-xs text-muted-foreground">{u.email}</span>
                    </span>
                  </Link>
                </TableCell>
                <TableCell className="max-w-72 whitespace-normal">
                  {u.role === "admin" && <span className="mr-2 rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">Platform admin</span>}
                  <span className="text-sm text-muted-foreground">{u.salons ?? (u.role === "admin" ? "" : "No salon")}</span>
                </TableCell>
                <TableCell>
                  {u.banned
                    ? <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-medium text-white">Banned</span>
                    : <span className="rounded-full bg-lime-600 px-2 py-0.5 text-xs font-medium text-white">Active</span>}
                </TableCell>
                <TableCell className="text-right">{u.sessions}</TableCell>
                <TableCell className="text-muted-foreground">{formatDate(u.joined)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {rows.length === 500 && <p className="text-sm text-muted-foreground">Showing the newest 500. Search to narrow it down.</p>}
    </Panel>
  );
}
