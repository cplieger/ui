/**
 * invite.ts — the invite screen: a new account from an invite link, by
 * password or by single sign-on, with each answer's words as
 * docs/guide/screens.md "First run and invites" lists them.
 * @module
 */

import {
  authCode,
  authReason,
  storePasswordCredential,
  takeFragmentToken,
  type AuthErr,
  type SignedInResponse,
  type StateResponse,
} from "@cplieger/access";

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { glyph } from "../../foundations/icons/glyph.js";
import { h } from "../../core/tree/tree.js";
import { notice } from "../../feedback/notice/notice.js";
import { actionButton, line } from "./dom.js";
import { gateForm, gateScreen, providerButton, type GateForm, type GateOptions } from "./gate.js";
import { newPassword, passwordWords, type NewPassword } from "./password.js";
import { continueSignIn } from "./pending.js";
import { cycle } from "./screen.js";

export interface InviteOptions extends GateOptions {
  /** The app's name, for "Join Release tracker". */
  readonly app: string;
  /** The invite's token. Default: the link's `#token=`. */
  readonly token?: string;
  /** The app takes what each person may do from the identity provider, so the
   *  invite's permissions last until their first sign-in. */
  readonly rightsFromProvider?: boolean;
  /** Runs once the account exists and is signed in. Default: navigate to
   *  "/". */
  readonly onSignedIn?: (signedIn: SignedInResponse) => void;
}

interface InviteForm extends GateForm {
  readonly password: NewPassword;
  readonly confirm: Confirm;
}

/** Fills `panel`, the gate page's `.cp-panel`, with the invite screen. */
export function mountInvite(panel: HTMLElement, options: InviteOptions): void {
  if (options.signal?.aborted === true) {
    return;
  }
  // Before anything else runs, so the token leaves the address bar at once.
  const linked = takeFragmentToken("token");
  const token = (options.token ?? linked ?? "").trim();
  let provider = "";
  let ssoNode: HTMLButtonElement | undefined;

  const screen = gateScreen(panel, options, {
    app: options.app,
    title: (w) => w["invite.title"](options.app),
    draw: ({ state, webauthn }, said) => {
      provider = state.oidc_provider ?? w.provider;
      x.holdable = [];
      ssoNode = undefined;
      const nodes: Node[] = [];
      if (options.rightsFromProvider === true) {
        nodes.push(line("cp-help", w["invite.rights"](provider)));
      }
      nodes.push(line("cp-help", w["invite.forward"]));
      const password = state.password_login && has("password") && state.sso !== "only";
      const sso = state.oidc_provider !== undefined && has("single-sign-on");
      if (password) {
        nodes.push(inviteForm(state, webauthn).form);
      }
      if (sso) {
        nodes.push(...(password ? [h("hr")] : x.trust()));
        ssoNode = ssoButton(!password);
        nodes.push(ssoNode);
      }
      if (!password && !sso) {
        nodes.push(notice("neutral", w["invite.off"]));
      }
      x.body.replaceChildren(...nodes);
      if (said !== undefined) {
        x.say(said);
      }
    },
  });
  if (screen === undefined) {
    return;
  }
  const x = screen;
  const { client, w, has, notices, life } = x;

  const signedIn = (result: SignedInResponse): void => {
    x.leave(() => {
      if (options.onSignedIn === undefined) {
        x.navigate("/");
      } else {
        // The screen showed the recovery code; the host never needs it.
        const { user, session_id } = result;
        options.onSignedIn({ user, session_id });
      }
    });
  };

  /** The invite cannot be used: no form, only why. */
  const broken = (text: string): void => {
    x.holdable = [];
    notices.clear();
    const box = h("div", { class: "cp-empty" });
    box.append(glyph("circle-alert"), h("p", {}, text));
    x.part.lend().replaceChildren(box);
  };

  const inviteForm = (state: StateResponse, webauthn: boolean): InviteForm => {
    const password = newPassword(w, state.password_length, life);
    const submit = actionButton(w["setup.submit"], { primary: true, type: "submit" });
    x.holdable.push(submit);
    const f: InviteForm = {
      ...gateForm(x, [password.input], () => accept(f, state, webauthn)),
      password,
      confirm: enhanceConfirm(submit, { busy: w["setup.busy"], done: w["setup.done"], ...life }),
    };
    f.form.append(password.root, ...x.trust(), submit);
    return f;
  };

  const accept = async (f: InviteForm, state: StateResponse, webauthn: boolean): Promise<void> => {
    if (!f.report(f.password.errors())) {
      return;
    }
    notices.clear();
    const request = { token, password: f.password.input.value };
    // The account takes the invite's name, which only the answer carries.
    const kept = (s: SignedInResponse): Promise<void> =>
      storePasswordCredential(s.user.username, request.password);
    const got = await cycle(
      f.confirm,
      async () => {
        const answer = await x.attempt("auth.invite_accept", () =>
          client.inviteAcceptPassword(request),
        );
        if (answer?.ok === true && "signed_in" in answer.data) {
          x.take();
          await kept(answer.data.signed_in);
        }
        return answer;
      },
      (answer) => answer?.ok === true && "signed_in" in answer.data,
    );
    if (got === undefined || life.signal.aborted) {
      return;
    }
    const answer = got.answer;
    if (answer?.ok === true && "signed_in" in answer.data) {
      signedIn(answer.data.signed_in);
    } else if (x.taken.aborted) {
      return;
    } else if (answer?.ok === true) {
      // Under a second-factor rule the account exists only once the
      // enrolment finishes, so the password is kept with the browser then.
      continueSignIn(
        x,
        {
          webauthn,
          passwordLength: state.password_length,
          finish: (result) =>
            void kept(result).then(() => {
              signedIn(result);
            }),
        },
        answer.data,
      );
    } else if (answer?.ok === false && authCode(answer) === "auth_password_rejected") {
      f.report([
        { field: f.password.input, message: passwordWords(answer, w, state.password_length) },
      ]);
    } else {
      refused(answer);
    }
  };

  /** Shows a refusal of either way in. */
  const refused = (r: AuthErr | null): void => {
    const code = r === null ? undefined : authCode(r);
    if (code === "auth_token_invalid") {
      broken(w["invite.broken"]);
    } else if (r !== null && authReason(r) === "single_owner") {
      broken(w["auth_forbidden.single_owner"]);
    } else {
      x.refused(r);
      if (code === "auth_sso_only") {
        ssoNode?.focus();
      }
    }
  };

  const ssoButton = (primary: boolean): HTMLButtonElement =>
    providerButton(x, {
      text: w["invite.provider"](provider),
      busy: w["invite.providerBusy"],
      primary,
      icon: "log-in",
      name: "auth.invite_accept_oidc",
      start: () => client.inviteAcceptOIDC({ token }),
      refused,
    });

  if (token === "") {
    broken(w["invite.broken"]);
  } else {
    void x.load();
  }
}
