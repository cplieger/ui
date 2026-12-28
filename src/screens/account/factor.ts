/**
 * factor.ts — setting up or replacing an authenticator app (access Part
 * 4): the QR code of its link, the key as text in groups of four with
 * Copy, and the first code from the app confirming it, then the recovery
 * code shown once when the answer carries one.
 * @module
 */

import {
  authCode,
  authReason,
  refusedFields,
  type AuthErr,
  type RecoveryCodeIssuedResponse,
  type TOTPBeginResponse,
  type TOTPFinishRequest,
} from "@cplieger/access";

import { enhanceCopy } from "../../forms/copy/copy.js";
import { clearError, showError } from "../../forms/form/form.js";
import { qrCode } from "../../media/qr/qr.js";
import { glyph } from "../../foundations/icons/glyph.js";
import { h } from "../../core/tree/tree.js";
import { genericSignedIn, needsSecure } from "./answer.js";
import { codeField, codeWords, inFours, sending, sixDigits } from "./code.js";
import { formDialog } from "./dialogs.js";
import { accountId } from "./dom.js";
import { showSecret } from "./shown.js";
import type { StepUpAnswer } from "./step-up.js";
import type { AccountWords } from "./words.js";

interface FactorSpec {
  readonly begun: TOTPBeginResponse;
  /** Replacing: the old app's code is asked too. */
  readonly replace: boolean;
  readonly words: AccountWords;
  /** Sends the finish. */
  readonly finish: (r: TOTPFinishRequest) => Promise<StepUpAnswer<RecoveryCodeIssuedResponse>>;
  readonly signal?: AbortSignal;
}

/** How the setup ended: on, cancelled, or a refusal the dialog could not
 *  hold, which the section shows. */
type FactorEnd =
  | { readonly kind: "done" }
  | { readonly kind: "cancelled" }
  | { readonly kind: "refused"; readonly answer: StepUpAnswer<unknown> };

/** The setup dialog for `spec.begun`; settles once it has closed and the
 *  recovery code, when one came, has been shown. */
