import Link from "next/link";
import { ActionForm, Field } from "@/components/action-form";
import { PageHeader, Panel, Tag } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { changePassword, generateBackupCodes, removePin, revokeOtherSessions, revokeSession, savePin, turnOffTwoFactor } from "@/lib/auth/account-actions";
import { mustUseTwoFactor, recoveryCodeCount } from "@/lib/auth/totp";
import { auth, currentUser, mfaStatus, sessionId } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { formatDate } from "@/lib/format";

/** "Chrome on macOS" from a user agent; good enough to tell your own devices apart. */
function device(ua: string | null | undefined) {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

type Session = { id: string; token: string; userAgent?: string | null; ipAddress?: string | null; createdAt: string | Date; updatedAt: string | Date };

/** 1.79 active sessions, 1.03 two-factor and, in a salon with PIN switching on, 1.80 the login's PIN. */
export async function AccountPage({ pin }: { pin?: { tenantId: string; userId: string } }) {
  const user = (await currentUser())!;
  const [{ data }, current, { enrolled }, must, backupLeft, pinRow] = await Promise.all([
    auth.listSessions(),
    sessionId(),
    mfaStatus(user.id),
    mustUseTwoFactor(user as { id: string; role?: string }),
    recoveryCodeCount(user.id),
    pin ? pool.query("select locked_until > now() locked from member_pins where tenant_id = $1 and user_id = $2", [pin.tenantId, pin.userId]) : null,
  ]);
  const sessions = ((data ?? []) as Session[]).toSorted((a, b) => +(b.id === current) - +(a.id === current) || +new Date(b.updatedAt) - +new Date(a.updatedAt));
  const hasPin = !!pinRow?.rows.length;

  return (
    <div className="grid gap-4">
      <Panel><PageHeader title="Account and security" description={`${user.name ? `${user.name} · ` : ""}${user.email}`} /></Panel>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel className="grid gap-3">
          <h2 className="flex items-center gap-2 text-lg font-medium">Two-factor sign-in <Tag tone={enrolled ? "tone-sage" : "tone-grey"}>{enrolled ? "On" : "Off"}</Tag></h2>
          <p className="text-sm text-muted-foreground">
            A code from an authenticator app on your phone, asked for once per device as well as your password.
            {must && " Owners and platform admins must keep it on."}
          </p>
          {!enrolled && <Link href="/login/2fa?next=/app/account" className={buttonVariants({ className: "w-fit" })}>Set up two-factor</Link>}
          {enrolled && (
            <div className="grid gap-2 border-t pt-3">
              <p className="text-sm text-muted-foreground">
                Backup codes: <strong className="text-foreground">{backupLeft}</strong> left. Generating new ones replaces any unused codes.
              </p>
              <ActionForm action={generateBackupCodes} submit={backupLeft ? "Regenerate backup codes" : "Generate backup codes"} variant="outline" allowUnchanged><></></ActionForm>
            </div>
          )}
          {enrolled && !must && (
            <ActionForm action={turnOffTwoFactor} submit="Turn off two-factor" variant="outline">
              <Field label="Current code from your app" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required />
            </ActionForm>
          )}
        </Panel>

        {pin && (
          <Panel className="grid gap-3">
            <h2 className="flex items-center gap-2 text-lg font-medium">Front-desk PIN <Tag tone={hasPin ? "tone-sage" : "tone-grey"}>{hasPin ? "Set" : "Not set"}</Tag></h2>
            <p className="text-sm text-muted-foreground">
              On the salon&apos;s shared tablet, tap your name and enter this PIN to work as yourself. 5 wrong tries lock it for 15 minutes.
              {pinRow?.rows[0]?.locked && " It's locked right now; saving a new PIN unlocks it."}
            </p>
            <ActionForm action={savePin} submit={hasPin ? "Change PIN" : "Set PIN"}>
              <Field label="PIN (4-6 digits)" name="pin" type="password" inputMode="numeric" pattern="[0-9]{4,6}" maxLength={6} autoComplete="new-password" required />
              <Field label="PIN again" name="pin2" type="password" inputMode="numeric" pattern="[0-9]{4,6}" maxLength={6} autoComplete="new-password" required />
            </ActionForm>
            {hasPin && <ActionForm action={removePin} submit="Remove PIN" variant="outline"><></></ActionForm>}
          </Panel>
        )}

        <Panel className="grid gap-3">
          <h2 className="text-lg font-medium">Password</h2>
          <p className="text-sm text-muted-foreground">Use at least 8 characters. Other signed-in devices stay signed in unless you sign them out below.</p>
          <ActionForm action={changePassword} submit="Update password">
            <Field label="Current password" name="currentPassword" type="password" autoComplete="current-password" required />
            <Field label="New password" name="newPassword" type="password" autoComplete="new-password" minLength={8} required />
            <Field label="Confirm new password" name="confirmPassword" type="password" autoComplete="new-password" minLength={8} required />
          </ActionForm>
        </Panel>

        <Panel className="grid gap-3 lg:col-span-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-lg font-medium">Where you&apos;re signed in</h2>
            {sessions.length > 1 && <ActionForm action={revokeOtherSessions} submit="Sign out everywhere else" variant="outline"><></></ActionForm>}
          </div>
          <ul className="grid gap-2 text-sm">
            {sessions.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2">
                <span className="font-medium">{device(s.userAgent)}</span>
                {s.id === current && <Tag tone="tone-sage">This device</Tag>}
                <span className="text-muted-foreground">{s.ipAddress ?? ""} · signed in {formatDate(new Date(s.createdAt).toISOString().slice(0, 10))}, last used {formatDate(new Date(s.updatedAt).toISOString().slice(0, 10))}</span>
                {s.id !== current && <span className="ml-auto"><ActionForm action={revokeSession.bind(null, s.id)} submit="Sign out" variant="outline"><></></ActionForm></span>}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
