import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { z } from "zod";
import { getTenantContext, requirePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { Bucket, imageType, LOGO_TYPES, s3 } from "@/lib/storage";

// 1.35 client photos in object storage: customers/<tenant id>/<random>.<ext>. A plain <form> posts here (multipart),
// so photos straight off a phone fit: 4 MB, under Vercel's 4.5 MB body limit (a server action stops at 1 MB).
const MAX_BYTES = 4 * 1024 * 1024;
const notFound = () => new Response("Not found", { status: 404 });

/** GET ?id=<customer>: the photo, for whoever may see that customer (RLS decides). */
export async function GET(req: Request) {
  const { user, tenant } = await getTenantContext();
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!z.uuid().safeParse(id).success) return notFound();
  const key = await withUser(user.id, async (c) =>
    (await c.query("select photo_key from customers where tenant_id = $1 and id = $2", [tenant.id, id])).rows[0]?.photo_key as string | undefined);
  if (!key) return notFound();
  try {
    const obj = await s3.send(new GetObjectCommand({ Bucket, Key: key }));
    // The URL carries the key, so a new photo is a new URL: safe to cache privately.
    return new Response(obj.Body!.transformToWebStream(), {
      headers: { "content-type": obj.ContentType ?? "image/jpeg", "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" },
    });
  } catch (e) {
    if ((e as { name?: string }).name === "NoSuchKey") return notFound();
    throw e;
  }
}

/** POST ?id=<customer>, form field "photo" (PNG, JPEG or WebP by its bytes), or "remove". Back to the profile either way. */
export async function POST(req: Request) {
  // Only this site's own pages may post here (the session cookie would ride along on a cross-site form).
  if (req.headers.get("sec-fetch-site") === "cross-site") return new Response("Forbidden", { status: 403 });
  const { user, tenant } = await requirePermission("customers:update");
  const url = new URL(req.url);
  const id = url.searchParams.get("id") ?? "";
  if (!z.uuid().safeParse(id).success) return notFound();
  const back = (msg?: string) => Response.redirect(new URL(`/app/customers/${id}${msg ? `?photo=${msg}` : ""}`, url), 303);

  let key: string | null = null;
  const form = await req.formData().catch(() => null);
  if (!form?.get("remove")) {
    const file = form?.get("photo");
    if (!(file instanceof File) || !file.size) return back("missing");
    if (file.size > MAX_BYTES) return back("too-big");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const ext = imageType(bytes);
    if (!ext) return back("type");
    key = `customers/${tenant.id}/${crypto.randomUUID()}.${ext}`;
    await s3.send(new PutObjectCommand({ Bucket, Key: key, Body: bytes, ContentType: LOGO_TYPES[ext] }));
  }
  const old = await withUser(user.id, async (c) => {
    const { rows: [r] } = await c.query(
      `update customers n set photo_key = $3 from customers o
        where n.tenant_id = $1 and n.id = $2 and o.id = n.id and n.anonymised_at is null returning o.photo_key`, [tenant.id, id, key]);
    return r;
  });
  // ponytail: best effort; a failed delete leaves an orphan object under customers/.
  const orphan = old ? old.photo_key : key; // no such customer: drop the upload
  if (orphan) await s3.send(new DeleteObjectCommand({ Bucket, Key: orphan })).catch(() => {});
  return back();
}
