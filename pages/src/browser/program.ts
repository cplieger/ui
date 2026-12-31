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
import { closeDialog, installDialogs } from "@cplieger/ui/dialog";
import { leavePage } from "@cplieger/ui/form";
import { isBringing } from "@cplieger/ui/setup";
import { toast } from "@cplieger/ui/toast";
import { installTooltips } from "@cplieger/ui/tooltip";

import type { OwnName, PagePlan, Plan } from "../plan.ts";
import { runnerOf } from "./acts.ts";
import { addressesOf, FIRST_SECTION } from "./address.ts";
import { mayWith, type Behind, type Door } from "./door.ts";
import { hasReached, type Answer } from "./calls.ts";
import { choicesBy } from "./choices.ts";
import { frameOf } from "./frame.ts";
import { gateOf, waitIn } from "./gate.ts";
import { still, type Live } from "./live.ts";
import { lookOf } from "./look.ts";
import { lostIn, ownPage, type Own } from "./own.ts";
import type { firstIn as FirstIn } from "./own/first.ts";
import type { Waits } from "./own/needs.ts";
import type { SectionsSite } from "./own/sections.ts";
import { missingOf } from "./missing.ts";
import { pageOf, type Makers, type Page } from "./page.ts";
import { plainOf } from "./plain.ts";
import { fillIn, showOnce } from "./question.ts";
import { signOf } from "./sign.ts";
import { readsOf, type Depths } from "./reads.ts";
import { senderOf, type Endpoint, type Send, type Watch } from "./send.ts";
import type { App } from "./shown.ts";
import { teller, type Teller } from "./tell.ts";
import { toolsOf } from "./tools.ts";

export interface Program {
  readonly plan: Plan;
  /** Each call of the plan, by its name. */
  readonly endpoints: Readonly<Record<string, Endpoint>>;
  readonly makers: Makers;
  /** What loads the pages that ui draws by itself. */
  readonly own: Own;
  /** What keeps the lists right that the server speaks of, told to call the
   *  first of its two when somebody else may be there. All other calls, and all
   *  without it, are read at the start, after an act and when it is asked. */
  readonly live?: ((changed: () => void, signal: AbortSignal) => Live) | undefined;
  /** Who may come in. Without it the app is open to whoever reaches it. */
  readonly door?: ((behind: Behind) => Door) | undefined;
  /** Another `fetch`, for tests, and what loads another page. */
  readonly fetchFn?: typeof fetch;
  readonly load?: (address: string, how: "assign" | "replace") => void;
}

const WORDS = {
  cancel: "Cancel",
  undo: "Undo",
  waiting: "Waiting for the server",
  nowhere: "There is no such page",
  newer: "There is a new version of this page.",
  reload: "Reload",
};

/** How long the page waits to hear whether the app lacks something, in ms. */
const PATIENCE_MS = 3000;
/** How often it is looked whether the app is shown again, in ms. */
const HIDDEN_MS = 250;
/** An answer that comes faster than this has no message that one waits, in ms. */
const QUIET_MS = 400;
/** How long a message stays that something can be taken back by, in ms. */
const UNDO_MS = 10_000;
/** How often what waits is looked for while no news come, in ms. */
const PEEK_MS = 60_000;

