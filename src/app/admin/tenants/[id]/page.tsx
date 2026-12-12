import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm, Field, SelectField } from "@/components/action-form";
import { FeatureTogglesForm } from "@/components/feature-toggles";
import { PageHeader, Panel, Tag } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { FormDialog } from "@/components/form-dialog";
import { getPlatformSettings, money, platformToday } from "@/lib/admin";
import { requireAdmin } from "@/lib/auth/server";
import { BILLING_LABEL, BILLING_TONE, billingState } from "@/lib/billing";
import { pool } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { impersonate, inviteOwner, setSubscription, updateBilling } from "../../actions";
import { setFlags, setPlan } from "../../plans/actions";
import { isFeature, type Feature } from "@/lib/features";
import { PaymentForm } from "../../billing/payment-form";
import { STATUSES, StatusBadge } from "../../status";

const card = "grid content-start gap-3";

/** One salon: profile, subscription, size, people, owner invite, "open as owner" (FR-03/04/05). */
export default async function TenantPage({ params, searchParams }: PageProps<"/admin/tenants/[id]">) {
  await requireAdmin();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!z.uuid().safeParse(id).success) notFound();
  const [{ rows: [t] }, { rows: members }, { rows: invites }, { rows: payments }, settings, { rows: plans }] = await Promise.all([
    pool.query(
      `select t.*, t.created_at::date::text created, t.paid_until::text paid_to, t.trial_ends_on::text trial_to,
              coalesce(t.support_access_until > now(), false) support_open,
              (select count(*)::int from services where tenant_id = t.id) services,
              (select count(*)::int from staff where tenant_id = t.id) staff,
              (select count(*)::int from customers where tenant_id = t.id and anonymised_at is null) customers,
              (select count(*)::int from bookings where tenant_id = t.id) bookings
         from tenants t where t.id = $1`, [id]),
    pool.query(
      `select u.id, u.name, u.email, r.name role, r.is_owner
         from tenant_members m join neon_auth."user" u on u.id = m.user_id
         join roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
        where m.tenant_id = $1 order by r.is_owner desc, u.name`, [id]),
    pool.query(
      `select i.id, i.email, r.name role, i.expires_at::date::text expires
         from invites i join roles r on r.tenant_id = i.tenant_id and r.id = i.role_id
        where i.tenant_id = $1 and i.used_at is null and i.expires_at > now() order by i.created_at desc`, [id]),
    pool.query(
      `select id, paid_on::text paid_on, kind, amount, months, method, reference
         from platform_payments where tenant_id = $1 order by paid_on desc, created_at desc limit 12`, [id]),
    getPlatformSettings(),
    pool.query("select id, name, is_active from plans order by monthly_fee, name"),
  ]);
  if (!t) notFound();
  const hasOwner = members.some((m) => m.is_owner);
  const cur = settings.billing_currency;
  const state = billingState({ status: t.subscription_status, paidUntil: t.paid_to, trialEndsOn: t.trial_to, monthlyFee: Number(t.monthly_fee) }, platformToday());

  return (
    <div className="grid gap-4">
      <Panel>
      <PageHeader
        title={t.name}
        back={{ href: "/admin/tenants", label: "Salons" }}
        description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={t.subscription_status} /> /{t.slug} · created {formatDate(t.created)}</span>}
      >
        <a href={`/${t.slug}`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}>Booking page ↗</a>
        {hasOwner && (t.support_open
          ? <ActionForm action={impersonate.bind(null, t.id)} submit="Open as owner"><></></ActionForm>
          : <span className="text-sm text-muted-foreground">Support access: not allowed by the owner</span>)}
      </PageHeader>
      </Panel>

      {sp.created && (
        <p role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-950">
          Salon created.{invites.length > 0 ? ` Owner invite emailed to ${invites[0].email}. Need the link? Use “Invite owner” to issue a fresh one.` : " Invite its owner below."}
        </p>
      )}

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[["Services", t.services], ["Staff", t.staff], ["Customers", t.customers], ["Bookings", t.bookings]].map(([k, v]) => (
          <div key={k} className="rounded-2xl bg-card p-5 shadow-panel"><dt className="text-sm text-muted-foreground">{k}</dt><dd className="pt-3 font-heading text-[2rem] leading-none font-medium tracking-tight tabular-nums">{v}</dd></div>
        ))}
      </dl>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel className={card}>
          <h2 className="text-lg font-medium">Profile</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Time zone</dt><dd>{t.timezone.replaceAll("_", " ")}</dd>
            <dt className="text-muted-foreground">Currency</dt><dd>{t.currency}</dd>
            <dt className="text-muted-foreground">Email</dt><dd>{t.email ?? "-"}</dd>
            <dt className="text-muted-foreground">Phone</dt><dd>{t.phone ?? "-"}</dd>
          </dl>
        </Panel>

        <Panel className={card}>
          <h2 className="text-lg font-medium">Subscription</h2>
          <p className="text-sm text-muted-foreground">Paused or cancelled takes the booking page offline.</p>
          <form action={setSubscription.bind(null, t.id)} className="flex items-center gap-2">
            <SelectField label="Subscription status" hideLabel name="status" defaultValue={t.subscription_status} className="w-44"
              options={STATUSES.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))} />
            <Button type="submit" variant="outline">Save</Button>
          </form>
        </Panel>

        <Panel className={card}>
          <h2 className="text-lg font-medium">Plan</h2>
          <p className="text-sm text-muted-foreground">Limits staff and bookings a month; the salon&apos;s monthly fee becomes the plan&apos;s.</p>
          <form action={setPlan.bind(null, t.id)} className="grid gap-2">
            <div className="flex items-center gap-2">
              <SelectField label="Plan" hideLabel name="planId" defaultValue={t.plan_id ?? ""} className="w-44"
                options={[{ value: "", label: "No plan" }, ...plans.filter((p) => p.is_active || p.id === t.plan_id).map((p) => ({ value: p.id, label: p.name }))]} />
              <Button type="submit" variant="outline">Save</Button>
            </div>
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input type="checkbox" name="syncFeatures" defaultChecked className="size-3.5 accent-primary" />
              Also sync this salon&apos;s entitled features to the plan
            </label>
          </form>
        </Panel>

        <Panel className={`${card} md:col-span-2`}>
          <h2 className="text-lg font-medium">Features</h2>
          <p className="text-sm text-muted-foreground">
            Features entitled for this salon. Salons can turn off entitled features in their own Settings, but can never enable features unchecked here.
          </p>
          <FeatureTogglesForm
            action={setFlags.bind(null, t.id)}
            submit="Save features"
            name="flag"
            initialEnabled={(t.flags as string[]).filter(isFeature)}
            badges={Object.fromEntries([
              ...(t.disabled_features as string[]).filter(isFeature).map((f: Feature) => [f, { text: "Off by salon", tone: "tone-grey" as const }]),
              ...(settings.disabled_features ?? []).filter(isFeature).map((f: Feature) => [f, { text: "Off globally", tone: "tone-sand" as const }]),
            ])}
          />
        </Panel>

        <Panel className={`${card} md:col-span-2`}>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-lg font-medium">Billing</h2>
            <Tag tone={BILLING_TONE[state]}>{BILLING_LABEL[state]}</Tag>
            <FormDialog label="Edit billing" title="Edit billing" variant="outline">
              <ActionForm action={updateBilling.bind(null, t.id)} submit="Save">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={`Monthly fee (${cur})`} name="monthlyFee" type="number" min={0} step={0.01} defaultValue={t.monthly_fee} required />
                  <Field label={`Setup fee (${cur})`} name="setupFee" type="number" min={0} step={0.01} defaultValue={t.setup_fee} required />
                  <Field label="Trial ends" name="trialEndsOn" type="date" defaultValue={t.trial_to ?? ""} />
                  <Field label="Paid until" name="paidUntil" type="date" defaultValue={t.paid_to ?? ""} />
                </div>
              </ActionForm>
            </FormDialog>
            <FormDialog label="Record payment" title={`Record a payment from ${t.name}`}>
              <PaymentForm tenantId={t.id} currency={cur} monthlyFee={t.monthly_fee} />
            </FormDialog>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
            {[["Monthly fee", money(t.monthly_fee, cur)], ["Setup fee", money(t.setup_fee, cur)],
              ["Trial ends", t.trial_to ? formatDate(t.trial_to) : "-"], ["Paid until", t.paid_to ? formatDate(t.paid_to) : "-"]].map(([k, v]) => (
              <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>
            ))}
          </dl>
          {payments.length === 0 ? <p className="text-sm text-muted-foreground">No payments recorded.</p> : (
            <ul className="grid gap-1 text-sm">
              {payments.map((p) => (
                <li key={p.id} className="flex flex-wrap gap-2 border-t pt-1">
                  <span className="w-24 text-muted-foreground">{formatDate(p.paid_on)}</span>
                  <span className="font-medium">{money(p.amount, cur)}</span>
                  <span className="text-muted-foreground">{p.kind}{p.kind === "subscription" ? ` · ${p.months} mo` : ""} · {p.method}{p.reference ? ` · ${p.reference}` : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel className={card}>
          <h2 className="text-lg font-medium">People</h2>
          {members.length === 0 ? <p className="text-sm text-muted-foreground">Nobody has joined yet.</p> : (
            <ul className="grid gap-1 text-sm">
              {members.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-2">
                  <Link href={`/admin/users/${m.id}`} className="font-medium hover:underline">{m.name || m.email}</Link>
                  {m.name && <span className="text-muted-foreground">{m.email}</span>}
                  <Badge variant={m.is_owner ? "default" : "secondary"} className="ml-auto">{m.role}</Badge>
                </li>
              ))}
            </ul>
          )}
          {invites.length > 0 && <>
            <h3 className="pt-2 text-sm font-medium">Pending invites</h3>
            <ul className="grid gap-1 text-sm">
              {invites.map((i) => (
                <li key={i.id} className="flex flex-wrap gap-2"><span>{i.email}</span><span className="ml-auto text-muted-foreground">{i.role} · until {formatDate(i.expires)}</span></li>
              ))}
            </ul>
          </>}
        </Panel>

        <Panel className={card}>
          <h2 className="text-lg font-medium">Invite owner</h2>
          <p className="text-sm text-muted-foreground">Emails a 7-day, single-use link with the Owner role. Re-inviting the same email replaces the old link.</p>
          <ActionForm action={inviteOwner.bind(null, t.id)} submit="Send invite">
            <Field label="Owner email" name="email" type="email" required />
          </ActionForm>
        </Panel>
      </div>

      <p className="text-sm text-muted-foreground">
        Salon data (bookings, services, staff) is managed inside the salon. Once the owner lets support in (their Settings → Security),
        “Open as owner” works there until the time they chose; a banner shows you are in support mode, and each visit is in their audit log.
      </p>
    </div>
  );
}
