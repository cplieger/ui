/**
 * textarea.ts — `enhanceTextarea()` counts a text area's characters, or what
 * `measure` counts, against its limit when it has one, marks it invalid once
 * past it, grows it with its text where the engine cannot size it to its
 * content (`field-sizing`), does all three again after its form's reset,
 * and can send its form on Ctrl+Enter or Command+Enter.
 * @module
 */

import { toggleId } from "../../core/aria-list/aria-list.js";
import { instances, until } from "../../core/lifetime/lifetime.js";
import { ensureId } from "../../core/tree/tree.js";
import { isTag } from "../../core/realm/realm.js";
import { isImeKey } from "../../core/ime/ime.js";
import { safely } from "../../core/safely/safely.js";

export interface TextareaOptions {
  /** The most the area takes, as `measure` counts, before it reads as
   *  invalid. */
  readonly max?: number;
  /** What the count and the limit count. Default: the text's length, as
   *  `maxlength` counts it. `utf8Length` counts its UTF-8 bytes. */
  readonly measure?: (text: string) => number;
  /** Ctrl+Enter, or Command+Enter on a Mac, sends the area's form through
   *  its first submit button, as Enter does in a field. Default false. */
  readonly submitOnModEnter?: boolean;
  /** Shows the count, "{length} / {max}" with a limit or "{length}"
   *  without, and describes the area. */
  readonly count?: HTMLElement;
  /** The count's words. Default as `count` says. */
  readonly words?: (length: number, max: number | undefined) => string;
  /** Removes the listeners, and takes back the count's id, the limit's
   *  marks and the height the script gave. */
  readonly signal?: AbortSignal;
}

const OVER = "data-cp-over";
const counted = (n: number, m: number | undefined): string =>
  m === undefined ? String(n) : `${String(n)} / ${String(m)}`;
const record = instances();
/** The length of `text` in UTF-8 bytes, without encoding it. A form sends
 *  each line break as CR and LF, where this counts one byte. */
export function utf8Length(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) {
      n += 1;
    } else if (c < 0x800) {
      n += 2;
    } else if (c >= 0xd800 && c < 0xdc00 && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d < 0xe000) {
        // A surrogate pair is one code point of four bytes.
        n += 4;
        i++;
      } else {
        n += 3;
      }
    } else {
      // U+0800 to U+FFFF, and a lone surrogate, sent as U+FFFD: three bytes.
      n += 3;
    }
  }
  return n;
}

/** A second call on the same area replaces the first. */
export function enhanceTextarea(area: HTMLTextAreaElement, options: TextareaOptions = {}): void {
  const { max, count, measure = (t: string) => t.length, words = counted } = options;
  const signal = record.replace(area, options.signal);
  if (signal === null) {
    return;
  }
  const grows = CSS.supports("field-sizing", "content");
  if (count !== undefined) {
    ensureId(count, "textarea-count");
    toggleId(area, "aria-describedby", count.id, true);
  }
  // Only the limit's own mark is cleared here, so an error a form check
  // set stays until that check clears it.
  let marked = false;
  const update = (): void => {
    const n = safely(
      () => measure(area.value),
      () => area.value.length,
    );
    const over = max !== undefined && n > max;
    if (count !== undefined) {
      count.textContent = safely(
        () => words(n, max),
        () => counted(n, max),
      );
      count.toggleAttribute(OVER, over);
    }
    if (over && !marked) {
      area.setAttribute("aria-invalid", "true");
      marked = true;
    } else if (!over && marked) {
      area.removeAttribute("aria-invalid");
      marked = false;
    }
    if (!grows) {
      area.style.blockSize = "auto";
      area.style.blockSize = `${String(area.scrollHeight + area.offsetHeight - area.clientHeight)}px`;
    }
  };
  const listen = until(signal);
  area.addEventListener("input", update, listen);
  const height = area.style.blockSize;
  signal.addEventListener(
    "abort",
    () => {
      if (count !== undefined) {
        toggleId(area, "aria-describedby", count.id, false);
        count.removeAttribute(OVER);
      }
      if (marked) {
        area.removeAttribute("aria-invalid");
      }
      if (!grows) {
        area.style.blockSize = height;
      }
    },
    { once: true },
  );
  // A form's reset fires no input event and runs after its listeners, any
  // of which may cancel it, so the area is counted again a task later.
  area.ownerDocument.addEventListener(
    "reset",
    (e) => {
      if (e.target === area.form) {
        setTimeout(() => {
          if (!e.defaultPrevented && !signal.aborted) {
            update();
          }
        });
      }
    },
    { ...listen, capture: true },
  );
  if (options.submitOnModEnter === true) {
    area.addEventListener(
      "keydown",
      (e) => {
        if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || isImeKey(e)) {
          return;
        }
        // A held chord sends once.
        if (e.repeat) {
          e.preventDefault();
          return;
        }
        const form = area.form;
        if (form === null) {
          return;
        }
        e.preventDefault();
        // The default button, as implicit submission picks it.
        const button = [...form.elements].find(
          (el): el is HTMLButtonElement | HTMLInputElement =>
            (isTag(el, "button") && el.type === "submit") ||
            (isTag(el, "input") && (el.type === "submit" || el.type === "image")),
        );
        if (button?.disabled === true) {
          return;
        }
        form.requestSubmit(button);
      },
      listen,
    );
  }
  update();
}
