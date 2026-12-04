/**
 * loaders.ts — the gallery's wiring for the feedback page's loader cards and
 * the header card's mark and cog.
 */

import { enhanceLoader } from "@cplieger/ui/loader";
import { turn } from "@cplieger/ui/turn";
import { enhanceWordmark } from "@cplieger/ui/wordmark";

// A loader rests within 5 seconds, so Play again, or opening a screen full
// size, puts back each loader of its card as it was before it moved.
const replays = new Map<Element, () => void>();
for (const button of document.querySelectorAll("[data-replay], [data-full]")) {
  const card = button.closest(".card");
  if (card === null) {
    continue;
  }
  let replay = replays.get(card);
  if (replay === undefined) {
    let shown = [...card.querySelectorAll<HTMLElement>(".cp-loader")];
    const copies = shown.map((l) => l.cloneNode(true) as HTMLElement);
    replay = () => {
      shown = copies.map((copy, n) => {
        const next = copy.cloneNode(true) as HTMLElement;
        shown[n]?.replaceWith(next);
        if (next.hasAttribute("data-random")) {
          enhanceLoader(next);
        }
        return next;
      });
    };
    replays.set(card, replay);
  }
  button.addEventListener("click", replay);
}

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
