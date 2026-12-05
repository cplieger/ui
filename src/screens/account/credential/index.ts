/**
 * The one way out for a password, a temporary password, a setup or
 * recovery credential, and a step-up's proof. `send` hands the runner a
 * closure that decides, as the runner calls it, whether the call may still
 * go: the flow is on, and the state the screen holds at that moment lets
 * the credential cross. A runner that holds work therefore sends nothing
 * the state has since forbidden. Screens import this file, never raw.ts.
 * @module
 */

import type { Policy } from "../screen.js";
import {
  CEREMONY,
  METHOD,
  ROUTES,
  type AnswerOf,
  type ClientOf,
  type RequestOf,
  type Route as RawRoute,
} from "./raw.js";
import { refusal, type Reading, type Refusal } from "./rules.js";

/** A credential call `send` can make. */
export type Route = RawRoute;

/** Why a call stayed home: its flow ended, or the state refused it. */
export type Why = "ended" | Refusal;

/** The rejection of a call `send` kept home. */
export class Withheld extends Error {
  constructor(readonly why: Why) {
    super(`withheld: ${why}`);
  }
}

/** What `send` checks a call against, each read as the runner calls. */
export interface Gate extends Reading {
  readonly policy: () => Policy;
  /** False once the flow the call belongs to ended. Default: always on. */
  readonly alive?: () => boolean;
  /** Told why a call stayed home, before its closure rejects, so the
   *  screen can say so rather than show a failure. */
  readonly withheld?: (why: Refusal) => void;
}

/** `gate` that remembers why it last kept a call home, until `clear`. */
export function watched(gate: Omit<Gate, "withheld">): Gate & {
  readonly why: () => Refusal | undefined;
  readonly clear: () => void;
} {
  let why: Refusal | undefined;
  return {
    ...gate,
    withheld: (w) => {
      why = w;
    },
    why: () => why,
    clear: () => {
      why = undefined;
    },
  };
}

/** A pending passkey ceremony `@cplieger/access` runs. */
export type Ceremony = keyof typeof CEREMONY;

/**
 * The client to hand `@cplieger/access`'s function for `kind`: a
 * null-prototype object with only that ceremony's begin and finish, each
 * sent through `send` on `gate` as access calls it.
 */
export function ceremony(gate: Gate, kind: Ceremony, client: object): object {
  const scoped = Object.create(null) as Record<string, (...a: unknown[]) => Promise<unknown>>;
  const [begin, finish] = CEREMONY[kind];
  scoped[METHOD[begin]] = (q) => send(gate, begin, client, q as RequestOf<typeof begin>)();
  scoped[METHOD[finish]] = (c, credential) =>
    send(gate, finish, client, [c as string, credential])();
  return Object.freeze(scoped);
}

/** True when `client` has the method `route` calls. */
export function sendable(client: object, route: Route): boolean {
  return typeof (client as Record<string, unknown>)[METHOD[route]] === "function";
}

/** The step-up write `withStepUp` calls as `prop`, if `prop` is one. */
export function stepUpRoute(
  prop: string | symbol,
): "step-up-password" | "step-up-code" | "step-up-passkey" | undefined {
  switch (prop) {
    case METHOD["step-up-password"]:
      return "step-up-password";
    case METHOD["step-up-code"]:
      return "step-up-code";
    case METHOD["step-up-passkey"]:
      return "step-up-passkey";
    default:
      return undefined;
  }
}

/**
 * The work to hand the runner for `route`: as the runner calls it, it
 * checks the flow and the state the gate reads then, and sends `q` on
 * `client` only when both allow it; otherwise it rejects with `Withheld`.
 */
export function send<R extends Route>(
  gate: Gate,
  route: R,
  client: ClientOf<R>,
  q: RequestOf<R>,
): () => Promise<AnswerOf<R>> {
  return () => {
    if (gate.alive?.() === false) {
      return Promise.reject(new Withheld("ended"));
    }
    const why = refusal(gate, route, gate.policy(), q);
    if (why !== undefined) {
      gate.withheld?.(why);
      return Promise.reject(new Withheld(why));
    }
    const go = ROUTES[route] as (c: ClientOf<R>, q: RequestOf<R>) => Promise<AnswerOf<R>>;
    return go(client, q);
  };
}
