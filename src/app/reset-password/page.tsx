import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, AuthCard, Field } from "@/components/action-form";
import { requestPasswordReset, resetPassword } from "../login/actions";

// Neon Auth's email link lands here as ?token=… (or ?error=INVALID_TOKEN).
async function ResetForm({ searchParams }: { searchParams: PageProps<"/reset-password">["searchParams"] }) {
  const { token, error } = await searchParams;
  if (typeof token === "string")
    return (
      <ActionForm action={resetPassword} submit="Set new password">
        <input type="hidden" name="token" value={token} />
        <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={8} required />
        <Field label="Confirm new password" name="confirmPassword" type="password" autoComplete="new-password" minLength={8} required />
      </ActionForm>
    );
  return (
    <>
      {error && <p role="alert" className="mb-4 text-sm text-destructive">That link is invalid or has expired. Request a new one.</p>}
      <ActionForm action={requestPasswordReset} submit="Send reset link" sentMessage="If that email has an account, a reset link is on its way.">
        <Field label="Email" name="email" type="email" autoComplete="email" required />
      </ActionForm>
    </>
  );
}

export default function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  return (
    <AuthCard title="Reset password">
      <Suspense>
        <ResetForm searchParams={searchParams} />
      </Suspense>
      <Link href="/login" className="mt-4 block text-sm text-muted-foreground underline">Back to sign in</Link>
    </AuthCard>
  );
}
