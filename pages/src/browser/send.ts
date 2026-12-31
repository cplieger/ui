/**
 * send.ts — sends a call of the plan, and says when it has to be sent again.
 * @module
 */

import { accountHintOf, clientRequest, type EndpointSpec } from "@cplieger/reactive/fetch";

import type { CallPlan, Plan } from "../plan.ts";
import type { Answer } from "./calls.ts";
import type { Reading } from "./live.ts";
import type { Teller } from "./tell.ts";

/** What the generated client has of a call. */
export interface Endpoint {
  readonly request: (args: Readonly<Record<string, unknown>>) => EndpointSpec | undefined;
  readonly decode: (value: unknown, status: number) => unknown;
}

const AGAIN = "No connection, trying again";

export type Send = (
  call: string,
  args: Readonly<Record<string, unknown>>,
  how: Partial<Reading> & { readonly account?: string; readonly timeoutMs?: number },
) => Promise<Answer>;

/** What stands in place of an answer for somebody else. */
const NOT_OURS: Answer = {
  ok: false,
  failure: "cancelled",
  status: 0,
  sent: true,
  mayHaveRun: false,
};

/** Whom the answers are for. */
export interface Watch {
  /** Whoever was let in, as the server names them, where it does. */
  readonly account: () => string | undefined;
  /** Told of each answer for somebody else, which nobody sees. */
  readonly changed: () => void;
}

/** Sends the calls of the plan by the generated client's `endpoints`, until
 *  `signal` ends. */
export function senderOf(
  calls: Plan["calls"],
  endpoints: Readonly<Record<string, Endpoint>>,
  messages: Teller,
  watch: Watch | undefined,
  signal: AbortSignal,
): Send {
  return async (call, args, { account, passive, timeoutMs, signal: own = signal }) => {
    const { body, reads }: Partial<CallPlan> = calls[call] ?? {};
    const endpoint = endpoints[call];
    if (endpoint === undefined) {
      throw new TypeError(`pages: the client has no "${call}"`);
    }
    let waiting: ReturnType<Teller["tell"]> | undefined;
    const answer = await clientRequest(
      endpoint.request(body === true ? { body: {}, ...args } : args),
      endpoint.decode,
      {
        signal: own,
        ...(account !== undefined && { expect: account }),
        ...(passive === true && { passive }),
        ...(timeoutMs !== undefined && { timeoutMs }),
        ...(reads !== true && {
          onAgain: () => {
            waiting ??= messages.tell({ title: AGAIN, busy: true });
          },
        }),
      },
    );
    waiting?.dismiss();
    const { headers } = answer as { readonly headers?: Headers };
    const now = headers && accountHintOf(headers);
    const ours = watch?.account();
    if (now === undefined || ours === undefined || now === ours) {
      return answer;
    }
    watch?.changed();
    return NOT_OURS;
  };
}
