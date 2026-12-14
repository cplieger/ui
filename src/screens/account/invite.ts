/**
 * invite.ts — the invite screen: a new account from an invite link, by
 * password or, when the client has the call, by single sign-on, with each
 * answer's words as docs/design-account.md "First run and invites" lists
 * them.
 * @module
 */

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { installAnnouncer } from "../../feedback/announce/announce.js";
import { clearError, reportErrors, type FieldError } from "../../forms/form/form.js";
import { enhanceReveal } from "../../forms/secret/secret.js";
import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import {
  checkLength,
  codeOf,
  generic,
  genericAfter,
  oidcOffWords,
  passwordLengthOf,
  passwordMisfit,
  passwordWords,
  reasonOf,
  retryAfter,
  type Said,
} from "./answer.js";
import type {
  InviteAccess,
  InviteClient,
  PasswordAnswer,
  Refusal,
  Result,
  SignedIn,
  StateResponse,
} from "./client.js";
import { glyph } from "../../foundations/icons/glyph.js";
import { h } from "../../core/tree/tree.js";
import { accountForm, actionButton, heading, line, passwordField } from "./dom.js";
import { notice } from "../../feedback/notice/notice.js";
import { headingOr } from "./focus.js";
import { screenPart } from "./part.js";
import { continueSignIn, stepOf } from "./pending.js";
import { runDirect, type AccountAction } from "./run.js";
import {
  cycle,
  holdFor,
  httpsEnd,
  httpsOriginOf,
  needsHttps,
  partsOf,
  retryButton,
  slot,
  ssoOffered,
  type Hold,
  type ScreenOptions,
  readState,
} from "./screen.js";
import { secureTransport, send, sendable, watched } from "./send.js";
import { wordsOf } from "./words.js";

export interface InviteOptions<C extends InviteClient> extends ScreenOptions {
  /** The host's `@cplieger/access` client. */
  readonly client: C;
  /** The host's `@cplieger/access` module, `import * as access`. */
  readonly access: InviteAccess<C>;
  /** The app's name, for "Join Release tracker". */
  readonly app: string;
  /** The invite's token. Default: the link's `#token=`. */
  readonly token?: string;
  /** The app takes each person's role from the identity provider, so the
   *  invite's role lasts until their first sign-in. */
  readonly roleFromProvider?: boolean;
  /** False leaves out the `<h1>`, for a host that heads the screen itself. */
  readonly heading?: boolean;
  /** Runs once the account exists and is signed in. Default: navigate to
   *  "/". */
  readonly onSignedIn?: (signedIn: SignedIn) => void;
}

interface InviteForm {
  readonly form: HTMLFormElement;
  readonly summary: HTMLElement;
  readonly password: HTMLInputElement;
  readonly confirm: Confirm;
}

