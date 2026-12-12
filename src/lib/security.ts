// 2FA codes (1.03), PIN hashes (1.80), signed cookies and app-encrypted secrets (1.81).
// Only node:crypto: `node --test` loads this file directly.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const key = () => {
  const k = process.env.DATA_KEY;
  if (!k || k.length < 32) throw new Error("DATA_KEY must be set (32+ characters).");
  return createHash("sha256").update(k).digest();
};

/** AES-256-GCM with DATA_KEY: "iv.tag.ciphertext" in base64url. */
export function sealSecret(plain: string) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64url")).join(".");
}

export function openSecret(sealed: string) {
  const [iv, tag, data] = sealed.split(".").map((s) => Buffer.from(s, "base64url"));
  const d = createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString("utf8");
}

/** HMAC of `value` with DATA_KEY, for cookies that must not be forged (2FA passed, PIN switch). */
export const sign = (value: string) => `${value}.${createHmac("sha256", key()).update(value).digest("base64url")}`;

/** The value of a sign()ed string, or null if it was tampered with. */
export function unsign(signed: string | undefined) {
  if (!signed) return null;
  const value = signed.slice(0, signed.lastIndexOf("."));
  const a = Buffer.from(sign(value)), b = Buffer.from(signed);
  return a.length === b.length && timingSafeEqual(a, b) ? value : null;
}

// ============ TOTP (RFC 6238: SHA-1, 30 s, 6 digits; what authenticator apps use) ============
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32(bytes: Uint8Array) {
  let bits = "", out = "";
  for (const b of bytes) bits += b.toString(2).padStart(8, "0");
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)];
  return out;
}

function unbase32(s: string) {
  const bits = [...s.replace(/[\s=]/g, "").toUpperCase()].map((c) => B32.indexOf(c).toString(2).padStart(5, "0")).join("");
  return Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
}

export const newTotpSecret = () => base32(randomBytes(20));
export const totpStep = (ms = Date.now()) => Math.floor(ms / 30_000);

export function totp(secret: string, step: number) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", unbase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** The step a code matches (now, or one step either side for clock drift), if later than `lastStep`; else null. */
export function verifyTotp(secret: string, code: string, lastStep: number, ms = Date.now()) {
  const c = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return null;
  const now = totpStep(ms);
  for (const step of [now - 1, now, now + 1]) if (step > lastStep && totp(secret, step) === c) return step;
  return null;
}

export const otpauthUri = (secret: string, account: string, issuer: string) =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`;

// ============ PINs ============
export const PIN = /^\d{4,6}$/;

export function hashPin(pin: string) {
  const salt = randomBytes(16);
  return `${salt.toString("base64url")}.${scryptSync(pin, salt, 32).toString("base64url")}`;
}

export function checkPin(pin: string, stored: string) {
  const [salt, hash] = stored.split(".");
  const a = scryptSync(pin, Buffer.from(salt, "base64url"), 32), b = Buffer.from(hash, "base64url");
  return a.length === b.length && timingSafeEqual(a, b);
}

// ============ 2FA Recovery Codes ============
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // unambiguous chars (no 0/O/1/I)

export function generateRecoveryCodes(count = 8) {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = randomBytes(8);
    let raw = "";
    for (let j = 0; j < 8; j++) raw += RECOVERY_ALPHABET[bytes[j] % RECOVERY_ALPHABET.length];
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

export const normalizeRecoveryCode = (code: string) => code.replace(/[\s-]/g, "").toUpperCase();

export const hashRecoveryCode = (code: string) =>
  createHash("sha256").update(normalizeRecoveryCode(code)).digest("hex");
