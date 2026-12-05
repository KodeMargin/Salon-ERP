import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, AuthCard, Field } from "@/components/action-form";
import { getPlatformSettings } from "@/lib/admin";
import { SignupExtras } from "./extras";
import { signUp } from "./actions";

async function Form() {
  const s = await getPlatformSettings();
  if (!s.signup_open) return <p className="text-sm">Sign-up is closed right now.{s.support_email && <> Email <a className="underline" href={`mailto:${s.support_email}`}>{s.support_email}</a> to open a salon.</>}</p>;
  return (
    <ActionForm action={signUp} submit={`Start ${s.trial_days}-day free trial`}>
      <Field label="Your name" name="name" autoComplete="name" required maxLength={100} />
      <Field label="Email" name="email" type="email" autoComplete="email" required />
      <Field label="Password (8+ characters)" name="password" type="password" autoComplete="new-password" minLength={8} required />
      <SignupExtras />
    </ActionForm>
  );
}

/** 1.02: self-signup. The salon is set up next, in /app/setup. */
export default function SignupPage() {
  return (
    <AuthCard title="Start your salon" description="Online booking, calendar, checkout and clients in one place.">
      <Suspense><Form /></Suspense>
      <Link href="/login" className="mt-4 block text-sm text-muted-foreground underline">Already have an account? Sign in</Link>
    </AuthCard>
  );
}
