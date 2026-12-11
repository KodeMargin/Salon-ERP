import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy notice · Aura Salon",
  description: "How Aura Salon (by KodeMargin) collects, stores, encrypts and protects salon and client information.",
};

const STORED_DATA = [
  {
    what: "Your account",
    details:
      "Name, email address, password (stored only in protected, hashed form), optional two-factor authentication secret (encrypted), optional shared-device PIN (hashed), and technical sign-in records.",
  },
  {
    what: "Your salon workspace",
    details:
      "Salon name, web address, description, contact details, physical address, logo and site photos, opening hours, time zone, currency, cancellation rules, booking terms and email templates.",
  },
  {
    what: "Team and staff",
    details:
      "Staff profiles (name, bio, experience, photo, assigned services, working hours and time off), member roles and permissions; for invitations, the invited email address, role, expiry date and hashed invite token.",
  },
  {
    what: "Customers (clients)",
    details:
      "Name, phone number, email address, birthday, gender, how they found the salon, preferred stylist, drink preference, tags, photo, marketing opt-ins and explicit data-storage consent timestamp. Allergies, sensitivities and client notes are encrypted at rest.",
  },
  {
    what: "Appointments and formulas",
    details:
      "Booked services, dates, times, assigned stylist, appointment status, booking notes, hashed self-service manage tokens, and per-visit colour or treatment formulas (product, ratio, developer, processing time and encrypted notes).",
  },
  {
    what: "Sales, stock and cash drawer",
    details:
      "Invoices, service and retail line items, amounts, payment methods (cash, card, bank transfer, gift card or other - recorded as totals only, never card numbers), refunds, retail and professional stock levels, commissions, tips and cash drawer totals.",
  },
  {
    what: "Messages and audit log",
    details:
      "Delivery records for emails sent through Aura (recipient, template and delivery status) and an activity log of key salon actions (such as price changes, customer updates, exports or erasures). Encrypted customer fields appear only as “(encrypted)” in the audit log, never in plain text.",
  },
];

const PROVIDERS = [
  {
    provider: "Neon",
    purpose: "PostgreSQL database (including encrypted client fields), user authentication and object storage for salon and customer photos",
    location: "Asia Pacific (Singapore) and provider infrastructure regions",
  },
  {
    provider: "Vercel",
    purpose: "Running the web application and keeping short-lived technical request logs",
    location: "Global edge and serverless regions",
  },
  {
    provider: "Resend",
    purpose: "Sending transactional emails (booking confirmations, reminders, staff invitations, receipts and private details links); receives the recipient email address and email content",
    location: "United States and provider regions",
  },
];

const RETENTION = [
  {
    info: "Salon workspace and client records",
    kept: "Until the salon deletes or erases them, or the salon workspace is closed",
  },
  {
    info: "Erased customer profiles",
    kept: "Personal data, photos, encrypted notes/allergies, formulas, consents, tokens and message recipients are cleared immediately; visit counts and totals remain anonymised as “Deleted customer” for accounting history",
  },
  {
    info: "Private client details links",
    kept: "Single-use (cleared on submission) and expire automatically after 30 days; only a SHA-256 hash is ever stored",
  },
  {
    info: "In-app notifications",
    kept: "Automatically deleted after 90 days",
  },
  {
    info: "Database backups and provider logs",
    kept: "Expire automatically within Neon and Vercel’s standard restore and log retention windows",
  },
];

