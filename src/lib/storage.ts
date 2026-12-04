import { S3Client } from "@aws-sdk/client-s3";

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
