import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  auth: true,
  buckets: {
    // "private" is the default; use "public_read" for anonymous reads
    uploads: { access: "private" },
  },
  // Branch policy: production (default), dev and staging live forever; any other new branch expires in 7 days.
  branch: (branch) => {
    if (branch.isDefault || ["dev", "staging"].includes(branch.name)) return {};
    if (!branch.exists) return { ttl: "7d" };
    return {};
  },
});
