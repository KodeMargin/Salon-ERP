import { notFound } from "next/navigation";
import { ActionForm, Field } from "@/components/action-form";
import { FormDialog } from "@/components/form-dialog";
import { PageHeader, Panel } from "@/components/page-header";
import { getTenantContext } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { switchUser } from "./actions";

/** 1.80: the shared-device lock screen. Everyone who has set a PIN is listed; tap your name and enter it. */
export default async function SwitchPage() {
  const { tenant, user, device } = await getTenantContext();
  if (!tenant.pinSwitching) notFound();
  const { rows } = await pool.query(
    `select u.id, coalesce(nullif(u.name, ''), u.email) name, r.name role
       from member_pins p join tenant_members m on m.tenant_id = p.tenant_id and m.user_id = p.user_id
       join roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
       join neon_auth."user" u on u.id = p.user_id
      where p.tenant_id = $1 order by 2`, [tenant.id]);

  return (
    <Panel className="grid gap-6">
      <PageHeader title="Who's working?" description={`Tap your name and enter your PIN. ${device ? `Now: ${user.name || user.email}, on ${device.name || device.email}'s login.` : ""}`} />
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nobody has a PIN yet. Each person sets one under Account and security.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {rows.map((m) => (
            <li key={m.id}>
              <FormDialog label={m.name} title={`Hi ${m.name}`} description={`${m.role}. Enter your PIN.`} variant="outline">
                <ActionForm action={switchUser.bind(null, m.id)} submit="Unlock">
                  <Field label="PIN" name="pin" type="password" inputMode="numeric" pattern="[0-9]{4,6}" maxLength={6} autoComplete="off" required autoFocus />
                </ActionForm>
              </FormDialog>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
