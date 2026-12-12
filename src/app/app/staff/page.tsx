import Link from "next/link";
import { PageHeader, Panel, SPLIT } from "@/components/page-header";
import { ActionForm, Field } from "@/components/action-form";
import { FormDialog } from "@/components/form-dialog";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { requireFeaturePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { formatPeriod } from "@/lib/format";
import { addLevel, addStaff, deleteLevel, moveStaff } from "./actions";

export default async function StaffPage() {
  const { user, tenant, can, hasFeature } = await requireFeaturePermission("staff", "staff:view");
  const { staff, levels, requests } = await withUser(user.id, async (c) => {
    const levels = (await c.query("select id, name from staff_levels where tenant_id = $1 order by sort_order, name", [tenant.id])).rows;
    // 1.56: requests waiting for a decision, oldest first.
    const requests = (await c.query(
      `select o.staff_id, s.name, to_char(o.start_at at time zone $2, 'YYYY-MM-DD HH24:MI') s, to_char(o.end_at at time zone $2, 'YYYY-MM-DD HH24:MI') e
         from staff_time_off o join staff s on s.tenant_id = o.tenant_id and s.id = o.staff_id
        where o.tenant_id = $1 and o.status = 'pending' and o.end_at > now() order by o.created_at`, [tenant.id, tenant.timezone])).rows;
    const { rows } = await c.query<{ id: string; name: string; email: string | null; is_active: boolean; services: number; has_login: boolean; level: string | null }>(
      `select s.id, s.name, s.email, s.is_active, (select name from staff_levels l where l.id = s.level_id) level,
              (select count(*)::int from staff_services ss where ss.staff_id = s.id) services,
              exists (select 1 from tenant_members m where m.tenant_id = s.tenant_id and m.staff_id = s.id) has_login
         from staff s where s.tenant_id = $1 order by s.sort_order, s.name, s.id`,
      [tenant.id],
    );
    return { staff: rows, levels, requests };
  });

  return (
    <Panel fill className="grid gap-6">
      <fieldset disabled={!can("staff:manage")} className="contents">
      <PageHeader title="Staff" description="Who takes bookings, what they do and when they work.">
        {hasFeature("data_import") && can("staff:manage") &&
          <Link href="/app/settings/import?kind=staff" className={buttonVariants({ variant: "outline" })}>Import CSV</Link>}
      </PageHeader>
      {requests.length > 0 && (
        <section className="grid gap-1 rounded-xl bg-amber-50 p-4 text-sm text-amber-950">
          <h2 className="font-medium">Time off waiting for approval</h2>
          {requests.map((r, i) => (
            <Link key={i} href={`/app/staff/${r.staff_id}?tab=time-off`} className="hover:underline">{r.name} · {formatPeriod(r.s, r.e)}</Link>
          ))}
        </section>
      )}
      <div className={`grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] ${SPLIT}`}>
      {staff.length === 0 && <p className="text-muted-foreground">No staff yet. Add the first one.</p>}

      <ul className={staff.length ? "grid gap-2 xl:grid-cols-2" : "hidden"}>
        {staff.map((s, i) => (
          <li key={s.id} className="flex items-center gap-2 rounded-xl bg-muted/50 p-3">
            <Link href={`/app/staff/${s.id}`} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 hover:underline">
              <span className="font-medium">{s.name}</span>
              <span className="text-sm text-muted-foreground">
                {s.level && `${s.level} · `}{s.services} service{s.services === 1 ? "" : "s"}{s.has_login && " · has a login"}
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

      <div className="grid gap-6">
      <section className="grid gap-4 rounded-xl bg-muted/50 p-4">
        <h2 className="font-heading text-xl">Add a staff member</h2>
        <ActionForm action={addStaff} submit="Add and set up">
          <Field label="Name" name="name" required maxLength={100} />
          <Field label="Email (optional, needed to invite them to log in)" name="email" type="email" />
        </ActionForm>
      </section>
      <section className="grid gap-3 rounded-xl bg-muted/50 p-4">
        <h2 className="font-heading text-xl">Levels</h2>
        <p className="text-sm text-muted-foreground">Junior, senior, director… Give each service a price per level on the Services page, and each staff member a level.</p>
        {levels.length > 0 && (
          <ul className="grid gap-1">
            {levels.map((l) => (
              <li key={l.id} className="flex items-center gap-2 text-sm">
                <span className="font-medium">{l.name}</span>
                <span className="ml-auto">
                  <FormDialog label="Remove" title={`Remove level “${l.name}”?`} variant="ghost" size="sm"
                    description="Removes this level and all service prices set for it. Staff on this level will fall back to default prices.">
                    <form action={deleteLevel.bind(null, l.id)}>
                      <Button type="submit" variant="destructive">Remove level</Button>
                    </form>
                  </FormDialog>
                </span>
              </li>
            ))}
          </ul>
        )}
        <ActionForm key={levels.length} action={addLevel} submit="Add level">
          <Field label="Level" name="name" placeholder="Senior" required maxLength={50} />
        </ActionForm>
      </section>
      </div>
      </div>
      </fieldset>
    </Panel>
  );
}
