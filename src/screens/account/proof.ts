/**
 * proof.ts — the proof of a second factor access asks before a
 * passkey is added or removed, the authenticator app is removed or the
 * recovery code is replaced: a code from the app, or a passkey.
 * @module
 */

import {
  AUTH_LOST_CODES,
  authCode,
  authReason,
  passkeyProof,
  type AuthClient,
  type AuthErr,
  type MethodsView,
  type SecondFactorProof,
  type Settled,
} from "@cplieger/access";

import { enhanceConfirm } from "../../buttons/confirm/confirm.js";
import { setAttr } from "../../core/tree/tree.js";
import { clearError, showError } from "../../forms/form/form.js";
import { genericSignedIn, passkeyMiss, unsent, type PasskeyMiss } from "./answer.js";
import { codeField, codeWords, sixDigits, using } from "./code.js";
import { formDialog } from "./dialogs.js";
import { actionButton } from "./dom.js";
import { noteRefusal, passkeysWork, whenRefused } from "./passkey-page.js";
import type { StepUpAnswer } from "./step-up.js";
import type { AccountWords } from "./words.js";

interface ProofSpec {
  readonly client: AuthClient;
  readonly words: AccountWords;
  /** The sentence naming the action. */
  readonly reason: string;
  /** Whether a code may prove it: the app is enrolled and usable. */
  readonly code: boolean;
  /** Whether a passkey may prove it. */
  readonly passkey: boolean;
  readonly signal?: AbortSignal;
}

/** The ways `methods` can prove a second factor here. */
export function proofWays(
  m: MethodsView,
  o: {
    readonly webauthn: boolean;
    readonly has: (p: "second-factor" | "passkeys") => boolean;
  },
): { readonly code: boolean; readonly passkey: boolean } {
  return {
    code: m.totp.usable && o.has("second-factor"),
    passkey: m.passkey_count > 0 && m.passkeys_available && o.webauthn && o.has("passkeys"),
  };
}

/** A proof's second run, after a step-up in the middle: access takes a code
 *  once, and a passkey's answer only for the session it was made in, which
 *  the step-up ended. */
const SPENT = unsent("proof spent");

/**
 * Asks for a proof and runs `call` with it through `write`, keeping the
 * dialog open on a code the server refused, and for a new proof when a
 * step-up came between; answers what `write` answered, or cancelled. The
 * caller checks that one of `spec.code` and `spec.passkey` holds.
 */
export async function withProof<T>(
  spec: ProofSpec,
  call: (proof: SecondFactorProof) => Promise<Settled<T>>,
  write: (work: () => Promise<Settled<T>>) => Promise<StepUpAnswer<T>>,
): Promise<StepUpAnswer<T>> {
  const w = spec.words;
  const life = spec.signal === undefined ? {} : { signal: spec.signal };
  const d = formDialog({
    words: w,
    title: w["proof.title"],
    sentence: spec.reason,
    submit: w["stepUp.confirm"],
    busy: w["stepUp.busy"],
    done: false,
    ...life,
  });
  const code = codeField({ label: w["stepUp.code"], help: w["stepUp.codeHelp"] });
  const passkey = actionButton(w["proof.usePasskey"], { icon: "key-round" });
  const passkeyConfirm = enhanceConfirm(passkey, {
    busy: w["proof.passkeyBusy"],
    done: false,
    ...life,
  });
  let codeOffered = spec.code;
  const draw = (): void => {
    setAttr(code.root, "hidden", codeOffered ? null : "");
    setAttr(d.submit, "hidden", codeOffered ? null : "");
    if (codeOffered) {
      delete passkey.dataset["variant"];
    } else {
      passkey.dataset["variant"] = "primary";
    }
  };
  d.stack.append(code.root);
  if (spec.passkey && passkeysWork("get")) {
    d.stack.append(passkey);
  }
  const shut = new AbortController();
  void d.closed.then(() => {
    shut.abort();
  });
  whenRefused(() => {
    const focused = document.activeElement === passkey;
    passkey.remove();
    if (focused) {
      (codeOffered ? code.input : d.cancel).focus();
    }
  }, shut.signal);
  draw();
  (codeOffered ? code.input : passkey.isConnected ? passkey : d.cancel).focus();

  let result: StepUpAnswer<T> = { kind: "cancelled" };
  /** What the last proof sent was, whatever stands in the code's field. */
  let byCode = false;
  /** What a refused proof does: true keeps the dialog open. */
  const kept = (r: AuthErr): boolean => {
    if (r === SPENT) {
      d.notices.show("neutral", w["proof.again"](byCode));
      if (byCode) {
        code.input.value = "";
        code.input.focus();
      }
      return true;
    }
    switch (authCode(r)) {
      case "auth_code_invalid":
        if (authReason(r) === "method_locked") {
          codeOffered = false;
          draw();
          d.notices.show("danger", w["auth_code_invalid.method_locked"](passkey.isConnected));
          return passkey.isConnected;
        }
        showError(code.input, codeWords(r, sixDigits(code.input.value), w));
        code.input.focus();
        code.input.select();
        return true;
      case "invalid_body":
        if (!codeOffered) {
          return false;
        }
        showError(code.input, w["stepUp.codeFormat"]);
        code.input.focus();
        return true;
      case "auth_totp_disabled":
        codeOffered = false;
        draw();
        d.notices.show("warning", w.auth_totp_disabled);
        return passkey.isConnected;
      default:
        return d.waits(r, [passkey]);
    }
  };
  const missed = (miss: PasskeyMiss): void => {
    const said = passkeyMiss(miss, w);
    if (said !== undefined) {
      const words = "ok" in said ? genericSignedIn(said, w) : said;
      d.notices.show(words.tone, words.text);
    }
  };
  /** Sends `proof`; true once the dialog may close. */
  const send = async (proof: SecondFactorProof): Promise<boolean> => {
    const digits = "code" in proof ? proof.code : undefined;
    byCode = digits !== undefined;
    let sent = false;
    return take(
      await write(() => {
        if (sent) {
          return Promise.resolve(SPENT);
        }
        sent = true;
        return using(digits, () => call(proof));
      }),
    );
  };
  const take = (answer: StepUpAnswer<T>): boolean => {
    if (answer.kind === "done" && !answer.result.ok && kept(answer.result)) {
      return false;
    }
    result = answer;
    return true;
  };
  code.input.addEventListener("input", () => {
    clearError(code.input);
  });
  d.form.addEventListener("submit", () => {
    if (d.held()) {
      return;
    }
    const digits = sixDigits(code.input.value);
    if (digits === undefined) {
      showError(code.input, w["stepUp.codeFormat"]);
      code.input.focus();
      return;
    }
    d.notices.clear();
    void d
      .run(
        () => send({ code: digits }),
        (closes) => closes,
      )
      .then((got) => {
        if (got?.answer === true) {
          void d.close();
        }
      });
  });
  passkey.addEventListener("click", () => {
    if (d.held()) {
      return;
    }
    d.notices.clear();
    void d
      .run(
        async () => {
          const got = noteRefusal(await passkeyProof(spec.client, { signal: shut.signal }));
          if (got.kind !== "proof") {
            const error = got.kind === "failed" && typeof got.error !== "string" ? got.error : null;
            if (error !== null && AUTH_LOST_CODES.some((c) => c === authCode(error))) {
              return take({ kind: "done", result: error as Settled<T> });
            }
            missed(got);
            return false;
          }
          return send(got.proof);
        },
        (closes) => closes,
        passkeyConfirm,
      )
      .then((got) => {
        if (got?.answer === true) {
          void d.close();
        }
      });
  });
  await d.closed;
  return result;
}
