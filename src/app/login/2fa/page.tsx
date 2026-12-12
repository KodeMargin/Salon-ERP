import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { renderSVG } from "uqr";
import { AuthCard } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { getPlatformSettings } from "@/lib/admin";
import { currentUser, mfaStatus } from "@/lib/auth/server";
import { mustUseTwoFactor, setupSecret } from "@/lib/auth/totp";
import { otpauthUri } from "@/lib/security";
import { signOut } from "../actions";
import { TwoFactorForm } from "./verify-form";

/** 1.03: enter the authenticator code (or a backup code), or set the authenticator up first. */
async function TwoFactor({ searchParams }: { searchParams: PageProps<"/login/2fa">["searchParams"] }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const sp = await searchParams;
  const fallback = (user as { role?: string }).role === "admin" ? "/admin" : "/app";
  const next = typeof sp.next === "string" && sp.next.startsWith("/") && !sp.next.startsWith("//") && !sp.next.startsWith("/login")
    ? sp.next
    : fallback;
  const [{ enrolled, required }, must, settings] = await Promise.all([
    mfaStatus(user.id),
    mustUseTwoFactor(user as { id: string; role?: string }),
    getPlatformSettings(),
  ]);
  const secret = enrolled ? null : await setupSecret(user.id);

  return (
    <AuthCard
      title={enrolled ? "Enter your code" : "Set up two-factor"}
      description={enrolled
        ? "Open your authenticator app and enter the 6-digit code, or enter one of your saved backup codes."
        : `${required && must ? "Owners and admins sign in with a code from their phone as well as their password. " : ""}Scan this with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…), then enter the code it shows.`}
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
      <TwoFactorForm enrolled={enrolled} next={next} />
      <p className="mt-4 text-xs text-muted-foreground">
        Lost your phone and backup codes? Ask {settings.support_email ? <a className="underline" href={`mailto:${settings.support_email}`}>support</a> : "support"} to reset two-factor for your account.
      </p>
      <div className="mt-2 flex items-center gap-3">
        {!enrolled && !must && <Link href={next} className="text-sm text-muted-foreground underline">Cancel</Link>}
        <form action={signOut}><Button type="submit" variant="ghost" size="sm">Sign out</Button></form>
      </div>
    </AuthCard>
  );
}

export default function TwoFactorPage({ searchParams }: PageProps<"/login/2fa">) {
  return <Suspense><TwoFactor searchParams={searchParams} /></Suspense>;
}
