// Booking emails (spec §8) through Resend, plus the .ics file. Plain HTML strings, no template engine.
// No "@/" imports: scripts/create-tenant.ts loads this file with plain node.
import { Resend } from "resend";

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
// Senders must be on a domain verified in Resend, or every send is rejected.
const FROM = "bookings@salon.kodemargin.com";
const INVITE_FROM = "invite@salon.kodemargin.com";

/** Absolute base URL for links in emails. Never the request's Origin header (a spoofed one would end up in the email). */
export function appUrl() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

export type BookingDetails = {
  id: string;
  start_at: Date;
  end_at: Date;
  status: string;
  price: string;
  customer_note: string | null;
  service_name: string;
  price_from: boolean;
  staff_name: string;
  customer_name: string;
  customer_email: string | null;
  customer_phone: string | null;
  tenant: Salon & { slug: string; phone: string | null; address: string | null; timezone: string; currency: string };
};

type Salon = { id: string; name: string; email: string | null };
type Mail = { template: string; to: string | null; subject: string; html: string; ics?: string; from?: string };
type Result = { status: "sent" | "failed" | "skipped"; providerId?: string; error?: string };
/** SMS and WhatsApp join with §9. */
export type Channel = "email";

/**
 * Sends one message and logs it in `messages` (db: the owner-role pool or a script's client).
 * Call after the DB commit: a failed send is logged and never undoes the booking. true = the provider accepted it.
 */
export async function send(db: { query: (sql: string, args: unknown[]) => Promise<unknown> }, channel: Channel, salon: Salon, mail: Mail): Promise<boolean> {
  if (!mail.to) return false;
  const r = await sendEmail(salon, { ...mail, to: mail.to });
  await db.query(
    "insert into messages (tenant_id, channel, recipient, template, status, provider_id, error) values ($1, $2, $3, $4, $5, $6, $7)",
    [salon.id, channel, mail.to, mail.template, r.status, r.providerId ?? null, r.error ?? null],
  ).catch((e) => console.error(`[messages] couldn't log "${mail.subject}"`, e));
  return r.status === "sent";
}

async function sendEmail(salon: Salon, mail: Mail & { to: string }): Promise<Result> {
  if (!resend) {
    console.log(`[email] RESEND_API_KEY not set, skipped "${mail.subject}" to ${mail.to}`);
    return { status: "skipped" };
  }
  try {
    const { data, error } = await resend.emails.send({
      from: `"${salon.name.replace(/["\\<>]/g, "")}" <${mail.from ?? FROM}>`,
      to: mail.to,
      replyTo: salon.email ?? undefined,
      subject: mail.subject,
      html: mail.html,
      attachments: mail.ics ? [{ filename: "booking.ics", content: Buffer.from(mail.ics).toString("base64"), contentType: "text/calendar" }] : undefined,
    });
    if (!error) return { status: "sent", providerId: data?.id };
    console.error(`[email] "${mail.subject}" to ${mail.to} failed`, error);
    return { status: "failed", error: error.message };
  } catch (e) {
    console.error(`[email] "${mail.subject}" to ${mail.to} failed`, e);
    return { status: "failed", error: String(e) };
  }
}

