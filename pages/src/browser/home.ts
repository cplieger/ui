/**
 * home.ts — a program of its own at `/`: gives it the client and the live
 * lists of its app, and puts the door of `door.ts` in front of it, before it
 * starts and again when a sign-in has ended.
 * @module
 */

import {
  AUTH_LOST_CODES,
  createAuthClient,
  type AuthClient,
  type MeResponse,
} from "@cplieger/access";
import { liveLists, type LiveLists } from "@cplieger/httpwire/lists";
import { el } from "@cplieger/reactive/dom";
import {
  accountHintOf,
  configureClient,
  createFetch,
  onAccountChanged,
} from "@cplieger/reactive/fetch";
import type { TrustedDevice } from "@cplieger/ui/account";
import type { OwnSection } from "@cplieger/ui/settings";

import type { Door } from "./door.ts";
import type { Where } from "./lists.ts";
import { naming } from "./naming.ts";

type ShowLists = Pick<LiveLists, "show">;

/** What a home gets of the app around it. */
export interface HomeServer {
  /** The functions of the app's generated client that `app.json` names. */
  readonly client: Readonly<Record<string, unknown>>;
  /** The app's live lists, in an app that has them. After a new sign-in they
   *  go on by themselves. */
  readonly lists?: ShowLists;
  /** In an app with accounts. */
  readonly account?: HomeAccount;
}

export interface HomeAccount {
  /** Call it when the server says that the sign-in has ended. The program is
   *  covered at once, and it resolves when the same person is there again; for
   *  another one the page loads anew. */
  readonly ended: () => Promise<void>;
  /** What a person sets about their sign-in, for the home's own settings by
   *  `@cplieger/ui/settings`, in an element with the class `cp`. */
  readonly sections: readonly OwnSection[];
}

/** Whose page this is, for the calls of the generated client. */
export interface Whose {
  readonly account: () => string | undefined;
  readonly opts: <T extends object>(opts?: T) => T & { readonly expect?: string };
}

export interface HomeOptions {
  readonly name: string;
  /** Makes `HomeServer.client`, whose calls say whose page this is. */
  readonly client: (whose: Whose) => HomeServer["client"];
  readonly lists?: Where;
  /** The path of access's calls, such as `/api/auth`. */
  readonly accounts?: string;
  readonly start: (host: HTMLElement, server: HomeServer) => unknown;
}

/** What tests put in place of the browser and the server. @internal */
export interface Around {
  readonly auth?: AuthClient;
  readonly make?: typeof liveLists;
  readonly reload?: () => void;
}

const WORDS = {
  cover: "Sign-in",
  checking: "Checking who is signed in…",
  missing: "The sign-in could not be loaded.",
  reload: "Reload",
};

/** Starts the home in `app` once somebody is there who may come in. */
export function openHome(
  app: HTMLElement,
  { name, client, lists: where, accounts, start }: HomeOptions,
  signal: AbortSignal,
  around: Around = {},
): void {
  const { make = liveLists } = around;
  /** The first one stays: what this person typed never goes out for another. */
  let account: string | undefined;
  const calls = client({
    account: () => account,
    opts: <T extends object>(opts?: T) =>
      ({ ...opts, ...(account !== undefined && { expect: account }) }) as T,
  });
  if (accounts === undefined) {
    start(app, {
      client: calls,
      ...(where !== undefined && { lists: listsFor(where, make, () => Promise.resolve(), signal) }),
    });
    return;
  }
  const guard = guardOf(app, name, accounts, signal, around);
  guard
    .first()
    .then((first) => {
      account = first;
      configureClient({
        authLostCodes: AUTH_LOST_CODES,
        onAuthLost: () => {
          guard.ended().catch(reportError);
        },
      });
      start(guard.place, {
        client: calls,
        ...(where !== undefined && { lists: listsFor(where, make, guard.ended, signal) }),
        account: { ended: guard.ended, sections: [guard.section] },
      });
    })
    .catch(reportError);
}

interface Guard {
  /** Where the home stands. */
  readonly place: HTMLElement;
  /** Ends once somebody is there, with the name of their account for the
   *  calls. */
  readonly first: () => Promise<string | undefined>;
  readonly ended: () => Promise<void>;
  readonly section: OwnSection;
}

