import { ChevronRight, Plus, UserPlus } from "lucide-react";
import Link from "next/link";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { Avatar } from "@/components/avatar";
import { ConfirmDelete, EditSheet } from "@/components/edit-sheet";
import { PageHeader, Panel, Segmented } from "@/components/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/server";
import { PERMISSIONS, type Permission } from "@/lib/auth/permissions";
import { withUser } from "@/lib/db";
import { formatDate, formatDateTime } from "@/lib/format";
import { deleteRole, inviteMember, removeMember, resendInvite, revokeInvite, saveRole, setMemberRole, setMemberStaff } from "./actions";
import { PeopleList } from "./people";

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

const TABS = [["people", "People"], ["invites", "Pending invites"], ["roles", "Roles"]] as const;
const row = "grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 px-4 py-2.5 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60";

/**
 * Team members, open invites, the salon's roles and their change history, a tab each (each needs its own permission).
 * One slim row per person or role; clicking it opens a side panel to change it.
 */
export default async function TeamPage({ searchParams }: PageProps<"/app/team">) {
  const { user, tenant, role: me, can } = await requirePermission("members:view", "roles:view");
  const sp = await searchParams;
  const { members, invites, roles, staff, changes } = await withUser(user.id, async (c) => {
    const q = (sql: string, args: unknown[] = [tenant.id]) => c.query(sql, args).then((r) => r.rows);
    const [members, invites, roles, staff, changes] = await Promise.all([
      can("members:view") ? q(`select p.user_id, p.name, p.email, m.role_id, r.is_owner, s.id staff_id, s.name staff_name,
                coalesce(s.photo_url, m.photo_url) photo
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
      // Staff profiles nobody has a login for yet: the ones an invite can be for.
      q(`select s.id, s.name from staff s where s.tenant_id = $1 and s.is_active
            and not exists (select 1 from tenant_members m where m.tenant_id = s.tenant_id and m.staff_id = s.id)
          order by s.sort_order, s.name`),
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
  const roleName = (id: string) => roles.find((r) => r.id === id)?.name;

  const shown = TABS.filter(([k]) => k === "people" ? can("members:view") : k === "invites" ? invites.length > 0 : can("roles:view"));
  const tab = shown.find(([k]) => k === sp.tab)?.[0] ?? shown[0][0];
  const counts = { people: members.length, invites: invites.length, roles: roles.length };
  const add = buttonVariants({ className: "gap-1.5" });

  const inviteSheet = can("members:invite") && (
    <EditSheet stay className={add} label={<><UserPlus aria-hidden /> Invite someone</>} title="Invite someone"
      description="They get an email with a link to sign in. The role decides what they can see and do.">
      <ActionForm action={inviteMember} submit="Send invite">
        <Field label="Email" name="email" type="email" required maxLength={200} />
        <SelectField label="Role" name="roleId" defaultValue={defaultRole} options={roleOptions} />
        <SelectField label="Their staff profile (whose bookings are “theirs”)" name="staffId" defaultValue=""
          options={[{ value: "", label: "None (e.g. front desk)" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} />
        <p className="text-xs text-muted-foreground">Only staff without a login are listed. Add a stylist on the Staff page first if they&apos;re not here.</p>
      </ActionForm>
    </EditSheet>
  );

  return (
    <Panel className="grid gap-6">
      <PageHeader title="Team" description="People who can sign in to this salon, and what their roles allow.">
        {tab === "roles" && can("roles:manage") ? (
          <EditSheet wide className={add} label={<><Plus aria-hidden /> Add role</>} title="Add a role" description="Name it, then tick what people with it can do.">
            <ActionForm key={roles.length} action={saveRole.bind(null, null)} submit="Add role">
              <Field label="Name" name="name" placeholder="e.g. Senior stylist" required maxLength={50} />
              <PermissionBoxes checked={[]} />
            </ActionForm>
          </EditSheet>
        ) : inviteSheet}
      </PageHeader>

      {shown.length > 1 && (
        <div className="justify-self-start">
          <Segmented label="Show" options={shown.map(([k, label]) => ({ href: k === "people" ? "/app/team" : `/app/team?tab=${k}`, label: `${label} ${counts[k]}`, active: tab === k }))} />
        </div>
      )}

      {tab === "people" && (
        <PeopleList roles={roles.map((r) => ({ id: r.id, name: r.name }))} people={members.map((m) => {
          const editable = me.isOwner || (!m.is_owner && m.user_id !== user.id);
          const name = `${m.name || m.email}${m.user_id === user.id ? " (you)" : ""}`;
          return {
            id: m.user_id,
            text: `${m.name} ${m.email} ${m.staff_name ?? ""}`.toLowerCase(),
            roleId: m.role_id,
            node: (
              <EditSheet className={row} title={name} description={m.email} label={<>
                <span className="flex min-w-0 items-center gap-3">
                  <Avatar src={m.photo} name={m.name || m.email} className="size-9" />
                  <span className="grid min-w-0">
                    <span className="truncate font-medium">{name}</span>
                    <span className="truncate text-sm text-muted-foreground">{m.email}</span>
                  </span>
                </span>
                <span className="grid justify-items-end text-sm">
                  <span>{roleName(m.role_id)}</span>
                  {m.staff_name && <span className="hidden text-xs text-muted-foreground sm:block">Staff profile</span>}
                </span>
                <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
              </>}>
                <div className="flex items-center gap-3">
                  <Avatar src={m.photo} name={m.name || m.email} className="size-14 text-lg" />
                  <div className="grid text-sm">
                    <span className="text-muted-foreground">Staff profile</span>
                    {m.staff_id
                      ? <Link href={`/app/staff/${m.staff_id}`} className="font-medium underline-offset-4 hover:underline">{m.staff_name}</Link>
                      : <span>None. Their own bookings are empty.</span>}
                  </div>
                </div>
                {can("members:update") && (me.isOwner || !m.is_owner) && (
                  <ActionForm action={setMemberStaff.bind(null, m.user_id)} submit="Save staff link" variant="outline">
                    <SelectField
                      label="Linked staff profile"
                      name="staffId"
                      defaultValue={m.staff_id ?? ""}
                      options={[
                        { value: "", label: "None (e.g. front desk)" },
                        ...(m.staff_id && m.staff_name ? [{ value: m.staff_id, label: m.staff_name }] : []),
                        ...staff.map((s) => ({ value: s.id, label: s.name })),
                      ]}
                    />
                  </ActionForm>
                )}
                {editable && can("members:update") ? (
                  <ActionForm action={setMemberRole.bind(null, m.user_id)} submit="Change role">
                    <SelectField label="Role" name="roleId" defaultValue={m.role_id} options={roleOptions} />
                    <p className="text-xs text-muted-foreground">What each role can do is on the Roles tab.</p>
                  </ActionForm>
                ) : (
                  <p className="text-sm"><span className="text-muted-foreground">Role:</span> {roleName(m.role_id)}
                    {!editable && <span className="text-muted-foreground"> · {m.user_id === user.id ? "You can't change your own role." : "Only owners change an owner."}</span>}</p>
                )}
                {editable && can("members:remove") && (
                  m.user_id === user.id
                    ? <ConfirmDelete action={removeMember.bind(null, m.user_id)} verb="Leave" what="this salon" note="You won't be able to sign in here any more." />
                    : <ConfirmDelete action={removeMember.bind(null, m.user_id)} verb="Remove" what={`${m.name || m.email} from the salon`}
                        note="They can't sign in here any more. Their staff profile and bookings stay." />
                )}
              </EditSheet>
            ),
          };
        })} />
      )}

      {tab === "invites" && (
        <ul className="divide-y overflow-hidden rounded-xl border">
          {invites.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
              <span className="grid min-w-0">
                <span className="truncate font-medium">{i.email}</span>
                <span className="text-sm text-muted-foreground">{i.role}{i.staff_name && ` · ${i.staff_name}`} · open until {formatDate(i.expires)}</span>
              </span>
              <div className="ml-auto flex items-center gap-1">
                <ActionForm action={resendInvite.bind(null, i.id)} submit="Resend" variant="outline" allowUnchanged><></></ActionForm>
                <form action={revokeInvite.bind(null, i.id)}>
                  <Button type="submit" variant="ghost" size="sm" aria-label={`Revoke invite for ${i.email}`}>Revoke</Button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}

      {tab === "roles" && (
        <ul className="divide-y overflow-hidden rounded-xl border">
          {roles.map((r) => (
            <li key={r.id}>
              <EditSheet wide className={row} title={r.name} description={`${r.members} ${r.members === 1 ? "person" : "people"}${r.is_system && !r.is_owner ? " · built-in role" : ""}`} label={<>
                <span className="grid min-w-0">
                  <span className="truncate font-medium">{r.name}</span>
                  <span className="truncate text-sm text-muted-foreground">
                    {r.is_owner ? "Everything" : `${r.permissions.length} permission${r.permissions.length === 1 ? "" : "s"}`}{r.is_system && !r.is_owner && " · built-in"}
                  </span>
                </span>
                <span className="text-sm text-muted-foreground tabular-nums">{r.members} {r.members === 1 ? "person" : "people"}</span>
                <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
              </>}>
                {r.is_owner ? (
                  <p className="text-sm text-muted-foreground">Owners can do everything, including managing the team. This role can’t be changed.</p>
                ) : (
                  <fieldset disabled={!can("roles:manage")} className="contents">
                    {/* key: remount with the saved values after a save */}
                    <ActionForm key={r.permissions.join()} action={saveRole.bind(null, r.id)} submit="Save role">
                      <Field label="Name" name="name" defaultValue={r.name} required maxLength={50} readOnly={r.is_system} />
                      <PermissionBoxes checked={r.permissions} />
                    </ActionForm>
                    {!r.is_system && can("roles:manage") && <ConfirmDelete action={deleteRole.bind(null, r.id)} what={`the ${r.name} role`} />}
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
              </EditSheet>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
