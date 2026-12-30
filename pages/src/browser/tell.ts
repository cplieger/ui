/**
 * tell.ts — the messages of an app, which can all be taken away at once.
 * @module
 */

import { closeToasts, toast, type ToastHandle, type ToastOptions } from "@cplieger/ui/toast";

export interface Teller {
  tell(options: ToastOptions): ToastHandle;
  /** Takes every message away, such as when somebody else may look. */
  clear(): void;
}

const OURS = "pages:";

export function teller(): Teller {
  let nth = 0;
  return {
    tell: (options) => {
      nth += 1;
      return toast({ subject: `${OURS}${String(nth)}`, ...options });
    },
    clear: () => {
      closeToasts((subject) => subject.startsWith(OURS)).catch(reportError);
    },
  };
}
