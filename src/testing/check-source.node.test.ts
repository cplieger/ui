import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it, vi } from "vitest";

import { checkSource } from "./testing.js";

const PATH = "src/screens/library.ts";
const ROOT = resolve(import.meta.dirname, "../..");
const found = (text: string) => checkSource(PATH, text).map((f) => [f.rule, f.where, f.detail]);
const rules = (text: string) => checkSource(PATH, text).map((f) => `${f.rule} ${f.where}`);

describe("checkSource, classes", () => {
  const forms: [string, string][] = [
    ["a class= in a template", 'const t = `<div class="cp-stack app-card">${x}</div>`;'],
    ["a class= in a string", "const t = '<p class=\"app-card\">';"],
    ["an unquoted class= in a template", "const t = `<p class=app-card>${x}</p>`;"],
    ["a className assignment", 'n.className = "cp-stack app-card";'],
    ["a className append", 'n.className += " app-card";'],
    ["classList.add", 'n.classList.add("cp-stack", "app-card");'],
    ["classList.toggle", 'n.classList.toggle("app-card", on);'],
    ["classList.replace", 'n.classList.replace("cp-stack", "app-card");'],
    ["setAttribute class", 'n.setAttribute("class", "app-card");'],
    ["setAttribute with an upper-case name", 'n.setAttribute("CLASS", "app-card");'],
    ["a class: key in el()", 'el("div", { class: "app-card", "data-x": "1" });'],
    ["a className: key in el()", 'el("div", { className: "app-card" }, "Hi");'],
  ];
  it.each(forms)("reports a class outside the stylesheet in %s", (_, text) => {
    const out = checkSource(PATH, text);
    expect(out.map((f) => [f.rule, f.where])).toEqual([["class", `${PATH}:1`]]);
    expect(out[0]?.detail).toContain("app-card");
  });

  it("reads a template's class value across an interpolation", () => {
    expect(found('const t = `<div class="cp-stack ${kind} app-card">${x}</div>`;')).toEqual([
      ["class", `${PATH}:1`, 'class "app-card" is not in the stylesheet'],
    ]);
  });

  it("passes a class value an interpolation computes", () => {
    const text = [
      'const t = `<div class="${kind}">`;',
      "const u = `<p class=${cls}>`;",
      'const v = `<p class="cp-${kind}-x">`;',
    ].join("\n");
    expect(found(text)).toEqual([]);
  });

  it("names the line each class is on", () => {
    expect(rules('n.className = "cp-stack";\n\nm.className = "app-a app-b";')).toEqual([
      `class ${PATH}:3`,
      `class ${PATH}:3`,
    ]);
  });

  // ECMAScript's line terminators: https://tc39.es/ecma262/#sec-line-terminators
  it.each([
    ["CRLF", "\r\n", 3],
    ["a lone CR", "\r", 3],
    ["LS", "\u2028", 3],
    ["PS", "\u2029", 3],
  ])("counts %s as a line end", (_, end, line) => {
    expect(rules(`n.className = "cp-stack";${end}${end}m.className = "app-a";`)).toEqual([
      `class ${PATH}:${String(line)}`,
    ]);
  });

  // A string ends at its quote or at an unescaped LF or CR; a backslash
  // before a line terminator, CRLF as one, continues it, and LS and PS are
  // string characters: https://tc39.es/ecma262/#sec-literals-string-literals
  it.each([
    [
      "a backslash before CRLF in a double-quoted string",
      'const s = "\\\r\n"; m.className = "app-a";',
      2,
    ],
    [
      "a backslash before CRLF in a single-quoted string",
      "const s = '\\\r\n'; m.className = \"app-a\";",
      2,
    ],
    ["an LS in a string", 'const s = "a\u2028b"; m.className = "app-a";', 2],
    ["a PS in a string", 'const s = "a\u2029b"; m.className = "app-a";', 2],
    ["a line comment an LS ends", '// a\u2028m.className = "app-a";', 2],
    ["a line comment a PS ends", '// a\u2029m.className = "app-a";', 2],
  ])("reads the write after %s", (_, text, line) => {
    expect(rules(text)).toEqual([`class ${PATH}:${String(line)}`]);
  });

  it.each([
    ["a backslash and CRLF continue", "const s = \"\\\r\nm.className = 'app-a';\";"],
    ["an LS runs through", "const s = \"\u2028m.className = 'app-a';\";"],
    ["a PS runs through", "const s = \"\u2029m.className = 'app-a';\";"],
  ])("passes a write inside a string %s", (_, text) => {
    expect(rules(text)).toEqual([]);
  });

  // A regex's backslash never takes a line terminator, so a line end stops
  // the regex: https://tc39.es/ecma262/#prod-RegularExpressionBackslashSequence
  it.each([
    ["a regex a backslash and LF stop", 'x = /a\\\nm.className = "app-a";', 2],
    ["a regex a backslash and LS stop", 'x = /a\\\u2028m.className = "app-a";', 1],
    ["a regex class a backslash and LF stop", 'x = /[a\\\n]m.className = "app-a";', 2],
  ])("reads the write in a page script after %s", (_, text, line) => {
    expect(spelled(HTML, `<script>${text}</script>`)).toEqual([`class ${HTML}:${String(line)}`]);
  });

  // A `!` after an operand on its line is TypeScript's non-null assertion,
  // after which a `/` divides: https://github.com/microsoft/TypeScript/blob/v6.0.2/src/compiler/parser.ts
  it.each([
    ["a non-null name", 'const b = n! / 2; m.className = "app-a"; // x/y'],
    ["a non-null call", 'const b = f()! / 2; m.className = "app-a"; // x/y'],
    ["a non-null index", 'const b = a[i]! / n; m.className = "app-a"; // x/y'],
    ["a non-null name with no space", 'const b = n!/2; m.className = "app-a"; // x/y'],
    ["a prefix ! before a regex", 'const b = !/a/.test(s); m.className = "app-a";'],
    ["a ++ before a name of", 'let of = 1; const b = ++of / 2; m.className = "app-a"; // x/y'],
    ["a -- before a name of", 'let of = 1; const b = --of / 2; m.className = "app-a"; // x/y'],
  ])("reads the write after %s and a division", (_, text) => {
    expect(rules(text)).toEqual([`class ${PATH}:1`]);
  });

  // tsc ends a function declaration with no body at a line break:
  // https://github.com/microsoft/TypeScript/blob/v6.0.3/src/compiler/parser.ts
  it.each([
    [
      "overloads with no semicolon",
      'function f(a: string): string\nfunction f(a: any) { return a }\nconst b = a / 2; m.className = "app-a"; // x/y',
      3,
    ],
    [
      "overloads with no semicolon and an object",
      'function f(a: string): string\nfunction f(a: any) { return a }\nconst o = { k: 1 } / 2; m.className = "app-a"; // x/y',
      3,
    ],
    [
      "an overload whose return type runs over a line",
      'function f(a: string):\n  string\nfunction f(a: any) { return a }\nconst o = { k: 1 } / 2; m.className = "app-a"; // x/y',
      4,
    ],
    [
      "a function whose return type is a union over lines",
      "function f():\n  | A\n  | B {\n  return a;\n}\n/'/.test(s); m.className = \"app-a\"; // '",
      6,
    ],
    [
      "a function whose generic return type closes on its own line",
      "function f(): Map<\n  string,\n  number\n> {\n  return a;\n}\n/'/.test(s); m.className = \"app-a\"; // '",
      7,
    ],
    [
      "a function whose generic return type holds a comma",
      "function f(): Map<string, number> {\n  return a;\n}\n/'/.test(s); m.className = \"app-a\"; // '",
      4,
    ],
    [
      "a function whose return type nests generics",
      "function f(): Map<A, Map<B, C>> {\n  return a;\n}\n/'/.test(s); m.className = \"app-a\"; // '",
      4,
    ],
    [
      "a function whose return type is an intersection over lines",
      "function f(): A\n  & B {\n  return a;\n}\n/'/.test(s); m.className = \"app-a\"; // '",
      5,
    ],
    [
      "a function whose return type is a conditional over lines",
      "function f(): T extends U\n  ? A\n  : B {\n  return a;\n}\n/'/.test(s); m.className = \"app-a\"; // '",
      6,
    ],
    [
      "a function whose conditional return type holds a conditional in its type arguments",
      "function f(): T extends Map<K extends V ? A : B>\n  ? X\n  : Y {\n  return a;\n}\n/'/.test(s); m.className = \"app-a\"; // '",
      6,
    ],
    [
      "a function whose conditional return type prettier splits at its type arguments",
      "export function parse(\n  input: string,\n): T extends Wrapper<\n  Item extends Base ? Item : never\n>\n  ? Result<T>\n  : Empty {\n  return a;\n}\n/'/.test(s); m.className = \"app-a\"; // '",
      10,
    ],
    [
      "an overload whose conditional return type constrains an infer type",
      'function f(a: T): T extends infer U extends string ? U : never\nfunction f(a) { return a }\nconst b = a / 2; m.className = "app-a"; // x/y',
      3,
    ],
    [
      "an overload whose conditional return type constrains an infer type over lines",
      'function f(\n  a: T,\n): T extends infer U extends string\n  ? U\n  : never\nfunction f(a) {\n  return a\n}\nconst b = a / 2; m.className = "app-a"; // x/y',
      9,
    ],
    [
      "an overload whose generic return type ends its line before a function",
      "function f(a: T): Set<T>\nfunction f(a) {\n  return a\n}\n/'/.test(s); m.className = \"app-a\"; // '",
      5,
    ],
    [
      "an overload whose generic return type ends its line before an async function",
      "function f(a: T): Set<T>\nasync function f(a) {\n  return a\n}\n/'/.test(s); m.className = \"app-a\"; // '",
      5,
    ],
    [
      "an overload whose generic return type ends its line before a class",
      "function f(a: T): Set<T>\nclass A {\n  b = 1\n}\n/'/.test(s); m.className = \"app-a\"; // '",
      5,
    ],
    [
      "a function whose return type is an abstract constructor type over lines",
      "function f(): abstract\n  new (x: string) => R {\n  return a\n}\n/'/.test(s); m.className = \"app-a\"; // '",
      5,
    ],
    [
      "a function whose return type opens two type-argument lists with <<",
      "function f(): Map<<T>() => T, A> {\n  return a;\n}\n/'/.test(s); m.className = \"app-a\"; // '",
      4,
    ],
    [
      "a function expression whose type parameter's constraint opens with <<",
      'x = function <A extends Array<<T>() => T>, B>() {}\n/ 2; m.className = "app-a"; // x/y',
      2,
    ],
    [
      "an async before a line break, which ends its statement",
      "x = async\nfunction f() {}\n/'/.test(s); m.className = \"app-a\"; // '",
      3,
    ],
    [
      "an overload whose type arguments end its line before a parenthesis",
      'function f(): Foo<T>\n(x) / 2; m.className = "app-a"; // x/y',
      2,
    ],
    [
      "a function whose parameters and union return type run over lines",
      "export function f(\n  input: string,\n):\n  | A\n  | B {\n  function g() {}\n  /'/.test(s); m.className = \"app-a\"; // '\n}",
      7,
    ],
    [
      "a function expression's type parameters",
      'x = function <A, B>(a: A) {\n} / 2; m.className = "app-a"; // x/y',
      2,
    ],
    [
      "a function expression whose return type is an object type",
      'x = function (): { a: 1 } {\n  return a;\n} / 2; m.className = "app-a"; // x/y',
      3,
    ],
    [
      "a function expression whose return type is a union holding an object type",
      'x = function (): A | { a: 1 } {\n  return a;\n} / 2; m.className = "app-a"; // x/y',
      3,
    ],
    [
      "a class implementing two interfaces",
      "class A implements B, C {\n}\n/'/.test(s); m.className = \"app-a\"; // '",
      3,
    ],
    [
      "a generic class extending a generic class",
      "class A<T, U> extends B<T, U> {\n}\n/'/.test(s); m.className = \"app-a\"; // '",
      3,
    ],
    [
      "an overload whose next line starts with a bracket",
      'function f(): A\n[0] / 2; m.className = "app-a"; // x/y',
      2,
    ],
  ])("reads the write after %s", (_, text, line) => {
    expect(rules(text)).toEqual([`class ${PATH}:${String(line)}`]);
  });

  // tsc reads a signature's `(` after its type parameters, `import`'s `(`
  // and a negative literal's digits over a line break:
  // https://github.com/microsoft/TypeScript/blob/v6.0.3/src/compiler/parser.ts
  const AFTER =
    '/\'/.test(s); m.className = "app-a"; // \'\nconst b = a / 2; m.className = "app-b"; // x/y';
  it.each([
    ["a constructor type's type parameters", "function f(): new <T>\n  (value: T) => Box<T>"],
    ["a function type's type parameters", "function f(): <U extends T>\n  (x: U) => U"],
    [
      "an abstract constructor type's type parameters",
      "function f(): abstract new <T>\n  (x: T) => R",
    ],
    ["an import type's import", 'function f(): typeof import\n  ("x").y'],
    ["a negative literal type's minus", "function f(): -\n  1"],
  ])("reads both writes after a return type broken after %s", (_, head) => {
    expect(rules(`${head} {\n  return a;\n}\n${AFTER}`)).toEqual([
      `class ${PATH}:5`,
      `class ${PATH}:6`,
    ]);
  });

  it("reads a ! on the line after an operand as a prefix", () => {
    expect(rules('x = a\n!/b/.test(s); m.className = "app-a"; // x/y')).toEqual([
      `class ${PATH}:2`,
    ]);
  });

  it("reads the style write after a string a backslash and CRLF continue", () => {
    expect(rules('const s = "\\\r\n"; el.style.left = "1px";')).toEqual([`style ${PATH}:2`]);
  });

  it("reads the write after a page script's string a backslash and CRLF continue", () => {
    const page = '<script>const s = "\\\r\n"; el.className = "app-card";</script>';
    expect(checkSource("index.html", page).map((f) => `${f.rule} ${f.where}`)).toEqual([
      "class index.html:2",
    ]);
  });

  it("passes the stylesheet's classes, a computed class and a look-alike name", () => {
    const text = [
      'n.className = "cp cp-stack";',
      "n.className = `cp-${kind}`;",
      'n.classList.add(`cp-chip`, "cp-stack");',
      'o.classNames = "app-card";',
      'myclassName = "app-card";',
      'const classList = ["app-card"];',
      'if (n.className === "app-card") {}',
      'n.classList.toggle("cp-mono", kind === "path");',
    ].join("\n");
    expect(found(text)).toEqual([]);
  });

  it("finds a class after a string holding a character outside the basic plane", () => {
    expect(rules('const e = "\u{1F600} 😀";\nn.className = "app-card";')).toEqual([
      `class ${PATH}:2`,
    ]);
  });

  it("reads no comment", () => {
    expect(found('// n.className = "app-card";\n/* el("p", { style: x }) */ const a = 1;')).toEqual(
      [],
    );
  });

  it("passes the language-<tag> class that marks code's language, and reports another prefix", () => {
    const text = [
      'const a = `<code class="language-go">`;',
      'n.className = "language-c++ language-objective-c";',
      'const b = `<code class="lang-go">`;',
      'n.className = "language-";',
    ].join("\n");
    expect(rules(text)).toEqual([`class ${PATH}:3`, `class ${PATH}:4`]);
  });
});