export async function setUpFactor(spec: FactorSpec): Promise<FactorEnd> {
  const w = spec.words;
  const { signal } = spec;
  const life = signal === undefined ? {} : { signal };
  const d = formDialog({
    words: w,
    title: spec.replace ? w["totp.replaceTitle"] : w["totp.setUpTitle"],
    sentence: w["totp.scan"],
    submit: w["totp.confirm"],
    busy: w["totp.busy"],
    done: w["totp.done"],
    ...life,
  });

  const pair = authenticatorKey(spec.begun, w, signal);
  const fresh = codeField({ label: w["totp.code"], help: w["totp.codeHelp"], name: "code" });
  const old = spec.replace
    ? codeField({ label: w["totp.oldCode"], help: w["totp.oldCodeHelp"], name: "current_code" })
    : undefined;
  d.stack.append(pair, fresh.root);
  if (old !== undefined) {
    d.stack.append(old.root);
  }
  fresh.input.focus();
  // The back/forward cache keeps the page as `pagehide` leaves it: the key
  // goes, and the setup with it, at once or once a finish on its way ends.
  const hide = (): void => {
    pair.remove();
    if (!d.busy()) {
      void d.close();
    }
  };
  addEventListener("pagehide", hide);
  void d.closed.then(() => {
    removeEventListener("pagehide", hide);
  });
  for (const f of [fresh, old]) {
    f?.input.addEventListener("input", () => {
      clearError(f.input);
    });
  }

  let ended: FactorEnd = { kind: "cancelled" };
  let code: string | undefined;

  /** Marks the field a refusal names: true keeps the dialog open. */
  const kept = (r: AuthErr): boolean => {
    const mark = (input: HTMLInputElement, words: string): true => {
      showError(input, words);
      input.focus();
      input.select();
      return true;
    };
    if (needsSecure(r) || d.waits(r)) {
      return !needsSecure(r);
    }
    const reason = authReason(r);
    const said = genericSignedIn(r, w);
    switch (authCode(r)) {
      case "auth_code_invalid":
        if (reason !== "method_locked") {
          const at = old !== undefined && reason !== "code_invalid" ? old.input : fresh.input;
          return mark(at, codeWords(r, sixDigits(at.value), w));
        }
        d.notices.show(
          "danger",
          spec.replace ? w["totp.replaceLocked"] : w["auth_code_invalid.method_locked"](false),
        );
        return true;
      case "invalid_body": {
        const oldRefused =
          reason === "second_factor_proof_required" ||
          refusedFields(r.body).some((f) => f.path === "current_code");
        return mark(
          old !== undefined && oldRefused ? old.input : fresh.input,
          w["stepUp.codeFormat"],
        );
      }
      case "auth_token_invalid":
      case "auth_totp_disabled":
      case "auth_required":
      case "auth_session_expired":
        return false;
      case "auth_forbidden":
        if (reason === "totp_needs_password") {
          return false;
        }
        break;
      default:
        break;
    }
    d.notices.show(said.tone, said.text);
    return true;
  };

  d.form.addEventListener("submit", () => {
    if (d.held()) {
      return;
    }
    const digits = sixDigits(fresh.input.value);
    const current = old === undefined ? undefined : sixDigits(old.input.value);
    if (digits === undefined) {
      showError(fresh.input, w["stepUp.codeFormat"]);
      fresh.input.focus();
      return;
    }
    if (old !== undefined && current === undefined) {
      showError(old.input, w["stepUp.codeFormat"]);
      old.input.focus();
      return;
    }
    d.notices.clear();
    void d
      .run(
        async () => {
          const answer = await spec.finish({
            ticket: spec.begun.ticket,
            code: digits,
            ...(current === undefined ? {} : { current_code: sending(current) }),
          });
          if (answer.kind === "cancelled") {
            return false;
          }
          if (answer.kind === "done") {
            if (answer.result.ok) {
              code = answer.result.data.recovery_code;
              ended = { kind: "done" };
              return true;
            }
            if (kept(answer.result)) {
              return false;
            }
          }
          ended = { kind: "refused", answer };
          return true;
        },
        (closes) => closes && ended.kind === "done",
      )
      .then(() => {
        if (ended.kind !== "cancelled" || !pair.isConnected) {
          void d.close();
        }
      });
  });
  await d.closed;
  if (code !== undefined) {
    await showRecoveryCode(code, w);
  }
  return ended;
}

/** The QR code of an authenticator link beside its key as text, in groups
 *  of four with Copy, which copies the key alone. */
export function authenticatorKey(
  begun: Pick<TOTPBeginResponse, "uri" | "text">,
  w: AccountWords,
  signal?: AbortSignal,
): HTMLElement {
  const pair = h("div", { class: "cp-cluster" });
  const key = h("div", { class: "cp-field" });
  const keyLabel = h("span", { class: "cp-label" }, w["totp.key"]);
  keyLabel.id = accountId("key");
  const box = h("div", { class: "cp-code" });
  box.setAttribute("role", "group");
  box.setAttribute("aria-labelledby", keyLabel.id);
  const text = h("code", { class: "cp-mono" }, inFours(begun.text, " "));
  const copy = h("button", { class: "cp-button cp-copy" });
  copy.type = "button";
  copy.append(glyph("copy"), glyph("check", "done"), w["shown.copy"]);
  box.append(text, copy);
  key.append(keyLabel, box);
  pair.append(qrCode(begun.uri), key);
  enhanceCopy(copy, {
    source: text,
    text: () => begun.text.replace(/\s/g, ""),
    copied: w["shown.copied"],
    ...(signal === undefined ? {} : { signal }),
  });
  return pair;
}

/** The recovery code, shown once: copy, download and a box to say it is
 *  saved before the dialog closes. */
export function showRecoveryCode(code: string, w: AccountWords): Promise<void> {
  return showSecret(
    {
      title: w["recoveryCode.shownTitle"],
      line: w["recoveryCode.shownLine"],
      label: w["recoveryCode.label"],
      secret: inFours(code, "-"),
      download: "recovery-code.txt",
      help: w["recoveryCode.offline"],
      saved: { label: w["recoveryCode.saved"], first: w["recoveryCode.saveFirst"] },
      done: w["recoveryCode.continue"],
    },
    w,
  );
}
