import type { Metadata } from "next";
import { Cormorant_Garamond, Inter } from "next/font/google";
import { FlagEmojiPolyfill } from "@/components/flag-emoji-polyfill";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const cormorant = Cormorant_Garamond({
  variable: "--font-cormorant",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Aura Salon",
  description: "Online booking for salons",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${cormorant.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <FlagEmojiPolyfill />
        {children}
      </body>
    </html>
  );
}
