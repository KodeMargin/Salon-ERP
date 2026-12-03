// Creates a salon from a JSON file (spec §9). Day 2 skeleton: the tenant row only.
// Hours, services, staff, demo bookings and the owner invite come on Day 14.
// Usage: npm run create-tenant -- tenants/glamstudio.json
//   prod: node --env-file=.env.prod scripts/create-tenant.ts tenants/glamstudio.json
import { readFileSync } from "node:fs";
import pg from "pg";
import { z } from "zod";
import { toE164 } from "../src/lib/country.ts";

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
  about: z.string().nullish(),
});

const file = process.argv[2];
if (!file) throw new Error("usage: create-tenant <file.json>");
const t = Tenant.parse(JSON.parse(readFileSync(file, "utf8")));

const client = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED });
await client.connect();
try {
  const { rows } = await client.query(
    `insert into tenants (slug, name, logo_url, brand_color, timezone, currency, phone, email, address, instagram, about)
     values ($1, $2, $3, coalesce($4, '#111827'), $5, $6, $7, $8, $9, $10, $11) returning id`,
    [t.slug, t.name, t.logo_url, t.brand_color, t.timezone, t.currency, t.phone, t.email, t.address, t.instagram, t.about],
  );
  console.log(`created tenant ${t.slug} (${rows[0].id})`);
} finally {
  await client.end();
}
