import { Check } from "lucide-react";
import Link from "next/link";
import { PageHeader, Panel } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { getPlatformSettings } from "@/lib/admin";
import type { TenantContext } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { dismissChecklist } from "./setup/actions";

/** 1.82: getting started, on the dashboard until everything is done or it's dismissed. Each item checks the data itself. */
export async function Checklist({ ctx }: { ctx: TenantContext }) {
  const { user, tenant, hasFeature } = ctx;
  const [r, settings] = await Promise.all([
    withUser(user.id, async (c) => (await c.query(
      `select t.checklist_dismissed_at is not null dismissed, (t.email is not null and t.phone is not null and t.address is not null) details, t.logo_url is not null logo,
              exists (select 1 from business_hours where tenant_id = t.id) hours,
              exists (select 1 from services where tenant_id = t.id) services,
              exists (select 1 from staff_services where tenant_id = t.id) staff,
              exists (select 1 from tax_rates where tenant_id = t.id) tax,
              (select count(*) from tenant_members where tenant_id = t.id) > 1 or exists (select 1 from invites where tenant_id = t.id) team,
              exists (select 1 from appointments where tenant_id = t.id and source = 'online') online
         from tenants t where t.id = $1`, [tenant.id])).rows[0]),
    getPlatformSettings(),
  ]);
  const items = ([
    [r.details, "Add your salon's phone and address", "/app/setup?step=details", true],
    [r.hours, "Set your opening hours", "/app/setup?step=hours", true],
    [r.services, "Add your services", "/app/setup?step=services", hasFeature("services")],
    [r.staff, "Add your staff and what they do", "/app/setup?step=staff", hasFeature("staff")],
    [r.tax, "Add your tax rate, if you charge tax", "/app/setup?step=tax", hasFeature("pos")],
    [r.logo, "Upload your logo", "/app/settings", true],
    [r.team, "Invite your team to log in", "/app/team", true],
    [r.online, "Share your booking link and take your first online booking", "/app/settings?tab=online", hasFeature("online_booking")],
  ] as const).filter(([, , , show]) => show);
  const left = items.filter(([done]) => !done).length;
  if (r.dismissed || left === 0) return null;

  return (
    <Panel className="grid gap-3">
      <PageHeader title="Getting started" description={`${items.length - left} of ${items.length} done`}>
        <form action={dismissChecklist}><Button type="submit" variant="ghost" size="sm">Hide</Button></form>
      </PageHeader>
      <ul className="grid gap-1 sm:grid-cols-2">
        {items.map(([done, label, href]) => (
          <li key={label}>
            <Link href={href} className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted ${done ? "text-muted-foreground line-through" : ""}`}>
              <span className={`grid size-5 shrink-0 place-items-center rounded-full border ${done ? "border-transparent bg-brand text-white" : ""}`}>{done && <Check className="size-3" />}</span>
              {label}
            </Link>
          </li>
        ))}
      </ul>
      {(settings.help_url || settings.support_email) && (
        <p className="text-sm text-muted-foreground">
          Stuck? {settings.help_url && <><a href={settings.help_url} target="_blank" rel="noreferrer" className="underline">Read the help centre</a>{settings.support_email && " or "}</>}
          {settings.support_email && <a href={`mailto:${settings.support_email}`} className="underline">email support</a>}.
        </p>
      )}
    </Panel>
  );
}
