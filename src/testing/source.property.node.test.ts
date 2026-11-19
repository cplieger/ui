import { readdirSync, readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { join } from "node:path";

import fc from "fast-check";
import prettier from "prettier";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { lex, lineOf, unescape } from "./source.js";
import { literals } from "./test-helpers/literals.js";
import { checkSource } from "./testing.js";

// The lexer reads JavaScript: a page's script as written, or a TypeScript
// source as Node's type stripper leaves it. The TypeScript compiler's scanner
// is the oracle for each token's kind, where it starts and ends, its line,
// whether a line ends before it, and a string's value. Only its parser knows
// where a `/` opens a regular expression and a `}` continues a template, so
// the scanner rescans where the parsed tree holds one:
// https://github.com/microsoft/TypeScript/blob/v6.0.3/src/compiler/scanner.ts
type Row = [
  kind: string,
  at: number,
  end: number | string,
  line: number,
  nl: boolean,
  value?: string,
];

const K = ts.SyntaxKind;
const NAMES_OF = new Set<ts.SyntaxKind>([K.Identifier, K.PrivateIdentifier]);
const TEMPLATES = new Set<ts.SyntaxKind>([
  K.NoSubstitutionTemplateLiteral,
  K.TemplateHead,
  K.TemplateMiddle,
  K.TemplateTail,
]);

/** Where the parser rescans: each regular expression's `/` and each
 *  template piece's `}`. */
function rescans(file: ts.SourceFile) {
  const regex = new Set<number>();
  const template = new Set<number>();
  const visit = (node: ts.Node): void => {
    if (node.end > node.pos) {
      const at = node.getStart(file);
      if (node.kind === K.RegularExpressionLiteral) {
        regex.add(at);
      } else if (node.kind === K.TemplateMiddle || node.kind === K.TemplateTail) {
        template.add(at);
      }
    }
    node.forEachChild(visit);
  };
  visit(file);
  return { regex, template };
}

interface Scanned {
  readonly kind: ts.SyntaxKind;
  readonly at: number;
  readonly end: number;
  readonly nl: boolean;
  readonly value: string;
}

function scanned(src: string): { readonly file: ts.SourceFile; readonly tokens: Scanned[] } {
  const file = ts.createSourceFile("t.ts", src, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  const { regex, template } = rescans(file);
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, src);
  const tokens: Scanned[] = [];
  for (let kind = scanner.scan(); kind !== K.EndOfFileToken; kind = scanner.scan()) {
    const at = scanner.getTokenStart();
    if ((kind === K.SlashToken || kind === K.SlashEqualsToken) && regex.has(at)) {
      kind = scanner.reScanSlashToken();
    } else if (kind === K.CloseBraceToken && template.has(at)) {
      kind = scanner.reScanTemplateToken(false);
    } else if (kind === K.GreaterThanToken) {
      // ECMA-262 takes the longest punctuator; the scanner leaves each `>`
      // alone only for its type parser to close nested type arguments:
      // https://tc39.es/ecma262/#sec-ecmascript-language-lexical-grammar
      kind = scanner.reScanGreaterToken();
    }
    tokens.push({
      kind,
      at,
      end: scanner.getTokenEnd(),
      nl: scanner.hasPrecedingLineBreak(),
      value: scanner.getTokenValue(),
    });
  }
  return { file, tokens };
}

function kindOf(kind: ts.SyntaxKind): string {
  if (NAMES_OF.has(kind) || (kind >= K.FirstKeyword && kind <= K.LastKeyword)) {
    return "name";
  }
  if (TEMPLATES.has(kind)) {
    return "template";
  }
  switch (kind) {
    case K.StringLiteral:
      return "string";
    case K.NumericLiteral:
    case K.BigIntLiteral:
      return "number";
    case K.RegularExpressionLiteral:
      return "regex";
    default:
      return "punct";
  }
}

/** The text a classic script reads, each HTML-like comment spelled as the
 *  `//` comment it stands for, at the same length:
 *  https://tc39.es/ecma262/#sec-html-like-comments */
function classicText(src: string): string {
  let text = src;
  for (;;) {
    const { tokens } = scanned(text);
    let from = -1;
    let length = 0;
    for (const [k, t] of tokens.entries()) {
      const open = text.slice(t.at, t.end + 3).indexOf("<!--");
      if (kindOf(t.kind) === "punct" && open !== -1 && open < t.end - t.at) {
        from = t.at + open;
        length = 4;
        break;
      }
      if (t.kind === K.MinusMinusToken && (t.nl || k === 0) && text[t.end] === ">") {
        from = t.at;
        length = 3;
        break;
      }
    }
    if (from === -1) {
      return text;
    }
    text = `${text.slice(0, from)}//${" ".repeat(length - 2)}${text.slice(from + length)}`;
  }
}

function theirs(src: string, classic: boolean): Row[] {
  const { file, tokens } = scanned(classic ? classicText(src) : src);
  return tokens.map((t): Row => {
    const kind = kindOf(t.kind);
    const line = file.getLineAndCharacterOfPosition(t.at).line + 1;
    if (kind === "name") {
      return [kind, t.at, t.value, line, t.nl];
    }
    const row: Row = [kind, t.at, t.end, line, t.nl];
    if (t.kind === K.StringLiteral || t.kind === K.NoSubstitutionTemplateLiteral) {
      row.push(t.value);
    }
    return row;
  });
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

const REFUSED = new Set(["ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX", "ERR_INVALID_TYPESCRIPT_SYNTAX"]);

/** The JavaScript checkSource lexes for the TypeScript source `src`, or
 *  undefined when the stripper refuses it. */
function stripped(src: string): string | undefined {
  try {
    return stripTypeScriptTypes(src, { mode: "strip" });
  } catch (e) {
    if (REFUSED.has(String((e as { code?: unknown }).code))) {
      return undefined;
    }
    throw e;
  }
}

function strippedOf(src: string): string {
  const js = stripped(src);
  expect(js, `the stripper takes ${JSON.stringify(src)}`).toBeDefined();
  return js ?? "";
}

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
const REGEX_UNITS = ["a", " ", "\\/", "[/]", "[\\]/]", ".", "\\d", "x*", "(?:b)", "\\u2028"];
const regex = fc
  .tuple(
    fc.constantFrom("a", "[/]", "\\/", ".", "(?:b)"),
    fc.array(fc.constantFrom(...REGEX_UNITS), { maxLength: 3 }),
    fc.constantFrom("", "g", "gi", "u"),
  )
  .map(([first, rest, flags]) => `/${first}${joined(rest)}/${flags}`);
// A regular expression a backslash and a line end stop, in its class or not.
const brokenRegex = fc
  .tuple(fc.constantFrom("", "["), fc.constantFrom(...REGEX_UNITS), lineEnd)
  .map(([open, body, e]) => `/${open}${body}\\${e}`);
const name = fc.constantFrom(...NAMES);
const SCRIPT_ATOMS = [
  name,
  fc.constantFrom(...NUMBERS),
  string,
  regex,
  name.map((n) => `${n}++`),
  name.map((n) => `++${n}`),
  name.map((n) => `--${n}`),
  name.map((n) => `${n}?.b`),
  name.map((n) => `${n}?.5 : 1`),
  fc.constantFrom("f()", "function () {}", "async function () {}", "class {}", "a ? {k: 1} : {}"),
];
// The stripper refuses a broken regular expression, so only a page's script
// holds one.
const scriptAtom = fc.oneof(...SCRIPT_ATOMS, brokenRegex);
const typedAtom = fc.oneof(
  ...SCRIPT_ATOMS,
  name.map((n) => `${n}!`),
  name.map((n) => `${n}[0]!`),
  // A `<` after a type opens its arguments, so `as` stays in parentheses.
  name.map((n) => `(${n} as T)`),
  fc.constantFrom("f()!", "f<T>()", "((v: T) => v)"),
);
const OPERATORS = ["+", "-", "*", "/", "??", "===", ">>>", ">=", "<", "&&"];

const expressions = (atom: fc.Arbitrary<string>) =>
  fc.letrec<{ expr: string }>((tie) => ({
    expr: fc.oneof(
      { depthSize: "small" },
      atom,
      fc
        .tuple(tie("expr"), gap, fc.constantFrom(...OPERATORS), gap, tie("expr"))
        // A non-null `!` glued to `===` scans as `!==` then `=`, no program.
        .map(
          ([l, g1, op, g2, r]) =>
            `${l}${g1 === "" && l.endsWith("!") && op.startsWith("=") ? " " : g1}${op} ${g2}${r}`,
        ),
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
  })).expr;
const scriptExpr = expressions(scriptAtom);
const typedExpr = expressions(typedAtom);

interface Statement {
  readonly text: string;
  /** HTML-like comments, which only a classic script reads. */
  readonly classic?: true;
}
const statements = (expr: fc.Arbitrary<string>) => [
  fc.tuple(gap, expr).map(([g, e]): Statement => ({ text: `x =${g} ${e};` })),
  fc.tuple(expr, regex).map(([e, r]): Statement => ({ text: `if (${e}) ${r}.test(a);` })),
  fc.tuple(gap, expr, regex).map(([g, e, r]): Statement => ({ text: `{${g}x = ${e};}${g}${r};` })),
  fc
    .tuple(
      fc.constantFrom(
        "function f() {}",
        "class A {}",
        "l: {}",
        "x = async\nfunction f() {}",
        "class A extends B {}",
      ),
      gap,
      regex,
    )
    .map(([d, g, r]): Statement => ({ text: `${d}${g}${r};` })),
  fc
    .tuple(fc.constantFrom("x = class {}", "x = function () {}"), gap, expr)
    .map(([d, g, e]): Statement => ({ text: `${d}${g}/ ${e};` })),
  fc
    .tuple(fc.constantFrom("a", "$b", "of", "\\u0061b", "[a, of]", "{ of }"), expr)
    .map(([n, e]): Statement => ({ text: `for (const ${n} of ${e}) f(${n});` })),
  fc
    .tuple(gap, expr)
    .map(([g, e]): Statement => ({ text: `class P { #p = 1; m() { x = this.#p${g} / ${e}; } }` })),
];
const scriptStatement = fc.oneof(
  ...statements(scriptExpr),
  lineEnd.map((e): Statement => ({ text: `<!-- c${e}`, classic: true })),
  lineEnd.map((e): Statement => ({ text: `${e}--> c${e}`, classic: true })),
);
const typedStatement = fc.oneof(
  ...statements(typedExpr),
  fc.tuple(gap, typedExpr).map(([g, e]): Statement => ({ text: `let v: T =${g} ${e};` })),
  fc
    .tuple(
      fc.constantFrom(
        "function f(): T;",
        "function f():\n  | A\n  | B {}",
        "function f(): Map<\n  A,\n  B\n> {}",
        "function f(): Map<A, Map<B, C>> {}",
        "function f(): A\n  & B {}",
        "function f(): T extends U\n  ? A\n  : B {}",
        "function f(): (a: A)\n  => B {}",
        "function f(): A\n  .B {}",
        "function f<A, B>(a: A) {}",
        "function f(): A | { a: 1 } {}",
        "function f(): keyof\n  T {}",
        "function f(): T extends Map<\n  K extends V ? A : B\n>\n  ? X\n  : Y {}",
        "function f(): abstract\n  new (x: string) => R {}",
        "function f(): Map<<T>() => T, A> {}",
        "class A implements B, C {}",
        "class A<T, U> extends B<T, U> {}",
      ),
      gap,
      regex,
    )
    .map(([d, g, r]): Statement => ({ text: `${d}${g}${r};` })),
  fc
    .tuple(
      fc.constantFrom("x = function <A, B>() {}", "x = function (): { a: 1 } {}"),
      gap,
      typedExpr,
    )
    .map(([d, g, e]): Statement => ({ text: `${d}${g}/ ${e};` })),
  lineEnd.map((e): Statement => ({ text: `function f(a): T${e}` })),
  lineEnd.map((e): Statement => ({ text: `function f(a): Set<T>${e}` })),
  lineEnd.map((e): Statement => ({
    text: `function f(a): T extends infer U extends string ? U : never${e}`,
  })),
);
const shebang = fc.option(lineEnd.map((e) => `#!/usr/bin/env node${e}`));
const script = fc
  .tuple(fc.boolean(), shebang, fc.array(fc.tuple(gap, scriptStatement), { maxLength: 4 }))
  .map(([classic, bang, list]) => ({
    classic,
    src:
      (bang ?? "") +
      joined(list.map(([g, s]) => (s.classic === true && !classic ? g : `${g}${s.text}`))),
  }));
const typed = fc
  .tuple(shebang, fc.array(fc.tuple(gap, typedStatement), { maxLength: 4 }))
  .map(([bang, list]) => (bang ?? "") + joined(list.map(([g, s]) => `${g}${s.text}`)));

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
  'const b = n! / 2; m.className = "app-a"; // x/y',
  'const b = f()! / 2; m.className = "app-a"; // x/y',
  'const b = a[i]! / n; m.className = "app-a"; // x/y',
  'let of = 1; const b = ++of / 2; m.className = "app-a"; // x/y',
  'function f(a: string): string\nfunction f(a: any) { return a }\nconst o = { k: 1 } / 2; m.className = "app-a"; // x/y',
  'function f(a: string):\n  string\nfunction f(a: any) { return a }\nconst b = a / 2; m.className = "app-a"; // x/y',
  "for (const x of /a/g) f(x)",
  "if (x) of / 2",
  'x = a as T / 2; m.className = "app-a"; // x/y',
];

// Page scripts the stripper refuses as TypeScript.
const SCRIPT_PROBES = [
  "x = function f()/a\\u2028/;",
  "x = function f() /'/; m.className = \"app-a\"; // '",
  "x = class extends B /'/; m.className = \"app-a\"; // '",
  "x = class A /'/; m.className = \"app-a\"; // '",
  "x = a\\u0020b",
  "x = \\u0023a",
  'x = /a\\\u2028m.className = "app-a";',
  'x = /a\\\nm.className = "app-a";',
  "x = /a; \n",
  "x = /a) + b\n",
  'x = /[a\\\nm.className = "app-a";',
  "class A extends B / 2",
];

const TABLES = literals(join(import.meta.dirname, "check-source.node.test.ts"));

/** Whether V8 compiles `src` as a function body; nothing runs. */
function compiles(src: string): boolean {
  try {
    new Function(src);
    return true;
  } catch {
    return false;
  }
}

const TABLE_STRIPPED = TABLES.flatMap((src) => stripped(src) ?? []);
const TABLE_REFUSED = TABLES.filter((src) => stripped(src) === undefined);
const TABLE_SCRIPTS = TABLE_REFUSED.filter((src) => compiles(src));
const TABLE_TYPESCRIPT = TABLE_REFUSED.filter((src) => !compiles(src));

// The library's own TypeScript, as written (`prettier --check` holds it to the
// repo's width) and as prettier lays it out at a narrow width, holds the
// multi-line types and chains real code has.
const ROOT = join(import.meta.dirname, "..", "..");
const SOURCES = ["src", "gallery"]
  .flatMap((dir) =>
    readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" }).map((p) => join(dir, p)),
  )
  .filter((path) => path.endsWith(".ts"))
  .sort();

// Return types whose head ends where only TypeScript's type grammar says:
// conditionals and type arguments inside each other, infer constraints,
// signatures with type parameters, `<<` opening two lists, type predicates,
// `typeof import` and negative literals. Each is long enough for prettier to
// split it at 40 columns.
const RETURN_TYPES = [
  "T extends Map<K extends V ? A : B> ? X : Y",
  "T extends Wrapper<Item extends Base ? Item : never> ? Result<T> : Empty",
  "Promise<T extends string ? Uppercase<T> : Lowercase<T>>",
  "Map<Key extends string ? Key : never, Value extends object ? Value : never>",
  "T extends Array<infer Element> ? Map<string, Element> : Set<T>",
  "T extends Record<string, unknown> ? Partial<T> : Readonly<Array<T>>",
  "T extends infer U extends string ? U : never",
  "T extends [infer Head extends string, ...infer Rest] ? Head : never",
  "T extends Promise<infer Value extends object> ? Value : undefined",
  "(T extends infer U extends string ? U : never) extends Uppercase<string> ? Loud : Quiet",
  "T extends infer U extends string ? (U extends Uppercase<U> ? Loud<U> : Quiet<U>) : never",
  "new (first: string, second: number) => Result<string>",
  "abstract new (first: string, second: number) => Result<string>",
  "abstract new (...args: Array<Parameter>) => Instance<Parameter>",
  "T extends abstract new (...args: infer A) => infer R ? [A, R] : never",
  "new <T>(first: T, second: number) => Box<T>",
  '{ kind: "first"; value: string } | { kind: "second"; value: number }',
  "Readonly<Record<string, Array<Map<string, Set<number>>>>>",
  "T extends readonly [infer First, ...infer Rest] ? [First, ...Reverse<Rest>] : []",
  "Map<<T>(value: T) => T, Fallback<string>>",
  "T extends Array<<U>(value: U) => U> ? Map<<V>() => V, T> : never",
  "<U extends T>(first: U, second: number) => Result<U>",
  "new <T extends U>(first: T, second: number) => Result<T>",
  "abstract new <T>(first: T, second: number) => Result<T>",
  'typeof import("./first").value | typeof import("./second").value',
  "asserts input is Readonly<Record<string, number>>",
  "-1 | 2 | -3 | 4 | -5 | 6 | -7 | 8 | -9 | 10",
];
const HEADS: readonly (readonly [string, (type: string) => string])[] = [
  ["a function", (type) => `function f(input: T): ${type} {\n  return input;\n}\n`],
  [
    "an exported generic function",
    (type) =>
      `export function parse<T>(input: string, options: Options): ${type} {\n  return input;\n}\n`,
  ],
  [
    "an overload",
    (type) => `function f(input: T): ${type}\nfunction f(input: T) {\n  return input;\n}\n`,
  ],
  ["a declared function", (type) => `declare function f(input: T): ${type}\n`],
];
// Prettier keeps an overload's semicolon unless told not to write any.
const LAYOUTS = [
  { semi: true },
  { printWidth: 40, semi: true },
  { semi: false },
  { printWidth: 40, semi: false },
] as const;
// A statement-start regex holding a quote, then a division: a head ended too
// early reads the first as a division, one never ended reads the second as a
// regex, and either hides a write.
const AFTER_HEAD =
  '/\'/.test(s); m.className = "app-a"; // \'\nconst b = a / 2; m.className = "app-b"; // x/y\n';

/** Where the two readings first part, by the line the token starts on. */
function firstDifference(src: string): string | undefined {
  const a = ours(src, false);
  const b = theirs(src, false);
  for (let k = 0; k < Math.max(a.length, b.length); k++) {
    const mine = JSON.stringify(a[k]);
    const scanner = JSON.stringify(b[k]);
    if (mine !== scanner) {
      return `line ${String((a[k] ?? b[k])?.[3])}: ours ${String(mine)}, scanner ${String(scanner)}`;
    }
  }
  return undefined;
}

/** The type with a line break written at each gap between two of its tokens. */
function brokenAtEachGap(type: string): string[] {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, type);
  const broken: string[] = [];
  let end = -1;
  for (let kind = scanner.scan(); kind !== K.EndOfFileToken; kind = scanner.scan()) {
    if (end !== -1) {
      broken.push(`${type.slice(0, end)}\n  ${type.slice(scanner.getTokenStart())}`);
    }
    end = scanner.getTokenEnd();
  }
  return broken;
}

const parses = (src: string) =>
  ts.transpileModule(src, { reportDiagnostics: true }).diagnostics?.length === 0;

const PATH = "src/screens/library.ts";

/** checkSource's findings on `src`, each as its rule and where. */
const findings = (src: string) => checkSource(PATH, src).map((f) => `${f.rule} ${f.where}`);

/** The two class writes AFTER_HEAD makes, the first on `line`. */
const afterHead = (line: number) => [
  `class ${PATH}:${String(line)}`,
  `class ${PATH}:${String(line + 1)}`,
];

// Prettier writes none of these breaks. An input tsc reports a parse error for
// is no program, so it is dropped; every other one is checked.
const HAND_BROKEN = RETURN_TYPES.flatMap((type) =>
  HEADS.flatMap(([head, write]) =>
    brokenAtEachGap(type).map((broken) => {
      const fn = write(broken);
      return { type, head, src: fn + AFTER_HEAD, line: fn.split("\n").length };
    }),
  ),
).filter(({ src }) => parses(src));
const HAND_REFUSED = HAND_BROKEN.filter(({ src }) => stripped(src) === undefined);

/** The return type's own text, as the parser reads the first function. */
function returnTypeOf(src: string): string {
  const file = ts.createSourceFile("t.ts", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const fn = file.statements.find((s) => ts.isFunctionDeclaration(s));
  return fn?.type === undefined ? "" : src.slice(fn.type.getStart(file), fn.type.end);
}

describe("lex against the TypeScript scanner", () => {
  it.each(PROBES)("reads %j, stripped, as the scanner does", (src) => {
    compare(strippedOf(src), false);
  });

  it.each(SCRIPT_PROBES)("reads the page script %j as the scanner does, in both goals", (src) => {
    compare(src, false);
    compare(src, true);
  });

  it("reads every literal of the hand tables the stripper takes, stripped, as the scanner does, in both goals", () => {
    expect(TABLES.length).toBeGreaterThan(1000);
    expect(TABLE_STRIPPED.length).toBeGreaterThan(500);
    for (const src of TABLE_STRIPPED) {
      for (const classic of [false, true]) {
        expect
          .soft(ours(src, classic), JSON.stringify([src, classic]))
          .toEqual(theirs(src, classic));
      }
    }
  });

  it("reads every literal of the hand tables the stripper refuses and V8 compiles, as written, as the scanner does, in both goals", () => {
    expect(TABLE_SCRIPTS).toContain("const f = (x) => {\n  return x;\n}\n/'/.test(s);");
    for (const src of TABLE_SCRIPTS) {
      for (const classic of [false, true]) {
        expect
          .soft(ours(src, classic), JSON.stringify([src, classic]))
          .toEqual(theirs(src, classic));
      }
    }
  });

  it("reports every other literal of the hand tables as one syntax finding", () => {
    expect(TABLE_TYPESCRIPT).toContain("const a = 1;\u2028enum E { A }");
    for (const src of TABLE_TYPESCRIPT) {
      expect
        .soft(
          findings(src).map((f) => f.split(" ")[0]),
          JSON.stringify(src),
        )
        .toEqual(["syntax"]);
    }
  });

  it("reads generated page scripts as the scanner does", () => {
    fc.assert(
      fc.property(script, ({ classic, src }) => {
        compare(src, classic);
      }),
    );
  });

  it("reads generated TypeScript, stripped, as the scanner does, and reports each program the stripper refuses as one syntax finding", () => {
    fc.assert(
      fc.property(typed, (src) => {
        const js = stripped(src);
        if (js === undefined) {
          expect(findings(src).map((f) => f.split(" ")[0])).toEqual(["syntax"]);
        } else {
          compare(js, false);
        }
      }),
    );
  });

  it("generates TypeScript the stripper takes 920 times in 1000 at seed 1", () => {
    const programs = fc.sample(typed, { seed: 1, numRuns: 1000 });
    expect(programs.filter((src) => stripped(src) !== undefined)).toHaveLength(920);
  });

  it.each(RETURN_TYPES)(
    "reports both writes after a function head returning %s, as prettier lays it out",
    async (type) => {
      const config = await prettier.resolveConfig(join(ROOT, "src", "testing", "source.ts"));
      let split = false;
      for (const [head, write] of HEADS) {
        for (const layout of LAYOUTS) {
          const width = "printWidth" in layout ? layout.printWidth : undefined;
          const formatted = await prettier.format(write(type), {
            ...config,
            ...layout,
            parser: "typescript",
          });
          const src = formatted + AFTER_HEAD;
          const named = `${head} at width ${String(width ?? config?.printWidth)}, semi ${String(layout.semi)}`;
          expect.soft(firstDifference(strippedOf(src)), named).toBeUndefined();
          expect.soft(findings(src), named).toEqual(afterHead(formatted.split("\n").length));
          split ||= returnTypeOf(formatted).includes("\n");
        }
      }
      expect(split, "prettier splits the return type over lines").toBe(true);
    },
  );

  it("keeps each hand-broken return type tsc parses", () => {
    expect(HAND_BROKEN.length).toBe(1680);
    expect(HAND_REFUSED.length).toBe(28);
  });

  it.each(RETURN_TYPES)(
    "reports both writes after a function head returning %s broken by hand at any token gap",
    (type) => {
      const kept = HAND_BROKEN.filter((input) => input.type === type);
      expect(new Set(kept.map((input) => input.head))).toEqual(new Set(HEADS.map(([h]) => h)));
      for (const { head, src, line } of kept.filter((input) => !HAND_REFUSED.includes(input))) {
        const named = `${head}: ${JSON.stringify(src)}`;
        expect.soft(firstDifference(strippedOf(src)), named).toBeUndefined();
        expect.soft(findings(src), named).toEqual(afterHead(line));
      }
    },
  );

  // tsc reads a head's type on past a break before `<` or `is`; Node's
  // stripper ends the head at the break and refuses what follows.
  it("reports each hand-broken head the stripper refuses as one syntax finding", () => {
    for (const { src } of HAND_REFUSED) {
      expect(src, JSON.stringify(src)).toMatch(/\n {2}(<|is )/);
      expect
        .soft(
          findings(src).map((f) => f.split(" ")[0]),
          JSON.stringify(src),
        )
        .toEqual(["syntax"]);
    }
  });

  it("finds the library's own TypeScript", () => {
    expect(SOURCES.length).toBeGreaterThan(300);
    expect(SOURCES).toContain(join("src", "testing", "source.ts"));
    expect(SOURCES.some((path) => path.startsWith("gallery"))).toBe(true);
  });

  it.each(SOURCES)("reads %s as written and stripped, as the scanner does", (path) => {
    expect(firstDifference(strippedOf(readFileSync(join(ROOT, path), "utf8")))).toBeUndefined();
  });

  it.each(SOURCES)("reads %s at 40 columns and stripped, as the scanner does", async (path) => {
    const file = join(ROOT, path);
    const config = await prettier.resolveConfig(file);
    const src = await prettier.format(readFileSync(file, "utf8"), {
      ...config,
      printWidth: 40,
      filepath: file,
    });
    expect(firstDifference(strippedOf(src))).toBeUndefined();
  });
});
