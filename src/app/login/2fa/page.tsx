import { redirect } from "next/navigation";
import { Suspense } from "react";
import { renderSVG } from "uqr";
import { ActionForm, AuthCard, Field } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { getPlatformSettings } from "@/lib/admin";
import { currentUser, mfaStatus } from "@/lib/auth/server";
import { otpauthUri } from "@/lib/security";
import { signOut } from "../actions";
import { setupSecret, verifyTwoFactor } from "./actions";

/** 1.03: enter the authenticator code, or set the authenticator up first (required for owners and platform admins). */
async function TwoFactor() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const [{ enrolled, required }, settings] = await Promise.all([mfaStatus(user.id), getPlatformSettings()]);
  const secret = enrolled ? null : await setupSecret(user.id);
  const code = <Field label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus />;

  return (
    <AuthCard
      title={enrolled ? "Enter your code" : "Set up two-factor"}
      description={enrolled
        ? "Open your authenticator app and enter the code it shows for this account."
        : `${required ? "Owners and admins sign in with a code from their phone as well as their password. " : ""}Scan this with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…), then enter the code it shows.`}
    >
      {secret && (
        <div className="mb-4 grid justify-items-center gap-2">
          {/* uqr's SVG: our own markup from the otpauth URI, no user input */}
          <div className="size-48 rounded-lg bg-white p-2" dangerouslySetInnerHTML={{ __html: renderSVG(otpauthUri(secret, user.email, settings.platform_name)) }} />
          <p className="text-center text-xs text-muted-foreground">
            Can&apos;t scan? Enter this key: <span className="font-mono break-all text-foreground">{secret.match(/.{1,4}/g)!.join(" ")}</span>
          </p>
        </div>
      )}
      <ActionForm action={verifyTwoFactor} submit={enrolled ? "Continue" : "Turn on two-factor"}>{code}</ActionForm>
      <p className="mt-4 text-xs text-muted-foreground">
        Lost your phone? Ask {settings.support_email ? <a className="underline" href={`mailto:${settings.support_email}`}>support</a> : "support"} to reset two-factor for your account.
      </p>
      <form action={signOut} className="mt-2"><Button type="submit" variant="ghost" size="sm">Sign out</Button></form>
    </AuthCard>
  );
}

export default function TwoFactorPage() {
  return <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Loading…</p>}><TwoFactor /></Suspense>;
}
