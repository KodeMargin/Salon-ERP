import { notFound } from "next/navigation";
import { localDate } from "@/lib/availability";
import { pool } from "@/lib/db";
import { readSite, type Section, type Site } from "@/lib/site";
import { getPublicTenant, isOpen, policyText, type PublicTenant } from "./data";
import { Unavailable } from "./parts";
import { pageTenant, SalonPage, type PageData } from "./view";

/** The salon's page: data from the database, markup in view.tsx. base: "/slug" or "/slug/embed". */
export async function SalonView({ slug, base }: { slug: string; base: string }) {
  const t = await getPublicTenant(slug);
  if (!t) notFound();
  if (!isOpen(t)) return <Unavailable t={t} />;
  const site = readSite(t.site);
  return <SalonPage t={pageTenant(t)} site={site} data={await loadPage(t, site)} base={base} />;
}

/** What the page shows. Only the visible sections' data, unless `all` (the editor's preview, where any can be turned on). */
export async function loadPage(t: PublicTenant, site: Site, all = false): Promise<PageData> {
  const wants = (type: Section["type"]) => site.sections.some((s) => s.visible && s.type === type);
  const none = { rows: [] };

  // Services are always loaded: they always show.
  const [{ rows: services }, { rows: bundles }, { rows: team }, { rows: hours }, { rows: closures }] = await Promise.all([
    // Bookable services someone active can do. min/max over the prices of the levels of the staff who do it (1.15).
    pool.query<PageData["services"][number]>(
      `select v.id, v.name, c.name category, v.category_id, v.description, v.duration_min, v.price, p.min_price,
              v.price_from or p.min_price <> p.max_price price_from
         from services v
         left join service_categories c on c.tenant_id = v.tenant_id and c.id = v.category_id
         cross join lateral (
           select min(coalesce(lp.price, v.price)) min_price, max(coalesce(lp.price, v.price)) max_price
             from staff_services ss join staff s on s.tenant_id = ss.tenant_id and s.id = ss.staff_id and s.is_active
             left join service_level_prices lp on lp.service_id = v.id and lp.level_id = s.level_id
            where ss.tenant_id = v.tenant_id and ss.service_id = v.id) p
        where v.tenant_id = $1 and v.is_active and not v.is_addon and p.min_price is not null
        order by c.sort_order nulls last, v.sort_order, v.name`,
      [t.id],
    ),
    // A package is bookable when every service in it is.
    all || wants("packages") ? pool.query<PageData["bundles"][number]>(
      `select b.id, b.name, b.description, b.price, array_agg(v.name order by bs.position) services
         from bundles b join bundle_services bs on bs.bundle_id = b.id join services v on v.id = bs.service_id
        where b.tenant_id = $1 and b.is_active
        group by b.id
       having bool_and(v.is_active and exists (
                select 1 from staff_services ss join staff s on s.tenant_id = ss.tenant_id and s.id = ss.staff_id
                 where ss.service_id = v.id and s.is_active))
        order by b.sort_order, b.name`,
      [t.id],
    ) : none,
    // Bookable stylists only: active and doing at least one service.
    all || wants("team") ? pool.query<PageData["team"][number]>(
      // does: the categories of what they do, in menu order (a service without a category by its own name).
      `select s.id, s.name, s.bio, s.photo_url, s.experience_years, l.name level,
              array(select x from (
                select coalesce(k.name, v.name) x, min(coalesce(k.sort_order, 2147483647)) o
                  from staff_services ss join services v on v.tenant_id = ss.tenant_id and v.id = ss.service_id and v.is_active and not v.is_addon
                  left join service_categories k on k.tenant_id = v.tenant_id and k.id = v.category_id
                 where ss.tenant_id = s.tenant_id and ss.staff_id = s.id group by 1) d order by o, x) does
         from staff s left join staff_levels l on l.tenant_id = s.tenant_id and l.id = s.level_id
        where s.tenant_id = $1 and s.is_active and exists (select 1 from staff_services ss where ss.tenant_id = s.tenant_id and ss.staff_id = s.id)
        order by s.sort_order, s.name`,
      [t.id],
    ) : none,
    // Always: the cover says whether the salon is open today.
    pool.query<PageData["hours"][number]>(
      `select weekday, to_char(open_time, 'HH24:MI') open, to_char(close_time, 'HH24:MI') close
         from business_hours where tenant_id = $1 order by open_time`,
      [t.id],
    ),
    // date::text: pg would turn a date into a Date at server-local midnight.
    pool.query<PageData["closures"][number]>(
      `select date::text date, reason from closures
        where tenant_id = $1 and date between (now() at time zone $2)::date and (now() at time zone $2)::date + 30 order by date`,
      [t.id, t.timezone],
    ),
  ]);

  const today = localDate(new Date(), t.timezone);
  return {
    services, bundles, team, hours, closures, policy: [policyText(t), t.booking_terms].filter(Boolean).join("\n\n"),
    weekday: new Date(`${today}T00:00:00Z`).getUTCDay(), closedToday: closures.some((c) => c.date === today),
  };
}
