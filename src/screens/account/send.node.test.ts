import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/** Every client method that sends a credential or a step-up's proof. */
const ROUTE_METHODS = [
  "loginPassword",
  "stepUpPassword",
  "stepUpCode",
  "stepUpPasskeyFinish",
  "setPassword",
  "removePassword",
  "loginSetPassword",
  "loginRecoveryCode",
  "oidcLinkByAdmin",
  "inviteAcceptPassword",
  "setupPassword",
];

/** client.ts declares the methods; send.ts is the one file that calls them. */
const OWNERS = new Set(["client.ts", "send.ts"]);

const sources = readdirSync(import.meta.dirname).filter(
  (f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !OWNERS.has(f),
);

describe("the credential routes", () => {
  it("are named in no account source but send.ts, in any form", () => {
    const named: string[] = [];
    for (const file of sources) {
      const text = readFileSync(join(import.meta.dirname, file), "utf8");
      text.split("\n").forEach((line, i) => {
        for (const m of ROUTE_METHODS) {
          if (new RegExp(`\\b${m}\\b`).test(line)) {
            named.push(`${file}:${String(i + 1)} ${m}`);
          }
        }
      });
    }
    expect(named).toEqual([]);
  });

  it("reads the sources it checks", () => {
    expect(sources).toContain("sign-in.ts");
    expect(sources).toContain("step-up.ts");
  });
});
