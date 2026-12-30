/**
 * program.ts — an app in the browser: its frame with the menu, the page its
 * address names, and what its acts ask and say.
 * @module
 */

import { effect } from "@cplieger/reactive";
import { el } from "@cplieger/reactive/dom";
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
}

const WORDS = {
  cancel: "Cancel",
  undo: "Undo",
  nowhere: "There is no such page",
};

/** How long a message stays that something can be taken back by, in ms. */
const UNDO_MS = 10_000;

/** Fills `host` with the app, until `signal` ends. */
export function start(host: HTMLElement, program: Program, signal: AbortSignal): void {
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
    send: (call, args, account) => send(call, args, { ...(account !== undefined && { account }) }),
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

  let open:
    { readonly name: string; readonly page: Page; readonly life: AbortController } | undefined;
  /** Whether the page that is open was shown to the router. */
  let isShown = false;
  const end = effect(() => {
    const { route } = router.current.value;
    const place = placeOf(route);
    const next = plan.pages.find(({ page }) => page === place?.page);
    if (place === undefined || next === undefined) {
      open?.life.abort();
      open = undefined;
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
    if (open?.name !== next.page) {
      open?.life.abort();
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
      open = { name: next.page, page, life };
      page.go(place.path, place.terms);
    } else {
      open.page.go(place.path, place.terms);
      router.shown({ root: main, title: document.title, inPlace: true });
    }
  });
  signal.addEventListener("abort", end);
}

/** The first page of the menu, which `/` opens where no page has it. */
const homeOf = (plan: Plan): string | undefined =>
  plan.pages.some((page) => page.at === "/") ? undefined : plan.menu[0]?.page;
