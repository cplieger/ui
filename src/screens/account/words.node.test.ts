import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { CODES, EVENT_KINDS, REASONS, type LogEntryView } from "@cplieger/access";
import { describe, expect, it } from "vitest";

import { defaultAccountWords } from "./words.js";

const HERE = import.meta.dirname;
const codes: ReadonlySet<string> = new Set(CODES);
const reasons: ReadonlySet<string> = new Set(REASONS);

/** The groups of words that belong to a screen, not to an answer. */
const OWN: ReadonlySet<string> = new Set([
  "address",
  "arrived",
  "form",
  "generic",
  "invite",
  "invites",
  "keys",
  "link",
  "log",
  "methods",
  "oidc",
  "passkey",
  "passkeys",
  "password",
  "pending",
  "plain",
  "profile",
  "proof",
  "provider",
  "recoveryCode",
  "register",
  "registration",
  "rights",
  "security",
  "sessions",
  "browsers",
  "activity",
  "settings",
  "setup",
  "shown",
  "signIn",
  "sso",
  "stepUp",
  "table",
  "totp",
  "trusted",
  "users",
]);

describe("the account screens' names", () => {
  it("words only codes and reasons access answers", () => {
    const strange = Object.keys(defaultAccountWords).filter((key) => {
      const [group = "", ...rest] = key.split(".");
      return (
        !OWN.has(group) && !(codes.has(group) && (rest.length === 0 || reasons.has(rest.join("."))))
      );
    });
    expect(strange).toEqual([]);
  });

  it("compares answers only with codes access answers", async () => {
    const strange: string[] = [];
    for (const file of await readdir(HERE)) {
      if (!file.endsWith(".ts") || file.endsWith(".test.ts")) {
        continue;
      }
      for (const [, name = ""] of (await readFile(join(HERE, file), "utf8")).matchAll(
        /"(auth_[a-z_]+)[".]/gu,
      )) {
        // The query key a single sign-on return names its failure in.
        if (!codes.has(name) && name !== "auth_error") {
          strange.push(`${file}: ${name}`);
        }
      }
    }
    expect(strange).toEqual([]);
  });

  it("words every kind access logs", () => {
    const bare = EVENT_KINDS.map((e) => e.kind).filter((kind) => {
      const entry: LogEntryView = {
        seq: 1,
        at: "2026-11-14T10:00:00Z",
        occurred_at: "2026-11-14T10:00:00Z",
        class: "change",
        kind,
        actor: {},
      };
      return defaultAccountWords["log.kind"](entry, String, String) === undefined;
    });
    // The one kind the log never holds.
    expect(bare).toEqual(["sessions_expired"]);
  });
});
