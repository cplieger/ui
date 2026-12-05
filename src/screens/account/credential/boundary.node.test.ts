import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { ESLint, Linter } from "eslint";
import { describe, expect, it } from "vitest";

import { METHOD } from "./raw.js";

const ROOT = join(import.meta.dirname, "../../../..");

/** Every client method a route calls, read from the route table itself, so
 *  a new route is scanned for without editing this list. */
const NAMES = [...new Set(Object.values(METHOD))];

/** Files allowed to name a route's method: the route table, the client
 *  interfaces it calls, and the fake clients that implement them. */
const OWNERS = new Set([
  "src/screens/account/credential/raw.ts",
  "src/screens/account/client.ts",
  "src/screens/account/test-helpers/fake.ts",
  "gallery/wire/account.ts",
]);

/** Every line of `text` that names a route's method in any spelling:
 *  property, bracket string, destructuring key, re-export, callback
 *  reference, or a string built by joining literals. */
function named(text: string): string[] {
  const found: string[] = [];
  // "login" + "Password" and `login` + `Password` read as one literal.
  const joined = text.replace(/(["'`])\s*\+\s*(["'`])/g, "");
  joined.split("\n").forEach((line, i) => {
    for (const m of NAMES) {
      if (new RegExp(`\\b${m}\\b`).test(line)) {
        found.push(`${String(i + 1)} ${m}`);
      }
    }
    if (/credential\/raw/.test(line)) {
      found.push(`${String(i + 1)} credential/raw`);
    }
  });
  return found;
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) {
      return e.name === "dist" || e.name === "node_modules" ? [] : sources(path);
    }
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [relative(ROOT, path)] : [];
  });
}

const SHIPPED = [...sources(join(ROOT, "src")), ...sources(join(ROOT, "gallery"))].filter(
  (f) => !OWNERS.has(f) && !f.startsWith("src/screens/account/credential/"),
);

/** One escape per form astra listed, each a line the scan must flag. */
const ESCAPES: Readonly<Record<string, string>> = {
  property: "client.loginPassword(q);",
  bracket: 'client["setPassword"](q);',
  destructuring: "const { removePassword: go } = client;",
  "re-export": 'export { setupPassword } from "./elsewhere.js";',
  callback: "run(client.stepUpPassword);",
  "joined literal": 'client["login" + "Password"](q);',
  "template literal": "client[`setup` + `Password`](q);",
  "aliased import": 'import { ROUTES as go } from "./credential/raw.js";',
};

describe("the credential boundary", () => {
  it.each(Object.entries(ESCAPES))("the scan flags a %s", (_form, line) => {
    expect(named(line)).not.toEqual([]);
  });

  it("no shipped source outside the credential module names a route's method", () => {
    const found = SHIPPED.flatMap((f) =>
      named(readFileSync(join(ROOT, f), "utf8")).map((n) => `${f}:${n}`),
    );
    expect(found).toEqual([]);
  });

  it("scans every shipped directory", () => {
    expect(SHIPPED).toContain("src/screens/account/sign-in.ts");
    expect(SHIPPED).toContain("src/screens/account/test-helpers/security.ts");
    expect(SHIPPED.some((f) => f.startsWith("gallery/"))).toBe(true);
    expect(SHIPPED.some((f) => !f.startsWith("src/screens/account/"))).toBe(true);
  });

  it("scans for every route's method", () => {
    expect(NAMES).toEqual(expect.arrayContaining(["loginPassword", "setupPassword"]));
    expect(NAMES.length).toBeGreaterThanOrEqual(11);
  });

  describe("lint", () => {
    const eslint = new ESLint({ cwd: ROOT });
    const IMPORTS = [
      'import { ROUTES } from "./credential/raw.js";',
      'import { ROUTES } from "../credential/raw.js";',
      'import { ROUTES } from "../screens/account/credential/raw.js";',
      'import * as raw from "./credential/raw";',
    ];

    async function refusals(file: string, code: string): Promise<number> {
      const config = (await eslint.calculateConfigForFile(join(ROOT, file))) as {
        readonly rules?: Record<string, Linter.RuleEntry>;
      };
      const entry = config.rules?.["no-restricted-imports"];
      if (entry === undefined) {
        return 0;
      }
      const messages = new Linter().verify(code, {
        languageOptions: { sourceType: "module" },
        rules: { "no-restricted-imports": entry },
      });
      return messages.filter((m) => m.ruleId === "no-restricted-imports").length;
    }

    it.each([
      "src/screens/account/sign-in.ts",
      "src/screens/account/test-helpers/security.ts",
      "src/screens/account/sign-in.test.ts",
      "src/elements/button/button.ts",
      "gallery/wire/account.ts",
    ])("refuses the raw route table in %s", async (file) => {
      for (const code of IMPORTS) {
        expect(await refusals(file, code), code).toBe(1);
      }
    });

    it("lets the credential module import it", async () => {
      expect(
        await refusals(
          "src/screens/account/credential/index.ts",
          'import { ROUTES } from "./raw.js";',
        ),
      ).toBe(0);
    });
  });
});
