/**
 * tell.ts — the messages of an app, which can all be taken away at once.
 * @module
 */

import { toast, type ToastHandle, type ToastOptions } from "@cplieger/ui/toast";

export interface Teller {
  tell(options: ToastOptions): ToastHandle;
  /** Takes every message away, such as when somebody else may look. */
  clear(): void;
}

export function teller(): Teller {
  const told = new Set<ToastHandle>();
  return {
    tell: (options) => {
      const handle = toast(options);
      told.add(handle);
      return handle;
    },
    clear: () => {
      for (const handle of told) {
        handle.dismiss();
      }
      told.clear();
    },
  };
}