const esc = (s: string | null | undefined) =>
  (s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const when = (b: BookingDetails) =>
  b.start_at.toLocaleString("en", { timeZone: b.tenant.timezone, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" });

const price = (b: BookingDetails) => {
  const s = new Intl.NumberFormat("en", { style: "currency", currency: b.tenant.currency.trim(), trailingZeroDisplay: "stripIfInteger" }).format(Number(b.price));
  return b.price_from ? `from ${s}` : s;
};

const layout = (title: string, body: string, b?: BookingDetails) => `<!doctype html>
<div style="font-family:system-ui,sans-serif;max-width:520px;margin:auto;color:#1f2937;line-height:1.5">
  <h1 style="font-size:20px">${esc(title)}</h1>
  ${body}
  ${b ? `<table style="margin:16px 0;border-collapse:collapse">
    <tr><td style="padding:2px 12px 2px 0;color:#6b7280">When</td><td>${esc(when(b))}</td></tr>
    <tr><td style="padding:2px 12px 2px 0;color:#6b7280">Service</td><td>${esc(b.service_name)} · ${esc(price(b))}</td></tr>
    <tr><td style="padding:2px 12px 2px 0;color:#6b7280">With</td><td>${esc(b.staff_name)}</td></tr>
    ${b.tenant.address ? `<tr><td style="padding:2px 12px 2px 0;color:#6b7280">Where</td><td>${esc(b.tenant.address)}</td></tr>` : ""}
  </table>` : ""}
</div>`;

const button = (href: string, label: string) =>
  `<p><a href="${esc(href)}" style="display:inline-block;background:#111827;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">${esc(label)}</a></p>`;

export const manageUrl = (b: BookingDetails, token: string) => `${appUrl()}/${b.tenant.slug}/booking/${b.id}?t=${token}`;

// ---- customer ----

export const confirmation = (b: BookingDetails, token: string): Mail => ({
  template: "confirmation",
  to: b.customer_email,
  subject: `Booking confirmed: ${b.service_name} at ${b.tenant.name}`,
  html: layout(`You're booked, ${b.customer_name}`, `<p>See you at ${esc(b.tenant.name)}. Payment is taken at the salon.</p>`, b)
    + button(manageUrl(b, token), "Cancel or reschedule"),
  ics: ics(b, manageUrl(b, token)),
});

export const reminder = (b: BookingDetails, token: string): Mail => ({
  template: "reminder",
  to: b.customer_email,
  subject: `Reminder: ${b.service_name} at ${b.tenant.name}`,
  html: layout(`See you soon, ${b.customer_name}`, "<p>A reminder of your appointment. Links in earlier emails no longer work; use this one.</p>", b)
    + button(manageUrl(b, token), "Cancel or reschedule"),
});

export const rescheduled = (b: BookingDetails, token: string): Mail => ({
  template: "rescheduled",
  to: b.customer_email,
  subject: `Booking moved: ${b.service_name} at ${b.tenant.name}`,
  html: layout("Your booking has a new time", "<p>Links in earlier emails no longer work; use this one.</p>", b)
    + button(manageUrl(b, token), "Cancel or reschedule"),
  ics: ics(b, manageUrl(b, token)),
});

export const cancelled = (b: BookingDetails): Mail => ({
  template: "cancelled",
  to: b.customer_email,
  subject: `Booking cancelled: ${b.service_name} at ${b.tenant.name}`,
  html: layout("Your booking is cancelled", `<p>Want another time? <a href="${esc(`${appUrl()}/${b.tenant.slug}`)}">Book again</a>.</p>`, b),
});

// ---- salon owner (the salon's email address) ----

const ownerLines = (b: BookingDetails) =>
  `<p>${esc(b.customer_name)}${b.customer_phone ? ` · ${esc(b.customer_phone)}` : ""}${b.customer_email ? ` · ${esc(b.customer_email)}` : ""}</p>`
  + (b.customer_note ? `<p>Note: ${esc(b.customer_note)}</p>` : "")
  + button(`${appUrl()}/app/calendar?booking=${b.id}`, "Open in Aura");

export const ownerAlert = (b: BookingDetails, what: "New booking" | "Booking cancelled" | "Booking moved"): Mail => ({
  template: "owner_alert",
  to: b.tenant.email,
  subject: `${what}: ${b.customer_name}, ${when(b)}`,
  html: layout(what, ownerLines(b), b),
});

// ---- invites ----

/** role: the role's name; the Owner role is always called "Owner". */
export const invite = (to: string, salon: string, role: string, link: string): Mail => ({
  template: "invite",
  to,
  from: INVITE_FROM,
  subject: `You're invited to ${salon} on Aura`,
  html: layout(`Join ${salon}`, `<p>${role === "Owner" ? "Your salon is ready." : `${esc(salon)} added you to the team as ${esc(role)}.`} Set a password to sign in. The link works once and expires in 7 days.</p>`)
    + button(link, "Accept invite"),
});

// ---- .ics (FR-34) ----

const icsText = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");
const icsTime = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

// ponytail: no 75-octet line folding; calendar apps accept long lines. Fold if one ever rejects the file.
export function ics(b: BookingDetails, url: string) {
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//KodeMargin//Aura Salon//EN", "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${b.id}@aura.kodemargin.com`,
    `DTSTAMP:${icsTime(new Date())}`,
    `DTSTART:${icsTime(b.start_at)}`,
    `DTEND:${icsTime(b.end_at)}`,
    `SUMMARY:${icsText(`${b.service_name} at ${b.tenant.name}`)}`,
    b.tenant.address ? `LOCATION:${icsText(b.tenant.address)}` : "",
    `DESCRIPTION:${icsText(`With ${b.staff_name}. Cancel or reschedule: ${url}`)}`,
    `URL:${url}`,
    "END:VEVENT", "END:VCALENDAR", "",
  ].filter((l, i, a) => l || i === a.length - 1).join("\r\n");
}
