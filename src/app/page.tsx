import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { DaySheet } from "./landing/day-sheet";
import { BookingPreview, ClientRecordPreview, FrontDeskPreview } from "./landing/previews";

export const metadata: Metadata = {
  title: "Aura Salon - The appointment book built for the salon floor",
  description:
    "Online booking, colour formulas, encrypted client records and front-desk checkout for independent hair and beauty salons.",
};

const OPENING_STEPS = [
  {
    index: "01",
    title: "Create your salon",
    body: "Set your salon name, web address, opening hours and cancellation window in a few minutes.",
  },
  {
    index: "02",
    title: "Add services and team",
    body: "Pick from a starter service menu or import your existing services, products, staff and clients by CSV.",
  },
  {
    index: "03",
    title: "Share your booking link",
    body: "Put your booking page on Instagram or embed it on your own site. Confirmations and reminders go out automatically.",
  },
];

export default function Home() {
  return (
    <div className="min-h-screen bg-[#f5f1ef] text-[#140f10]">
      {/* Quiet top bar */}
      <header className="sticky top-0 z-30 border-b border-[#140f10]/8 bg-[#f5f1ef]/90 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-6">
          <Link href="/" className="flex items-center gap-2.5 text-[17px] font-medium tracking-[-0.015em] text-[#140f10]">
            <span className="size-2 rounded-full bg-[#6b1f2e]" aria-hidden="true" />
            Aura Salon
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-8 text-sm text-[#52494b] md:flex">
            <a href="#booking" className="transition-colors duration-150 hover:text-[#140f10]">Booking</a>
            <a href="#clients" className="transition-colors duration-150 hover:text-[#140f10]">Clients &amp; formulas</a>
            <a href="#front-desk" className="transition-colors duration-150 hover:text-[#140f10]">Front desk</a>
          </nav>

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

      <main>
        {/* Scene hero: sunlit studio counter behind calm left-aligned typography, with the live day-sheet rising from below */}
        <section className="relative overflow-hidden border-b border-[#140f10]/8">
          {/* Background photograph - fades cleanly into #f5f1ef on the left and bottom */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[560px] sm:h-[640px] lg:h-[700px]" aria-hidden="true">
            <Image
              src="/landing/hero-salon.jpg"
              alt="Sunlit boutique hair salon interior with an arched brass styling mirror, cream linen styling chair, travertine shelf with shears and haircare bottles against a warm plaster wall"
              fill
              priority
              sizes="100vw"
              className="object-cover object-[72%_42%] sm:object-right"
            />
            {/* Calm plaster fade on the left for text legibility */}
            <div
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(90deg, #f5f1ef 0%, rgba(245,241,239,0.92) 34%, rgba(245,241,239,0.45) 58%, rgba(245,241,239,0.06) 100%)",
              }}
            />
            {/* Seamless fade into the page canvas at the bottom */}
            <div
              className="absolute inset-x-0 bottom-0 h-56"
              style={{
                background:
                  "linear-gradient(180deg, rgba(245,241,239,0) 0%, rgba(245,241,239,0.85) 68%, #f5f1ef 100%)",
              }}
            />
          </div>

          <div className="relative mx-auto max-w-6xl px-6 pt-16 pb-20 sm:pt-24 lg:pt-28 lg:pb-24">
            <div className="max-w-xl">
              <h1 className="text-[40px] leading-[1.05] font-normal tracking-[-0.025em] text-[#140f10] sm:text-[56px] lg:text-[64px]">
                The appointment book built for the salon floor
              </h1>
              <p className="mt-5 max-w-[34rem] text-[18px] leading-[1.55] text-[#52494b] sm:text-[19px]">
                Online booking, colour formulas, encrypted client records and front-desk checkout in one quiet workspace
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <Link
                  href="/signup"
                  className="inline-flex h-11 items-center gap-2 rounded-lg bg-[#6b1f2e] px-5 text-[15px] font-medium text-[#fbf6f5] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_1px_2px_rgba(20,15,16,0.2)] transition-colors duration-150 hover:bg-[#591926]"
                >
                  Start free trial
                  <ArrowRight className="size-4" strokeWidth={1.5} />
                </Link>
                <a
                  href="#day-sheet"
                  className="inline-flex h-11 items-center rounded-lg border border-[#140f10]/12 bg-white/80 px-5 text-[15px] text-[#140f10] backdrop-blur-xs transition-colors duration-150 hover:bg-white"
                >
                  Explore the day sheet
                </a>
              </div>
            </div>

            {/* Product view rising from the bottom of the hero */}
            <div id="day-sheet" className="mt-14 scroll-mt-24 sm:mt-20">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#52494b]">
                <span className="flex items-center gap-2">
                  <span className="font-mono tabular-nums text-[#786d70]">09:30 – 16:00</span>
                  <span>Select a slot to inspect the floor workflow, safety alert and colour formula</span>
                </span>
              </div>
              <DaySheet />
            </div>
          </div>
        </section>

        {/* Chapter 01 - Online booking & salon page */}
        <section id="booking" className="scroll-mt-20 border-b border-[#140f10]/8 py-20 lg:py-28">
          <div className="mx-auto max-w-6xl px-6">
            <div className="grid items-start gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
              <div className="grid gap-6">
                <div className="flex items-center gap-3 font-mono text-xs text-[#786d70] tabular-nums">
                  <span className="size-1.5 rounded-full bg-[#6b1f2e]" aria-hidden="true" />
                  <span>01</span>
                  <span className="h-px w-8 bg-[#140f10]/15" aria-hidden="true" />
                  <span>Online booking</span>
                </div>

                <h2 className="text-[32px] leading-[1.12] font-normal tracking-[-0.02em] text-[#140f10] sm:text-[38px]">
                  A booking page dressed in your salon&apos;s own name
                </h2>

                <p className="text-[15px] leading-[1.65] text-[#52494b]">
                  Every salon gets its own web page and embeddable booking flow with custom brand colours, service menu, stylist bios and real-time slot availability. Clients book without creating an account.
                </p>

                <dl className="divide-y divide-[#140f10]/8 border-y border-[#140f10]/8 text-sm">
                  <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-4 py-3.5">
                    <dt className="font-medium text-[#140f10]">Confirmations</dt>
                    <dd className="text-[#52494b]">Branded emails with an .ics calendar file and automated reminders</dd>
                  </div>
                  <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-4 py-3.5">
                    <dt className="font-medium text-[#140f10]">Self-service</dt>
                    <dd className="text-[#52494b]">Clients confirm, reschedule or cancel online until your cut-off window</dd>
                  </div>
                  <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-4 py-3.5">
                    <dt className="font-medium text-[#140f10]">No double-books</dt>
                    <dd className="text-[#52494b]">Staff hours, time off and service buffers are checked at the database level</dd>
                  </div>
                </dl>
              </div>

              <BookingPreview />
            </div>
          </div>
        </section>

        {/* Chapter 02 - Client cards, colour formulas & private details link */}
        <section id="clients" className="scroll-mt-20 border-b border-[#140f10]/8 py-20 lg:py-28">
          <div className="mx-auto max-w-6xl px-6">
            <div className="mb-12 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end lg:gap-12">
              <div className="grid gap-4">
                <div className="flex items-center gap-3 font-mono text-xs text-[#786d70] tabular-nums">
                  <span className="size-1.5 rounded-full bg-[#6b1f2e]" aria-hidden="true" />
                  <span>02</span>
                  <span className="h-px w-8 bg-[#140f10]/15" aria-hidden="true" />
                  <span>Client records</span>
                </div>
                <h2 className="text-[32px] leading-[1.12] font-normal tracking-[-0.02em] text-[#140f10] sm:text-[38px]">
                  Every formula, allergy and preference at the chair
                </h2>
              </div>
              <p className="text-[15px] leading-[1.65] text-[#52494b]">
                Keep exact colour mixes, developer volumes and processing times tied to each visit. Instead of typing profiles at reception, send a private one-time link so clients fill in their own details and consent on their phone.
              </p>
            </div>

            <ClientRecordPreview />
          </div>
        </section>

        {/* Chapter 03 - Front-desk checkout, inventory & team */}
        <section id="front-desk" className="scroll-mt-20 border-b border-[#140f10]/8 py-20 lg:py-28">
          <div className="mx-auto max-w-6xl px-6">
            <div className="mb-12 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end lg:gap-12">
              <div className="grid gap-4">
                <div className="flex items-center gap-3 font-mono text-xs text-[#786d70] tabular-nums">
                  <span className="size-1.5 rounded-full bg-[#6b1f2e]" aria-hidden="true" />
                  <span>03</span>
                  <span className="h-px w-8 bg-[#140f10]/15" aria-hidden="true" />
                  <span>Front desk &amp; POS</span>
                </div>
                <h2 className="text-[32px] leading-[1.12] font-normal tracking-[-0.02em] text-[#140f10] sm:text-[38px]">
                  From the chair to the till without switching apps
                </h2>
              </div>
              <p className="text-[15px] leading-[1.65] text-[#52494b]">
                Check out waiting appointments alongside retail products, take split card and cash payments, close the daily cash drawer and review occupancy, sales and commission reports from the same workspace.
              </p>
            </div>

            <FrontDeskPreview />
          </div>
        </section>

        {/* Opening ledger - 3 steps separated by hairline rules */}
        <section className="py-20 lg:py-24">
          <div className="mx-auto max-w-6xl px-6">
            <div className="mb-10 flex flex-wrap items-baseline justify-between gap-4">
              <h2 className="text-[28px] leading-[1.15] font-normal tracking-[-0.02em] text-[#140f10] sm:text-[34px]">
                Open your salon in one afternoon
              </h2>
              <span className="text-sm text-[#786d70]">No setup fee · Cancel any time</span>
            </div>

            <ol className="grid gap-8 border-t border-[#140f10]/10 pt-8 md:grid-cols-3 md:gap-10">
              {OPENING_STEPS.map((step) => (
                <li key={step.index} className="grid content-start gap-3">
                  <span className="font-mono text-xs text-[#6b1f2e] tabular-nums">{step.index}</span>
                  <h3 className="text-lg font-medium text-[#140f10]">{step.title}</h3>
                  <p className="text-sm leading-[1.6] text-[#52494b]">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Quiet espresso book-cloth closing band */}
        <section className="bg-[#140f10] text-[#f5f1ef]">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-8 px-6 py-20 lg:flex-row lg:items-center lg:py-24">
            <div className="max-w-xl">
              <h2 className="text-[32px] leading-[1.1] font-normal tracking-[-0.02em] text-[#f5f1ef] sm:text-[42px]">
                Ready for a calmer front desk
              </h2>
              <p className="mt-3 text-[16px] leading-[1.55] text-[#b8aeaa]">
                Start your free trial today. Bring your existing client list, services and team whenever you&apos;re ready.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <Link
                href="/signup"
                className="inline-flex h-11 items-center gap-2 rounded-lg bg-[#f5f1ef] px-5 text-[15px] font-medium text-[#140f10] transition-colors duration-150 hover:bg-white"
              >
                Start free trial
                <ArrowRight className="size-4" strokeWidth={1.5} />
              </Link>
              <Link
                href="/login"
                className="inline-flex h-11 items-center rounded-lg border border-[#f5f1ef]/20 px-5 text-[15px] text-[#f5f1ef] transition-colors duration-150 hover:bg-[#f5f1ef]/10"
              >
                Sign in
              </Link>
            </div>
          </div>
        </section>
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
            <Link href="/privacy" className="transition-colors duration-150 hover:text-[#140f10]">Privacy</Link>
            <Link href="/terms" className="transition-colors duration-150 hover:text-[#140f10]">Terms</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
