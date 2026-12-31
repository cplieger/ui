/**
 * call.ts — the calls of a ready page, each sent with the app's own `send`,
 * and what came of it: done, refused, or nobody can say.
 * @module
 * @internal
 */

import { textOf } from "./shape.js";

/** How long an answer is waited for. A call that never ends would keep every later one waiting. */
const WAIT_MS = 60_000;

/** The codes of an app that cannot say itself whether it did what was asked. */
const UNSURE = new Set(["", "internal_error", "outcome_unknown"]);

/** One call to the server. */
export interface Call {
  readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** What follows the prefix your server serves the calls of the page at, such as `/jobs?output=`. */
  readonly path: string;
  /** Sent as JSON. A call without one has no body. */
  readonly body?: unknown;
  /** Ends the call, with the page or when no answer came in time. */
  readonly signal: AbortSignal;
  /** Nobody asked for it: a timer did, or the news. Send it with `Wire-Passive: ?1`, so that an open
   *  page does not keep a sign-in alive. */
  readonly passive?: true;
}

/** What the server answered, a refusal too. */
export interface Answer {
  readonly status: number;
  /** The parsed JSON body, `undefined` when it was none. */
  readonly body: unknown;
}

/**
 * Sends one call and never repeats it. It rejects when no answer came, so that nobody can say
 * whether the server did what was asked.
 */
export type Send = (call: Call) => Promise<Answer>;

/** `send` for the readings that nobody asked for. */
export const passively =
  (send: Send): Send =>
  (call) =>
    send({ ...call, passive: true });

/** Why the server did not do what was asked. */
export interface Refused {
  readonly code: string;
  readonly message: string;
}

/** What came of a call. `unknown` means that the server may or may not have done it. */
export type Outcome<T, R extends Refused = Refused> =
  | { readonly kind: "done"; readonly value: T }
  | { readonly kind: "refused"; readonly refusal: R }
  | { readonly kind: "unknown" };

export type Caller<R extends Refused> = <T>(
  method: Call["method"],
  path: string,
  read: (body: unknown) => T,
  body?: unknown,
  /** How long the answer is waited for, in ms. Default: a minute. */
  waitMs?: number,
) => Promise<Outcome<T, R>>;

/**
 * Sends each call with `send`. `more` reads what a refusal says beside its code. Once `signal` has
 * ended nothing is sent any more, and what still comes is `unknown`.
 */
export function caller<R extends Refused>(
  send: Send,
  signal: AbortSignal,
  more: (refused: Refused, body: unknown) => R,
): Caller<R> {
  const over = (): boolean => signal.aborted;
  return async (method, path, read, body, waitMs = WAIT_MS) => {
    if (over()) {
      return { kind: "unknown" };
    }
    let answer: Answer;
    try {
      const until = AbortSignal.any([signal, AbortSignal.timeout(waitMs)]);
      const ended = new Promise<never>((_, reject) => {
        until.addEventListener("abort", () => {
          reject(new Error("no answer in time"));
        });
      });
      // A `send` that does not end with its signal keeps nobody waiting either.
      answer = await Promise.race([
        send({ method, path, signal: until, ...(body !== undefined && { body }) }),
        ended,
      ]);
    } catch {
      return { kind: "unknown" };
    }
    if (over()) {
      return { kind: "unknown" };
    }
    if (answer.status >= 200 && answer.status < 300) {
      try {
        return { kind: "done", value: read(answer.body) };
      } catch {
        return { kind: "unknown" };
      }
    }
    // Only the app's own refusals have a code. A proxy's 502 says nothing about what was done.
    const code = textOf(answer.body, "code");
    return UNSURE.has(code)
      ? { kind: "unknown" }
      : {
          kind: "refused",
          refusal: more({ code, message: textOf(answer.body, "message") }, answer.body),
        };
  };
}
