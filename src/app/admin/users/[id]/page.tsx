import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm, Field } from "@/components/action-form";
import { FormDialog } from "@/components/form-dialog";
import { PageHeader, Panel } from "@/components/page-header";
import { requireAdmin } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { formatDate, formatDateTime } from "@/lib/format";
import { banUser, revokeSessions, sendPasswordReset, setPlatformAdmin, unbanUser } from "../actions";

const tz = "UTC";

/** One login: where they belong, their sessions, what admins did to them, and the support actions. */
export default async function UserPage({ params }: PageProps<"/admin/users/[id]">) {
  const me = await requireAdmin();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [{ rows: [u] }, { rows: salons }, { rows: sessions }, { rows: history }] = await Promise.all([
    pool.query(`select id, name, email, role, coalesce(banned, false) banned, "banReason" ban_reason, "emailVerified" verified,
                       "createdAt"::date::text joined from neon_auth."user" where id = $1`, [id]),
    pool.query(
      `select t.id, t.name, t.slug, r.name role, r.is_owner from tenant_members m join tenants t on t.id = m.tenant_id
         join roles r on r.tenant_id = m.tenant_id and r.id = m.role_id where m.user_id = $1 order by t.name`, [id]),
    pool.query(
      `select id, "createdAt" created, "ipAddress" ip, "userAgent" agent, "impersonatedBy" impersonated_by
         from neon_auth.session where "userId" = $1 and "expiresAt" > now() order by "createdAt" desc limit 20`, [id]),
    pool.query("select action, actor_email, detail, occurred_at from admin_audit where target_user_id = $1 order by occurred_at desc limit 20", [id]),
  ]);
  if (!u) notFound();
  const self = u.id === me.id;

  return (
    <div className="grid gap-4">
      <Panel className="grid gap-4">
        <PageHeader
          title={u.name || u.email}
          back={{ href: "/admin/users", label: "Users" }}
          description={<span className="flex flex-wrap items-center gap-2">
            {u.email}
            {u.role === "admin" && <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">Platform admin</span>}
            {u.banned && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-medium text-white">Banned{u.ban_reason ? `: ${u.ban_reason}` : ""}</span>}
            {self && <span className="rounded-full bg-muted px-2 py-0.5 text-xs">You</span>}
          </span>}
        />
        <div className="flex flex-wrap gap-2">
          <ActionForm action={sendPasswordReset.bind(null, u.id)} submit="Send password reset" variant="outline"><></></ActionForm>
          <ActionForm action={revokeSessions.bind(null, u.id)} submit="Sign out everywhere" variant="outline"><></></ActionForm>
          {!self && (u.banned
            ? <ActionForm action={unbanUser.bind(null, u.id)} submit="Unban" variant="outline"><></></ActionForm>
            : (
              <FormDialog label="Ban user" variant="destructive" title={`Ban ${u.email}?`} description="They're signed out at once and can't sign in until unbanned. Their salon data stays.">
                <ActionForm action={banUser.bind(null, u.id)} submit="Ban user" variant="destructive">
                  <Field label="Reason (optional, shown to other admins)" name="reason" maxLength={200} />
                </ActionForm>
              </FormDialog>
            ))}
          {!self && (u.role === "admin"
            ? <ActionForm action={setPlatformAdmin.bind(null, u.id, false)} submit="Remove platform admin" variant="outline"><></></ActionForm>
            : <ActionForm action={setPlatformAdmin.bind(null, u.id, true)} submit="Make platform admin" variant="outline"><></></ActionForm>)}
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel className="grid content-start gap-3">
          <h2 className="text-lg font-semibold text-primary">Profile</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Joined</dt><dd>{formatDate(u.joined)}</dd>
            <dt className="text-muted-foreground">Email verified</dt><dd>{u.verified ? "Yes" : "No"}</dd>
          </dl>
        </Panel>

        <Panel className="grid content-start gap-3">
          <h2 className="text-lg font-semibold text-primary">Salons</h2>
          {salons.length === 0 ? <p className="text-sm text-muted-foreground">Not a member of any salon.</p> : (
            <ul className="grid gap-2">
              {salons.map((s) => (
                <li key={s.id}>
                  <Link href={`/admin/tenants/${s.id}`} className="flex items-center gap-3 rounded-2xl bg-muted/60 p-3 text-sm hover:bg-muted">
                    <span className="font-medium">{s.name}</span>
                    <span className="text-muted-foreground">/{s.slug}</span>
                    <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-medium ${s.is_owner ? "bg-primary text-primary-foreground" : "bg-card"}`}>{s.role}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel className="grid content-start gap-3">
          <h2 className="text-lg font-semibold text-primary">Active sessions</h2>
          {sessions.length === 0 ? <p className="text-sm text-muted-foreground">Not signed in anywhere.</p> : (
            <ul className="grid gap-2 text-sm">
              {sessions.map((s) => (
                <li key={s.id} className="grid gap-0.5 rounded-2xl bg-muted/60 p-3">
                  <span className="font-medium">Since {formatDateTime(s.created, tz)} UTC{s.impersonated_by && " · support session"}</span>
                  <span className="truncate text-xs text-muted-foreground">{s.ip ?? "unknown IP"} · {s.agent ?? "unknown device"}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel className="grid content-start gap-3">
          <h2 className="text-lg font-semibold text-primary">Admin history</h2>
          {history.length === 0 ? <p className="text-sm text-muted-foreground">No admin actions on this user.</p> : (
            <ul className="grid gap-2 text-sm">
              {history.map((h, i) => (
                <li key={i} className="flex flex-wrap gap-x-2">
                  <span className="font-medium">{h.action}</span>
                  {h.detail && <span className="text-muted-foreground">{h.detail}</span>}
                  <span className="ml-auto text-xs text-muted-foreground">{h.actor_email} · {formatDateTime(h.occurred_at, tz)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
