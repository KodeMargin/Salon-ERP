import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Nothing may be framed by another site (clickjacking on /app, /admin, /login) except the booking embed (1.34).
  // A later entry overrides an earlier one for the same header.
  async headers() {
    return [
      { source: "/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'self'" }] },
      { source: "/:slug/embed/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }] },
    ];
  },
  // Checkout, Sales and Cash drawer moved into the POS section; keep old links and bookmarks working.
  async redirects() {
    return [
      { source: "/app/checkout", destination: "/app/pos", permanent: true },
      { source: "/app/sales/:path*", destination: "/app/pos/sales/:path*", permanent: true },
      { source: "/app/cash", destination: "/app/pos/cash", permanent: true },
    ];
  },
  experimental: {
    agentFeedback: true,
    authInterrupts: true, // forbidden() → src/app/app/forbidden.tsx
    // Logos up to 2 MB (saveLogo), plus the multipart overhead. The default is 1 MB.
    serverActions: { bodySizeLimit: "3mb" },
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
