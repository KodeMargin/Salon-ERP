import assert from "node:assert/strict";
import { test } from "node:test";

process.env.DATA_KEY ??= "test-key-test-key-test-key-test-key";
const s = await import("./security.ts");

test("TOTP matches the RFC 6238 SHA-1 vectors", () => {
  // RFC secret "12345678901234567890"; the RFC's 8-digit codes end in these 6 digits.
  const secret = s.base32(Buffer.from("12345678901234567890"));
  assert.equal(s.totp(secret, s.totpStep(59_000)), "287082");
  assert.equal(s.totp(secret, s.totpStep(1111111109_000)), "081804");
  assert.equal(s.totp(secret, s.totpStep(2000000000_000)), "279037");
});

test("a code works once and only near its time", () => {
  const secret = s.newTotpSecret(), t = 1_700_000_000_000, step = s.totpStep(t);
  const code = s.totp(secret, step);
  assert.equal(s.verifyTotp(secret, code, 0, t), step);
  assert.equal(s.verifyTotp(secret, code, step, t), null); // already used
  assert.equal(s.verifyTotp(secret, code, 0, t + 30_000), step); // one step late is fine
  assert.equal(s.verifyTotp(secret, code, 0, t + 90_000), null);
  assert.equal(s.verifyTotp(secret, "12345", 0, t), null);
});

test("secrets, signatures and PINs round-trip and reject tampering", () => {
  assert.equal(s.openSecret(s.sealSecret("JBSWY3DP")), "JBSWY3DP");
  // The first character (of the IV) carries all 6 of its bits; the last one may not, so changing it can change nothing.
  assert.throws(() => s.openSecret(s.sealSecret("x").replace(/^./, (c) => (c === "A" ? "B" : "A"))));
  const signed = s.sign("session-1");
  assert.equal(s.unsign(signed), "session-1");
  assert.equal(s.unsign(signed.replace("session-1", "session-2")), null);
  assert.equal(s.unsign(undefined), null);
  const h = s.hashPin("1234");
  assert.ok(s.checkPin("1234", h));
  assert.ok(!s.checkPin("1235", h));
  assert.ok(s.PIN.test("123456") && !s.PIN.test("123") && !s.PIN.test("12a4"));
});

test("2FA recovery codes generate unique formatted codes and normalize consistently", () => {
  const codes = s.generateRecoveryCodes(8);
  assert.equal(codes.length, 8);
  assert.equal(new Set(codes).size, 8);
  for (const c of codes) {
    assert.match(c, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.equal(s.hashRecoveryCode(c), s.hashRecoveryCode(c.toLowerCase().replace("-", " ")));
  }
});
