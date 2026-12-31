/**
 * sign.ts — the sign at the right end of the header: whether something is wrong
 * in the app, as its server says it, and whether the server can be reached.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import { bytes, date, duration, number } from "@cplieger/ui/format";
import { createHeaderStatus, type StatusCondition } from "@cplieger/ui/header-status";
import { textOf, type Thing } from "@cplieger/ui/list";

import type { Plan } from "../plan.ts";
import type { Live } from "./live.ts";
import type { Send } from "./send.ts";
import type { App } from "./shown.ts";
import { argsOf, at, isMissing, plain } from "./values.ts";
import { say } from "./words.ts";

const WORDS = {
  looking: "Looking…",
  /** For an app that does not say how it is. */
  connected: "Connected",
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
  const show = (): void => {
    begun().update({ conditions, work: [], reconnect });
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
  return { tools: [button, panel], banner, heard: link, now };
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

/** `sentence` with the facts of a condition at their names. */
function sentenceOf(sentence: string, facts: unknown): string {
  const all = Object.entries(typeof facts === "object" && facts !== null ? facts : {});
  return textOf(
    say(
      sentence,
      Object.fromEntries(all.map(([name, value]) => [name, factOf(name, value)])),
      Object.fromEntries(all.map(([name, value]) => [name, Number(value)])),
    ),
  );
}

/** A fact as a person reads it: its name ends with what it is. */
function factOf(name: string, value: unknown): Thing {
  if (isMissing(value)) {
    return "";
  }
  if (typeof value === "number") {
    return name.endsWith("_bytes")
      ? bytes(value)
      : name.endsWith("_ms")
        ? duration(value)
        : number(value);
  }
  const moment = name.endsWith("_at") ? Date.parse(plain(value)) : Number.NaN;
  return Number.isNaN(moment) ? plain(value) : date(moment, "near");
}
