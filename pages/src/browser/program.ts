/**
 * program.ts — an app in the browser: its frame with the menu, the page its
 * address names, and what its acts ask and say.
 * @module
 */

import { effect } from "@cplieger/reactive";
import { el } from "@cplieger/reactive/dom";
import { configureClient } from "@cplieger/reactive/fetch";
import { startRouter } from "@cplieger/reactive/router";
import { installAnnouncer } from "@cplieger/ui/announce";
import { ask } from "@cplieger/ui/ask";
import { installDialogs } from "@cplieger/ui/dialog";
import { leavePage } from "@cplieger/ui/form";
import { toast } from "@cplieger/ui/toast";
import { installTooltips } from "@cplieger/ui/tooltip";

import type { Plan } from "../plan.ts";
import { runnerOf, type Around } from "./acts.ts";
import { addressesOf } from "./address.ts";
import type { Behind, Door } from "./door.ts";
import type { Answer } from "./calls.ts";
import { frameOf } from "./frame.ts";
import { still, type Live } from "./live.ts";
import { pageOf, type Makers, type Page } from "./page.ts";
import { readsOf } from "./reads.ts";
import { senderOf, type Endpoint } from "./send.ts";
import type { App } from "./shown.ts";

export interface Program {
  readonly plan: Plan;
  /** Each call of the plan, by its name. */
  readonly endpoints: Readonly<Record<string, Endpoint>>;
  readonly makers: Makers;
  /** What keeps the lists right. Without it a page reads at the start, after
   *  its own acts and when it is asked. */
  readonly live?: Live;
  /** Who may come in. Without it the app is open to whoever reaches it. */
  readonly door?: (behind: Behind) => Door;
  /** Another `fetch`, for tests. */
  readonly fetchFn?: typeof fetch;
}

const WORDS = {
  cancel: "Cancel",
  undo: "Undo",
  nowhere: "There is no such page",
  newer: "There is a new version of this page.",
  reload: "Reload",
};

/** How long a message stays that something can be taken back by, in ms. */
const UNDO_MS = 10_000;

/** Fills `host` with the app, until `signal` ends, once somebody is there. */
export function start(host: HTMLElement, program: Program, signal: AbortSignal): void {
  const shell = el("div");
  host.replaceChildren(shell);
  /** Reads what the page shows once more. */
  let again: () => void = () => undefined;
  const door = program.door?.({
    name: program.plan.name,
    host,
    hide: (isHidden) => {
      shell.hidden = isHidden;
      if (!isHidden) {
        again();
      }
    },
    signal,
  });
  configureClient({
    ...(program.fetchFn && { fetchFn: program.fetchFn }),
    ...(door && {
      authLostCodes: door.lost,
      onAuthLost: () => {
        door.ask();
      },
    }),
    onWireChanged: () => {
      const run = (): void => {
        location.reload();
      };
      toast({ kind: "info", title: WORDS.newer, actions: [{ label: WORDS.reload, run }] });
    },
  });
  if (door === undefined) {
    open(shell, program, undefined, signal);
    return;
  }
  door
    .admit()
    .then(() => {
      again = open(shell, program, door, signal);
    })
    .catch(reportError);
}

