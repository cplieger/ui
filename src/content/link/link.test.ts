import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { gate } from "./link.js";

const BASE = new URL("https://app.example/chat/1");

/** What the gate makes of a destination: the URL it checked, or null. */
function href(raw: string, options?: { base?: URL; mailto?: boolean }): string | null {
  return gate(raw, options)?.url.href ?? null;
}

describe("gate: schemes", () => {
  it.each([
    ["http://e.example/a", "http://e.example/a"],
    ["https://e.example/a?q=1#f", "https://e.example/a?q=1#f"],
    ["HTTPS://E.EXAMPLE/a b", "https://e.example/a%20b"],
    ["https:e.example/a", "https://e.example/a"],
  ])("admits %j as %j with or without options", (raw, want) => {
    expect(href(raw)).toBe(want);
    expect(href(raw, { base: BASE })).toBe(want);
    expect(href(raw, { mailto: true })).toBe(want);
    expect(gate(raw, { base: BASE })?.relative).toBe(false);
  });

  it.each([
    ["mailto:a@b.example", "mailto:a@b.example"],
    ["MailTo:a@b.example", "mailto:a@b.example"],
  ])("admits %j as %j only with mailto", (raw, want) => {
    expect(href(raw, { mailto: true })).toBe(want);
    expect(href(raw, { base: BASE, mailto: true })).toBe(want);
    expect(href(raw)).toBeNull();
    expect(href(raw, { base: BASE })).toBeNull();
    expect(href(raw, { mailto: false })).toBeNull();
  });

  it.each([
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "vbscript:msgbox(1)",
    "data:text/html,<script>alert(1)</script>",
    "data:image/png;base64,AAAA",
    "file:///etc/passwd",
    "ftp://e.example/a",
    "blob:https://app.example/1",
    "about:blank",
    "tel:+1555",
    "web+app:x",
    "x:",
    "http://",
    "https://e.example:99999/",
    "https://[::1/",
  ])("refuses %j", (raw) => {
    expect(href(raw, { base: BASE, mailto: true })).toBeNull();
    expect(href(raw)).toBeNull();
  });
});

describe("gate: user info", () => {
  it.each([
    "https://github.com@evil.example/",
    "https://user:pass@e.example/",
    "https://:pass@e.example/",
    "http://u@e.example/",
    "HTTPS://U@E.EXAMPLE/",
    "https://e.example%40good.example@evil.example/",
    "//github.com@evil.example/x",
  ])("refuses the user name or password in %j", (raw) => {
    expect(href(raw)).toBeNull();
    expect(href(raw, { base: BASE, mailto: true })).toBeNull();
  });

  it.each([
    "https://@evil.example/",
    "https://:@evil.example/",
    "//@evil.example/",
    "//:@evil.example/x",
    "https:@evil.example/",
    "https:///@evil.example/",
    "HTTP://@EVIL.EXAMPLE",
    "https://@evil.example?q",
    "mailto://@evil.example",
  ])("refuses the empty user info in %j", (raw) => {
    expect(href(raw)).toBeNull();
    expect(href(raw, { base: BASE, mailto: true })).toBeNull();
  });

  it.each([
    ["https://example.com/a@b", "https://example.com/a@b"],
    ["https://example.com/?u=a@b", "https://example.com/?u=a@b"],
    ["https://example.com#a@b", "https://example.com/#a@b"],
    ["//example.com/a@b", "https://example.com/a@b"],
  ])("admits the @ after the host in %j", (raw, want) => {
    expect(href(raw)).toBe(want);
    expect(href(raw, { base: BASE, mailto: true })).toBe(want);
  });

  it("refuses a relative destination a base with user info resolves", () => {
    expect(href("docs/a.md", { base: new URL("https://u:p@app.example/chat/") })).toBeNull();
  });
});

