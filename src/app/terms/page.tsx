import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Terms · Aura Salon" };

export default function TermsPage() {
  return (
    <main className="mx-auto grid max-w-2xl gap-4 p-6 text-sm leading-relaxed">
      <h1 className="font-heading text-4xl">Terms of use</h1>
      <p className="text-muted-foreground">Last updated 3 December 2026</p>
      <h2 className="font-heading text-2xl">Customers</h2>
      <p>
        Aura passes your booking to the salon. The appointment, its price and any cancellation rules are between you and the salon.
        Prices shown are set by the salon; you pay at the salon. Please give correct contact details and cancel through your
        manage link if you can&apos;t come. Automated or abusive bookings are blocked.
      </p>
      <h2 className="font-heading text-2xl">Salons</h2>
      <p>
        Salons use Aura under their agreement with KodeMargin. A salon is responsible for the accuracy of its services, prices and
        hours, and for handling its customers&apos; data lawfully, including requests to see or delete it.
      </p>
      <h2 className="font-heading text-2xl">Availability</h2>
      <p>
        We aim to keep Aura running at all times but can&apos;t promise it will never be interrupted. To the extent the law allows,
        KodeMargin isn&apos;t liable for missed or double appointments, lost business or indirect loss.
      </p>
      <h2 className="font-heading text-2xl">Changes</h2>
      <p>We may update these terms; the date above shows the latest version.</p>
      <p><Link href="/privacy" className="underline">Privacy policy</Link></p>
    </main>
  );
}
