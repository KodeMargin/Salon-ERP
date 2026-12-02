import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  auth: true,
  buckets: {
    // "private" is the default; use "public_read" for anonymous reads
    uploads: { access: "private" },
  },
  // Branch policy: per-branch tuning
  branch: (branch) => {
    // New non-default branches (previews) auto-expire; everything else keeps project defaults.
    if (!branch.isDefault && !branch.exists) return { ttl: "7d" };
    return {};
  },
});
