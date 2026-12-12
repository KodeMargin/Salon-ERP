import { ChevronRight, Plus, Sparkles } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ActionForm, Field, SelectField, SuggestField } from "@/components/action-form";
import { Chip } from "@/components/chip";
import { PageHeader, Panel, Segmented, Tag } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { requireFeaturePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { formatDuration, formatPrice } from "@/lib/format";
import { MENU_CATEGORIES } from "@/lib/service-menu";
import { deleteBundle, deleteResource, deleteService, moveBundle, saveBundle, saveResource, saveService } from "./actions";
import { ConfirmDelete, EditSheet } from "@/components/edit-sheet";
import { ServiceList, type Group } from "./editor";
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

const TABS = [["services", "Services"], ["packages", "Packages"], ["rooms", "Rooms & equipment"]] as const;
const check = "size-4 accent-primary";
const row = "grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 px-4 py-3 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60";
const legend = "mb-3 font-heading text-lg";

/** An on/off setting as a switch with a line saying what it does. */
function Toggle({ name, label, hint, defaultChecked, disabled }: { name: string; label: string; hint: string; defaultChecked?: boolean; disabled?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border p-3 transition-colors has-checked:border-primary/40 has-checked:bg-primary/5">
      <span className="grid gap-0.5">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </span>
      <input type="checkbox" role="switch" name={name} defaultChecked={defaultChecked} disabled={disabled}
        className="relative mt-0.5 h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full bg-input outline-none transition-colors before:absolute before:top-0.5 before:left-0.5 before:size-4 before:rounded-full before:bg-white before:shadow-sm before:transition-transform checked:bg-primary checked:before:translate-x-4 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50" />
    </label>
  );
}

/** Same fields for "add" and "edit": the basics first, then who and how it's booked, the rest folded away. `p` prefixes ids. */
function ServiceFields({ s, p, x }: { s?: Service; p: string; x: Ctx }) {
  const extras = x.addons.filter((a) => a.id !== s?.id);
  const more = [
    "buffer time",
    x.taxes.length > 1 && "tax",
    extras.length > 0 && !s?.is_addon && "extras",
    x.resources.length > 0 && "rooms and equipment",
    x.levels.length > 0 && "prices by stylist level",
  ].filter(Boolean).join(", ");
  const moreSet = !!s && (s.buffer_min != null || !!s.tax_rate_id || s.addons.length > 0 || s.resources.length > 0 || Object.keys(s.level_prices).length > 0);
  return (
    <>
      {s && <input type="hidden" name="id" value={s.id} />}
      <fieldset className="grid gap-4">
        <legend className={legend}>Basics</legend>
        <Field label="Name" id={`${p}-name`} name="name" defaultValue={s?.name} placeholder="Cut & blow-dry" required maxLength={100} />
        <SuggestField label="Category" id={`${p}-category`} name="category" suggestions={x.categories} placeholder="Pick or type, e.g. Nails"
          defaultValue={s?.category ?? ""} maxLength={50} newHint="Not in the list yet: it becomes a new category." />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Minutes" id={`${p}-duration`} name="duration" type="number" min={5} max={720} step={5} defaultValue={s?.duration_min ?? 30} required />
          <Field label="Price" id={`${p}-price`} name="price" type="number" inputMode="decimal" min={0} step={0.01} defaultValue={s?.price ?? ""} required disabled={!x.pricing} />
        </div>
        <label className="-mt-1 flex items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" name="priceFrom" defaultChecked={s?.price_from} disabled={!x.pricing} className={check} />
          Price can vary: show “from” before it
        </label>
        {!x.pricing && <p className="-mt-2 text-xs text-muted-foreground">Only someone who can change prices sets the price.</p>}
        <label className="grid gap-2 text-sm font-medium">
          Description <span className="-mt-1.5 text-xs font-normal text-muted-foreground">Optional. Customers see it on the booking page.</span>
          <Textarea name="description" rows={3} maxLength={1000} defaultValue={s?.description ?? ""} className="font-normal" />
        </label>
      </fieldset>

      <fieldset className="grid gap-3">
        <legend className={legend}>Booking</legend>
        <Toggle name="isActive" label="Show on the booking page" hint="Off: hidden from customers, but you can still book it here." defaultChecked={s?.is_active ?? true} />
        <Toggle name="isAddon" label="Add-on only" hint="Not booked on its own: offered as an extra with other services." defaultChecked={s?.is_addon} />
        {x.staff && (
          <div className="grid gap-2 pt-1">
            <input type="hidden" name="staffField" value="1" />
            <span className="text-sm font-medium">Who does it</span>
            {x.staff.length ? (
              <>
                <div className="flex flex-wrap gap-2">
                  {/* A new service starts with everyone, so it can be booked straight away. */}
                  {x.staff.map((m) => <Chip key={m.value} name="staff" value={m.value} label={m.label} defaultChecked={s ? s.staff.includes(m.value) : true} />)}
                </div>
                <span className="text-xs text-muted-foreground">Customers can only book it with the people picked here.</span>
              </>
            ) : (
              <span className="text-sm text-muted-foreground">
                Nobody on your team yet. <Link href="/app/staff" className="text-foreground underline">Add staff</Link> so customers can book it.
              </span>
            )}
          </div>
        )}
      </fieldset>

      <details open={moreSet} className="group rounded-xl border">
        <summary className="flex cursor-pointer list-none items-center gap-2 p-3 [&::-webkit-details-marker]:hidden">
          <ChevronRight aria-hidden className="size-4 text-muted-foreground transition-transform group-open:rotate-90" />
          <span className="grid">
            <span className="text-sm font-medium">More options</span>
            <span className="text-xs text-muted-foreground first-letter:uppercase">{more}</span>
          </span>
        </summary>
        <div className="grid gap-4 border-t p-3">
          <Field label={`Buffer after (minutes). Blank: the salon’s ${x.buffer}`} id={`${p}-buffer`} name="buffer" type="number" min={0} max={240} step={5} defaultValue={s?.buffer_min ?? ""} />
          {x.taxes.length > 1 && <SelectField label="Tax" name="taxRateId" options={x.taxes} defaultValue={s?.tax_rate_id ?? ""} />}
          {!s?.is_addon && extras.length > 0 && (
            <div className="grid gap-2">
              <span className="text-sm font-medium">Extras offered with it</span>
              <div className="flex flex-wrap gap-2">
                {extras.map((a) => <Chip key={a.id} name="addon" value={a.id} label={a.name} defaultChecked={s?.addons.includes(a.id)} />)}
              </div>
            </div>
          )}
          {x.resources.length > 0 && (
            <div className="grid gap-2">
              <span className="text-sm font-medium">Needs</span>
              <div className="flex flex-wrap gap-2">
                {x.resources.map((r) => <Chip key={r.id} name="resource" value={r.id} label={r.name} defaultChecked={s?.resources.includes(r.id)} />)}
              </div>
              <span className="text-xs text-muted-foreground">It can only be booked when one of each is free.</span>
            </div>
          )}
          {x.levels.length > 0 && (
            <fieldset className="grid gap-2" disabled={!x.pricing}>
              <legend className="mb-2 text-sm font-medium">Price by stylist level <span className="font-normal text-muted-foreground">(blank: the price above)</span></legend>
              {x.levels.map((l) => (
                <div key={l.value} className="grid grid-cols-[minmax(0,1fr)_6rem_6rem] items-center gap-2 text-sm">
                  <span>{l.label}</span>
                  <input name={`lp_price_${l.value}`} type="number" inputMode="decimal" min={0} step={0.01} aria-label={`${l.label} price`} placeholder="Price"
                    defaultValue={s?.level_prices[l.value]?.price ?? ""} className="h-8 rounded-lg border border-input bg-card px-2" />
                  <input name={`lp_dur_${l.value}`} type="number" min={5} max={720} step={5} aria-label={`${l.label} minutes`} placeholder="Minutes"
                    defaultValue={s?.level_prices[l.value]?.duration ?? ""} className="h-8 rounded-lg border border-input bg-card px-2" />
                </div>
              ))}
            </fieldset>
          )}
        </div>
      </details>
    </>
  );
}

function BundleFields({ b, services, pricing }: { b?: Bundle; services: Option[]; pricing: boolean }) {
  const opts = [{ value: "", label: "None" }, ...services];
  return (
    <>
      {b && <input type="hidden" name="id" value={b.id} />}
      <Field label="Name" id={`${b?.id ?? "new"}-bname`} name="name" defaultValue={b?.name} placeholder="Cut & colour" required maxLength={100} />
      <Field label="Package price" id={`${b?.id ?? "new"}-bprice`} name="price" type="number" inputMode="decimal" min={0} step={0.01} defaultValue={b?.price ?? ""} required disabled={!pricing} />
      <fieldset className="grid gap-3">
        <legend className="mb-1 text-sm font-medium">Services, in the order they&apos;re done</legend>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <SelectField key={i} label={`${i + 1}.${i > 1 ? " (optional)" : ""}`} name={`svc_${i}`} options={opts} defaultValue={b?.services[i] ?? ""} />
        ))}
      </fieldset>
      <Field label="Description (optional)" id={`${b?.id ?? "new"}-bdesc`} name="description" defaultValue={b?.description ?? ""} maxLength={1000} />
      <Toggle name="isActive" label="Show on the booking page" hint="Booked back to back; the price is split across the services by their own prices." defaultChecked={b?.is_active ?? true} />
    </>
  );
}

