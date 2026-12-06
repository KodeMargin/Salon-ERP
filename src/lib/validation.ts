import { z } from "zod";

// zod pieces shared by the /app server actions (form fields arrive as strings).

/** Trimmed, at most `max` chars, "" → null. */
export const optional = (max: number) => z.string().trim().max(max).transform((s) => s || null);

/** Unticked checkboxes aren't sent. */
export const checkbox = z.string().optional().transform(Boolean);

export const optionalEmail = z
  .string().trim().toLowerCase().max(200)
  .pipe(z.union([z.literal(""), z.email("Enter a valid email.")]))
  .transform((s) => s || null);

/** Rendered as <img src>: https only, so no javascript:/data: URLs. */
/** Years of experience: blank, or a whole number 0-70. */
export const experienceYears = z.union([z.literal(""), z.coerce.number().int("Enter whole years.").min(0).max(70, "At most 70 years.")])
  .optional().transform((v) => (v === "" || v === undefined ? null : v));

export const httpsUrl = (message: string) =>
  optional(500).refine((s) => !s || (URL.canParse(s) && s.startsWith("https://")), message);

/**
 * A social handle typed as "@name", "name" or a profile link on `host` (e.g. instagram.com/name/): stored as the bare
 * handle, then checked against `pattern`. Pasted links keep working because only the host prefix is stripped.
 */
export const socialHandle = (host: string, pattern: RegExp, message: string) =>
  optional(200)
    .transform((s) => s && s.replace(new RegExp(`^(https?://)?(www\\.|m\\.)?${host.replace(".", "\\.")}/`, "i"), "").replace(/^@/, "").replace(/\/$/, ""))
    .refine((s) => !s || pattern.test(s), message);

/** "yoursalon.com" or a full link → an http(s) URL with a real host name. Rendered as <a href>, so no javascript: URLs. */
export const websiteUrl = optional(300)
  .transform((s) => s && (/^https?:\/\//i.test(s) ? s : `https://${s}`))
  .refine((s) => {
    if (!s) return true;
    if (!URL.canParse(s)) return false;
    const u = new URL(s);
    return (u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes(".");
  }, "Enter your website, e.g. yoursalon.com.");

export const firstIssue = (e: z.ZodError) => e.issues[0].message;
