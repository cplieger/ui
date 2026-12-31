/**
 * naming.ts — whose page this is: each call that changes something says it.
 * @module
 */

import type { AuthTransport } from "@cplieger/access";
import { accountHintOf } from "@cplieger/reactive/fetch";

/** Who was let in, for the calls of the page. */
interface LetIn {
  /** The account as the server names it, or `undefined` before anybody is there. */
  account(): string | undefined;
  /** Told that the server has named another account than that. */
  other(): void;
}

/** `transport`, with the account of the person who was let in named in each call
 *  that changes something. access refuses a call without it, so that a page made
 *  for one person never acts for another who has signed in meanwhile. A `me` for
 *  another one goes to `other`, and the page begins anew.
 */
export function naming(transport: AuthTransport, door: () => LetIn | undefined): AuthTransport {
  return {
    requestRaw: async (method, path, options) => {
      const isRead = method === "GET";
      const own = door();
      const account = own?.account();
      const answer = await transport.requestRaw(method, path, {
        ...options,
        ...(!isRead && account !== undefined && { expect: account }),
      });
      if (isRead && answer.ok && new URL(path, location.href).pathname.endsWith("/me")) {
        const now = accountHintOf(answer.headers);
        if (now !== undefined && account !== undefined && now !== account) {
          own?.other();
        }
      }
      return answer;
    },
  };
}
