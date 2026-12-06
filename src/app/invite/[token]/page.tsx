import { connection } from "next/server";
import { Suspense } from "react";
import { ActionForm, AuthCard, Field } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { currentUser } from "@/lib/auth/server";
import { signOut } from "@/app/login/actions";
import { acceptInvite, joinWithPassword } from "./actions";
import { findInvite } from "./find-invite";

async function Invite({ params }: { params: PageProps<"/invite/[token]">["params"] }) {
  await connection(); // DB read below must not prerender
  const { token } = await params;
  const invite = await findInvite(token);
  if (!invite) return <p role="alert">This invite link is invalid, expired or already used. Ask the salon for a new one.</p>;

  const user = await currentUser();
  const title = <p className="mb-4 text-sm">You&apos;ve been invited to join <strong>{invite.tenant_name}</strong> as {invite.is_owner ? "the owner" : invite.role}.</p>;

  if (user && user.email.toLowerCase() !== invite.email.toLowerCase())
    return (
      <div className="grid gap-3 text-sm">
        {title}
        <p>You&apos;re signed in as {user.email}, but this invite is for {invite.email}.</p>
        <form action={signOut}><Button type="submit" variant="outline">Sign out</Button></form>
      </div>
    );

  if (user)
    return (
      <>
        {title}
        <ActionForm action={acceptInvite.bind(null, token)} submit={`Join ${invite.tenant_name}`}>{null}</ActionForm>
      </>
    );

  return (
    <>
      {title}
      <ActionForm action={joinWithPassword.bind(null, token)} submit="Create account and join">
        <Field label="Email" name="email" type="email" defaultValue={invite.email} disabled />
        <Field label="Your name" name="name" autoComplete="name" defaultValue={invite.staff_name ?? ""} required />
        <Field label="Password" name="password" type="password" autoComplete="new-password" minLength={8} required />
        <p className="text-xs text-muted-foreground">Already have an account with this email? Enter its password.</p>
      </ActionForm>
    </>
  );
}

export default function InvitePage({ params }: PageProps<"/invite/[token]">) {
  return (
    <AuthCard title="Join your salon">
      <Suspense>
        <Invite params={params} />
      </Suspense>
    </AuthCard>
  );
}
