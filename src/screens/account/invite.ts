/**
 * invite.ts — the invite screen: a new account from an invite link, by a
 * password, a passkey or single sign-on, with each answer's words as
 * docs/guide/screens.md "First run and invites" lists them.
 * @module
 */

import {
  acceptInviteWithPasskey,
  authCode,
  authReason,
  storePasswordCredential,
  type AuthErr,
  type SignedInResponse,
  type StateResponse,
} from "@cplieger/access";

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { h } from "../../core/tree/tree.js";
import { notice } from "../../feedback/notice/notice.js";
import { passkeyMiss } from "./answer.js";
import { actionButton, line } from "./dom.js";
import {
  everyLink,
  gateForm,
  gateScreen,
  providerButton,
  type GateForm,
  type GateOptions,
} from "./gate.js";
import { noteRefusal, passkeysNeedName, passkeysWork, whenRefused } from "./passkey-page.js";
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
  everyLink(options.signal, (signal, linked) => {
    inviteScreen(panel, { ...options, signal }, (options.token ?? linked ?? "").trim());
  });
}

function inviteScreen(panel: HTMLElement, options: InviteOptions, token: string): void {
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
      const local = state.sso !== "only";
      const password = local && has("password") && !state.owner_passwords_only;
      const passkey =
        local && state.passkeys && has("passkeys") && webauthn && passkeysWork("create");
      const sso = state.oidc_provider !== undefined && has("single-sign-on");
      if (password) {
        nodes.push(inviteForm(state, webauthn).form);
      }
      if (passkey || sso) {
        nodes.push(...(password ? [h("hr")] : x.trust()));
      }
      if (passkey) {
        nodes.push(passkeyButton(!password), line("cp-help", w["invite.passkeyAlone"]));
      }
      if (sso) {
        ssoNode = ssoButton(!password && !passkey);
        nodes.push(ssoNode);
      }
      if (!password && !passkey && !sso) {
        const byAddress = local && passkeysNeedName({ state, has, webauthn });
        nodes.push(notice("neutral", w[byAddress ? "passkey.byAddress" : "invite.off"]));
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
      x.settle("circle-alert", w["invite.broken"]);
    } else if (r !== null && authReason(r) === "single_owner") {
      x.settle("circle-alert", w["auth_forbidden.single_owner"]);
    } else {
      x.refused(r);
      if (code === "auth_sso_only") {
        ssoNode?.focus();
      }
    }
  };

  const passkeyButton = (primary: boolean): HTMLButtonElement => {
    const button = actionButton(w["setup.passkey"], { icon: "key-round", primary });
    x.holdable.push(button);
    whenRefused(() => {
      void x.load();
    }, x.part.life());
    const confirm = enhanceConfirm(button, {
      busy: w["setup.passkeyBusy"],
      done: w["setup.done"],
      ...life,
    });
    button.addEventListener(
      "click",
      () => {
        if (x.held()) {
          return;
        }
        notices.clear();
        void cycle(
          confirm,
          () =>
            x.attempt("auth.invite_accept", () =>
              acceptInviteWithPasskey(client, { token }).then(noteRefusal),
            ),
          (outcome) => outcome?.kind === "signed-in",
          x.take,
        ).then((got) => {
          const outcome = got?.answer;
          if (outcome === undefined || life.signal.aborted) {
            return;
          }
          if (outcome?.kind === "signed-in") {
            signedIn(outcome.result);
            return;
          }
          if (x.taken.aborted) {
            return;
          }
          const why = outcome === null ? null : passkeyMiss(outcome, w);
          if (why === null || (why !== undefined && "ok" in why)) {
            refused(why);
          } else if (why !== undefined) {
            x.say(why);
          }
        });
      },
      life,
    );
    return button;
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
    // A reload finds none, since the address gave it up at the first load.
    x.settle("circle-alert", w["invite.noToken"]);
  } else {
    void x.load();
  }
}