function guardOf(
  app: HTMLElement,
  name: string,
  accounts: string,
  signal: AbortSignal,
  {
    auth,
    reload = () => {
      location.reload();
    },
  }: Around,
): Guard {
  let trusted: TrustedDevice | undefined;
  const client =
    auth ??
    createAuthClient({
      prefix: accounts,
      oidcPrefix: `${accounts}/oidc`,
      fetch: naming(createFetch({ redirect: "error" }), () => ({
        account: () => there?.account,
        other: () => {
          door
            ?.then((by) => {
              by.other();
            })
            .catch(reportError);
        },
      })),
      trustedDevice: () => trusted?.is() ?? false,
    });
  /** Holds the home and takes no part in the layout. */
  const place = el("div");
  place.style.display = "contents";
  const cover = coverOf(app, place, signal);
  /** Whoever the home was started for. */
  let there: { readonly me: MeResponse; readonly account: string | undefined } | undefined;
  /** Those who wait until the person is there again. */
  let waiting: (() => void)[] = [];

  let door: Promise<Door> | undefined;
  /** The screens to sign in come only when somebody needs them. */
  const load = (): Promise<Door> =>
    (door ??= Promise.all([import("./door.ts"), import("@cplieger/ui/account")]).then(
      ([{ door: doorBy }, { trustedDevice }]) => {
        trusted = trustedDevice();
        return doorBy(client, trusted, {
          name,
          host: cover.front,
          hide: (isHidden) => {
            if (isHidden) {
              cover.close();
              return;
            }
            cover.open();
            const over = waiting;
            waiting = [];
            for (const one of over) {
              one();
            }
          },
          signal,
          reload,
          ...(there !== undefined && { there }),
        });
      },
    ));
  const ended = (): Promise<void> => {
    cover.close();
    return new Promise((over) => {
      waiting.push(over);
      load()
        .then((by) => {
          by.ask();
        })
        .catch((error: unknown) => {
          door = undefined;
          cover.say(
            el("p", { role: "alert" }, WORDS.missing),
            el("button", { type: "button", className: "cp-button", onclick: reload }, WORDS.reload),
          );
          reportError(error);
        });
    });
  };
  const doubt = (): void => {
    ended().catch(reportError);
  };

  return {
    place,
    ended,
    async first() {
      app.replaceChildren(place);
      const doubts = new Set<object>();
      const off = onAccountChanged(() => {
        doubts.add({});
      });
      for (;;) {
        doubts.clear();
        const now = await client.me();
        const known = there?.me ?? (await door)?.person();
        const isOther = now.ok && known !== undefined && known.user.id !== now.data.user.id;
        if (isOther) {
          reload();
        }
        if (isOther || signal.aborted) {
          off();
          return new Promise(() => undefined);
        }
        if (now.ok) {
          there ??= { me: now.data, account: accountHintOf(now.headers) };
        }
        if (now.ok && doubts.size === 0) {
          off();
          // From the first look on: another tab, and a page that the browser
          // has kept and shows once more.
          signal.addEventListener("abort", onAccountChanged(doubt));
          window.addEventListener(
            "pagehide",
            ({ persisted }) => {
              if (persisted) {
                cover.close();
              }
            },
            { signal },
          );
          window.addEventListener(
            "pageshow",
            ({ persisted }) => {
              if (persisted) {
                doubt();
              }
            },
            { signal },
          );
          return there?.account;
        }
        if (!now.ok) {
          await ended();
        }
      }
    },
    section: {
      name: "account",
      label: "Account",
      terms: ["Password", "Passkeys", "Authenticator app", "Devices", "API keys", "Sign out"],
      open: async (box, at) => {
        const [by, { mountSecurity }] = await Promise.all([load(), import("@cplieger/ui/account")]);
        const screen = mountSecurity(box, {
          client,
          app: name,
          run: by.run,
          onSignedOut: by.gone,
          signal: at.signal,
        });
        return {
          changed: () => {
            screen.refresh().catch(reportError);
          },
        };
      },
    },
  };
}

interface Cover {
  /** Lies over the page while nobody may see the home. */
  readonly front: HTMLElement;
  readonly close: () => void;
  readonly open: () => void;
  /** Shows this until there is a screen to sign in on. */
  readonly say: (...what: Node[]) => void;
}

/** An answer that takes longer than this is worth a word. */
const SLOW_MS = 1000;

const KEYS = ["keydown", "keypress", "keyup", "beforeinput", "paste", "copy", "cut"] as const;