function ResourceFields({ r }: { r?: { id: string; name: string; kind: string; quantity: number } }) {
  const p = r?.id ?? "new";
  return (
    <>
      {r && <input type="hidden" name="id" value={r.id} />}
      <Field label="Name" id={`${p}-rname`} name="name" defaultValue={r?.name} placeholder="Treatment room" required maxLength={100} />
      <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
        <SelectField label="Kind" name="kind" defaultValue={r?.kind ?? "room"} options={[{ value: "room", label: "Room" }, { value: "equipment", label: "Equipment" }]} />
        <Field label="How many" id={`${p}-rqty`} name="quantity" type="number" min={1} max={50} defaultValue={r?.quantity ?? 1} required />
      </div>
    </>
  );
}

export default async function ServicesPage({ searchParams }: PageProps<"/app/services">) {
  const { user, tenant, can, hasFeature } = await requireFeaturePermission("services", "services:view");
  const sp = await searchParams;
  const tab = TABS.find(([k]) => k === sp.tab)?.[0] ?? "services";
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
  const manage = can("services:manage");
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
  const staffName = new Map(data.staff.map((m) => [m.id as string, m.name as string]));
  const serviceOptions = services.filter((s) => !s.is_addon).map((s) => ({ value: s.id, label: s.name }));
  const name = (id: string) => services.find((s) => s.id === id)?.name;
  const money = (v: string, from = false) => formatPrice(v, tenant.currency, from);
  // services:manage off: every form shows but can't be changed (the sheet is portalled, so each one is locked itself).
  const lock = (n: ReactNode) => <fieldset disabled={!manage} className="contents">{n}</fieldset>;
  const href = (k: string) => k === "services" ? "/app/services" : `/app/services?tab=${k}`;
  const counts = { services: services.length, packages: bundles.length, rooms: resources.length };
  const addButton = buttonVariants({ className: "gap-1.5" });

  const status = (s: Service) => {
    if (!s.is_active) return <Tag tone="tone-grey">Hidden from the booking page</Tag>;
    if (s.is_addon) return <span>Offered as an extra</span>;
    if (s.staff.length === 0) return <Tag tone="tone-clay" className="text-foreground">Not bookable: nobody assigned</Tag>;
    const names = s.staff.map((id) => staffName.get(id)).filter(Boolean);
    return <span>{names.length === staffName.size && names.length > 1 ? "Everyone" : names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", ")}</span>;
  };

  const groups: Group[] = [...categories.map((k) => ({ id: k.id as string | null, name: k.name as string })), { id: null, name: "No category" }]
    .map((k) => ({
      ...k,
      rows: services.filter((s) => s.category_id === k.id).map((s) => ({
        id: s.id,
        name: s.name,
        text: `${s.name} ${s.description ?? ""}`.toLowerCase(),
        hidden: !s.is_active,
        addon: s.is_addon,
        unassigned: s.is_active && !s.is_addon && s.staff.length === 0,
        node: (
          <EditSheet className={row} title={s.name} description={s.category ?? "No category"} label={<>
            <span className="grid min-w-0 gap-0.5">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{s.name}</span>
                {s.is_addon && <Badge variant="outline">Add-on</Badge>}
              </span>
              <span className="truncate text-sm text-muted-foreground">{status(s)}</span>
            </span>
            <span className="text-right">
              <span className="block font-medium tabular-nums">{money(s.price, s.price_from || Object.keys(s.level_prices).length > 0)}</span>
              <span className="block text-xs text-muted-foreground">{formatDuration(s.duration_min)}</span>
            </span>
            <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
          </>}>
            {lock(<ActionForm action={saveService} submit="Save changes"><ServiceFields s={s} p={s.id} x={x} /></ActionForm>)}
            {manage && <ConfirmDelete action={deleteService.bind(null, s.id)} what="this service" />}
          </EditSheet>
        ),
      })),
    }))
    .filter((g) => g.rows.length);

  const menu = <MenuPicker have={services.map((s) => s.name.toLowerCase())} staff={x.staff} pricing={x.pricing} currency={tenant.currency} />;
  const newService = (
    <EditSheet className={addButton} title="Add a service" description="It goes on the booking page as soon as it's saved." label={<><Plus aria-hidden /> Add service</>}>
      {/* key: a fresh, empty form once the new service is in the list */}
      <ActionForm key={services.length} action={saveService} submit="Add service"><ServiceFields p="new" x={x} /></ActionForm>
    </EditSheet>
  );

  return (
    <Panel className="grid gap-6">
      <PageHeader title="Services" description="Everything customers can book, what it costs and who does it.">
        {manage && tab === "services" && <>
          <EditSheet wide className={buttonVariants({ variant: "outline", className: "gap-1.5" })} label={<><Sparkles aria-hidden /> Add from salon menu</>}
            title="Add from the salon menu" description="Ready-made services for hair, nails, massage, facials, waxing, lashes and makeup. Tick yours and set your prices.">
            {menu}
          </EditSheet>
          {hasFeature("data_import") && can("prices:update") &&
            <Link href="/app/settings/import?kind=services" className={buttonVariants({ variant: "outline" })}>Import CSV</Link>}
          {newService}
        </>}
        {manage && tab === "packages" && serviceOptions.length > 1 && (
          <EditSheet className={addButton} title="Add a package" description="Two or more services booked together at one price." label={<><Plus aria-hidden /> Add package</>}>
            <ActionForm key={bundles.length} action={saveBundle} submit="Add package"><BundleFields services={serviceOptions} pricing={x.pricing} /></ActionForm>
          </EditSheet>
        )}
        {manage && tab === "rooms" && (
          <EditSheet className={addButton} title="Add a room or equipment" description="Then pick it under More options on each service that needs it." label={<><Plus aria-hidden /> Add room or equipment</>}>
            <ActionForm key={resources.length} action={saveResource} submit="Add"><ResourceFields /></ActionForm>
          </EditSheet>
        )}
      </PageHeader>

      <div className="justify-self-start">
        <Segmented label="Show" options={TABS.map(([k, label]) => ({ href: href(k), label: `${label} ${counts[k]}`, active: tab === k }))} />
      </div>

      {tab === "services" && (services.length === 0 ? (
        <div className="grid gap-4 rounded-2xl bg-muted/50 p-5">
          <div className="grid gap-1">
            <h2 className="font-heading text-xl">Start with the salon menu</h2>
            <p className="text-sm text-muted-foreground">Tick the services you offer and set your prices, or add your own with “Add service”.</p>
          </div>
          {manage ? menu : <p className="text-sm text-muted-foreground">No services yet.</p>}
        </div>
      ) : (
        <ServiceList groups={groups} manage={manage} teamEmpty={data.staff.length === 0} />
      ))}

      {tab === "packages" && (bundles.length === 0 ? (
        <Empty>
          Two or more services booked together at one price, e.g. cut and colour.
          {serviceOptions.length < 2 && " Add at least two services first."}
        </Empty>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border">
          {bundles.map((b, i) => (
            <li key={b.id} className="flex items-center">
              <div className="min-w-0 flex-1">
                <EditSheet className={row} title={b.name} description="Package" label={<>
                  <span className="grid min-w-0 gap-0.5">
                    <span className="font-medium">{b.name}</span>
                    <span className="truncate text-sm text-muted-foreground">
                      {!b.is_active ? <Tag tone="tone-grey">Hidden from the booking page</Tag> : b.services.map(name).join(" + ")}
                    </span>
                  </span>
                  <span className="font-medium tabular-nums">{money(b.price)}</span>
                  <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
                </>}>
                  {lock(<ActionForm action={saveBundle} submit="Save changes"><BundleFields b={b} services={serviceOptions} pricing={x.pricing} /></ActionForm>)}
                  {manage && <ConfirmDelete action={deleteBundle.bind(null, b.id)} what="this package" />}
                </EditSheet>
              </div>
              {manage && bundles.length > 1 && (
                <div className="flex shrink-0 items-center gap-0.5 pr-2">
                  <form action={moveBundle.bind(null, b.id, "up")}>
                    <Button type="submit" variant="ghost" size="icon-sm" disabled={i === 0} aria-label={`Move ${b.name} up`}>↑</Button>
                  </form>
                  <form action={moveBundle.bind(null, b.id, "down")}>
                    <Button type="submit" variant="ghost" size="icon-sm" disabled={i === bundles.length - 1} aria-label={`Move ${b.name} down`}>↓</Button>
                  </form>
                </div>
              )}
            </li>
          ))}
        </ul>
      ))}

      {tab === "rooms" && (resources.length === 0 ? (
        <Empty>Rooms and equipment that only one booking can use at a time, like a treatment room or a pedicure chair. A service that needs one is only bookable when it&apos;s free.</Empty>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border">
          {resources.map((r) => {
            const used = services.filter((s) => s.resources.includes(r.id)).length;
            return (
              <li key={r.id}>
                <EditSheet className={row} title={r.name} description={r.kind === "room" ? "Room" : "Equipment"} label={<>
                  <span className="grid min-w-0 gap-0.5">
                    <span className="font-medium">{r.name}</span>
                    <span className="truncate text-sm text-muted-foreground">
                      {r.kind === "room" ? "Room" : "Equipment"} · {used ? `needed by ${used} service${used > 1 ? "s" : ""}` : "no service needs it yet"}
                    </span>
                  </span>
                  <span className="text-sm text-muted-foreground tabular-nums">{r.quantity > 1 && `${r.quantity} of them`}</span>
                  <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
                </>}>
                  {lock(<ActionForm action={saveResource} submit="Save changes"><ResourceFields r={r} /></ActionForm>)}
                  {manage && <ConfirmDelete action={deleteResource.bind(null, r.id)} what={r.kind === "room" ? "this room" : "this equipment"} />}
                </EditSheet>
              </li>
            );
          })}
        </ul>
      ))}
    </Panel>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-2xl bg-muted/50 p-6 text-center text-sm text-muted-foreground">{children}</p>;
}
