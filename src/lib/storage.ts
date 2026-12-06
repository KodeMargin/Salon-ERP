import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

// Neon object storage. Credentials, endpoint and region come from the AWS_* vars Neon injects; Neon needs path-style.
export const s3 = new S3Client({ forcePathStyle: true });
export const Bucket = "uploads";

/** A salon logo's object key: logos/<tenant id>/<random>.<ext>. The /api/logo route serves only keys of this shape. */
export const LOGO_KEY = /^logos\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(png|jpg|webp)$/;
export const LOGO_TYPES = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" } as const;

/** The image type from the file's first bytes (never the browser's claim), or null if it isn't PNG, JPEG or WebP. */
export function imageType(b: Uint8Array): keyof typeof LOGO_TYPES | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  return null;
}

/** A profile photo (a member's, or a staff profile's): photos/<tenant id>/<random>.<ext>, served by /api/logo. */
export const PHOTO_KEY = /^photos\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(png|jpg|webp)$/;
const PHOTO_PREFIX = "/api/logo?key=";

/** Checks an uploaded profile photo by its bytes and stores it; its /api/logo URL, or the error to show. */
export async function storePhoto(tenantId: string, file: FormDataEntryValue | null): Promise<{ url: string } | { error: string }> {
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a photo to upload." };
  if (file.size > 2 * 1024 * 1024) return { error: "The photo can be at most 2 MB." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = imageType(bytes);
  if (!ext) return { error: "Upload a PNG, JPEG or WebP photo." };
  const key = `photos/${tenantId}/${crypto.randomUUID()}.${ext}`;
  await s3.send(new PutObjectCommand({ Bucket, Key: key, Body: bytes, ContentType: LOGO_TYPES[ext] }));
  return { url: PHOTO_PREFIX + encodeURIComponent(key) };
}

/** Deletes a replaced photo if it was one of ours (an https link someone typed in is left alone). */
export async function dropPhoto(url: string | null | undefined) {
  const key = url?.startsWith(PHOTO_PREFIX) ? decodeURIComponent(url.slice(PHOTO_PREFIX.length)) : null;
  // ponytail: best effort; a failed delete leaves an orphan object, like logos (src/app/app/settings/actions.ts)
  if (key && PHOTO_KEY.test(key)) await s3.send(new DeleteObjectCommand({ Bucket, Key: key })).catch(() => {});
}
