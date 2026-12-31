/**
 * own.ts — whose page this is: each answer says it, and each call says it back,
 * so that a page made for one person never acts for the next.
 * @module
 */

import type { AuthTransport } from "@cplieger/access";
import { accountHintOf, createFetch } from "@cplieger/reactive/fetch";

export interface Own {
  /** The account of the last answer, as `Account-Expect` takes it. */
  readonly account: () => string | undefined;
  /** The options of a generated call, with the account. */
  readonly opts: <T extends object>(opts?: T) => T & { readonly expect?: string };
  /** What access's client sends through. */
  readonly transport: AuthTransport;
}

/** `base` is for tests. */
export function ownOf(base: AuthTransport = createFetch({ redirect: "error" })): Own {
  let account: string | undefined;
  const opts: Own["opts"] = <T extends object>(options?: T) =>
    ({ ...options, ...(account !== undefined && { expect: account }) }) as T;
  return {
    account: () => account,
    opts,
    transport: {
      requestRaw: async (method, path, options) => {
        const answer = await base.requestRaw(
          method,
          path,
          method === "GET" ? options : opts(options),
        );
        account = (answer.headers && accountHintOf(answer.headers)) ?? account;
        return answer;
      },
    },
  };
}
