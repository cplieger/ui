/**
 * sign.ts — the sign at the right end of the header: whether something is wrong
 * in the app, as its server says it, and whether the server can be reached.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import { number } from "@cplieger/ui/format";
import { createHeaderStatus, type StatusCondition } from "@cplieger/ui/header-status";

import type { Plan } from "../plan.ts";
import { hasReached } from "./calls.ts";
import { sentenceOf, wordOf } from "./facts.ts";
import type { Live } from "./live.ts";
import type { Send } from "./send.ts";
import type { App } from "./shown.ts";
import { argsOf, at, plain } from "./values.ts";

const WORDS = {
  looking: "Looking…",
  /** The server is there, and nobody has said more than that. */
  connected: "Connected",
  unread: "How the app is could not be read just now.",
  waits: (n: number) => (n === 1 ? "1 thing waits for you" : `${number(n)} things wait for you`),
};
const PANEL = "app-sign";
/** How often it is asked where the server does not say by itself that it has
 *  changed, in ms. */
const EVERY_MS = 60_000;
/** How often it is asked while the server is away, in ms. */
const RETRY_MS = 30_000;
/** After this time without an answer the server counts as away, in ms. Live lists
 *  give a reading up after ten seconds. */
const ANSWER_MS = 8000;

interface SignOptions {
  readonly plan: Plan;
  readonly app: App;
  readonly live: Live;
  readonly send: Send;
  /** Asks the server for something small and says whether it has answered, for
   *  an app that does not say how it is. Without it every call decides that. */
  readonly reach?: (() => Promise<boolean>) | undefined;
  /** Reads what is on the page once more, since the server was away. */
  readonly again: () => Promise<unknown>;
  /** Whether somebody can see the page now. */
  readonly isSeen: () => boolean;
  readonly signal: AbortSignal;
}
interface Sign {
  /** The button and its panel. */
  readonly tools: readonly HTMLElement[];
  /** What nobody may miss stands here, above every page. */
  readonly banner: HTMLElement;
  /** Told of each other call whether the server has answered it. */
  readonly heard: (isReached: boolean) => void;
  /** Told how many things wait for the person. */
  readonly waits: (n: number) => void;
  readonly now: () => Promise<unknown>;
}

