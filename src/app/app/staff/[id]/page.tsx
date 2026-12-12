import { parsePhoneNumberFromString } from "libphonenumber-js";
import Link from "next/link";
import { FILL_TAB, FILL_TABS, PageHeader, Panel, SPLIT, Tag } from "@/components/page-header";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { Avatar } from "@/components/avatar";
import { FormDialog } from "@/components/form-dialog";
import { ImageUpload } from "@/components/image-upload";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { requireFeaturePermission } from "@/lib/auth/server";
import { countryOptions, formatPhone } from "@/lib/country";
import { withUser } from "@/lib/db";
import { formatDate, formatDateTime, formatHours, formatPeriod, formatPrice, WEEK } from "@/lib/format";
import { inviteMember } from "../../team/actions";
import {
  addTimeOff, decideTimeOff, deleteCommissionRule, deleteShift, deleteStaff, deleteTimeOff, removeStaffPhoto, saveCommissionRule, saveShift, saveStaff,
  saveStaffHours, saveStaffPhoto, saveStaffServices,
} from "../actions";
import { TIME_OFF, TimeOffFields } from "../status";

const check = "size-4 accent-primary";
const timeInput = "h-8 rounded-lg border border-input bg-card shadow-[0_1px_2px_rgb(60_20_30/0.04)] px-2";
type Range = { weekday: number; start: string; end: string };
const TABS = ["profile", "services", "hours", "time-off", "attendance", "commission"];

