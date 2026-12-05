import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { formatPhone } from "@/lib/country";
import { pool } from "@/lib/db";
import { formatDuration, formatPrice } from "@/lib/format";
import { getPublicTenant, isOpen } from "./data";
import { Unavailable } from "./parts";

type Service = {
  id: string; name: string; category: string | null; description: string | null; duration_min: number;
  price: string; min_price: string; price_from: boolean;
};
type Bundle = { id: string; name: string; description: string | null; price: string; services: string[] };

/** The salon's page: services by category in the owner's order, then packages. base: "/slug" or "/slug/embed". */
export async function SalonView({ slug, base }: { slug: string; base: string }) {
  const t = await getPublicTenant(slug);
  if (!t) notFound();
  if (!isOpen(t)) return <Unavailable t={t} />;
  // Bookable services someone active can do. min/max over the prices of the levels of the staff who do it (1.15).
  const [{ rows: services }, { rows: bundles }] = await Promise.all([
    pool.query<Service>(
      `select v.id, v.name, c.name category, v.description, v.duration_min, v.price, p.min_price,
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
    pool.query<Bundle>(
      `select b.id, b.name, b.description, b.price, array_agg(v.name order by bs.position) services
         from bundles b join bundle_services bs on bs.bundle_id = b.id join services v on v.id = bs.service_id
        where b.tenant_id = $1 and b.is_active
        group by b.id
       having bool_and(v.is_active and exists (
                select 1 from staff_services ss join staff s on s.tenant_id = ss.tenant_id and s.id = ss.staff_id
                 where ss.service_id = v.id and s.is_active))
        order by b.sort_order, b.name`,
      [t.id],
    ),
  ]);
  const groups = Map.groupBy(services, (s) => s.category);
  const links = [
    t.website && [new URL(t.website).hostname.replace(/^www\./, ""), t.website],
    t.instagram && ["Instagram", `https://instagram.com/${t.instagram}`],
    t.facebook && ["Facebook", `https://facebook.com/${t.facebook}`],
    t.tiktok && ["TikTok", `https://tiktok.com/@${t.tiktok}`],
  ].filter((l): l is [string, string] => !!l);

  return (
    <div className="grid gap-6">
      {(t.about || t.address || t.phone || links.length > 0) && (
        <section className="grid gap-1 text-sm">
          {t.about && <p className="whitespace-pre-line">{t.about}</p>}
          <p className="flex flex-wrap gap-x-3 text-muted-foreground">
            {t.address && <span>{t.address}</span>}
            {t.phone && <a href={`tel:${t.phone}`} className="hover:underline">{formatPhone(t.phone)}</a>}
            {links.map(([label, href]) => (
              <a key={href} href={href} target="_blank" className="hover:underline" rel="noopener">{label}</a>
            ))}
          </p>
        </section>
      )}
      {services.length === 0 && <p className="text-muted-foreground">No services are bookable online yet.</p>}
      {[...groups].map(([category, list]) => (
        <section key={category ?? ""} className="grid gap-2">
          {category && <h2 className="font-heading text-xl font-medium">{category}</h2>}
          <ul className="grid gap-2">
            {list.map((s) => (
              <li key={s.id} className="flex items-center gap-3 rounded-xl bg-card p-3 shadow-panel">
                <div className="grid flex-1 gap-0.5">
                  <span className="font-medium">{s.name}</span>
                  <span className="text-sm text-muted-foreground">{formatDuration(s.duration_min)} · {formatPrice(s.min_price, t.currency, s.price_from)}</span>
                  {s.description && <span className="text-sm text-muted-foreground">{s.description}</span>}
                </div>
                <Link href={`${base}/book?service=${s.id}`} className={buttonVariants()} aria-label={`Book ${s.name}`}>Book</Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {bundles.length > 0 && (
        <section className="grid gap-2">
          <h2 className="font-heading text-xl font-medium">Packages</h2>
          <ul className="grid gap-2">
            {bundles.map((b) => (
              <li key={b.id} className="flex items-center gap-3 rounded-xl bg-card p-3 shadow-panel">
                <div className="grid flex-1 gap-0.5">
                  <span className="font-medium">{b.name}</span>
                  <span className="text-sm text-muted-foreground">{b.services.join(" + ")} · {formatPrice(b.price, t.currency)}</span>
                  {b.description && <span className="text-sm text-muted-foreground">{b.description}</span>}
                </div>
                <Link href={`${base}/book?bundle=${b.id}`} className={buttonVariants()} aria-label={`Book ${b.name}`}>Book</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
