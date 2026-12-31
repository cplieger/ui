/**
 * door.ts — who is there: the sign-in, the first setup, an invite or a
 * registration in front of an app, and again over its page when a sign-in has
 * ended.
 * @module
 */

import {
  AUTH_LOST_CODES,
  authCode,
  createAuthClient,
  type AuthClient,
  type AuthTransport,
  type MeResponse,
  type Settled,
} from "@cplieger/access";
import { defineAction } from "@cplieger/reactive/actions";
import { el } from "@cplieger/reactive/dom";
import {
  accountChanged,
  accountHintOf,
  createFetch,
  onAccountChanged,
} from "@cplieger/reactive/fetch";
import { codec } from "@cplieger/reactive/router";
import {
  accountRunner,
  mountInvite,
  mountRegister,
  mountSetup,
  mountSignIn,
  stepUp,
  trustedDevice,
  type Runner,
  type SignedOutReason,
  type TrustedDevice,
} from "@cplieger/ui/account";

import { PLACES } from "../plan.ts";
import type { Answer } from "./calls.ts";

export interface Door {
  /** The codes that say that nobody is signed in any more. */
  readonly lost: readonly string[];
  /** Ends once somebody is signed in, and the address is one of the app's. */
  admit(): Promise<void>;
  /** Asks who is there: the sign-in has ended, or another one began. */
  ask(): void;
  /** Told that the server has named another account than the page was made for. */
  other(): void;
  /** Sends by `send`, once more after a fresh sign-in where the server wants
   *  one. `undefined` where the person gave none, or a sentence why not. */
  confirm(send: (signal: AbortSignal) => Promise<Answer>): Promise<Answer | string | undefined>;
  /** What the screens of access send with. */
  readonly client: AuthClient;
  readonly run: Runner;
  /** Who was let in last, as the server said it last. */
  person(): MeResponse | undefined;
  /** Asks the server again how that person is called and what they may do. */
  renew(): Promise<void>;
  /** Signs this browser out, or answers why the person is still signed in. The
   *  page is left by `gone` then. */
  signOut(): Promise<string | undefined>;
  /** Told that the sign-in is over, and why. */
  readonly gone: (why: { readonly reason: SignedOutReason }) => void;
}

/** What the door needs of the app behind it. */
export interface Behind {
  readonly name: string;
  readonly host: HTMLElement;
  /** Hides the app, or shows it again to the same person. */
  readonly hide: (isHidden: boolean) => void;
  readonly signal: AbortSignal;
  /** Another person is there: everything begins anew. */
  readonly reload?: () => void;
  /** Goes to an address and leaves nothing of the page. */
  readonly leave?: (address: string) => void;
}

/** What `me` may do, to be compared. */
export const mayOf = (me: MeResponse | undefined): string =>
  JSON.stringify([me?.owner, me?.single_user, me?.user.rights]);

const isLost = (answer: Parameters<typeof authCode>[0]): boolean =>
  AUTH_LOST_CODES.some((code) => code === authCode(answer));

const WORDS = {
  unreachable: "The server cannot be reached.",
  retry: "Try again",
  recent: "This needs a recent sign-in.",
  stillIn: "You are still signed in, since the server gave no answer. Try again.",
  refused: "You are still signed in, since the server refused to sign you out. Try again.",
};

/** The door of an app where access's calls lie below `path`, such as
 *  `/api/auth`. */
export function doorOf(path: string) {
  const trusted = trustedDevice();
  let own: Door | undefined;
  const client = createAuthClient({
    prefix: path,
    oidcPrefix: `${path}/oidc`,
    fetch: naming(createFetch({ redirect: "error" }), () => {
      own?.other();
    }),
    trustedDevice: trusted.is,
  });
  return (behind: Behind): Door => (own = door(client, trusted, behind));
}

/** `transport`, with the account that the first `me` was for named in each call
 *  that changes something. access refuses a call without it, so that a page made
 *  for one person never acts for another who has signed in meanwhile: such a `me`
 *  goes to `other`, and the page begins anew.
 *  @internal */
export function naming(transport: AuthTransport, other: () => void): AuthTransport {
  let account: string | undefined;
  return {
    requestRaw: async (method, path, options) => {
      const isRead = method === "GET";
      const answer = await transport.requestRaw(method, path, {
        ...options,
        ...(!isRead && account !== undefined && { expect: account }),
      });
      if (isRead && answer.ok && new URL(path, location.href).pathname.endsWith("/me")) {
        const now = accountHintOf(answer.headers);
        account ??= now;
        if (now !== undefined && now !== account) {
          other();
        }
      }
      return answer;
    },
  };
}

