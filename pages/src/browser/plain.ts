/**
 * plain.ts — sends the calls that a page of ui names by their address alone,
 * below that of the app's API.
 * @module
 */

import { accountHintOf, createFetch } from "@cplieger/reactive/fetch";
import type { Send as PlainSend } from "@cplieger/ui/needs";

import type { Door } from "./door.ts";

export type { PlainSend };

interface PlainOptions {
  /** The version of the API the app was built for. */
  readonly wire: string;
  readonly door?: Door | undefined;
  readonly fetchFn?: typeof fetch | undefined;
  /** Told of each call whether the app has answered it. */
  readonly heard?: ((isReached: boolean) => void) | undefined;
}

/** What sends below a path, such as `/api/needs`. */
export function plainOf({ wire, door, fetchFn, heard }: PlainOptions): (base: string) => PlainSend {
  const transport = createFetch({
    redirect: "error",
    wireVersion: wire,
    ...(fetchFn && { fetchFn }),
    ...(door && {
      authLostCodes: door.lost,
      onAuthLost: () => {
        door.ask();
      },
    }),
  });
  return (base) =>
    async ({ method, path, body, signal, passive }) => {
      const account = door?.account();
      const answer = await transport.requestRaw(method, base + path, {
        signal,
        // A page made for one person never acts for another who has signed in meanwhile.
        ...(method !== "GET" && account !== undefined && { expect: account }),
        ...(body !== undefined && { body }),
        ...(passive === true && { passive }),
      });
      const now = answer.headers && accountHintOf(answer.headers);
      if (now !== undefined && account !== undefined && now !== account) {
        door?.other();
        throw new Error("the answer is for somebody else");
      }
      if (answer.ok) {
        heard?.(true);
        return { status: answer.status, body: answer.data };
      }
      const { code, status, headers } = answer;
      if (status > 0 || code !== "cancelled") {
        const isForeign = code === "unexpected" && headers?.has("Wire-Version") !== true;
        heard?.(status > 0 && !isForeign);
      }
      if (status === 0) {
        throw new Error(answer.error);
      }
      return { status, body: answer.body };
    };
}
