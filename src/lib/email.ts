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
/** Email only for now; SMS and WhatsApp come later (§9). */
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

// ---- customer (1.69: the salon may reword these; see message_templates) ----

export type TemplateEvent = "confirmation" | "reminder" | "rescheduled" | "cancelled";
export type Template = { subject: string; body: string };

/** The default wording. A body's first paragraph is the email's heading; blank lines separate paragraphs. */
export const TEMPLATES: Record<TemplateEvent, Template & { label: string }> = {
  confirmation: {
    label: "Booking confirmation",
    subject: "Booking confirmed: {service} at {salon}",
    body: "You're booked, {name}\n\nSee you at {salon}. Payment is taken at the salon.",
  },
  reminder: {
    label: "Reminder",
    subject: "Reminder: {service} at {salon}",
    body: "See you soon, {name}\n\nA reminder of your appointment. Please confirm you're coming with the button below. Links in earlier emails no longer work; use this one.",
  },
  rescheduled: {
    label: "Booking moved",
    subject: "Booking moved: {service} at {salon}",
    body: "Your booking has a new time\n\nLinks in earlier emails no longer work; use this one.",
  },
  cancelled: {
    label: "Booking cancelled",
    subject: "Booking cancelled: {service} at {salon}",
    body: "Your booking is cancelled\n\nWant another time? Book again with the button below.",
  },
};
export const PLACEHOLDERS = ["name", "service", "time", "stylist", "salon", "link"] as const;

/** Fills {placeholders}; unknown ones stay as typed. Plain text in, plain text out: escape the result for HTML. */
export const fill = (text: string, v: Record<string, string>) => text.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? v[k] : m));

function customerMail(event: TemplateEvent, b: BookingDetails, link: string, cta: string, tpl?: Template | null, ics?: string): Mail {
  const t = tpl ?? TEMPLATES[event];
  const v = { name: b.customer_name, service: b.service_name, time: when(b), stylist: b.staff_name, salon: b.tenant.name, link };
  const [title, ...rest] = fill(t.body, v).trim().split(/\n\s*\n/);
  return {
    template: event,
    to: b.customer_email,
    subject: fill(t.subject, v).replace(/\s+/g, " ").trim(),
    html: layout(title, rest.map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join(""), b) + button(link, cta),
    ics,
  };
}

export const confirmation = (b: BookingDetails, token: string, tpl?: Template | null) =>
  customerMail("confirmation", b, manageUrl(b, token), "Cancel or reschedule", tpl, ics(b, manageUrl(b, token)));

export const reminder = (b: BookingDetails, token: string, tpl?: Template | null) =>
  customerMail("reminder", b, manageUrl(b, token), b.status === "booked" ? "Confirm, cancel or reschedule" : "Cancel or reschedule", tpl);

export const rescheduled = (b: BookingDetails, token: string, tpl?: Template | null) =>
  customerMail("rescheduled", b, manageUrl(b, token), "Cancel or reschedule", tpl, ics(b, manageUrl(b, token)));

export const cancelled = (b: BookingDetails, tpl?: Template | null) =>
  customerMail("cancelled", b, `${appUrl()}/${b.tenant.slug}`, "Book again", tpl);

// ---- salon owner (the salon's email address) and the stylists on the visit (1.68) ----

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

