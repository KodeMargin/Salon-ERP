import { Bodoni_Moda, Bricolage_Grotesque, Fraunces, Jost, Nunito, Playfair_Display } from "next/font/google";

// Theme fonts for booking pages (THEMES in src/lib/site.ts). Literata comes from the root layout.
// preload: false, so a page downloads only the fonts its theme uses.
const bricolage = Bricolage_Grotesque({ variable: "--font-bricolage", subsets: ["latin"], axes: ["opsz", "wdth"], preload: false });
const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], axes: ["SOFT", "opsz"], style: ["normal", "italic"], preload: false });
const nunito = Nunito({ variable: "--font-nunito", subsets: ["latin"], preload: false });
const bodoni = Bodoni_Moda({ variable: "--font-bodoni", subsets: ["latin"], axes: ["opsz"], preload: false });
const jost = Jost({ variable: "--font-jost", subsets: ["latin"], preload: false });
const playfair = Playfair_Display({ variable: "--font-playfair", subsets: ["latin"], preload: false });

export const themeFonts = [bricolage, fraunces, nunito, bodoni, jost, playfair].map((f) => f.variable).join(" ");
