/**
 * naming.ts — whose page this is.
 * @module
 */

import type { AuthTransport } from "@cplieger/access";
import { accountHintOf } from "@cplieger/reactive/fetch";

/** Who was let in, for the calls of the page. */
interface LetIn {
  /** The account as the server names it, or `undefined` before anybody is there. */
  account(): string | undefined;
  /** Told that a `me` is for another account than that. */
  other(): void;
  /** Finds out anew who is there. */
  ask(): void;
}

/** `transport`, which tells `other` when a `me` is for another person than the
 *  one who was let in, or a change is refused for that, so that the page begins
 *  anew. access's client names the
 *  account of the page in each call that changes something. */
export function watching(transport: AuthTransport, door: () => LetIn | undefined): AuthTransport {
  return {
    requestRaw: async (method, path, options) => {
      const own = door();
      const account = own?.account();
      const answer = await transport.requestRaw(method, path, options);
      if (method === "GET" && answer.ok && new URL(path, location.href).pathname.endsWith("/me")) {
        const now = accountHintOf(answer.headers);
        if (now !== undefined && account !== undefined && now !== account) {
          own?.other();
        }
      }
      if (!answer.ok && answer.code === "account_mismatch") {
        own?.ask();
      }
      return answer;
    },
  };
}
