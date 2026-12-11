// Not "use server": the page calls this while rendering, which React forbids for Server Functions (error #441).
import { sha256 } from "@/lib/auth/server";
import { transaction, withDataKey, type Db } from "@/lib/db";
import { DETAILS_TOKEN, linkExpired } from "@/lib/customer-details";
import { getPublicTenant, hasPublicFeature } from "../../../data";

export type DetailsCustomer = {
  id: string; name: string; email: string | null; phone: string | null; bday: string | null; gender: string | null;
  source: string | null; preferred_staff_id: string | null; drink: string | null; allergies: string | null;
  sensitivities: string | null; alerts: string[]; details_requested_at: Date;
};

/**
 * 023: the customer behind a details link, or null when the link is wrong, used, replaced or expired. Read with the
 * owner role (no RLS): the visitor isn't signed in, the token hash is the authorisation, and everything is filtered by
 * the salon. `lock` holds the row for the update that follows.
 */
export async function findDetailsCustomer(db: Db, tenantId: string, token: string, lock = false) {
  if (!DETAILS_TOKEN.test(token)) return null;
  await withDataKey(db);
  const { rows: [c] } = await db.query<DetailsCustomer>(
    `select id, name, email, phone, birthday::text bday, gender, source, preferred_staff_id, drink, alerts,
            unseal(allergies) allergies, unseal(sensitivities) sensitivities, details_requested_at
       from customers where tenant_id = $1 and details_token_hash = $2 and anonymised_at is null ${lock ? "for update" : ""}`,
    [tenantId, sha256(token)]);
  return c && !linkExpired(c.details_requested_at) ? c : null;
}

/** Everything the form needs: the salon, the customer, the stylists to pick from and the consent already given. */
export async function loadDetailsForm(slug: string, token: string) {
  const t = await getPublicTenant(slug);
  if (!t || !hasPublicFeature(t, "customer_self_update")) return null;
  return transaction(async (db) => {
    const c = await findDetailsCustomer(db, t.id, token);
    if (!c) return { t, c: null, staff: [], consents: [] };
    const [{ rows: staff }, { rows: consents }] = await Promise.all([
      db.query<{ id: string; name: string }>("select id, name from staff where tenant_id = $1 and is_active order by sort_order, name", [t.id]),
      db.query<{ channel: string }>("select channel from customer_consents where tenant_id = $1 and customer_id = $2", [t.id, c.id]),
    ]);
    return { t, c, staff, consents: consents.map((x) => x.channel) };
  });
}
