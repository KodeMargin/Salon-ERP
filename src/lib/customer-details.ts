// The customer's own details form (023): a private link the salon sends them, so nobody types their profile in at the
// desk. Shared by the staff profile page and the public form. No server-only imports: the share buttons use it too.

export const GENDERS = ["Female", "Male", "Non-binary", "Prefer not to say"];
export const SOURCES = ["Walk-in", "Online booking", "Instagram", "Facebook", "Google", "TikTok", "Referral", "Other"];
/** The same values as SOURCES, worded for the customer. */
export const SOURCE_LABEL: Record<string, string> = {
  "Walk-in": "Walked past the salon", "Online booking": "Online booking", Instagram: "Instagram", Facebook: "Facebook",
  Google: "Google", TikTok: "TikTok", Referral: "A friend or family member", Other: "Other",
};
export const MARKETING_CHANNELS = [["email", "Email"], ["sms", "SMS"], ["whatsapp", "WhatsApp"]] as const;

/** A link stops working this long after it was made, or once the form is sent. */
export const DETAILS_LINK_DAYS = 30;
export const DETAILS_TOKEN = /^[A-Za-z0-9_-]{43}$/; // 32 random bytes, base64url (newManageToken)

export const linkExpired = (requestedAt: Date | string | null, now = Date.now()) =>
  !requestedAt || now - +new Date(requestedAt) > DETAILS_LINK_DAYS * 86_400_000;

/** The message the desk sends with the link. */
export function detailsMessage(name: string, salon: string, link: string) {
  const first = name.trim().split(/\s+/)[0];
  return `Hi${first ? ` ${first}` : ""}, ${salon} here. Please fill in your details for us, it takes a minute: ${link}`;
}

/** WhatsApp's click-to-chat wants the number as digits only. No number: WhatsApp asks who to send it to. */
export const whatsappUrl = (phone: string | null, text: string) =>
  `https://wa.me/${phone ? phone.replace(/\D/g, "") : ""}?text=${encodeURIComponent(text)}`;

/** "?&body=" works on both iOS and Android. */
export const smsUrl = (phone: string | null, text: string) => `sms:${phone ?? ""}?&body=${encodeURIComponent(text)}`;
