import { describe, expect, it } from "vitest";

// In Blink a :has() left of a combinator makes its element an anchor that,
// on any mutation the argument could see, restyles a descendant and sibling
// set shared by every such rule in the page. A subject :has() restyles only
// its own element. Source: StyleEngine::InvalidateElementAffectedByHas,
// https://source.chromium.org/chromium/chromium/src/+/main:third_party/blink/renderer/core/css/style_engine.cc

// Each character of `text` outside strings and escapes, with the bracket
// depth before it.
function* chars(text: string): Generator<[c: string, i: number, depth: number]> {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (c === "\\") {
      i++;
    } else if (c === '"' || c === "'") {
      i = text.indexOf(c, i + 1);
      if (i < 0) {
        return;
      }
    } else {
      yield [c, i, depth];
      if (c === "(" || c === "[") {
        depth++;
      } else if (c === ")" || c === "]") {
        depth--;
      }
    }
  }
}

function split(text: string, cut: (c: string) => boolean): string[] {
  const parts: string[] = [];
  let start = 0;
  for (const [c, i, depth] of chars(text)) {
    if (depth === 0 && cut(c)) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

const list = (text: string): string[] => split(text, (c) => c === ",").map((s) => s.trim());

// The arguments of a compound's functional pseudo-classes.
function args(compound: string): string[] {
  const found: string[] = [];
  let start = 0;
  for (const [c, i, depth] of chars(compound)) {
    if (c === "(" && depth === 0) {
      start = i + 1;
    } else if (c === ")" && depth === 1) {
      found.push(compound.slice(start, i));
    }
  }
  return found;
}

function hasOutsideSubject(selector: string): boolean {
  const compounds = split(selector, (c) => /[\s>+~]/.test(c)).filter((c) => c !== "");
  const subject = compounds.pop() ?? "";
  return (
    compounds.some((c) => c.includes(":has(")) ||
    args(subject).some((arg) => list(arg).some(hasOutsideSubject))
  );
}

/** Every selector in `rules` with a `:has()` outside its subject compound,
 *  nested rules resolved against their parent, and every `@scope` root
 *  holding a `:has()`. */
function nonSubjectHas(rules: CSSRuleList, parent = ""): string[] {
  const found: string[] = [];
  for (const rule of rules) {
    let next = parent;
    if (rule instanceof CSSStyleRule) {
      const own = list(rule.selectorText);
      const full =
        parent === ""
          ? own
          : own.map((s) =>
              s.includes("&") ? s.replaceAll("&", `:is(${parent})`) : `:is(${parent}) ${s}`,
            );
      found.push(...full.filter(hasOutsideSubject));
      next = full.join(", ");
    } else if (rule instanceof CSSScopeRule && (rule.start ?? "").includes(":has(")) {
      found.push(`@scope (${rule.start ?? ""})`);
    }
    if (rule instanceof CSSGroupingRule || rule instanceof CSSStyleRule) {
      found.push(...nonSubjectHas(rule.cssRules, next));
    }
  }
  return found;
}

function lint(css: string): string[] {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  return nonSubjectHas(sheet.cssRules);
}

describe("the :has() lint", () => {
  it.each([
    ".a:has(> .b)",
    ".a > .b:has(+ .c)::before",
    ".a:not(:has(> :not(.b)))",
    '.a > b[title="x > y:has(z) w"]:has(i)',
    ".a > .b:where(:has(> .c):not(:has(> .d)))",
    ":is(.a > .b, .c) > .d:has(.e)",
  ])("passes %s, whose :has() is in the subject", (selector) => {
    expect(lint(`${selector} { color: red; }`)).toEqual([]);
  });

  it.each([
    ".a:has(> .b) > c",
    ".a:has(> .b) c",
    ".a:has(+ .b) ~ c",
    ".a:has(> .b) + c",
    ":is(.a:has(.b)) > c",
    ".a > :is(.b:has(.c) .d)",
    ".a:not(.b:has(.c) > .d)",
    ".a:nth-child(1 of .b:has(.c) .d)",
  ])("refuses %s", (selector) => {
    expect(lint(`${selector} { color: red; }`)).toHaveLength(1);
  });

  it("resolves a nested rule against its parent, through grouping rules", () => {
    expect(
      lint(`
        .a:has(> .b) {
          color: red;
          &:hover { color: blue; }
          @media (width > 1px) { & > c { color: green; } }
          d { color: green; }
        }
        .e { > .f:has(.g) { color: red; } }
      `),
    ).toHaveLength(2);
  });

  it("refuses a :has() in an @scope root", () => {
    expect(lint("@scope (.a:has(.b)) { c { color: red; } }")).toHaveLength(1);
  });

  it("finds no :has() outside a subject in the shipped stylesheet", async () => {
    // The shipped bytes: a fetch of the source path gets the dev server's JS module.
    const css = await (await fetch("/shipped/css/system.css")).text();
    expect(lint(css)).toEqual([]);
  });
});
