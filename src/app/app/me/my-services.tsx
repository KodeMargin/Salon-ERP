import { ActionForm } from "@/components/action-form";
import { Chip } from "@/components/chip";
import { withUser } from "@/lib/db";
import { saveMyServices } from "./actions";

/** The salon's services by category as tick-pills, the ones this staff member does ticked. */
export async function MyServicesForm({ userId, tenantId, staffId, submit, allowUnchanged }: { userId: string; tenantId: string; staffId: string; submit: string; allowUnchanged?: boolean }) {
  const services = await withUser(userId, async (c) => (await c.query<{ id: string; name: string; category: string | null; mine: boolean }>(
    `select v.id, v.name, k.name category, exists (select 1 from staff_services ss where ss.service_id = v.id and ss.staff_id = $2) mine
       from services v left join service_categories k on k.tenant_id = v.tenant_id and k.id = v.category_id
      where v.tenant_id = $1 and v.is_active and not v.is_addon
      order by k.sort_order nulls last, k.name, v.sort_order, v.name`, [tenantId, staffId])).rows);
  if (!services.length) return <p className="text-sm text-muted-foreground">The salon hasn’t added any services yet.</p>;
  return (
    <ActionForm action={saveMyServices} submit={submit} allowUnchanged={allowUnchanged}>
      {[...Map.groupBy(services, (s) => s.category ?? "Other")].map(([category, list]) => (
        <fieldset key={category} className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">{category}</legend>
          <div className="flex flex-wrap gap-2">
            {list.map((s) => <Chip key={s.id} name="service" value={s.id} label={s.name} defaultChecked={s.mine} />)}
          </div>
        </fieldset>
      ))}
    </ActionForm>
  );
}

/**
 * First login of a member with a staff profile: until they've chosen their services once, the layout shows this in place
 * of every /app page (like the owner's Onboarding). null once chosen, or when there's nothing to choose from.
 */
export async function StylistSetup({ userId, tenantId, staffId }: { userId: string; tenantId: string; staffId: string }) {
  const s = await withUser(userId, async (c) => (await c.query(
    `select name, services_chosen_at is not null chosen,
            exists (select 1 from services where tenant_id = $1 and is_active and not is_addon) has_services
       from staff where tenant_id = $1 and id = $2`, [tenantId, staffId])).rows[0]);
  if (!s || s.chosen || !s.has_services) return null;
  return (
    <section className="mx-auto grid w-full max-w-2xl gap-6 rounded-2xl bg-card p-5 shadow-panel md:p-7">
      <div className="grid gap-1">
        <h1 className="font-heading text-3xl font-medium tracking-tight">Welcome, {s.name.split(" ")[0]}</h1>
        <p className="text-sm text-muted-foreground">
          Which services do you do? Customers can only book you for the ones you tick. You can change them any time on your Profile.
        </p>
      </div>
      <MyServicesForm userId={userId} tenantId={tenantId} staffId={staffId} submit="Save and continue" allowUnchanged />
    </section>
  );
}
