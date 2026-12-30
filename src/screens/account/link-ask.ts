/**
 * link-ask.ts — the question a link to single sign-on comes back with: which
 * account the provider signed in, and whether to link it. Nothing is linked
 * before the yes, since the browser may hold another person's sign-in there.
 * @module
 */

import {
  authCode,
  authReason,
  completePendingLink,
  pendingLink,
  type AuthErr,
} from "@cplieger/access";

import type { Said } from "./answer.js";
import { ENDED, question, read, untilEnded, type Slot } from "./screen.js";
import type { SignedInScreen } from "./signed-in.js";

/** Asks, links on a yes, and says in `into` how it ended. */
export async function askLink(
  x: SignedInScreen,
  username: string,
  into: Slot,
  linked: () => void,
): Promise<void> {
  const { client, w, provider } = x;
  const again: Said = { tone: "warning", text: w["oidc.linkAgain"](provider) };
  /** A confirmation in place would renew the session, which ends the
   *  waiting link, so each of these starts anew at the provider. */
  const own = (r: AuthErr): Said | undefined => {
    switch (authCode(r)) {
      case "not_found":
        return again;
      case "auth_recent_auth_required":
        return { tone: "warning", text: w["oidc.linkRecent"](provider) };
      case "auth_oidc_failed":
        return authReason(r) === "confirm_required" ? again : undefined;
      default:
        return undefined;
    }
  };
  const pending = await untilEnded(() => read(() => pendingLink(client)), x.signal);
  if (pending === ENDED) {
    return;
  }
  if (!pending.ok) {
    if (authCode(pending) === "not_found") {
      into.show(again.tone, again.text);
    } else {
      x.unread(pending, into, () => {
        into.clear();
        void askLink(x, username, into, linked);
      });
    }
    return;
  }
  const { attempt, username_hint: name } = pending.data;
  const yes = await question(w["oidc.askSentence"](provider, name, username), {
    title: w["oidc.askQuestion"](provider),
    answer: w["oidc.askAnswer"],
    cancel: w["oidc.askCancel"],
  });
  if (!yes) {
    return;
  }
  const result = await x.attempt("auth.pending_link", () => completePendingLink(client, attempt));
  if (x.signal.aborted) {
    return;
  }
  if (x.settle({ kind: "done", result }, into, own)) {
    into.show("success", w["oidc.linked"](provider));
    linked();
  }
}