/** Fills `host` with the app, until `signal` ends, once somebody is there. */
export function start(host: HTMLElement, program: Program, signal: AbortSignal): void {
  const shell = el("div");
  host.replaceChildren(shell);
  const messages = teller();
  /** Reads what the page shows once more. */
  let again: () => void = () => undefined;
  /** The dialogs that stood over the page. They are away while nobody is signed
   *  in, and come back for the same person, with what was typed and with a
   *  secret that is shown once. */
  const aside = new Set<HTMLDialogElement>();
  /** Takes what stands over the page away, and the messages. */
  const quiet = (): void => {
    messages.clear();
    for (const dialog of document.querySelectorAll<HTMLDialogElement>(
      "dialog[open]:not(#app-failed)",
    )) {
      aside.add(dialog);
      dialog.remove();
    }
  };
  const bringBack = (): void => {
    for (const dialog of aside) {
      dialog.open = false;
      document.body.append(dialog);
      dialog.showModal();
    }
    aside.clear();
  };
  /** Nobody comes back to them. */
  const forget = (): void => {
    for (const dialog of aside) {
      closeDialog(dialog);
    }
    aside.clear();
  };
  const { name } = program.plan;
  /** The title of the page. While it is hidden, nobody reads what it is of. */
  let title = name;
  const titled = (text: string): void => {
    title = text;
    document.title = shell.hidden ? name : text;
  };
  const watch: Watch = {
    account: () => door?.account(),
    changed: () => {
      door?.other();
    },
  };
  installDialogs({ signal });
  installTooltips({ signal });
  installAnnouncer({ signal });
  const { first } = program.plan;
  /** What the app cannot do without is asked for there, before its page. */
  let steps: HTMLElement | undefined;
  /** Something stood in front of the app, and took the focus along. */
  let wasGated = false;
  /** Where the focus was before that. */
  let held: Element | null | undefined;
  /** The home that is a program of its own, where a person wants to go. */
  let away = program.door === undefined ? homeIn(program.plan) : undefined;
  const loadFirst = program.own.first;
  const {
    load = (address: string, how: "assign" | "replace"): void => {
      location[how](address);
    },
  } = program;
  /** What the first start is made from, before the app is open. */
  const siteOf = (by: Door | undefined): SectionsSite => {
    const { plan, endpoints, fetchFn } = program;
    const send = senderOf(plan.calls, endpoints, messages, watch, signal);
    return {
      plan,
      words: plan.words,
      send: confirmedBy(send, plan.calls, by, messages),
      choices: choicesBy(send),
      account: watch.account,
      plain: plainOf({ wire: plan.wire, door: by, fetchFn }),
    };
  };
  /** Fills `panel` with the first start, or says that it did not come. */
  const setUp = async (
    panel: HTMLElement,
    more: Omit<Parameters<typeof FirstIn>[1], "name" | "plan" | "site" | "fetchFn">,
  ): Promise<void> => {
    if (first === undefined || loadFirst === undefined) {
      return;
    }
    const over = waitIn(panel);
    try {
      const { firstIn } = await loadFirst();
      over();
      if (!more.signal.aborted) {
        const { fetchFn } = program;
        firstIn(panel, { name, plan: first, site: siteOf(door), fetchFn, ...more });
      }
    } catch (error) {
      if (!more.signal.aborted) {
        lostIn(panel);
        reportError(error);
      }
    }
  };
  /** Asks for what the app cannot do without. Where the server does not say in
   *  time what that is, the page itself says what is wrong. */
  const complete = async (): Promise<void> => {
    if (first === undefined) {
      return;
    }
    const box = el("div", { className: "cp-gate" });
    shell.replaceChildren(box);
    const over = waitIn(box);
    const answer = await siteOf(door).send(
      "settings.sections",
      {},
      {
        // The home has sent the person here for the answer, so it is waited for.
        signal:
          away === undefined ? AbortSignal.any([signal, AbortSignal.timeout(PATIENCE_MS)]) : signal,
      },
    );
    over();
    box.remove();
    const missing = answer?.ok === true ? missingOf(answer.data, first.steps) : [];
    if (signal.aborted || (missing.length === 0 && !isBringing())) {
      return;
    }
    const life = new AbortController();
    const { root, panel } = gateOf(name, true);
    steps = root;
    root.hidden = shell.hidden;
    host.append(root);
    await new Promise<void>((end) => {
      const done = (): void => {
        // Nobody goes on while the sign-in stands over the steps.
        if (!root.hidden) {
          end();
        }
      };
      const until = AbortSignal.any([signal, life.signal]);
      setUp(panel, { door, missing, done, signal: until })
        .then(() => {
          if (wasGated) {
            panel.querySelector<HTMLElement>("h1")?.focus();
          }
        })
        .catch(reportError);
    });
    life.abort();
    root.remove();
    steps = undefined;
    wasGated = true;
  };
  const door = program.door?.({
    name,
    host,
    ...(first !== undefined &&
      loadFirst !== undefined && {
        setup: (panel, at) => {
          void setUp(panel, { account: at, done: at.done, signal: at.signal });
        },
      }),
    ...(program.plan.home === true && {
      home: (address: string) => {
        away = address;
      },
    }),
    hide: (isHidden) => {
      if (isHidden) {
        held ??= document.activeElement;
      }
      wasGated ||= isHidden;
      shell.hidden = isHidden;
      if (steps !== undefined) {
        steps.hidden = isHidden;
      }
      titled(title);
      if (isHidden) {
        quiet();
      } else {
        bringBack();
        again();
        if (held instanceof HTMLElement && held !== document.body && held.isConnected) {
          held.focus({ preventScroll: true });
        }
        held = undefined;
      }
    },
    reload: () => {
      forget();
      location.reload();
    },
    leave: (address) => {
      forget();
      load(address, "assign");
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
  signal.addEventListener("abort", () => {
    quiet();
    forget();
    shell.remove();
  });
  const come = async (): Promise<void> => {
    await door?.admit();
    await complete();
    if (signal.aborted) {
      return;
    }
    if (away !== undefined) {
      load(away, "replace"); // and this page is over
      return;
    }
    again = open(shell, program, { messages, titled, ...(door && { door, watch }), signal });
    if (wasGated) {
      shell.querySelector<HTMLElement>("#main")?.focus({ preventScroll: true });
    }
  };
  come().catch(reportError);
}

/** The home that is a program of its own, where it has led here for the first start
 *  of an app without accounts. */
function homeIn({ home, first }: Plan): string | undefined {
  const next = new URLSearchParams(location.search).get("next") ?? "";
  return home === true && first !== undefined && /^\/(?:\?|$)/u.test(next) ? next : undefined;
}

/** `send`, once more after a fresh sign-in where the server wants one. It gives no
 *  answer where the person gave none. */
const confirmedBy =
  (send: Send, calls: Plan["calls"], door: Door | undefined, messages: Teller) =>
  async (...[call, args, how]: Parameters<Send>): Promise<Answer | undefined> => {
    if (door === undefined || calls[call]?.reads === true) {
      return send(call, args, how);
    }
    const answer = await door.confirm((own) =>
      send(call, args, {
        ...how,
        signal: how.signal === undefined ? own : AbortSignal.any([own, how.signal]),
      }),
    );
    if (typeof answer === "string") {
      messages.tell({ kind: "danger", title: answer });
      return undefined;
    }
    return answer;
  };

/** The page that is open, with what the program keeps of it. */
interface Shown {
  readonly name: string;
  readonly page: Page;
  readonly life: AbortController;
  readonly fresh: () => Promise<boolean>;
  /** What the person may do can be something else now. */
  readonly renewed?: () => void;
  /** The path of the thing it is about, as a text. */
  about: string;
  address: string;
}

/** Opens the app in `host`. Answers what reads its page once more. */
function open(
  host: HTMLElement,
  program: Program,
  {
    messages,
    titled,
    door,
    watch,
    signal,
  }: {
    readonly messages: Teller;
    readonly titled: (title: string) => void;
    readonly door?: Door;
    readonly watch?: Watch;
    readonly signal: AbortSignal;
  },
): () => void {
  const { plan, makers } = program;
  const changed = (): void => {
    door?.ask();
  };
  const lists = program.live?.(changed, signal) ?? still;
  const live: Live = {
    show: (options) => (plan.calls[options.call]?.live === true ? lists : still).show(options),
  };
  // The router leaves in the address only what a page knows.
  const came = { path: location.pathname, search: location.search };
  let isTaken = false;
  const { routes, placeOf, routeOf, href } = addressesOf(plan.pages, plan.own);
  const app: App = { words: plan.words, looks: plan.looks, href };
  /** What the page is drawn into. What nobody may miss stands above it. */
  const stage = el("div");
  const main = el("main", { className: "cp-main", id: "main", tabIndex: -1 });
  const home = homeOf(plan);
  const router = startRouter({ routes, confirmLeave: leavePage, signal });
  const sender = senderOf(plan.calls, program.endpoints, messages, watch, signal);
  /** The server was away, and what the page shows is read again without anybody
   *  asking for it. */
  let isByItself = false;
  const isSeen = (): boolean => !host.hidden && document.visibilityState === "visible";
  const send: Send = async (call, args, how) => {
    const isPassive = isByItself && plan.calls[call]?.reads === true;
    const answer = await sender(call, args, { ...how, ...(isPassive && { passive: true }) });
    const isCancelled = !answer.ok && answer.failure === "cancelled";
    if (!isCancelled) {
      sign.heard(hasReached(answer));
    }
    return answer;
  };

  const confirmed = confirmedBy(send, plan.calls, door, messages);

  const choices = choicesBy(send);

  let shown: Shown | undefined;
  const run = runnerOf({
    app,
    choices,
    again: plan.again,
    signal,
    send: (call, args, account) => confirmed(call, args, account === undefined ? {} : { account }),
    page: () => {
      const now = shown;
      const about = now?.about;
      return {
        // Until somebody is let in, nothing is read for whoever that may be.
        fresh: () =>
          host.hidden ? Promise.resolve(false) : (now?.fresh() ?? Promise.resolve(true)),
        isLeft: () => now !== shown || about !== shown?.about,
      };
    },
    ask: ({ title, text, press, danger, facts }) =>
      ask(text ?? title, {
        ...(text !== undefined && { title }),
        confirmLabel: press,
        cancelLabel: WORDS.cancel,
        details: facts,
        ...(danger && { tone: "danger" }),
        signal,
      }),
    fillIn: (asking) => fillIn(asking, signal),
    showOnce: async (once) => {
      while (host.hidden && !signal.aborted) {
        await new Promise((over) => setTimeout(over, HIDDEN_MS));
      }
      await showOnce(once, signal);
    },
    say: ({ kind, title, undo }) => {
      const back = (): void => {
        undo?.().catch(reportError);
      };
      messages.tell({
        kind,
        title,
        ...(undo && {
          sticky: false,
          life: UNDO_MS,
          actions: [{ label: WORDS.undo, run: back }],
        }),
      });
    },
    wait: () => {
      const waiting = messages.tell({ title: WORDS.waiting, busy: true });
      return () => {
        waiting.dismiss();
      };
    },
    go: (address) => {
      const [path = "", search = ""] = address.split("?");
      router.go(routes.parse(path, search).route).catch(reportError);
    },
    copy: (text) => navigator.clipboard.writeText(text),
  });

  /** For the calls that ui's own pages name by their address. */
  const plain = (heard: (isReached: boolean) => void): ReturnType<typeof plainOf> =>
    plainOf({ wire: plan.wire, door, fetchFn: program.fetchFn, heard });
  /** Whether the server says its version. */
  const reach = (path: string) => async (): Promise<boolean> => {
    let isReached = false;
    const ask = plain((is) => {
      isReached = is;
    })(path);
    await ask({ method: "GET", path: "", passive: true, signal }).catch(() => undefined);
    return isReached;
  };
  const sign = signOf({
    plan,
    app,
    live,
    // It hears by itself what comes of its own call.
    send: sender,
    reach: plan.version === undefined ? undefined : reach(plan.version),
    again: async () => {
      isByItself = true;
      try {
        await (host.hidden ? undefined : (shown?.fresh ?? around)());
      } finally {
        isByItself = false;
      }
    },
    isSeen,
    signal,
  });
  const look = lookOf(signal);
  let isSigningOut = false;
  const signOut = async (from: Door): Promise<void> => {
    if (isSigningOut) {
      return;
    }
    isSigningOut = true;
    let left: Door | undefined;
    try {
      // What is typed stays until the server has said yes.
      await leavePage("/sign-in", signal, async () => {
        let waiting: ReturnType<Teller["tell"]> | undefined;
        const quietly = setTimeout(() => {
          waiting = messages.tell({ title: WORDS.waiting, busy: true });
        }, QUIET_MS);
        // Nobody types on while it is not known whether that is lost.
        frame.root.inert = true;
        const why = await from.signOut().finally(() => {
          frame.root.inert = false;
          clearTimeout(quietly);
          waiting?.dismiss();
        });
        if (why !== undefined) {
          messages.tell({ kind: "danger", title: why });
          return false;
        }
        left = from;
        return true;
      });
    } finally {
      isSigningOut = false;
    }
    left?.gone({ reason: "signed-out" });
  };
  const tools = toolsOf({
    sign: sign.tools,
    look,
    door,
    signOut: () => {
      if (door !== undefined) {
        signOut(door).catch(reportError);
      }
    },
    renewed: () => {
      shown?.renewed?.();
    },
    signal,
  });
  const frame = frameOf(plan, app, home, main, { live, send, tools, signal });
  main.append(el("div", { className: "cp-stack" }, sign.banner, stage));
  host.replaceChildren(frame.root);
  const around = (): Promise<unknown> =>
    Promise.all([
      frame.now(),
      sign.now(),
      waits?.then(
        ({ now }) => now(),
        () => undefined,
      ),
    ]);

  /** What waits for the person, for the numbers and for its page. */
  const waitsIn = async (
    { path, mute }: NonNullable<Plan["needs"]>,
    file: NonNullable<Own["needs"]>,
  ): Promise<Waits> => {
    const { waitsOf } = await file();
    let news: ReturnType<Live["show"]> | undefined;
    /** The reading that the last news have begun. */
    let last: Promise<unknown> | undefined;
    const isLive = plan.calls["needs.list"]?.live === true;
    const moved = (): void => {
      last = made.now();
      last.catch(reportError);
    };
    /** News that do not come any more are looked for. */
    const listen = (its: AbortSignal): void => {
      let isDeaf = false;
      news = lists.show({
        call: "needs.list",
        // It is read for the news alone. What came is read once more by its page.
        read: (reading) => send("needs.list", { limit: 1 }, { ...reading, passive: true }),
        draw: moved,
        clear: moved,
        onState: ({ is }) => {
          isDeaf = is === "behind";
        },
      });
      const peek = (): void => {
        if (isDeaf && isSeen()) {
          moved();
        }
      };
      const timer = setInterval(peek, PEEK_MS);
      document.addEventListener("visibilitychange", peek, { signal: its });
      its.addEventListener("abort", () => {
        clearInterval(timer);
        news?.stop();
      });
    };
    const made: Waits = waitsOf({
      plan,
      app,
      send: plain((isReached) => {
        sign.heard(isReached);
      })(path),
      on: isLive
        ? (_, its) => {
            listen(its);
          }
        : undefined,
      mayMute: () => mute !== undefined && mayWith(door, mute.right),
      signal,
    });
    return {
      ...made,
      now: async () => {
        // They end with a sign-in, and begin again when they are asked for.
        const came = await news?.now();
        await (came?.ok === true ? last : made.now());
      },
    };
  };

  /** How far each address was read, for whoever comes back to it. */
  const depths = new Map<string, Depths>();
  /** How the router hears that the page stands there, once. */
  let hear: ((title: string, isReady: boolean) => void) | undefined;

  /** A heading that came with what was read takes the focus from the page, if a
   *  person has not moved it meanwhile. */
  const focusHeading = (_: string, isReady: boolean): void => {
    if (isReady) {
      hear = undefined;
      if (document.activeElement === main || document.activeElement === document.body) {
        main.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
      }
    }
  };

  const shownAs = (text: string, isReady: boolean): void => {
    const title = `${text} · ${plan.name}`;
    titled(title);
    hear?.(title, isReady);
  };

  const waits = plan.needs && program.own.needs && waitsIn(plan.needs, program.own.needs);
  waits
    ?.then(({ count }) => {
      count(({ waiting }) => {
        sign.waits(waiting);
        frame.waits(waiting);
      }, signal);
    })
    .catch(reportError);

  const makeOwn = (name: OwnName): Shown => {
    const life = new AbortController();
    const root = el("div");
    stage.replaceChildren(root);
    const page = ownPage(root, name, {
      name: plan.name,
      version: plan.version,
      sections: {
        plan,
        words: plan.words,
        send: confirmed,
        choices,
        account: () => door?.account(),
        plain: plain((isReached) => {
          sign.heard(isReached);
        }),
      },
      look,
      door,
      own: program.own,
      waits,
      arrived: () => {
        // They are for the page the window came to, as long as it is there.
        const isHere = !isTaken && location.pathname === came.path;
        isTaken = true;
        return isHere ? came.search : undefined;
      },
      query: (section, params, isInPlace) => {
        const here = placeOf(router.current.value.route);
        if (here?.page === name && here.path["section"] === section) {
          const terms = Object.fromEntries(
            Object.keys(here.terms).map((term) => [term, params.get(term)]),
          );
          router.go(routeOf({ ...here, terms }), { replace: isInPlace }).catch(reportError);
        }
      },
      signAgain: () => {
        sign.now().catch(reportError);
      },
      titled: shownAs,
      signal: AbortSignal.any([signal, life.signal]),
    });
    const fresh = async (): Promise<boolean> => {
      page.again();
      await around();
      return true;
    };
    return { name, page, life, fresh, renewed: page.renewed, about: "", address: "" };
  };

  const make = (next: PagePlan): Shown => {
    const life = new AbortController();
    const own = AbortSignal.any([signal, life.signal]);
    const root = el("div");
    stage.replaceChildren(root);
    let fresh: Shown["fresh"] = () => Promise.resolve(true);
    const page = pageOf(root, next, {
      app,
      makers,
      run,
      choices,
      reads: (changed, moved) => {
        const reads = readsOf(next, { app, live, send, changed, moved, signal: own });
        fresh = async () => {
          const [hasCome] = await Promise.all([reads.now(), around()]);
          return hasCome;
        };
        return reads;
      },
      address: (terms, isNewStep) => {
        const here = placeOf(router.current.value.route);
        if (here !== undefined) {
          router.go(routeOf({ ...here, terms }), { replace: !isNewStep }).catch(reportError);
        }
      },
      titled: shownAs,
      signal: own,
    });
    return { name: next.page, page, life, fresh, about: "", address: "" };
  };

  const end = effect(() => {
    const { route, cause } = router.current.value;
    const place = placeOf(route);
    const mine = plan.own.find((name) => name === place?.page);
    const next = plan.pages.find(({ page }) => page === place?.page);
    if (shown !== undefined) {
      depths.set(shown.address, shown.page.depths());
    }
    const page = next ?? mine;
    if (place === undefined || page === undefined) {
      shown?.life.abort();
      shown = undefined;
      if (home !== undefined && "path" in route && route.path === "/") {
        router
          .go(routeOf({ page: home, path: {}, terms: {} }), { replace: true })
          .catch(reportError);
        return;
      }
      const root = el("div", { className: "cp-stack" }, el("h1", { tabIndex: -1 }, WORDS.nowhere));
      stage.replaceChildren(root);
      const title = `${WORDS.nowhere} · ${plan.name}`;
      router.shown({ root, title });
      titled(title);
      return;
    }
    if (mine === "settings" && place.path["section"] === undefined) {
      const path = { section: FIRST_SECTION };
      router.go(routeOf({ ...place, path }), { replace: true }).catch(reportError);
      return;
    }
    isTaken ||= mine === undefined;
    if (shown?.name !== place.page) {
      shown?.life.abort();
      shown = typeof page === "string" ? makeOwn(page) : make(page);
    }
    // The settings stay one page, and look after the focus in it themselves.
    const about = mine ?? JSON.stringify(place.path);
    const inPlace = shown.about === about;
    // Whoever comes back finds the same rows and the same place, so the place
    // is given back once the rows are there.
    const isBack = cause === "pop" || cause === "load";
    const before = document.activeElement;
    hear = (title, isReady) => {
      if (isReady || !isBack) {
        hear = isReady ? undefined : focusHeading;
        const { activeElement: now } = document;
        router.shown({ root: main, title, inPlace });
        markEntries(frame.root);
        titled(title);
        // It stays where a person has put it while the page was on its way.
        if (now instanceof HTMLElement && ![before, main, document.body].includes(now)) {
          now.focus({ preventScroll: true });
        }
      }
    };
    shown.about = about;
    shown.address = routes.href(route);
    shown.page.go(place.path, place.terms, isBack ? depths.get(shown.address) : undefined);
  });
  signal.addEventListener("abort", end);
  return () => {
    (shown?.fresh ?? around)().catch(reportError);
  };
}

/** Marks the entry of the page that is open, whatever is set in its address: the
 *  router marks only a link to all of it. */
function markEntries(root: HTMLElement): void {
  for (const entry of root.querySelectorAll<HTMLAnchorElement>(".cp-nav a, .cp-settings-nav a")) {
    if (entry.search === "" && entry.pathname === location.pathname) {
      entry.setAttribute("aria-current", "page");
    }
  }
}

/** The first page of the menu, which `/` opens where nothing else has it. */
const homeOf = (plan: Plan): string | undefined =>
  plan.home === true || plan.pages.some((page) => page.at === "/") ? undefined : plan.menu[0]?.page;
