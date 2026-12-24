/**
 * secrets.ts: what the sign-in and the page of one's own account share: a
 * field for a name, password or code, a text to copy, the two ways to add a
 * second step, and the recovery code.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { clearError, showError } from "../../src/forms/form/form.js";
import { enhanceCopy } from "../../src/forms/copy/copy.js";
import { enhanceReveal } from "../../src/forms/secret/secret.js";
import { qrCode } from "../../src/media/qr/qr.js";
import { authenticator } from "./address.js";
import { glyph, h, uid } from "./draw.js";
import type { Speech } from "./speech.js";

/** What the browser needs to use or make a passkey. */
export interface PasskeyAsk {
  readonly options: string;
  readonly ticket: string;
}
/** What goes into a new authenticator app. */
export interface Enrolment {
  readonly secret: string;
  readonly uri: string;
  readonly ticket: string;
  readonly passkey?: PasskeyAsk | null;
}
export interface Field {
  readonly root: HTMLElement;
  readonly input: HTMLInputElement;
}
/** Makes the parts of one form, for as long as it stands. */
export interface Secrets {
  readonly field: (
    name: string,
    words: string,
    help: string | undefined,
    attrs: Readonly<Record<string, string | undefined>>,
  ) => Field;
  /** A new password, with what the app asks of it. */
  readonly newPassword: (min: number) => Field;
  /** The code an authenticator app shows. */
  readonly appCode: () => Field;
  /** Whether every field holds something; else the first empty one says so. */
  readonly filled: (...fields: readonly Field[]) => boolean;
  /** A text shown to be written down or copied, under its name. */
  readonly shown: (words: string, text: string, copied: string) => HTMLElement[];
  /** What an authenticator app takes: a picture, a link for the app on this
   *  device, and a text, and then its first code. */
  readonly appSetup: (e: Enrolment, code: Field) => HTMLElement;
}

export function secrets(said: Speech, signal: AbortSignal): Secrets {
  const { say } = said;
  const field: Secrets["field"] = (name, words, help, attrs) => {
    const id = uid("secret");
    const input = h("input", {
      class: "cp-input",
      id,
      name,
      type: "text",
      autocapitalize: "none",
      spellcheck: "false",
      "aria-required": "true",
      "aria-describedby": help === undefined ? undefined : `${id}-help`,
      ...attrs,
    });
    input.addEventListener("input", () => {
      clearError(input);
    });
    let control: HTMLElement = input;
    if (attrs["type"] === "password") {
      const show = h(
        "button",
        {
          class: "cp-button",
          "data-variant": "quiet",
          type: "button",
          "aria-label": say("sign.show"),
          "data-cp-tip": say("sign.show"),
        },
        glyph("eye"),
        h("span", {
          class: "cp-icon",
          "data-cp-icon": "eye-off",
          "data-part": "on",
          "aria-hidden": "true",
        }),
      );
      enhanceReveal(show, input, { signal });
      control = h("div", { class: "cp-input-wrap" }, input, show);
    }
    return {
      input,
      root: h(
        "div",
        { class: "cp-field" },
        h("label", { class: "cp-label", for: id }, words),
        control,
        help !== undefined && h("span", { class: "cp-help", id: `${id}-help` }, help),
      ),
    };
  };
  const shown: Secrets["shown"] = (words, text, copied) => {
    const code = h("code", { id: uid("secret") }, text);
    const name = h("span", { class: "cp-label", id: uid("secret") }, words);
    const copy = h(
      "button",
      { class: "cp-button cp-copy", type: "button" },
      glyph("copy"),
      h("span", {
        class: "cp-icon",
        "data-cp-icon": "check",
        "data-part": "done",
        "aria-hidden": "true",
      }),
      say("sign.copy"),
    );
    const box = h(
      "div",
      { class: "cp-code cp-page-secret", role: "group", "aria-labelledby": name.id },
      code,
      copy,
    );
    enhanceCopy(copy, {
      source: code,
      text: () => copied,
      copied: say("sign.copied"),
      selected: (keys) => say("sign.copy_by_hand", { keys }),
      signal,
    });
    return [name, box];
  };
  return {
    field,
    shown,
    newPassword: (min) =>
      field("new-password", say("sign.new_password"), say("sign.new_password_help", { min }), {
        type: "password",
        autocomplete: "new-password",
        maxlength: "1024",
      }),
    appCode: () =>
      field("code", say("sign.new_code"), undefined, {
        autocomplete: "one-time-code",
        inputmode: "numeric",
        maxlength: "64",
      }),
    filled: (...fields) => {
      const empty = fields.filter((f) => f.input.value.trim() === "");
      const there = empty[0]?.input === document.activeElement;
      for (const f of empty) {
        showError(f.input, say("fault.required"));
      }
      empty[0]?.input.focus();
      if (there && empty.length > 0) {
        announce(say("fault.required"), "assertive"); // the focus did not move
      }
      return empty.length === 0;
    },
    appSetup: (e, code) => {
      const to = authenticator(e.uri);
      const open =
        to === undefined
          ? undefined
          : h("a", { class: "cp-button", "data-size": "sm" }, say("sign.open_app"));
      if (open !== undefined && to !== undefined) {
        open.setAttribute("href", to);
      }
      return h(
        "div",
        { class: "cp-stack" },
        h("p", {}, say("sign.scan")),
        qrCode(e.uri),
        ...shown(say("sign.secret"), e.secret.replace(/(.{4})(?=.)/g, "$1 "), e.secret),
        open !== undefined && h("div", {}, open),
        code.root,
      );
    },
  };
}

