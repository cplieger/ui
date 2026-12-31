/**
 * sign.ts — the sign at the right end of the header: whether something is wrong
 * in the app, as its server says it, and whether the server can be reached.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import { number } from "@cplieger/ui/format";
import { createHeaderStatus, type StatusCondition } from "@cplieger/ui/header-status";

import { OWN, type Plan } from "../plan.ts";
import { sentenceOf } from "./facts.ts";
import type { Live } from "./live.ts";
import type { Send } from "./send.ts";
import type { App } from "./shown.ts";
import { argsOf, at, plain } from "./values.ts";

const WORDS = {
  looking: "Looking…",
  /** For an app that does not say how it is. */
  connected: "Connected",
  waits: (n: number) => (n === 1 ? "1 thing waits for you" : `${number(n)} things wait for you`),
};
const PANEL = "app-sign";
/** How often it is asked where the server does not say by itself that it has
 *  changed, in ms. */
const EVERY_MS = 60_000;

interface SignOptions {
  readonly plan: Plan;
  readonly app: App;
  readonly live: Live;
  readonly send: Send;
  /** Whether somebody can see the page now. */
  readonly isSeen: () => boolean;
  readonly signal: AbortSignal;
}
interface Sign {
  /** The button and its panel. */
  readonly tools: readonly HTMLElement[];
  /** What nobody may miss stands here, above every page. */
  readonly banner: HTMLElement;
  /** Told of each answer: whether one came at all. */
  readonly heard: (isReached: boolean) => void;
  /** Told how many things wait for the person. */
  readonly waits: (n: number) => void;
  readonly now: () => Promise<unknown>;
}

export function signOf({ plan, app, live, send, isSeen, signal }: SignOptions): Sign {
  const { status } = plan;
  const words = el("span", {}, status === undefined ? WORDS.connected : WORDS.looking);
  const button = el(
    "button",
    { type: "button", className: "cp-header-status", popovertarget: PANEL },
    words,
  ) as HTMLButtonElement;
  const panel = el("div", {
    className: "cp-popover cp-status-panel",
    "data-variant": "panel",
    popover: "auto",
    id: PANEL,
  });
  const banner = el("div", { className: "cp-stack", "data-gap": "tight", hidden: true });

  // Before the first answer nobody knows how the app is, and nothing says it.
  let pill: ReturnType<typeof createHeaderStatus> | undefined;
  let isLost = false;
  const begun = (): NonNullable<typeof pill> =>
    (pill ??= createHeaderStatus(
      { button, panel, banner },
      status === undefined ? { words: { ok: WORDS.connected } } : {},
    ));
  const reconnect = (): void => {
    now().catch(reportError);
  };
  let conditions: readonly StatusCondition[] = [];
  let waiting = 0;
  const show = (): void => {
    begun().update({
      conditions,
      work: [],
      notices:
        waiting === 0 ? [] : [{ id: "waits", title: WORDS.waits(waiting), href: OWN.needs[0] }],
      reconnect,
    });
  };
  const link = (isUp: boolean): void => {
    if (isLost === isUp) {
      isLost = !isUp;
      if (pill === undefined) {
        show();
      }
      begun().connection(isUp ? "live" : "lost");
    }
  };

  const shown =
    status &&
    live.show({
      call: status.call,
      // Nobody asked for it, so it keeps no sign-in alive.
      read: (reading) => send(status.call, argsOf(status.args, {}), { ...reading, passive: true }),
      draw: (data) => {
        const all = at(data, "/conditions");
        conditions = (Array.isArray(all) ? all : []).map((one) => conditionOf(one, plan, app));
        show();
        link(true);
      },
      clear: () => {
        conditions = [];
        show();
      },
      onState: ({ is }) => {
        link(is !== "behind");
      },
    });
  if (status === undefined) {
    show();
  }
  const now = async (): Promise<unknown> => shown?.now();
  if (shown !== undefined && plan.calls[status?.call ?? ""]?.live !== true) {
    const timer = setInterval(() => {
      if (isSeen()) {
        reconnect();
      }
    }, EVERY_MS);
    signal.addEventListener("abort", () => {
      clearInterval(timer);
    });
  }
  signal.addEventListener("abort", () => {
    shown?.stop();
    pill?.destroy();
  });
  return {
    tools: [button, panel],
    banner,
    heard: link,
    waits: (n) => {
      waiting = n;
      if (pill !== undefined) {
        show();
      }
    },
    now,
  };
}

/** A condition of the server in the app's words. One that came later than this
 *  page stands there by its code. */
function conditionOf(one: unknown, { conditions }: Plan, app: App): StatusCondition {
  const code = plain(at(one, "/code"));
  const { go, urgent } = conditions[code] ?? {};
  const [since, seen] = ["/since", "/seen"].map((path) => {
    const moment = Date.parse(plain(at(one, path) ?? ""));
    return Number.isNaN(moment) ? undefined : moment;
  });
  const href = go && app.href(go, { row: one });
  return {
    id: `${code} ${plain(at(one, "/id") ?? "")}`,
    level: at(one, "/level") === "problem" ? "problem" : "warning",
    title: sentenceOf(app.words[`conditions.${code}`] ?? code, at(one, "/facts")),
    ...(urgent === true && { urgent }),
    ...(since !== undefined && { since }),
    ...(seen !== undefined && { seen }),
    ...(href !== undefined && { href }),
  };
}