/** Opens the app in `host`. Answers what reads its page once more. */
function open(
  host: HTMLElement,
  program: Program,
  door: Door | undefined,
  signal: AbortSignal,
): () => void {
  const { plan, makers, live = still } = program;
  const { routes, placeOf, routeOf, href } = addressesOf(plan.pages);
  const app: App = { words: plan.words, looks: plan.looks, href };
  installDialogs({ signal });
  installTooltips({ signal });
  installAnnouncer({ signal });
  const main = el("main", { className: "cp-main", id: "main", tabIndex: -1 });
  const home = homeOf(plan);
  const router = startRouter({ routes, confirmLeave: leavePage, signal });
  const send = senderOf(plan.calls, program.endpoints, signal);

  let fresh: Around["fresh"] = () => Promise.resolve();
  const run = runnerOf({
    app,
    again: plan.again,
    send: async (call, args, account) => {
      const once = (own: AbortSignal): Promise<Answer> =>
        send(call, args, { signal: own, ...(account !== undefined && { account }) });
      if (door === undefined || plan.calls[call]?.reads === true) {
        return once(signal);
      }
      const answer = await door.confirm(once);
      if (typeof answer === "string") {
        toast({ kind: "danger", title: answer });
        return undefined;
      }
      return answer;
    },
    fresh: () => fresh(),
    ask: ({ title, text, press, danger, facts }) =>
      ask(text ?? title, {
        ...(text !== undefined && { title }),
        confirmLabel: press,
        cancelLabel: WORDS.cancel,
        details: facts,
        ...(danger && { tone: "danger" }),
        signal,
      }),
    say: ({ kind, title, undo }) => {
      toast({
        kind,
        title,
        ...(undo && {
          sticky: false,
          life: UNDO_MS,
          actions: [
            {
              label: WORDS.undo,
              run: () => {
                undo().catch(reportError);
              },
            },
          ],
        }),
      });
    },
    go: (address) => {
      const [path = "", search = ""] = address.split("?");
      router.go(routes.parse(path, search).route).catch(reportError);
    },
    copy: (text) => navigator.clipboard.writeText(text),
  });

  host.replaceChildren(frameOf(plan, app, home, main, { live, send, signal }));

  let shown:
    { readonly name: string; readonly page: Page; readonly life: AbortController } | undefined;
  /** Whether the page that is open was shown to the router. */
  let isShown = false;
  const end = effect(() => {
    const { route } = router.current.value;
    const place = placeOf(route);
    const next = plan.pages.find(({ page }) => page === place?.page);
    if (place === undefined || next === undefined) {
      shown?.life.abort();
      shown = undefined;
      if (home !== undefined && "path" in route && route.path === "/") {
        router
          .go(routeOf({ page: home, path: {}, terms: {} }), { replace: true })
          .catch(reportError);
        return;
      }
      const root = el("div", { className: "cp-stack" }, el("h1", { tabIndex: -1 }, WORDS.nowhere));
      main.replaceChildren(root);
      router.shown({ root, title: `${WORDS.nowhere} · ${plan.name}` });
      return;
    }
    if (shown?.name !== next.page) {
      shown?.life.abort();
      const life = new AbortController();
      const own = AbortSignal.any([signal, life.signal]);
      const root = el("div");
      main.replaceChildren(root);
      isShown = false;
      const page = pageOf(root, next, {
        app,
        makers,
        run,
        reads: (changed) => {
          const reads = readsOf(next, {
            app,
            live,
            send: (call, args, reading) => send(call, args, reading),
            changed,
            signal: own,
          });
          fresh = () => reads.now();
          return reads;
        },
        address: (terms, isNewStep) => {
          const here = placeOf(router.current.value.route);
          if (here !== undefined) {
            router.go(routeOf({ ...here, terms }), { replace: !isNewStep }).catch(reportError);
          }
        },
        titled: (title) => {
          const whole = `${title} · ${plan.name}`;
          if (isShown) {
            document.title = whole;
          } else {
            isShown = true;
            router.shown({ root, title: whole });
          }
        },
        signal: own,
      });
      shown = { name: next.page, page, life };
      page.go(place.path, place.terms);
    } else {
      shown.page.go(place.path, place.terms);
      router.shown({ root: main, title: document.title, inPlace: true });
    }
  });
  signal.addEventListener("abort", end);
  return () => {
    fresh().catch(reportError);
  };
}

/** The first page of the menu, which `/` opens where no page has it. */
const homeOf = (plan: Plan): string | undefined =>
  plan.pages.some((page) => page.at === "/") ? undefined : plan.menu[0]?.page;