// A source is read after Node's type stripper blanks its types, so a write's
// line is tsc's whatever the type holds:
// https://nodejs.org/api/module.html#modulestriptypescripttypescode-options
describe("checkSource, TypeScript read through Node's type stripper", () => {
  const D = 'x = a / 2; m.className = "app-a"; // x/y';
  const R = "/'/.test(s); m.className = \"app-a\"; // '";
  it.each([
    ["a return type naming Foo.import", `function f(): Foo.import\n("x")\n${R}`, []],
    ["a return type naming Foo.keyof", `function f(): Foo.keyof\n("x")\n${R}`, []],
    ["type parameters closing with >=", `function f<T extends A<B>=C>() {}\n${D}`, [2]],
    ["type parameters closing with >>=", `function f<T extends A<B<C>>=D>() {}\n${D}`, [2]],
    [
      "type parameters closing with >= before a body",
      `function f<T extends A<B>=C>(x: T) {\n  return x;\n}\n${D}`,
      [4],
    ],
    ["a class's type parameters closing with >=", `class K<T extends A<B>=C> {}\n${D}`, [2]],
    [
      "a function expression's type parameters closing with >=",
      'x = function <T extends A<B>=C>() {}\n/ 2; m.className = "app-a"; // x/y',
      [2],
    ],
    [
      "type parameters closing with >= before a regex",
      `function f<T extends A<B>=C>() {}\n${R}`,
      [2],
    ],
    [
      "an overload's type parameters closing with >=",
      `function f<T extends A<B>=C>(): T\nfunction f() {}\n${D}`,
      [3],
    ],
    [
      "a signature's type parameters closing with >= in a return type",
      `function f(): <T extends A<B>=C>() => T {\n  return a;\n}\n${D}`,
      [4],
    ],
    [
      "a type named is with type arguments",
      'function f(): is<T>\n(x) / 2; m.className = "app-a"; // x/y',
      [2],
    ],
    [
      "a declared function returning is with type arguments",
      'declare function f(): is<T>\n(x) / 2; m.className = "app-a"; // x/y',
      [2],
    ],
    [
      "a predicate whose type is a signature over lines",
      'function f(x): x is <T>\n  (v: T) => T\nconst b = a / 2; m.className = "app-a"; // x/y',
      [3],
    ],
    ["a type named is", 'function f(): is\n(x) / 2; m.className = "app-a"; // x/y', [2]],
    [
      "a leading byte order mark",
      '\ufeffconst a: number = 1;\nconst t = `<p\nclass="app-a">`;',
      [3],
    ],
  ])("reads the writes after %s", (_, text, lines) => {
    expect(rules(text)).toEqual(lines.map((l) => `class ${PATH}:${String(l)}`));
  });

  const refuses = (line: number, reason: string) => [
    ["syntax", `${PATH}:${String(line)}`, `TypeScript's type stripper refuses it: ${reason}`],
  ];
  it.each([
    [
      "an arrow whose return type closes with >= before a regex statement",
      "const f = (x): A<B>=> {\n  return x;\n}\n/''/.test(s); m.className = \"app-a\"; // '",
      refuses(4, "Expression expected"),
    ],
    [
      "an enum",
      'const a = 1;\nenum E {\n  A,\n}\nm.className = "app-a";',
      refuses(2, "TypeScript enum is not supported in strip-only mode"),
    ],
    [
      "a namespace",
      'const a = 1;\nnamespace N {\n  export const b = 1;\n}\nm.className = "app-a";',
      refuses(2, "TypeScript namespace declaration is not supported in strip-only mode"),
    ],
    [
      "a parameter property",
      'class K {\n  constructor(private a: string) {}\n}\nm.className = "app-a";',
      refuses(2, "TypeScript parameter property is not supported in strip-only mode"),
    ],
    [
      "an angle-bracket assertion",
      'const a = 1;\nconst b = <T>c;\nm.className = "app-a";',
      refuses(
        2,
        "The angle-bracket syntax for type assertions, `<T>expr`, is not supported in type strip mode. Instead, use the 'as' syntax: `expr as T`.",
      ),
    ],
    [
      "a syntax error",
      'const a = 1;\nconst = ;\nm.className = "app-a";',
      refuses(2, "Unexpected token `=`. Expected yield, an identifier, [ or {"),
    ],
    [
      "an assertion's is on the line after its name",
      `function f(x: unknown): asserts x\n  is T {\n  return a;\n}\n/'/.test(s); m.className = "app-a"; // '`,
      refuses(2, "Expected ';', '}' or <eof>"),
    ],
    [
      "an overload whose next line starts with a type assertion",
      'function f(): A\n<B>x / 2; m.className = "app-a"; // x/y',
      refuses(
        2,
        "The angle-bracket syntax for type assertions, `<T>expr`, is not supported in type strip mode. Instead, use the 'as' syntax: `expr as T`.",
      ),
    ],
    [
      "a regex after a function declaration's head",
      "function f() /'/; m.className = \"app-a\"; // '",
      refuses(1, "Expected '{', got '/'"),
    ],
    [
      "a regex after a class's heritage list",
      "x = class extends B /'/; m.className = \"app-a\"; // '",
      refuses(1, "Expression expected"),
    ],
    [
      "a regex a line break ends",
      'x = /a\\\nm.className = "app-a";',
      refuses(1, "Unterminated regexp literal"),
    ],
    [
      "a JavaScript arrow function followed by a regex statement on the next line",
      "const f = (x) => {\n  return x;\n}\n/'/.test(s);",
      refuses(4, "Expected a semicolon"),
    ],
  ])("reports %s as the one finding of its source", (_, text, want) => {
    expect(found(text)).toEqual(want);
  });

  const ENUM = "TypeScript enum is not supported in strip-only mode";
  it.each([
    ["an LS", "const a = 1;\u2028enum E { A }", 2],
    ["a PS", "const a = 1;\u2029enum E { A }", 2],
    ["an LS in a string on an earlier line", 'const a = "x\u2028y";\nenum E { A }', 3],
    ["an LS in a string on its line", 'const a = "x\u2028y"; enum E { A }', 2],
    ["an LS in a template on its line", "const t = `x\u2028y`; enum E { A }", 2],
    ["an LS ending a line comment", "// a\u2028enum E { A }", 2],
    ["an LS in a block comment", "/* a\u2028b */ enum E { A }", 2],
    ["an LS and a PS", "a;\u2028b;\u2029enum E { A }", 3],
    ["a CR, then an LS", "const a = 1;\rconst b = 2;\u2028enum E { A }", 3],
    ["an LS before a refusal over several lines", "const a = 1;\u2028enum E {\n  A,\n}", 2],
    ["an LS after the refusal on its line", "enum E { A }\u2028const a = 1;", 1],
    ["tabs before the refusal and an LS after it", `${"\t".repeat(8)}enum E { A }\u2028x;`, 1],
    ["combining marks before an LS", 'const s = "e\u0301\u0301\u0301\u0301";\u2028enum E { A }', 2],
  ])("puts a refusal after %s on the line the source's own line ends give", (_, text, line) => {
    expect(found(text)).toEqual(refuses(line, ENUM));
  });

  // ECMAScript ends a regex at an LS; the stripper reads one inside it.
  it("counts no LS the stripper reads inside a regex", () => {
    expect(found("x = /a\u2028/; enum E { A }")).toEqual(refuses(1, ENUM));
  });

  it.each([
    ["no process", undefined],
    ["a node:module with no stripTypeScriptTypes", { getBuiltinModule: () => ({}) }],
  ])("throws on a TypeScript source in a runtime with %s, and still reads a page", (_, proc) => {
    vi.stubGlobal("process", proc);
    let thrown: unknown;
    try {
      checkSource(PATH, "const a = 1;");
    } catch (e) {
      thrown = e;
    }
    const page = spelled(HTML, '<p class="app-a">');
    vi.unstubAllGlobals();
    expect(thrown).toBeInstanceOf(TypeError);
    expect(String(thrown)).toContain("Node 22.13 or later on the 22 line, or 23.2 or later");
    expect(page).toEqual([`class ${HTML}:1`]);
  });

  const stripper = (thrown: unknown) => ({
    getBuiltinModule: () => ({
      stripTypeScriptTypes: () => {
        throw thrown;
      },
    }),
    emitWarning: () => undefined,
  });
  it("names only the path when the stripper's refusal names no line", () => {
    const e = Object.assign(new SyntaxError("Unexpected eof"), {
      code: "ERR_INVALID_TYPESCRIPT_SYNTAX",
      stack: "SyntaxError [ERR_INVALID_TYPESCRIPT_SYNTAX]: Unexpected eof",
    });
    vi.stubGlobal("process", stripper(e));
    const out = found("const a = 1;");
    vi.unstubAllGlobals();
    expect(out).toEqual([
      ["syntax", PATH, "TypeScript's type stripper refuses it: Unexpected eof"],
    ]);
  });

  it("throws what the stripper throws for anything but a refusal", () => {
    const e = new RangeError("out of memory");
    vi.stubGlobal("process", stripper(e));
    let thrown: unknown;
    try {
      checkSource(PATH, "const a = 1;");
    } catch (x) {
      thrown = x;
    }
    vi.unstubAllGlobals();
    expect(thrown).toBe(e);
  });

  it.each([
    ["a source it strips", "const a: number = 1;"],
    ["a source it refuses", "enum E {\n  A,\n}"],
  ])("gives back process.emitWarning after %s", (_, text) => {
    const emit = process.emitWarning;
    checkSource(PATH, text);
    expect(process.emitWarning).toBe(emit);
  });

  // A fresh process, since Node warns once per process whoever calls first.
  it("raises no ExperimentalWarning for the stripper and lets other warnings through", () => {
    const hook = [
      'import { registerHooks } from "node:module";',
      "registerHooks({ resolve(s, c, next) { try { return next(s, c); } catch (e) {",
      '  if (s.startsWith(".") && s.endsWith(".js")) return next(`${s.slice(0, -3)}.ts`, c);',
      "  throw e; } } });",
    ].join("\n");
    const script = [
      "const seen = [];",
      'process.on("warning", (w) => seen.push(`${w.name}: ${w.message}`));',
      `const { checkSource } = await import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, "testing.ts")).href)});`,
      'checkSource("a.ts", "const a: number = 1;");',
      'process.emitWarning("after", "ExperimentalWarning");',
      "setImmediate(() => console.log(JSON.stringify(seen)));",
    ].join("\n");
    const out = execFileSync(
      process.execPath,
      [
        "--import",
        `data:text/javascript,${encodeURIComponent(hook)}`,
        "--input-type=module",
        "-e",
        script,
      ],
      { encoding: "utf8" },
    );
    const seen = JSON.parse(out) as string[];
    expect(seen.filter((w) => w.includes("stripTypeScriptTypes"))).toEqual([]);
    expect(seen).toContain("ExperimentalWarning: after");
  }, 30_000);
});

