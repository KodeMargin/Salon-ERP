import { ActionForm } from "@/components/action-form";
import { PageHeader, Panel } from "@/components/page-header";
import { TEMPLATE_ROLES } from "@/lib/admin";
import { requireAdmin } from "@/lib/auth/server";
import { PERMISSIONS, type Permission } from "@/lib/auth/permissions";
import { pool } from "@/lib/db";
import { saveRoleTemplate } from "./actions";

const groups = Map.groupBy(Object.entries(PERMISSIONS) as [Permission, (typeof PERMISSIONS)[Permission]][], ([, p]) => p.group);

const ABOUT: Record<string, string> = {
  Manager: "Runs the floor: bookings, customers, services, staff and salon figures.",
  Receptionist: "Runs the desk: every booking and the customers behind them.",
  Stylist: "Their own column: their bookings, marked completed or no-show.",
};

/** The permissions each built-in role starts with in a new salon. Salons can change theirs afterwards on their Team page. */
export default async function RoleTemplatesPage() {
  await requireAdmin();
  const { rows } = await pool.query<{ role_name: string; permission: Permission }>("select role_name, permission from role_templates");
  const has = (role: string, p: Permission) => rows.some((r) => r.role_name === role && r.permission === p);

  return (
    <div className="grid gap-4">
      <Panel>
        <PageHeader
          title="Role templates"
          description="What Manager, Receptionist and Stylist can do in a newly created salon. Owner always has every permission. Changes apply to new salons only; existing salons keep their own roles, which their owners edit on the Team page."
        />
      </Panel>
      <div className="grid gap-4 xl:grid-cols-3">
        {TEMPLATE_ROLES.map((role) => (
          <Panel key={role} className="grid content-start gap-4">
            <div>
              <h2 className="text-lg font-semibold text-primary">{role}</h2>
              <p className="text-sm text-muted-foreground">{ABOUT[role]}</p>
            </div>
            <ActionForm action={saveRoleTemplate.bind(null, role)} submit={`Save ${role}`}>
              {[...groups].map(([group, perms]) => (
                <fieldset key={group} className="grid gap-1.5">
                  <legend className="pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{group}</legend>
                  {perms.map(([key, p]) => (
                    <label key={key} className="flex items-start gap-2 text-sm" title={p.description}>
                      <input type="checkbox" name="permission" value={key} defaultChecked={has(role, key)} className="mt-0.5 size-4 accent-primary" />
                      <span>{p.label}</span>
                    </label>
                  ))}
                </fieldset>
              ))}
            </ActionForm>
          </Panel>
        ))}
      </div>
    </div>
  );
}
