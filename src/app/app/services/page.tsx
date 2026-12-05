import { ActionForm, Field, SelectField, SuggestField } from "@/components/action-form";
import { PageHeader, Panel, SPLIT } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { requirePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { formatDuration, formatPrice } from "@/lib/format";
import { MENU_CATEGORIES } from "@/lib/service-menu";
import { deleteBundle, deleteResource, deleteService, moveCategory, moveService, saveBundle, saveResource, saveService } from "./actions";
import { MenuPicker } from "./menu-picker";

type Service = {
  id: string; name: string; category: string | null; category_id: string | null; description: string | null;
  duration_min: number; buffer_min: number | null; price: string; price_from: boolean; is_active: boolean; is_addon: boolean; tax_rate_id: string | null;
  addons: string[]; resources: string[]; staff: string[]; level_prices: Record<string, { price: string; duration: number | null }>;
};
type Bundle = { id: string; name: string; description: string | null; price: string; is_active: boolean; services: string[] };
type Option = { value: string; label: string };
/** staff: null when this login can't change who does what (staff:manage). */
type Ctx = { categories: string[]; taxes: Option[]; levels: Option[]; addons: Service[]; resources: { id: string; name: string }[]; staff: Option[] | null; pricing: boolean; buffer: number };

const check = "size-4 accent-primary";
const group = "grid gap-2 rounded-xl bg-card p-3 text-sm shadow-panel";

/** Same fields for "add" and "edit"; `p` prefixes ids so many forms can share the page. */
function ServiceFields({ s, p, x }: { s?: Service; p: string; x: Ctx }) {
  return (
    <>
      {s && <input type="hidden" name="id" value={s.id} />}
      <Field label="Name" id={`${p}-name`} name="name" defaultValue={s?.name} required maxLength={100} />
      <SuggestField label="Category" id={`${p}-category`} name="category" suggestions={x.categories} placeholder="Pick or type, e.g. Nails"
        defaultValue={s?.category ?? ""} maxLength={50} newHint="Not in the list yet: it becomes a new category." />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Duration (minutes)" id={`${p}-duration`} name="duration" type="number" min={5} max={720} step={5} defaultValue={s?.duration_min ?? 30} required />
        <Field label="Price" id={`${p}-price`} name="price" type="number" inputMode="decimal" min={0} step={0.01} defaultValue={s?.price ?? ""} required disabled={!x.pricing} />
      </div>
      <Field label={`Buffer after (minutes, blank = salon’s ${x.buffer})`} id={`${p}-buffer`} name="buffer" type="number" min={0} max={240} step={5} defaultValue={s?.buffer_min ?? ""} />
      {x.taxes.length > 1 && <SelectField label="Tax" name="taxRateId" options={x.taxes} defaultValue={s?.tax_rate_id ?? ""} />}
      <label className="grid gap-2 text-sm font-medium">
        Description (optional)
        <Textarea name="description" rows={2} maxLength={1000} defaultValue={s?.description ?? ""} className="font-normal" />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="priceFrom" defaultChecked={s?.price_from} disabled={!x.pricing} className={check} />
        Price varies (shows “from” before the price)
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="isActive" defaultChecked={s?.is_active ?? true} className={check} />
        Bookable (shown on the booking page)
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="isAddon" defaultChecked={s?.is_addon} className={check} />
        Add-on (only offered as an extra to other services)
      </label>
      {!s?.is_addon && x.addons.filter((a) => a.id !== s?.id).length > 0 && (
        <fieldset className={group}>
          <legend className="px-1 font-medium">Extras offered with it</legend>
          {x.addons.filter((a) => a.id !== s?.id).map((a) => (
            <label key={a.id} className="flex items-center gap-2">
              <input type="checkbox" name="addon" value={a.id} defaultChecked={s?.addons.includes(a.id)} className={check} /> {a.name}
            </label>
          ))}
        </fieldset>
      )}
      {x.staff && x.staff.length > 0 && !s?.is_addon && (
        <fieldset className={group}>
          <legend className="px-1 font-medium">Done by (only they can be booked for it)</legend>
          <input type="hidden" name="staffField" value="1" />
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {x.staff.map((m) => (
              <label key={m.value} className="flex items-center gap-2">
                <input type="checkbox" name="staff" value={m.value} defaultChecked={s?.staff.includes(m.value)} className={check} /> {m.label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {x.resources.length > 0 && (
        <fieldset className={group}>
          <legend className="px-1 font-medium">Needs (a free one is required to book)</legend>
          {x.resources.map((r) => (
            <label key={r.id} className="flex items-center gap-2">
              <input type="checkbox" name="resource" value={r.id} defaultChecked={s?.resources.includes(r.id)} className={check} /> {r.name}
            </label>
          ))}
        </fieldset>
      )}
      {x.levels.length > 0 && (
        <fieldset className={group} disabled={!x.pricing}>
          <legend className="px-1 font-medium">Price by stylist level (blank = the price above)</legend>
          {x.levels.map((l) => (
            <div key={l.value} className="grid grid-cols-[minmax(0,1fr)_6rem_6rem] items-center gap-2">
              <span>{l.label}</span>
              <input name={`lp_price_${l.value}`} type="number" inputMode="decimal" min={0} step={0.01} aria-label={`${l.label} price`} placeholder="Price"
                defaultValue={s?.level_prices[l.value]?.price ?? ""} className="h-8 rounded-lg border border-input bg-card shadow-[0_1px_2px_rgb(60_20_30/0.04)] px-2" />
              <input name={`lp_dur_${l.value}`} type="number" min={5} max={720} step={5} aria-label={`${l.label} minutes`} placeholder="Minutes"
                defaultValue={s?.level_prices[l.value]?.duration ?? ""} className="h-8 rounded-lg border border-input bg-card shadow-[0_1px_2px_rgb(60_20_30/0.04)] px-2" />
            </div>
          ))}
        </fieldset>
      )}
    </>
  );
}

function BundleFields({ b, services, pricing }: { b?: Bundle; services: Option[]; pricing: boolean }) {
  const opts = [{ value: "", label: "—" }, ...services];
  return (
    <>
      {b && <input type="hidden" name="id" value={b.id} />}
      <Field label="Name" id={`${b?.id ?? "new"}-bname`} name="name" defaultValue={b?.name} required maxLength={100} />
      <Field label="Package price" id={`${b?.id ?? "new"}-bprice`} name="price" type="number" inputMode="decimal" min={0} step={0.01} defaultValue={b?.price ?? ""} required disabled={!pricing} />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <SelectField key={i} label={`Service ${i + 1}${i > 1 ? " (optional)" : ""}`} name={`svc_${i}`} options={opts} defaultValue={b?.services[i] ?? ""} />
      ))}
      <Field label="Description (optional)" id={`${b?.id ?? "new"}-bdesc`} name="description" defaultValue={b?.description ?? ""} maxLength={1000} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="isActive" defaultChecked={b?.is_active ?? true} className={check} /> Bookable
      </label>
      <p className="text-xs text-muted-foreground">Booked back to back; the package price is split across the services in proportion to their own prices.</p>
    </>
  );
}

export default async function ServicesPage() {
  const { user, tenant, can } = await requirePermission("services:view");
  const data = await withUser(user.id, async (c) => {
    const q = (sql: string) => c.query(sql, [tenant.id]).then((r) => r.rows);
    const [services, categories, rates, levels, resources, bundles, [t], staff] = await Promise.all([
      q(`select v.id, v.name, k.name category, v.category_id, v.description, v.duration_min, v.buffer_min, v.price, v.price_from,
                v.is_active, v.is_addon, v.tax_rate_id,
                array(select addon_id from service_addons a where a.service_id = v.id) addons,
                array(select resource_id from service_resources r where r.service_id = v.id) resources,
                array(select staff_id from staff_services ss where ss.service_id = v.id) staff,
                coalesce((select json_object_agg(level_id, json_build_object('price', price, 'duration', duration_min))
                            from service_level_prices lp where lp.service_id = v.id), '{}') level_prices
           from services v left join service_categories k on k.tenant_id = v.tenant_id and k.id = v.category_id
          where v.tenant_id = $1 order by k.sort_order nulls last, k.name, v.sort_order, v.name, v.id`),
      q("select id, name from service_categories where tenant_id = $1 order by sort_order, name, id"),
      q("select id, name, rate::float8 rate from tax_rates where tenant_id = $1 order by name"),
      q("select id, name from staff_levels where tenant_id = $1 order by sort_order, name"),
      q("select id, name, kind, quantity from resources where tenant_id = $1 order by name"),
      q(`select b.id, b.name, b.description, b.price, b.is_active, array(select service_id from bundle_services s where s.bundle_id = b.id order by position) services
           from bundles b where b.tenant_id = $1 order by b.sort_order, b.name`),
      q("select buffer_min from tenants where id = $1"),
      q("select id, name from staff where tenant_id = $1 and is_active order by sort_order, name"),
    ]);
    return { services: services as Service[], categories, rates, levels, resources, bundles: bundles as Bundle[], buffer: t.buffer_min as number, staff };
  });
  const { services, categories, resources, bundles } = data;
  const x: Ctx = {
    // Own categories first, then the standard ones (src/lib/service-menu.ts) not used yet.
    categories: [...new Set([...data.categories.map((k) => k.name as string), ...MENU_CATEGORIES])],
    // Rates are added in Settings → Tax & receipts, levels on the Staff page.
    taxes: [{ value: "", label: "No tax" }, ...data.rates.map((r) => ({ value: r.id, label: `${r.name} (${r.rate}%)` }))],
    levels: data.levels.map((l) => ({ value: l.id, label: l.name })),
    addons: services.filter((s) => s.is_addon),
    resources,
    staff: can("staff:manage") ? data.staff.map((m) => ({ value: m.id, label: m.name })) : null,
    pricing: can("prices:update"),
    buffer: data.buffer,
  };
  const byCategory = Map.groupBy(services, (s) => s.category_id);
  const sections = [...categories.map((k) => ({ id: k.id as string | null, name: k.name as string })), { id: null, name: "No category" }]
    .filter((k) => byCategory.has(k.id));
  const serviceOptions = services.filter((s) => !s.is_addon).map((s) => ({ value: s.id, label: s.name }));
  const name = (id: string) => services.find((s) => s.id === id)?.name;

  return (
    <Panel fill className="grid gap-6">
      <fieldset disabled={!can("services:manage")} className="contents">
      <PageHeader title="Services" description="What customers can book: services, extras, packages, and the rooms and equipment they need." />

      {/* Wide screens: the list on the left, the add form beside it. */}
      <div className={`grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] ${SPLIT}`}>
      <div className="grid gap-6">
      <details open={services.length < 5} className="group rounded-xl bg-muted/50 p-4">
        <summary className="flex cursor-pointer list-none items-start gap-3 [&::-webkit-details-marker]:hidden">
          <span className="grid flex-1 gap-0.5">
            <span className="font-heading text-xl">Add from the salon menu</span>
            <span className="text-sm text-muted-foreground">Ready-made services for hair, nails, massage, facials, waxing, lashes and makeup. Pick yours and set your prices.</span>
          </span>
          <span className="text-sm text-muted-foreground group-open:hidden">Show</span>
          <span className="hidden text-sm text-muted-foreground group-open:inline">Hide</span>
        </summary>
        <div className="pt-4">
          <MenuPicker have={services.map((s) => s.name.toLowerCase())} staff={x.staff} pricing={x.pricing} currency={tenant.currency} />
        </div>
      </details>

      {sections.map((k, ki) => {
        const list = byCategory.get(k.id)!;
        return (
          <section key={k.id ?? ""} className="grid gap-2">
            <div className="flex items-center gap-1">
              <h2 className="mr-auto font-heading text-xl">{k.name}</h2>
              {k.id && (
                <>
                  <form action={moveCategory.bind(null, k.id, "up")}>
                    <Button type="submit" variant="ghost" size="sm" disabled={ki === 0} aria-label={`Move ${k.name} up`}>↑</Button>
                  </form>
                  <form action={moveCategory.bind(null, k.id, "down")}>
                    <Button type="submit" variant="ghost" size="sm" disabled={ki === sections.filter((s) => s.id).length - 1} aria-label={`Move ${k.name} down`}>↓</Button>
                  </form>
                </>
              )}
            </div>
            <ul className="grid gap-2">
              {list.map((s, i) => (
                <li key={s.id} className="grid grid-cols-[1fr_auto] items-start gap-2 rounded-xl bg-muted/50 p-3">
                  <details>
                    <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-medium">{s.name}</span>
                      <span className="text-sm text-muted-foreground">
                        {formatDuration(s.duration_min)} · {formatPrice(s.price, tenant.currency, s.price_from || Object.keys(s.level_prices).length > 0)}
                      </span>
                      {s.is_addon && <Badge variant="outline">Add-on</Badge>}
                      {!s.is_active && <Badge variant="secondary">Hidden</Badge>}
                      {s.is_active && !s.is_addon && s.staff.length === 0 && <Badge variant="destructive">Nobody does it yet: not bookable</Badge>}
                    </summary>
                    <div className="grid gap-4 pt-4">
                      <ActionForm action={saveService} submit="Save service">
                        <ServiceFields s={s} p={s.id} x={x} />
                      </ActionForm>
                      <ActionForm action={deleteService.bind(null, s.id)} submit="Delete service" variant="outline">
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
        );
      })}

      <section className="grid gap-2">
        <h2 className="font-heading text-xl">Packages</h2>
        {bundles.length === 0 && <p className="text-sm text-muted-foreground">Two or more services booked together at one price, e.g. cut + colour.</p>}
        <ul className="grid gap-2">
          {bundles.map((b) => (
            <li key={b.id} className="rounded-xl bg-muted/50 p-3">
              <details>
                <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium">{b.name}</span>
                  <span className="text-sm text-muted-foreground">{b.services.map(name).join(" + ")} · {formatPrice(b.price, tenant.currency)}</span>
                  {!b.is_active && <Badge variant="secondary">Hidden</Badge>}
                </summary>
                <div className="grid gap-4 pt-4">
                  <ActionForm action={saveBundle} submit="Save package"><BundleFields b={b} services={serviceOptions} pricing={x.pricing} /></ActionForm>
                  <ActionForm action={deleteBundle.bind(null, b.id)} submit="Delete package" variant="outline"><span className="sr-only">Delete {b.name}</span></ActionForm>
                </div>
              </details>
            </li>
          ))}
        </ul>
        {serviceOptions.length > 1 && (
          <details className="rounded-xl bg-muted/50 p-3">
            <summary className="cursor-pointer font-medium">Add a package</summary>
            <div className="pt-4">
              <ActionForm key={bundles.length} action={saveBundle} submit="Add package"><BundleFields services={serviceOptions} pricing={x.pricing} /></ActionForm>
            </div>
          </details>
        )}
      </section>

      <section className="grid gap-2">
        <h2 className="font-heading text-xl">Rooms and equipment</h2>
        <p className="text-sm text-muted-foreground">Tick what a service needs in its settings; it&apos;s only bookable when one is free.</p>
        <ul className="grid gap-2">
          {resources.map((r) => (
            <li key={r.id} className="grid gap-2 rounded-xl bg-muted/50 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <ActionForm action={saveResource} submit="Save">
                <input type="hidden" name="id" value={r.id} />
                <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_5rem] gap-2">
                  <Field label="Name" id={`${r.id}-rname`} name="name" defaultValue={r.name} required maxLength={100} />
                  <SelectField label="Kind" name="kind" defaultValue={r.kind} options={[{ value: "room", label: "Room" }, { value: "equipment", label: "Equipment" }]} />
                  <Field label="How many" id={`${r.id}-rqty`} name="quantity" type="number" min={1} max={50} defaultValue={r.quantity} required />
                </div>
              </ActionForm>
              <ActionForm action={deleteResource.bind(null, r.id)} submit="Delete" variant="outline"><span className="sr-only">Delete {r.name}</span></ActionForm>
            </li>
          ))}
        </ul>
        <ActionForm key={resources.length} action={saveResource} submit="Add room or equipment">
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_5rem] gap-2">
            <Field label="Name" id="new-rname" name="name" placeholder="Treatment room" required maxLength={100} />
            <SelectField label="Kind" name="kind" options={[{ value: "room", label: "Room" }, { value: "equipment", label: "Equipment" }]} />
            <Field label="How many" id="new-rqty" name="quantity" type="number" min={1} max={50} defaultValue={1} required />
          </div>
        </ActionForm>
      </section>
      </div>

      <section className="grid gap-4 rounded-xl bg-muted/50 p-4">
        <h2 className="font-heading text-xl">Add a service</h2>
        {!x.pricing && <p className="text-sm text-muted-foreground">New services start at no charge; someone who can change prices sets the price.</p>}
        {/* key: remount (clear the fields) once the new service is in the list */}
        <ActionForm key={services.length} action={saveService} submit="Add service">
          <ServiceFields p="new" x={x} />
        </ActionForm>
      </section>
      </div>
      </fieldset>
    </Panel>
  );
}
