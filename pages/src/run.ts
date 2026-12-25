/**
 * run.ts: runs an app's page: its frame, its addresses, one connection that
 * says what changed, its calls, and what it says when something is wrong.
 * @module
 */

import { announce, installAnnouncer } from "../../src/feedback/announce/announce.js";
import { createTheme } from "../../src/core/theme/theme.js";
import { installDialogs } from "../../src/overlays/dialog/dialog.js";
import { installPress } from "../../src/core/press/press.js";
import { installRowActions } from "../../src/data/list-row/list-row.js";
import { installTooltips } from "../../src/overlays/tooltip/tooltip.js";
import { notice } from "../../src/feedback/notice/notice.js";
import { accountView } from "./account.js";
import { watchAlive } from "./alive.js";
import { place, type Place } from "./address.js";
import type { Drawn } from "./icons.js";
import { button, glyph, h, iconButton, link, wholePage, type Child } from "./draw.js";
import { at } from "./entry.js";
import type { Answer, Api, Change, Screen, Shape } from "./screens.js";
import { bell, hasMessages, messagesView } from "./messages.js";
import { followPresses, followShortcuts } from "./device.js";
import { begins } from "./first.js";
import { keyView } from "./keys.js";
import { markProblems } from "./problems.js";
import { letGo } from "./secrets.js";
import { fromService, gate, signIn, troubleOf } from "./sign-in.js";
import { partsOf, settingsView } from "./settings.js";
import { checkWays } from "./ways.js";
import { langOf, speech, type Speech } from "./speech.js";
import { english, type LibraryWords } from "./words.en.js";
import type { Values } from "./words.js";

export interface App {
  readonly name: string;
  /** The letter of the app's mark. */
  readonly letter: string;
  readonly api: Api;
  readonly words: Readonly<Record<string, string>>;
  /** The screens by name, the first one at the start. */
  readonly screens: Readonly<Record<string, Screen>>;
  /** For an app that draws its own pages: the ready pages alone, all under
   *  this address, such as `/account`. Every other address is the app's. */
  readonly beside?: string;
  /** Pages elsewhere where one gets what a setting asks for, by the word of
   *  the link: `set.sites.key.get`. `screensFor` makes them. */
  readonly links?: Readonly<Record<string, string>>;
  /** The parts of its settings an app needs at first, in this order: a new
   *  app begins with them, one step for each. `screensFor` makes it. */
  readonly first?: readonly string[];
  /** Asked every minute: whether somebody is there although they press
   *  nothing, as while a film plays. */
  readonly alive?: () => boolean;
}

/** What a view gets from the page around it. */
export interface Page {
  readonly app: App;
  readonly lang: string;
  readonly said: Speech;
  /** A sentence of the word files, filled. */
  say(key: string, values?: Values): string;
  /** The word for a known value of a field, or the value itself. */
  word(type: string | undefined, value: string): string;
  /** What to tell a person about an answer that is no success. */
  why(a: Answer): string;
  /** The HTTP status of a refusal the app knows, else 500. */
  status(code: string): number;
  /** Whether the person may use a call. */
  may(call: string): boolean;
  send(
    call: string,
    input: object,
    options?: { signal?: AbortSignal; tag?: string },
  ): Promise<Answer>;
  /** Reads something nobody asked for: no sign-in comes when it is refused. */
  look(call: string, input?: object): Promise<Answer>;
  /** The number of whoever is signed in. */
  person(): string | undefined;
  /** Whether somebody was at the page within the last minute. */
  active(): boolean;
  /** Runs `then` at once while somebody is there, else when they are back. */
  whenActive(then: () => void): void;
  /** Somebody is there although they press nothing, for as long as `is` says
   *  so, as while a film plays. */
  here(is: () => boolean, signal: AbortSignal): void;
  /** Runs `read` when something changed that `call` shows: with its id, or
   *  with none when everything may have. */
  hear(call: string, read: (id?: string) => void, signal: AbortSignal): void;
  /** The fields of what a call gives, or of one item of its list. */
  fields(call: string): Readonly<Record<string, Shape>>;
  /** The fields of a shape, behind its name. */
  shape(s: Shape | undefined): Readonly<Record<string, Shape>>;
  /** What a list's shape holds. */
  items(s: Shape | undefined): Shape | undefined;
  /** Writes the view's filters and sorting into the address. */
  address(query: URLSearchParams): void;
  /** A link back to a place: to where the person stood there, when they came
   *  from it. */
  back(to: Place, ...kids: readonly Child[]): HTMLAnchorElement;
  /** Whether the person is an admin, for what only admins are offered. */
  admin(): boolean;
  /** Goes to a place of the app. */
  go(to: string): void;
  /** Where the ready pages stand. */
  readonly settings: string;
  /** Where the pages of one's own account stand. */
  readonly account: string;
  /** The person signed out: the page begins again, here and in every tab. */
  left(): void;
  /** Fills in an entry's number: `/titles/:id`. */
  at(screen: string, id: string): ReturnType<typeof place>;
}
export interface View {
  readonly root: HTMLElement;
  readonly rail?: HTMLElement;
  readonly title: string;
  /** What a way back needs to stand where it stood. */
  keep?(): unknown;
  /** Asks before unsaved work is lost; true lets the person go. */
  leave?(): Promise<boolean>;
  readonly unsaved?: () => boolean;
}
export type Draw<S> = (
  page: Page,
  screen: S,
  url: URL,
  id: string | undefined,
  signal: AbortSignal,
  kept: unknown,
) => View;

