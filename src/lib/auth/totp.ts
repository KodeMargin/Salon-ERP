// 1.03 two-factor storage. Not "use server": these take any user id, so they must never become callable actions,
// and the 2FA page calls setupSecret() while rendering, which React forbids for Server Functions (error #441).
import { mfaStatus } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { generateRecoveryCodes, hashRecoveryCode, newTotpSecret, normalizeRecoveryCode, openSecret, sealSecret, verifyTotp } from "@/lib/security";

/** Owners and platform admins keep 2FA while the platform requires it. */
export async function mustUseTwoFactor(user: { id: string; role?: string | null }) {
  if (!(await mfaStatus(user.id)).required) return false;
  if (user.role === "admin") return true;
  const { rows: [r] } = await pool.query(
    `select exists (select 1 from tenant_members m join roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
                     where m.user_id = $1 and r.is_owner) owner`, [user.id]);
  return r.owner as boolean;
}

/** The user's secret for setting up: the unconfirmed one already shown, else a new one. Null once 2FA is on. */
export async function setupSecret(userId: string) {
  const { rows: [r] } = await pool.query("select secret, enabled_at from user_totp where user_id = $1", [userId]);
  if (r?.enabled_at) return null;
  if (r) return openSecret(r.secret);
  const secret = newTotpSecret();
  await pool.query("insert into user_totp (user_id, secret) values ($1, $2) on conflict (user_id) do nothing", [userId, sealSecret(secret)]);
  return openSecret((await pool.query("select secret from user_totp where user_id = $1", [userId])).rows[0].secret);
}

/** Generates 8 fresh one-time recovery codes, stores their SHA-256 hashes, and returns the plaintext codes once. */
export async function regenerateRecoveryCodes(userId: string) {
  const codes = generateRecoveryCodes(8);
  const hashes = codes.map(hashRecoveryCode);
  await pool.query("update user_totp set recovery_codes = $2 where user_id = $1", [userId, hashes]);
  return codes;
}

export async function recoveryCodeCount(userId: string) {
  const { rows: [r] } = await pool.query(
    "select coalesce(array_length(recovery_codes, 1), 0)::int count from user_totp where user_id = $1 and enabled_at is not null", [userId]);
  return (r?.count as number | undefined) ?? 0;
}

/**
 * Checks a TOTP code (or, once enrolled, a one-time recovery code) against the user's record:
 * each code works once, and 5 wrong ones in a row lock it for 15 minutes.
 * The first right TOTP code turns 2FA on.
 */
export async function checkCode(userId: string, code: string): Promise<string | null> {
  const { rows: [r] } = await pool.query(
    "select secret, last_step, enabled_at, recovery_codes, locked_until > now() locked from user_totp where user_id = $1", [userId]);
  if (!r) return "Set up two-factor first.";
  if (r.locked) return "Too many wrong codes. Try again in 15 minutes.";
  const step = verifyTotp(openSecret(r.secret), code, Number(r.last_step));
  // The step only moves forward: a code raced from two tabs passes once.
  const { rowCount } = step === null
    ? { rowCount: 0 }
    : await pool.query(
      "update user_totp set last_step = $2, failed = 0, locked_until = null, enabled_at = coalesce(enabled_at, now()) where user_id = $1 and last_step < $2",
      [userId, step]);
  if (rowCount) return null;

  // Once enrolled, also accept a valid one-time recovery code (XXXX-XXXX).
  if (r.enabled_at && normalizeRecoveryCode(code).length === 8) {
    const hash = hashRecoveryCode(code);
    const { rowCount: used } = await pool.query(
      `update user_totp set recovery_codes = array_remove(recovery_codes, $2), failed = 0, locked_until = null
        where user_id = $1 and $2 = any(recovery_codes)`, [userId, hash]);
    if (used) return null;
  }

  await pool.query(
    `update user_totp set failed = failed + 1, locked_until = case when failed + 1 >= 5 then now() + interval '15 minutes' end
      where user_id = $1`, [userId]);
  return "That code isn't right. Check the time on your phone and try the newest code.";
}
