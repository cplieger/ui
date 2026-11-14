/**
 * legacy.ts — the gallery's wiring of library modules for its loader cards
 * and the header card's mark and cog.
 */

import { enhanceLoader } from "@cplieger/ui/loader";
import { turn } from "@cplieger/ui/turn";
import { enhanceWordmark } from "@cplieger/ui/wordmark";

for (const loader of document.querySelectorAll<HTMLElement>(".cp-loader[data-random]")) {
  enhanceLoader(loader);
}

for (const wordmark of document.querySelectorAll<HTMLElement>("[data-demo-wordmark]")) {
  enhanceWordmark(wordmark);
}

for (const cog of document.querySelectorAll<HTMLElement>("[data-demo-cog]")) {
  cog.addEventListener("click", () => {
    turn(cog, { by: 1 / 6 });
  });
}
