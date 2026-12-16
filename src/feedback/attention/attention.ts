/**
 * attention.ts — `createAttention()` shows outside the page how many things
 * want the person: in the tab's title, the app's badge and the tab icon.
 * @module
 */

import { safely } from "../../core/safely/safely.js";

interface Badging {
  readonly setAppBadge?: unknown;
  readonly clearAppBadge?: unknown;
}

/** The badge is always a number: iOS paints nothing for a bare
 *  `setAppBadge()`. A refusal is an OS that paints no badge, not a fault. */
function writeBadge(count: number): void {
  const nav = (globalThis as { readonly navigator?: Badging }).navigator;
  const set = nav?.setAppBadge;
  if (typeof set !== "function") {
    return;
  }
  const clear = nav?.clearAppBadge;
  try {
    const call: unknown =
      count > 0
        ? Reflect.apply(set, nav, [count])
        : typeof clear === "function"
          ? Reflect.apply(clear, nav, [])
          : Reflect.apply(set, nav, [0]);
    Promise.resolve(call).catch(() => undefined);
  } catch {
    // A synchronous throw is the same refusal.
  }
}

/**
 * One per page. `pagehide` restores the title and icons and leaves the
 * badge, which is the installed app's; `pageshow`, `focus`, a return to
 * visible and `resync()` write the badge again, since an OS can drop a write.
 */
export function createAttention(
  options: {
    /** Gets the mark, `(3) ` or `""`, on each change of the count. Default:
     *  the mark goes first on the title the page had at this call. */
    readonly title?: (mark: string) => void;
    /** Maps a variant and a `link[rel~="icon"]`'s original href to the
     *  variant's href, or null to keep the original. Default: none written. */
    readonly icon?: (variant: string, href: string) => string | null;
    /** Restores the title and icons and clears the badge. */
    readonly signal?: AbortSignal;
  } = {},
): {
  /** Shows `count`, and the icon variant, or the original icons for null. */
  report(state: { readonly count: number; readonly icon: string | null }): void;
  /** Writes the reported count to the badge again. */
  resync(): void;
} {
  const { signal, icon } = options;
  const base = document.title;
  const title =
    options.title ??
    ((mark: string) => {
      document.title = mark + base;
    });
  const links = icon === undefined ? [] : [...document.querySelectorAll('link[rel~="icon"]')];
  const originals = links.map((l) => l.getAttribute("href") ?? "");
  let reported: { readonly count: number; readonly icon: string | null } | null = null;
  let mark = "";
  let variant: string | null = null;
  let badged: number | null = null;
  let due: ReturnType<typeof setTimeout> | null = null;
  const ended = () => signal?.aborted === true;

  function paint(count: number, next: string | null): void {
    const m = count > 0 ? `(${String(count)}) ` : "";
    if (m !== mark) {
      mark = m;
      safely(
        () => {
          title(m);
        },
        () => undefined,
      );
    }
    if (next === variant) {
      return;
    }
    variant = next;
    links.forEach((link, i) => {
      const original = originals[i] ?? "";
      const href =
        next === null
          ? original
          : (safely(
              () => icon?.(next, original),
              () => null,
            ) ?? original);
      if (link.getAttribute("href") !== href) {
        link.setAttribute("href", href);
      }
    });
  }

  // One task's reports and re-asserts write the badge once.
  function resync(): void {
    if (reported === null || ended() || due !== null) {
      return;
    }
    due = setTimeout(() => {
      due = null;
      if (reported !== null && !ended()) {
        badged = reported.count;
        writeBadge(badged);
      }
    }, 0);
  }

  if (!ended()) {
    const on: AddEventListenerOptions = signal === undefined ? {} : { signal };
    addEventListener(
      "pagehide",
      () => {
        paint(0, null);
      },
      on,
    );
    addEventListener(
      "pageshow",
      () => {
        if (reported !== null) {
          paint(reported.count, reported.icon);
        }
        resync();
      },
      on,
    );
    addEventListener("focus", resync, on);
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.visibilityState === "visible") {
          resync();
        }
      },
      on,
    );
    signal?.addEventListener(
      "abort",
      () => {
        if (due !== null) {
          clearTimeout(due);
          due = null;
        }
        paint(0, null);
        if (reported !== null) {
          writeBadge(0);
        }
      },
      { once: true },
    );
  }

  return {
    report(state) {
      if (ended()) {
        return;
      }
      reported = state;
      paint(state.count, state.icon);
      if (state.count !== badged) {
        resync();
      }
    },
    resync,
  };
}
