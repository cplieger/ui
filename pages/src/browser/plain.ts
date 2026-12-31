/**
 * plain.ts — sends the calls that a page of ui names by their address alone,
 * below that of the app's API.
 * @module
 */

import { accountHintOf, createFetch } from "@cplieger/reactive/fetch";
import type { Send } from "@cplieger/ui/needs";

import type { Door } from "./door.ts";
import { naming } from "./naming.ts";

interface PlainOptions {
  /** The version of the API the app was built for. */
  readonly wire: string;
  readonly door?: Door | undefined;
  readonly fetchFn?: typeof fetch | undefined;
  /** Told of each answer whether one came at all. */
  readonly heard?: ((isReached: boolean) => void) | undefined;
}

/** What sends below a path, such as `/api/needs`. */
export function plainOf({ wire, door, fetchFn, heard }: PlainOptions): (base: string) => Send {
  const transport = naming(
    createFetch({
      redirect: "error",
      wireVersion: wire,
      ...(fetchFn && { fetchFn }),
      ...(door && {
        authLostCodes: door.lost,
        onAuthLost: () => {
          door.ask();
        },
      }),
    }),
    () => door,
  );
  return (base) =>
    async ({ method, path, body, signal }) => {
      const answer = await transport.requestRaw(method, base + path, {
        signal,
        ...(body !== undefined && { body }),
      });
      if (answer.ok || answer.code !== "cancelled") {
        heard?.(answer.status > 0);
      }
      if (!answer.ok) {
        if (answer.status === 0) {
          throw new Error(answer.error);
        }
        return { status: answer.status, body: answer.body };
      }
      const now = accountHintOf(answer.headers);
      const account = door?.account();
      if (now !== undefined && account !== undefined && now !== account) {
        door?.other();
        throw new Error("the answer is for somebody else");
      }
      return { status: answer.status, body: answer.data };
    };
}
