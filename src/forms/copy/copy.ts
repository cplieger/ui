/**
 * copy.ts — `enhanceCopy()` makes a button copy text, saying Copied only for
 * a write that happened. The clipboard exists only in a secure context and
 * can still refuse, as on an app served over plain http on a LAN address:
 * then the text is selected and a hint names the platform's own copy keys.
 * @module
 */

import { announce } from "../../feedback/announce/announce.js";
import { until } from "../../core/lifetime/lifetime.js";

export interface CopyOptions {
  /** The element whose text is copied, and selected when the write is
   *  refused. */
  readonly source?: HTMLElement;
  /** The text to copy, when it is not a source's text. */
  readonly text?: () => string;
  /** Where the hint shows. Default: a `.cp-help` made after the button's
   *  `.cp-code`, or after the button. */
  readonly hint?: HTMLElement;
  /** Said after a written copy. Default "Copied". */
  readonly copied?: string;
  /** Runs after a written copy, so a page can tell a secret was copied. */
  readonly onCopy?: () => void;
  /** The hint for a refused write, given the copy keys such as "Ctrl+C".
   *  Default "Selected. Press Ctrl+C to copy." */
  readonly selected?: (keys: string) => string;
  /** Removes the listener, and a hint this call made. */
  readonly signal?: AbortSignal;
}

/** How long the done fill shows before it fades back, in ms. */
const DONE_MS = 1600;
/** How long the hint stays, in ms. */
const HINT_MS = 6000;

function copyKeys(): string {
  const nav = navigator as Navigator & { readonly userAgentData?: { readonly platform?: string } };
  const platform = nav.userAgentData?.platform ?? navigator.platform;
  return /mac|iphone|ipad/i.test(platform) ? "⌘C" : "Ctrl+C";
}

/** The attributes `watchOverflow` writes; it puts back the source's own. */
const STOP = ["tabindex", "role", "aria-labelledby", "aria-label"] as const;
type Stop = (typeof STOP)[number];

/**
 * While `code` overflows `box` it is a region the arrow keys scroll, named
 * by its own label or else by the box's; a text that fits is no stop and
 * keeps the attributes the page gave it. Written rather than left to the
 * engine: a scroller an engine makes a stop has no role or name. Follows the
 * box's size and name and the text's changes. A value the page writes later
 * becomes its own, so a rename or a role it sets is never rewound.
 */
function watchOverflow(code: HTMLElement, box: Element, signal: AbortSignal | undefined): void {
  const own = new Map<Stop, string | null>(STOP.map((name) => [name, code.getAttribute(name)]));
  // The values this call wrote in place of the page's; any other is the page's.
  const wrote = new Map<Stop, string | null>();
  const adopt = (): void => {
    for (const name of STOP) {
      const now = code.getAttribute(name);
      if (!wrote.has(name) || wrote.get(name) !== now) {
        own.set(name, now);
        wrote.delete(name);
      }
    }
  };
  const put = (name: Stop, value: string | null | undefined, mine: boolean): void => {
    if (value === null || value === undefined) {
      code.removeAttribute(name);
    } else {
      code.setAttribute(name, value);
    }
    if (mine) {
      wrote.set(name, value ?? null);
    } else {
      wrote.delete(name);
    }
  };
  const restore = (): void => {
    adopt();
    for (const [name, value] of own) {
      put(name, value, false);
    }
  };
  const sync = (): void => {
    if (code.scrollWidth <= code.clientWidth) {
      restore();
      return;
    }
    adopt();
    put("tabindex", "0", true);
    put("role", "region", true);
    const named = own.get("aria-labelledby") !== null || own.get("aria-label") !== null;
    for (const name of ["aria-labelledby", "aria-label"] as const) {
      if (named) {
        put(name, own.get(name), false);
      } else {
        put(name, box.getAttribute(name), true);
      }
    }
  };
  const resized = new ResizeObserver(sync);
  resized.observe(code);
  const changed = new MutationObserver(sync);
  changed.observe(code, { childList: true, characterData: true, subtree: true });
  changed.observe(box, { attributeFilter: ["aria-labelledby", "aria-label"] });
  signal?.addEventListener(
    "abort",
    () => {
      resized.disconnect();
      changed.disconnect();
      restore();
    },
    { once: true },
  );
}

async function write(text: string): Promise<boolean> {
  const clipboard = (globalThis as { readonly navigator?: { readonly clipboard?: Clipboard } })
    .navigator?.clipboard;
  if (!globalThis.isSecureContext || clipboard === undefined) {
    return false;
  }
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * `button` keeps its word, Copy. It holds the copy drawing and a check
 * marked `data-part="done"`, shown while `data-cp-state="done"` turns it
 * green. Give `source`, `text` or both. With no `source`, a refused write
 * shows the text in the hint and selects it there. A `source` that is its
 * named `.cp-code`'s own text is a named scroll region while it overflows.
 */
export function enhanceCopy(button: HTMLButtonElement, options: CopyOptions): void {
  const { source, signal } = options;
  if (source === undefined && options.text === undefined) {
    throw new TypeError("enhanceCopy needs a source or a text");
  }
  if (signal?.aborted === true) {
    return;
  }
  const read = options.text ?? ((): string => source?.textContent ?? "");
  const box = source?.parentElement;
  if (source !== undefined && box?.matches(".cp-code") === true) {
    watchOverflow(source, box, signal);
  }
  let hint = options.hint;
  const made = hint === undefined;
  if (hint === undefined) {
    hint = document.createElement("span");
    hint.className = "cp-help";
    hint.hidden = true;
    (button.closest(".cp-code") ?? button).after(hint);
  }
  const shown = hint;
  let doneTimer: ReturnType<typeof setTimeout> | undefined;
  let hintTimer: ReturnType<typeof setTimeout> | undefined;

  button.addEventListener(
    "click",
    () => {
      void write(read()).then((wrote) => {
        clearTimeout(doneTimer);
        clearTimeout(hintTimer);
        if (wrote) {
          shown.hidden = true;
          button.dataset["cpState"] = "done";
          announce(options.copied ?? "Copied");
          options.onCopy?.();
          // How long the done look shows is a length of time, so a timer measures it.
          doneTimer = setTimeout(() => {
            delete button.dataset["cpState"];
          }, DONE_MS);
          return;
        }
        delete button.dataset["cpState"];
        const keys = copyKeys();
        const words = options.selected?.(keys) ?? `Selected. Press ${keys} to copy.`;
        shown.textContent = words;
        // With nothing on the page to select, the hint holds the text itself.
        let target = source;
        if (target === undefined) {
          target = document.createElement("code");
          target.className = "cp-mono";
          target.textContent = read();
          shown.append(" ", target);
        }
        shown.hidden = false;
        const range = document.createRange();
        range.selectNodeContents(target);
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(range);
        announce(words);
        hintTimer = setTimeout(() => {
          shown.hidden = true;
        }, HINT_MS);
      });
    },
    until(signal),
  );
  signal?.addEventListener(
    "abort",
    () => {
      clearTimeout(doneTimer);
      clearTimeout(hintTimer);
      delete button.dataset["cpState"];
      if (made) {
        shown.remove();
      }
    },
    { once: true },
  );
}