describe("checkSource, styles", () => {
  const forms: [string, string][] = [
    ["a style= in a template", 'const t = `<div style="color: red">${x}</div>`;'],
    ["an unquoted style= in a template", "const t = `<div style=${css}>${x}</div>`;"],
    ["a style: key in el()", 'el("div", { style: x, class: "cp-stack" });'],
    ["a cssText assignment", 'n.style.cssText = "color: red";'],
    ["setAttribute style", 'n.setAttribute("style", "color: red");'],
    ["setAttribute with a capitalised style", 'n.setAttribute("Style", "color: red");'],
    ["a style assignment", "n.style = s;"],
    ["a style append", 'n.style += "color: red";'],
    ["a cssText index", 'n.style["cssText"] = "color: red";'],
    ["a constructed sheet", "const s = new CSSStyleSheet();"],
    ["a constructed sheet through globalThis", "const s = new globalThis.CSSStyleSheet();"],
    ["insertRule", 'sheet.insertRule(".a { color: red }");'],
    ["a style element", 'document.createElement("style");'],
    ["a style element in markup", "const t = `<style>p { color: red }</style>`;"],
    ["a standard property write", 'n.style.color = "red";'],
    ["a standard setProperty", 'n.style.setProperty("color", "red");'],
    ["an optional setProperty", 'n.style?.setProperty("color", "red");'],
    ["attributeStyleMap.set", 'n.attributeStyleMap.set("color", "red");'],
    ["attributeStyleMap.append", 'n.attributeStyleMap.append("background-image", v);'],
    ["a custom property outside the list", 'n.style.setProperty("--app-x", "1");'],
    ["Object.assign onto a style", 'Object.assign(n.style, { color: "red" });'],
  ];
  it.each(forms)("reports %s", (_, text) => {
    expect(rules(text)).toEqual([`style ${PATH}:1`]);
  });

  it("passes a custom property ui's docs give an app to set", () => {
    const text = [
      'track.style.setProperty("--cp-track-at", "40%");',
      'track.style?.setProperty("--cp-track-at", "40%");',
      'track.attributeStyleMap.set("--cp-track-at", "40%");',
    ].join("\n");
    expect(found(text)).toEqual([]);
  });

  it("passes a style option, a read and a look-alike name", () => {
    const text = [
      'new Intl.NumberFormat(l, { style: "unit", unit: "byte" });',
      'new Intl.RelativeTimeFormat(l, { style: "narrow" });',
      "const a = s.style.overflowAnchor;",
      'if (r.style === "unit") {}',
      'n.dataset.style = "x";',
      "n.styleSheet = x;",
      'const v = n.style.getPropertyValue("color");',
    ].join("\n");
    expect(found(text)).toEqual([]);
  });
});

describe("checkSource on a page", () => {
  it("reports a class outside the stylesheet in the app's HTML shell", () => {
    const page = [
      "<!doctype html>",
      '<html class="cp" lang="en">',
      '<body><main class="cp-stack app-layout">Don\'t wait</main></body>',
      "</html>",
    ].join("\n");
    expect(checkSource("index.html", page).map((f) => `${f.rule} ${f.where}`)).toEqual([
      "class index.html:3",
    ]);
  });

  it("reports a style in the page, and reads no HTML comment", () => {
    const page = [
      '<!-- <p class="app-old" style="color: red"> -->',
      "<style>p { color: red }</style>",
      "<p style=color:red class=app-card>",
    ].join("\n");
    expect(checkSource("index.html", page).map((f) => `${f.rule} ${f.where}`)).toEqual([
      "style index.html:2",
      "style index.html:3",
      "class index.html:3",
    ]);
  });

  it("scans an inline script as a source, on the page's lines", () => {
    const page = [
      "<!doctype html>",
      '<script type="module">',
      "  el.style.cssText = s;",
      '  el.className = "app-card";',
      "  const t = '<p class=\"app-row\">';",
      "</script>",
      '<script src="./app.js"></script>',
    ].join("\n");
    expect(checkSource("index.html", page).map((f) => [f.rule, f.where, f.detail])).toEqual([
      ["style", "index.html:3", "a cssText write"],
      ["class", "index.html:4", 'class "app-card" is not in the stylesheet'],
      ["class", "index.html:5", 'class "app-row" is not in the stylesheet'],
    ]);
  });

  // HTML reads CRLF and a lone CR as one LF, and no other line end:
  // https://html.spec.whatwg.org/multipage/parsing.html#preprocessing-the-input-stream
  it.each([
    ["CRLF", "\r\n", 2],
    ["a lone CR", "\r", 2],
    ["LS", "\u2028", 1],
  ])("counts the page's lines at %s, its script's too", (_, end, line) => {
    const at = `index.html:${String(line)}`;
    expect(
      checkSource("index.html", `<p>${end}<p class=app-card>`).map((f) => `${f.rule} ${f.where}`),
    ).toEqual([`class ${at}`]);
    expect(
      checkSource("index.html", `<script>${end}el.className = "app-card";</script>`).map(
        (f) => `${f.rule} ${f.where}`,
      ),
    ).toEqual([`class ${at}`]);
  });
});

describe("checkSource, icons", () => {
  const forms: [string, string][] = [
    [
      "a data-cp-icon= in a template",
      'const t = `<span class="cp-icon" data-cp-icon="app-star">`;',
    ],
    ["an unquoted data-cp-icon= in a string", "const t = '<span data-cp-icon=app-star>';"],
    ["setAttribute data-cp-icon", 'n.setAttribute("data-cp-icon", "app-star");'],
    ["a data-cp-icon key in el()", 'el("span", { "data-cp-icon": "app-star" });'],
    ["a dataset write", 'n.dataset.cpIcon = "app-star";'],
    ["an icon() call", 'row.append(icon("app-star"));'],
    ["an icons.icon() call", 'row.append(icons.icon("app-star", "lg"));'],
  ];
  it.each(forms)("reports a glyph outside the package's in %s", (_, text) => {
    expect(found(text)).toEqual([
      ["icon", `${PATH}:1`, 'glyph "app-star" is not one of ui\'s icons'],
    ]);
  });

  it("passes a shipped glyph, a computed one and a look-alike call", () => {
    const text = [
      'const t = `<span class="cp-icon" data-cp-icon="zap">`;',
      'const u = `<span data-cp-icon="${name}">`;',
      'n.setAttribute("data-cp-icon", name);',
      'row.append(icon("refresh-cw"), icons.icon(name));',
      'favicon("app-star");',
      'n.dataset.cpIconSize = "lg";',
    ].join("\n");
    expect(found(text)).toEqual([]);
  });

  it("reports a glyph outside the package's in the app's page", () => {
    const page = '<span class="cp-icon" data-cp-icon="app-star" aria-hidden="true"></span>';
    expect(checkSource("index.html", page).map((f) => `${f.rule} ${f.where}`)).toEqual([
      "icon index.html:1",
    ]);
  });
});

describe("checkSource, other windows", () => {
  const forms: [string, string][] = [
    ["window.parent", "window.parent.postMessage(m, origin);"],
    ["self.top", "if (self.top !== self) {}"],
    ["globalThis.opener", "const o = globalThis.opener;"],
    ["window.frameElement", "const f = window.frameElement;"],
    ["an optional window?.opener", "window?.opener?.focus();"],
    ["a bare frameElement", "const f = frameElement;"],
    ["window.open", 'window.open("/help", "_blank");'],
    ["document.open", 'document.open("/help", "_blank", "");'],
  ];
  it.each(forms)("reports %s", (_, text) => {
    expect(rules(text)).toEqual([`window ${PATH}:1`]);
  });

  it("passes a bare top, parent or open, a member of another object and a look-alike name", () => {
    const text = [
      "const top = rect.top;",
      "walk(parent);",
      "open(dialog);",
      "dialog.open = true;",
      "node.parentElement?.remove();",
      "const w = window.innerWidth + window.topBar;",
      "myframeElement.focus();",
      "const s = 'window.open(x)';",
      "// window.parent",
    ].join("\n");
    expect(found(text)).toEqual([]);
  });
});

// Each row: what it spells, the file, its text, and the `rule path:line` findings.
type Row = [string, string, string, string[]];
const spelled = (file: string, text: string) =>
  checkSource(file, text).map((f) => `${f.rule} ${f.where}`);
const HTML = "index.html";

