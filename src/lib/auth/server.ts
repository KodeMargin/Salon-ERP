import { createNeonAuth } from "@neon/auth/next/server";

export const auth = createNeonAuth({
  baseUrl: process.env.NEON_AUTH_BASE_URL!,
  cookies: { secret: process.env.NEON_AUTH_COOKIE_SECRET! },
});

export async function currentUser() {
  const { data: session } = await auth.getSession();
  return session?.user ?? null;
}

export const unauthorized = () => Response.json({ error: "Unauthorized" }, { status: 401 });
