/**
 * copy.ts — `enhanceCopy()` makes a button copy text, saying Copied only for
 * a write that happened. The clipboard exists only in a secure context and
 * can still refuse, as on an app served over plain http on a LAN address:
 * then the text is selected and a hint names the platform's own copy keys.
 * @module
 */

import { ASYNC_TIMING } from "@cplieger/reactive/dom";

import { announce } from "../../feedback/announce/announce.js";
import { until } from "../../core/lifetime/lifetime.js";
import { enhanceScrollRegion } from "../../core/scroll-region/scroll-region.js";
import { onApple } from "../../core/platform/platform.js";
import { setAttr } from "../../core/tree/tree.js";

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

/** How long the hint stays, in ms. */
const HINT_MS = 6000;

const copyKeys = (): string => (onApple() ? "⌘C" : "Ctrl+C");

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
 * `button` keeps its word, Copy. It holds the copy drawing and, after it, a check
 * marked `data-part="done"`, shown while `data-async-status="success"` turns it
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
    enhanceScrollRegion(source, { namedBy: box, ...(signal === undefined ? {} : { signal }) });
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
        // A write that settles after the button's lifetime ended shows nothing.
        if (signal?.aborted === true) {
          return;
        }
        clearTimeout(doneTimer);
        clearTimeout(hintTimer);
        if (wrote) {
          setAttr(shown, "hidden", "");
          button.setAttribute("data-async-status", "success");
          doneTimer = setTimeout(() => {
            button.removeAttribute("data-async-status");
          }, ASYNC_TIMING.successHold);
          announce(options.copied ?? "Copied");
          options.onCopy?.();
          return;
        }
        button.removeAttribute("data-async-status");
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
        button.ownerDocument.getSelection()?.removeAllRanges();
        button.ownerDocument.getSelection()?.addRange(range);
        announce(words);
        hintTimer = setTimeout(() => {
          setAttr(shown, "hidden", "");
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
      button.removeAttribute("data-async-status");
      if (made) {
        shown.remove();
      }
    },
    { once: true },
  );
}
