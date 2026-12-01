/**
 * motion.ts — makes the page ask for reduced motion, for the tests that
 * read what follows a dialog's close.
 */

import { vi } from "vitest";

/** Answers the reduced-motion query as matching, so a dialog closes without
 *  its exit glide and a check after a close waits on no animation frames,
 *  which a loaded host starves. Call in a beforeEach: the tests' config
 *  unstubs globals after each test. */
export function reduceMotion(): void {
  const real = matchMedia.bind(window);
  vi.stubGlobal("matchMedia", (q: string) =>
    real(q.includes("prefers-reduced-motion: reduce") ? "all" : q),
  );
}