/** Fills `panel`, the gate page's `.cp-panel`, with the invite screen. */
export function mountInvite<C extends InviteClient>(
  panel: HTMLElement,
  options: InviteOptions<C>,
): void {
  const { client, access, app } = options;
  const plainEnd = httpsEnd(options.signal);
  const signal = plainEnd.signal;
  if (signal.aborted) {
    return;
  }
  const w = wordsOf(options.words);
  const run = options.run ?? runDirect;
  const has = partsOf(options.parts);
  let provider = w.provider;
  const navigate =
    options.navigate ??
    ((url: string) => {
      location.assign(url);
    });
  const life = { signal };
  // Before anything else runs, so the token leaves the address bar at once.
  // A plain page leaves it there, for the recipient to open over HTTPS.
  const linked = secureTransport() ? access.takeFragmentToken("token") : undefined;
  const token = (options.token ?? linked ?? "").trim();
  installAnnouncer(life);
  installTooltips(life);

  const stack = h("div", { class: "cp-stack" });
  const title = options.heading === false ? undefined : heading(1, w["invite.title"](app));
  if (title !== undefined) {
    title.tabIndex = -1;
    panel.setAttribute("aria-labelledby", title.id);
    stack.append(title);
  }
  const body = h("div", { class: "cp-stack" });
  const lead = headingOr(title, body);
  const notices = slot(h("div"), lead);
  notices.root.dataset["part"] = "notice";
  stack.append(notices.root, body);
  panel.replaceChildren(stack);

  let hold: Hold | undefined;
  // `taken` aborts the moment an answer signs the person in, before the
  // password is kept, or the page leaves for the provider: from then no
  // form sends, no read runs and no other answer draws. The host is handed
  // on once.
  const taken = new AbortController();
  let handed = false;
  const until = AbortSignal.any([signal, taken.signal]);
  const isTaken = (): boolean => taken.signal.aborted;
  const held = (): boolean => taken.signal.aborted || hold?.active() === true;
  let holdable: HTMLElement[] = [];
  let providerButton: HTMLButtonElement | undefined;
  let passwordLength = passwordLengthOf(undefined);
  /** The last `state()` answer, for a further step's password route. */
  let stated: StateResponse | undefined;
  let webauthn = false;

  const leave = (go: () => void): void => {
    taken.abort();
    if (handed) {
      return;
    }
    handed = true;
    go();
  };
  const signedIn = (result: SignedIn): void => {
    leave(() => {
      if (options.onSignedIn === undefined) {
        navigate("/");
      } else {
        // The screen showed the code; the host never needs it.
        const { recovery_code: _, ...shown } = result;
        options.onSignedIn(shown);
      }
    });
  };

  const attempt = async <T>(name: AccountAction, work: () => Promise<T>): Promise<T | null> => {
    try {
      return await run(name, work);
    } catch {
      return null;
    }
  };

  /** The invite cannot be used: no form, only why. */
  const broken = (text: string): void => {
    holdable = [];
    notices.clear();
    const box = h("div", { class: "cp-empty" });
    box.append(glyph("circle-alert"), h("p", {}, text));
    part.lend().replaceChildren(box);
  };

  /** What a write's answer leaves for the next draw to say. */
  let said: Said | undefined;
  /** "This app needs HTTPS" in place of the forms: access refuses every
   *  credential route over plain HTTP. */
  const https = (): void => {
    holdable = [];
    plainEnd.end();
    panel.removeAttribute("aria-busy");
    notices.clear();
    body.replaceChildren(
      needsHttps({ httpsOrigin: httpsOriginOf(stated?.https_origin), reopen: true }, app, w),
    );
  };
  const part = screenPart<{ readonly state: StateResponse; readonly webauthn: boolean }>({
    content: body,
    scope: stack,
    heading: lead,
    busy: panel,
    notices,
    signal,
    read: async () => {
      if (isTaken()) {
        return undefined;
      }
      const [state, support] = await Promise.all([readState(client), access.passkeySupport()]);
      if (isTaken()) {
        return undefined;
      }
      return state.ok
        ? { ok: true, data: { state: state.data, webauthn: support.webauthn } }
        : state;
    },
    // `said` stays for the draw Retry brings.
    refused: (r, again) => {
      if (codeOf(r) === "auth_https_required") {
        https();
        return;
      }
      notices.show("danger", genericAfter(said, r, w), retryButton(w["generic.retry"], again));
    },
    draw: ({ state: s, webauthn: can }) => {
      stated = s;
      const words = said;
      said = undefined;
      notices.clear();
      if (!s.secure || !secureTransport()) {
        https();
        return;
      }
      passwordLength = passwordLengthOf(s);
      webauthn = can;
      const password = s.password_login && has("password") && (s.sso ?? "alongside") !== "only";
      provider = s.oidc_provider ?? w.provider;
      const sso = ssoOffered(s) && has("single-sign-on") && sendable(client, "invite-oidc");
      draw(password, sso);
      if (words !== undefined) {
        notices.show(words.tone, words.text);
      }
    },
  });
  /** Reads `state()` and draws the screen from it, saying `next` over it. */
  const load = (next?: Said): Promise<boolean> => {
    if (token === "" && secureTransport()) {
      broken(w["invite.broken"]);
      return Promise.resolve(false);
    }
    said = next;
    return part.load();
  };

  const draw = (password: boolean, sso: boolean): void => {
    holdable = [];
    providerButton = undefined;
    const nodes: Node[] = [];
    if (options.roleFromProvider === true) {
      nodes.push(line("cp-help", w["invite.role"](provider)));
    }
    nodes.push(line("cp-help", w["invite.forward"]));
    if (password) {
      nodes.push(inviteForm().form);
    }
    if (sso) {
      if (password) {
        nodes.push(h("hr"));
      }
      nodes.push(ssoButton(!password));
    }
    if (!password && !sso) {
      nodes.push(notice("neutral", w["invite.off"]));
    }
    body.replaceChildren(...nodes);
  };

  const inviteForm = (): InviteForm => {
    const form = accountForm("cp-stack");
    const summary = notice("danger", "");
    summary.hidden = true;
    const password = passwordField(
      {
        label: w["setup.password"],
        name: "password",
        autocomplete: "new-password",
        help: w["setup.passwordHelp"](passwordLength.min, passwordLength.max),
      },
      w["password.show"],
    );
    enhanceReveal(password.reveal, password.input, life);
    checkLength(password.input, passwordLength, w, life);
    const submit = actionButton(w["setup.submit"], { primary: true, type: "submit" });
    form.append(summary, password.root, submit);
    holdable.push(submit);
    const parts: InviteForm = {
      form,
      summary,
      password: password.input,
      confirm: enhanceConfirm(submit, { busy: w["setup.busy"], done: w["setup.done"], ...life }),
    };
    parts.password.addEventListener(
      "input",
      () => {
        if (parts.password.value.trim() !== "") {
          clearError(parts.password);
        }
      },
      life,
    );
    form.addEventListener(
      "submit",
      () => {
        if (!held()) {
          void accept(parts);
        }
      },
      life,
    );
    return parts;
  };

  const report = (f: InviteForm, errors: readonly FieldError[]): void => {
    reportErrors(f.form, errors, { summary: f.summary, heading: w["form.summary"] });
  };

  const accept = async (f: InviteForm): Promise<void> => {
    const empty: FieldError[] = [];
    const misfit =
      f.password.value === ""
        ? w["setup.passwordEmpty"]
        : passwordMisfit(f.password.value, passwordLength, w);
    if (misfit !== undefined) {
      empty.push({ field: f.password, message: misfit });
    }
    report(f, empty);
    if (empty.length > 0) {
      return;
    }
    notices.clear();
    const request = { token, password: f.password.value };
    // The account takes the invite's name, which only the answer carries.
    const kept = (s: SignedIn): Promise<void> =>
      access.storePasswordCredential(s.user.username, request.password);
    const gate = watched({ signal: until });
    const got = await cycle(
      f.confirm,
      async () => {
        const answer: Result<PasswordAnswer> | null = await attempt(
          "auth.invite_accept",
          send(gate, "invite-accept", client, request),
        );
        const now = answer?.ok === true ? stepOf(answer.data) : undefined;
        if (now !== undefined && "signed_in" in now) {
          taken.abort();
          await kept(now.signed_in);
        }
        return answer;
      },
      (answer) => answer?.ok === true && "signed_in" in stepOf(answer.data),
    );
    if (got === undefined || signal.aborted) {
      return;
    }
    const answer = got.answer;
    const step = answer?.ok === true ? stepOf(answer.data) : undefined;
    if (step !== undefined && "signed_in" in step) {
      signedIn(step.signed_in);
      return;
    }
    if (taken.signal.aborted) {
      return;
    }
    if (gate.why() !== undefined) {
      https();
    } else if (answer === null) {
      notices.show("danger", w["generic.server"]);
    } else if (!answer.ok) {
      refused(answer, f);
    } else if (step !== undefined) {
      // Under a second-factor rule the account exists only once the
      // enrolment finishes, so the password is kept with the browser then.
      continueSignIn(
        {
          client,
          access,
          words: w,
          run,
          body: part.lend(),
          notices,
          webauthn,
          passwordLength,
          https,
          has,
          finish: (result) => {
            taken.abort();
            if (handed) {
              return;
            }
            void kept(result).then(
              () => {
                signedIn(result);
              },
              () => {
                signedIn(result);
              },
            );
          },
          take: () => {
            taken.abort();
          },
          restart: (said) => {
            void load(said);
          },
          // After `lend`, whose loan it ends.
          loan: part.life(),
          handed: taken.signal,
          ...life,
        },
        step,
      );
    }
  };

  /** Shows a refusal of either way in; with `f`, on its fields. */
  const refused = (r: Refusal, f?: InviteForm): void => {
    const code = codeOf(r);
    switch (code) {
      case "auth_password_rejected":
        if (f !== undefined) {
          report(f, [{ field: f.password, message: passwordWords(r, w, passwordLength) }]);
          return;
        }
        break;
      case "auth_token_invalid":
        broken(w["invite.broken"]);
        return;
      case "auth_forbidden":
        switch (reasonOf(r)) {
          case "single_owner":
            broken(w["auth_forbidden.single_owner"]);
            return;
          case "no_usable_method":
            notices.show("danger", w["auth_forbidden.no_usable_method"]);
            return;
          default:
            notices.show("danger", w.auth_forbidden);
            return;
        }
      case "auth_sso_only":
        notices.show("danger", w.auth_sso_only);
        providerButton?.focus();
        return;
      case "auth_breach_check_unavailable":
        notices.show("warning", w.auth_breach_check_unavailable);
        return;
      case "auth_https_required":
        https();
        return;
      case "auth_oidc_unavailable":
        notices.show("danger", oidcOffWords(r, w));
        return;
      case "auth_rate_limited": {
        const seconds = retryAfter(r);
        if (seconds !== undefined && seconds > 0) {
          hold = holdFor(
            seconds,
            notices,
            holdable,
            { text: w.auth_rate_limited, again: w["signIn.again"] },
            until,
          );
          return;
        }
        break;
      }
      default:
        break;
    }
    const said = generic(r, w);
    notices.show(said.tone, said.text);
  };

  const ssoButton = (primary: boolean): HTMLButtonElement => {
    const button = actionButton(w["invite.provider"](provider), { icon: "log-in", primary });
    providerButton = button;
    holdable.push(button);
    const confirm = enhanceConfirm(button, {
      busy: w["invite.providerBusy"],
      done: false,
      ...life,
    });
    button.addEventListener(
      "click",
      () => {
        if (held()) {
          return;
        }
        notices.clear();
        void cycle(
          confirm,
          () =>
            attempt(
              "auth.invite_accept_oidc",
              send({ signal: until }, "invite-oidc", client, {
                token,
              }),
            ),
          (answer) => answer?.ok === true,
          () => {
            taken.abort();
          },
        ).then((got) => {
          if (got === undefined || signal.aborted) {
            return;
          }
          const answer = got.answer;
          if (answer?.ok === true) {
            const { url } = answer.data;
            leave(() => {
              navigate(url);
            });
          } else if (taken.signal.aborted) {
            return;
          } else if (answer === null) {
            notices.show("danger", w["generic.server"]);
          } else {
            refused(answer);
          }
        });
      },
      life,
    );
    return button;
  };

  void load();
}
