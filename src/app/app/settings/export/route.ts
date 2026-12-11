import { requireFeature } from "@/lib/auth/server";
import { cell } from "@/lib/csv";
import { transaction, withDataKey } from "@/lib/db";
import { localDate } from "@/lib/availability";
import { zip } from "@/lib/zip";

// Never exported: hashes and secrets (manage links, invites, PINs). Encrypted fields (bytea) are exported as their text.
const SECRET = /hash|secret|token/;

/**
 * 1.10: the owner downloads everything the salon has, one CSV per table, as a zip. Read as the owner role (every table,
 * with or without a policy) and always filtered by this salon; the download is in the audit log.
 */
export async function GET() {
  const { user, tenant, role } = await requireFeature("data_export");
  if (!role.isOwner) return new Response("Only the salon's owner can export all its data.", { status: 403 });

  const files = await transaction(async (c) => {
    await withDataKey(c);
    const { rows: cols } = await c.query(
      `select table_name t, array_agg(column_name::text order by ordinal_position) filter (where column_name !~ $1) cols,
              array_agg(data_type::text order by ordinal_position) filter (where column_name !~ $1) types
         from information_schema.columns
        where table_schema = 'public' and table_name in (
                select table_name from information_schema.columns where table_schema = 'public' and column_name = 'tenant_id'
                union select 'tenants')
        group by table_name order by table_name`, [SECRET.source]);
    const out: Record<string, string> = {};
    for (const { t, cols: names, types } of cols as { t: string; cols: string[]; types: string[] }[]) {
      const list = names.map((n, i) => (types[i] === "bytea" ? `unseal(${JSON.stringify(n)})` : `${JSON.stringify(n)}::text`) + ` ${JSON.stringify(n)}`);
      const { rows } = await c.query({
        text: `select ${list.join(", ")} from ${JSON.stringify(t)} where ${t === "tenants" ? "id" : "tenant_id"} = $1`,
        values: [tenant.id], rowMode: "array",
      });
      out[`${t}.csv`] = `﻿${[names, ...rows].map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
    }
    await c.query(
      "insert into audit_log (tenant_id, actor, action, entity, entity_id, label) values ($1, $2, 'data.exported', 'tenant', $1, $3)",
      [tenant.id, user.id, `${Object.keys(out).length} tables`]);
    return out;
  });

  return new Response(zip(files), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${tenant.slug}-export-${localDate(new Date(), tenant.timezone)}.zip"`,
      "cache-control": "private, no-store",
    },
  });
}