/** @internal */
export function door(
  client: AuthClient,
  trusted: TrustedDevice,
  {
    name,
    host,
    hide,
    signal,
    reload = () => {
      location.reload();
    },
    leave = (address) => {
      location.assign(address);
    },
  }: Behind,
): Door {
  const run = accountRunner(defineAction);
  /** The person the app was shown to. */
  let me: MeResponse | undefined;
  /** Why nobody is signed in any more. */
  let arrived: SignedOutReason = "session-ended";
  /** What stands in front of the app now. */
  let gate: { readonly root: HTMLElement; readonly life: AbortController } | undefined;
  /** A screen to sign in on stands there, with what was typed into it. */
  let isAsked = false;
  /** Only the newest question of who is there counts. */
  let looks = 0;
  /** How many of them are on their way. */
  let looking = 0;
  /** The page is being left for good. */
  let isLeft = false;
  let admitted: () => void = () => undefined;

  const close = (): void => {
    gate?.life.abort();
    gate?.root.remove();
    gate = undefined;
    isAsked = false;
  };
  /** Puts what `fill` makes in front of the app, in place of the last. */
  const stand = (fill: (panel: HTMLElement, life: AbortSignal) => void): void => {
    close();
    const life = new AbortController();
    const panel = el("div", { className: "cp-panel" });
    const root = el(
      "main",
      { className: "cp-gate" },
      el(
        "span",
        { className: "cp-wordmark" },
        el("span", { className: "cp-mark", "aria-hidden": "true" }, name.slice(0, 1)),
        name,
      ),
      panel,
    );
    gate = { root, life };
    hide(true);
    host.append(root);
    fill(panel, AbortSignal.any([signal, life.signal]));
  };

  const screen = async (nth: number): Promise<void> => {
    const state = await client.state();
    if (signal.aborted || nth !== looks) {
      return;
    }
    const place = location.pathname;
    const onSignedIn = (): void => {
      isAsked = false;
      // Every tab finds out who is there, this one first.
      accountChanged();
    };
    stand((panel, life) => {
      isAsked = true;
      const every = { client, trusted, app: name, run, signal: life };
      if (state.ok && state.data.setup_required) {
        mountSetup(panel, { ...every, onDone: onSignedIn, onSetupComplete: onSignedIn });
      } else if (place === "/invite") {
        mountInvite(panel, { ...every, onSignedIn });
      } else if (place === "/register") {
        mountRegister(panel, { ...every, onSignedIn });
      } else {
        mountSignIn(panel, {
          ...every,
          onSignedIn,
          ...(state.ok && { state: state.data }),
          ...(me !== undefined && { arrived }),
          ...(!isPlace(place) && { next: place + location.search }),
        });
      }
    });
  };

  /** Finds out who is there. */
  const look = async (): Promise<void> => {
    looks += 1;
    const nth = looks;
    looking += 1;
    const now = await client.me().finally(() => {
      looking -= 1;
    });
    if (signal.aborted || nth !== looks) {
      return;
    }
    if (now.ok) {
      if (me !== undefined && me.user.id !== now.data.user.id) {
        reload();
        return;
      }
      me = now.data;
      arrived = "session-ended";
      close();
      leavePlace();
      hide(false);
      admitted();
    } else if (isLost(now)) {
      if (!isAsked) {
        await screen(nth);
      }
    } else if (!isAsked) {
      stand((panel) => {
        panel.append(
          el("p", { role: "alert" }, WORDS.unreachable),
          el("button", { type: "button", className: "cp-button", onclick: ask }, WORDS.retry),
        );
      });
    }
  };
  function ask(): void {
    if (me !== undefined) {
      // Until it is known who is there, nobody sees what the last one did.
      hide(true);
    }
    if (!isLeft) {
      look().catch(reportError);
    }
  }

  const gone: Door["gone"] = ({ reason }) => {
    arrived = reason;
    isLeft = reason === "signed-out";
    // Every tab finds out, this one first.
    accountChanged();
    if (isLeft) {
      // Nothing of this person stays behind the sign-in.
      leave(`/sign-in?arrived=${reason}`);
    }
  };
  const off = onAccountChanged(ask);
  signal.addEventListener("abort", () => {
    off();
    close();
  });
  return {
    lost: AUTH_LOST_CODES,
    admit: () =>
      new Promise((over) => {
        admitted = over;
        ask();
      }),
    ask,
    other: () => {
      if (looking === 0) {
        ask();
      }
    },
    client,
    run,
    person: () => me,
    renew: async () => {
      const now = await client.me();
      if (now.ok && now.data.user.id === me?.user.id) {
        me = now.data;
      } else if (now.ok || isLost(now)) {
        ask();
      }
    },
    signOut: async () => {
      const left = await client.logout();
      if (left.ok || isLost(left)) {
        return undefined;
      }
      if (left.code === "account_mismatch") {
        ask();
      }
      return left.status === 0 ? WORDS.stillIn : WORDS.refused;
    },
    gone,
    confirm: async (send) => {
      let last: Answer | undefined;
      const answer = await stepUp(
        async (cancelled) => {
          last = await send(cancelled);
          return settled(last);
        },
        { client, reason: WORDS.recent, run, signal },
      );
      if (answer.kind === "done" || (last?.ok === false && last.mayHaveRun)) {
        return last;
      }
      return answer.kind === "failed" ? answer.words : undefined;
    },
  };
}

const isPlace = (path: string): boolean => PLACES.some((place) => place === path);

/** Goes from an address in front of the app to the one a person wanted. */
function leavePlace(): void {
  if (isPlace(location.pathname)) {
    const next = new URLSearchParams(location.search).get("next") ?? "";
    history.replaceState(null, "", codec.localPath().parse(next) ?? "/");
  }
}

/** `answer` as access reads one: by its code and its reason. */
function settled(answer: Answer): Settled<unknown> {
  if (answer.ok) {
    return answer as unknown as Settled<unknown>;
  }
  const { status } = answer;
  const refused = "envelope" in answer ? answer : undefined;
  const reason = refused?.envelope.detail?.["reason"];
  return {
    ok: false,
    status,
    error: "",
    ...(refused && { code: refused.code }),
    ...(typeof reason === "string" && { reason }),
  } as unknown as Settled<unknown>;
}
