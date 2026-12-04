import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { formatPhone } from "@/lib/country";
import { pool } from "@/lib/db";
import { formatDuration, formatPrice } from "@/lib/format";
import { getPublicTenant, isOpen } from "./data";
import { Unavailable } from "./parts";

type Service = { id: string; name: string; category: string | null; description: string | null; duration_min: number; price: string; price_from: boolean };

export default async function SalonPage({ params }: PageProps<"/[slug]">) {
  const t = await getPublicTenant((await params).slug);
  if (!t) notFound();
  if (!isOpen(t)) return <Unavailable t={t} />;
  // Bookable services someone active can do, in the owner's order.
  const { rows: services } = await pool.query<Service>(
    `select v.id, v.name, v.category, v.description, v.duration_min, v.price, v.price_from from services v
      where v.tenant_id = $1 and v.is_active and exists (
        select 1 from staff_services ss join staff s on s.tenant_id = ss.tenant_id and s.id = ss.staff_id
         where ss.tenant_id = v.tenant_id and ss.service_id = v.id and s.is_active)
      order by v.category nulls last, v.sort_order, v.name`,
    [t.id],
  );
  const groups = Map.groupBy(services, (s) => s.category);

  return (
    <div className="grid gap-6">
      {(t.about || t.address || t.phone || t.instagram) && (
        <section className="grid gap-1 text-sm">
          {t.about && <p className="whitespace-pre-line">{t.about}</p>}
          <p className="flex flex-wrap gap-x-3 text-muted-foreground">
            {t.address && <span>{t.address}</span>}
            {t.phone && <a href={`tel:${t.phone}`} className="hover:underline">{formatPhone(t.phone)}</a>}
            {t.instagram && <a href={`https://instagram.com/${t.instagram}`} className="hover:underline" rel="noopener">@{t.instagram}</a>}
          </p>
        </section>
      )}
      {services.length === 0 && <p className="text-muted-foreground">No services are bookable online yet.</p>}
      {[...groups].map(([category, list]) => (
        <section key={category ?? ""} className="grid gap-2">
          {category && <h2 className="font-heading text-2xl">{category}</h2>}
          <ul className="grid gap-2">
            {list.map((s) => (
              <li key={s.id} className="flex items-center gap-3 rounded-lg border bg-card p-3">
                <div className="grid flex-1 gap-0.5">
                  <span className="font-medium">{s.name}</span>
                  <span className="text-sm text-muted-foreground">{formatDuration(s.duration_min)} · {formatPrice(s.price, t.currency, s.price_from)}</span>
                  {s.description && <span className="text-sm text-muted-foreground">{s.description}</span>}
                </div>
                <Link href={`/${t.slug}/book?service=${s.id}`} className={buttonVariants()} aria-label={`Book ${s.name}`}>Book</Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
