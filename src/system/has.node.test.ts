import { glob, readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";

import postcss, { type ChildNode, type Container } from "postcss";
import parser, { type Node, type Root, type Selector } from "postcss-selector-parser";
import { describe, expect, it } from "vitest";

// In Blink a :has() left of a combinator makes its element an anchor that,
// on any mutation the argument could see, restyles a descendant and sibling
// set shared by every such rule in the page. A subject :has() restyles only
// its own element. Source: StyleEngine::InvalidateElementAffectedByHas,
// https://source.chromium.org/chromium/chromium/src/+/main:third_party/blink/renderer/core/css/style_engine.cc

const ROOT = resolve(import.meta.dirname, "../..");

// Each allowed anchor is one component, so a write outside it restyles
// nothing more. p50 ms of 150 writes plus a layout, with the rule / without
// it, in Chromium, Firefox and WebKit.
const ROW =
  "a write outside any table 4.0/3.9, 1.0/1.0, 3.0/3.0; inside a 300-row table 20.5/21.0, 13.0/13.0, 5.0/5.0";
const LIST_ROW =
  "a write outside any list 4.0/3.9, 1.0/1.0, 3.0/3.0; inside a 300-row list 4.3/4.1, 3.0/3.0, 106/99";
const NOTICE =
  "a write outside any notice 5.2/5.6, 2.0/2.0, 6.0/5.0; inside one of 50 notices 3.8/3.6, 1.0/1.0, 3.0/3.0";
const CHOICE =
  "a write outside any choice 5.6/4.7, 1.0/1.0, 4.0/4.0; inside one of 500 choices 3.9/3.8, 1.0/1.0, 3.0/3.0";
const COMPACT =
  "a write outside any list 5.6/4.9, 8.0/8.0, 7.0/8.0; inside a 300-row compact list 7.2/6.6, 10/11, 545/586";
const ALLOWED = new Map([
  [".cp-table tbody tr:has(:focus-visible) > :is(td, th)", ROW],
  [".cp-table tbody tr:has(:focus-visible) .cp-button:not([data-variant], [data-cp-state])", ROW],
  ['.cp-table tr:has(> td[data-col="select"] input:checked) > :is(td, th)', ROW],
  [
    ".cp-table tbody tr[data-cp-row-action]:has(:where([data-cp-stretch]):hover) > :is(td, th)",
    ROW,
  ],
  [
    ".cp-table tr[data-cp-row-action]:has(:where([data-cp-stretch]):hover) .cp-button:not([data-variant], [data-cp-state])",
    ROW,
  ],
  [
    ".cp-list-row[data-cp-row-action]:has(:where([data-cp-stretch]):hover) .cp-button:not([data-variant], [data-cp-state])",
    LIST_ROW,
  ],
  ['.cp-list-detail tr:has([aria-current="true"]) > :is(td, th)', ROW],
  [".cp-notice:has(> ul) > strong > .cp-icon", NOTICE],
  [".cp-choice:has(> :disabled) small", CHOICE],
  [".cp-choice:has(> :disabled) > .cp-choice-field > label", CHOICE],
  [
    ':where(.cp-list:is([data-density="compact"], [data-density="control"]) > li) > .cp-list-row:not([data-skeleton]) > .cp-cell-stack > :where( :is(.cp-cell-stack > *):not( :nth-child(1 of :not([hidden])):nth-last-child(2 of :not([hidden])), :nth-child(2 of :not([hidden])):nth-last-child(1 of :not([hidden])) ) ):where(:has(.cp-info:not(.cp-truncate *))):where( :has(+ * .cp-info, + small:not(.cp-truncate) > a), :is(:has(.cp-info), small:has(> a)) + * )',
    COMPACT,
  ],
]);

const isHas = (n: Node): boolean => n.type === "pseudo" && n.value.toLowerCase() === ":has";

function containsHas(n: Node | Root): boolean {
  if (n.type !== "pseudo" && n.type !== "root" && n.type !== "selector") {
    return false;
  }
  let found = isHas(n);
  n.walkPseudos((p) => {
    found ||= isHas(p);
  });
  return found;
}

/** Whether `selector` holds a :has() outside its subject compound, looking
 *  into the subject's selector arguments (:is, :where, :not, :nth-child's
 *  "of"); a :has() takes no :has() argument. */
function hasOutsideSubject(selector: Selector): boolean {
  const compounds: Node[][] = [[]];
  for (const n of selector.nodes) {
    if (n.type === "combinator") {
      compounds.push([]);
    } else {
      compounds.at(-1)?.push(n);
    }
  }
  const subject = compounds.pop() ?? [];
  return (
    compounds.some((c) => c.some(containsHas)) ||
    subject.some(
      (n) =>
        n.type === "pseudo" &&
        !isHas(n) &&
        n.nodes.some((s) => s.type === "selector" && hasOutsideSubject(s)),
    )
  );
}

const parse = (text: string): Root => parser().astSync(text);
const flat = (s: Node | Root): string => String(s).trim().replace(/\s+/g, " ");

/** Each of `rule`'s selectors with every `&` resolved to `:is(<parent>)`,
 *  and one with none placed under the parent. */
function resolveNesting(own: string, parent: string): Selector[] {
  return parse(own).nodes.map((s) => {
    if (parent === "") {
      return s;
    }
    let nested = false;
    s.walkNesting((n) => {
      nested = true;
      n.replaceWith(parse(`:is(${parent})`).first.first);
    });
    return nested ? s : parse(`:is(${parent}) ${String(s).trim()}`).first;
  });
}

// "(<start>) to (<end>)": each bound, wrapped as :is() so the parser
// finds its end past any parenthesis inside a string.
function scopeBounds(params: string): string[] {
  const bounds: string[] = [];
  let rest = params.trim();
  while (rest.startsWith("(")) {
    const bound = parse(`:is${rest}`).first.first;
    bounds.push(String(bound));
    rest = rest
      .slice(String(bound).length - ":is".length)
      .trim()
      .replace(/^to\s*/i, "");
  }
  return bounds;
}

/** Every refused selector in `container`: a :has() outside its subject,
 *  nesting resolved; a :has() in an @scope bound; and any @import, whose
 *  sheet the lint would not read. */
function refused(container: Container<ChildNode>, parent = ""): string[] {
  const found: string[] = [];
  for (const node of container.nodes ?? []) {
    let next = parent;
    if (node.type === "rule") {
      const full = resolveNesting(node.selector, parent);
      found.push(...full.filter(hasOutsideSubject).map(flat));
      next = full.map(flat).join(", ");
    } else if (node.type === "atrule") {
      const name = node.name.toLowerCase();
      if (name === "import") {
        found.push(`@import ${node.params}`);
      } else if (name.endsWith("keyframes")) {
        continue;
      } else if (name === "scope" && scopeBounds(node.params).some((b) => containsHas(parse(b)))) {
        found.push(`@scope ${node.params}`);
      }
    }
    if ("nodes" in node && node.nodes !== undefined) {
      found.push(...refused(node, next));
    }
  }
  return found;
}

const lint = (css: string): string[] => refused(postcss.parse(css));

describe("the :has() lint", () => {
  it.each([
    ".a:has(> .b)",
    ".a > .b:has(+ .c)::before",
    ".a:not(:has(> :not(.b)))",
    '.a > b[title="x > y:has(z) w"]:has(i)',
    '[title=":has(x)"] > a:has(i)',
    ".a > .b:where(:has(> .c):not(:has(> .d)))",
    ":is(.a > .b, .c) > .d:has(.e)",
    ".a:nth-child(1 of .b:has(.c))",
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
    '[title="a\\"b"]:has(.flag) > a',
    ".A:HAS(.b) > c",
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
          [title="&"] { color: green; }
        }
        .e { > .f:has(.g) { color: red; } }
        .h:has(.i), .j { &.k { color: red; } }
      `),
    ).toEqual([":is(.a:has(> .b)) > c", ":is(.a:has(> .b)) d", ':is(.a:has(> .b)) [title="&"]']);
  });

  it.each([
    "@scope (.a:has(.b)) { c { color: red; } }",
    '@scope (.a[title=")"]) to (.row:has(.flag) > a) { c { color: red; } }',
    "@import url(other.css);",
  ])("refuses %s", (css) => {
    expect(lint(css)).toHaveLength(1);
  });

  it("passes an @scope whose bounds hold no :has(), and a keyframes block", () => {
    expect(
      lint(
        '@scope (.a[title=":has(x)"]) to (.b) { c { color: red; } } @keyframes k { 50% { opacity: 0; } }',
      ),
    ).toEqual([]);
  });

  it("finds no :has() outside a subject in any shipped or gallery stylesheet but the measured ones", async () => {
    const files = await Array.fromAsync(
      glob(["css/**/*.css", "gallery/**/*.css", "docs/**/*.css"], { cwd: ROOT }),
    );
    expect(files.toSorted()).toEqual([
      "css/system.css",
      "docs/system/specimen.css",
      "gallery/demo.css",
      "gallery/gallery.css",
    ]);
    const sheets = await Promise.all(
      files.map(async (f) => [f, postcss.parse(await readFile(resolve(ROOT, f), "utf8"))] as const),
    );
    const system = sheets.find(([f]) => f === "css/system.css")?.[1];
    const selectors: string[] = [];
    system?.walkRules((r) => {
      selectors.push(r.selector);
    });
    expect(selectors).toContain(".cp-button");
    const found = sheets.flatMap(([f, sheet]) =>
      refused(sheet).map((s) => `${relative(ROOT, resolve(ROOT, f))}: ${s}`),
    );
    expect(found.filter((s) => !ALLOWED.has(s.replace(/^css\/system\.css: /, "")))).toEqual([]);
    expect(new Set(found.map((s) => s.replace(/^css\/system\.css: /, "")))).toEqual(
      new Set(ALLOWED.keys()),
    );
  });
});
