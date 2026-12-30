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

import { lost, type Said } from "./answer.js";
import { ENDED, question, read, untilEnded, type Slot } from "./screen.js";
import type { SignedInScreen } from "./signed-in.js";

/** Asks, links on a yes, and says in `into` how it ended. `changed` runs when
 *  the account may have a link now. */
export async function askLink(x: SignedInScreen, into: Slot, changed: () => void): Promise<void> {
  const { client, w, provider, signal } = x;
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
  const failed = (r: AuthErr): void => {
    x.unread(r, into, () => {
      into.clear();
      void askLink(x, into, changed);
    });
  };
  const pending = await untilEnded(() => read(() => pendingLink(client)), signal);
  if (pending === ENDED) {
    return;
  }
  if (!pending.ok) {
    if (authCode(pending) === "not_found") {
      into.show(again.tone, again.text);
    } else {
      failed(pending);
    }
    return;
  }
  // Read after what waits, which is one session's: whoever is there now is
  // its person, or the link is refused.
  const me = await untilEnded(() => read(() => client.me()), signal);
  if (me === ENDED) {
    return;
  }
  if (!me.ok) {
    failed(me);
    return;
  }
  const { attempt, username_hint: name } = pending.data;
  const yes = await question(w["oidc.askSentence"](provider), {
    title: w["oidc.askQuestion"](provider),
    answer: w["oidc.askAnswer"],
    cancel: w["oidc.askCancel"],
    details: [
      { label: w["oidc.askThere"](provider), value: name ?? w["oidc.askNoName"](provider) },
      { label: w["oidc.askHere"], value: me.data.user.username },
    ],
  });
  if (!yes) {
    return;
  }
  const result = await x.attempt("auth.pending_link", () => completePendingLink(client, attempt));
  if (signal.aborted) {
    return;
  }
  const answer = { kind: "done", result } as const;
  if (x.settle(answer, into, own)) {
    into.show("success", w["oidc.linked"](provider));
    changed();
  } else if (lost(answer) || (!result.ok && authCode(result) === "auth_already_linked")) {
    changed();
  }
}
