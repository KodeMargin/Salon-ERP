import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { currentUser, unauthorized } from "@/lib/auth/server";

// Credentials, endpoint and region come from the AWS_* vars Neon injects; Neon needs path-style.
const s3 = new S3Client({ forcePathStyle: true });
const Bucket = "uploads";
const MAX_BYTES = 4 * 1024 * 1024; // under Vercel's 4.5 MB body limit

// POST /api/files?name=photo.jpg  (raw body) -> { key }
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return unauthorized();
  const name = (new URL(request.url).searchParams.get("name") ?? "file").replace(/[^\w.-]/g, "_").slice(0, 100);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_BYTES)
    return Response.json({ error: "file must be 1 byte to 4 MB" }, { status: 400 });
  const key = `users/${user.id}/${crypto.randomUUID()}-${name}`;
  await s3.send(
    new PutObjectCommand({
      Bucket,
      Key: key,
      Body: bytes,
      ContentType: request.headers.get("content-type") ?? "application/octet-stream",
    }),
  );
  return Response.json({ key }, { status: 201 });
}

// GET /api/files?key=users/<id>/... -> the object, only for its owner
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return unauthorized();
  const key = new URL(request.url).searchParams.get("key") ?? "";
  if (!key.startsWith(`users/${user.id}/`) || key.includes(".."))
    return Response.json({ error: "Not found" }, { status: 404 });
  try {
    const obj = await s3.send(new GetObjectCommand({ Bucket, Key: key }));
    return new Response(obj.Body!.transformToWebStream(), {
      headers: { "Content-Type": obj.ContentType ?? "application/octet-stream" },
    });
  } catch (e) {
    if ((e as { name?: string }).name === "NoSuchKey") return Response.json({ error: "Not found" }, { status: 404 });
    throw e;
  }
}
