/**
 * send.ts — the `send` of a ready page, such as the one of the backups, for an
 * app whose server asks for a recent sign-in before some of its calls.
 * @module
 */

import type { AuthResult, Settled } from "@cplieger/access";

import type { Answer, Send } from "../../core/call/call.js";
import { textOf } from "../../core/call/shape.js";
import { stepUp, type StepUpOptions } from "./step-up.js";

const RECENT = "auth_recent_auth_required";

/**
 * Sends with `send`. When the server wants a recent sign-in, the person
 * confirms and the call goes once more. When they do not or cannot, the page
 * gets a refusal that says so.
 */
export function sendConfirmed(send: Send, options: StepUpOptions): Send {
  return async (call) => {
    let last: { readonly answer: Answer } | { readonly lost: unknown } | undefined;
    const came = await stepUp(async () => {
      try {
        last = { answer: await send(call) };
      } catch (lost) {
        last = { lost };
      }
      return settled("answer" in last ? last.answer : undefined);
    }, options);
    if (last !== undefined && "lost" in last) {
      throw last.lost;
    }
    return came.kind === "failed" || last === undefined
      ? {
          status: 403,
          body: { code: RECENT, message: came.kind === "failed" ? came.words : "" },
        }
      : last.answer;
  };
}

/** What `stepUp` has to know of an answer: whether a recent sign-in is wanted. */
function settled(answer: Answer | undefined): Settled<undefined> {
  const { status = 0, body } = answer ?? {};
  const reason = textOf(body, "reason");
  const is: AuthResult<undefined> =
    textOf(body, "code") === RECENT
      ? { ok: false, status, error: RECENT, code: RECENT, ...(reason !== "" && { reason }) }
      : { ok: true, status, data: undefined, headers: new Headers() };
  return is as Settled<undefined>;
}