/** 1.56: a staff member asked for time off. `period` is already in the salon's words ("Tue, 8 Dec 2026"). */
export const timeOffRequest = (salonEmail: string | null, staff: { id: string; name: string }, period: string, reason: string | null): Mail => ({
  template: "time_off_request",
  to: salonEmail,
  subject: `Time off request: ${staff.name}, ${period}`,
  html: layout(`${staff.name} asked for time off`, `<p>${esc(period)}${reason ? `<br>${esc(reason)}` : ""}</p>`)
    + button(`${appUrl()}/app/staff/${staff.id}?tab=time-off`, "Approve or decline"),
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

export const timeOffDecision = (to: string, salon: string, period: string, status: "approved" | "rejected", reason: string | null): Mail => ({
  template: "time_off_decision",
  to,
  subject: `${salon}: time-off request ${status}`,
  html: layout(
    `Time off ${status}`,
    `<p>Your time-off request at ${esc(salon)} (${esc(period)}${reason ? ` · ${esc(reason)}` : ""}) was <strong>${status}</strong>.</p>`,
  ) + button(`${appUrl()}/app/me`, "View My time"),
});

// ---- the customer's details form (023) ----

export const detailsRequest = (to: string, name: string, salon: string, link: string): Mail => {
  const first = name.trim().split(/\s+/)[0];
  return {
    template: "details_request",
    to,
    subject: `${salon}: please fill in your details`,
    html: layout(`Hi${first ? ` ${first}` : ""}`, `<p>${esc(salon)} would like a few details from you: your contact details, birthday, preferences and any allergies, so they can look after you better. It takes a minute. The link works once and expires in 30 days.</p>`)
      + button(link, "Fill in my details"),
  };
};

// ---- receipts and invoices (1.49, 1.51) ----

export type ReceiptData = {
  salon: Salon & {
    address: string | null; phone: string | null; tax_id: string | null; header: string | null; footer: string | null;
    logo: string | null; currency: string; timezone: string;
  };
  number: number;
  created_at: Date;
  status: string;
  customer: string | null;
  inclusive: boolean;
  subtotal: string; discount: string; tax: string; total: string; owed: string;
  lines: { name: string; staff: string | null; quantity: number; unit_price: string; discount: string; tax_rate: string; tax: string; total: string; refunded: boolean; code: string | null }[];
  tips: { staff: string; amount: string }[];
  payments: { method: string; amount: string; tendered?: string | null }[]; // tendered: cash handed over, when there was change
};

export const PAYMENT_METHOD: Record<string, string> = { cash: "Cash", card: "Card", bank: "Bank transfer", gift_card: "Gift card", other: "Other" };

/**
 * The invoice as one HTML fragment, inline styles only: the same markup is emailed, printed on an 80 mm till printer
 * (/receipt/[id]) and shown on the sale page. Every value is escaped.
 */
export function receiptHtml(r: ReceiptData) {
  const f = new Intl.NumberFormat("en", { style: "currency", currency: r.salon.currency.trim() });
  const m = (v: string | number) => esc(f.format(Number(v)));
  const row = (k: string, v: string, strong = false) =>
    `<tr${strong ? ' style="font-weight:600"' : ""}><td>${k}</td><td style="text-align:right">${v}</td></tr>`;
  const byRate = new Map<string, number>();
  for (const l of r.lines) if (Number(l.tax)) byRate.set(l.tax_rate, (byRate.get(l.tax_rate) ?? 0) + Number(l.tax));
  const state = { void: "VOID", refunded: "REFUNDED", part_paid: "PART PAID" }[r.status];
  const logo = r.salon.logo ? (r.salon.logo.startsWith("/") ? `${appUrl()}${r.salon.logo}` : r.salon.logo) : null;
  return `<div style="font-family:ui-monospace,Menlo,monospace;font-size:12px;line-height:1.4;color:#111;max-width:72mm;margin:auto">
  <div style="text-align:center">
    ${logo ? `<img src="${esc(logo)}" alt="" style="display:block;margin:0 auto 6px;max-width:120px;max-height:48px;width:auto;height:auto;border-radius:6px">` : ""}
    <div style="font-size:14px;font-weight:600">${esc(r.salon.name)}</div>
    ${[r.salon.address, r.salon.phone, r.salon.tax_id && `Tax ID ${r.salon.tax_id}`].filter(Boolean).map((s) => `<div>${esc(s)}</div>`).join("")}
    ${r.salon.header ? `<p style="white-space:pre-line">${esc(r.salon.header)}</p>` : ""}
  </div>
  <hr style="border:0;border-top:1px dashed #999">
  <div>Invoice ${r.number}${state ? ` · <b>${state}</b>` : ""}</div>
  <div>${esc(r.created_at.toLocaleString("en", { timeZone: r.salon.timezone, dateStyle: "medium", timeStyle: "short" }))}</div>
  ${r.customer ? `<div>${esc(r.customer)}</div>` : ""}
  <hr style="border:0;border-top:1px dashed #999">
  <table style="width:100%;border-collapse:collapse">
    ${r.lines.map((l) => `<tr><td colspan="2"${l.refunded ? ' style="text-decoration:line-through"' : ""}>${esc(l.name)}${l.quantity > 1 ? ` × ${l.quantity}` : ""}${l.staff ? ` · ${esc(l.staff)}` : ""}${l.code ? `<br>Code ${esc(l.code)}` : ""}</td></tr>
    ${row(Number(l.discount) ? `&nbsp;&nbsp;${m(Number(l.unit_price) * l.quantity)} less ${m(l.discount)}` : "", m(l.total))}`).join("")}
  </table>
  <hr style="border:0;border-top:1px dashed #999">
  <table style="width:100%;border-collapse:collapse">
    ${row("Subtotal", m(r.subtotal))}
    ${Number(r.discount) ? row("Discount", `−${m(r.discount)}`) : ""}
    ${[...byRate].map(([rate, t]) => row(`Tax ${Number(rate)}%${r.inclusive ? " (included)" : ""}`, m(t))).join("")}
    ${row("Total", m(r.total), true)}
    ${r.tips.map((t) => row(`Tip · ${esc(t.staff)}`, m(t.amount))).join("")}
    ${r.payments.map((p) => row(`${Number(p.amount) < 0 ? "Refund" : "Paid"} · ${esc(PAYMENT_METHOD[p.method] ?? p.method)}`, m(p.amount))
      + (p.tendered ? row("&nbsp;&nbsp;Cash received", m(p.tendered)) + row("&nbsp;&nbsp;Change", m(Number(p.tendered) - Number(p.amount))) : "")).join("")}
    ${Number(r.owed) > 0 ? row("Balance due", m(r.owed), true) : ""}
  </table>
  ${r.salon.footer ? `<hr style="border:0;border-top:1px dashed #999"><p style="text-align:center;white-space:pre-line">${esc(r.salon.footer)}</p>` : ""}
</div>`;
}

export const receipt = (r: ReceiptData, to: string): Mail => ({
  template: "receipt",
  to,
  subject: `Your receipt from ${r.salon.name} (invoice ${r.number})`,
  html: `<!doctype html>${receiptHtml(r)}`,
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
