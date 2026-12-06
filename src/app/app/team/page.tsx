import { ActionForm, Field, SelectField } from "@/components/action-form";
import { PageHeader, Panel } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/server";
import { PERMISSIONS, type Permission } from "@/lib/auth/permissions";
import { withUser } from "@/lib/db";
import { formatDate, formatDateTime } from "@/lib/format";
import { deleteRole, inviteMember, removeMember, revokeInvite, saveRole, setMemberRole } from "./actions";

type Role = { id: string; name: string; is_owner: boolean; is_system: boolean; permissions: Permission[]; members: number };
type Change = { role_id: string; permission: string; action: "granted" | "revoked"; actor: string | null; occurred_at: Date };

const groups = Map.groupBy(Object.entries(PERMISSIONS) as [Permission, (typeof PERMISSIONS)[Permission]][], ([, p]) => p.group);

function PermissionBoxes({ checked }: { checked: Permission[] }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
      {[...groups].map(([group, perms]) => (
        <fieldset key={group} className="grid gap-1.5">
          <legend className="mb-1 text-sm font-medium">{group}</legend>
          {perms.map(([key, p]) => (
            <label key={key} className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="permission" value={key} defaultChecked={checked.includes(key)} className="mt-0.5 size-4 accent-primary" />
              <span>{p.label} <span className="text-muted-foreground">- {p.description}</span></span>
            </label>
          ))}
        </fieldset>
      ))}
      <p className="col-span-full text-xs text-muted-foreground">Ticking any action on an area also gives its “See …” permission.</p>
    </div>
  );
}