/** What no page can do without. Asked for by what a browser can, not by its
 *  name: an older one that has it all is not turned away. */
const works = (): boolean =>
  ["navigation", "URLPattern", "CSSScopeRule"].every((x) => x in globalThis) &&
  CSS.supports("color", "contrast-color(red)") &&
  CSS.supports("color", "light-dark(red, red)");

export function start(app: App): void {
  if (!works()) {
    return; // the words in the html file stay, and say what is needed
  }
  checkWays(app.screens);
  const { api, beside } = app;
  /** The addresses of the ready pages, the same in every app. */
  const mineAt = beside ?? "/account";
  const settingsAt = `${beside ?? ""}/settings`;
  const inside = (path: string, at: string): boolean => path === at || path.startsWith(`${at}/`);
  const lang = langOf();
  const html = document.documentElement;
  html.lang = lang;
  html.dir = lang === "ar-XB" ? "rtl" : "ltr";
  html.classList.add("cp");
  html.dataset["routerLinks"] = ""; // links ask before unsaved work through this file

  const said = speech({ ...english, ...app.words }, lang);
  const { say, why } = said;
  const words = (key: keyof LibraryWords, values?: Values): string => say(key, values);

  let rights: ReadonlySet<string> = new Set();
  /** Until then a guarded press needs no new sign-in. */
  let freshUntil = 0;
  let someone:
    { readonly name: string; readonly id: number | undefined; readonly admin: boolean } | undefined;
  const heard = new Set<{
    readonly kinds: readonly string[];
    readonly read: (id?: string) => void;
  }>();
  let view: View | undefined;
  let ending = new AbortController();
  const kept = new Map<string, unknown>();

  const named = (s: Shape | undefined): Shape | undefined =>
    s?.r === undefined ? s : named(api.SHAPES[s.r]);
  /** What a call gives, or one item of the list it gives. */
  const thing = (call: string): Shape | undefined => {
    const out = named(api.CALLS[call]?.out);
    const items = out?.f?.["items"];
    return items === undefined ? out : named(items.i);
  };
  /** A way that is not gone, for unsaved changes or a newer way, is no fault. */
  const under = ({ committed, finished }: NavigationResult): void => {
    committed?.catch(() => undefined);
    finished?.catch(() => undefined);
  };
  /** Goes to a step of the history. */
  const travel = (key: string): void => {
    under(navigation.traverseTo(key));
  };
  /** What says that somebody is there who presses nothing. */
  const reasons = new Set<() => boolean>();
  const page: Page = {
    app,
    lang,
    said,
    say,
    why,
    status: (code) => api.CODES[code]?.status ?? 500,
    word: said.word,
    may: (call) => {
      const needs = api.CALLS[call]?.needs;
      return (
        needs === "public" || needs === "signed_in" || (needs !== undefined && rights.has(needs))
      );
    },
    send: async (call, input, options) => {
      const once = async (): Promise<Answer> =>
        (await api.call(call as never, input as never, options)) as Answer;
      const a = await once();
      if (a.ok) {
        // The sign-in ended while this was on its way: it is for whoever sent
        // it, and waits until they are back. For somebody else it never comes.
        await asking;
        return a;
      }
      if (a.code === "other_version") {
        newer();
      }
      if (a.code === "other_caller") {
        anew();
      }
      // Both refusals mean that nothing was done, so the same call may go
      // again: the only case in which the page repeats one.
      const back =
        a.code === "sign_in_needed" || a.code === "not_set_up"
          ? await signedOut()
          : a.code === "fresh_sign_in_needed" && (await fresh());
      return back ? once() : a;
    },
    look: async (call, input = {}) => (await api.call(call as never, input as never)) as Answer,
    person: () => (someone?.id === undefined ? undefined : String(someone.id)),
    active: () => alive.active(),
    whenActive: (then) => {
      alive.whenActive(then);
    },
    here: (is, signal) => {
      reasons.add(is);
      signal.addEventListener("abort", () => reasons.delete(is));
    },
    hear: (call, read, signal) => {
      const one = { kinds: api.CALLS[call]?.shows ?? [], read };
      heard.add(one);
      signal.addEventListener("abort", () => heard.delete(one));
    },
    fields: (call) => page.shape(thing(call)),
    shape: (s) =>
      Object.fromEntries(
        Object.entries(named(s)?.f ?? {}).map(([k, v]) => [k.replace(/\?$/, ""), v]),
      ),
    items: (s) => named(s)?.i,
    address: (query) => {
      const to = `${location.pathname}${query.size === 0 ? "" : `?${query.toString()}`}`;
      if (to !== location.pathname + location.search) {
        under(navigation.navigate(to, { history: "replace", info: "address" }));
      }
    },
    at: (screen, id) => {
      const path = app.screens[screen]?.path;
      const part = encodeURIComponent(id);
      // A browser takes "." and ".." out of a path, and would lead elsewhere.
      return path === undefined || /^\.{0,2}$/.test(part)
        ? undefined
        : place(path.replace(":id", part));
    },
    settings: settingsAt,
    account: mineAt,
    admin: () => someone?.admin === true,
    go: (to) => {
      under(navigation.navigate(place(to) ?? "/"));
    },
    left: () => {
      if (rings !== false) {
        rings.end();
      }
      ending.abort();
      tellTabs();
      whole = true;
      location.replace(home ?? "/");
    },
    back: (to, ...kids) => {
      const a = link(
        to,
        { class: "cp-button", "data-variant": "quiet", "data-size": "sm" },
        ...kids,
      );
      a.addEventListener("click", (e) => {
        const before = navigation.entries().slice(0, navigation.currentEntry?.index ?? 0);
        const from = before.findLast((x) => x.url !== null && new URL(x.url).pathname === to);
        if (from === undefined || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) {
          return;
        }
        e.preventDefault();
        travel(from.key);
      });
      return a;
    },
  };

  // ---- the frame ----

  const theme = createTheme();
  const dark = h(
    "button",
    {
      class: "cp-button cp-toggle",
      "data-variant": "quiet",
      "data-kind": "theme",
      type: "button",
      "aria-label": words("page.dark"),
      "data-cp-tip": words("page.dark"),
    },
    glyph("sun"),
    h("span", {
      class: "cp-icon",
      "data-cp-icon": "moon",
      "data-part": "on",
      "aria-hidden": "true",
    }),
  );
  const showTheme = (): void => {
    dark.setAttribute("aria-pressed", String(theme.resolved() === "dark"));
  };
  dark.addEventListener("click", () => {
    theme.set(theme.resolved() === "dark" ? "light" : "dark");
    showTheme();
  });
  showTheme();

  const nav = h("nav", { class: "cp-nav", "aria-label": words("page.main") });
  const urgent = h("div", { class: "cp-stack", "data-gap": "tight", hidden: "" });
  const main = h("main", { class: "cp-main", id: "main", tabindex: "-1" });
  const person = h("span", { class: "cp-avatar", "data-size": "sm", "aria-hidden": "true" });
  const mine = place(mineAt);
  const account =
    beside === undefined &&
    mine !== undefined &&
    link(mine, { class: "cp-button", "data-variant": "quiet" }, person);
  const home = place(Object.values(app.screens)[0]?.path ?? "/") ?? place("/");
  const messagesAt = `${mineAt}/messages`;
  const toMessages = place(messagesAt);
  const rings = toMessages !== undefined && hasMessages(page) && bell(page, toMessages);
  /** The sign that something is wrong in the app. */
  const wrong = h("div", { hidden: "" });
  const header = h(
    "header",
    { class: "cp-header" },
    home !== undefined &&
      link(
        home,
        { class: "cp-wordmark" },
        h("span", { class: "cp-mark", "aria-hidden": "true" }, app.letter),
        h("span", { class: "cp-hidden-narrow" }, app.name),
      ),
    nav,
    h("div", { class: "cp-toolbar" }, wrong, rings !== false && rings.root, dark, account),
  );
  const version = h("span", {});
  const frame = h(
    "div",
    { class: "cp-app" },
    header,
    main,
    h(
      "footer",
      { class: "cp-status" },
      h("span", { class: "cp-meta", "data-part": "about" }, version),
    ),
  );
  // The icons of a failure are loaded while the app still answers.
  const ready = h(
    "div",
    { class: "cp-visually-hidden", "aria-hidden": "true" },
    glyph("refresh-cw"),
    glyph("circle-x"),
    glyph("triangle-alert"),
    glyph("lock"),
  );
  document.body.replaceChildren(
    h("a", { class: "cp-skip", href: "#main" }, words("page.skip")),
    frame,
    ready,
  );
  installPress();
  installDialogs();
  installAnnouncer();
  installTooltips();
  installRowActions();

  const urgently = new Map<string, HTMLElement>();
  const urge = (id: string, box: HTMLElement | undefined): void => {
    urgently.get(id)?.remove();
    urgently.delete(id);
    if (box !== undefined) {
      urgently.set(id, box);
      urgent.append(box);
      announce(box.textContent, "assertive");
    }
    urgent.hidden = urgently.size === 0;
  };
  const reload = (): HTMLButtonElement => {
    const b = button(words("page.reload"));
    b.addEventListener("click", () => {
      location.reload();
    });
    return b;
  };
  const newer = (): void => {
    urge("newer", notice("warning", words("page.newer"), { banner: true, action: reload() }));
  };

  /** The page is about to be loaded anew, not drawn again. */
  let whole = false;

  // ---- signing in ----

  /** Somebody else is signed in now: the page is loaded anew, with nothing
   *  of the first person in it. */
  const anew = (): void => {
    frame.hidden = true;
    ending.abort(); // with it goes the question about unsaved changes
    letGo();
    document.body.replaceChildren(); // a window with a code or a key, too
    whole = true;
    location.replace(home ?? "/"); // the address may hold the first one's search
  };

  /** The app's other tabs in this browser: whoever signs in or out in one
   *  of them does it for all. */
  const tabs = new BroadcastChannel("cp-person");
  /** Set while this page asks for a sign-in: looks whether another tab
   *  brought one. */
  let look: (() => void) | undefined;
  /** A recovery code stands there: only the person may end the sign-in. */
  let held = false;
  tabs.addEventListener("message", () => {
    if (look === undefined) {
      void refresh();
    } else {
      look();
    }
  });
  const tellTabs = (): void => {
    tabs.postMessage("");
  };
  // A tab that slept may have missed the word: whoever comes back to one that
  // waits for a sign-in finds it as the others are.
  const lookAgain = (): void => {
    if (document.visibilityState === "visible") {
      look?.();
    }
  };
  document.addEventListener("visibilitychange", lookAgain);
  addEventListener("focus", lookAgain);
  /** Waits for `ask`, the sign-in on this page, or for one in another tab. */
  const orElsewhere = async (ask: Promise<boolean>, enough: () => boolean): Promise<boolean> => {
    const elsewhere = new Promise<boolean>((r) => {
      look = () => {
        void who().then((me) => {
          if (me.ok && enough() && !held) {
            r(true);
          }
        });
      };
    });
    return Promise.race([ask, elsewhere]).finally(() => {
      look = undefined;
      held = false;
    });
  };
  /** Closes the window that asks for a fresh sign-in, when the sign-in
   *  itself has ended meanwhile. */
  let shutFresh: (() => void) | undefined;
  /** The sign-in over the page, for whoever was signed in before. False when
   *  it was closed, which only a press that asks for a fresh one allows. */
  const over = async (reason: "ended" | "fresh"): Promise<boolean> => {
    const life = new AbortController();
    const body = h("div", { class: "cp-dialog-body" });
    const shut = iconButton(words("page.close"), "x");
    const top = h("h2", { id: "sign-again", tabindex: "-1" }, words("sign.title_again"));
    const box = h(
      "dialog",
      {
        class: "cp-dialog",
        "aria-labelledby": "sign-again",
        closedby: reason === "fresh" ? "closerequest" : "none",
      },
      h("div", { "data-part": "frame" }, h("header", {}, top, reason === "fresh" && shut), body),
    );
    document.body.append(box);
    box.showModal();
    const hold = (on: boolean): void => {
      held = on;
      shut.hidden = on;
      box.setAttribute("closedby", on || reason === "ended" ? "none" : "closerequest");
    };
    // A browser that does not know closedby closes at the second Escape,
    // whatever the page says to it.
    box.addEventListener("close", () => {
      if (box.isConnected && !life.signal.aborted && (held || reason === "ended")) {
        box.showModal();
      }
    });
    const closed = new Promise<boolean>((r) => {
      if (reason === "fresh") {
        shutFresh = () => {
          r(false);
        };
      }
      const leave = (): void => {
        if (reason === "fresh" && !held) {
          r(false);
        }
      };
      shut.addEventListener("click", leave);
      box.addEventListener("cancel", (e) => {
        e.preventDefault();
        leave();
      });
    });
    const signedIn = signIn(
      body,
      top,
      app,
      said,
      { why: reason, person: someone?.name, hold },
      life.signal,
    ).then(() => true);
    const back = await orElsewhere(
      Promise.race([signedIn, closed]),
      () => reason === "ended" || freshUntil > Date.now(),
    );
    life.abort();
    box.close();
    box.remove();
    return back;
  };
  /** Who the person is, asked until the app says it. */
  const surely = async (): Promise<Answer> => {
    for (;;) {
      const me = await who();
      if (me.ok || mustSignIn(me)) {
        return me;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
  };
  let asking: Promise<boolean> | undefined;
  /** The sign-in ended. What was typed stays behind the sign-in, hidden;
   *  anything else is taken away and read again afterwards. True when the
   *  call that met it should go again. */
  const signedOut = (): Promise<boolean> => {
    asking ??= (async () => {
      shutFresh?.();
      stop();
      reached(); // the line ended because of the sign-in, not for want of the app
      alive.stop();
      kept.clear();
      const draft = view?.unsaved?.() === true;
      const at = document.activeElement;
      if (draft) {
        frame.dataset["away"] = ""; // the app's bar stays, so one sees where one is
        document.title = app.name;
      } else {
        ending.abort();
        wrong.hidden = true;
        view = undefined;
        frame.querySelector(":scope > .cp-rail")?.remove();
        main.replaceChildren();
      }
      do {
        if (draft) {
          await over("ended");
        } else {
          const life = new AbortController();
          const holdHere = (on: boolean): void => {
            held = on;
          };
          const how = { why: "start", person: someone?.name, trouble, hold: holdHere } as const;
          await orElsewhere(
            gate(app, said, how, life.signal).then(() => true),
            () => true,
          );
          life.abort();
          trouble = undefined;
        }
      } while (!(await surely()).ok); // it may have ended again meanwhile
      tellTabs();
      if (draft) {
        delete frame.dataset["away"];
        listen();
        alive.begin();
        if (at instanceof HTMLElement) {
          at.focus(); // where the person was typing
        }
      } else {
        enter(false);
      }
      return draft;
    })().finally(() => {
      asking = undefined;
    });
    return asking;
  };
  let freshening: Promise<boolean> | undefined;
  /** Asks for a sign-in before a press the app guards more. */
  const fresh = (): Promise<boolean> => {
    if (asking !== undefined) {
      return asking;
    }
    freshening ??= over("fresh")
      .then(async (back) => back && (await surely()).ok)
      .finally(() => {
        freshening = undefined;
        shutFresh = undefined;
      });
    return freshening;
  };
  // A page out of the browser's cache stands as it was left, perhaps by
  // somebody else.
  addEventListener("pageshow", (e) => {
    if (e.persisted) {
      void refresh();
    }
  });

  // ---- one connection that says what changed ----

  let known: string | undefined;
  let late: ReturnType<typeof setTimeout> | undefined;
  let readBefore = false;
  let stop = (): void => undefined;
  /** The app is there: nothing is said of a lost connection, now or later. */
  const reached = (): void => {
    clearTimeout(late);
    late = undefined;
    urge("lost", undefined);
  };
  /** Follows what changes. The page code comes back by itself after a break,
   *  and closes the line while nobody looks at the page. */
  const listen = (): void => {
    stop();
    stop = api.watch(
      "changes.watch" as never,
      {} as never,
      (m: Change) => {
        if (m.what === "ready") {
          reached();
          const v = m.app ?? "";
          version.textContent = words("page.version", { version: v });
          if (known !== undefined && known !== v) {
            newer();
          }
          known ??= v;
          // Whatever was read before this moment may be old.
          if (readBefore) {
            void refresh();
          }
          readBefore = true;
        } else {
          for (const one of [...heard]) {
            if (m.kind !== undefined && one.kinds.includes(m.kind)) {
              one.read(m.id);
            }
          }
        }
      },
      {
        broken: () => {
          late ??= setTimeout(() => {
            urge("lost", notice("warning", words("page.lost"), { banner: true }));
          }, 3000);
        },
        ended: (a: Answer) => {
          if (a.ok) {
            return;
          }
          if (a.code === "sign_in_needed" || a.code === "not_set_up") {
            void signedOut();
          } else if (a.code === "other_caller") {
            anew();
          } else if (a.code === "other_version") {
            newer();
          } else {
            urge("lost", notice("warning", why(a), { banner: true, action: reload() }));
          }
        },
      },
    );
  };

  // ---- addresses ----

  const routes = Object.entries(app.screens).map(([name, screen]) => ({
    name,
    screen,
    pattern: new URLPattern({ pathname: screen.path }),
  }));
  /** The ways to the app's lists and to the ready pages this person may
   *  see. With one way there is nothing to choose. */
  const drawNav = (): void => {
    const ways: Child[] = [];
    const way = (path: string, icon: Drawn, label: string): void => {
      const to = place(path);
      if (to !== undefined) {
        ways.push(
          link(
            to,
            { class: "cp-nav-item" },
            glyph(icon),
            h("span", { class: "cp-nav-label" }, label),
          ),
        );
      }
    };
    if (beside !== undefined) {
      way("/", "arrow-left", app.name);
      way(mineAt, "user", words("own.title"));
    }
    for (const { screen } of routes) {
      if ((screen.view === "list" || screen.view === "overview") && page.may(screen.call)) {
        way(screen.path, screen.icon, say(screen.heading));
      }
    }
    if (partsOf(page).length > 0) {
      way(settingsAt, "settings", words("settings.title"));
    }
    const several = ways.length > 1;
    nav.replaceChildren(...(several ? (ways as Node[]) : []));
    if (several && !nav.isConnected) {
      header.querySelector(".cp-toolbar")?.before(nav);
    } else if (!several) {
      nav.remove();
    }
    header
      .querySelector(".cp-wordmark > :last-child")
      ?.classList.toggle("cp-hidden-narrow", several);
    markNav(new URL(location.href));
  };
  /** Marks the way that is open. */
  const markNav = (url: URL): void => {
    for (const a of header.querySelectorAll<HTMLAnchorElement>("a:not(.cp-wordmark)")) {
      const here =
        a.pathname === settingsAt ? inside(url.pathname, settingsAt) : a.pathname === url.pathname;
      if (here) {
        a.setAttribute("aria-current", "page");
      } else {
        a.removeAttribute("aria-current");
      }
    }
  };
  /** An entry's number out of an address; one that cannot be read stays as
   *  it is, and the app answers that there is no such entry. */
  const idOf = (raw: string | undefined): string | undefined => {
    try {
      return raw === undefined ? undefined : decodeURIComponent(raw);
    } catch {
      return raw;
    }
  };
  const show = (next: View): void => {
    view = next;
    frame.querySelector(":scope > .cp-rail")?.remove();
    if (next.rail !== undefined) {
      header.after(next.rail);
    }
    main.replaceChildren(h("div", { class: "cp-stack" }, urgent, next.root));
    document.title = next.title === app.name ? app.name : `${next.title} · ${app.name}`;
  };
  /** A new page begins at its top, and is said by its heading, as a
   *  document's load would be. */
  const arrive = (before: unknown, first: boolean): void => {
    if (before === undefined) {
      scrollTo({ top: 0, behavior: "instant" });
      if (!first) {
        main.querySelector("h1")?.focus({ preventScroll: true });
      }
    }
  };
  /** The number of the key of one's own that an address names. */
  const ownKey = (url: URL): string | undefined =>
    new URLPattern({ pathname: `${mineAt}/keys/:id` }).exec(url.href)?.pathname.groups["id"];
  const open = (url: URL, before: unknown, first: boolean): void => {
    ending.abort();
    ending = new AbortController();
    markNav(url);
    if (rings !== false) {
      rings.at(url);
    }
    const ready =
      url.pathname === mineAt
        ? accountView(page, ending.signal)
        : url.pathname === messagesAt && rings !== false
          ? messagesView(page, ending.signal)
          : ownKey(url) !== undefined
            ? keyView(
                page,
                ownKey(url) ?? "",
                {
                  call: "me.keys",
                  back: mineAt,
                  names: () => Promise.resolve(() => someone?.name ?? ""),
                },
                ending.signal,
              )
            : inside(url.pathname, settingsAt) && partsOf(page).length > 0
              ? settingsView(page, url, ending.signal)
              : undefined;
    if (ready !== undefined) {
      show(ready);
      arrive(before, first);
      return;
    }
    const found = routes
      .map((r) => ({ ...r, hit: r.pattern.exec(url.href) }))
      .find((r) => r.hit !== null);
    if (found === undefined) {
      show({
        root: wholePage(
          "search",
          words("page.nothing"),
          undefined,
          home !== undefined && link(home, { class: "cp-button" }, words("page.home")),
        ),
        title: app.name,
      });
      return;
    }
    const id = idOf(found.hit?.pathname.groups["id"]);
    show(found.screen.draw(page, found.screen, url, id, ending.signal, before));
    arrive(before, first);
  };
  navigation.addEventListener("navigate", (e) => {
    const to = new URL(e.destination.url);
    if (
      whole ||
      e.navigationType === "reload" || // the browser loads the page anew, a newer one perhaps
      !e.canIntercept ||
      e.hashChange ||
      e.downloadRequest !== null ||
      to.pathname.startsWith("/api/") ||
      (beside !== undefined && !inside(to.pathname, beside)) // the app's own page: loaded, not drawn
    ) {
      return;
    }
    if (e.info === "address") {
      e.intercept({ scroll: "manual", focusReset: "manual" });
      return;
    }
    if (view?.unsaved?.() === true && e.cancelable) {
      const leaving = view;
      const back = e.navigationType === "traverse" ? e.destination.key : undefined;
      e.preventDefault();
      void leaving.leave?.().then((go) => {
        if (!go) {
          return;
        }
        if (back !== undefined) {
          travel(back);
        } else {
          under(navigation.navigate(to.href));
        }
      });
      return;
    }
    const from = navigation.currentEntry?.key;
    if (from !== undefined && view?.keep !== undefined) {
      const there = new Set(navigation.entries().map((x) => x.key));
      for (const key of kept.keys()) {
        if (!there.has(key)) {
          kept.delete(key); // no way leads back there
        }
      }
      kept.set(from, view.keep());
    }
    const before = e.navigationType === "traverse" ? kept.get(e.destination.key) : undefined;
    e.intercept({
      scroll: "manual",
      focusReset: "manual",
      handler: () => {
        open(to, before, false);
        return Promise.resolve();
      },
    });
  });

  // ---- begin ----

  main.append(
    h(
      "div",
      { class: "cp-stack" },
      urgent,
      h("p", { class: "cp-meta", role: "status" }, words("list.loading")),
    ),
  );
  const cameBack = fromService();
  const here = new URL(location.href);
  /** What went wrong at the login service, when it sent the person back. */
  let trouble =
    cameBack === undefined ? undefined : troubleOf(said, here.searchParams.get("sign_in"));
  if (here.searchParams.has("sign_in")) {
    here.searchParams.delete("sign_in");
    history.replaceState(null, "", here);
  }
  /** Reads who the person is and what they may do. This page belongs to
   *  whoever opened it: for somebody else it is loaded anew, with nothing of
   *  the first one in it, and whoever waits for this waits for ever. */
  const who = async (): Promise<Answer> => {
    const me = (await api.call("me.get" as never, {} as never)) as Answer;
    if (!me.ok) {
      if (me.code === "other_caller") {
        anew();
        return new Promise(() => undefined);
      }
      return me;
    }
    const now = me.value as {
      name: string;
      holds: string[];
      person?: number;
      admin?: boolean;
      fresh_until?: string | null;
    };
    if (someone !== undefined && someone.id !== now.person) {
      anew();
      return new Promise(() => undefined);
    }
    someone = { name: now.name, id: now.person, admin: now.admin === true };
    freshUntil = Date.parse(now.fresh_until ?? "") || 0;
    rights = new Set(now.holds);
    drawNav();
    person.textContent = now.name.slice(0, 2).toUpperCase();
    if (account !== false) {
      const initials = person.textContent;
      const whose = words("page.account", { initials, name: now.name });
      account.setAttribute("aria-label", whose);
      account.dataset["cpTip"] = whose;
    }
    return me;
  };
  const mustSignIn = (a: Answer): boolean =>
    !a.ok && (a.code === "sign_in_needed" || a.code === "not_set_up");
  /** After a break: the rights may be others now, and what is shown old. */
  const refresh = async (): Promise<void> => {
    const had = [...rights].sort().join(" ");
    if (mustSignIn(await who())) {
      void signedOut();
    } else if ([...rights].sort().join(" ") !== had) {
      kept.clear(); // it may hold what this person must not see any more
      if (view?.unsaved?.() === true) {
        urge("rights", notice("warning", words("page.rights"), { banner: true, action: reload() }));
      } else {
        open(new URL(location.href), undefined, true);
      }
    } else {
      for (const one of [...heard]) {
        one.read();
      }
    }
  };
  let entered = 0;
  /** Shows the page the address asks for, to whoever is signed in. */
  const enter = (first: boolean): void => {
    readBefore = true;
    listen();
    void markProblems(page, wrong);
    alive.begin();
    if (rings !== false) {
      rings.begin();
    }
    const show = (): void => {
      open(new URL(location.href), undefined, first);
    };
    if (app.first !== undefined && location.pathname === "/") {
      // An app nobody has set up yet begins with that, and Back leads out of it.
      const mine = ++entered;
      void begins(page).then((to) => {
        if (mine !== entered || view !== undefined) {
          return; // the person went on meanwhile, or signed in once more
        }
        if (to !== undefined) {
          history.replaceState(null, "", to);
        }
        show();
      });
    } else {
      show();
    }
    if (trouble !== undefined) {
      urge("service", notice("danger", trouble, { banner: true }));
      trouble = undefined;
    }
  };
  const begin = async (): Promise<void> => {
    const me = await who();
    if (me.ok) {
      if (cameBack === "tab" && trouble === undefined) {
        tellTabs(); // the page that sent the person to the login service waits
        close(); // where the browser lets it; else this tab is one more page
      }
      enter(true);
    } else if (mustSignIn(me)) {
      void signedOut();
    } else {
      const again = button(words("page.again"), { icon: "refresh-cw" });
      again.addEventListener("click", () => void begin());
      show({ root: wholePage("circle-x", words("page.failed"), why(me), again), title: app.name });
    }
  };
  // Without the call nobody is signed out for doing nothing.
  const knows = Object.hasOwn(api.CALLS, "me.alive");
  const alive = watchAlive({
    tell: async () => {
      if (!knows) {
        return undefined;
      }
      const a = (await api.call("me.alive" as never, {} as never)) as Answer;
      if (mustSignIn(a)) {
        void refresh();
      }
      return a.ok ? (a.value as { ends: string }).ends : undefined;
    },
    ask: async () => {
      const a = await page.look("me.get");
      if (mustSignIn(a)) {
        void refresh();
      }
      return a.ok
        ? ((a.value as { sign_in_ends?: string | null }).sign_in_ends ?? undefined)
        : undefined;
    },
    also: () => app.alive?.() === true || [...reasons].some((is) => is()),
    warn: (ends) => {
      const here = button(words("page.here")); // the press itself says it
      urge(
        "alive",
        ends === undefined
          ? undefined
          : notice("warning", words("page.ends", { time: at(ends, lang, true) }), {
              banner: true,
              action: here,
            }),
      );
    },
    over: () => void refresh(),
  });
  page.hear("problems.list", () => void markProblems(page, wrong), new AbortController().signal);
  followPresses((to) => {
    page.go(to);
  });
  followShortcuts((to) => {
    page.go(to);
  });
  void begin();
}
