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

describe("styleWrites, spellings", () => {
  const rows: [string, string, string[]][] = [
    ["an upper-case STYLE= in a template", 'const t = `<p STYLE="color: red">`;', ["src/a.ts:1"]],
    ["a style index assignment", 'n["style"] = s;', ["src/a.ts:1"]],
    ["a cssText index through a style index", 'n["style"]["cssText"] = s;', ["src/a.ts:1"]],
    ["setAttributeNS style", 'n.setAttributeNS(null, "style", v);', ["src/a.ts:1"]],
    [
      "setAttributeNS with an upper-case STYLE",
      'n.setAttributeNS(ns, "STYLE", v);',
      ["src/a.ts:1"],
    ],
    [
      "a ?: branch of setAttribute's name",
      'n.setAttribute(on ? "style" : "title", v);',
      ["src/a.ts:1"],
    ],
    ["a write after a postfix ++ and a division", "a++ / 2; n.style.cssText = s;", ["src/a.ts:1"]],
    [
      "a style key Object.assign sets",
      'Object.assign(n, { style: "color: red" });',
      ["src/a.ts:1"],
    ],
    ["Reflect.set of a style", 'Reflect.set(n, "style", s);', ["src/a.ts:1"]],
    ["an escaped style name", "n.st\\u0079le = s;", ["src/a.ts:1"]],
    ["setAttributeNS of another name", 'n.setAttributeNS(null, "title", v);', []],
  ];
  it.each(rows)("%s", (_, text, want) => {
    expect(styleWrites([{ path: "src/a.ts", text }])).toEqual(want);
  });
});

describe("secureContextUses, spellings", () => {
  const allow = new Map([["src/ok.ts", "src/ok.plain-http.test.ts"]]);
  const rows: [string, string, string, string[]][] = [
    [
      "a destructured clipboard",
      "src/a.ts",
      "const { clipboard } = navigator;\nawait clipboard.writeText(t);",
      ["src/a.ts:1"],
    ],
    [
      "a renamed destructured locks",
      "src/a.ts",
      "const { locks: l } = window.navigator;",
      ["src/a.ts:1"],
    ],
    ["a destructured subtle", "src/a.ts", "const { subtle } = crypto;", ["src/a.ts:1"]],
    [
      "an alias of navigator",
      "src/a.ts",
      "const n = window.navigator;\nawait n.clipboard.writeText(t);",
      ["src/a.ts:2"],
    ],
    [
      "an alias of crypto",
      "src/a.ts",
      "const c = globalThis.crypto;\nawait c.subtle.digest(a, b);",
      ["src/a.ts:2"],
    ],
    [
      "an index through window",
      "src/a.ts",
      'await window["navigator"]["clipboard"].writeText(t);',
      ["src/a.ts:1"],
    ],
    [
      "a destructured randomUUID inside the allow-list",
      "src/ok.ts",
      "const { randomUUID } = crypto;",
      ["src/ok.ts:1"],
    ],
    [
      "a destructured clipboard inside the allow-list",
      "src/ok.ts",
      "const { clipboard } = navigator;",
      [],
    ],
    ["a destructured userAgent", "src/a.ts", "const { userAgent } = navigator;", []],
    ["an alias's other member", "src/a.ts", "const n = navigator;\nconst on = n.onLine;", []],
  ];
  it.each(rows)("%s", (_, path, text, want) => {
    expect(secureContextUses([{ path, text }], allow)).toEqual(want);
  });
});

describe("secureContextUses, aliases", () => {
  const rows: [string, string, string[]][] = [
    [
      "an as cast",
      "const n = navigator as Navigator;\nawait n.clipboard.writeText(t);",
      ["src/a.ts:2"],
    ],
    [
      "an as cast to an intersection",
      "const nav = navigator as Navigator & { clipboard?: Clipboard };\nawait nav.clipboard?.writeText(t);",
      ["src/a.ts:2"],
    ],
    [
      "a satisfies check",
      'const n = navigator satisfies Navigator;\nawait n.locks.request("x", f);',
      ["src/a.ts:2"],
    ],
    ["a non-null assertion", "const n = navigator!;\nn.clipboard;", ["src/a.ts:2"]],
    ["a ?? branch", "const n = other ?? navigator;\nn.clipboard;", ["src/a.ts:2"]],
    ["a || branch", "const n = other || navigator;\nn.clipboard;", ["src/a.ts:2"]],
    ["parentheses", "const c = (crypto);\nawait c.subtle.digest(a, b);", ["src/a.ts:2"]],
    [
      "a later assignment",
      "let n;\nn = navigator;\nawait n.clipboard.writeText(t);",
      ["src/a.ts:3"],
    ],
    [
      "a later assignment of a cast",
      "let n: Navigator | undefined;\nn = window.navigator as Navigator;\nn.clipboard;",
      ["src/a.ts:3"],
    ],
    ["a cast alias's other member", "const n = navigator as Navigator;\nconst on = n.onLine;", []],
    ["a class field named randomUUID", 'class K {\n  randomUUID = "";\n}', []],
    [
      "a class method named randomUUID",
      'class K {\n  randomUUID(): string {\n    return "";\n  }\n}',
      [],
    ],
    ["an object method named randomUUID", "const o = { randomUUID() {} };", []],
    ["a field whose value calls randomUUID", "class K {\n  id = randomUUID();\n}", ["src/a.ts:2"]],
  ];
  it.each(rows)("%s", (_, text, want) => {
    expect(secureContextUses([{ path: "src/a.ts", text }], new Map())).toEqual(want);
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
