import type { Metadata } from "next";
import { Literata } from "next/font/google";
import { FlagEmojiPolyfill } from "@/components/flag-emoji-polyfill";
import { Scrollbars } from "@/components/scrollbars";
import "./globals.css";

// The one typeface for the whole system (booking pages, console, admin): a serif drawn for screens. Variable in weight
// and optical size, so small table text and large titles each get a cut made for their size, from one file.
const literata = Literata({ variable: "--font-literata", subsets: ["latin"], axes: ["opsz"] });

export const metadata: Metadata = {
  title: "Aura Salon",
  description: "Online booking for salons",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${literata.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <FlagEmojiPolyfill />
        <Scrollbars />
        {children}
      </body>
    </html>
  );
}
