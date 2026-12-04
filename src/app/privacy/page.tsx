import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy · Aura Salon" };

export default function PrivacyPage() {
  return (
    <main className="mx-auto grid max-w-2xl gap-4 p-6 text-sm leading-relaxed">
      <h1 className="font-heading text-4xl">Privacy policy</h1>
      <p className="text-muted-foreground">Last updated 3 December 2026</p>
      <p>
        Aura is an online booking service run by KodeMargin for independent salons. When you book with a salon on Aura, that salon
        decides how your booking data is used (it is the data controller). KodeMargin stores and processes the data on the salon&apos;s behalf.
      </p>
      <h2 className="font-heading text-2xl">What we collect</h2>
      <ul className="list-disc pl-5">
        <li>When you book: your name, email, phone number, an optional note, and the appointment details.</li>
        <li>For salon owners and staff: name, email and a password (stored hashed by our authentication provider).</li>
        <li>Basic technical logs (IP address, browser) to keep the service secure and stop spam.</li>
      </ul>
      <h2 className="font-heading text-2xl">How it is used</h2>
      <p>
        To make and manage your booking, to send you a confirmation, a reminder and messages about changes, and to let the salon see
        its appointments. We don&apos;t sell your data or use it for advertising. You need no account; we don&apos;t set tracking cookies
        on booking pages.
      </p>
      <h2 className="font-heading text-2xl">Who processes it</h2>
      <p>
        Hosting by Vercel, database and login by Neon, email delivery by Resend. Data may be processed outside your country under
        those providers&apos; standard data-protection terms.
      </p>
      <h2 className="font-heading text-2xl">How long we keep it</h2>
      <p>For as long as the salon uses Aura, or until the salon deletes it. Backups expire within the database&apos;s restore window.</p>
      <h2 className="font-heading text-2xl">Your rights</h2>
      <p>
        You can ask the salon to see, correct or delete your data; the salon can erase your personal details from its records at any time.
        You can also cancel or change a booking yourself with the link in your confirmation email. For anything else, contact the salon
        (its email is in your confirmation) or KodeMargin.
      </p>
      <h2 className="font-heading text-2xl">Credits</h2>
      <p>Flag emoji by Twemoji (Twitter, Inc.), CC-BY 4.0.</p>
      <p><Link href="/terms" className="underline">Terms of use</Link></p>
    </main>
  );
}
