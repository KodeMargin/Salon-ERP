import { auth } from "@/lib/auth/server";

// Redirects signed-out visitors and keeps the session cookie fresh. Public pages (/[slug]) never hit this.
// The real check is getTenantContext()/requireAdmin() in each page and action.
export default auth.middleware({ loginUrl: "/login" });

export const config = { matcher: ["/app/:path*", "/admin/:path*"] };
