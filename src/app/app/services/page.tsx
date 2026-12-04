import { ActionForm, Field, SelectField } from "@/components/action-form";
import { PageHeader, Panel } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { requirePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { formatDuration, formatPrice } from "@/lib/format";
import { deleteService, moveService, saveService } from "./actions";

type Service = {
  id: string; name: string; category: string | null; description: string | null;
  duration_min: number; price: string; price_from: boolean; is_active: boolean; tax_rate_id: string | null;
};
type Option = { value: string; label: string };

const check = "size-4 accent-primary";

/** Same fields for "add" and "edit"; `p` prefixes ids so many forms can share the page. */
function ServiceFields({ s, p, taxes }: { s?: Service; p: string; taxes: Option[] }) {
  return (
    <>
      {s && <input type="hidden" name="id" value={s.id} />}
      <Field label="Name" id={`${p}-name`} name="name" defaultValue={s?.name} required maxLength={100} />
      <Field label="Category" id={`${p}-category`} name="category" list="categories" placeholder="Hair, Nails, Skin…" defaultValue={s?.category ?? ""} maxLength={50} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Duration (minutes)" id={`${p}-duration`} name="duration" type="number" min={5} max={720} step={5} defaultValue={s?.duration_min ?? 30} required />
        <Field label="Price" id={`${p}-price`} name="price" type="number" inputMode="decimal" min={0} step={0.01} defaultValue={s?.price ?? ""} required />
      </div>
      {taxes.length > 1 && <SelectField label="Tax" name="taxRateId" options={taxes} defaultValue={s?.tax_rate_id ?? ""} />}
      <label className="grid gap-2 text-sm font-medium">
        Description (optional)
        <Textarea name="description" rows={2} maxLength={1000} defaultValue={s?.description ?? ""} className="font-normal" />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="priceFrom" defaultChecked={s?.price_from} className={check} />
        Price varies (shows “from” before the price)
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="isActive" defaultChecked={s?.is_active ?? true} className={check} />
        Bookable (shown on the booking page)
      </label>
    </>
  );
}

export default async function ServicesPage() {
  const { user, tenant, can } = await requirePermission("services:view");
  const { services, rates } = await withUser(user.id, async (c) => {
    // ponytail: categories sort alphabetically; add a category order if salons ask for one.
    const [services, rates] = await Promise.all([
      c.query<Service>(
        `select id, name, category, description, duration_min, price, price_from, is_active, tax_rate_id
           from services where tenant_id = $1 order by category nulls last, sort_order, name, id`,
        [tenant.id],
      ),
      c.query("select id, name, rate::float8 rate from tax_rates where tenant_id = $1 order by name", [tenant.id]),
    ]);
    return { services: services.rows, rates: rates.rows };
  });
  // Rates are added in Settings → Tax & receipts.
  const taxes = [{ value: "", label: "No tax" }, ...rates.map((r) => ({ value: r.id, label: `${r.name} (${r.rate}%)` }))];
  const groups = Map.groupBy(services, (s) => s.category);

  return (
    <Panel className="grid gap-6">
      <fieldset disabled={!can("services:manage")} className="contents">
      <PageHeader title="Services" description="What customers can book, with duration and price." />
      <datalist id="categories">
        {[...groups.keys()].filter(Boolean).map((c) => <option key={c} value={c!} />)}
      </datalist>

      {/* Wide screens: the list on the left, the add form beside it. */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="grid gap-6">
      {services.length === 0 && <p className="text-muted-foreground">No services yet. Add the first one.</p>}

      {[...groups].map(([category, list]) => (
        <section key={category ?? ""} className="grid gap-2">
          <h2 className="font-heading text-xl">{category ?? "No category"}</h2>
          <ul className="grid gap-2">
            {list.map((s, i) => (
              <li key={s.id} className="grid grid-cols-[1fr_auto] items-start gap-2 rounded-lg border p-3">
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-medium">{s.name}</span>
                    <span className="text-sm text-muted-foreground">
                      {formatDuration(s.duration_min)} · {formatPrice(s.price, tenant.currency, s.price_from)}
                    </span>
                    {!s.is_active && <Badge variant="secondary">Hidden</Badge>}
                  </summary>
                  <div className="grid gap-4 pt-4">
                    <ActionForm action={saveService} submit="Save service">
                      <ServiceFields s={s} p={s.id} taxes={taxes} />
                    </ActionForm>
                    <ActionForm action={deleteService.bind(null, s.id)} submit="Delete service">
                      <span className="sr-only">Delete {s.name}</span>
                    </ActionForm>
                  </div>
                </details>
                <div className="flex gap-1">
                  <form action={moveService.bind(null, s.id, "up")}>
                    <Button type="submit" variant="ghost" size="sm" disabled={i === 0} aria-label={`Move ${s.name} up`}>↑</Button>
                  </form>
                  <form action={moveService.bind(null, s.id, "down")}>
                    <Button type="submit" variant="ghost" size="sm" disabled={i === list.length - 1} aria-label={`Move ${s.name} down`}>↓</Button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      </div>

      <section className="grid gap-4 rounded-lg border p-4 lg:sticky lg:top-20">
        <h2 className="font-heading text-xl">Add a service</h2>
        {/* key: remount (clear the fields) once the new service is in the list */}
        <ActionForm key={services.length} action={saveService} submit="Add service">
          <ServiceFields p="new" taxes={taxes} />
        </ActionForm>
      </section>
      </div>
      </fieldset>
    </Panel>
  );
}
