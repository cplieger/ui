import { join } from "node:path";

import { type Token, parse } from "acorn";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { lex, lineOf, unescape } from "./source.js";
import { literals } from "./test-helpers/literals.js";

// acorn's parser follows ECMA-262's lexical grammar, so the tokens it reads
// are the oracle for each token's kind, where it starts and ends, the line it
// starts on, whether a line ends before it, and a string's value. Its bare
// tokenizer guesses where only the grammar can tell (`(async function () {}/ a)`
// reads a regex), so the tokens come from a parse:
// https://tc39.es/ecma262/#sec-ecmascript-language-lexical-grammar
type Row = [
  kind: string,
  at: number,
  end: number | string,
  line: number,
  nl: boolean,
  value?: string,
];

// acorn's types leave out the value each token carries:
// https://github.com/acornjs/acorn/blob/master/acorn/src/tokenize.js
const valueOf = (t: Token): string => String((t as Token & { readonly value?: unknown }).value);

const sourceType = (classic: boolean) => (classic ? "script" : "module");

function theirs(src: string, classic: boolean): Row[] {
  const tokens: Token[] = [];
  parse(src, {
    ecmaVersion: "latest",
    sourceType: sourceType(classic),
    locations: true,
    allowHashBang: true,
    onToken: tokens,
  });
  if (tokens.at(-1)?.type.label === "eof") {
    tokens.pop();
  }
  const out: Row[] = [];
  let last = 1;
  const push = (row: Row, endLine: number) => {
    out.push(row);
    last = endLine;
  };
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (t === undefined || t.loc === undefined || t.loc === null) {
      continue;
    }
    const label = t.type.label;
    const line = t.loc.start.line;
    const nl = line > last;
    const chunk = tokens[k + 1];
    if ((label === "`" || label === "}") && chunk?.type.label === "template") {
      const close = tokens[k + 2];
      const whole = label === "`" && close?.type.label === "`";
      const row: Row = ["template", t.start, close?.end ?? src.length, line, nl];
      if (whole) {
        row.push(valueOf(chunk));
      }
      push(row, close?.loc?.end.line ?? line);
      k += 2;
      continue;
    }
    const end = t.loc.end.line;
    if (label === "name" || label === "privateId" || t.type.keyword !== undefined) {
      push(["name", t.start, (label === "privateId" ? "#" : "") + valueOf(t), line, nl], end);
    } else if (label === "string") {
      push(["string", t.start, t.end, line, nl, valueOf(t)], end);
    } else {
      const kind = label === "num" ? "number" : label === "regexp" ? "regex" : "punct";
      push([kind, t.start, t.end, line, nl], end);
    }
  }
  return out;
}

function ours(src: string, classic: boolean): Row[] {
  const { tokens, literals: bodies } = lex(src, classic);
  const line = lineOf(src, false);
  return tokens.map((t, k): Row => {
    const row: Row = [
      t.kind,
      t.at,
      t.kind === "name" ? t.text : t.at + t.text.length,
      line(t.at),
      t.nl,
    ];
    const body = bodies.get(k)?.body;
    if (body !== undefined && (t.kind === "string" || t.part === "whole")) {
      row.push(unescape(body));
    }
    return row;
  });
}

function compare(src: string, classic: boolean): void {
  expect(ours(src, classic), JSON.stringify(src)).toEqual(theirs(src, classic));
}

const parses = (src: string, classic: boolean): boolean => {
  try {
    parse(src, { ecmaVersion: "latest", sourceType: sourceType(classic) });
    return true;
  } catch {
    return false;
  }
};

const LINE_ENDS = ["\n", "\r", "\r\n", "\u2028", "\u2029"];
const SPACES = [
  "\t",
  "\v",
  "\f",
  " ",
  "\u00a0",
  "\ufeff",
  "\u1680",
  "\u2000",
  "\u200a",
  "\u202f",
  "\u205f",
  "\u3000",
];
const CONTINUED = LINE_ENDS.map((e) => `\\${e}`);
const joined = (parts: readonly string[]) => parts.join("");

