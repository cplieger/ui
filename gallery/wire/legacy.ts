/**
 * legacy.ts — the gallery's wiring of library modules for its loader cards,
 * the header card's mark and cog, and the buttons page's zoom.
 */

import { announce } from "@cplieger/ui/announce";
import { enhanceLoader } from "@cplieger/ui/loader";
import { roll } from "@cplieger/ui/roll";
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

for (const value of document.querySelectorAll<HTMLButtonElement>("[data-demo-zoom]")) {
  const line = value.querySelector<HTMLElement>(".cp-roll");
  const [out, , inn] = value.parentElement?.querySelectorAll("button") ?? [];
  if (line === null || out === undefined || inn === undefined) {
    continue;
  }
  let zoom = 100;
  const to = (next: number): void => {
    const z = Math.min(200, Math.max(50, next));
    if (z === zoom) {
      return;
    }
    roll(line, `${String(z)}%`, { down: z < zoom });
    zoom = z;
    announce(`Zoom ${String(z)}%`);
  };
  out.addEventListener("click", () => {
    to(zoom - 10);
  });
  inn.addEventListener("click", () => {
    to(zoom + 10);
  });
  value.addEventListener("click", () => {
    to(100);
  });
}
