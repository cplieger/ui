/**
 * range.ts — `enhanceRange()` fills a `.cp-range`'s track to its thumb,
 * writes its value into its `<output>`, and shows the value over the thumb
 * while a pointer holds it or keys move it, and again after its form's reset.
 * The slider says its value in the caller's words; the output, which shows
 * the same, says nothing.
 * @module
 */

import { until } from "../../core/lifetime/lifetime.js";
import { apply, measure, withdraw, type Write } from "../../core/measure/measure.js";
import { setAttr } from "../../core/tree/tree.js";

export interface RangeOptions {
  /** Where the value is written, such as the row's `<output>`. */
  readonly output?: HTMLOutputElement;
  /** Turns the value into words, such as `(v) => `${v} GB``, which are also
   *  the slider's value text. Default: the value itself. */
  readonly format?: (value: number) => string;
  /** Removes the listeners, the tip and the value text, and gives the
   *  output back its own live setting. */
  readonly signal?: AbortSignal;
}

const HELD = "data-cp-held";

/** `range` sits in a `.cp-range-row`, which holds the tip. */
export function enhanceRange(range: HTMLInputElement, options: RangeOptions = {}): void {
  const { output, signal } = options;
  const row = range.closest<HTMLElement>(".cp-range-row");
  if (signal?.aborted === true) {
    return;
  }
  const listen = until(signal);
  const format = options.format ?? ((v: number) => String(v));
  const tip = document.createElement("span");
  tip.className = "cp-range-tip";
  tip.setAttribute("aria-hidden", "true");
  row?.append(tip);
  // An output is a polite live region, so each value would be said again
  // after the slider says it.
  const live = output?.getAttribute("aria-live") ?? null;
  output?.setAttribute("aria-live", "off");
  const share = (): number => {
    const min = Number(range.min || 0);
    const max = Number(range.max || 100);
    return max > min ? (range.valueAsNumber - min) / (max - min) : 0;
  };
  // The thumb's centre travels the track less the thumb's own width, from
  // the row's inline start, where the slider's minimum is in either
  // direction; the stylesheet places the tip by inset-inline-start.
  const tipX = (holder: HTMLElement, fill: number): number => {
    const rem = Number.parseFloat(getComputedStyle(range.ownerDocument.documentElement).fontSize);
    const thumb =
      Number.parseFloat(getComputedStyle(range).getPropertyValue("--cp-range-thumb")) * rem;
    const start = range.matches(":dir(rtl)")
      ? holder.clientWidth - range.offsetLeft - range.offsetWidth
      : range.offsetLeft;
    return Math.round(start + thumb / 2 + fill * (range.offsetWidth - thumb));
  };
  const show = (value: number, words: string, fill: number): void => {
    range.style.setProperty("--cp-range-fill", `${String(fill * 100)}%`);
    if (output !== undefined) {
      output.value = words;
    }
    setAttr(range, "aria-valuetext", words === String(value) ? null : words);
    if (tip.textContent !== words) {
      tip.textContent = words;
    }
  };
  const placeTip = (x: number): void => {
    tip.style.setProperty("--cp-range-tip-x", `${String(x)}px`);
  };
  // New words can move the slider in its row, so a tip under new words is
  // placed by a read of its own after they are written.
  const place = (): Write | undefined => {
    if (row === null || signal?.aborted === true) {
      return undefined;
    }
    const x = tipX(row, share());
    return () => {
      placeTip(x);
    };
  };
  // Everything the slider shows of its value, which a page may set without
  // an input event.
  const read = (): Write | undefined => {
    const value = range.valueAsNumber;
    const fill = share();
    const words = format(value);
    if (signal?.aborted === true) {
      return undefined;
    }
    const same = tip.textContent === words && (output === undefined || output.value === words);
    const x = row !== null && same ? tipX(row, fill) : undefined;
    return () => {
      show(value, words, fill);
      if (x !== undefined) {
        placeTip(x);
      } else if (row !== null) {
        measure(range, place);
      }
    };
  };
  // An update at once makes a resize's placing in the shared frame moot.
  const update = (): void => {
    withdraw(read);
    withdraw(place);
    const value = range.valueAsNumber;
    const words = format(value);
    if (signal?.aborted === true) {
      return;
    }
    show(value, words, share());
    apply(place());
  };
  range.addEventListener("input", update, listen);
  range.addEventListener(
    "pointerdown",
    () => {
      row?.setAttribute(HELD, "");
    },
    listen,
  );
  for (const type of ["pointerup", "pointercancel"]) {
    range.ownerDocument.addEventListener(
      type,
      () => {
        row?.removeAttribute(HELD);
      },
      listen,
    );
  }
  // A form's reset fires no input event and runs after its listeners, any
  // of which may cancel it, so the slider is painted again a task later.
  range.ownerDocument.addEventListener(
    "reset",
    (e) => {
      if (e.target === range.form) {
        setTimeout(() => {
          if (!e.defaultPrevented && signal?.aborted !== true) {
            update();
          }
        });
      }
    },
    { ...listen, capture: true },
  );
  const resize = new ResizeObserver(() => {
    measure(range, read);
  });
  resize.observe(range);
  signal?.addEventListener(
    "abort",
    () => {
      withdraw(read);
      withdraw(place);
      resize.disconnect();
      tip.remove();
      row?.removeAttribute(HELD);
      range.removeAttribute("aria-valuetext");
      if (live === null) {
        output?.removeAttribute("aria-live");
      } else {
        output?.setAttribute("aria-live", live);
      }
    },
    { once: true },
  );
  update();
}