describe("gate: surrounding whitespace and controls", () => {
  it.each([
    ["  https://e.example/  ", "https://e.example/"],
    ["\x00https://e.example/", "https://e.example/"],
    ["https://e.example/\x1f\n", "https://e.example/"],
    ["\t\r\nhttps://e.example/\x00", "https://e.example/"],
    ["\u00a0https://e.example/\u3000", "https://e.example/"],
  ])("trims them from %j before the scheme is read", (raw, want) => {
    expect(href(raw)).toBe(want);
  });

  it.each([
    "\x00javascript:alert(1)",
    "\x1fjavascript:alert(1)",
    " javascript:alert(1)",
    "\u00a0javascript:alert(1)",
    "\ufeffjavascript:alert(1)",
    "\u3000data:text/html,x",
  ])("refuses the scheme behind them in %j", (raw) => {
    expect(href(raw)).toBeNull();
    expect(href(raw, { base: BASE, mailto: true })).toBeNull();
  });

  it.each(["", "   ", "\x00\x01", "\t\n"])("refuses the empty destination %j", (raw) => {
    expect(href(raw, { base: BASE })).toBeNull();
  });
});

describe("gate: embedded controls", () => {
  it.each([
    ["a tab in the host", "https://git\thub.com/"],
    ["a newline in the host", "https://e.\nexample/"],
    ["a carriage return in the path", "https://e.example/a\rb"],
    ["a null in the path", "https://e.example/a\x00b"],
    ["a C0 control in the scheme", "ht\x01tps://e.example/"],
    ["a tab in the scheme", "ht\ttps://e.example/"],
    ["a C0 control in a hidden scheme", "java\x01script:alert(1)"],
    ["a tab in a hidden scheme", "java\tscript:alert(1)"],
    ["a newline in a hidden scheme", "java\nscript:alert(1)"],
    ["a carriage return before a colon", "javascript\r:alert(1)"],
    ["a C0 control in a relative destination", "docs/\x1fa.md"],
    ["a tab in a dot segment", ".\t./a"],
    ["U+0080 before the scheme", "\u0080https://e.example/"],
    ["U+0085 before the scheme", "\u0085https://e.example/"],
    ["U+0085 after the URL", "https://e.example/\u0085"],
    ["U+0085 in the host", "https://e.\u0085example/"],
    ["U+009B in the path", "https://e.example/\u009bx"],
    ["U+009F in the query", "https://e.example/?q=\u009f"],
  ])("refuses %s: %j", (_name, raw) => {
    expect(href(raw)).toBeNull();
    expect(href(raw, { base: BASE, mailto: true })).toBeNull();
  });

  it.each([
    "\u061c",
    "\u200e",
    "\u200f",
    "\u202a",
    "\u202b",
    "\u202c",
    "\u202d",
    "\u202e",
    "\u2066",
    "\u2067",
    "\u2068",
    "\u2069",
  ])("refuses the bidi control %j anywhere", (c) => {
    for (const raw of [
      `https://e.example/${c}x`,
      `https://e.example/?q=${c}`,
      `https://e.example/#${c}`,
      `${c}https://e.example/`,
      `https://e.example/${c}`,
      `docs/${c}a.md`,
      `mailto:a${c}@b.example`,
    ]) {
      expect(href(raw, { base: BASE, mailto: true }), JSON.stringify(raw)).toBeNull();
    }
  });
});

describe("gate: backslashes", () => {
  it.each([
    ["a backslash authority", "\\\\e.example\\x"],
    ["a slash then a backslash", "/\\e.example/x"],
    ["a backslash then a slash", "\\/e.example/x"],
    ["a backslash authority after the scheme", "https:\\\\e.example\\a"],
    ["a backslash before the host", "https:/\\evil.example/x"],
    ["a backslash before user info", "https://e.example\\@evil.example/"],
    ["a backslash in the path", "https://e.example/a\\b"],
    ["a backslash in the query", "https://e.example/?q=a\\b"],
    ["a backslash in a relative path", "docs\\a.md"],
    ["a backslash dot segment", "a\\..\\b"],
    ["a leading backslash dot segment", "..\\a"],
    ["a trailing backslash dot", "a\\."],
    ["a backslash in a mail address", "mailto:a\\b@e.example"],
  ])("refuses %s: %j", (_name, raw) => {
    expect(href(raw)).toBeNull();
    expect(href(raw, { base: BASE, mailto: true })).toBeNull();
  });
});

describe("gate: protocol-relative hosts", () => {
  it.each([
    ["//e.example/x", "https://e.example/x"],
    ["  //E.example", "https://e.example/"],
  ])("reads %j as https, needing no base", (raw, want) => {
    expect(href(raw)).toBe(want);
    expect(href(raw, { base: BASE })).toBe(want);
    expect(gate(raw, { base: BASE })?.relative).toBe(false);
  });

  it.each(["//", "///", "//e.example:99999/"])("refuses the hostless or invalid %j", (raw) => {
    expect(href(raw, { base: BASE })).toBeNull();
  });
});