/** What keeps the home from sight and from every key while it is closed. The
 *  home keeps its size, so that nothing in it is laid out anew. */
function coverOf(app: HTMLElement, place: HTMLElement, signal: AbortSignal): Cover {
  /** Stands there until there is a screen to sign in on. */
  const words = el("div", { className: "cp-gate" });
  // Modal, so that nothing else on the page can be reached, wherever the home
  // has put it: an open dialog of its own waits behind this one.
  const front = document.createElement("dialog");
  front.className = "cp";
  front.tabIndex = -1;
  front.ariaLabel = WORDS.cover;
  front.setAttribute("closedby", "none");
  Object.assign(front.style, {
    ...{ inset: "0", width: "100%", height: "100%", maxWidth: "none", maxHeight: "none" },
    ...{ margin: "0", border: "0", padding: "0", overflow: "auto", outline: "none" },
  });
  let isClosed = false;
  let before: Element | null = null;
  let late: ReturnType<typeof setTimeout> | undefined;
  const say = (...what: Node[]): void => {
    clearTimeout(late);
    words.replaceChildren(...what);
  };
  // Escape closes a dialog in a browser that knows no `closedby`.
  front.addEventListener("cancel", (event) => {
    if (event.target === front) {
      event.preventDefault();
    }
  });
  front.addEventListener("close", (event) => {
    if (event.target === front && isClosed && front.isConnected) {
      front.showModal();
    }
  });
  for (const type of KEYS) {
    // A program can listen on the document: it hears neither what is typed to
    // sign in nor what goes to no field.
    front.addEventListener(type, (event) => {
      event.stopPropagation();
    });
    window.addEventListener(
      type,
      (event) => {
        const { target } = event;
        if (
          isClosed &&
          (!(target instanceof Element) ||
            target === document.body ||
            target === document.documentElement ||
            place.contains(target))
        ) {
          event.stopImmediatePropagation();
        }
      },
      { capture: true, signal },
    );
  }
  new MutationObserver(() => {
    if (front.childElementCount > 1) {
      say();
      words.remove();
    }
  }).observe(front, { childList: true });
  signal.addEventListener("abort", () => {
    clearTimeout(late);
    front.remove();
  });
  return {
    front,
    say,
    close() {
      if (isClosed) {
        return;
      }
      isClosed = true;
      before = document.activeElement;
      place.inert = true;
      place.style.visibility = "hidden";
      say();
      late = setTimeout(() => {
        words.replaceChildren(el("p", { role: "status" }, WORDS.checking));
      }, SLOW_MS);
      front.replaceChildren(words);
      app.append(front);
      front.showModal();
      front.focus();
    },
    open() {
      if (!isClosed) {
        return;
      }
      isClosed = false;
      say();
      front.close();
      front.remove();
      place.inert = false;
      place.style.visibility = "";
      if (before instanceof HTMLElement && before.isConnected) {
        before.focus({ preventScroll: true });
      }
      before = null;
    },
  };
}

/** The lists of `where`, which begin anew after a sign-in that has ended. */
function listsFor(
  where: Where,
  make: typeof liveLists,
  ended: () => Promise<void>,
  signal: AbortSignal,
): ShowLists {
  type Shown = ReturnType<ShowLists["show"]>;
  /** What shows each of them by the lists of now. */
  const all = new Set<(by: LiveLists) => void>();
  let back: Promise<void> | undefined;
  let lists: LiveLists;
  const open = (): void => {
    lists = make({
      ...where,
      onAccount: () => {
        back = ended().then(() => {
          back = undefined;
          if (!signal.aborted) {
            open();
            for (const show of all) {
              show(lists);
            }
          }
        });
        back.catch(reportError);
      },
    });
  };
  open();
  signal.addEventListener("abort", () => {
    lists.close();
  });
  return {
    show(options) {
      let shown: Shown | undefined;
      const show = (by: LiveLists): void => {
        shown = by.show(options);
      };
      all.add(show);
      if (back === undefined) {
        show(lists);
      }
      return {
        now: async () => {
          // One that is asked for while nobody is signed in comes with the next.
          await back;
          return (await shown?.now()) ?? { ok: false, why: "stopped" };
        },
        state: () => shown?.state() ?? { is: "behind", since: Date.now() },
        stop: () => {
          all.delete(show);
          shown?.stop();
        },
      };
    },
  };
}
