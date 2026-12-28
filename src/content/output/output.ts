/**
 * output.ts — the lines a running job writes, in a box that follows its end
 * until somebody scrolls up to read. See docs/content/output.md.
 * @module
 */

import { draw, h, release } from "../../core/draw/draw.js";
import { instances } from "../../core/lifetime/lifetime.js";
import { enhanceScrollRegion } from "../../core/scroll-region/scroll-region.js";

export interface OutputOptions {
  /** The name of the box, as a screen reader says it. */
  readonly name: string;
  /** The button that goes back to the end. Default "To the end". */
  readonly end?: string;
  readonly signal?: AbortSignal;
}

export interface Output {
  /** Shows these lines, all there are. New ones at the end, and old ones that
   *  are gone at the start, leave the rest where it is. */
  show(lines: readonly string[]): void;
}

const boxes = instances();

/** How many lines at the start of `was` are gone in `now`, where `now` goes on
 *  from what is left of it. `undefined` when it is another text. */
function gone(was: readonly string[], now: readonly string[]): number | undefined {
  for (let first = 0; first < was.length; first += 1) {
    if (was.every((line, i) => i < first || line === now[i - first])) {
      return first;
    }
  }
  return undefined;
}

/** Draws the box into `host`. A second call on the same host replaces it. */
export function output(host: HTMLElement, options: OutputOptions): Output {
  const signal = boxes.replace(host, options.signal);
  const text = document.createTextNode("");
  let box: HTMLElement | undefined;
  let lines: readonly string[] = [];
  let isAway = false;

  const toEnd = (): void => {
    if (box !== undefined) {
      box.scrollTop = box.scrollHeight;
    }
  };
  const paint = (): void => {
    draw(
      host,
      h(
        "div",
        { class: "cp-code cp-output", "data-variant": "block" },
        h("pre", {
          key: "lines",
          use: (el, ends) => {
            box = el as HTMLElement;
            box.append(text);
            enhanceScrollRegion(box, { label: options.name, namedBy: null, signal: ends });
            // One that was hidden has lost its place when it is shown again.
            const resized = new ResizeObserver(() => {
              if (!isAway) {
                toEnd();
              }
            });
            resized.observe(box);
            ends.addEventListener("abort", () => {
              resized.disconnect();
            });
          },
          on: {
            scroll: () => {
              const now =
                box !== undefined && box.scrollHeight - box.scrollTop - box.clientHeight > 2;
              if (now !== isAway) {
                isAway = now;
                paint();
              }
            },
          },
        }),
        isAway &&
          h(
            "button",
            {
              key: "end",
              class: "cp-button",
              type: "button",
              "data-size": "sm",
              on: {
                click: () => {
                  box?.focus();
                  toEnd();
                },
              },
            },
            options.end ?? "To the end",
          ),
      ),
    );
  };
  if (signal !== null) {
    signal.addEventListener("abort", () => {
      release(host);
    });
    host.replaceChildren();
    paint();
  }
  return {
    show: (now) => {
      if (signal?.aborted !== false || box === undefined) {
        return;
      }
      const first = gone(lines, now);
      if (first === undefined) {
        text.data = now.join("\n");
        isAway = false;
        paint();
      } else {
        // A text that is only cut and added to keeps what somebody has marked in it.
        const { scrollTop, scrollHeight } = box;
        text.deleteData(0, lines.slice(0, first).join("\n").length + (first > 0 ? 1 : 0));
        const cut = scrollHeight - box.scrollHeight;
        text.appendData(
          now
            .slice(lines.length - first)
            .map((line) => `\n${line}`)
            .join(""),
        );
        box.scrollTop = scrollTop - cut;
      }
      lines = [...now];
      if (!isAway) {
        toEnd();
      }
    },
  };
}