describe("checkSource, class spellings", () => {
  const rows: Row[] = [
    ["an upper-case CLASS= on a page", HTML, '<p CLASS="app-card">', ["class index.html:1"]],
    [
      "a mixed-case Class= in a template",
      PATH,
      "const t = `<p Class=app-card>`;",
      [`class ${PATH}:1`],
    ],
    ["a className index", PATH, 'n["className"] = "app-card";', [`class ${PATH}:1`]],
    ["a classList index", PATH, 'n["classList"].add("app-card");', [`class ${PATH}:1`]],
    ["a classList method index", PATH, 'n.classList["add"]("app-card");', [`class ${PATH}:1`]],
    [
      "a ?: branch of className",
      PATH,
      'n.className = on ? "cp-stack" : "app-card";',
      [`class ${PATH}:1`],
    ],
    ["a ?? branch of className", PATH, 'n.className = name ?? "app-card";', [`class ${PATH}:1`]],
    ["a || branch of className", PATH, 'n.className = name || "app-card";', [`class ${PATH}:1`]],
    [
      "a ?: branch in classList.add",
      PATH,
      'n.classList.add(on ? "app-card" : "cp-stack");',
      [`class ${PATH}:1`],
    ],
    [
      "a ?: branch in setAttribute",
      PATH,
      'n.setAttribute("class", on ? "app-card" : "");',
      [`class ${PATH}:1`],
    ],
    [
      "a ?: branch in an el() key",
      PATH,
      'el("p", { class: on ? "cp-stack" : "app-card" });',
      [`class ${PATH}:1`],
    ],
    [
      "a ?: branch in a template's class",
      PATH,
      'const t = `<p class="${on ? "app-card" : "cp-stack"}">`;',
      [`class ${PATH}:1`],
    ],
    [
      "setAttributeNS class",
      PATH,
      'n.setAttributeNS(null, "class", "app-card");',
      [`class ${PATH}:1`],
    ],
    [
      "a className after a postfix ++ and a division",
      PATH,
      'a++ / 2; n.className = "app-x";',
      [`class ${PATH}:1`],
    ],
    [
      "a className after a postfix -- and a division",
      PATH,
      'a-- / 2; n.className = "app-x";',
      [`class ${PATH}:1`],
    ],
    [
      "markup in a text/html script",
      HTML,
      '<script type="text/html"><p class="app-card"></p></script>',
      ["class index.html:1"],
    ],
    [
      "a classic script",
      HTML,
      '<script type="text/javascript">n.className = "app-card";</script>',
      ["class index.html:1"],
    ],
    [
      "an on* attribute's script",
      HTML,
      "<button onclick=\"this.className='app-x'\">",
      ["class index.html:1"],
    ],
    [
      "a code language class on a div in a page",
      HTML,
      '<div class="language-go">',
      ["class index.html:1"],
    ],
    [
      "a code language class on a div in a template",
      PATH,
      'const t = `<div class="language-go">`;',
      [`class ${PATH}:1`],
    ],
    ["a concatenated class, left unread", PATH, 'n.className = "cp-" + kind;', []],
    ["two system branches", PATH, 'n.className = on ? "cp-stack" : "cp-cluster";', []],
    ["a code language class on code", HTML, '<pre><code class="language-go">x</code></pre>', []],
    ["class= inside another attribute's value", HTML, '<p title="class=app-x">', []],
    [
      "class= inside a template's attribute value",
      PATH,
      "const t = `<p title='a class=app-x'>`;",
      [],
    ],
    ["a src script's body", HTML, '<script src="./a.js">n.className = "app-card";</script>', []],
    [
      "a JSON script",
      HTML,
      '<script type="application/json">{"a": "<p class=\\"app-card\\">"}</script>',
      [],
    ],
    [
      "an import map",
      HTML,
      '<script type="importmap">{"imports": {"<p class=app-x>": "./a.js"}}</script>',
      [],
    ],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, style spellings", () => {
  const rows: Row[] = [
    ["an upper-case STYLE= on a page", HTML, '<p STYLE="color: red">', ["style index.html:1"]],
    [
      "a mixed-case Style= in a template",
      PATH,
      'const t = `<p Style="color: red">`;',
      [`style ${PATH}:1`],
    ],
    ["a style index assignment", PATH, 'el["style"] = s;', [`style ${PATH}:1`]],
    [
      "a cssText index through a style index",
      PATH,
      'n["style"]["cssText"] = s;',
      [`style ${PATH}:1`],
    ],
    [
      "a setProperty through a style index",
      PATH,
      'n["style"].setProperty("color", "red");',
      [`style ${PATH}:1`],
    ],
    ["a setProperty index", PATH, 'n.style["setProperty"]("color", "red");', [`style ${PATH}:1`]],
    ["a standard property index", PATH, 'n["style"]["color"] = "red";', [`style ${PATH}:1`]],
    [
      "setAttributeNS style",
      PATH,
      'n.setAttributeNS(null, "style", "color: red");',
      [`style ${PATH}:1`],
    ],
    [
      "a ?: branch of setAttribute's name",
      PATH,
      'n.setAttribute(on ? "style" : "title", v);',
      [`style ${PATH}:1`],
    ],
    ["addRule", PATH, 'sheet.addRule(".a", "color: red");', [`style ${PATH}:1`]],
    ["an addRule index", PATH, 'sheet["addRule"](".a", "color: red");', [`style ${PATH}:1`]],
    ["an insertRule index", PATH, 'sheet["insertRule"](".a { color: red }");', [`style ${PATH}:1`]],
    [
      "a ?: branch outside the list",
      PATH,
      'n.style.setProperty(on ? "--cp-track-at" : "color", v);',
      [`style ${PATH}:1`],
    ],
    [
      "an on* attribute's script",
      HTML,
      "<button onclick=\"this.style.cssText='color: red'\">",
      ["style index.html:1"],
    ],
    [
      "a style element in a text/html script",
      HTML,
      '<script type="text/html"><style>p {}</style></script>',
      ["style index.html:1"],
    ],
    [
      "two listed branches",
      PATH,
      'n.style.setProperty(on ? "--cp-track-at" : "--cp-sticky-top", v);',
      [],
    ],
    ["a ?? branch that is listed", PATH, 'n.style.setProperty(name ?? "--cp-list-h", v);', []],
    ["style= inside another attribute's value", HTML, '<p title="style=color:red">', []],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, icon spellings", () => {
  const rows: Row[] = [
    [
      "an upper-case DATA-CP-ICON= on a page",
      HTML,
      '<span DATA-CP-ICON="app-star">',
      ["icon index.html:1"],
    ],
    [
      "a mixed-case Data-Cp-Icon= in a template",
      PATH,
      'const t = `<span Data-Cp-Icon="app-star">`;',
      [`icon ${PATH}:1`],
    ],
    ["a dataset index", PATH, 'n["dataset"].cpIcon = "app-star";', [`icon ${PATH}:1`]],
    [
      "a ?: branch in icon()",
      PATH,
      'row.append(icon(on ? "zap" : "app-star"));',
      [`icon ${PATH}:1`],
    ],
    [
      "a ?? branch in setAttribute",
      PATH,
      'n.setAttribute("data-cp-icon", name ?? "app-star");',
      [`icon ${PATH}:1`],
    ],
    [
      "a || branch of a dataset write",
      PATH,
      'n.dataset.cpIcon = name || "app-star";',
      [`icon ${PATH}:1`],
    ],
    [
      "a ?: branch in a template's data-cp-icon",
      PATH,
      'const t = `<span data-cp-icon="${on ? "zap" : "app-star"}">`;',
      [`icon ${PATH}:1`],
    ],
    [
      "setAttributeNS data-cp-icon",
      PATH,
      'n.setAttributeNS(null, "data-cp-icon", "app-star");',
      [`icon ${PATH}:1`],
    ],
    ["two shipped branches", PATH, 'row.append(icon(on ? "zap" : "refresh-cw"));', []],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, other-window spellings", () => {
  const rows: Row[] = [
    ["a window index", PATH, 'window["parent"].postMessage(m, o);', [`window ${PATH}:1`]],
    ["a globalThis index", PATH, 'globalThis["top"].focus();', [`window ${PATH}:1`]],
    ["a document open index", PATH, 'document["open"](u, "n", "");', [`window ${PATH}:1`]],
    ["a window open index", PATH, 'window["open"]("/help");', [`window ${PATH}:1`]],
    ["window.window", PATH, "window.window.parent.focus();", [`window ${PATH}:1`]],
    ["self.globalThis", PATH, "self.globalThis.top.focus();", [`window ${PATH}:1`]],
    ["document.defaultView", PATH, "document.defaultView.opener.focus();", [`window ${PATH}:1`]],
    ["window.document.open", PATH, 'window.document.open(u, "n", "");', [`window ${PATH}:1`]],
    ["a destructured parent", PATH, "const { parent } = window;", [`window ${PATH}:1`]],
    [
      "a renamed destructured opener",
      PATH,
      "const { opener: o } = globalThis;",
      [`window ${PATH}:1`],
    ],
    ["an alias of window", PATH, "const w = window;\nw.parent.focus();", [`window ${PATH}:2`]],
    [
      "an alias of document.defaultView",
      PATH,
      "const v = document.defaultView;\nv.top.focus();",
      [`window ${PATH}:2`],
    ],
    [
      "an on* attribute's script",
      HTML,
      '<button onclick="window.parent.x()">',
      ["window index.html:1"],
    ],
    ["a destructured width", PATH, "const { innerWidth } = window;", []],
    ["an alias's own member", PATH, "const w = window;\nconst h = w.innerHeight;", []],
    ["a dialog's open index", PATH, 'dialog["open"] = true;', []],
    ["another object's window", PATH, "frame.window.parent.focus();", []],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

const A = "src/a.ts";

describe("checkSource, values through names", () => {
  const rows: Row[] = [
    [
      "a const in classList.toggle",
      A,
      'const ACTIVE = "app-active";\nel.classList.toggle(ACTIVE, on);',
      ["class src/a.ts:2"],
    ],
    [
      "a const in a className write",
      A,
      'const ACTIVE = "app-active";\nel.className = ACTIVE;',
      ["class src/a.ts:2"],
    ],
    [
      "a const cast as const",
      A,
      'const ACTIVE = "app-active" as const;\nel.className = ACTIVE;',
      ["class src/a.ts:2"],
    ],
    ["a const in icon()", A, 'const G = "app-star";\nrow.append(icon(G));', ["icon src/a.ts:2"]],
    [
      "a const in setAttribute's value",
      A,
      'const G = "app-star";\nn.setAttribute("data-cp-icon", G);',
      ["icon src/a.ts:2"],
    ],
    [
      "a const in an el() key",
      A,
      'const CARD = "app-card";\nel("p", { class: CARD });',
      ["class src/a.ts:2"],
    ],
    [
      "a const in a template's class",
      A,
      'const CARD = "app-card";\nconst t = `<p class="${CARD}">`;',
      ["class src/a.ts:2"],
    ],
    [
      "a for-of over a const array",
      A,
      'const KINDS = ["app-a", "cp-stack"] as const;\nfor (const k of KINDS) n.classList.add(k);',
      ["class src/a.ts:2"],
    ],
    [
      "a const another const holds",
      A,
      'const BASE = "app-card";\nconst CARD = BASE;\nn.className = CARD;',
      ["class src/a.ts:3"],
    ],
    [
      "class names held in module consts, as a chat's tool group writes them",
      A,
      [
        'const CLS_COLLAPSED = "tool-group-collapsed";',
        'const CLS_BARE = "tool-group-bare";',
        "function refresh(group: HTMLElement, bare: boolean): void {",
        "  group.classList.toggle(CLS_BARE, bare);",
        "}",
        "function markAutoCollapsed(group: HTMLElement): void {",
        "  group.classList.add(CLS_COLLAPSED);",
        "}",
      ].join("\n"),
      ["class src/a.ts:4", "class src/a.ts:7"],
    ],
    ["a const holding a system class", A, 'const C = "cp-stack";\nn.className = C;', []],
    ["a const no literal holds", A, "const C = pick();\nn.className = C;", []],
    [
      "an inner const that shadows an outer one",
      A,
      'const C = "app-a";\nfunction f() {\n  const C = "cp-stack";\n  n.className = C;\n}',
      [],
    ],
    [
      "a const passed to a class's heritage call, written in its body",
      A,
      'const c = "app-a";\nclass K extends f(c) {\n  m(el) {\n    el.className = c;\n  }\n}',
      ["class src/a.ts:4"],
    ],
    [
      "an arrow's parameter in a class's heritage call",
      A,
      'const c = "app-a";\nclass K extends f((c) => {\n  n.className = c;\n  return B;\n}) {}',
      [],
    ],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, aliases of the window", () => {
  const rows: Row[] = [
    ["an as cast", A, "const w = window as Window;\nw.top.focus();", ["window src/a.ts:2"]],
    [
      "a satisfies check",
      A,
      "const w = window satisfies Window;\nw.parent.focus();",
      ["window src/a.ts:2"],
    ],
    ["a non-null assertion", A, "const w = window!;\nw.opener?.focus();", ["window src/a.ts:2"]],
    ["parentheses", A, "const w = (window);\nw.parent.focus();", ["window src/a.ts:2"]],
    ["a ?? branch", A, "const w = frame ?? window;\nw.top.focus();", ["window src/a.ts:2"]],
    ["a || branch", A, "const w = frame || window;\nw.top.focus();", ["window src/a.ts:2"]],
    ["a later assignment", A, "let w;\nw = window;\nw.parent.focus();", ["window src/a.ts:3"]],
    [
      "a cast of document",
      A,
      'const d = document as Document;\nd.open(u, "n", "");',
      ["window src/a.ts:2"],
    ],
    ["an alias of window.open", A, "const o = window.open;\no(url);", ["window src/a.ts:2"]],
    ["window.open.call", A, "window.open.call(window, url);", ["window src/a.ts:1"]],
    ["window.open.apply", A, "window.open.apply(window, [url]);", ["window src/a.ts:1"]],
    ["window.open.bind, called", A, "window.open.bind(window)(url);", ["window src/a.ts:1"]],
    [
      "an alias of a bound window.open",
      A,
      "const o = window.open.bind(window);\no(url);",
      ["window src/a.ts:2"],
    ],
    ["document.open.call", A, 'document.open.call(document, u, "n", "");', ["window src/a.ts:1"]],
    ["a test for open that calls nothing", A, "if (window.open) {}", []],
    ["an assignment to window.open", A, "window.open = f;", []],
    ["a cast alias's own member", A, "const w = window as Window;\nconst h = w.innerHeight;", []],
    ["a local named self", A, "const self = this;\nconst t = self.top;", []],
    ["a parameter named window", A, "function f(window: Frame) {\n  window.parent.focus();\n}", []],
    ["a type member named frameElement", A, "type T = { a: 1; frameElement?: Element };", []],
    ["an object key named frameElement", A, "const o = { frameElement: 1 };", []],
    ["a shorthand frameElement", A, "const o = { frameElement };", ["window src/a.ts:1"]],
    [
      "a typed field named frameElement",
      A,
      "class K {\n  frameElement: Element | null = null;\n}",
      [],
    ],
    ["an untyped field named frameElement", A, "class K {\n  frameElement = null;\n}", []],
    ["a private optional field", A, "class K {\n  private frameElement?: Element;\n}", []],
    ["a method named frameElement", A, "class K {\n  frameElement(): void {}\n}", []],
    [
      "a getter named frameElement",
      A,
      "class K {\n  get frameElement() {\n    return 1;\n  }\n}",
      [],
    ],
    ["an object method named frameElement", A, "const o = {\n  frameElement() {},\n};", []],
    ["fields ended by line breaks", A, "class K {\n  x = 1\n  frameElement = null\n  y\n}", []],
    ["a field with no value before another", A, "class K {\n  x\n  frameElement\n}", []],
    ["a field after a method", A, "class K {\n  f() {}\n  frameElement = 1;\n}", []],
    ["a static field", A, "class K {\n  static frameElement = 1;\n}", []],
    ["an async method", A, "class K {\n  async frameElement() {}\n}", []],
    ["a generator method", A, "class K {\n  *frameElement() {}\n}", []],
    ["a setter", A, "class K {\n  set frameElement(v) {}\n}", []],
    ["an accessor field", A, "class K {\n  accessor frameElement = 1;\n}", []],
    ["a class expression's field", A, "const K = class {\n  frameElement = 1;\n};", []],
    [
      "a field of a class whose heritage calls with an object",
      A,
      "class K extends mix({ a: 1 }) {\n  frameElement = 1;\n}",
      [],
    ],
    [
      "a field after a method named static",
      A,
      "class K {\n  static() {}\n  frameElement = 1;\n}",
      [],
    ],
    ["an object getter", A, "const o = {\n  get frameElement() {\n    return 1;\n  },\n};", []],
    ["an async object method", A, "const o = {\n  async frameElement() {},\n};", []],
    ["a generator object method", A, "const o = {\n  *frameElement() {},\n};", []],
    ["an object method after a key", A, "const o = {\n  a: 1,\n  frameElement() {},\n};", []],
    ["a field's value", A, "class K {\n  x = frameElement;\n}", ["window src/a.ts:2"]],
    [
      "a field's value after a line break",
      A,
      "class K {\n  x =\n    frameElement;\n}",
      ["window src/a.ts:3"],
    ],
    [
      "a static block",
      A,
      "class K {\n  static {\n    frameElement;\n  }\n}",
      ["window src/a.ts:3"],
    ],
    [
      "a method's body",
      A,
      "class K {\n  f() {\n    return frameElement;\n  }\n}",
      ["window src/a.ts:3"],
    ],
    ["a computed member name", A, "class K {\n  [frameElement] = 1;\n}", ["window src/a.ts:2"]],
    ["a field named get", A, "class K {\n  get = frameElement;\n}", ["window src/a.ts:2"]],
    ["a call's argument", A, "f(a, frameElement());", ["window src/a.ts:1"]],
    ["a call in a block", A, "{\n  frameElement();\n}", ["window src/a.ts:2"]],
    ["an object value", A, "const o = {\n  a: frameElement,\n};", ["window src/a.ts:2"]],
    [
      "a heritage call's argument",
      A,
      "class K extends f(frameElement) {\n  m() {}\n}",
      ["window src/a.ts:1"],
    ],
    [
      "a parenthesized heritage",
      A,
      "class K extends (frameElement) {\n  m() {}\n}",
      ["window src/a.ts:1"],
    ],
    [
      "an inner name that shadows an alias",
      A,
      "const w = window;\n{\n  const w = frame;\n  w.parent.focus();\n}",
      [],
    ],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, style declarations through names", () => {
  const rows: Row[] = [
    [
      "a property through an alias",
      A,
      'const s = el.style;\ns.left = "0px";',
      ["style src/a.ts:2"],
    ],
    [
      "setProperty through an alias",
      A,
      'const s = el.style;\ns.setProperty("color", v);',
      ["style src/a.ts:2"],
    ],
    ["cssText through an alias", A, "const s = el.style;\ns.cssText = v;", ["style src/a.ts:2"]],
    [
      "a destructured style",
      A,
      'const { style } = el;\nstyle.color = "red";',
      ["style src/a.ts:2"],
    ],
    [
      "a renamed destructured style",
      A,
      'const { style: s } = el;\ns.color = "red";',
      ["style src/a.ts:2"],
    ],
    [
      "an alias of a cast element's style",
      A,
      'const s = (el as HTMLElement).style;\ns.top = "0";',
      ["style src/a.ts:2"],
    ],
    [
      "a destructured classList",
      A,
      'const { classList } = el;\nclassList.add("app-card");',
      ["class src/a.ts:2"],
    ],
    [
      "an alias of classList",
      A,
      'const list = el.classList;\nlist.toggle("app-card", on);',
      ["class src/a.ts:2"],
    ],
    [
      "a probe through an alias, as a file dialog's overlay writes it",
      A,
      [
        "function overlay(input: HTMLInputElement, trigger: Element): void {",
        "  const want = trigger.getBoundingClientRect();",
        "  const s = input.style;",
        "  const PROBE = 100;",
        '  s.left = "0px";',
        '  s.top = "0px";',
        "  s.width = `${String(PROBE)}px`;",
        "}",
      ].join("\n"),
      ["style src/a.ts:5", "style src/a.ts:6", "style src/a.ts:7"],
    ],
    [
      "a member's style through an alias in a method, as a viewer's probe writes it",
      A,
      [
        "class Viewer {",
        "  private boxed(): boolean {",
        "    const style = this.spacer.style;",
        "    const was = style.blockSize;",
        "    style.blockSize = `${String(1)}px`;",
        "    style.blockSize = was;",
        "    return true;",
        "  }",
        "}",
      ].join("\n"),
      ["style src/a.ts:5", "style src/a.ts:6"],
    ],
    ["a read through an alias", A, "const s = el.style;\nconst v = s.getPropertyValue(x);", []],
    [
      "a listed custom property through an alias",
      A,
      'const s = el.style;\ns.setProperty("--cp-track-at", v);',
      [],
    ],
    [
      "the copy idiom through an alias",
      A,
      "const s = to.style;\nfor (const name of from.style) s.setProperty(name, from.style.getPropertyValue(name));",
      [],
    ],
    [
      "the copy idiom with each property's priority",
      A,
      "for (const name of from.style) {\n  to.style.setProperty(name, from.style.getPropertyValue(name), from.style.getPropertyPriority(name));\n}",
      [],
    ],
    [
      "a parameter that shadows an alias",
      A,
      "const s = el.style;\nfunction f(s: Box) {\n  s.left = 1;\n}",
      [],
    ],
    [
      "an arrow parameter that shadows an alias",
      A,
      "const s = el.style;\nitems.forEach((s) => {\n  s.left = 1;\n});",
      [],
    ],
    [
      "the same name in two functions",
      A,
      'function a() {\n  const s = el.style;\n  s.left = "0";\n}\nfunction b() {\n  const s = box;\n  s.left = 1;\n}',
      ["style src/a.ts:3"],
    ],
    [
      "a property through an alias whose type opens with <<",
      A,
      'const s: Map<<T>() => T, X> = el.style;\ns.left = "0px";',
      ["style src/a.ts:2"],
    ],
    [
      "a property through an alias whose type closes with >=",
      A,
      'const s: Record<string, string>= el.style;\ns.left = "0px";',
      ["style src/a.ts:2"],
    ],
    [
      "a window alias whose type closes with >=",
      A,
      'const w: Array<number>= window;\nw.open("x");',
      ["window src/a.ts:2"],
    ],
    [
      "a classList alias whose type closes with >=",
      A,
      'const c: Array<string>= el.classList;\nc.add("app-x");',
      ["class src/a.ts:2"],
    ],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, the icon image", () => {
  const rows: Row[] = [
    [
      "setProperty",
      A,
      'n.style.setProperty("--cp-icon-image", \'url("/own/logo.svg")\');',
      ["icon src/a.ts:1"],
    ],
    [
      "setProperty through an alias",
      A,
      'const s = n.style;\ns.setProperty("--cp-icon-image", v);',
      ["icon src/a.ts:2"],
    ],
    [
      "Object.assign onto a style",
      A,
      'Object.assign(n.style, { "--cp-icon-image": v });',
      ["icon src/a.ts:1"],
    ],
    [
      "attributeStyleMap.set",
      A,
      'n.attributeStyleMap.set("--cp-icon-image", v);',
      ["icon src/a.ts:1"],
    ],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, sibling spellings", () => {
  const rows: Row[] = [
    [
      "createElementNS of a style",
      A,
      'document.createElementNS(SVG, "style");',
      ["style src/a.ts:1"],
    ],
    ["replaceSync", A, "sheet.replaceSync(css);", ["style src/a.ts:1"]],
    [
      "replace on a constructed sheet",
      A,
      "const sheet = new CSSStyleSheet();\nawait sheet.replace(css);",
      ["style src/a.ts:1", "style src/a.ts:2"],
    ],
    [
      "Object.assign of a className",
      A,
      'Object.assign(el, { className: "app-x" });',
      ["class src/a.ts:1"],
    ],
    ["a className ||=", A, 'el.className ||= "app-x";', ["class src/a.ts:1"]],
    ["a className ??=", A, 'el.className ??= "app-x";', ["class src/a.ts:1"]],
    ["a className &&=", A, 'el.className &&= "app-x";', ["class src/a.ts:1"]],
    ["a classList.value write", A, 'el.classList.value = "app-x";', ["class src/a.ts:1"]],
    [
      "a regular expression after an if's condition",
      A,
      'if (ok) /"/.test(s);\nn.className = "app-x";',
      ["class src/a.ts:2"],
    ],
    ["a tab escape between two classes", A, 'n.className = "cp-stack\\tcp-cluster";', []],
    ["a unicode escape in a class", A, 'n.className = "cp\\u002dstack";', []],
    ["a string's replace", A, 'const t = "a-b".replace("-", "");', []],
    ["createElementNS of another element", A, 'document.createElementNS(SVG, "path");', []],
    ["Object.assign of a system class", A, 'Object.assign(el, { className: "cp-stack" });', []],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, computed el() keys", () => {
  const rows: Row[] = [
    ["a computed style key", A, 'el("div", { ["style"]: x });', ["style src/a.ts:1"]],
    ["a computed class key", A, 'el("p", { ["class"]: "app-card" });', ["class src/a.ts:1"]],
    [
      "a computed glyph key",
      A,
      'el("span", { ["data-cp-icon"]: "app-star" });',
      ["icon src/a.ts:1"],
    ],
    [
      "a computed key a const holds",
      A,
      'const K = "class";\nel("p", { [K]: "app-card" });',
      ["class src/a.ts:2"],
    ],
    ["a computed key no literal holds", A, 'el("p", { [name]: "app-card" });', []],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, page tokenizer states", () => {
  const rows: Row[] = [
    [
      "a classic script's HTML-like comment line",
      HTML,
      "<script>\n<!-- hide\nwindow.parent.focus();\n</script>",
      ["window index.html:3"],
    ],
    [
      "a class after a script string holding <!--",
      HTML,
      '<script>const s = "<!--";</script>\n<p class="app-card">',
      ["class index.html:2"],
    ],
    [
      "a class after an attribute value holding <!--",
      HTML,
      '<div title="keep <!-- note" class="app-card">',
      ["class index.html:1"],
    ],
    [
      "a class after a style sheet's comment holding <!--",
      HTML,
      '<style>/* <!-- */</style><p class="app-card">',
      ["style index.html:1", "class index.html:1"],
    ],
    [
      "a class after a textarea holding <!--",
      HTML,
      '<textarea><!--</textarea>\n<p class="app-card">',
      ["class index.html:2"],
    ],
    [
      "a script line opening with -->",
      HTML,
      '<script>\nn.className = "app-a";\n--> end\nn.className = "app-b";\n</script>',
      ["class index.html:2", "class index.html:4"],
    ],
    [
      "a comment in the page's text",
      HTML,
      '<!-- <p class="app-old"> --><p class="app-card">',
      ["class index.html:1"],
    ],
    ["markup in a textarea", HTML, '<textarea><p class="app-x"></textarea>', []],
    ["a character reference in a class", HTML, '<p class="cp&#45;stack">', []],
    [
      "character references in an on* attribute's script",
      HTML,
      '<b\n onclick="a();\n this.className=&quot;app-x&quot;">',
      ["class index.html:3"],
    ],
    [
      "a script end tag with a space before its >",
      HTML,
      '<script>n.className = "app-a";</script >\n<p class="app-b">',
      ["class index.html:1", "class index.html:2"],
    ],
    [
      "a script string holding a look-alike end tag",
      HTML,
      '<script>const s = "</scripty>"; n.className = "app-a";</script>',
      ["class index.html:1"],
    ],
    [
      "a bogus comment, then a class",
      HTML,
      '<! hidden class="app-a">\n<p class="app-b">',
      ["class index.html:2"],
    ],
    ["a comment closed by --!>", HTML, '<!-- a --!><p class="app-b">', ["class index.html:1"]],
    ["an empty comment <!-->", HTML, '<!--><p class="app-b">', ["class index.html:1"]],
    ["markup in an iframe's raw text", HTML, '<iframe><p class="app-a"></iframe>', []],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

// What a generated program holds, read by a sink: a class, the window or a
// style declaration, each with a stand-in the check must pass.
interface Held {
  readonly before: readonly string[];
  readonly after: readonly string[];
  readonly expr: string;
}
type Form = readonly [string, (v: Held, n: string) => Held];

const held = (expr: string): Held => ({ before: [], after: [], expr });
const decl = (
  v: Held,
  lines: readonly string[],
  expr: string,
  after: readonly string[] = [],
): Held => ({
  before: [...v.before, ...lines],
  after: [...after, ...v.after],
  expr,
});

const FORMS: readonly Form[] = [
  ["a const", (v, n) => decl(v, [`const ${n} = ${v.expr};`], n)],
  ["a let assigned later", (v, n) => decl(v, [`let ${n};`, `${n} = ${v.expr};`], n)],
  [
    "a var in a block, read after it",
    (v, n) => decl(v, ["if (ok) {", `  var ${n} = ${v.expr};`, "}"], n),
  ],
  [
    "a var in a for head, read after the loop",
    (v, n) => decl(v, [`for (var ${n} of [${v.expr}]) {}`], n),
  ],
  [
    "a var declared twice",
    (v, n) => decl(v, [`var ${n} = other;`, "if (ok) {", `  var ${n} = ${v.expr};`, "}"], n),
  ],
  [
    "a var read in a function before its declaration",
    (v, n) => decl(v, [`function ${n}f() {`], n, ["}", `var ${n} = ${v.expr};`]),
  ],
  ["an object's dotted member", (v, n) => decl(v, [`const ${n} = { k: ${v.expr} };`], `${n}.k`)],
  [
    "an object's bracketed member",
    (v, n) => decl(v, [`const ${n} = { k: ${v.expr} };`], `${n}["k"]`),
  ],
  [
    "an object's member by a constant key",
    (v, n) => decl(v, [`const ${n}k = "k";`, `const ${n} = { k: ${v.expr} };`], `${n}[${n}k]`),
  ],
  [
    "an object's member by a union of keys",
    (v, n) =>
      decl(
        v,
        [`const ${n}k = ok ? "a" : "b";`, `const ${n} = { a: "cp-stack", b: ${v.expr} };`],
        `${n}[${n}k]`,
      ),
  ],
  [
    "an object's member by an unknown key",
    (v, n) => decl(v, [`const ${n} = { a: "cp-stack", b: ${v.expr} };`], `${n}[key]`),
  ],
  [
    "an object's quoted key",
    (v, n) => decl(v, [`const ${n} = { "k-1": ${v.expr} };`], `${n}["k-1"]`),
  ],
  [
    "an object's shorthand member",
    (v, n) => decl(v, [`const ${n}v = ${v.expr};`, `const ${n} = { ${n}v };`], `${n}.${n}v`),
  ],
  [
    "an object's spread member",
    (v, n) =>
      decl(v, [`const ${n}a = { k: ${v.expr} };`, `const ${n} = { a: 1, ...${n}a };`], `${n}.k`),
  ],
  [
    "an array's element by index",
    (v, n) => decl(v, [`const ${n} = ["cp-stack", ${v.expr}];`], `${n}[1]`),
  ],
  [
    "an array's element by an unknown index",
    (v, n) => decl(v, [`const ${n} = [${v.expr}];`], `${n}[i]`),
  ],
  ["an array destructured", (v, n) => decl(v, [`const [${n}] = [${v.expr}];`], n)],
  [
    "an array destructured past a hole",
    (v, n) => decl(v, [`const [, ${n}] = ["cp-stack", ${v.expr}];`], n),
  ],
  [
    "an array destructured after a spread",
    (v, n) => decl(v, [`const ${n}a = [${v.expr}];`, `const [${n}] = [...${n}a];`], n),
  ],
  [
    "an array's rest",
    (v, n) => decl(v, [`const [, ...${n}] = ["cp-stack", ${v.expr}];`], `${n}[0]`),
  ],
  ["an object destructured", (v, n) => decl(v, [`const { k: ${n} } = { k: ${v.expr} };`], n)],
  [
    "an object's rest",
    (v, n) => decl(v, [`const { a, ...${n} } = { a: "cp-stack", k: ${v.expr} };`], `${n}.k`),
  ],
  ["an object pattern's default", (v, n) => decl(v, [`const { k: ${n} = ${v.expr} } = {};`], n)],
  ["a shorthand pattern's default", (v, n) => decl(v, [`const { ${n} = ${v.expr} } = {};`], n)],
  ["an array pattern's default", (v, n) => decl(v, [`const [${n} = ${v.expr}] = [];`], n)],
  ["a parameter's default", (v, n) => decl(v, [`function ${n}f(${n} = ${v.expr}) {`], n, ["}"])],
  [
    "a typed parameter's default",
    (v, n) => decl(v, [`function ${n}f(a: A, ${n}: T = ${v.expr}) {`], n, ["}"]),
  ],
  [
    "an arrow parameter's default",
    (v, n) => decl(v, [`const ${n}f = (${n} = ${v.expr}) => {`], n, ["};"]),
  ],
  [
    "a destructured parameter's default",
    (v, n) => decl(v, [`function ${n}f({ ${n} = ${v.expr} } = {}) {`], n, ["}"]),
  ],
  [
    "a parameter pattern's default value",
    (v, n) => decl(v, [`function ${n}f({ k: ${n} } = { k: ${v.expr} }) {`], n, ["}"]),
  ],
  ["an array pattern assignment", (v, n) => decl(v, [`let ${n};`, `[${n}] = [${v.expr}];`], n)],
  [
    "an object pattern assignment",
    (v, n) => decl(v, [`let ${n};`, `({ k: ${n} } = { k: ${v.expr} });`], n),
  ],
  [
    "a for-of over a const array",
    (v, n) => decl(v, [`const ${n}a = [${v.expr}];`, `for (const ${n} of ${n}a) {`], n, ["}"]),
  ],
];

// Each value, the stand-in that must pass, the sink reading it and the rule.
const VALUES = [
  ["a class", '"app-bad"', '"cp-stack"', (x: string) => `n.className = ${x};`, "class"],
  ["the window", "window", "location", (x: string) => `${x}.parent.focus();`, "window"],
  ["a style declaration", "n.style", "n.dataset", (x: string) => `${x}.color = "red";`, "style"],
] as const;

function program(
  forms: readonly Form[],
  value: string,
  sink: (x: string) => string,
): [string, number] {
  let v = held(value);
  forms.forEach(([, form], i) => {
    v = form(v, `N${String(i)}`);
  });
  return [[...v.before, sink(v.expr), ...v.after].join("\n"), v.before.length + 1];
}

describe("checkSource, values in every binding form", () => {
  const cases = [
    ...FORMS.map((f) => [f[0], [f]] as const),
    ...FORMS.flatMap((outer) =>
      FORMS.map((inner) => [`${outer[0]} holding ${inner[0]}`, [inner, outer]] as const),
    ),
  ];
  it.each(cases)("follows %s", (_, forms) => {
    for (const [what, value, standIn, sink, rule] of VALUES) {
      const [text, line] = program(forms, value, sink);
      expect(spelled(A, text), `${what} in\n${text}`).toEqual([`${rule} src/a.ts:${String(line)}`]);
      expect(spelled(A, program(forms, standIn, sink)[0]), `the stand-in for ${what}`).toEqual([]);
    }
  });
});

const sorted = (file: string, text: string) =>
  checkSource(file, text)
    .map((f) => `${f.where} ${f.detail}`)
    .sort();

describe("checkSource, values in objects", () => {
  it("reads a status table's records, as a server list's status dot writes them", () => {
    const text = [
      "const STATUS_META: Readonly<Record<RuntimeState, { css: string; title: string }>> = {",
      '  connected: { css: "connected", title: "Connected" },',
      '  needs_auth: { css: "oauth", title: "Needs authentication" },',
      '  idle: { css: "idle", title: "Not connected" },',
      "};",
      "function applyForeign(dot: HTMLSpanElement, st: RuntimeStatus): void {",
      '  dot.className = "mcp-dot";',
      "  const meta = STATUS_META[st.state] ?? STATUS_META.idle;",
      "  dot.classList.add(meta.css);",
      "}",
      "function apply(dot: HTMLSpanElement, st: RuntimeStatus): void {",
      '  if (st.origin !== "user") {',
      "    dot.classList.add(STATUS_META.idle.css);",
      "    return;",
      "  }",
      "  const meta = STATUS_META[st.state] ?? STATUS_META.idle;",
      "  dot.classList.add(meta.css);",
      "}",
    ].join("\n");
    const cls = (line: number, name: string) =>
      `src/a.ts:${String(line)} class "${name}" is not in the stylesheet`;
    expect(sorted(A, text)).toEqual(
      [
        cls(7, "mcp-dot"),
        cls(9, "connected"),
        cls(9, "oauth"),
        cls(9, "idle"),
        cls(13, "idle"),
        cls(17, "connected"),
        cls(17, "oauth"),
        cls(17, "idle"),
      ].sort(),
    );
  });

  it("reads every record a loop over the table's keys toggles, as a status glyph paints it", () => {
    const text = [
      'export const STATUS_CLASS = "work-status";',
      "export const STATUS: Readonly<Record<PlanStatus, StatusLook>> = {",
      '  pending: { className: "work-status-pending", word: "pending" },',
      '  in_progress: { className: "work-status-in-progress", word: "in progress" },',
      "};",
      "export function paintStatus(el: HTMLElement, status: PlanStatus): void {",
      "  el.classList.add(STATUS_CLASS);",
      "  for (const s of Object.keys(STATUS) as PlanStatus[]) {",
      "    el.classList.toggle(STATUS[s].className, s === status);",
      "  }",
      "}",
    ].join("\n");
    expect(sorted(A, text)).toEqual(
      [
        'src/a.ts:7 class "work-status" is not in the stylesheet',
        'src/a.ts:9 class "work-status-pending" is not in the stylesheet',
        'src/a.ts:9 class "work-status-in-progress" is not in the stylesheet',
      ].sort(),
    );
  });

  const rows: Row[] = [
    [
      "an object holding a style",
      A,
      'const o = { s: n.style };\no.s.color = "red";',
      ["style src/a.ts:2"],
    ],
    [
      "an object as const",
      A,
      'const C = { active: "app-active" } as const;\nn.classList.add(C.active);',
      ["class src/a.ts:2"],
    ],
    [
      "a nested object",
      A,
      'const C = { a: { b: { c: "app-x" } } };\nn.className = C.a.b.c;',
      ["class src/a.ts:2"],
    ],
    [
      "a computed key a const holds",
      A,
      'const K = "k";\nconst C = { [K]: "app-x" };\nn.className = C.k;',
      ["class src/a.ts:3"],
    ],
    ["a numeric key", A, 'const C = { 1: "app-x" };\nn.className = C[1];', ["class src/a.ts:2"]],
    [
      "an object of system classes by an unknown key",
      A,
      'const C = { a: "cp-stack", b: "cp-cluster" };\nn.className = C[k];',
      [],
    ],
    ["a member the object does not have", A, 'const C = { a: "app-x" };\nn.className = C.b;', []],
    [
      "a name every object inherits",
      A,
      'const C = { a: "app-x" };\nn.className = C.constructor;',
      [],
    ],
    ["a method's return", A, 'const C = { f() { return "app-x"; } };\nn.className = C.f();', []],
    ["an object that refers to itself", A, "const C = { a: C.a, b: C };\nn.className = C.b.a;", []],
    [
      "a let in a block, read after it",
      A,
      'if (ok) {\n  let C = "app-x";\n}\nn.className = C;',
      [],
    ],
    [
      "a const in a for head, read after the loop",
      A,
      'for (const C of ["app-x"]) {}\nn.className = C;',
      [],
    ],
    ["a var in another function", A, 'function f() {\n  var C = "app-x";\n}\nn.className = C;', []],
    [
      "a var in a catch block",
      A,
      'try {\n  go();\n} catch (e) {\n  var C = "app-x";\n}\nn.className = C;',
      ["class src/a.ts:6"],
    ],
    ["a parameter with no default", A, "function f(w) {\n  w.parent.focus();\n}", []],
    ["an array of one name read past its end", A, 'const [, C] = ["app-x"];\nn.className = C;', []],
    [
      "an index into an array after a spread",
      A,
      'const C = [...rest, "app-x"];\nn.className = C[0];',
      ["class src/a.ts:2"],
    ],
    ["a member write in a pattern assignment", A, '[o.a] = ["app-x"];\nn.className = o.a;', []],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, Object.assign keys", () => {
  const rows: Row[] = [
    [
      "a style key on an element",
      A,
      'Object.assign(n, { style: "color: red" });',
      ["style src/a.ts:1"],
    ],
    [
      "a cpIcon key on a dataset",
      A,
      'Object.assign(n.dataset, { cpIcon: "nope" });',
      ["icon src/a.ts:1"],
    ],
    ["a shipped glyph's cpIcon key", A, 'Object.assign(n.dataset, { cpIcon: "zap" });', []],
    [
      "a className an object const holds",
      A,
      'const P = { className: "app-x" };\nObject.assign(n, P);',
      ["class src/a.ts:2"],
    ],
    ["a style key on a dataset", A, 'Object.assign(n.dataset, { style: "x" });', []],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, method and key spellings", () => {
  const rows: Row[] = [
    ["an el() class key in capitals", A, 'el("div", { CLASS: "app-x" });', ["class src/a.ts:1"]],
    ["an el() style key in capitals", A, 'el("p", { STYLE: "color: red" });', ["style src/a.ts:1"]],
    [
      "an el() glyph key in capitals",
      A,
      'el("i", { "DATA-CP-ICON": "nope" });',
      ["icon src/a.ts:1"],
    ],
    [
      "el through a namespace import",
      A,
      'import * as dom from "@cplieger/reactive/dom";\ndom.el("div", { class: "app-x" });',
      ["class src/a.ts:2"],
    ],
    [
      "el through an alias",
      A,
      'const make = el;\nmake("div", { class: "app-x" });',
      ["class src/a.ts:2"],
    ],
    ["an escaped className", A, 'n.cl\\u0061ssName = "app-x";', ["class src/a.ts:1"]],
    ["a braced escape in className", A, 'n.\\u{63}lassName = "app-x";', ["class src/a.ts:1"]],
    ["an escaped style", A, 'n.st\\u0079le.color = "red";', ["style src/a.ts:1"]],
    ["an escaped window", A, "void win\\u0064ow.parent;", ["window src/a.ts:1"]],
    ["a classList write", A, 'n.classList = "app-x";', ["class src/a.ts:1"]],
    [
      "Object.assign of a class list's value",
      A,
      'Object.assign(n.classList, { value: "app-x" });',
      ["class src/a.ts:1"],
    ],
    ["Reflect.set of className", A, 'Reflect.set(n, "className", "app-x");', ["class src/a.ts:1"]],
    ["Reflect.set of style", A, 'Reflect.set(n, "style", "color: red");', ["style src/a.ts:1"]],
    ["Reflect.set on a style", A, 'Reflect.set(n.style, "color", "red");', ["style src/a.ts:1"]],
    [
      "Reflect.set of a class list's value",
      A,
      'Reflect.set(n.classList, "value", "app-x");',
      ["class src/a.ts:1"],
    ],
    [
      "Reflect.set on a dataset",
      A,
      'Reflect.set(n.dataset, "cpIcon", "nope");',
      ["icon src/a.ts:1"],
    ],
    ["Reflect.get of the parent", A, 'Reflect.get(window, "parent");', ["window src/a.ts:1"]],
    [
      "Reflect.defineProperty of className, which shadows the setter",
      A,
      'Reflect.defineProperty(n, "className", { value: "app-x" });',
      [],
    ],
    [
      "Object.defineProperty of className, which shadows the setter",
      A,
      'Object.defineProperty(n, "className", { value: "app-x" });',
      [],
    ],
    [
      "Object.defineProperties of className, which shadows the setter",
      A,
      'Object.defineProperties(n, { className: { value: "app-x" } });',
      [],
    ],
    [
      "setAttribute through call",
      A,
      'n.setAttribute.call(n, "class", "app-x");',
      ["class src/a.ts:1"],
    ],
    [
      "setAttribute through apply",
      A,
      'n.setAttribute.apply(n, ["class", "app-x"]);',
      ["class src/a.ts:1"],
    ],
    [
      "classList.add through call",
      A,
      'n.classList.add.call(n.classList, "app-x");',
      ["class src/a.ts:1"],
    ],
    [
      "setProperty through call on a held style",
      A,
      'const s = n.style;\ns.setProperty.call(s, "color", "red");',
      ["style src/a.ts:2"],
    ],
    [
      "Object.assign through call",
      A,
      'Object.assign.call(Object, n, { className: "app-x" });',
      ["class src/a.ts:1"],
    ],
    [
      "Object.assign through apply",
      A,
      'Object.assign.apply(Object, [n, { className: "app-x" }]);',
      ["class src/a.ts:1"],
    ],
    [
      "Object.assign held in a name",
      A,
      'const assign = Object.assign;\nassign(n, { className: "app-x" });',
      ["class src/a.ts:2"],
    ],
    [
      "a bound setAttribute held in a name",
      A,
      'const set = n.setAttribute.bind(n);\nset("class", "app-x");',
      ["class src/a.ts:2"],
    ],
    [
      "Reflect.apply of Object.assign",
      A,
      'Reflect.apply(Object.assign, Object, [n, { className: "app-x" }]);',
      ["class src/a.ts:1"],
    ],
    [
      "Reflect.apply of the prototype's setAttribute",
      A,
      'Reflect.apply(Element.prototype.setAttribute, n, ["class", "app-x"]);',
      ["class src/a.ts:1"],
    ],
    [
      "Object.assign of a spread array",
      A,
      'Object.assign(...[n, { className: "app-x" }]);',
      ["class src/a.ts:1"],
    ],
    [
      "setAttribute of a spread array",
      A,
      'n.setAttribute(...["class", "app-x"]);',
      ["class src/a.ts:1"],
    ],
    [
      "document.open with a window's arguments",
      A,
      'document.open(u, "n", "");',
      ["window src/a.ts:1"],
    ],
    [
      "a bound document.open called with a window's arguments",
      A,
      'const o = document.open.bind(document);\no(u, "n", "");',
      ["window src/a.ts:2"],
    ],
    ["document.open with spread arguments", A, "document.open(...args);", ["window src/a.ts:1"]],
    [
      "an el() class key in capitals holding a system class",
      A,
      'el("div", { Class: "cp-stack" });',
      [],
    ],
    ["Reflect.set of another attribute", A, 'Reflect.set(n, "title", "app-x");', []],
    ["Reflect.get of the window's name", A, 'Reflect.get(window, "name");', []],
    [
      "Reflect.defineProperty on a dataset",
      A,
      'Reflect.defineProperty(n.dataset, "cpIcon", { value: "nope" });',
      ["icon src/a.ts:1"],
    ],
    [
      "Object.defineProperties on a dataset",
      A,
      'Object.defineProperties(n.dataset, { cpIcon: { value: "nope" } });',
      ["icon src/a.ts:1"],
    ],
    [
      "a getter Reflect.defineProperty sets",
      A,
      'Reflect.defineProperty(n.dataset, "cpIcon", { get: f });',
      [],
    ],
    [
      "setAttribute of another name through call",
      A,
      'n.setAttribute.call(n, "title", "app-x");',
      [],
    ],
    [
      "classList.add of a system class through call",
      A,
      'n.classList.add.call(n.classList, "cp-stack");',
      [],
    ],
    ["document.open, which opens the document", A, "document.open();", []],
    ["document.open with a type and replace", A, 'document.open("text/html", "replace");', []],
    [
      "a bound document.open called with none",
      A,
      "const o = document.open.bind(document);\no();",
      [],
    ],
    ["another object's open", A, 'x.open("GET", u);', []],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, handlers in markup", () => {
  const rows: Row[] = [
    [
      "a template's onclick",
      A,
      'const t = `<div onclick="window.parent.focus()"></div>`;',
      ["window src/a.ts:1"],
    ],
    [
      "a string's onclick",
      A,
      'const t = "<button onclick=\\"window.open(url)\\">Go</button>";',
      ["window src/a.ts:1"],
    ],
    [
      "a template's handler over lines",
      A,
      'const t = `<div\n  onclick="a();\n  window.top.focus()">`;',
      ["window src/a.ts:3"],
    ],
    [
      "a string's handler writing a class",
      A,
      "const t = '<b onclick=\"this.className=&quot;app-x&quot;\">';",
      ["class src/a.ts:1"],
    ],
    [
      "a handler around a template's hole",
      A,
      'const t = `<b onclick="go(${id}); window.parent.focus()">`;',
      ["window src/a.ts:1"],
    ],
    ["a handler that is a whole hole", A, 'const t = `<b onclick="${handler}">`;', []],
    [
      "a page's handler, once",
      HTML,
      '<b onclick="window.parent.focus()">',
      ["window index.html:1"],
    ],
    [
      "a handler's text in an attribute value",
      A,
      'const t = `<b title="onclick=window.parent.focus()">`;',
      [],
    ],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, script escape states", () => {
  const rows: Row[] = [
    [
      "an end tag inside a double-escaped script",
      HTML,
      "<script><!--<script></script>\nwindow.parent.focus();\n</script>",
      ["window index.html:2"],
    ],
    [
      "an escaped script's end tag",
      HTML,
      '<script><!--\n</script>\n<p class="app-x">',
      ["class index.html:3"],
    ],
    [
      "a double-escaped script left by -->",
      HTML,
      '<script><!--<script>-->\n</script><p class="app-x">',
      ["class index.html:2"],
    ],
    [
      "a double-escaped script's end tag, then -->",
      HTML,
      '<script><!--<script></script>--></script><p class="app-x">',
      ["class index.html:1"],
    ],
    [
      "a look-alike script start in an escaped script",
      HTML,
      '<script><!--<scripty></script><p class="app-x">',
      ["class index.html:1"],
    ],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, stylesheet imports", () => {
  const imported: [string, string][] = [
    ["a side-effect import", 'import "./own.css";'],
    ["a default import of ?inline", 'import own from "./own.css?inline";'],
    ["a ?raw import", 'import raw from "./own.css?raw";'],
    ["a ?url import", 'import href from "./own.css?url";'],
    ["a namespace import of a module sheet", 'import * as m from "./card.module.css";'],
    ["a named import", 'import { card } from "./card.module.css";'],
    ["a re-export", 'export { card } from "./card.module.css";'],
    ["a dynamic import", 'const m = await import("./lazy.css");'],
    ["a CSS module script", 'import sheet from "./own.css" with { type: "css" };'],
    ["a dependency's sheet", 'import "@fontsource/inter/index.css";'],
    ["a preprocessor's sheet", 'import "./own.scss";'],
    ["an import of the entry with a query", 'import own from "./app.css?inline";'],
    ["an import of another file beside the entry", 'import "./other.css";'],
    ["a star re-export", 'export * from "./own.css";'],
    ["a default import named type", 'import type from "./own.css";'],
    ["a dynamic import of a constant", 'const s = "./lazy.css"; await import(s);'],
    [
      "an inline import of the system stylesheet",
      'import s from "@cplieger/ui/css/system?inline";',
    ],
    [
      "a named import beside an inline type",
      'import { type Card, card } from "./card.module.css";',
    ],
    ["a re-export beside an inline type", 'export { type Card, card } from "./card.module.css";'],
    ["a default import beside an inline type", 'import d, { type Card } from "./card.module.css";'],
    ["a value named type", 'import { type } from "./card.module.css";'],
    ["a value named type, renamed", 'import { type as t } from "./card.module.css";'],
    ["a typeof of a dynamic import", 'const p = typeof import("./lazy.css");'],
    ["a member read off a dynamic import", 'const p = import("./lazy.css").finally;'],
    ["a dynamic import of a template", "const m = await import(`./themes/${n}.css`);"],
    [
      "a dynamic import of a template holding a constant",
      'const n = "dark"; await import(`./themes/${n}.css`);',
    ],
    ["a template with a query after the extension", "await import(`./themes/${n}.css?inline`);"],
    ["a template with a hole in a parent path", "await import(`../${dir}/x.css`);"],
    ["a template with a query before a hole", "await import(`./a.css?v=${n}`);"],
    ["a template with a ? in its hole", 'await import(`./${dark ? "d" : "l"}.css`);'],
    ["a template with an escaped extension", "await import(`./${n}.\\u0063ss`);"],
    ["a template of ui's css", "await import(`@cplieger/ui/css/${n}`);"],
    ["a glob of sheets", 'const s = import.meta.glob("./styles/*.css");'],
    ["an eager glob of sheets", 'import.meta.glob("./styles/*.css", { eager: true });'],
    ["a glob with braces", 'import.meta.glob("./styles/*.{css,ts}");'],
    ["a glob with nested braces", 'import.meta.glob("./{a,b/{c,d}.scss}");'],
    ["a glob of a constant", 'const p = "./*.css"; import.meta.glob(p);'],
    ["a glob with a ? wildcard", 'import.meta.glob("./?.css");'],
    ["a dynamic import of a concatenation", 'await import("./themes/" + n + ".css");'],
    ["a concatenation of two strings", 'await import("./a" + ".css");'],
    ["a concatenation around a conditional", 'await import("./" + (dark ? "d" : "l") + ".css");'],
    ["a concatenation of a template", 'await import(`./${dir}/` + n + ".css");'],
    ["a sheet whose URL has an invalid host", 'import "//a b.css";'],
    ["a glob whose URL has an invalid host", 'import.meta.glob("//a b/*.css");'],
    ["a dynamic import of a conditional", 'await import(dark ? "./d.css" : "./x.js");'],
    ["a dynamic import with a fallback", 'await import(p || "./a.css");'],
    [
      "a conditional whose branch is a concatenation",
      'await import(dark ? "./" + n + ".css" : "./x.js");',
    ],
    ["a parenthesized concatenation", 'await import(("./a" + ".css"));'],
    ["a parenthesized conditional", 'await import((dark ? "./d.css" : "./x.js"));'],
    ["a member of a constant object", 'const P = { t: "./t.css" }; await import(P.t);'],
    ["an assignment in the argument", 'await import((s = "./a.css"));'],
    ["a concat call", 'await import("./themes/".concat(n, ".css"));'],
    ["chained concat calls", 'await import("./".concat(dir, "/").concat(n, ".scss"));'],
    ["a concat call in a concatenation", 'await import("./a/" + "b".concat(n) + ".css");'],
    ["a concat call on a name", 'await import(base.concat(".css"));'],
    ["an optional concat call", 'await import("./a".concat?.(".css"));'],
    ["a name holding a concatenation", 'const x = "./a" + ".css"; await import(x);'],
    ["a name holding a concat call", 'const x = "./a".concat(".css"); await import(x);'],
    ["a member holding a concatenation", 'const o = { s: "./a" + ".css" }; await import(o.s);'],
    ["a concatenation with a constant extension", 'const e = ".css"; await import("./a" + e);'],
  ];
  it.each(imported)("reports %s", (_, text) => {
    expect(
      checkSource(A, text, { stylesheet: "src/app.css" }).map((f) => `${f.rule} ${f.where}`),
    ).toEqual(["css src/a.ts:1"]);
  });

  const passed: [string, string, string][] = [
    ["the system stylesheet", A, 'import "@cplieger/ui/css/system";'],
    ["the system stylesheet's file", A, 'import "@cplieger/ui/css/system.css";'],
    ["the app's entry", A, 'import "./app.css";'],
    ["the app's entry from a folder below", "src/screens/x.ts", 'import "../app.css";'],
    [
      "a module that is no sheet",
      A,
      'import data from "./data.json";\nimport { x } from "./x.js";',
    ],
    ["a string naming a sheet", A, 'const href = "./own.css";'],
    ["a type-only import", A, 'import type { Card } from "./card.module.css";'],
    ["a type-only re-export", A, 'export type { Card } from "./card.module.css";'],
    ["an inline type import", A, 'import { type Card } from "./card.module.css";'],
    ["an inline type re-export", A, 'export { type Card } from "./card.module.css";'],
    [
      "inline types only",
      A,
      'import { type Card, type Row as R, type as, type as as T } from "./card.module.css";',
    ],
    ["an empty clause", A, 'import {} from "./card.module.css";\nexport {} from "./own.css";'],
    ["an import type", A, 'type M = typeof import("./own.css");\nlet c: import("./a.css").C;'],
    ["a dynamic import of an unknown name", A, "await import(name);"],
    ["import.meta", A, 'const u = new URL("./own.css", import.meta.url);'],
    ["a template whose tail is a script", A, "await import(`./pages/${n}.js`);"],
    ["a template with a hole in the extension", A, "await import(`./a.${ext}`);"],
    ["a template that ends in its hole", A, "await import(`./locales/${lang}`);"],
    ["a glob of scripts", A, 'import.meta.glob("./*.ts");'],
    ["a glob of the system stylesheet", A, 'import.meta.glob("@cplieger/ui/css/system.css");'],
    ["a glob read but not called", A, "const g = import.meta.glob;"],
    ["a glob excluding a sheet", A, 'import.meta.glob(["./*.ts", "!./a.css"]);'],
    ["a glob of scripts under a folder", A, 'import.meta.glob("./s/*.ts");'],
    ["a glob of data at any depth", A, 'import.meta.glob("./s/**/*.json");'],
    ["a glob of scripts in braces", A, 'import.meta.glob("./s/*.{ts,js}");'],
    ["a concatenation whose tail is a script", A, 'await import("./pages/" + n + ".js");'],
    ["a concatenation ending in a name", A, 'await import("./a/" + n);'],
    ["a conditional of scripts", A, 'await import(dark ? "./d.js" : "./l.js");'],
    ["a sheet passed to a call in the argument", A, 'await import(f("./a.css"));'],
    ["a concat call whose tail is a script", A, 'await import("./pages/".concat(n, ".js"));'],
    ["a concat call ending in a name", A, 'await import("./a/".concat(n));'],
    ["a name holding a concatenation of a script", A, 'const x = "./a" + ".js"; await import(x);'],
    ["a glob of an extglob, read as text", A, 'import.meta.glob("./s/*.@(css|ts)");'],
    ["a glob of a group of scripts", A, 'import.meta.glob("./s/*.(ts|js)");'],
    ["a glob with an unclosed group", A, 'import.meta.glob("./s/*.(css");'],
    ["a glob of a brace pair with no comma", A, 'import.meta.glob("./s/*.{css}");'],
    ["a glob of a range of other letters", A, 'import.meta.glob("./s/*.{x..z}ss");'],
    ["a glob of a range of digits", A, 'import.meta.glob("./s/*.{1..3}");'],
    ["a glob of a one-character extension", A, 'import.meta.glob("./s/*.?");'],
    [
      "a glob in upper case matched by case",
      A,
      'import.meta.glob("./s/*.CSS", { caseSensitive: true });',
    ],
    [
      "a glob in upper case with other options",
      A,
      'import.meta.glob("./s/*.CSS", { eager: true });',
    ],
    ["a glob with an unclosed brace", A, 'import.meta.glob("./s/*.{css");'],
    ["a glob of 1024 scripts", A, `import.meta.glob("./s/${"{a,b}".repeat(10)}.ts");`],
  ];
  it.each(passed)("passes %s", (_, file, text) => {
    expect(checkSource(file, text, { stylesheet: "src/app.css" })).toEqual([]);
  });

  const quoted: [string, string, string[]][] = [
    [
      "a template, its holes elided",
      "await import(`./themes/${theme.name}-${mode}.css?inline`);",
      ["src/a.ts:1 imports the sheet ./themes/${…}-${…}.css?inline"],
    ],
    [
      "a concatenation, its operands elided",
      'await import("./themes/" + theme.name + "-" + mode + ".css");',
      ["src/a.ts:1 imports the sheet ./themes/${…}-${…}.css"],
    ],
    [
      "a conditional, each branch",
      'await import(dark ? "./d.css" : "./l.css");',
      ["src/a.ts:1 imports the sheet ./d.css", "src/a.ts:1 imports the sheet ./l.css"],
    ],
    [
      "concat calls, their arguments elided",
      'await import("./".concat(dir, "/").concat(theme.name, ".css"));',
      ["src/a.ts:1 imports the sheet ./${…}/${…}.css"],
    ],
    [
      "a glob's sheet pattern beside a script's",
      'import.meta.glob(["./styles/*.css", "./a.ts"]);',
      ["src/a.ts:1 imports the sheets matching ./styles/*.css"],
    ],
    [
      "a glob's include, not its exclusion",
      'import.meta.glob(["./*.css", "!./skip.css"]);',
      ["src/a.ts:1 imports the sheets matching ./*.css"],
    ],
    [
      "a glob of any file in a folder",
      'import.meta.glob("./s/*");',
      ["src/a.ts:1 imports the sheets matching ./s/*"],
    ],
    [
      "a glob of any file at any depth",
      'import.meta.glob("./s/**");',
      ["src/a.ts:1 imports the sheets matching ./s/**"],
    ],
    [
      "a glob whose extension starts c",
      'import.meta.glob("./s/*.c*");',
      ["src/a.ts:1 imports the sheets matching ./s/*.c*"],
    ],
    [
      "a glob whose extension has a ? wildcard",
      'import.meta.glob("./s/*.?ss");',
      ["src/a.ts:1 imports the sheets matching ./s/*.?ss"],
    ],
    [
      "a glob whose extension has a class",
      'import.meta.glob("./s/a.c[s]s");',
      ["src/a.ts:1 imports the sheets matching ./s/a.c[s]s"],
    ],
    [
      "a glob whose extension has a class escape",
      'import.meta.glob("./s/a.c\\\\Ss");',
      ["src/a.ts:1 imports the sheets matching ./s/a.c\\Ss"],
    ],
    [
      "a glob whose extension has a hex escape",
      'import.meta.glob("./s/a.\\\\x63ss");',
      ["src/a.ts:1 imports the sheets matching ./s/a.\\x63ss"],
    ],
    [
      "a glob whose dot is in a class",
      'import.meta.glob("./s/a[.]css");',
      ["src/a.ts:1 imports the sheets matching ./s/a[.]css"],
    ],
    [
      "a glob with a group",
      'import.meta.glob("./s/*.(sc|c)ss");',
      ["src/a.ts:1 imports the sheets matching ./s/*.(sc|c)ss"],
    ],
    [
      "a glob with an alternative after a pipe",
      'import.meta.glob("./s/*.ts|s/*.css");',
      ["src/a.ts:1 imports the sheets matching ./s/*.ts|s/*.css"],
    ],
    [
      "a glob with a quoted extension",
      "import.meta.glob('./s/*.\"css\"');",
      ['src/a.ts:1 imports the sheets matching ./s/*."css"'],
    ],
    [
      "a glob matched in any case",
      'import.meta.glob("./s/*.CSS", { caseSensitive: false });',
      ["src/a.ts:1 imports the sheets matching ./s/*.CSS"],
    ],
    [
      "a glob whose case option is unknown",
      'import.meta.glob("./s/*.CSS", { caseSensitive: flag });',
      ["src/a.ts:1 imports the sheets matching ./s/*.CSS"],
    ],
    [
      "a template whose hole holds a constant extension",
      'const e = "css"; await import(`./a.${e}`);',
      ["src/a.ts:1 imports the sheet ./a.css"],
    ],
    [
      "a glob of more than 1024 alternatives, unread",
      `import.meta.glob("./s/${"{a,b}".repeat(11)}.ts");`,
      [`src/a.ts:1 imports the sheets matching ./s/${"{a,b}".repeat(11)}.ts`],
    ],
    [
      "a glob of a range",
      'import.meta.glob("./s/*.{c..s}ss");',
      ["src/a.ts:1 imports the sheets matching ./s/*.{c..s}ss"],
    ],
    [
      "a glob of a range written high to low",
      'import.meta.glob("./s/*.{s..c}ss");',
      ["src/a.ts:1 imports the sheets matching ./s/*.{s..c}ss"],
    ],
    [
      "a glob on a later line",
      'const a = 1;\nconst s = import.meta.glob(\n  "./*.less",\n);',
      ["src/a.ts:2 imports the sheets matching ./*.less"],
    ],
  ];
  it.each(quoted)("quotes %s", (_, text, want) => {
    expect(
      checkSource(A, text, { stylesheet: "src/app.css" }).map((f) => `${f.where} ${f.detail}`),
    ).toEqual(want);
  });

  it("reports the entry's import when no entry is named", () => {
    expect(spelled(A, 'import "./app.css";')).toEqual(["css src/a.ts:1"]);
  });

  it("reads a page's module script", () => {
    expect(spelled(HTML, '<script type="module">import "./own.css";</script>')).toEqual([
      "css index.html:1",
    ]);
  });
});

// HTML whitespace is tab, LF, FF, CR and space; an NBSP or another Unicode
// space is part of a name or an unquoted value:
// https://infra.spec.whatwg.org/#ascii-whitespace
describe("checkSource, HTML whitespace", () => {
  const rows: Row[] = [
    [
      "an unquoted class an NBSP runs through, on a page",
      HTML,
      "<main class=cp-stack\u00a0app-a>x</main>",
      ["class index.html:1"],
    ],
    [
      "an unquoted class an NBSP runs through, in a template",
      PATH,
      "const t = `<p class=cp-stack\u00a0app-a>`;",
      [`class ${PATH}:1`],
    ],
    [
      "an unquoted class an ideographic space runs through",
      HTML,
      "<main class=cp-stack\u3000app-a>x</main>",
      ["class index.html:1"],
    ],
    ["an unquoted class an FF ends", HTML, "<main class=cp-stack\fcp-grid>x</main>", []],
    ["a quoted class an FF splits", HTML, '<main class="cp-stack\fcp-grid">x</main>', []],
    ["a tag name an NBSP runs through", HTML, '<main\u00a0class="app-a">x</main>', []],
    ["an attribute name an NBSP runs through", HTML, '<p data-x\u00a0class="app-a">', []],
    ["an attribute name an NBSP ends", HTML, '<p class\u00a0="app-a">', []],
    ["a tag's text an NBSP starts", PATH, 'const a = "\u00a0class=app-a";', []],
    ["a tag's text whose attribute name an NBSP ends", PATH, 'const a = "class\u00a0=app-a";', []],
    [
      "a script whose type an NBSP starts, which is no script",
      HTML,
      '<script type="\u00a0module">n.className = "app-a";</script>',
      [],
    ],
    [
      "a script whose type an FF starts",
      HTML,
      '<script type="\fmodule">n.className = "app-a";</script>',
      ["class index.html:1"],
    ],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, elements", () => {
  it("reports an element the app defines", () => {
    expect(rules('customElements.define("app-card", Card);')).toEqual([`element ${PATH}:1`]);
  });
});

describe("checkSource on a screen", () => {
  it("passes a screen drawn with the library's classes and its own seed properties", () => {
    const screen = [
      'import { el } from "@cplieger/reactive/dom";',
      "",
      "export function library(items: readonly string[]): HTMLElement {",
      '  const list = el("ul", { class: "cp-list" });',
      "  for (const item of items) {",
      '    list.append(el("li", {}, el("span", { class: "cp-cell-stack" }, item)));',
      "  }",
      '  const track = el("div", { class: "cp-stack", "data-gap": "sm" }, list);',
      '  track.style.setProperty("--cp-track-at", "40%");',
      '  track.classList.toggle("cp-stack", true);',
      "  return track;",
      "}",
    ].join("\n");
    expect(found(screen)).toEqual([]);
  });

  const pages = ["docs/system", "templates"].flatMap((dir) =>
    readdirSync(join(ROOT, dir))
      .filter((f) => f.endsWith(".html"))
      .map((f) => `${dir}/${f}`),
  );

  it("finds ui's reference pages and templates", () => {
    expect(pages).toEqual(
      expect.arrayContaining(["docs/system/library.html", "templates/app.html"]),
    );
  });

  it.each(pages)("passes ui's page %s", (page) => {
    expect(checkSource(page, readFileSync(join(ROOT, page), "utf8"))).toEqual([]);
  });
});
