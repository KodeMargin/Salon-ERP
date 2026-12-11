import { ActionForm } from "@/components/action-form";
import { PageHeader, Panel, Tag } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { requireFeature } from "@/lib/auth/server";
import { addDays, localDate } from "@/lib/availability";
import { withUser } from "@/lib/db";
import { formatDateTime, formatHours, formatPeriod, formatTime } from "@/lib/format";
import { clock, deleteTimeOff, requestTimeOff } from "../staff/actions";
import { TIME_OFF, TimeOffFields } from "../staff/status";

/** 1.56, 1.59: the login's own staff profile: clock in and out, hours worked, time off requests. */
export default async function MyTimePage() {
  const { user, tenant, staffId } = await requireFeature("bookings");
  if (!staffId) {
    return <Panel><PageHeader title="My time" description="Your login isn’t linked to a staff profile, so there are no shifts or time off to show." /></Panel>;
  }
  const today = localDate(new Date(), tenant.timezone);
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  const { shifts, timeOff } = await withUser(user.id, async (c) => {
    const [{ rows: shifts }, { rows: timeOff }] = await Promise.all([
      c.query(
        `select id, clock_in, clock_out, extract(epoch from coalesce(clock_out, now()) - clock_in)::float8 / 60 minutes,
                clock_in >= $3::timestamp at time zone $4 this_week
           from attendance where tenant_id = $1 and staff_id = $2 and clock_in > now() - interval '14 days' order by clock_in desc`,
        [tenant.id, staffId, monday, tenant.timezone]),
      c.query(
        `select id, reason, status, to_char(start_at at time zone $3, 'YYYY-MM-DD HH24:MI') s, to_char(end_at at time zone $3, 'YYYY-MM-DD HH24:MI') e
           from staff_time_off where tenant_id = $1 and staff_id = $2 and end_at > now() order by start_at`,
        [tenant.id, staffId, tenant.timezone]),
    ]);
    return { shifts, timeOff };
  });
  const open = shifts.find((x) => !x.clock_out);
  const week = shifts.filter((x) => x.this_week).reduce((a, x) => a + x.minutes, 0);

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Panel className="grid gap-4">
        <PageHeader title="My time" description={`This week: ${formatHours(week)}`} />
        <form action={clock.bind(null, open ? "out" : "in")} className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="lg" variant={open ? "outline" : "default"}>{open ? "Clock out" : "Clock in"}</Button>
          <span className="text-sm text-muted-foreground">
            {open ? `Clocked in since ${formatTime(open.clock_in, tenant.timezone)}` : "Not clocked in"}
          </span>
        </form>
        <h2 className="font-medium">Last two weeks</h2>
        {shifts.length === 0 ? <p className="text-sm text-muted-foreground">No shifts yet.</p> : (
          <ul className="grid gap-1 text-sm">
            {shifts.map((x) => (
              <li key={x.id} className="flex gap-3">
                <span>{formatDateTime(x.clock_in, tenant.timezone)}{x.clock_out && ` - ${formatTime(x.clock_out, tenant.timezone)}`}</span>
                <span className="ml-auto tabular-nums text-muted-foreground">{x.clock_out ? formatHours(x.minutes) : "now"}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">A wrong or forgotten shift? Ask your manager to fix it.</p>
      </Panel>

      <Panel className="grid gap-4">
        <PageHeader title="Time off" description="Requests block your calendar once they're approved." />
        {timeOff.length > 0 && (
          <ul className="grid gap-2">
            {timeOff.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium">{formatPeriod(o.s, o.e)}</span>
                <Tag tone={TIME_OFF[o.status].tone}>{TIME_OFF[o.status].label}</Tag>
                <span className="text-muted-foreground">{o.reason}</span>
                {o.status === "pending" && (
                  <form action={deleteTimeOff.bind(null, o.id)} className="ml-auto"><Button type="submit" variant="ghost" size="sm">Withdraw</Button></form>
                )}
              </li>
            ))}
          </ul>
        )}
        <ActionForm key={timeOff.length} action={requestTimeOff} submit="Request time off">
          <TimeOffFields timezone={tenant.timezone} />
        </ActionForm>
      </Panel>
    </div>
  );
}