describe("gate: relative destinations", () => {
  it.each([
    ["docs/a.md", "https://app.example/chat/docs/a.md"],
    ["/workspace/a.md", "https://app.example/workspace/a.md"],
    ["?page=2", "https://app.example/chat/1?page=2"],
    ["#section", "https://app.example/chat/1#section"],
    [".../x", "https://app.example/chat/.../x"],
    ["a..b/.c", "https://app.example/chat/a..b/.c"],
    ["%252e%252e/x", "https://app.example/chat/%252e%252e/x"],
    ["a?q=../x", "https://app.example/chat/a?q=../x"],
    ["a#../x", "https://app.example/chat/a#../x"],
  ])("admits %j against the base", (raw, want) => {
    expect(href(raw, { base: BASE })).toBe(want);
    expect(gate(raw, { base: BASE })?.relative).toBe(true);
  });

  it.each(["docs/a.md", "/workspace/a.md", "?page=2", "#section"])(
    "refuses %j with no base",
    (raw) => {
      expect(href(raw)).toBeNull();
      expect(href(raw, { mailto: true })).toBeNull();
    },
  );

  it.each([
    ".",
    "..",
    "./a",
    "../a",
    "a/./b",
    "a/../b",
    "a/..",
    "/workspace/../config/x",
    "%2e/a",
    "%2E%2e/a",
    "%2e%2E/a",
    ".%2e/a",
    "%2e./a",
    "a/%2E%2E",
    "%2e%2e?q=1",
    "..#f",
  ])("refuses the dot segment in %j", (raw) => {
    expect(href(raw, { base: BASE })).toBeNull();
  });

  it("refuses a relative destination that a non-web base would resolve", () => {
    const base = new URL("file:///home/u/");
    expect(href("a.md", { base })).toBeNull();
    expect(href("https://e.example/", { base })).toBe("https://e.example/");
  });

  it("keeps the trimmed destination as its text", () => {
    expect(gate(" docs/a%20b.md\n", { base: BASE })?.text).toBe("docs/a%20b.md");
  });

  it("calls relative only what this engine cannot parse without a base", async () => {
    const piece = fc.constantFrom("a", ".", "..", "%2e", "/", ":", "?", "#", "@", " ", "https");
    const text = fc.array(piece, { maxLength: 12 }).map((parts) => parts.join(""));
    await fc.assert(
      fc.property(text, (raw) => {
        const g = gate(raw, { base: BASE });
        if (g?.relative === true) {
          expect(() => new URL(g.text)).toThrow(TypeError);
        }
      }),
      { numRuns: 3000 },
    );
  });
});

describe("gate: what it admits", () => {
  // The pieces a destination is built from, chosen to hit every rule and its edges.
  const piece = fc.constantFrom(
    "a",
    "B",
    "0",
    ".",
    "..",
    "%2e",
    "/",
    "\\",
    ":",
    "?",
    "#",
    "@",
    "%",
    " ",
    "\t",
    "\x01",
    "\u0085",
    "\u202e",
    "\u00a0",
    "http",
    "https",
    "mailto",
    "javascript",
    "e.example",
    "[::1]",
  );
  const text = fc.array(piece, { maxLength: 12 }).map((parts) => parts.join(""));

  it("never admits a refused character, user info or another scheme", async () => {
    await fc.assert(
      fc.property(text, fc.boolean(), fc.boolean(), (raw, withBase, mailto) => {
        const g = gate(raw, { ...(withBase ? { base: BASE } : {}), mailto });
        if (g === null) {
          return;
        }
        expect(g.text).not.toMatch(
          // eslint-disable-next-line no-control-regex -- the C0 and C1 ranges are the point.
          /[\u0000-\u001f\u0080-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\\]/,
        );
        expect(g.url.username + g.url.password).toBe("");
        expect(mailto ? ["http:", "https:", "mailto:"] : ["http:", "https:"]).toContain(
          g.url.protocol,
        );
        expect(withBase || !g.relative).toBe(true);
      }),
      { numRuns: 3000 },
    );
  });
});
