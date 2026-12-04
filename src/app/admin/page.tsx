import Link from "next/link";
import { PageHeader, Panel } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { requireAdmin } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { STATUSES, StatusBadge } from "./status";

/** Platform overview: salons by status, recent activity, newest salons. */
export default async function AdminOverview() {
  await requireAdmin();
  const [{ rows: [k] }, { rows: newest }] = await Promise.all([
    pool.query(
      `select count(*) filter (where subscription_status = 'trial')::int trial,
              count(*) filter (where subscription_status = 'active')::int active,
              count(*) filter (where subscription_status = 'paused')::int paused,
              count(*) filter (where subscription_status = 'cancelled')::int cancelled,
              count(*) filter (where created_at > now() - interval '30 days')::int new30,
              (select count(*)::int from bookings where created_at > now() - interval '7 days') bookings7
         from tenants`),
    pool.query("select id, name, slug, subscription_status, created_at::date::text created from tenants order by created_at desc limit 5"),
  ]);

  const tone: Record<string, string> = {
    trial: "bg-indigo-50 text-indigo-950", active: "bg-lime-50 text-lime-950",
    paused: "bg-orange-50 text-orange-950", cancelled: "bg-zinc-100 text-zinc-900",
  };

  return (
    <div className="grid gap-4">
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
        {STATUSES.map((s) => (
          <Link key={s} href={`/admin/tenants?status=${s}`} className={`rounded-3xl p-5 transition-opacity hover:opacity-80 ${tone[s]}`}>
            <dt className="text-sm capitalize opacity-70">{s}</dt>
            <dd className="pt-1 text-3xl font-semibold">{k[s]}</dd>
          </Link>
        ))}
        <div className="rounded-3xl bg-card p-5"><dt className="text-sm text-muted-foreground">New salons, 30 days</dt><dd className="pt-1 text-3xl font-semibold">{k.new30}</dd></div>
        <div className="rounded-3xl bg-card p-5"><dt className="text-sm text-muted-foreground">Bookings made, 7 days</dt><dd className="pt-1 text-3xl font-semibold">{k.bookings7}</dd></div>
      </dl>

      <Panel className="grid gap-4">
        <PageHeader title="Newest salons">
          <Link href="/admin/tenants" className={buttonVariants({ variant: "outline" })}>All salons</Link>
        </PageHeader>
        {newest.length === 0 ? <p className="rounded-2xl bg-muted p-6 text-center text-muted-foreground">No salons yet. Create the first one with “New salon”.</p> : (
          <ul className="grid gap-2">
            {newest.map((t) => (
              <li key={t.id}>
                <Link href={`/admin/tenants/${t.id}`} className="flex flex-wrap items-center gap-3 rounded-2xl bg-muted/60 p-3 hover:bg-muted">
                  <span className="grid size-10 place-items-center rounded-xl bg-card font-semibold text-primary">{t.name.charAt(0)}</span>
                  <span className="grid">
                    <span className="font-medium">{t.name}</span>
                    <span className="text-xs text-muted-foreground">/{t.slug} · {formatDate(t.created)}</span>
                  </span>
                  <span className="ml-auto"><StatusBadge status={t.subscription_status} /></span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
