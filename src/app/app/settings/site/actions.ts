"use server";

import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { refresh } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { requireFeaturePermission } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { MAX_GALLERY, siteSchema } from "@/lib/site";
import { Bucket, imageType, LOGO_TYPES, s3 } from "@/lib/storage";
import { firstIssue } from "@/lib/validation";

// Theme, tagline and sections only. Photos change through their own actions below, so a forged form can't point the
// page (or a later delete) at another salon's object.
const pageSchema = siteSchema.pick({ theme: true, tagline: true, sections: true });
const brandColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a brand colour.");

export async function saveSite(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("site_builder", "settings:update");
  let raw: unknown;
  try { raw = JSON.parse(String(form.get("site"))); } catch { return { error: "Something went wrong. Reload the page and try again." }; }
  const input = pageSchema.safeParse(raw);
  if (!input.success) return { error: firstIssue(input.error) };
  const color = brandColor.safeParse(form.get("brandColor"));
  if (!color.success) return { error: firstIssue(color.error) };
  const page = input.data;
  // Services are the way in to booking: always shown. A text section needs something to say; a highlight, a title.
  page.sections = page.sections
    .map((s) => (s.type === "services" ? { ...s, visible: true } : s.items ? { ...s, items: s.items.filter((i) => i.title) } : s))
    .filter((s) => s.type !== "text" || s.heading || s.body);

  await withUser(user.id, (c) =>
    c.query("update tenants set site = site || $2::jsonb, brand_color = $3 where id = $1",
      [tenant.id, JSON.stringify(page), color.data.toLowerCase()]),
  );
  refresh();
  return { ok: "Saved. Your booking page shows the changes now." };
}

// Phones take multi-MB photos; the browser shrinks them first (image-upload.tsx), this is the server's own cap,
// under the 1 MB Server Action body limit.
const MAX_PHOTO = 900 * 1024;

/** Checks the upload by its bytes and stores it under site/<tenant>/, returning the key or a form error. */
async function storePhoto(tenantId: string, form: FormData): Promise<string | { error: string }> {
  const file = form.get("image");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a photo to upload." };
  if (file.size > MAX_PHOTO) return { error: "That photo is too large. Try a smaller one." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = imageType(bytes);
  if (!ext) return { error: "Upload a PNG, JPEG or WebP photo." };
  const key = `site/${tenantId}/${crypto.randomUUID()}.${ext}`;
  await s3.send(new PutObjectCommand({ Bucket, Key: key, Body: bytes, ContentType: LOGO_TYPES[ext] }));
  return key;
}

/** Deletes a photo the page no longer uses, only if it's this salon's. */
async function dropPhoto(tenantId: string, key: unknown) {
  // ponytail: best effort like setLogo; a failed delete leaves an orphan object, sweep site/ if that ever matters
  if (typeof key === "string" && key.startsWith(`site/${tenantId}/`)) {
    await s3.send(new DeleteObjectCommand({ Bucket, Key: key })).catch(() => {});
  }
}

export async function saveCover(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("site_builder", "settings:update");
  const key = await storePhoto(tenant.id, form);
  if (typeof key !== "string") return key;
  const old = await withUser(user.id, async (c) => {
    const { rows: [t] } = await c.query("select site->>'cover' cover from tenants where id = $1 for update", [tenant.id]);
    await c.query("update tenants set site = site || jsonb_build_object('cover', $2::text) where id = $1", [tenant.id, key]);
    return t?.cover;
  });
  await dropPhoto(tenant.id, old);
  refresh();
  return { ok: "Cover photo saved." };
}

export async function removeCover(): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("site_builder", "settings:update");
  const old = await withUser(user.id, async (c) => {
    const { rows: [t] } = await c.query("select site->>'cover' cover from tenants where id = $1 for update", [tenant.id]);
    await c.query(`update tenants set site = site || '{"cover": null}' where id = $1`, [tenant.id]);
    return t?.cover;
  });
  await dropPhoto(tenant.id, old);
  refresh();
  return { ok: "Cover photo removed." };
}

const gallery = "coalesce(site->'gallery', '[]')";

export async function addPhoto(_: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("site_builder", "settings:update");
  const full = `You can show up to ${MAX_GALLERY} photos. Remove one to add another.`;
  const count = await withUser(user.id, async (c) =>
    (await c.query(`select jsonb_array_length(${gallery}) n from tenants where id = $1`, [tenant.id])).rows[0]?.n ?? 0);
  if (count >= MAX_GALLERY) return { error: full };
  const key = await storePhoto(tenant.id, form);
  if (typeof key !== "string") return key;
  // The limit again in the update: two uploads at once could both pass the check above.
  const { rowCount } = await withUser(user.id, (c) =>
    c.query(
      `update tenants set site = jsonb_set(site, '{gallery}', ${gallery} || to_jsonb($2::text))
        where id = $1 and jsonb_array_length(${gallery}) < $3`,
      [tenant.id, key, MAX_GALLERY],
    ));
  if (!rowCount) {
    await dropPhoto(tenant.id, key);
    return { error: full };
  }
  refresh();
  return { ok: "Photo added." };
}

/** A gallery photo's remove button (a plain form action, like moveCategory). */
export async function removePhoto(key: string) {
  const { user, tenant } = await requireFeaturePermission("site_builder", "settings:update");
  // Delete the object only if it was in the gallery (not, say, the cover).
  const { rowCount } = await withUser(user.id, (c) =>
    c.query(`update tenants set site = jsonb_set(site, '{gallery}', ${gallery} - $2::text) where id = $1 and ${gallery} ? $2`, [tenant.id, key]));
  if (rowCount) await dropPhoto(tenant.id, key);
  refresh();
}

const photos = "coalesce(site->'photos', '{}')";
const categoryId = z.uuid();

/** A service category's photo, for the "Photo cards" menu. categoryId comes from the client (bound): checked here. */
export async function saveServicePhoto(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user, tenant } = await requireFeaturePermission("site_builder", "settings:update");
  if (!categoryId.safeParse(id).success) return { error: "That category no longer exists. Reload the page." };
  const found = await withUser(user.id, async (c) =>
    (await c.query("select 1 from service_categories where tenant_id = $1 and id = $2", [tenant.id, id])).rowCount);
  if (!found) return { error: "That category no longer exists. Reload the page." };
  const key = await storePhoto(tenant.id, form);
  if (typeof key !== "string") return key;
  const old = await withUser(user.id, async (c) => {
    const { rows: [t] } = await c.query(`select ${photos}->>$2::text old from tenants where id = $1 for update`, [tenant.id, id]);
    await c.query(`update tenants set site = jsonb_set(site, '{photos}', ${photos} || jsonb_build_object($2::text, $3::text)) where id = $1`, [tenant.id, id, key]);
    return t?.old;
  });
  await dropPhoto(tenant.id, old);
  refresh();
  return { ok: "Photo saved." };
}

/** A category photo's remove button (a plain form action). */
export async function removeServicePhoto(id: string) {
  const { user, tenant } = await requireFeaturePermission("site_builder", "settings:update");
  if (!categoryId.safeParse(id).success) return;
  const old = await withUser(user.id, async (c) => {
    const { rows: [t] } = await c.query(`select ${photos}->>$2::text old from tenants where id = $1 for update`, [tenant.id, id]);
    await c.query(`update tenants set site = jsonb_set(site, '{photos}', ${photos} - $2::text) where id = $1`, [tenant.id, id]);
    return t?.old;
  });
  await dropPhoto(tenant.id, old);
  refresh();
}