/** Team members, open invites, the salon's roles and their change history. Each part needs its own permission. */
export default async function TeamPage() {
  const { user, tenant, role: me, can } = await requirePermission("members:view", "roles:view");
  const { members, invites, roles, staff, changes } = await withUser(user.id, async (c) => {
    const q = (sql: string, args: unknown[] = [tenant.id]) => c.query(sql, args).then((r) => r.rows);
    const [members, invites, roles, staff, changes] = await Promise.all([
      can("members:view") ? q(`select p.user_id, p.name, p.email, m.role_id, r.is_owner, s.name staff_name
           from member_profiles($1) p join tenant_members m on m.tenant_id = $1 and m.user_id = p.user_id
           join roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
           left join staff s on s.tenant_id = m.tenant_id and s.id = m.staff_id
          order by r.is_owner desc, p.name`) : [],
      can("members:invite") ? q(`select i.id, i.email, r.name role, s.name staff_name, to_char(i.expires_at at time zone $2, 'YYYY-MM-DD') expires
           from invites i join roles r on r.tenant_id = i.tenant_id and r.id = i.role_id
           left join staff s on s.tenant_id = i.tenant_id and s.id = i.staff_id
          where i.tenant_id = $1 and i.used_at is null and i.expires_at > now() order by i.created_at`, [tenant.id, tenant.timezone]) : [],
      q(`select r.id, r.name, r.is_owner, r.is_system,
                array(select permission from role_permissions rp where rp.role_id = r.id) permissions,
                (select count(*)::int from tenant_members m where m.tenant_id = r.tenant_id and m.role_id = r.id) members
           from roles r where r.tenant_id = $1 order by r.is_owner desc, r.is_system desc, r.name`),
      q("select id, name from staff where tenant_id = $1 order by sort_order, name"),
      // ponytail: the latest 300 changes across all roles; page per role if a salon edits roles that often.
      can("roles:view") ? q(`select a.role_id, a.permission, a.action, p.name actor, a.occurred_at
           from role_permission_audit a left join member_profiles($1) p on p.user_id = a.actor
          where a.tenant_id = $1 and a.actor is not null order by a.occurred_at desc limit 300`) : [],
    ]);
    return { members, invites, roles: roles as Role[], staff, changes: changes as Change[] };
  });
  const history = Map.groupBy(changes, (ch) => ch.role_id);
  // Only owners hand out the Owner role (RLS enforces it too).
  const roleOptions = roles.filter((r) => me.isOwner || !r.is_owner).map((r) => ({ value: r.id, label: r.name }));
  const defaultRole = roles.find((r) => r.name === "Stylist")?.id ?? roleOptions.at(-1)?.value;

  return (
    <Panel className="grid gap-8">
      <PageHeader title="Team" description="People who can sign in to this salon, and what their roles allow." />

      {/* Wide screens: people and invites side by side, roles below. */}
      <div className="grid items-start gap-8 xl:grid-cols-2">
      {can("members:view") && (
        <section className="grid gap-3">
          <h2 className="font-heading text-xl">People</h2>
          <ul className="grid gap-2">
            {members.map((m) => {
              const editable = me.isOwner || (!m.is_owner && m.user_id !== user.id);
              return (
                <li key={m.user_id} className="grid gap-3 rounded-xl bg-muted/50 p-3 sm:grid-cols-[1fr_14rem] sm:items-start">
                  <div className="grid gap-0.5">
                    <span className="font-medium">{m.name}{m.user_id === user.id && " (you)"}</span>
                    <span className="text-sm text-muted-foreground">{m.email}{m.staff_name && ` · staff profile: ${m.staff_name}`}</span>
                  </div>
                  <div className="grid gap-2">
                    {editable && can("members:update") ? (
                      <ActionForm action={setMemberRole.bind(null, m.user_id)} submit="Change role">
                        <SelectField label="Role" name="roleId" defaultValue={m.role_id} options={roleOptions} />
                      </ActionForm>
                    ) : (
                      <Badge variant="secondary" className="justify-self-start">{roles.find((r) => r.id === m.role_id)?.name}</Badge>
                    )}
                    {editable && can("members:remove") && (
                      <ActionForm action={removeMember.bind(null, m.user_id)} submit="Remove from salon"><></></ActionForm>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {can("members:invite") && (
        <section className="grid gap-3">
          <h2 className="font-heading text-xl">Invite someone</h2>
          {invites.length > 0 && (
            <ul className="grid gap-2">
              {invites.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="font-medium">{i.email}</span>
                  <span className="text-muted-foreground">{i.role}{i.staff_name && ` · ${i.staff_name}`} · open until {formatDate(i.expires)}</span>
                  <form action={revokeInvite.bind(null, i.id)} className="ml-auto">
                    <Button type="submit" variant="ghost" size="sm" aria-label={`Revoke invite for ${i.email}`}>Revoke</Button>
                  </form>
                </li>
              ))}
            </ul>
          )}
          <ActionForm action={inviteMember} submit="Send invite">
            <Field label="Email" name="email" type="email" required maxLength={200} />
            <SelectField label="Role" name="roleId" defaultValue={defaultRole} options={roleOptions} />
            <SelectField label="Staff profile (whose bookings are “theirs”)" name="staffId" defaultValue=""
              options={[{ value: "", label: "None (e.g. front desk)" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} />
          </ActionForm>
        </section>
      )}
      </div>

      {can("roles:view") && (
        <section className="grid gap-3">
          <h2 className="font-heading text-xl">Roles</h2>
          {roles.map((r) => (
            <details key={r.id} className="rounded-xl bg-muted/50 p-3">
              <summary className="cursor-pointer">
                <span className="font-medium">{r.name}</span>{" "}
                <span className="text-sm text-muted-foreground">
                  · {r.members} {r.members === 1 ? "person" : "people"} · {r.is_owner ? "everything" : `${r.permissions.length} permissions`}
                  {r.is_system && !r.is_owner && " · built-in"}
                </span>
              </summary>
              <div className="grid gap-4 pt-3">
                {r.is_owner ? (
                  <p className="text-sm text-muted-foreground">Owners can do everything, including managing the team. This role can’t be changed.</p>
                ) : (
                  <fieldset disabled={!can("roles:manage")} className="contents">
                    {/* key: remount with the saved values after a save */}
                    <ActionForm key={r.permissions.join()} action={saveRole.bind(null, r.id)} submit="Save role">
                      <Field label="Name" name="name" defaultValue={r.name} required maxLength={50} readOnly={r.is_system} />
                      <PermissionBoxes checked={r.permissions} />
                    </ActionForm>
                    {!r.is_system && <ActionForm action={deleteRole.bind(null, r.id)} submit="Delete role"><></></ActionForm>}
                  </fieldset>
                )}
                {history.has(r.id) && (
                  <details className="text-sm">
                    <summary className="cursor-pointer text-muted-foreground">Change history</summary>
                    <ul className="grid gap-1 pt-2">
                      {history.get(r.id)!.map((ch, i) => (
                        <li key={i}>
                          {formatDateTime(ch.occurred_at, tenant.timezone)} · {ch.actor ?? "A former team member"}{" "}
                          {ch.action} <span className="font-medium">{PERMISSIONS[ch.permission as Permission]?.label ?? ch.permission}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            </details>
          ))}
          {can("roles:manage") && (
            <details className="rounded-xl bg-muted/50 p-3">
              <summary className="cursor-pointer font-medium">Add a role</summary>
              <div className="pt-3">
                <ActionForm key={roles.length} action={saveRole.bind(null, null)} submit="Add role">
                  <Field label="Name" name="name" placeholder="e.g. Senior stylist" required maxLength={50} />
                  <PermissionBoxes checked={[]} />
                </ActionForm>
              </div>
            </details>
          )}
        </section>
      )}
    </Panel>
  );
}
