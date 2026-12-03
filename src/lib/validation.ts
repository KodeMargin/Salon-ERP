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
export const httpsUrl = (message: string) =>
  optional(500).refine((s) => !s || (URL.canParse(s) && s.startsWith("https://")), message);

export const firstIssue = (e: z.ZodError) => e.issues[0].message;
