import { GetObjectCommand } from "@aws-sdk/client-s3";
import { SITE_KEY } from "@/lib/site";
import { Bucket, LOGO_KEY, LOGO_TYPES, PHOTO_KEY, s3 } from "@/lib/storage";

// GET /api/logo?key=logos/<tenant>/<id>.png -> the salon's logo; site/<tenant>/<id>.webp -> a cover or gallery photo;
// photos/<tenant>/<id>.jpg -> a profile photo (staff photos show on the booking page).
// Public: booking pages show them.
// Keys are never reused (a new upload gets a new id), so the response can be cached for good.
export async function GET(request: Request) {
  const key = new URL(request.url).searchParams.get("key") ?? "";
  if (!LOGO_KEY.test(key) && !SITE_KEY.test(key) && !PHOTO_KEY.test(key)) return new Response("Not found", { status: 404 });
  try {
    const obj = await s3.send(new GetObjectCommand({ Bucket, Key: key }));
    return new Response(obj.Body!.transformToWebStream(), {
      headers: {
        "Content-Type": LOGO_TYPES[key.slice(key.lastIndexOf(".") + 1) as keyof typeof LOGO_TYPES],
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (e) {
    if ((e as { name?: string }).name === "NoSuchKey") return new Response("Not found", { status: 404 });
    throw e;
  }
}