export function signOf(options: SignOptions): Sign {
  const { plan, app, live, send, reach, again, isSeen, signal } = options;
  const { status, needs } = plan;
  const isLive = status !== undefined && plan.calls[status.call]?.live === true;
  const button = el("button", {
    type: "button",
    className: "cp-header-status",
    popovertarget: PANEL,
  }) as HTMLButtonElement;
  const panel = el("div", {
    className: "cp-popover cp-status-panel",
    "data-variant": "panel",
    popover: "auto",
    id: PANEL,
  });
  const banner = el("div", { className: "cp-stack", "data-gap": "tight", hidden: true });
  const pill = createHeaderStatus({ button, panel, banner });

  /** What the server said last, until it is of somebody else or of nobody. */
  let said: readonly StatusCondition[] | undefined;
  let isRefused = false;
  let isThere = false;
  let isLost = false;
  /** The news do not come, though the server may answer. */
  let isDeaf = false;
  let waiting = 0;
  const show = (): void => {
    pill.update({
      // What was wrong before a refusal may be so still. That all was good is no
      // longer known.
      conditions: said ?? [],
      work: [],
      ...((said === undefined || isRefused) && {
        unsaid: isRefused || (status === undefined && isThere) ? WORDS.connected : WORDS.looking,
      }),
      notices: [
        ...(isRefused ? [{ id: "unread", title: WORDS.unread }] : []),
        ...(waiting > 0 && needs !== undefined
          ? [
              {
                id: "waits",
                title: WORDS.waits(waiting),
                href: app.href({ page: needs.page, with: {} }, {}) ?? "/",
              },
            ]
          : []),
      ],
      ...((isRefused || isLost) && {
        reconnect: () => {
          look().catch(reportError);
        },
      }),
    });
  };

  /** Told by the one call that decides it. */
  const line = (isUp: boolean): void => {
    const isNews = isLost === isUp;
    isThere ||= isUp;
    isLost = !isUp;
    show();
    if (isNews) {
      pill.connection(isUp ? "live" : "lost");
      if (isUp) {
        again().catch(reportError);
      }
    }
  };
  const conditionsIn = (data: unknown): readonly StatusCondition[] => {
    const all = at(data, "/conditions");
    return (Array.isArray(all) ? all : []).map((one) => conditionOf(one, plan, app));
  };
  let askedAt = 0;
  const shown =
    status &&
    live.show({
      call: status.call,
      read: async (reading) => {
        askedAt = Date.now();
        // Nobody asked for it, so it keeps no sign-in alive.
        const answer = await send(status.call, argsOf(status.args, {}), {
          ...reading,
          passive: true,
          timeoutMs: ANSWER_MS,
        });
        if (answer.ok) {
          // Before the sign says that the server is back.
          said = conditionsIn(answer.data);
        }
        if (answer.ok || answer.failure !== "cancelled") {
          const isReached = hasReached(answer);
          isRefused = isReached && !answer.ok;
          line(isReached);
        }
        return answer;
      },
      draw: () => undefined,
      clear: () => {
        said = undefined;
        show();
      },
      onState: ({ is }) => {
        const wasDeaf = isDeaf;
        isDeaf = isLive && is === "behind";
        if (isDeaf && !wasDeaf) {
          look().catch(reportError);
        }
      },
    });

  let looking: Promise<unknown> | undefined;
  /** Asks whether the server is there, and how the app is. */
  function look(): Promise<unknown> {
    const once = async (): Promise<void> => {
      askedAt = Date.now();
      if (shown !== undefined) {
        await shown.now();
      } else if (reach !== undefined) {
        line(await reach());
      } else if (isLost) {
        await again();
      }
    };
    looking ??= once().finally(() => {
      looking = undefined;
    });
    return looking;
  }

  const tick = (): void => {
    const isOwed = isLost || !isLive || isDeaf;
    // A timer is a little early or late.
    const wait = (isLost ? RETRY_MS : EVERY_MS) - RETRY_MS / 2;
    if (isOwed && isSeen() && Date.now() - askedAt >= wait) {
      look().catch(reportError);
    }
  };
  const timer = setInterval(tick, RETRY_MS);
  document.addEventListener("visibilitychange", tick, { signal });
  signal.addEventListener("abort", () => {
    clearInterval(timer);
    shown?.stop();
    pill.destroy();
  });
  show();
  if (shown === undefined) {
    look().catch(reportError);
  }
  return {
    tools: [button, panel],
    banner,
    heard: (isReached) => {
      // One slow call does not say that the server is away, nor one that came
      // through that it is back for good.
      if (shown === undefined && reach === undefined) {
        line(isReached);
      } else if (isReached === isLost) {
        look().catch(reportError);
      }
    },
    waits: (n) => {
      waiting = n;
      show();
    },
    now: () => (shown === undefined ? Promise.resolve() : look()),
  };
}

/** A condition of the server in the app's words. One that came later than this
 *  page stands there by its code. */
function conditionOf(one: unknown, { conditions }: Plan, app: App): StatusCondition {
  const code = plain(at(one, "/code"));
  const { go, urgent } = conditions[code] ?? {};
  const facts = at(one, "/facts");
  const [since, seen] = ["/since", "/seen"].map((path) => {
    const moment = Date.parse(plain(at(one, path) ?? ""));
    return Number.isNaN(moment) ? undefined : moment;
  });
  const href = go && app.href(go, { row: one });
  return {
    id: `${code} ${plain(at(one, "/id") ?? "")}`,
    level: at(one, "/level") === "problem" ? "problem" : "warning",
    title: sentenceOf(wordOf(app.words, `conditions.${code}`, facts) ?? code, {
      ...(facts as object | undefined),
      id: at(one, "/id"),
    }),
    ...(urgent === true && { urgent }),
    ...(since !== undefined && { since }),
    ...(seen !== undefined && { seen }),
    ...(href !== undefined && { href }),
  };
}