/** Keeps the browser from closing the page without a question, until the
 *  function it returns is called: a recovery code or a key is shown once. */
export function holdPage(signal: AbortSignal): () => void {
  const stay = (e: BeforeUnloadEvent): void => {
    e.preventDefault();
  };
  const go = (): void => {
    removeEventListener("beforeunload", stay);
    holding.delete(go);
  };
  holding.add(go);
  signal.addEventListener("abort", go, { once: true });
  addEventListener("beforeunload", stay);
  return go;
}
const holding = new Set<() => void>();
/** Lets the page go without a question: it belongs to somebody else now. */
export function letGo(): void {
  for (const go of holding) {
    go();
  }
}

/** Whether this browser can take passkeys as the app sends them. */
export const canPasskey = (): boolean =>
  "PublicKeyCredential" in globalThis &&
  "parseRequestOptionsFromJSON" in PublicKeyCredential &&
  "parseCreationOptionsFromJSON" in PublicKeyCredential;
/** The browser's answer as the app takes it, or undefined when the person
 *  changed their mind or nothing fitted. */
async function answered(ask: () => Promise<Credential | null>): Promise<string | undefined> {
  try {
    const c = await ask();
    return c === null ? undefined : JSON.stringify((c as PublicKeyCredential).toJSON());
  } catch {
    return undefined;
  }
}
/** Asks for a passkey, in the browser's window or, `quietly`, among the
 *  names it offers in a name field. */
export const takePasskey = (
  ask: PasskeyAsk,
  signal: AbortSignal,
  quietly: boolean,
): Promise<string | undefined> =>
  answered(() =>
    navigator.credentials.get({
      publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(
        JSON.parse(ask.options) as PublicKeyCredentialRequestOptionsJSON,
      ),
      signal,
      ...(quietly ? { mediation: "conditional" as const } : {}),
    }),
  );
export const makePasskey = (ask: PasskeyAsk, signal: AbortSignal): Promise<string | undefined> =>
  answered(() =>
    navigator.credentials.create({
      publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(
        JSON.parse(ask.options) as PublicKeyCredentialCreationOptionsJSON,
      ),
      signal,
    }),
  );
