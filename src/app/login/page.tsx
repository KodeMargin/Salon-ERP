import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, AuthCard, Field } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { signIn, signOut } from "./actions";

async function Notice({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { error, reset } = await searchParams;
  if (reset) return <p role="status" className="mb-4 text-sm">Password updated. Sign in with your new password.</p>;
  if (error === "no-salon")
    return (
      <div role="alert" className="mb-4 grid gap-2 text-sm">
        <p>Your account isn&apos;t linked to a salon yet. Use the invite link from your email, or sign in with another account.</p>
        <form action={signOut}><Button type="submit" variant="outline" size="sm">Sign out</Button></form>
      </div>
    );
  return null;
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <AuthCard title="Sign in">
      <Suspense>
        <Notice searchParams={searchParams} />
      </Suspense>
      <ActionForm action={signIn} submit="Sign in">
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required />
      </ActionForm>
      <Link href="/reset-password" className="mt-4 block text-sm text-muted-foreground underline">
        Forgot your password?
      </Link>
    </AuthCard>
  );
}
