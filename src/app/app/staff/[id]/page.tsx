import Link from "next/link";
import { PageHeader, Panel } from "@/components/page-header";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { requirePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { formatDate, WEEK } from "@/lib/format";
import { inviteMember } from "../../team/actions";
import { addTimeOff, deleteStaff, deleteTimeOff, saveStaff, saveStaffHours, saveStaffServices } from "../actions";

const check = "size-4 accent-primary";
const timeInput = "h-8 rounded-lg border border-input px-2";
type Range = { weekday: number; start: string; end: string };

/** Local "YYYY-MM-DD HH:MM" pair → "Tue, 8 Dec 2026, 12:00–13:00" or a whole-day range. */
function formatTimeOff(start: string, end: string) {
  const [sd, st] = start.split(" "), [ed, et] = end.split(" ");
  if (st === "00:00" && et === "00:00") {
    const last = new Date(Date.parse(`${ed}T00:00:00Z`) - 864e5).toISOString().slice(0, 10); // end is the next midnight
    return sd === last ? formatDate(sd) : `${formatDate(sd)} – ${formatDate(last)}`;
  }
  return sd === ed ? `${formatDate(sd)}, ${st}–${et}` : `${formatDate(sd)} ${st} – ${formatDate(ed)} ${et}`;
}

export default async function StaffMemberPage({ params }: PageProps<"/app/staff/[id]">) {
  const { user, tenant, can, role: me } = await requirePermission("staff:view");
  const readOnly = !can("staff:manage"); // a disabled <fieldset> disables every control in it
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const data = await withUser(user.id, async (c) => {
    const q = (sql: string, args: unknown[] = [tenant.id, id]) => c.query(sql, args).then((r) => r.rows);
    const [[s], services, hours, businessHours, timeOff, [invite], roles, levels] = await Promise.all([
      q(`select s.*, exists (select 1 from tenant_members m where m.tenant_id = s.tenant_id and m.staff_id = s.id) has_login
           from staff s where s.tenant_id = $1 and s.id = $2`),
      q(`select v.id, v.name, k.name category, v.is_active, v.is_addon, ss.staff_id is not null assigned
           from services v left join staff_services ss on ss.service_id = v.id and ss.staff_id = $2
           left join service_categories k on k.tenant_id = v.tenant_id and k.id = v.category_id
          where v.tenant_id = $1 order by v.is_addon, k.sort_order nulls last, v.sort_order, v.name`),
      q(`select weekday, to_char(start_time, 'HH24:MI') start, to_char(end_time, 'HH24:MI') "end"
           from staff_hours where tenant_id = $1 and staff_id = $2 order by start_time`),
      q(`select weekday, to_char(open_time, 'HH24:MI') start, to_char(close_time, 'HH24:MI') "end"
           from business_hours where tenant_id = $1 order by open_time`, [tenant.id]),
      q(`select id, reason, to_char(start_at at time zone $3, 'YYYY-MM-DD HH24:MI') s, to_char(end_at at time zone $3, 'YYYY-MM-DD HH24:MI') e
           from staff_time_off where tenant_id = $1 and staff_id = $2 and end_at > now() order by start_at`, [tenant.id, id, tenant.timezone]),
      q(`select to_char(expires_at at time zone $3, 'YYYY-MM-DD') expires from invites
          where tenant_id = $1 and staff_id = $2 and used_at is null and expires_at > now()
          order by expires_at desc limit 1`, [tenant.id, id, tenant.timezone]),
      q("select id, name, is_owner from roles where tenant_id = $1 order by is_owner desc, name", [tenant.id]),
      q("select id, name from staff_levels where tenant_id = $1 order by sort_order, name", [tenant.id]),
    ]);
    return { s, services, hours: hours as Range[], businessHours: businessHours as Range[], timeOff, invite, roles, levels };
  });
  const { s, services, timeOff, invite } = data;
  const roleOptions = data.roles.filter((r) => me.isOwner || !r.is_owner).map((r) => ({ value: r.id, label: r.name }));
  if (!s) notFound();
  // A new staff member starts from the salon's opening hours.
  const byDay = Map.groupBy(data.hours.length ? data.hours : data.businessHours, (r) => r.weekday);

  return (
    <Panel className="grid gap-6">
      <PageHeader title={s.name} back={{ href: "/app/staff", label: "Staff" }} />
      <Tabs defaultValue="profile">
        <TabsList>
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="services">Services</TabsTrigger>
          <TabsTrigger value="hours">Hours</TabsTrigger>
          <TabsTrigger value="time-off">Time off</TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="grid items-start gap-8 pt-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <fieldset disabled={readOnly} className="contents">
          <ActionForm action={saveStaff.bind(null, s.id)} submit="Save profile">
            <Field label="Name" name="name" defaultValue={s.name} required maxLength={100} />
            <Field label="Email" name="email" type="email" defaultValue={s.email ?? ""} />
            <Field label="Photo URL" name="photoUrl" type="url" placeholder="https://…" defaultValue={s.photo_url ?? ""} />
            {data.levels.length > 0 && (
              <SelectField label="Level (sets their prices)" name="levelId" defaultValue={s.level_id ?? ""}
                options={[{ value: "", label: "No level" }, ...data.levels.map((l) => ({ value: l.id, label: l.name }))]} />
            )}
            <div className="grid gap-2">
              <Label htmlFor="bio">Bio</Label>
              <Textarea id="bio" name="bio" rows={3} maxLength={1000} defaultValue={s.bio ?? ""} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="isActive" defaultChecked={s.is_active} className={check} />
              Active (bookable, shown on the booking page)
            </label>
          </ActionForm>
          </fieldset>

          <div className="grid gap-8">
          <section className="grid gap-2">
            <h2 className="font-heading text-xl">Login</h2>
            {s.has_login ? (
              <p className="text-sm text-muted-foreground">
                {s.name} has a login and sees their own bookings.{" "}
                {can("members:update") && <Link href="/app/team" className="underline">Change their role on the Team page.</Link>}
              </p>
            ) : can("members:invite") ? (
              <ActionForm action={inviteMember} submit={invite ? "Create a new invite link" : "Invite to log in"}>
                <p className="text-sm text-muted-foreground">
                  {invite
                    ? `An invite is open until ${formatDate(invite.expires)}. A new link replaces it.`
                    : `Give ${s.name} a login. The role decides what they can see and do.`}
                </p>
                <input type="hidden" name="staffId" value={s.id} />
                <Field label="Email" name="email" type="email" defaultValue={s.email ?? ""} required maxLength={200} />
                <SelectField label="Role" name="roleId" defaultValue={data.roles.find((r) => r.name === "Stylist")?.id} options={roleOptions} />
              </ActionForm>
            ) : (
              <p className="text-sm text-muted-foreground">No login yet. Someone who manages the team can invite {s.name}.</p>
            )}
          </section>
          <fieldset disabled={readOnly} className="contents">
          <section className="grid gap-2">
            <h2 className="font-heading text-xl">Delete</h2>
            <ActionForm action={deleteStaff.bind(null, s.id)} submit="Delete staff member">
              <p className="text-sm text-muted-foreground">Removes {s.name} with their hours and time off. Staff with bookings can only be made inactive.</p>
            </ActionForm>
          </section>
          </fieldset>
          </div>
        </TabsContent>

        <TabsContent value="services" className="pt-4">
          <fieldset disabled={readOnly} className="contents">
          {services.length ? (
            <ActionForm action={saveStaffServices.bind(null, s.id)} submit="Save services">
              <p className="text-muted-foreground">Services {s.name} can do.</p>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {services.map((v) => (
                <label key={v.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="service" value={v.id} defaultChecked={v.assigned} className={check} />
                  {v.name}
                  <span className="text-muted-foreground">{[v.category, v.is_addon && "add-on", !v.is_active && "hidden"].filter(Boolean).join(" · ")}</span>
                </label>
              ))}
              </div>
            </ActionForm>
          ) : (
            <p className="text-muted-foreground">No services yet. <Link href="/app/services" className="underline">Add services</Link> first.</p>
          )}
          </fieldset>
        </TabsContent>

        <TabsContent value="hours" className="pt-4">
          <fieldset disabled={readOnly} className="contents">
          {/* ponytail: two ranges per day covers split shifts; a third would be dropped on save. */}
          <ActionForm action={saveStaffHours.bind(null, s.id)} submit="Save hours">
            <p className="text-muted-foreground">
              Times are in {tenant.timezone.replaceAll("_", " ")}. Untick days off. Use the second range for a split shift (e.g. 09:00–13:00 and 14:00–18:00).
            </p>
            {WEEK.map(([d, day]) => {
              const r = byDay.get(d) ?? [];
              return (
                <fieldset key={d} className="grid items-center gap-2 sm:grid-cols-[7rem_auto_auto] sm:justify-start sm:gap-x-8">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name={`works_${d}`} defaultChecked={r.length > 0} className={check} />
                    {day}
                  </label>
                  {[0, 1].map((i) => (
                    <div key={i} className="flex items-center gap-1">
                      <input type="time" name={`from_${d}_${i}`} aria-label={`${day} range ${i + 1} start`} defaultValue={r[i]?.start ?? (i ? "" : "09:00")} className={timeInput} />
                      –
                      <input type="time" name={`to_${d}_${i}`} aria-label={`${day} range ${i + 1} end`} defaultValue={r[i]?.end ?? (i ? "" : "18:00")} className={timeInput} />
                    </div>
                  ))}
                </fieldset>
              );
            })}
          </ActionForm>
          </fieldset>
        </TabsContent>

        <TabsContent value="time-off" className="grid items-start gap-6 pt-4 lg:grid-cols-2">
          <fieldset disabled={readOnly} className="contents">
          {timeOff.length ? (
            <ul className="grid gap-2">
              {timeOff.map((o) => (
                <li key={o.id} className="flex items-center gap-3">
                  <span className="font-medium">{formatTimeOff(o.s, o.e)}</span>
                  <span className="text-muted-foreground">{o.reason}</span>
                  <form action={deleteTimeOff.bind(null, o.id)} className="ml-auto">
                    <Button type="submit" variant="ghost" size="sm" aria-label={`Remove time off ${formatTimeOff(o.s, o.e)}`}>Remove</Button>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No upcoming time off.</p>
          )}
          {/* key: remount (clear the fields) once the new entry is in the list */}
          <ActionForm key={timeOff.length} action={addTimeOff.bind(null, s.id)} submit="Add time off">
            <p className="text-muted-foreground">Leave the times blank for whole days. Times are in {tenant.timezone.replaceAll("_", " ")}.</p>
            <div className="grid grid-cols-2 gap-2">
              <Field label="From" name="fromDate" type="date" required />
              <Field label="Start time" name="fromTime" type="time" />
              <Field label="To (blank = same day)" name="toDate" type="date" />
              <Field label="End time" name="toTime" type="time" />
            </div>
            <Field label="Reason (optional)" name="reason" placeholder="Lunch, leave, appointment…" maxLength={200} />
          </ActionForm>
          </fieldset>
        </TabsContent>
      </Tabs>
    </Panel>
  );
}
