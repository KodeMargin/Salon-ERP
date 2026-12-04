import Link from "next/link";
import { PageHeader, Panel } from "@/components/page-header";
import { ActionForm, Field } from "@/components/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { addStaff, moveStaff } from "./actions";

export default async function StaffPage() {
  const { user, tenant, can } = await requirePermission("staff:view");
  const staff = await withUser(user.id, async (c) => {
    const { rows } = await c.query<{ id: string; name: string; email: string | null; is_active: boolean; services: number; has_login: boolean }>(
      `select s.id, s.name, s.email, s.is_active,
              (select count(*)::int from staff_services ss where ss.staff_id = s.id) services,
              exists (select 1 from tenant_members m where m.tenant_id = s.tenant_id and m.staff_id = s.id) has_login
         from staff s where s.tenant_id = $1 order by s.sort_order, s.name, s.id`,
      [tenant.id],
    );
    return rows;
  });

  return (
    <Panel className="grid gap-6">
      <fieldset disabled={!can("staff:manage")} className="contents">
      <PageHeader title="Staff" description="Who takes bookings, what they do and when they work." />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      {staff.length === 0 && <p className="text-muted-foreground">No staff yet. Add the first one.</p>}

      <ul className={staff.length ? "grid gap-2 xl:grid-cols-2" : "hidden"}>
        {staff.map((s, i) => (
          <li key={s.id} className="flex items-center gap-2 rounded-lg border p-3">
            <Link href={`/app/staff/${s.id}`} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 hover:underline">
              <span className="font-medium">{s.name}</span>
              <span className="text-sm text-muted-foreground">
                {s.services} service{s.services === 1 ? "" : "s"}{s.has_login && " · has a login"}
              </span>
              {!s.is_active && <Badge variant="secondary">Inactive</Badge>}
            </Link>
            <form action={moveStaff.bind(null, s.id, "up")}>
              <Button type="submit" variant="ghost" size="sm" disabled={i === 0} aria-label={`Move ${s.name} up`}>↑</Button>
            </form>
            <form action={moveStaff.bind(null, s.id, "down")}>
              <Button type="submit" variant="ghost" size="sm" disabled={i === staff.length - 1} aria-label={`Move ${s.name} down`}>↓</Button>
            </form>
          </li>
        ))}
      </ul>

      <section className="grid gap-4 rounded-lg border p-4">
        <h2 className="font-heading text-xl">Add a staff member</h2>
        <ActionForm action={addStaff} submit="Add and set up">
          <Field label="Name" name="name" required maxLength={100} />
          <Field label="Email (optional, needed to invite them to log in)" name="email" type="email" />
        </ActionForm>
      </section>
      </div>
      </fieldset>
    </Panel>
  );
}
