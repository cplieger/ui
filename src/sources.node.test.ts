import { access } from "node:fs/promises";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { secureContextUses, sources, styleWrites } from "./testing/test-helpers/gate.js";

const ROOT = resolve(import.meta.dirname, "..");

// Each file that touches a secure-context member, and the test that runs its
// arm with `isSecureContext` false: a LAN page over plain http has none.
const SECURE_ALLOW: ReadonlyMap<string, string> = new Map([
  ["src/forms/copy/copy.ts", "src/forms/copy/copy.plain-http.test.ts"],
]);

describe("ui's sources", () => {
  it("write no style through cssText, a style attribute or a template", async () => {
    expect(styleWrites(await sources(ROOT)), "write each property with style.setProperty").toEqual(
      [],
    );
  });

  it("call no secure-context member outside the files with a plain-http test", async () => {
    expect(secureContextUses(await sources(ROOT), SECURE_ALLOW)).toEqual([]);
    for (const test of SECURE_ALLOW.values()) {
      await expect(access(join(ROOT, test))).resolves.toBeUndefined();
    }
  });
});

describe("styleWrites", () => {
  it("names each form on its line, and passes a CSSOM write, a comment and a test markup string", () => {
    const text = [
      'a.style.cssText = "color: red";',
      'b.setAttribute("style", v);',
      'const t = `<p style="color: red">${x}</p>`;',
      'c.style.setProperty("--cp-x", v);',
      '// d.style.cssText = "";',
      "e.style.cssText += x;",
      'f.setAttribute("Style", v);',
      "g.style = s;",
      'h.style["cssText"] = v;',
      "const k = 'cssText';",
      "i.style[k] = v;",
    ].join("\n");
    expect(styleWrites([{ path: "src/a.ts", text }])).toEqual([
      "src/a.ts:1",
      "src/a.ts:2",
      "src/a.ts:3",
      "src/a.ts:6",
      "src/a.ts:7",
      "src/a.ts:8",
      "src/a.ts:9",
      "src/a.ts:11",
    ]);
  });
});

describe("secureContextUses", () => {
  const allow = new Map([["src/ok.ts", "src/ok.plain-http.test.ts"]]);

  it("names randomUUID anywhere, and each other member outside the allow-list", () => {
    const out = secureContextUses(
      [
        { path: "src/a.ts", text: "const id = crypto.randomUUID();" },
        { path: "src/ok.ts", text: "const id = globalThis.crypto?.randomUUID();" },
        { path: "src/b.ts", text: "await navigator.clipboard.writeText(t);" },
        { path: "src/c.ts", text: "const n = (globalThis as X)\n  .navigator?.clipboard;" },
        { path: "src/d.ts", text: 'await crypto.subtle.digest("SHA-256", b);' },
        { path: "src/e.ts", text: 'await navigator.locks.request("x", f);' },
        { path: "src/ok.ts", text: "await navigator.clipboard.writeText(t);" },
        { path: "src/f.ts", text: "// navigator.clipboard is secure-context only" },
        { path: "src/g.ts", text: 'await crypto["subtle"].digest("SHA-256", b);' },
        { path: "src/h.ts", text: "await navigator['locks'].request(\"x\", f);" },
        { path: "src/i.ts", text: 'await navigator?.["clipboard"].writeText(t);' },
        { path: "src/j.ts", text: "const id = crypto['randomUUID']();" },
      ],
      allow,
    );
    expect(out).toEqual([
      "src/a.ts:1",
      "src/ok.ts:1",
      "src/b.ts:1",
      "src/c.ts:2",
      "src/d.ts:1",
      "src/e.ts:1",
      "src/g.ts:1",
      "src/h.ts:1",
      "src/i.ts:1",
      "src/j.ts:1",
    ]);
  });
});