export default async function StaffMemberPage({ params, searchParams }: PageProps<"/app/staff/[id]">) {
  const { user, tenant, can, hasFeature, role: me } = await requireFeaturePermission("staff", "staff:view");
  const readOnly = !can("staff:manage"); // a disabled <fieldset> disables every control in it
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const tab = String((await searchParams).tab);

  const data = await withUser(user.id, async (c) => {
    const q = (sql: string, args: unknown[] = [tenant.id, id]) => c.query(sql, args).then((r) => r.rows);
    const local = (col: string) => `to_char(${col} at time zone $3, 'YYYY-MM-DD"T"HH24:MI')`;
    // Commission (RLS: none without commission:manage) and the targets a rule can have.
    const [rules, categories, products, shifts] = await Promise.all([
      q(`select r.id, r.pct, r.fixed, coalesce(v.name, p.name, k.name) target,
                case when v.id is not null then 'Service' when p.id is not null then 'Product' when k.id is not null then 'Category' end kind
           from commission_rules r left join services v on v.id = r.service_id left join products p on p.id = r.product_id
           left join service_categories k on k.id = r.category_id
          where r.tenant_id = $1 and r.staff_id = $2 order by num_nonnulls(r.category_id, r.service_id, r.product_id), kind, target`),
      q("select id, name from service_categories where tenant_id = $1 order by sort_order, name", [tenant.id]),
      q("select id, name from products where tenant_id = $1 and is_active and usage <> 'professional' order by name", [tenant.id]),
      q(`select id, clock_in, clock_out, ${local("clock_in")} in_local, ${local("clock_out")} out_local,
                extract(epoch from coalesce(clock_out, now()) - clock_in)::float8 / 60 minutes
           from attendance where tenant_id = $1 and staff_id = $2 and clock_in > now() - interval '31 days' order by clock_in desc`,
        [tenant.id, id, tenant.timezone]),
    ]);
    const [[s], [salonRow], services, hours, businessHours, timeOff, [invite], roles, levels] = await Promise.all([
      q(`select s.*, exists (select 1 from tenant_members m where m.tenant_id = s.tenant_id and m.staff_id = s.id) has_login
           from staff s where s.tenant_id = $1 and s.id = $2`),
      q("select phone from tenants where id = $1", [tenant.id]),
      q(`select v.id, v.name, k.name category, v.is_active, v.is_addon, ss.staff_id is not null assigned
           from services v left join staff_services ss on ss.service_id = v.id and ss.staff_id = $2
           left join service_categories k on k.tenant_id = v.tenant_id and k.id = v.category_id
          where v.tenant_id = $1 order by v.is_addon, k.sort_order nulls last, v.sort_order, v.name`),
      q(`select weekday, to_char(start_time, 'HH24:MI') start, to_char(end_time, 'HH24:MI') "end"
           from staff_hours where tenant_id = $1 and staff_id = $2 order by start_time`),
      q(`select weekday, to_char(open_time, 'HH24:MI') start, to_char(close_time, 'HH24:MI') "end"
           from business_hours where tenant_id = $1 order by open_time`, [tenant.id]),
      q(`select id, reason, status, to_char(start_at at time zone $3, 'YYYY-MM-DD HH24:MI') s, to_char(end_at at time zone $3, 'YYYY-MM-DD HH24:MI') e
           from staff_time_off where tenant_id = $1 and staff_id = $2 and end_at > now() order by status <> 'pending', start_at`, [tenant.id, id, tenant.timezone]),
      q(`select to_char(expires_at at time zone $3, 'YYYY-MM-DD') expires from invites
          where tenant_id = $1 and staff_id = $2 and used_at is null and expires_at > now()
          order by expires_at desc limit 1`, [tenant.id, id, tenant.timezone]),
      q("select id, name, is_owner from roles where tenant_id = $1 order by is_owner desc, name", [tenant.id]),
      q("select id, name from staff_levels where tenant_id = $1 order by sort_order, name", [tenant.id]),
    ]);
    return { s, salonPhone: salonRow?.phone as string | null | undefined, services, hours: hours as Range[], businessHours: businessHours as Range[], timeOff, invite, roles, levels, rules, categories, products, shifts };
  });
  const commission = can("commission:manage") && hasFeature("commission");
  const rate = (r: { pct: string | null; fixed: string | null }) => (r.pct !== null ? `${Number(r.pct)}%` : `${formatPrice(r.fixed!, tenant.currency)} per item`);
  const targets = [
    { value: "default", label: "Default (everything else)" },
    ...data.categories.map((k) => ({ value: `category:${k.id}`, label: `Category · ${k.name}` })),
    ...data.services.filter((v) => v.is_active).map((v) => ({ value: `service:${v.id}`, label: `Service · ${v.name}` })),
    ...data.products.map((p) => ({ value: `product:${p.id}`, label: `Product · ${p.name}` })),
  ];
  const worked = data.shifts.reduce((a: number, x: { minutes: number }) => a + x.minutes, 0);
  const { s, services, timeOff, invite } = data;
  const roleOptions = data.roles.filter((r) => me.isOwner || !r.is_owner).map((r) => ({ value: r.id, label: r.name }));
  if (!s) notFound();
  const phoneCountry = (s.phone && parsePhoneNumberFromString(s.phone)?.country)
    || (data.salonPhone && parsePhoneNumberFromString(data.salonPhone)?.country)
    || "";
  // A new staff member starts from the salon's opening hours.
  const byDay = Map.groupBy(data.hours.length ? data.hours : data.businessHours, (r) => r.weekday);

  return (
    <Panel fill className="grid gap-6">
      <PageHeader title={s.name} back={{ href: "/app/staff", label: "Staff" }} />
      <Tabs className={FILL_TABS} defaultValue={TABS.includes(tab) && (tab !== "commission" || commission) ? tab : "profile"}>
        <TabsList>
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="services">Services</TabsTrigger>
          <TabsTrigger value="hours">Hours</TabsTrigger>
          <TabsTrigger value="time-off">Time off</TabsTrigger>
          <TabsTrigger value="attendance">Attendance</TabsTrigger>
          {commission && <TabsTrigger value="commission">Commission</TabsTrigger>}
        </TabsList>

        <TabsContent value="profile" className={`grid items-start gap-8 pt-4 lg:grid-cols-[minmax(0,1fr)_22rem] ${SPLIT}`}>
          <fieldset disabled={readOnly} className="contents">
          <ActionForm action={saveStaff.bind(null, s.id)} submit="Save profile">
            <Field label="Name" name="name" defaultValue={s.name} required maxLength={100} />
            <Field label="Email" name="email" type="email" defaultValue={s.email ?? ""} />
            <div data-field className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
              <SelectField label="Country code" name="phoneCountry" options={countryOptions} defaultValue={phoneCountry} />
              <Field label="Phone" name="phone" type="tel" autoComplete="tel" placeholder="77 123 4567" defaultValue={s.phone ? formatPhone(s.phone) : ""} />
            </div>
            <Field label="Years of experience (optional)" name="experience" type="number" inputMode="numeric" min={0} max={70} step={1} defaultValue={s.experience_years ?? ""} />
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
          <section className="grid gap-3">
            <h2 className="font-heading text-xl">Photo</h2>
            <div className="flex flex-wrap items-center gap-4">
              <Avatar src={s.photo_url} name={s.name} className="size-20 text-2xl" />
              {!readOnly && (
                <div className="grid gap-1">
                  <ImageUpload action={saveStaffPhoto.bind(null, s.id)} label={s.photo_url ? "Change photo" : "Upload photo"} />
                  {s.photo_url && <form action={removeStaffPhoto.bind(null, s.id)}><Button type="submit" variant="ghost" size="sm" className="text-muted-foreground">Remove photo</Button></form>}
                </div>
              )}
            </div>
            <p className="text-sm text-muted-foreground">Shown on the booking page. {s.has_login && `${s.name} can also change it on their Profile.`}</p>
          </section>
          <section className="grid gap-2">
            <h2 className="font-heading text-xl">Login</h2>
            {s.has_login ? (
              <p className="text-sm text-muted-foreground">
                {s.name} has a login and sees their own bookings.{" "}
                {can("members:update") && <Link href="/app/team" className="underline">Change their role on the Team page.</Link>}
              </p>
            ) : can("members:invite") ? (
              <ActionForm action={inviteMember} submit={invite ? "Create a new invite link" : "Invite to log in"} allowUnchanged>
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
            <p className="text-sm text-muted-foreground">Removes {s.name} with their hours and time off. Staff with bookings can only be made inactive.</p>
            <FormDialog label="Delete staff member" title={`Delete ${s.name}?`} variant="outline"
              description={`This permanently removes ${s.name}'s profile, hours, and time off.`}>
              <ActionForm action={deleteStaff.bind(null, s.id)} submit="Confirm delete" variant="destructive" allowUnchanged><></></ActionForm>
            </FormDialog>
          </section>
          </fieldset>
          </div>
        </TabsContent>

        <TabsContent value="services" className={`pt-4 ${FILL_TAB}`}>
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

        <TabsContent value="hours" className={`pt-4 ${FILL_TAB}`}>
          <fieldset disabled={readOnly} className="contents">
          {/* ponytail: two ranges per day covers split shifts; a third would be dropped on save. */}
          <ActionForm action={saveStaffHours.bind(null, s.id)} submit="Save hours">
            <p className="text-muted-foreground">
              Times are in {tenant.timezone.replaceAll("_", " ")}. Untick days off. Use the second range for a split shift (e.g. 09:00-13:00 and 14:00-18:00).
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
                      -
                      <input type="time" name={`to_${d}_${i}`} aria-label={`${day} range ${i + 1} end`} defaultValue={r[i]?.end ?? (i ? "" : "18:00")} className={timeInput} />
                    </div>
                  ))}
                </fieldset>
              );
            })}
          </ActionForm>
          </fieldset>
        </TabsContent>

        <TabsContent value="time-off" className={`grid items-start gap-6 pt-4 lg:grid-cols-2 ${SPLIT}`}>
          <fieldset disabled={readOnly} className="contents">
          {timeOff.length ? (
            <ul className="grid gap-2">
              {timeOff.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium">{formatPeriod(o.s, o.e)}</span>
                  <Tag tone={TIME_OFF[o.status].tone}>{TIME_OFF[o.status].label}</Tag>
                  <span className="text-muted-foreground">{o.reason}</span>
                  <span className="ml-auto flex">
                    {o.status !== "approved" && (
                      <form action={decideTimeOff.bind(null, o.id, "approved")}><Button type="submit" variant="ghost" size="sm">Approve</Button></form>
                    )}
                    {o.status === "pending" && (
                      <form action={decideTimeOff.bind(null, o.id, "rejected")}><Button type="submit" variant="ghost" size="sm">Decline</Button></form>
                    )}
                    <form action={deleteTimeOff.bind(null, o.id)}>
                      <Button type="submit" variant="ghost" size="sm" aria-label={`Remove time off ${formatPeriod(o.s, o.e)}`}>Remove</Button>
                    </form>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No upcoming time off.</p>
          )}
          {/* key: remount (clear the fields) once the new entry is in the list */}
          <ActionForm key={timeOff.length} action={addTimeOff.bind(null, s.id)} submit="Add time off">
            <TimeOffFields timezone={tenant.timezone} />
          </ActionForm>
          </fieldset>
        </TabsContent>

        {/* 1.59: staff clock themselves in on "My time"; fixes here are logged in the audit log. */}
        <TabsContent value="attendance" className={`grid items-start gap-6 pt-4 lg:grid-cols-[minmax(0,1fr)_22rem] ${SPLIT}`}>
          <section className="grid gap-2">
            <p className="text-muted-foreground">Last 31 days: <span className="font-medium text-foreground">{formatHours(worked)}</span> worked.</p>
            {data.shifts.length === 0 && <p className="text-muted-foreground">No shifts yet.</p>}
            <ul className="grid gap-2">
              {data.shifts.map((x) => readOnly ? (
                <li key={x.id} className="flex flex-wrap gap-x-3 text-sm">
                  <span>{formatDateTime(x.clock_in, tenant.timezone)}</span>
                  <span className="text-muted-foreground">{x.clock_out ? formatHours(x.minutes) : "clocked in"}</span>
                </li>
              ) : (
                <li key={x.id} className="grid gap-2 rounded-xl bg-muted/50 p-3">
                  <ActionForm action={saveShift.bind(null, s.id, x.id)} submit="Save" variant="outline">
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="Clock in" name="clockIn" type="datetime-local" defaultValue={x.in_local} required />
                      <Field label={x.clock_out ? `Clock out · ${formatHours(x.minutes)}` : "Clock out (still in)"} name="clockOut" type="datetime-local" defaultValue={x.out_local ?? ""} />
                    </div>
                  </ActionForm>
                  <form action={deleteShift.bind(null, x.id)}><Button type="submit" variant="ghost" size="sm">Delete shift</Button></form>
                </li>
              ))}
            </ul>
          </section>
          {!readOnly && (
            <section className="grid gap-2">
              <h2 className="font-heading text-xl">Add a shift</h2>
              <ActionForm key={data.shifts.length} action={saveShift.bind(null, s.id, null)} submit="Add shift">
                <p className="text-sm text-muted-foreground">For a forgotten clock-in. Times are in {tenant.timezone.replaceAll("_", " ")}. Every change is logged.</p>
                <Field label="Clock in" name="clockIn" type="datetime-local" required />
                <Field label="Clock out" name="clockOut" type="datetime-local" />
              </ActionForm>
            </section>
          )}
        </TabsContent>

        {commission && (
          <TabsContent value="commission" className={`grid items-start gap-6 pt-4 lg:grid-cols-[minmax(0,1fr)_22rem] ${SPLIT}`}>
            <section className="grid gap-2">
              <p className="text-muted-foreground">
                Worked out on each line when it&apos;s checked out, from the price after discounts and before tax, and kept on the sale.
                A service or product&apos;s own rule wins, then its category&apos;s, then the default. Gift cards earn none.
              </p>
              {data.rules.length === 0 ? <p className="text-muted-foreground">No commission for {s.name} yet.</p> : (
                <ul className="grid gap-1">
                  {data.rules.map((r) => (
                    <li key={r.id} className="flex items-center gap-3 text-sm">
                      <span className="font-medium">{r.kind ? `${r.kind} · ${r.target}` : "Default"}</span>
                      <span className="tabular-nums">{rate(r)}</span>
                      <form action={deleteCommissionRule.bind(null, r.id)} className="ml-auto">
                        <Button type="submit" variant="ghost" size="sm">Remove</Button>
                      </form>
                    </li>
                  ))}
                </ul>
              )}
              <Link href={`/app/commission?staff=${s.id}`} className="text-sm underline">See what {s.name} has earned</Link>
            </section>
            <section className="grid gap-2">
              <h2 className="font-heading text-xl">Add or change a rule</h2>
              <ActionForm key={data.rules.length} action={saveCommissionRule.bind(null, s.id)} submit="Save rule">
                <SelectField label="For" name="target" options={targets} />
                <Field label="Commission" name="rate" placeholder="10% or 5 per item" required maxLength={12} />
              </ActionForm>
            </section>
          </TabsContent>
        )}
      </Tabs>
    </Panel>
  );
}