const lineEnd = fc.constantFrom(...LINE_ENDS);
const gap = fc
  .array(
    fc.oneof(
      fc.constantFrom(...SPACES, ...LINE_ENDS),
      lineEnd.map((e) => `// c${e}`),
      fc
        .array(fc.constantFrom("c", "*", " ", ...LINE_ENDS), { maxLength: 4 })
        .map((b) => `/*${joined(b)}*/`),
    ),
    { maxLength: 3 },
  )
  .map(joined);

const NAMES = [
  "a",
  "$b",
  "_c",
  "\\u0061b",
  "a\\u{62}",
  "\u00e9",
  "\u{1D465}",
  "a\u00b7b",
  "ab\u200c",
  "this",
  "null",
  "of",
];
const NUMBERS = [
  "0",
  "1",
  "1.5",
  ".5",
  "5.",
  "1e+3",
  "1E3",
  "1.5e-3",
  ".5e3",
  "0x1F",
  "0b1",
  "0o7",
  "1_000",
  "1n",
];
const string = fc
  .constantFrom('"', "'")
  .chain((q) =>
    fc
      .array(
        fc.constantFrom(
          "a",
          " ",
          "-",
          "\u2028",
          "\u2029",
          "\u00a0",
          "\u{1F600}",
          ...CONTINUED,
          "\\\\",
          `\\${q}`,
          q === '"' ? "'" : '"',
          "`",
          "${",
          "/*",
          "//",
          "\\n",
          "\\r",
          "\\x41",
          "\\u0041",
          "\\u{1F600}",
          "\\u2028",
          "\\0",
          "\\a",
        ),
        { maxLength: 6 },
      )
      .map((units) => `${q}${joined(units)}${q}`),
  );
const chunk = fc
  .array(
    fc.constantFrom(
      "a",
      " ",
      "\u00a0",
      "\u{1F600}",
      ...LINE_ENDS,
      ...CONTINUED,
      "\\\\",
      "\\`",
      "\\${",
      "$a",
      "a{",
      "}",
      "'",
      '"',
      "/*",
      "//",
      "\\n",
      "\\x41",
      "\\u{62}",
    ),
    { maxLength: 5 },
  )
  .map(joined);
const regex = fc
  .tuple(
    fc.constantFrom("a", "[/]", "\\/", ".", "(?:b)"),
    fc.array(
      fc.constantFrom("a", " ", "\\/", "[/]", "[\\]/]", ".", "\\d", "x*", "(?:b)", "\\u2028"),
      {
        maxLength: 3,
      },
    ),
    fc.constantFrom("", "g", "gi", "u"),
  )
  .map(([first, rest, flags]) => `/${first}${joined(rest)}/${flags}`);
const atom = fc.oneof(
  fc.constantFrom(...NAMES),
  fc.constantFrom(...NUMBERS),
  string,
  regex,
  fc.constantFrom(...NAMES).map((n) => `${n}++`),
  fc.constantFrom(...NAMES).map((n) => `${n}?.b`),
  fc.constantFrom(...NAMES).map((n) => `${n}?.5 : 1`),
  fc.constantFrom("function () {}", "async function () {}", "class {}", "a ? {k: 1} : {}"),
);
const OPERATORS = ["+", "-", "*", "/", "??", "===", ">>>", "<", "&&"];

const { expr } = fc.letrec<{ expr: string }>((tie) => ({
  expr: fc.oneof(
    { depthSize: "small" },
    atom,
    fc
      .tuple(tie("expr"), gap, fc.constantFrom(...OPERATORS), gap, tie("expr"))
      .map(([l, g1, op, g2, r]) => `${l}${g1}${op} ${g2}${r}`),
    fc.tuple(gap, tie("expr"), gap).map(([g1, e, g2]) => `(${g1}${e}${g2})`),
    fc.tuple(tie("expr"), gap, tie("expr")).map(([a, g, b]) => `f(${a},${g}${b})`),
    fc.tuple(gap, tie("expr")).map(([g, e]) => `{${g}k: ${e}}`),
    fc
      .tuple(chunk, fc.array(fc.tuple(gap, tie("expr"), gap, chunk), { maxLength: 2 }))
      .map(
        ([head, holes]) =>
          `\`${head}${joined(holes.map(([g1, e, g2, c]) => `\${${g1}${e}${g2}}${c}`))}\``,
      ),
  ),
}));

