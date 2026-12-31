/**
 * link.ts — the forms of "Link this identity", the sign-in screen's view
 * after a single sign-on return that no account uses (the pending link):
 * the account this browser is signed in to, the owner's temporary password
 * under `sso: "only"`, and "Create a new account" when the answer offers it.
 * @module
 */

import {
  authCode,
  authReason,
  completePendingLink,
  confirmPendingLink,
  pendingLink,
  type AuthErr,
  type AuthResult,
  type PendingLinkResponse,
} from "@cplieger/access";

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { h } from "../../core/tree/tree.js";
import { generic, type Said } from "./answer.js";
import { about, actionButton, addressField, field, heading, line } from "./dom.js";
import { emptyError, gateForm, providerButton, type GateScreen } from "./gate.js";
import type { SignedIn } from "./pending.js";
import type { AccountAction } from "./run.js";
import { cycle, ENDED, read, untilEnded } from "./screen.js";
import type { AccountWords } from "./words.js";

export interface LinkContext {
  readonly x: GateScreen;
  readonly provider: string;
  /** The attempt of the identity the page shows: every write on it sends
   *  it. */
  readonly attempt: string;
  /** Signed in, with the identity linked. */
  readonly done: (signedIn: SignedIn) => void;
  /** Back to the plain sign-in screen, saying why. */
  readonly reload: (said: Said) => void;
  /** Draws the link again from a fresh state, saying why. */
  readonly redraw: (said: Said) => void;
  /** Draws the link again as for a signed-out browser, saying why. */
  readonly signedOut: (said: Said) => void;
  /** The browser's own sign-in is too old to link with: offers a new one,
   *  saying why. */
  readonly renew: (said: Said) => void;
}

/** The words for a pending link that cannot go on: its sign-in lapsed,
 *  or its read or the link flow's start was refused. */
export const lapsed = (r: AuthErr, w: AccountWords, provider: string): Said =>
  authCode(r) === "not_found"
    ? { tone: "warning", text: w["link.expired"](provider) }
    : generic(r, w);

/** A refusal that says this browser has no session. */
export const signedOutBy = (r: AuthErr): boolean =>
  authCode(r) === "auth_session_expired" || authCode(r) === "auth_required";

/** A write answered `not_found`: the identity it named ended, or a newer
 *  provider sign-in in this browser replaced it, which a fresh pending read
 *  tells apart. */
async function notFound(c: LinkContext, r: AuthErr): Promise<void> {
  const { x } = c;
  const now = await untilEnded(() => read(() => pendingLink(x.client)), x.until);
  if (now === ENDED || x.until.aborted) {
    return;
  }
  if (now.ok && now.data.attempt !== c.attempt) {
    c.redraw({ tone: "warning", text: x.w["link.replaced"] });
    return;
  }
  c.reload(lapsed(r, x.w, c.provider));
}

/** Shows a refusal of a write on the pending identity, or of the confirm's
 *  start. */
async function refused(c: LinkContext, r: AuthErr | null): Promise<void> {
  const { x, provider } = c;
  const code = r === null ? undefined : authCode(r);
  const reason = r === null ? undefined : authReason(r);
  if (r !== null && code === "not_found") {
    await notFound(c, r);
  } else if (code === "auth_oidc_failed" && reason === "confirm_required") {
    // The rules refuse the submit until the provider signs the identity in again.
    await confirmPending(c);
  } else if (code === "auth_forbidden" && reason === "not_admitted") {
    // access cleared the pending identity, so the attempt ends.
    c.reload({ tone: "danger", text: x.w["auth_forbidden.not_admitted"] });
  } else if (code === "auth_second_factor_required") {
    // access keeps the identity pending, so a confirm whose provider
    // sign-in reports a second factor lets the next submit through. With no
    // reason the rule was turned on while the submit ran.
    const why = reason === "oidc_assurance" ? "link.noSecondFactor" : "link.secondFactorApplied";
    x.say({ tone: "warning", text: x.w[why](provider) }, confirmButton(c, false));
  } else {
    x.refused(r);
  }
}

const confirmButton = (c: LinkContext, primary: boolean): HTMLButtonElement =>
  providerButton(c.x, {
    text: c.x.w["link.confirm"](c.provider),
    busy: c.x.w["link.confirmBusy"],
    primary,
    name: "auth.pending_confirm",
    start: () => confirmPendingLink(c.x.client, c.attempt),
    refused: (r) => void refused(c, r),
  });

/** Sends the person to the provider to sign the pending identity in again;
 *  its return (`?oidc=confirmed`) draws the link afresh. */
async function confirmPending(c: LinkContext): Promise<void> {
  const { x } = c;
  const answer = await x.attempt("auth.pending_confirm", () =>
    confirmPendingLink(x.client, c.attempt),
  );
  if (x.until.aborted) {
    return;
  }
  if (answer?.ok === true) {
    x.depart(answer.data.url);
  } else {
    await refused(c, answer);
  }
}

/** A link's place while the identity's proof is not fresh: a link would
 *  answer `confirm_required`, so the provider confirms it first. */
export function confirmFirst(c: LinkContext): HTMLElement {
  const root = h("div", { class: "cp-stack" });
  root.append(line("cp-help", c.x.w["link.confirmLine"](c.provider)), confirmButton(c, true));
  return root;
}

/** Runs a write that links the identity and signs in, on `confirm`'s cycle;
 *  `own` handles a refusal first, true when it did. */
