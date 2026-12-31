/**
 * frame.ts — what stands round every page of an app: its name, the menu with a
 * number where there is one, and what every app has at the right end.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import { number } from "@cplieger/ui/format";

import type { Plan } from "../plan.ts";
import type { Live } from "./live.ts";
import type { Send } from "./send.ts";
import type { App } from "./shown.ts";
import { argsOf, at } from "./values.ts";

const SKIP = "Skip to content";
const MENU = "Main";

interface Frame {
  readonly root: HTMLElement;
  /** Reads the numbers of the menu once more. */
  readonly now: () => Promise<unknown>;
  /** Shows how many things wait at their entry of the menu, where it has one. */
  readonly waits: (n: number) => void;
}

/** The frame of the app round `main`: its name and the menu. */
export function frameOf(
  plan: Plan,
  app: App,
  home: string | undefined,
  main: HTMLElement,
  {
    live,
    send,
    tools,
    signal,
  }: {
    readonly live: Live;
    readonly send: Send;
    /** The right end of the header. */
    readonly tools: HTMLElement;
    readonly signal: AbortSignal;
  },
): Frame {
  const counts: ReturnType<Live["show"]>[] = [];
  let waits: (n: number) => void = () => undefined;
  const words = (key: string): string => app.words[key] ?? "";
  const first = home === undefined ? "/" : (app.href({ page: home, with: {} }, {}) ?? "/");
  const root = el(
    "div",
    { className: "cp-app" },
    el("a", { className: "cp-skip", href: "#main" }, SKIP),
    el(
      "header",
      { className: "cp-header" },
      el(
        "a",
        { className: "cp-wordmark", href: first },
        el("span", { className: "cp-mark", "aria-hidden": "true" }, plan.name.slice(0, 1)),
        el("span", { className: "cp-hidden-narrow" }, plan.name),
      ),
      el(
        "nav",
        { className: "cp-nav", "aria-label": MENU },
        ...plan.menu.map(({ page, icon, label, count }) => {
          const badge = el("span", { className: "cp-badge" });
          const show = (n: number): void => {
            badge.textContent = number(n);
            if (n > 0) {
              entry.append(badge);
            } else {
              badge.remove();
            }
          };
          const entry = el(
            "a",
            { className: "cp-nav-item", href: app.href({ page, with: {} }, {}) ?? "/" },
            el("span", { className: "cp-icon", "data-cp-icon": icon, "aria-hidden": "true" }),
            el("span", { className: "cp-nav-label" }, words(label)),
          );
          if (count === undefined) {
            if (page === plan.needs?.page) {
              waits = show;
            }
          } else {
            const shown = live.show({
              call: count.call,
              read: (reading) => send(count.call, argsOf(count.args, {}), reading),
              draw: (data) => {
                show(Number(at(data, count.at)));
              },
              clear: () => {
                badge.remove();
              },
              onState: () => undefined,
            });
            counts.push(shown);
            signal.addEventListener("abort", () => {
              shown.stop();
            });
          }
          return entry;
        }),
      ),
      tools,
    ),
    main,
  );
  return {
    root,
    now: () => Promise.all(counts.map((one) => one.now())),
    waits: (n) => {
      waits(n);
    },
  };
}
