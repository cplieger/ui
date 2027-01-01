/**
 * code.ts — the fields for a six-digit code from an authenticator app and
 * for a recovery code, and the words of a code access refused.
 * @module
 */

import { authCode, authReason, type AuthErr, type AuthResult } from "@cplieger/access";

import { generic, unanswered } from "./answer.js";
import { field, type Field } from "./dom.js";
import type { AccountWords } from "./words.js";

/** A `.cp-field` for a six-digit code: numeric keys on a phone, and the
 *  code a password manager or the phone's messages offer. */
export function codeField(spec: {
  readonly label: string;
  readonly help?: string;
  readonly name?: string;
}): Field {
  const f = field({
    label: spec.label,
    name: spec.name ?? "code",
    autocomplete: "one-time-code",
    secret: true,
    ...(spec.help === undefined ? {} : { help: spec.help }),
  });
  f.input.inputMode = "numeric";
  f.input.classList.add("cp-mono");
  return f;
}

/** The six digits typed, with spaces dropped, or undefined when the field
 *  holds anything else. */
export function sixDigits(value: string): string | undefined {
  const code = value.replace(/\s/g, "");
  return /^\d{6}$/.test(code) ? code : undefined;
}

/** How long an authenticator app's code lives: its own 30 seconds, and the
 *  ones before and after them that access takes too. */
const CODE_MS = 90_000;

/** The codes this page used and has an answer for, each until it is dead. */
const used = new Map<string, ReturnType<typeof setTimeout>>();

/** What the server says without having taken the code: it refused it, or the
 *  password beside it. */
const UNTAKEN: readonly unknown[] = ["auth_code_invalid", "auth_invalid_credentials"];

/** Runs `call`, which sends `code`, and remembers the code while it lives
 *  once the server answered without refusing it. */
export async function using<R extends AuthResult<unknown>>(
  code: string | undefined,
  call: () => Promise<R>,
): Promise<R> {
  const r = await call();
  if (code !== undefined && !unanswered(r) && (r.ok || !UNTAKEN.includes(authCode(r)))) {
    clearTimeout(used.get(code));
    used.set(
      code,
      setTimeout(() => {
        used.delete(code);
      }, CODE_MS),
    );
  }
  return r;
}

/** The words of `r`, which refused `code`. access takes a code once, so one
 *  this page used itself warns of nobody else. */
export function codeWords(r: AuthErr, code: string | undefined, w: AccountWords): string {
  const own = authReason(r) === "code_reused" && used.has(code ?? "");
  return own ? w["stepUp.codeUsed"] : generic(r, w).text;
}

/** `text` with spaces and dashes dropped, in groups of four joined by
 *  `by`, as a key or a code is read aloud and typed. */
export function inFours(text: string, by: string): string {
  return (text.replace(/[\s-]/g, "").match(/.{1,4}/g) ?? []).join(by);
}

/** A recovery code as access normalises it: dashes and spaces dropped,
 *  then 16 ASCII letters and digits, upper-cased, with O read as 0 and I
 *  or L as 1; undefined for anything else. The ASCII test comes before
 *  case mapping, which turns ß into SS and ı into I. */
export function recoveryCode(value: string): string | undefined {
  const bare = value.replace(/[\s-]/g, "");
  if (!/^[0-9A-Za-z]{16}$/.test(bare)) {
    return undefined;
  }
  return bare.toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1");
}

/** A `.cp-field` for a recovery code, which groups what is typed in fours
 *  as it is typed, keeping the caret after the same character. */
export function groupedField(
  spec: { readonly label: string; readonly help?: string; readonly name?: string },
  signal?: AbortSignal,
): Field {
  const f = field({
    label: spec.label,
    name: spec.name ?? "recovery_code",
    autocomplete: "off",
    secret: true,
    ...(spec.help === undefined ? {} : { help: spec.help }),
  });
  const input = f.input;
  input.classList.add("cp-mono");
  input.setAttribute("autocapitalize", "characters");
  input.addEventListener(
    "input",
    () => {
      const caret = input.selectionStart ?? input.value.length;
      const before = input.value.slice(0, caret).replace(/[\s-]/g, "").length;
      const grouped = inFours(input.value, "-");
      if (grouped === input.value) {
        return;
      }
      input.value = grouped;
      // Each full group before the caret adds one dash.
      const at = before + Math.floor(Math.max(0, before - 1) / 4);
      input.setSelectionRange(at, at);
    },
    signal === undefined ? {} : { signal },
  );
  return f;
}