async function link<T>(
  c: LinkContext,
  confirm: Confirm,
  name: AccountAction,
  write: () => Promise<AuthResult<T>>,
  signedIn: (data: T) => SignedIn,
  own: (r: AuthErr) => boolean | Promise<boolean>,
): Promise<void> {
  const { x } = c;
  x.notices.clear();
  const got = await cycle(
    confirm,
    () => x.attempt(name, write),
    (a) => a?.ok === true,
    x.take,
  );
  if (got === undefined || x.life.signal.aborted) {
    return;
  }
  const answer = got.answer;
  if (answer?.ok === true) {
    c.done(signedIn(answer.data));
  } else if (!x.until.aborted && (answer === null || !(await own(answer)))) {
    await refused(c, answer);
  }
}

/** "Link to <name>": links the identity to the account this browser is
 *  signed in to, then goes on as that account. */
export function directLink(c: LinkContext, username: string): HTMLElement {
  const { x } = c;
  const { w } = x;
  const go = actionButton(w["link.direct"](username), { primary: true });
  x.holdable.push(go);
  const confirm = enhanceConfirm(go, { busy: w["link.busy"], done: w["link.done"], ...x.life });
  go.addEventListener(
    "click",
    () => {
      if (x.held()) {
        return;
      }
      void link(
        c,
        confirm,
        "auth.pending_link",
        () => completePendingLink(x.client, c.attempt),
        (me) => ({ user: me.user, session_id: me.session.id }),
        (r) => {
          if (authCode(r) === "auth_recent_auth_required") {
            // A step-up would rotate the session, which ends the pending identity.
            c.renew({ tone: "warning", text: w["link.notRecent"](username) });
          } else if (signedOutBy(r)) {
            c.signedOut(
              authReason(r) === "old_cookie"
                ? { tone: "warning", text: w["arrived.old-cookie"] }
                : { tone: "neutral", text: w["arrived.session-ended"] },
            );
          } else {
            return false;
          }
          return true;
        },
      );
    },
    x.life,
  );
  return go;
}

/** Under `sso: "only"`: the account's name and a temporary password the
 *  owner issued on the server, which link the identity and sign in. */
export function adminLinkForm(c: LinkContext): HTMLFormElement {
  const { x } = c;
  const { client, w } = x;
  const username = addressField(w);
  const secret = field({
    label: w["link.temporary"],
    name: "temporary_password",
    type: "password",
    autocomplete: "one-time-code",
  });
  const submit = actionButton(w["link.submit"], { primary: true, type: "submit" });
  x.holdable.push(submit);
  const confirm = enhanceConfirm(submit, { busy: w["link.busy"], done: w["link.done"], ...x.life });
  const f = gateForm(x, [username.input, secret.input], () => {
    const ready = f.report([
      ...emptyError(username.input, w["address.empty"]),
      ...emptyError(secret.input, w["link.temporaryEmpty"]),
    ]);
    if (!ready) {
      return;
    }
    const request = {
      attempt: c.attempt,
      username: username.input.value,
      temporary_password: secret.input.value,
    };
    void link(
      c,
      confirm,
      "auth.pending_link_admin",
      () => client.oidcLinkByAdmin(request),
      (signedIn) => signedIn,
      async (r) => {
        if (authReason(r) === "confirm_required") {
          // The form comes back empty from the provider, and the page left
          // may stay in the back/forward cache.
          secret.input.value = "";
        }
        if (authCode(r) !== "auth_invalid_credentials") {
          return false;
        }
        // access answers a mode that is no longer "only" the same way.
        const state = await untilEnded(() => read(() => client.state()), x.until);
        if (state === ENDED || x.until.aborted) {
          return true;
        }
        if (state.ok && state.data.sso !== "only") {
          c.redraw({ tone: "warning", text: w["link.notNow"] });
          return true;
        }
        x.notices.show("danger", w["link.wrong"]);
        secret.input.focus();
        secret.input.select();
        return true;
      },
    );
  });
  f.form.append(username.root, secret.root, submit);
  return f.form;
}

/** "Create a new account": its heading, line and form, the name filled with
 *  the provider's suggestion. */
export function createSection(c: LinkContext, pending: PendingLinkResponse): HTMLElement {
  const { x } = c;
  const { client, w } = x;
  const section = h("section", { class: "cp-stack" });
  const title = heading(2, w["link.create"]);
  section.setAttribute("aria-labelledby", title.id);
  const username = addressField(w, {
    name: "new_username",
    info: about(w, w["address.label"], w["address.help"]),
    ...(pending.suggested_username === undefined ? {} : { value: pending.suggested_username }),
  });
  const submit = actionButton(w["setup.submit"], { type: "submit" });
  x.holdable.push(submit);
  const confirm = enhanceConfirm(submit, {
    busy: w["setup.busy"],
    done: w["setup.done"],
    ...x.life,
  });
  const f = gateForm(x, [username.input], () => {
    if (!f.report(emptyError(username.input, w["address.empty"]))) {
      return;
    }
    const request = { attempt: c.attempt, username: username.input.value.trim() };
    void link(
      c,
      confirm,
      "auth.pending_create",
      () => client.oidcCreatePending(request),
      (signedIn) => signedIn,
      (r) => {
        const code = authCode(r);
        if (code === "auth_username_taken" || code === "auth_username_invalid") {
          f.report([{ field: username.input, message: generic(r, w).text }]);
          return true;
        }
        if (authReason(r) === "provisioning_disabled") {
          section.remove();
        }
        return false;
      },
    );
  });
  f.form.append(username.root, submit);
  section.append(title, line("cp-help", w["link.createLine"](c.provider)), f.form);
  return section;
}
