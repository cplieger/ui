/**
 * legacy.ts — the gallery's wiring of library modules for its loader cards.
 */

import { enhanceLoader } from "@cplieger/ui/loader";

for (const loader of document.querySelectorAll<HTMLElement>(".cp-loader[data-random]")) {
  enhanceLoader(loader);
}
