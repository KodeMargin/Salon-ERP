// Creates a whole salon from a JSON file (spec §9) in one transaction: tenant, hours, services, staff,
// optional demo bookings and the owner invite. See scripts/example-tenant.json.
// Usage: npm run create-tenant -- tenants/glamstudio.json
//   prod: node --env-file=.env.prod scripts/create-tenant.ts tenants/glamstudio.json
// Hours: { "tue-sat": "09:00-18:00", "sun": "10:00-14:00" }; split shifts as "09:00-13:00,14:00-18:00".
import { randomBytes, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { z } from "zod";
import { addDays, getSlots, localDate } from "../src/lib/availability.ts";
import { toE164 } from "../src/lib/country.ts";
import { appUrl, invite, send } from "../src/lib/email.ts";

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const RANGE = /^(\d{2}:\d{2})-(\d{2}:\d{2})$/;

/** { "tue-sat": "09:00-18:00" } → [{ weekday: 2, start: "09:00", end: "18:00" }, …] (ranges may wrap, e.g. "fri-mon"). */
export function parseHours(hours: Record<string, string>) {
  return Object.entries(hours).flatMap(([days, times]) => {
    const weekdays = days.toLowerCase().split(",").flatMap((part) => {
      const [a, b = a] = part.trim().split("-").map((d) => DAYS.indexOf(d));
      if (a < 0 || b < 0) throw new Error(`hours: unknown day in "${days}" (use sun mon tue wed thu fri sat)`);
      return Array.from({ length: ((b - a + 7) % 7) + 1 }, (_, i) => (a + i) % 7);
    });
    const ranges = times.split(",").map((r) => {
      const m = RANGE.exec(r.trim());
      if (!m || m[2] <= m[1]) throw new Error(`hours: "${r}" must look like 09:00-18:00`);
      return { start: m[1], end: m[2] };
    });
    return weekdays.flatMap((weekday) => ranges.map((r) => ({ weekday, ...r })));
  });
}

const Hours = z.record(z.string(), z.string());
const Tenant = z.object({
  slug: z.string(), // format + reserved words are checked by the DB
  name: z.string().min(1),
  logo_url: z.url().nullish(),
  brand_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullish(),
  timezone: z.string().refine((tz) => Intl.supportedValuesOf("timeZone").includes(tz), "unknown IANA timezone"),
  currency: z.string().refine((c) => Intl.supportedValuesOf("currency").includes(c), "unknown currency"),
  phone: z
    .string()
    .nullish()
    .transform((p, ctx) => {
      if (!p) return null;
      const e164 = toE164(p);
      if (!e164) ctx.addIssue({ code: "custom", message: "phone must be international, e.g. +1 512 555 0100" });
      return e164;
    }),
  email: z.email().nullish(),
  address: z.string().nullish(),
  instagram: z.string().nullish(),
  facebook: z.string().nullish(),
  tiktok: z.string().nullish(),
  website: z.string().nullish(),
  about: z.string().nullish(),
  hours: Hours,
  services: z.array(z.object({
    name: z.string().min(1),
    category: z.string().nullish(),
    description: z.string().nullish(),
    duration: z.number().int().min(5).max(720),
    price: z.number().min(0),
    price_from: z.boolean().default(false),
  })).min(1),
  staff: z.array(z.object({
    name: z.string().min(1),
    email: z.email().nullish(),
    bio: z.string().nullish(),
    photo_url: z.url().nullish(),
    services: z.array(z.string()).min(1),
    hours: Hours.nullish(), // default: the salon's hours
  })).min(1),
  seed_demo_bookings: z.boolean().default(false),
  owner_email: z.email().nullish(),
});

const DEMO_NAMES = ["Emma Wilson", "Olivia Brown", "Ava Martinez", "Mia Johnson", "Sophia Lee", "Isabella Clark", "Amelia Lewis", "Harper Young", "Ella King", "Grace Hall"];

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("usage: create-tenant <file.json>");
  const t = Tenant.parse(JSON.parse(readFileSync(file, "utf8")));
  const salonHours = parseHours(t.hours);
  for (const s of t.staff) for (const name of s.services)
    if (!t.services.some((v) => v.name === name)) throw new Error(`staff ${s.name}: unknown service "${name}"`);

  const client = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED });
  await client.connect();
  const q = (sql: string, args: unknown[]) => client.query(sql, args).then((r) => r.rows);
  const token = randomBytes(32).toString("base64url");
  try {
    await client.query("begin");
    const [{ id }] = await q(
      `insert into tenants (slug, name, logo_url, brand_color, timezone, currency, phone, email, address, instagram, facebook, tiktok, website, about)
       values ($1, $2, $3, coalesce($4, '#111827'), $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) returning id`,
      [t.slug, t.name, t.logo_url, t.brand_color, t.timezone, t.currency, t.phone, t.email, t.address, t.instagram, t.facebook, t.tiktok, t.website, t.about],
    );
    await q(
      `insert into business_hours (tenant_id, weekday, open_time, close_time)
       select $1, * from unnest($2::int2[], $3::time[], $4::time[])`,
      [id, salonHours.map((h) => h.weekday), salonHours.map((h) => h.start), salonHours.map((h) => h.end)],
    );
    const services = new Map<string, { id: string; duration: number; price: number }>();
    const categories = [...new Set(t.services.map((v) => v.category).filter((c): c is string => !!c))];
    const categoryIds = new Map((await q(
      "insert into service_categories (tenant_id, name, sort_order) select $1, * from unnest($2::text[]) with ordinality returning id, name",
      [id, categories],
    )).map((r) => [r.name, r.id]));
    for (const [i, v] of t.services.entries()) {
      const [row] = await q(
        `insert into services (tenant_id, name, category_id, description, duration_min, price, price_from, sort_order)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [id, v.name, v.category ? categoryIds.get(v.category) : null, v.description, v.duration, v.price, v.price_from, i],
      );
      services.set(v.name, { id: row.id, duration: v.duration, price: v.price });
    }
    const staffHours: { staffId: string; weekday: number; start: string; end: string }[] = [];
    const staffServices: [string, string][] = [];
    for (const [i, s] of t.staff.entries()) {
      const [row] = await q(
        "insert into staff (tenant_id, name, email, bio, photo_url, sort_order) values ($1, $2, $3, $4, $5, $6) returning id",
        [id, s.name, s.email, s.bio, s.photo_url, i],
      );
      const hours = s.hours ? parseHours(s.hours) : salonHours;
      staffHours.push(...hours.map((h) => ({ ...h, staffId: row.id })));
      staffServices.push(...s.services.map((name): [string, string] => [row.id, services.get(name)!.id]));
    }
    await q(
      `insert into staff_hours (tenant_id, staff_id, weekday, start_time, end_time)
       select $1, * from unnest($2::uuid[], $3::int2[], $4::time[], $5::time[])`,
      [id, staffHours.map((h) => h.staffId), staffHours.map((h) => h.weekday), staffHours.map((h) => h.start), staffHours.map((h) => h.end)],
    );
    await q(
      "insert into staff_services (tenant_id, staff_id, service_id) select $1, * from unnest($2::uuid[], $3::uuid[])",
      [id, staffServices.map((s) => s[0]), staffServices.map((s) => s[1])],
    );

    // ~10 demo bookings over the next 7 days, placed by the availability engine so they never overlap.
    // Demo customers have no email or phone, so no confirmation or reminder ever goes out.
    let seeded = 0;
    if (t.seed_demo_bookings) {
      const today = localDate(new Date(), t.timezone);
      const booked: { staffId: string; start: Date; end: Date }[] = [];
      for (let n = 0; n < 40 && seeded < 10; n++) {
        const svc = [...services.values()][n % services.size];
        const date = addDays(today, 1 + (n % 7));
        const slots = getSlots({
          timezone: t.timezone, slotIntervalMin: 15, minNoticeMin: 0, maxAdvanceDays: 60,
          lines: [{ staffIds: staffServices.filter((s) => s[1] === svc.id).map((s) => s[0]), durationMin: svc.duration, bufferMin: 0 }],
          businessHours: salonHours, staffHours, timeOff: [], bookings: booked, closures: [], date, now: new Date(),
        });
        if (!slots.length) continue;
        const slot = slots[Math.floor(Math.random() * slots.length)];
        const staffId = slot.staffIds[0];
        const end = new Date(+slot.start + svc.duration * 60_000);
        const [c] = await q("insert into customers (tenant_id, name, notes) values ($1, $2, 'Demo customer') returning id", [id, DEMO_NAMES[seeded]]);
        await q(
          `with a as (insert into appointments (tenant_id, customer_id, reminder_sent_at, internal_note)
                      values ($1, $2, now(), 'Demo booking') returning id)
           insert into bookings (tenant_id, appointment_id, customer_id, staff_id, service_id, start_at, end_at, price)
           select $1, a.id, $2, $3, $4, $5, $6, $7 from a`,
          [id, c.id, staffId, svc.id, slot.start, end, svc.price],
        );
        booked.push({ staffId, start: slot.start, end });
        seeded++;
      }
    }
    if (t.owner_email) {
      await q(
        `insert into invites (tenant_id, email, role_id, token_hash, expires_at)
         select $1, $2, id, $3, now() + interval '7 days' from roles where tenant_id = $1 and is_owner`,
        [id, t.owner_email, createHash("sha256").update(token).digest("hex")],
      );
    }
    await client.query("commit");
    console.log(`created ${t.slug} (${id}): ${t.services.length} services, ${t.staff.length} staff, ${seeded} demo bookings`);
    console.log(`booking page: ${appUrl()}/${t.slug}`);
    if (t.owner_email) {
      const link = `${appUrl()}/invite/${token}`;
      await send(client, "email", { id, name: "Aura", email: null }, invite(t.owner_email, t.name, "Owner", link));
      console.log(`owner invite for ${t.owner_email} (works once, 7 days): ${link}`);
    }
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    await client.end();
  }
}

if ((import.meta as { main?: boolean }).main) await main(); // run as a script, not when a test imports parseHours
