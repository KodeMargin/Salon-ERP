"use client";

import { useEffect } from "react";
import { polyfillCountryFlagEmojis } from "country-flag-emoji-polyfill";

// Windows Chrome/Edge show "LK" instead of 🇱🇰. This loads a flag-only font there, and nowhere else.
// The font is self-hosted (copied from node_modules/country-flag-emoji-polyfill/dist). Twemoji art: CC-BY 4.0.
export function FlagEmojiPolyfill() {
  useEffect(() => {
    polyfillCountryFlagEmojis("Twemoji Country Flags", "/fonts/TwemojiCountryFlags.woff2");
  }, []);
  return null;
}
