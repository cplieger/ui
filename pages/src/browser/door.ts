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
  type Runner,
  sendConfirmed,
  type SignedOutReason,
  stepUp,
  trustedDevice,
  type TrustedDevice,
} from "@cplieger/ui/account";

import { PLACES } from "../plan.ts";
import type { PlainSend } from "./plain.ts";
import type { Answer } from "./calls.ts";
import { gateOf } from "./gate.ts";
import { keepOnlyFor } from "./kept.ts";
import { watching } from "./naming.ts";

export interface Door {
  /** The codes that say that nobody is signed in any more. */
  readonly lost: readonly string[];
  /** Ends once somebody is signed in, and the address is one of the app's. */
  admit(): Promise<void>;
  /** Asks who is there: the sign-in has ended, or another one began. */
  ask(): void;
  /** The account of the person who was let in, as the server names it. */
  account(): string | undefined;
  /** Told that a `me` is for another account than the page was made for, by
   *  whoever asked. */
  other(): void;
  /** Sends by `send`, once more after a fresh sign-in where the server wants
   *  one. `undefined` where the person gave none, or a sentence why not. */
  confirm(send: (signal: AbortSignal) => Promise<Answer>): Promise<Answer | string | undefined>;
  /** The same for a page of ui that names its calls by their address. */
  confirmed(send: PlainSend): PlainSend;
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

/** What the first start of an app has of the door. */
export interface SetupAt {
  readonly client: AuthClient;
  readonly trusted: TrustedDevice;
  readonly run: Runner;
  readonly signal: AbortSignal;
  /** Finds out who has just made the account, whom every call of the steps is
   *  for. It throws where the server does not say it. */
  readonly learn: () => Promise<void>;
  /** The way into the app. */
  readonly done: () => void;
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
  /** The first start of the app, in place of the account alone. */
  readonly setup?: ((panel: HTMLElement, at: SetupAt) => void) | undefined;
  /** Goes to an address and leaves nothing of the page. */
  readonly leave?: (address: string) => void;
  /** Who was let in already, and their account as the server names it. */
  readonly there?: { readonly me: MeResponse; readonly account: string | undefined };
  /** Told that the person wants the home at `/`, which the server answers with a
   *  shell of its own, in place of the address there is. */
  readonly home?: (address: string) => void;
}

/** What `me` may do, to be compared. */
export const mayOf = (me: MeResponse | undefined): string =>
  JSON.stringify([me?.owner, me?.single_user, me?.user.rights]);

/** Whether the person may make a call that asks for `right`. In an app without
 *  accounts everybody may. */
export function mayWith(door: Door | undefined, right: string | undefined): boolean {
  const me = door?.person();
  return (
    door === undefined ||
    right === undefined ||
    me?.owner === true ||
    me?.user.rights.some(({ name, counts }) => name === right && counts) === true
  );
}

const isLost = (answer: Parameters<typeof authCode>[0]): boolean =>
  AUTH_LOST_CODES.some((code) => code === authCode(answer));

const WORDS = {
  unreachable: "The server cannot be reached.",
  retry: "Try again",
  recent: "This needs a recent sign-in.",
  another: "Somebody else is signed in now.",
  reload: "Reload",
  out: "You are signed out.",
  signIn: "Sign in",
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
    fetch: watching(createFetch({ redirect: "error" }), () => own),
    trustedDevice: trusted.is,
  });
  return (behind: Behind): Door => (own = door(client, trusted, behind));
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
    setup,
    reload = () => {
      location.reload();
    },
    leave = (address) => {
      location.assign(address);
    },
    there,
    home,
  }: Behind,
): Door {
  const run = accountRunner(defineAction);
  /** The person the app was shown to. */
  let me = there?.me;
  let account = there?.account;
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
  /** The app is being set up. Nobody comes in before that is over, or before the
   *  sign-in has ended. */
  let isSettingUp = false;
  /** The page is being left for good. */
  let isLeft = false;
  let admitted: () => void = () => undefined;

  const close = (): void => {
    gate?.life.abort();
    gate?.root.remove();
    gate = undefined;
    isAsked = false;
  };
  /** Keeps who is there. */
  const isHere = ({ data, headers }: { readonly data: MeResponse; readonly headers: Headers }) => {
    me = data;
    account = accountHintOf(headers);
    keepOnlyFor(account);
    arrived = "session-ended";
  };
  /** Puts what `fill` makes in front of the app, in place of the last. */
  const stand = (fill: (panel: HTMLElement, life: AbortSignal) => void, isLong = false): void => {
    close();
    const life = new AbortController();
    const { root, panel } = gateOf(name, isLong);
    gate = { root, life };
    hide(true);
    host.append(root);
    fill(panel, AbortSignal.any([signal, life.signal]));
  };

  const standWith = (words: string, label: string, run: () => void): void => {
    stand((panel) => {
      panel.append(
        el("p", { role: "alert" }, words),
        el("button", { type: "button", className: "cp-button", onclick: run }, label),
      );
    });
  };

  const screen = async (nth: number): Promise<void> => {
    const state = await client.state();
    if (signal.aborted || nth !== looks) {
      return;
    }
    const place = location.pathname;
    const onSignedIn = (): void => {
      isAsked = false;
      isSettingUp = false;
      // Every tab finds out who is there, this one first.
      accountChanged();
    };
    const isNew = state.ok && state.data.setup_required;
    stand(
      (panel, life) => {
        isAsked = true;
        const every = { client, trusted, app: name, run, signal: life };
        if (isNew && setup !== undefined) {
          isSettingUp = true;
          const learn = async (): Promise<void> => {
            if (me !== undefined) {
              return;
            }
            const now = await client.me();
            if (now.ok) {
              isHere(now);
              return;
            }
            if (isLost(now)) {
              isSettingUp = false;
              isAsked = false;
              ask();
            }
            throw new Error("pages: the server does not say who has made the account");
          };
          setup(panel, { client, trusted, run, signal: life, learn, done: onSignedIn });
        } else if (isNew) {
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
      },
      isNew && setup !== undefined,
    );
  };

  /** Finds out who is there. */
  const look = async (): Promise<void> => {
    if (isSettingUp && me === undefined) {
      return;
    }
    looks += 1;
    const nth = looks;
    looking += 1;
    const now = await client.me().finally(() => {
      looking -= 1;
    });
    if (signal.aborted || nth !== looks) {
      return;
    }
    if (
      now.ok ? me !== undefined && me.user.id !== now.data.user.id : now.code === "account_mismatch"
    ) {
      // It stands there when a browser asks whether to leave, and one stays.
      standWith(WORDS.another, WORDS.reload, reload);
      reload();
      return;
    }
    if (isSettingUp && (now.ok || !isLost(now))) {
      // The steps go on, and say themselves when the server is away.
      hide(false);
      return;
    }
    if (now.ok) {
      isHere(now);
      const next = nextOf();
      close();
      if (home && next !== undefined && new URL(next, location.origin).pathname === "/") {
        home(next);
      } else if (next !== undefined) {
        history.replaceState(null, "", next);
      }
      hide(false);
      admitted();
    } else if (isLost(now)) {
      keepOnlyFor(undefined);
      if (!isAsked || isSettingUp) {
        isSettingUp = false;
        await screen(nth);
      }
    } else if (!isAsked) {
      standWith(WORDS.unreachable, WORDS.retry, ask);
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
      // Nothing of this person stays behind the sign-in, and no answer that is
      // still on its way shows the page again.
      looks += 1;
      keepOnlyFor(undefined);
      const go = (): void => {
        leave(`/sign-in?arrived=${reason}`);
      };
      standWith(WORDS.out, WORDS.signIn, go);
      go();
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
    account: () => account,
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
      } else if (now.ok || isLost(now) || now.code === "account_mismatch") {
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
    confirmed: (send) => sendConfirmed(send, { client, reason: WORDS.recent, run, signal }),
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

/** The address a person wanted, on one in front of the app. */
const nextOf = (): string | undefined =>
  isPlace(location.pathname)
    ? (codec.localPath().parse(new URLSearchParams(location.search).get("next") ?? "") ?? "/")
    : undefined;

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
