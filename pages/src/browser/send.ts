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
  how: Partial<Reading> & { readonly account?: string },
) => Promise<Answer>;

/** What stands in place of an answer for somebody else. */
const NOT_OURS: Answer = {
  ok: false,
  failure: "cancelled",
  status: 0,
  sent: true,
  mayHaveRun: false,
};

/** Sends the calls of the plan by the generated client's `endpoints`, until
 *  `signal` ends. `changed` is told when an answer is for another person than
 *  the ones before it, and nobody else sees that answer. */
export function senderOf(
  calls: Plan["calls"],
  endpoints: Readonly<Record<string, Endpoint>>,
  messages: Teller,
  changed: () => void,
  signal: AbortSignal,
): Send {
  let who: string | undefined;
  return async (call, args, { account, passive, signal: own = signal }) => {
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
        ...(reads !== true && {
          onAgain: () => {
            waiting ??= messages.tell({ title: AGAIN, busy: true });
          },
        }),
      },
    );
    waiting?.dismiss();
    const now = answer.ok ? accountHintOf(answer.headers) : undefined;
    if (now === undefined || now === who) {
      return answer;
    }
    const isOther = who !== undefined;
    who = now;
    if (isOther) {
      changed();
    }
    return isOther ? NOT_OURS : answer;
  };
}
