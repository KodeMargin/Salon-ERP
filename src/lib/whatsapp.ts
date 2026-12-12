// Click-to-WhatsApp (wa.me) links for sending appointment details from the salon's own WhatsApp,
// with no Meta API or Business Registration required.
// No "@/" imports so node --test loads this file directly.

export type WhatsAppBookingKind = "confirmation" | "reminder" | "cancelled";

export type WhatsAppBookingDetails = {
  customerName: string;
  salonName: string;
  salonAddress?: string | null;
  serviceName: string;
  staffName: string;
  when: string;
  duration?: string | null;
  price?: string | null;
};

/** Strips everything except digits for wa.me/<digits>. Returns null if not a plausible phone number. */
export function whatsAppPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15 ? digits : null;
}

/** Builds a https://wa.me/<digits>?text=... link, or null if the phone number isn't usable. */
export function whatsAppUrl(phone: string | null | undefined, text: string): string | null {
  const digits = whatsAppPhone(phone);
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** Pre-filled WhatsApp message for an appointment confirmation, reminder, or cancellation notice. */
export function bookingWhatsAppMessage(kind: WhatsAppBookingKind, d: WhatsAppBookingDetails): string {
  const firstName = d.customerName.trim().split(/\s+/)[0] || d.customerName.trim();
  const whenLine = d.duration ? `${d.when} (${d.duration})` : d.when;

  if (kind === "cancelled") {
    return [
      `Hi ${firstName}, your appointment at *${d.salonName}* (${d.serviceName} on ${d.when}) has been cancelled.`,
      "",
      "Please reply here whenever you'd like to book another time.",
    ].join("\n");
  }

  const lines = [
    kind === "confirmation"
      ? `Hi ${firstName}, your appointment at *${d.salonName}* is booked!`
      : `Hi ${firstName}, friendly reminder of your upcoming appointment at *${d.salonName}*:`,
    "",
    `*When:* ${whenLine}`,
    `*Service:* ${d.serviceName} with ${d.staffName}`,
  ];

  if (kind === "confirmation" && d.price) {
    lines.push(`*Price:* ${d.price}`);
  }
  if (d.salonAddress) {
    lines.push(`*Where:* ${d.salonAddress}`);
  }

  lines.push(
    "",
    kind === "confirmation"
      ? "Please reply to this message if you need to reschedule or cancel. See you soon!"
      : "Please reply *YES* to confirm you're coming, or let us know if you need to reschedule.",
  );

  return lines.join("\n");
}

/** Convenience wrapper returning the ready-to-open wa.me URL for a booking message. */
export function bookingWhatsAppUrl(
  phone: string | null | undefined,
  kind: WhatsAppBookingKind,
  details: WhatsAppBookingDetails,
): string | null {
  return whatsAppUrl(phone, bookingWhatsAppMessage(kind, details));
}