interface Statement {
  readonly text: string;
  /** HTML-like comments, which only a classic script reads. */
  readonly classic?: true;
}
const statement = fc.oneof(
  fc.tuple(gap, expr).map(([g, e]): Statement => ({ text: `x =${g} ${e};` })),
  fc.tuple(expr, regex).map(([e, r]): Statement => ({ text: `if (${e}) ${r}.test(a);` })),
  fc.tuple(gap, expr, regex).map(([g, e, r]): Statement => ({ text: `{${g}x = ${e};}${g}${r};` })),
  fc
    .tuple(fc.constantFrom("function f() {}", "class A {}", "l: {}"), gap, regex)
    .map(([d, g, r]): Statement => ({ text: `${d}${g}${r};` })),
  fc
    .tuple(gap, expr)
    .map(([g, e]): Statement => ({ text: `class P { #p = 1; m() { x = this.#p${g} / ${e}; } }` })),
  lineEnd.map((e): Statement => ({ text: `<!-- c${e}`, classic: true })),
  lineEnd.map((e): Statement => ({ text: `${e}--> c${e}`, classic: true })),
);
const program = fc
  .tuple(
    fc.boolean(),
    fc.option(lineEnd.map((e) => `#!/usr/bin/env node${e}`)),
    fc.array(fc.tuple(gap, statement), { maxLength: 4 }),
  )
  .map(([classic, bang, list]) => ({
    classic,
    src:
      (bang ?? "") +
      joined(list.map(([g, s]) => (s.classic === true && !classic ? g : `${g}${s.text}`))),
  }));

// Inputs that once found a drift in this reader, kept so a fix to one state
// cannot reopen another.
const PROBES = [
  'const s = "\\\n"; m.className = "app-a";',
  'const s = "\\\r\n"; m.className = "app-a";',
  "const s = '\\\r\n'; m.className = 'app-a';",
  'const s = "\\\u2028"; m.className = "app-a";',
  'const s = "\u2028"; m.className = "app-a";',
  'const s = "\u2029"; m.className = "app-a";',
  'const s = `\\\r\n`; m.className = "app-a";',
  'const s = "\\\n"; el.style.left = "1px";',
  'const s = "\\\r\n"; el.style.left = "1px";',
  'const [a, ...rest] = ["ok", "app-bad"]; el.className = rest[0];',
  'const { a, ...r } = { a: "ok", b: "app-bad" }; el.className = r.b;',
  'const list = ["app-bad"]; for (const C of list) el.className = C;',
  'el.className = C; var C = "app-bad";',
  'el.className &&= "app-bad";',
  'const t = `<div class="${ok ? "app-bad" : "cp-btn"}">`;',
  'Object.defineProperties(el.dataset, { cpIcon: { value: "nope" } });',
  "function f(w = window) { w.parent.focus(); }",
  "const { w = window } = {};\nw.top;",
  'if (ok) { var C = "app-bad"; }\nel.className = C;',
  'for (var C of ["app-bad"]) {}\nel.className = C;',
  'let C;\n[C] = ["app-bad"];\nel.className = C;',
  'let C;\n({ className: C } = { className: "app-bad" });\nel.className = C;',
  'const t = `<div onclick="window.parent.focus()"></div>`;',
  'n.className = "cp-stack";\r\rm.className = "app-a";',
  'n.className = "cp-stack";\u2028\u2029m.className = "app-a";',
  "x = a\n/b/g",
  "x\u00a0= 1",
  "x = 1e+3",
  "x = {} / 2",
];

const TABLES = literals(join(import.meta.dirname, "check-source.node.test.ts"));

describe("lex against ECMA-262's lexical grammar", () => {
  it.each(PROBES)("reads %j as the grammar does", (src) => {
    compare(src, false);
  });

  it("reads every program of the hand tables as the grammar does", () => {
    let read = 0;
    for (const src of TABLES) {
      for (const classic of [false, true]) {
        if (parses(src, classic)) {
          compare(src, classic);
          read++;
        }
      }
    }
    expect(read).toBeGreaterThan(500);
  });

  it("reads generated programs as the grammar does", () => {
    fc.assert(
      fc.property(program, ({ classic, src }) => {
        fc.pre(parses(src, classic));
        compare(src, classic);
      }),
    );
  });
});
