/**
 * naming.ts — whose page a call comes from.
 * @module
 */

import type { AuthTransport } from "@cplieger/access";
import { accountHintOf } from "@cplieger/reactive/fetch";

/** `transport`, with the account of the last `me` named in each call that
 *  changes something: access refuses one without it, so that a page made for one
 *  person never acts for another who has signed in meanwhile.
 *  @internal */
export function naming(transport: AuthTransport): AuthTransport {
  let account: string | undefined;
  return {
    requestRaw: async (method, path, options) => {
      const isRead = method === "GET";
      const answer = await transport.requestRaw(method, path, {
        ...options,
        ...(!isRead && account !== undefined && { expect: account }),
      });
      if (isRead && answer.ok && new URL(path, location.href).pathname.endsWith("/me")) {
        account = accountHintOf(answer.headers);
      }
      return answer;
    },
  };
}
