/**
 * coming.ts — how a part of a page stands while what it shows is read: nothing
 * for a moment, then bones, then what has come. What stood there stays while
 * it is read again, when that fails, and when it is old.
 * @module
 */

import { draw, h, release, type Kid } from "../../core/draw/draw.js";
import { instances, whenAborted } from "../../core/lifetime/lifetime.js";
import { localeOf } from "../../core/locale/locale.js";
import { announce } from "../../feedback/announce/announce.js";
import { skeletonTiming } from "../../feedback/skeleton/skeleton.js";

/** What has come of a reading. With nothing in it, it is on its way. */
export interface Come<T> {
  /** Names the thing, such as its id. With another name what stood there goes. */
  readonly of?: string | undefined;
  readonly is?: T | undefined;
  /** Why the last reading failed, as a sentence. What stood there stays. */
  readonly failed?: string | undefined;
  /** When it was true, once nobody can say that it still is. */
  readonly asOf?: Date | number | undefined;
}

export interface PartWords {
  readonly retry: string;
  readonly asOf: (time: string) => string;
}
const WORDS: PartWords = { retry: "Try again", asOf: (time) => `As of ${time}` };

export interface PartOptions {
  /** Reads again after a failure. Without it there is no button. */
  readonly retry?: () => void;
  readonly words?: Partial<PartWords>;
  readonly signal?: AbortSignal;
}

export interface Part<T> {
  show(come: Come<T>): void;
}

const hosts = instances();
/** `options` with a signal that ends when another part takes the host. */
export const alone = <O extends PartOptions>(host: HTMLElement, options: O): O => ({
  ...options,
  // A part for a page that is already left never begins.
  signal: hosts.replace(host, options.signal) ?? options.signal,
});

const controlsOf = (host: HTMLElement): readonly HTMLElement[] => [
  ...host.querySelectorAll<HTMLElement>("a[href], button, input, select"),
];

const icon = (name: string): Kid =>
  h("span", { class: "cp-icon", "data-cp-icon": name, "aria-hidden": "true" });

const clock = (at: Date | number, locale: string | undefined): string => {
  const isToday = new Date(at).toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(locale, {
    timeStyle: "short",
    ...(!isToday && { dateStyle: "medium" }),
  }).format(at);
};

/** Draws into `host` what `parts` makes of what has come, and `bones` until
 *  then. */
export function coming<T>(
  host: HTMLElement,
  { retry, signal, ...options }: PartOptions,
  bones: Kid,
  parts: (is: T, kept: boolean) => Kid,
): Part<T> {
  const isOver = (): boolean => signal?.aborted === true;
  if (isOver()) {
    // What stands in the host is the next page's.
    return { show: () => undefined };
  }
  const words = { ...WORDS, ...options.words };
  let last: Come<T> = {};
  let waiting: ReturnType<typeof skeletonTiming> | undefined;
  let isBare = false;
  let hasBegun = false;
  let heard = "";

  const paint = (): void => {
    const { is, failed, asOf } = last;
    const kept = is !== undefined && asOf !== undefined;
    const { activeElement: held } = document;
    const hadFocus = host.contains(held);
    const controls = hadFocus ? controlsOf(host) : [];
    const place = Math.max(
      controls.findIndex((one) => one === held),
      0,
    );
    draw(
      host,
      h(
        "div",
        {
          // Another thing has elements of its own, so nothing of the last one
          // is pressed for it.
          key: `of ${last.of ?? ""}`,
          class: "cp-stack",
          "data-gap": "tight",
          tabindex: "-1",
          "aria-busy": isBare && "true",
        },
        failed !== undefined &&
          h(
            "div",
            {
              key: "failed",
              class: "cp-notice",
              "data-tone": is === undefined ? "danger" : "warning",
            },
            icon(is === undefined ? "circle-x" : "triangle-alert"),
            h("div", { "data-part": "body" }, failed),
            retry !== undefined &&
              h(
                "button",
                {
                  class: "cp-button",
                  type: "button",
                  "data-size": "sm",
                  on: {
                    click: () => {
                      // The same failure is said again after another try.
                      heard = "";
                      retry();
                    },
                  },
                },
                words.retry,
              ),
          ),
        isBare ? bones : is !== undefined && parts(is, kept),
        kept &&
          h("small", { key: "kept", class: "cp-kept" }, words.asOf(clock(asOf, localeOf(host)))),
      ),
    );
    if (hadFocus && !host.contains(document.activeElement)) {
      // The nearest one that is left, else the part itself.
      const near = [...controls.slice(place), ...controls.slice(0, place).reverse()];
      const next = near.find((one) => one.isConnected) ?? (host.firstElementChild as HTMLElement);
      next.focus({ preventScroll: true });
    }
    if (failed !== undefined && failed !== heard) {
      announce(failed, "polite", { from: host });
    }
    heard = failed ?? heard;
  };
  const wait = (): void => {
    waiting ??= skeletonTiming(
      () => {
        isBare = true;
        paint();
      },
      { showDelayMs: 200, minVisibleMs: 400, ...(signal !== undefined && { signal }) },
    );
  };
  const arrive = (): void => {
    waiting = undefined;
    isBare = false;
    if (isOver()) {
      return;
    }
    if (last.is === undefined && last.failed === undefined) {
      wait();
    } else {
      paint();
    }
  };
  whenAborted(signal, () => {
    waiting?.cancel();
    release(host);
  });
  return {
    show: (come) => {
      if (isOver()) {
        return;
      }
      if (!hasBegun) {
        hasBegun = true;
        host.replaceChildren();
      }
      const isSame = come.of === undefined || come.of === last.of;
      const is = come.is ?? (isSame ? last.is : undefined);
      // What is only read again is as old as before.
      const asOf = come.asOf ?? (come.is === undefined && isSame ? last.asOf : undefined);
      last = { of: last.of, ...come, is, asOf };
      if (!isSame || come.is !== undefined) {
        heard = "";
      }
      if (!isSame && is === undefined) {
        // Nobody acts on the last one while the next is on its way.
        paint();
      }
      if (is === undefined && come.failed === undefined) {
        wait();
      } else if (waiting === undefined) {
        paint();
      } else if (is === undefined) {
        waiting.cancel();
        arrive();
      } else {
        waiting.commit(arrive);
      }
    },
  };
}
