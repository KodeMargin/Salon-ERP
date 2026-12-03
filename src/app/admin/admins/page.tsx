import Link from "next/link";
import { ActionForm, Field } from "@/components/action-form";
import { FormDialog } from "@/components/form-dialog";
import { PageHeader, Panel } from "@/components/page-header";
import { requireAdmin } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { inviteAdmin, setPlatformAdmin } from "../users/actions";

/** Who runs the platform. Every admin has full access (no platform roles yet). */
export default async function AdminsPage() {
  const me = await requireAdmin();
  const { rows } = await pool.query(
    `select u.id, u.name, u.email, u."createdAt"::date::text joined,
            (select count(*)::int from admin_audit a where a.actor_id = u.id) actions
       from neon_auth."user" u where u.role = 'admin' order by u."createdAt"`);

  return (
    <Panel className="grid gap-4">
      <PageHeader title="Platform admins" description="Full access to every salon, user and setting. Keep this list short.">
        <FormDialog label="Add admin" title="Add a platform admin"
          description="An existing login is promoted. Otherwise an account is created and they're emailed a link to set their password.">
          <ActionForm action={inviteAdmin} submit="Add admin">
            <Field label="Name" name="name" required maxLength={100} />
            <Field label="Email" name="email" type="email" required maxLength={200} />
          </ActionForm>
        </FormDialog>
      </PageHeader>

      <ul className="grid gap-2">
        {rows.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-muted/60 p-3">
            <span className="grid size-10 place-items-center rounded-full bg-linear-to-br from-[#3b7bff] to-[#1d4ed8] text-sm font-semibold text-white">
              {(a.name || a.email).charAt(0).toUpperCase()}
            </span>
            <Link href={`/admin/users/${a.id}`} className="grid hover:underline">
              <span className="font-medium">{a.name || a.email}{a.id === me.id && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}</span>
              <span className="text-xs text-muted-foreground">{a.email} · admin since {formatDate(a.joined)} · {a.actions} logged actions</span>
            </Link>
            {a.id !== me.id && rows.length > 1 && (
              <div className="ml-auto">
                <ActionForm action={setPlatformAdmin.bind(null, a.id, false)} submit="Remove admin" variant="outline"><></></ActionForm>
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        Admins can be added here or with <code>npm run create-admin</code>. You can&apos;t remove yourself or the last admin.
      </p>
    </Panel>
  );
}
