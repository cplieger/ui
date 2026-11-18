import { join } from "node:path";

import { tokenize } from "@csstools/css-tokenizer";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { pieces, preprocess } from "./css.js";
import { literals } from "./test-helpers/literals.js";

// @csstools/css-tokenizer follows CSS Syntax 3's tokenizer, so it is the
// oracle for where each comment, string and url starts and ends:
// https://www.w3.org/TR/css-syntax-3/#tokenization
const KINDS: ReadonlyMap<string, string> = new Map([
  ["comment", "comment"],
  ["string-token", "string"],
  ["bad-string-token", "string"],
  ["url-token", "url"],
  ["bad-url-token", "url"],
]);

type Run = [kind: string, from: number, to: number];

const theirs = (css: string): Run[] =>
  tokenize({ css }, { onParseError: () => undefined }).flatMap(([type, , from, to]): Run[] => {
    const kind = KINDS.get(type);
    return kind === undefined ? [] : [[kind, from, to + 1]];
  });

const ours = (css: string): Run[] =>
  pieces(css).flatMap((p): Run[] =>
    p.kind === "code" || p.kind === "escape" ? [] : [[p.kind, p.from, p.to]],
  );

const texts = (css: string, runs: readonly Run[], read = (s: string) => s) =>
  runs.map(([kind, from, to]) => [kind, read(css.slice(from, to))]);

/** Each run's kind and text: ours over the preprocessed sheet, the oracle's
 *  over the sheet as written, its text preprocessed. */
function compare(raw: string): void {
  const css = preprocess(raw);
  expect(ours(css), JSON.stringify(css)).toEqual(theirs(css));
  expect(texts(css, ours(css)), JSON.stringify(raw)).toEqual(texts(raw, theirs(raw), preprocess));
}

const SPACES = [" ", "\t", "\n", "\r", "\r\n", "\f", "\v", "\u00a0", "\ufeff", "\u3000"];
const UNITS = [
  ...SPACES,
  "\u2028",
  "\u2029",
  '"',
  "'",
  "/*",
  "*/",
  "*",
  "/",
  "\\",
  "url(",
  "URL(",
  "uRl(",
  "\\75rl(",
  "u\\72l(",
  "\\55RL(",
  "(",
  ")",
  "a",
  "u",
  "rl",
  "-",
  "--",
  "<",
  ">",
  "<!--",
  "-->",
  "#",
  "@",
  "5",
  "41",
  "F",
  ".",
  "{",
  "}",
  ";",
  ":",
  "!",
  "\0",
  "\ud800",
  "\udc00",
  "\u{1F600}",
  "\u0080",
  "\u00b7",
  "\u00e9",
  "\u007f",
  "\u0001",
];

// Inputs that once found a drift in this reader, kept so a fix to one state
// cannot reopen another.
const PROBES = [
  '@charset "/*";\n.hidden { color: red }\n/* x */\n',
  '.app { content: "/*"; }\n.hidden { color: red }\n/* end */\n',
  ".app { content: '/*'; }\n.hidden { color: red }\n/* end */\n",
  '.hidden { content: "foo\\"bar"; color: red }',
  ".app { background: url(/*x.png); } .hidden { color: red } /* */",
  ".app { background: URL(a{b.png); } .hidden { color: red }",
  ":root{--cp-accent-h:1}\n.a\\{ {color:red}",
  ':root { --cp-accent-h: 1; --cp-accent-c: "x;y" }',
  ":root { --cp-accent-h: 1 !/**/important }",
  ":root { --cp-accent-h: 1 \\!important }",
  ':root { --cp-accent-h: 200; }\r\n.app { content: "x\r\n} .hidden { color: red }',
  ':root { --cp-accent-h: 200; }\r\n.app { content: "foo\\\r\n"; } .hidden { color: red }',
  '@import "@cplieger/ui/css/system\\\r\n"; .hidden { color: red }',
  ':root { --cp-accent-h: 200; }\n"foo\\\r\n"; .hidden { color: red }',
  '[data-cp-icon="star"] { --cp-icon-image: url("@cplieger/ui/icons/svg/star.svg\\\r\n"); } .hidden { color: red }',
  '@charset "x\\\r\n"; .app { color: red; } :root { --cp-gap: 9px }',
  '@charset "utf-8\\\r\n"; .hidden { color: red }',
  '.app { content: "a\\\rb"; } .hidden { color: red }',
  '.app { content: "a\\\fb"; } .hidden { color: red }',
  ".app { background: url(./a\\\r\n.png) } .hidden { color: red }",
  ":root { --cp-accent-h: 200; } /* a\r\nb */ .hidden { color: red }",
  ".a\u0000b { color: red } .hidden { color: red }",
  ".a\u{1F600}b { color: red }",
  ".hidden\f{ color: red }",
  ".h { color: red }\r",
  '[data-cp-icon="star"]{--cp-icon-image:url(./star\\\n.svg)}',
  '[data-cp-icon="star"]{--cp-icon-image:url(./star\\\r\n.svg)}',
  '[data-cp-icon="star"]{--cp-icon-image:url("./st\\\r\nar.svg")}',
  '[data-cp-icon=star]{--cp-icon-image:url("./st\\\rar.svg")}',
  '[data-cp-icon=star]{--cp-icon-image:url("./st\\\far.svg")}',
  ".a\u00A0b{color:red}",
  "\u00A0:root{--cp-accent-h:200}",
  ":root\u00A0{--cp-accent-h:200}",
  '.app { content: "x\r} .hidden { color: red }',
  '.app { content: "x\f} .hidden { color: red }',
  '.app{content:"a\\\r\r\n"} .hidden{color:red}',
  '\uFEFF@charset "utf-8"; :root{--cp-accent-h:200}',
  ".a\uD83D\uDE00{color:red}",
  ":root{--cp-accent-h:200} /* \f */ .hidden{}",
  '.a{content:"x\r\n} .hidden{color:red}',
  '.a{content:"\0"} .hidden{}',
  '@charset "utf-8\r; .hidden { color: red }',
  "<!--url(/*) {} .hidden{color:red} /* */",
  "a<!--url(/*) {} .hidden{color:red}",
  "-->url(/*) {} .hidden{color:red}",
];

const HERE = import.meta.dirname;
const TABLES = [
  ...literals(join(HERE, "check-css.node.test.ts")),
  ...literals(join(HERE, "lists.node.test.ts")),
];

describe("pieces against CSS Syntax 3's tokenizer", () => {
  it.each(PROBES)("cuts %j as the tokenizer does", (css) => {
    compare(css);
  });

  it("cuts every input of the hand tables as the tokenizer does", () => {
    expect(TABLES.length).toBeGreaterThan(300);
    for (const css of TABLES) {
      compare(css);
    }
  });

  it("cuts generated sheets as the tokenizer does", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...UNITS), { maxLength: 40 }), (units) => {
        compare(units.join(""));
      }),
    );
  });
});
