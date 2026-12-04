import type { Metadata } from "next";
import { Finlandica_Text } from "next/font/google";
import { FlagEmojiPolyfill } from "@/components/flag-emoji-polyfill";
import { Scrollbars } from "@/components/scrollbars";
import "./globals.css";

// The one typeface for the whole system (booking pages, console, admin). Variable, so every weight comes in one file.
const finlandica = Finlandica_Text({ variable: "--font-finlandica", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Aura Salon",
  description: "Online booking for salons",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${finlandica.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <FlagEmojiPolyfill />
        <Scrollbars />
        {children}
      </body>
    </html>
  );
}
