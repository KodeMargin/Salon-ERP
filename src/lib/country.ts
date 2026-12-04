import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";
import countryToCurrency from "country-to-currency";

export type { CountryCode };

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

// Emoji flag from an ISO code: each letter maps to a regional indicator symbol (A = U+1F1E6).
// Windows renders these through the font loaded by <FlagEmojiPolyfill /> in the root layout.
export const flag = (code: string) =>
  String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1e6 - 65 + c.charCodeAt(0)));

/** Every country with a phone plan, sorted by name: { code: "LK", name: "Sri Lanka", callingCode: "+94", flag: "🇱🇰", currency: "LKR" } */
export const countries = getCountries()
  .map((code) => ({
    code,
    name: regionNames.of(code) ?? code,
    callingCode: `+${getCountryCallingCode(code)}`,
    flag: flag(code),
    currency: (countryToCurrency as Record<string, string | undefined>)[code],
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

/** The phone "Country code" picker. No "International" entry: a number typed with +<code> ignores the picked country. */
export const countryOptions = countries.map((c) => ({ value: c.code, label: `${c.flag} ${c.name} ${c.callingCode}` }));

/**
 * Any phone input → E.164 ("+94771234567"), the only format we store. Null if invalid.
 * Accepts an international number ("+94 77 123 4567") or a national one plus its country ("0771234567", "LK").
 */
export function toE164(input: string, country?: CountryCode): string | null {
  const phone = parsePhoneNumberFromString(input, country);
  return phone?.isValid() ? phone.number : null;
}

/** E.164 → "+94 77 123 4567" for display. */
export const formatPhone = (e164: string) => parsePhoneNumberFromString(e164)?.formatInternational() ?? e164;