export default function PrivacyPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[#f5f1ef] text-[#140f10]">
      {/* Quiet top bar */}
      <header className="sticky top-0 z-30 border-b border-[#140f10]/8 bg-[#f5f1ef]/90 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-6">
          <Link href="/" className="flex items-center gap-2.5 text-[17px] font-medium tracking-[-0.015em] text-[#140f10]">
            <span className="size-2 rounded-full bg-[#6b1f2e]" aria-hidden="true" />
            Aura Salon
          </Link>
          <div className="flex items-center gap-5 text-sm">
            <Link href="/login" className="text-[#52494b] transition-colors duration-150 hover:text-[#140f10]">
              Sign in
            </Link>
            <Link
              href="/signup"
              className="inline-flex h-9 items-center rounded-lg bg-[#6b1f2e] px-4 font-medium text-[#fbf6f5] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] transition-colors duration-150 hover:bg-[#591926]"
            >
              Start free trial
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-5 py-12 text-sm leading-relaxed text-[#52494b] sm:px-6 sm:py-16">
        <h1 className="font-heading text-3xl font-medium tracking-[-0.02em] text-[#140f10] sm:text-4xl">
          Privacy notice
        </h1>
        <p className="text-xs text-[#786d70]">
          <strong className="font-medium text-[#140f10]">Effective date:</strong> 11 December 2026
        </p>

        <h2 className="pt-4 font-heading text-lg font-medium tracking-[-0.01em] text-[#140f10]">
          1. Who we are
        </h2>
        <p>
          Aura Salon is an online booking and salon management service run by{" "}
          <strong className="font-medium text-[#140f10]">KodeMargin</strong> (&ldquo;we&rdquo;). If you have privacy questions or
          requests about Aura Salon, contact your salon directly (its contact details appear in your booking confirmation) or reach
          KodeMargin through the support contact listed in the app.
        </p>

        <h2 className="pt-4 font-heading text-lg font-medium tracking-[-0.01em] text-[#140f10]">
          2. Two kinds of information
        </h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong className="font-medium text-[#140f10]">Salon accounts and use of the service.</strong> We decide why and how
            this information is used to operate, secure and support Aura Salon.
          </li>
          <li>
            <strong className="font-medium text-[#140f10]">Records a salon keeps about its business and clients</strong>,
            including bookings, client profiles, colour formulas, allergies, sensitivities and sales. The salon decides what to
            collect and why (the salon is the data controller). We process these records only to provide Aura Salon to that salon.
            Each salon is responsible for having a lawful basis to collect its clients&apos; details and for informing them how
            those details are used.
          </li>
        </ul>

        <h2 className="pt-4 font-heading text-lg font-medium tracking-[-0.01em] text-[#140f10]">
          3. What we store
        </h2>
        <div className="overflow-x-auto rounded-xl border border-[#140f10]/10 bg-white" tabIndex={0}>
          <table className="w-full text-left">
            <thead className="bg-[#f5f1ef]/80 text-[#140f10]">
              <tr>
                <th scope="col" className="w-40 p-3 font-medium">What</th>
                <th scope="col" className="p-3 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#140f10]/8">
              {STORED_DATA.map((row) => (
                <tr key={row.what}>
                  <td className="p-3 align-top font-medium text-[#140f10]">{row.what}</td>
                  <td className="p-3 align-top">{row.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          We do not ask for national identity numbers, bank account numbers or payment card numbers, and you should not enter them.
          Aura records payment totals at the till and does not process card payments directly.
        </p>

        <h2 className="pt-4 font-heading text-lg font-medium tracking-[-0.01em] text-[#140f10]">
          4. Why we use it
        </h2>
        <p>
          To create and secure salon accounts; to let clients book, confirm, reschedule or cancel appointments online; to send
          booking confirmations, reminders, receipts and private client details links; to store client profiles, encrypted
          allergies/sensitivities and colour formulas; to calculate sales, stock, commissions and reports; to find and fix faults;
          to answer requests; and to meet legal duties.
        </p>
        <p>
          <strong className="font-medium text-[#140f10]">Legal basis:</strong> we process information to provide the service
          requested, based on explicit client consent where collected (such as on the private client details form and marketing
          opt-ins), for our legitimate interest in security and fault-finding, and where the law requires it.
        </p>
        <p>
          We do not sell your information, use it for advertising, or send marketing messages to a salon&apos;s clients on our own
          behalf. Salon and client records are not sent to any AI service.
        </p>

        <h2 className="pt-4 font-heading text-lg font-medium tracking-[-0.01em] text-[#140f10]">
          5. Who can see it
        </h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong className="font-medium text-[#140f10]">Your salon&apos;s team.</strong> Access is governed by role-based
            permissions and database row-level security. Stylists only see the clients and bookings their role permits; exporting,
            erasing personal data and managing settings are restricted to owners and permitted managers.
          </li>
          <li>
            <strong className="font-medium text-[#140f10]">Us (KodeMargin).</strong> Platform operators can technically access
            stored data only to operate, secure, back up or repair the service, to answer a support request, or where the law
            requires it.
          </li>
          <li>
            <strong className="font-medium text-[#140f10]">Service providers</strong> that process information for us (listed
            below).
          </li>
          <li>
            <strong className="font-medium text-[#140f10]">Authorities</strong>, where the law requires it.
          </li>
        </ul>
        <p>Other salons using Aura cannot see your workspace or your clients.</p>

        <h2 className="pt-4 font-heading text-lg font-medium tracking-[-0.01em] text-[#140f10]">
          6. Service providers and where data goes
        </h2>
        <div className="overflow-x-auto rounded-xl border border-[#140f10]/10 bg-white" tabIndex={0}>
          <table className="w-full text-left">
            <thead className="bg-[#f5f1ef]/80 text-[#140f10]">
              <tr>
                <th scope="col" className="p-3 font-medium">Provider</th>
                <th scope="col" className="p-3 font-medium">What for</th>
                <th scope="col" className="p-3 font-medium">Where</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#140f10]/8">
              {PROVIDERS.map((row) => (
                <tr key={row.provider}>
                  <td className="p-3 align-top font-medium text-[#140f10]">{row.provider}</td>
                  <td className="p-3 align-top">{row.purpose}</td>
                  <td className="p-3 align-top">{row.location}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Your information may therefore be processed <strong className="font-medium text-[#140f10]">outside your country</strong>{" "}
          under those providers&apos; standard data-protection terms.
        </p>

        <h2 className="pt-4 font-heading text-lg font-medium tracking-[-0.01em] text-[#140f10]">
          7. Cookies and tracking
        </h2>
        <p>
          We use essential cookies only to keep signed-in salon staff and platform administrators logged in, remember two-factor
          verification, and support optional shared-device PIN switching.
        </p>
        <p>
          We do not set advertising cookies, tracking pixels or third-party analytics cookies on public booking pages or private
          client details links. Clients do not need an account to book an appointment or submit their details.
        </p>

        <h2 className="pt-4 font-heading text-lg font-medium tracking-[-0.01em] text-[#140f10]">
          8. How long we keep it
        </h2>
        <div className="overflow-x-auto rounded-xl border border-[#140f10]/10 bg-white" tabIndex={0}>
          <table className="w-full text-left">
            <thead className="bg-[#f5f1ef]/80 text-[#140f10]">
              <tr>
                <th scope="col" className="w-44 p-3 font-medium">Information</th>
                <th scope="col" className="p-3 font-medium">Kept until</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#140f10]/8">
              {RETENTION.map((row) => (
                <tr key={row.info}>
                  <td className="p-3 align-top font-medium text-[#140f10]">{row.info}</td>
                  <td className="p-3 align-top">{row.kept}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          If we ever <strong className="font-medium text-[#140f10]">close the service</strong>, we will give salons at least{" "}
          <strong className="font-medium text-[#140f10]">30 days</strong> to export their records before deleting them.
        </p>

        <h2 className="pt-4 font-heading text-lg font-medium tracking-[-0.01em] text-[#140f10]">
          9. Your choices and rights
        </h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong className="font-medium text-[#140f10]">Correct</strong> client and workspace details in the app, or ask the
            salon for a fresh private details link.
          </li>
          <li>
            <strong className="font-medium text-[#140f10]">Export</strong> (owners and permitted roles): download customers,
            reports and salon data as CSV or archive files.
          </li>
          <li>
            <strong className="font-medium text-[#140f10]">Delete or erase</strong> a customer&apos;s personal data directly in
            the app (GDPR erasure), cancel an upcoming booking via your confirmation link, or ask us to delete a workspace or
            account.
          </li>
          <li>
            <strong className="font-medium text-[#140f10]">Ask us</strong> for a copy of your personal information, a correction
            or deletion, to withdraw consent, to object to a use, or to raise a complaint. We reply within{" "}
            <strong className="font-medium text-[#140f10]">30 days</strong>.
          </li>
        </ul>
        <p>
          If you are a <strong className="font-medium text-[#140f10]">customer of a salon</strong> that uses Aura, contact that
          salon first. We will help the salon respond.
        </p>
        <p>
          You may also lodge a complaint with your local data protection authority (including the Data Protection Authority of Sri
          Lanka, where applicable).
        </p>

        <h2 className="pt-4 font-heading text-lg font-medium tracking-[-0.01em] text-[#140f10]">
          10. Security
        </h2>
        <p>
          Connections are encrypted in transit (HTTPS/TLS). Each salon&apos;s records are isolated by database row-level security.
          Sensitive client fields (allergies, sensitivities, client notes and formula notes) are encrypted at rest before storage,
          and passwords, PINs, staff invitations, booking manage links and private client details links are stored only in hashed
          form. Two-factor authentication (TOTP) is supported for staff and required for salon owners.
        </p>
        <p>
          No service can promise complete security. If a security breach affects your information, we will tell affected salons{" "}
          <strong className="font-medium text-[#140f10]">within 72 hours</strong> of confirming it and notify authorities where
          required.
        </p>

        <h2 className="pt-4 font-heading text-lg font-medium tracking-[-0.01em] text-[#140f10]">
          11. Children
        </h2>
        <p>
          Aura Salon is built for people running a business and is not intended for anyone under{" "}
          <strong className="font-medium text-[#140f10]">18</strong> to create a salon account.
        </p>

        <h2 className="pt-4 font-heading text-lg font-medium tracking-[-0.01em] text-[#140f10]">
          12. Changes and credits
        </h2>
        <p>
          We will notify salons of important changes to this notice before they take effect, by email or in the app. The effective
          date at the top always shows the latest version.
        </p>
        <p className="text-xs text-[#786d70]">Flag emoji by Twemoji (Twitter, Inc.), CC-BY 4.0.</p>
      </main>

      {/* Quiet footer */}
      <footer className="border-t border-[#140f10]/8 bg-[#f5f1ef]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm text-[#52494b]">
          <div className="flex items-center gap-2.5 text-[#140f10]">
            <span className="size-2 rounded-full bg-[#6b1f2e]" aria-hidden="true" />
            <span className="font-medium">Aura Salon</span>
            <span className="text-[#786d70]">· by KodeMargin</span>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <Link href="/login" className="transition-colors duration-150 hover:text-[#140f10]">Sign in</Link>
            <Link href="/signup" className="transition-colors duration-150 hover:text-[#140f10]">Start free trial</Link>
            <Link href="/privacy" className="font-medium text-[#140f10]">Privacy</Link>
            <Link href="/terms" className="transition-colors duration-150 hover:text-[#140f10]">Terms</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
