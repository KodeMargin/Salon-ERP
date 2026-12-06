import { PageHeader, Panel } from "@/components/page-header";
import { withUser } from "@/lib/db";
import { HoursForm } from "./settings/hours-form";
import { DetailsForm } from "./setup/details-form";

/**
 * First-login setup: until the salon has its phone, email, address and opening hours, the owner sees this in place of
 * every /app page (the layout swaps it in, so there's no redirect to loop). Each part saves on its own; once both are
 * done, refresh() re-renders the layout and the page they asked for shows.
 */
export async function Onboarding({ userId, tenantId }: { userId: string; tenantId: string }) {
  const { t, hours } = await withUser(userId, async (c) => {
    const [t, hours] = await Promise.all([
      c.query("select name, email, phone, address, timezone, currency from tenants where id = $1", [tenantId]),
      c.query("select weekday, to_char(open_time, 'HH24:MI') open, to_char(close_time, 'HH24:MI') close from business_hours where tenant_id = $1 order by open_time", [tenantId]),
    ]);
    return { t: t.rows[0], hours: hours.rows };
  });
  if (!t) return null;
  const details = !!(t.email && t.phone && t.address);
  if (details && hours.length) return null;

  return (
    <Panel className="grid gap-6">
      <PageHeader title="Finish setting up your salon"
        description="Customers see these on your booking page and in their emails. Save both parts to start using Aura." />
      <div className="grid max-w-3xl gap-8">
        <section aria-labelledby="setup-details" className="grid gap-3">
          <h2 id="setup-details" className="font-medium">1. Salon details {details && <span className="text-sm font-normal text-muted-foreground">(saved)</span>}</h2>
          <DetailsForm t={t} submit="Save details" />
        </section>
        <section aria-labelledby="setup-hours" className="grid gap-3">
          <h2 id="setup-hours" className="font-medium">2. Opening hours {hours.length > 0 && <span className="text-sm font-normal text-muted-foreground">(saved)</span>}</h2>
          <HoursForm hours={hours} timezone={t.timezone} />
        </section>
      </div>
    </Panel>
  );
}
