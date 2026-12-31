/**
 * look.ts — light, dark or as the system: one choice for each browser, which
 * the header and the settings change.
 * @module
 */

import { createTheme, type ThemeController } from "@cplieger/ui/theme";

export interface Look {
  readonly theme: ThemeController;
  /** Runs `show` now and whenever the look or the system's has changed. */
  readonly follow: (show: () => void, signal: AbortSignal) => void;
}

export function lookOf(signal: AbortSignal): Look {
  const all = new Set<() => void>();
  const changed = (): void => {
    for (const show of all) {
      show();
    }
  };
  const theme = createTheme({ onChange: changed, onSystemChange: changed, signal });
  return {
    theme,
    follow: (show, its) => {
      all.add(show);
      its.addEventListener("abort", () => all.delete(show));
      show();
    },
  };
}
