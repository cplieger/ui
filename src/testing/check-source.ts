import type { Finding } from "./finding.js";
import { ICONS, STYLE_PROPERTIES, SYSTEM_CLASSES } from "./lists.gen.js";

const KEYWORDS = new Set([
  "return",
  "typeof",
  "instanceof",
  "in",
  "of",
  "new",
  "delete",
  "void",
  "throw",
  "case",
  "do",
  "else",
  "yield",
  "await",
]);

/** Whether a `/` after `out` opens a regex rather than divides, by the code
 *  before it: https://tc39.es/ecma262/#sec-ecmascript-language-lexical-grammar */
function opensRegex(out: string): boolean {
  const before = /(\S)\s*$/.exec(out)?.[1];
  if (before === undefined) {
    return true;
  }
  if (/[\w$]/.test(before)) {
    return KEYWORDS.has(/([\w$]+)\s*$/.exec(out)?.[1] ?? "");
  }
  return !/[)\]"'`]/.test(before);
}

/** `src` with each comment and regex body blanked, newlines kept, so every
 *  offset and line stays where it was. Strings and templates are kept, so a
 *  `//` inside one is no comment; `strings` blanks their text too, keeping
 *  the quotes and each `${…}`'s code. */
function blankCode(src: string, strings = false): string {
  let out = "";
  let k = 0;
  let depth = 0;
  // The brace depth at which each open `${` closes.
  const open: number[] = [];
  const take = (end: number) => {
    out += src.slice(k, end);
    k = end;
  };
  const blank = (end: number) => {
    out += src.slice(k, end).replace(/[^\n]/g, " ");
    k = end;
  };
  const quasi = () => {
    let j = k;
    while (j < src.length && src[j] !== "`" && !(src[j] === "$" && src[j + 1] === "{")) {
      j += src[j] === "\\" ? 2 : 1;
    }
    (strings ? blank : take)(Math.min(j, src.length));
    if (src[j] === "`") {
      take(j + 1);
    } else {
      take(Math.min(j + 2, src.length));
      open.push(depth++);
    }
  };
  while (k < src.length) {
    const c = src[k];
    const next = src[k + 1];
    if (c === "/" && next === "/") {
      const end = src.indexOf("\n", k);
      blank(end === -1 ? src.length : end);
    } else if (c === "/" && next === "*") {
      const end = src.indexOf("*/", k + 2);
      blank(end === -1 ? src.length : end + 2);
    } else if (c === '"' || c === "'") {
      let j = k + 1;
      while (j < src.length && src[j] !== c && src[j] !== "\n") {
        j += src[j] === "\\" ? 2 : 1;
      }
      if (strings) {
        take(k + 1);
        blank(Math.min(j, src.length));
      }
      take(Math.min(j + 1, src.length));
    } else if (c === "`") {
      take(k + 1);
      quasi();
    } else if (c === "/" && opensRegex(out)) {
      let j = k + 1;
      let inClass = false;
      while (j < src.length && src[j] !== "\n" && (src[j] !== "/" || inClass)) {
        inClass = src[j] === "[" ? true : src[j] === "]" ? false : inClass;
        j += src[j] === "\\" ? 2 : 1;
      }
      take(k + 1);
      blank(Math.min(j, src.length));
    } else if (c === "}" && open.at(-1) === depth - 1) {
      open.pop();
      depth--;
      take(k + 1);
      quasi();
    } else {
      depth += c === "{" ? 1 : c === "}" ? -1 : 0;
      take(k + 1);
    }
  }
  return out;
}

interface Literal {
  readonly value: string;
  readonly end: number;
}

/** The string, template or HTML attribute value that opens at `at`, its
 *  quote escaped or not, or undefined when none does. */
function literalAt(code: string, at: number): Literal | undefined {
  const escaped = code[at] === "\\";
  const quote = code[escaped ? at + 1 : at];
  if (quote !== '"' && quote !== "'" && quote !== "`") {
    return undefined;
  }
  const from = at + (escaped ? 2 : 1);
  for (let j = from; j < code.length; j++) {
    if (escaped ? code[j] === "\\" && code[j + 1] === quote : code[j] === quote) {
      return { value: code.slice(from, j), end: j + (escaped ? 2 : 1) };
    }
    j += !escaped && code[j] === "\\" ? 1 : 0;
  }
  return undefined;
}

/** Whether the expression ends right after `end`, so a literal is the whole
 *  value and no `+`, `?:` or `||` computes another. A newline ends it unless
 *  the next line opens with an operator, which continues it:
 *  https://tc39.es/ecma262/#sec-automatic-semicolon-insertion */
function endsAt(code: string, end: number): boolean {
  return /^[ \t]*(?:[,;)}\]>]|\n(?!\s*[-+*/%?:|&.=<([`])|$)/.test(code.slice(end));
}

const skipSpace = (code: string, at: number): number =>
  at + (/^\s*/.exec(code.slice(at))?.[0].length ?? 0);

/** The text of the form at `at` up to its statement's end, for a finding. */
const snippet = (code: string, at: number): string =>
  (code.slice(at, at + 60).split(/[;\n]/)[0] ?? "").trim();

/** A class list's tokens, each `${…}` one token, since its value is computed. */
const tokens = (list: string): string[] =>
  list
    .replace(/\$\{[^}]*\}/g, (s) => ` ${s.replace(/\s+/g, "")} `)
    .split(/\s+/)
    .filter((t) => t !== "");

/** The literal arguments of the call whose `(` is at `at`, `count` of them at
 *  most, or undefined when one of them is no literal. */
function literalArgs(code: string, at: number, count: number): string[] | undefined {
  const out: string[] = [];
  let k = skipSpace(code, at + 1);
  while (out.length < count && code[k] !== ")") {
    const lit = literalAt(code, k);
    if (lit === undefined) {
      return undefined;
    }
    out.push(lit.value);
    k = skipSpace(code, lit.end);
    if (code[k] !== "," && code[k] !== ")") {
      return undefined;
    }
    k = skipSpace(code, code[k] === "," ? k + 1 : k);
  }
  return out;
}

/** The index of the bracket that encloses `at`, or -1 at the top level, in
 *  code whose literals' text is blanked, so a bracket in a string counts none. */
function opener(code: string, at: number): number {
  let depth = 0;
  for (let k = at - 1; k >= 0; k--) {
    const c = code[k] ?? "";
    if (")]}".includes(c)) {
      depth++;
    } else if ("([{".includes(c)) {
      if (depth === 0) {
        return k;
      }
      depth--;
    }
  }
  return -1;
}

/** The index of the bracket that closes the one at `open`, or the text's end,
 *  in code whose literals' text is blanked. */
function closing(code: string, open: number): number {
  let depth = 0;
  for (let k = open; k < code.length; k++) {
    if ("([{".includes(code[k] ?? "")) {
      depth++;
    } else if (")]}".includes(code[k] ?? "") && --depth === 0) {
      return k;
    }
  }
  return code.length;
}

/** The token that ends right before `at`: a word, `=>`, `...` or one character. */
const tokenBefore = (code: string, at: number): string =>
  /(?:[\w$]+|=>|\.\.\.|\S)$/.exec(code.slice(0, at).trimEnd())?.[0] ?? "";

/** Whether the object or array opened at `open` is a destructuring pattern or
 *  sits in one: a declaration, an assignment target, a for-of or for-in head,
 *  a parameter list, or an import or export list. */
function inPattern(code: string, open: number): boolean {
  if (/^(?:const|let|var|import|export|type)$/.test(tokenBefore(code, open))) {
    return true;
  }
  if (/^\s*(?:=(?![=>])|(?:of|in)\b)/.test(code.slice(closing(code, open) + 1))) {
    return true;
  }
  const outer = opener(code, open);
  if (outer < 0) {
    return false;
  }
  if (code[outer] === "(") {
    return (
      !inConditional(code, outer) &&
      /^\s*(?:=>|\{|:[^;\n?]*?(?:=>|\{))/.test(code.slice(closing(code, outer) + 1))
    );
  }
  return inPattern(code, outer);
}

/** Whether the `?` at `k` is a conditional's, not `?.`, `??`, `??=` or an
 *  optional name's `?:`, `?,` or `?)`. */
const isConditional = (code: string, k: number): boolean =>
  code[k] === "?" && code[k - 1] !== "?" && !/^\?\s*(?:\.(?!\d)|[?:,)=])/.test(code.slice(k));

/** Whether `at` sits in a conditional's arm: a `?` that no `:` has closed
 *  stands between it and the bracket that encloses it. */
function inConditional(code: string, at: number): boolean {
  let open = 0;
  let depth = 0;
  for (let k = opener(code, at) + 1; k < at; k++) {
    const c = code[k] ?? "";
    if ("([{".includes(c)) {
      depth++;
    } else if (")]}".includes(c)) {
      depth--;
    } else if (depth === 0 && c === ";") {
      open = 0;
    } else if (depth === 0 && isConditional(code, k)) {
      open++;
    } else if (depth === 0 && c === ":" && open > 0) {
      open--;
    }
  }
  return open > 0;
}

/** Whether the `{` at `open` is a type rather than an object: an interface's
 *  or class's body, a type alias, a type argument, an `as` or `satisfies`
 *  type, a member of one of those, or an annotation's type. */
function isType(code: string, open: number): boolean {
  const before = code.slice(0, open);
  if (
    /\b(?:interface\s+[\w$]+|class\b(?:\s+[\w$]+)?)[^{};()]*$/.test(before) ||
    /\btype\s+[\w$]+\s*(?:<[^<>]*>\s*)?=\s*$/.test(before) ||
    /(?:<|(?<![|&])[|&]|\b(?:as|satisfies|extends|keyof)|=>)\s*$/.test(before)
  ) {
    return true;
  }
  const colon = before.trimEnd().length - 1;
  if (code[colon] !== ":" || inConditional(code, colon)) {
    return false;
  }
  // A colon after `)` opens a return type, and one in a declaration's binding
  // or a parameter list opens an annotation.
  const outer = opener(code, colon);
  if (
    /\)\s*$/.test(before.slice(0, colon)) ||
    /\b(?:const|let|var)\s+(?:[\w$]+|\{[^{}]*\}|\[[^[\]]*\])\s*$/.test(before.slice(0, colon)) ||
    code[outer] !== "{"
  ) {
    return true;
  }
  return isType(code, outer);
}

/** How many arguments the call whose arguments start at `from` passes. */
function argumentCount(code: string, from: number): number {
  let depth = 0;
  let count = 0;
  for (let k = from; k < code.length; k++) {
    const c = code[k] ?? "";
    const lit = literalAt(code, k);
    if (lit !== undefined) {
      count = Math.max(count, 1);
      k = lit.end - 1;
    } else if ("([{".includes(c)) {
      depth++;
    } else if (")]}".includes(c)) {
      if (depth-- === 0) {
        return count;
      }
    } else if (c === "," && depth === 0) {
      count++;
    } else if (!/\s/.test(c)) {
      count = Math.max(count, 1);
    }
  }
  return count;
}

/** The words `Intl`'s formats and ui's relative time take as a `style`
 *  option, which is no inline style. */
const FORMAT_STYLE = /^\s*["'](?:long|short|narrow|decimal|percent|unit|currency)["']/;

/** Reports each plain-form write in an app's source that steps outside the
 *  design language, as docs/testing/testing.md lists them; `path` ending in
 *  `.html` is read as a page. A value that is no literal is a finding. */
export function checkSource(path: string, text: string): readonly Finding[] {
  const page = path.endsWith(".html");
  const code = page
    ? text.replace(/<!--[\s\S]*?(?:-->|$)/g, (s) => s.replace(/[^\n]/g, " "))
    : blankCode(text);
  // The brackets and keys of the code, with no literal's text among them.
  const bare = page ? code : blankCode(text, true);
  const found: { at: number; finding: Finding }[] = [];
  const report = (at: number, rule: Finding["rule"], detail: string) => {
    const line = code.slice(0, at).split("\n").length;
    found.push({ at, finding: { rule, where: `${path}:${String(line)}`, detail } });
  };
  const classes = (at: number, list: string) => {
    for (const t of tokens(list)) {
      if (t.startsWith("${")) {
        report(at, "class", `a class the check cannot read: ${t}`);
      } else if (!SYSTEM_CLASSES.has(t)) {
        report(at, "class", `class "${t}" is not in the stylesheet`);
      }
    }
  };
  const icon = (at: number, value: string) => {
    if (!ICONS.has(value)) {
      report(at, "icon", `glyph "${value}" is not one of ui's icons`);
    }
  };
  /** The literal value at `from`, or a finding that the check cannot read it. */
  const value = (at: number, from: number, what: string, read: (v: string) => void) => {
    const lit = literalAt(code, from);
    if (lit !== undefined && endsAt(code, lit.end)) {
      read(lit.value);
    } else {
      report(
        at,
        what === "glyph" ? "icon" : "class",
        `a ${what} the check cannot read: ${snippet(code, at)}`,
      );
    }
  };

  for (const m of code.matchAll(/(?<=\s)class\s*=(?!=)\s*/g)) {
    const lit = literalAt(code, m.index + m[0].length);
    if (lit === undefined) {
      report(m.index, "class", "a class attribute that is not quoted");
    } else {
      classes(m.index, lit.value);
    }
  }
  for (const m of code.matchAll(
    /\bclassName\s*(?::|\+?=(?!=))\s*|(?<![\w$.-])(?:class|(["'])class\1)\s*:(?!:)\s*/g,
  )) {
    value(m.index, m.index + m[0].length, "class", (v) => {
      classes(m.index, v);
    });
  }
  for (const m of code.matchAll(/\bsetAttribute\(\s*(["'])(class|data-cp-icon)\1\s*,\s*/g)) {
    const glyph = m[2] === "data-cp-icon";
    const read = glyph ? icon : classes;
    value(m.index, m.index + m[0].length, glyph ? "glyph" : "class", (v) => {
      read(m.index, v);
    });
  }
  for (const m of code.matchAll(/\bclassList\s*\??\.\s*(add|remove|toggle|replace)\s*\(/g)) {
    const args = literalArgs(code, m.index + m[0].length - 1, m[1] === "toggle" ? 1 : Infinity);
    if (args === undefined) {
      report(m.index, "class", `a class the check cannot read: ${snippet(code, m.index)}`);
    } else {
      args.forEach((a) => {
        classes(m.index, a);
      });
    }
  }
  for (const m of code.matchAll(/(?<=\s)data-cp-icon\s*=\s*/g)) {
    const lit = literalAt(code, m.index + m[0].length);
    if (lit === undefined) {
      report(m.index, "icon", "a data-cp-icon attribute that is not quoted");
    } else {
      icon(m.index, lit.value);
    }
  }
  for (const m of code.matchAll(
    /\bdataset\s*(?:\.\s*cpIcon|\[\s*(["'])cpIcon\1\s*\])\s*=(?!=)\s*|(["'])data-cp-icon\2\s*:\s*/g,
  )) {
    value(m.index, m.index + m[0].length, "glyph", (v) => {
      icon(m.index, v);
    });
  }

  for (const m of code.matchAll(/\.\s*style\b(?:\s*\??\.\s*(\w+)\s*\(\s*)?/g)) {
    const name = m[1] === undefined ? undefined : literalAt(code, m.index + m[0].length)?.value;
    const allowed =
      m[1] === "getPropertyValue" ||
      ((m[1] === "setProperty" || m[1] === "removeProperty") &&
        name !== undefined &&
        name.startsWith("--") &&
        name !== "--cp-icon-image" &&
        STYLE_PROPERTIES.has(name));
    if (!allowed) {
      report(m.index, "style", `an inline style write: ${snippet(code, m.index)}`);
    }
  }
  for (const m of code.matchAll(/(?<![\w$-])(?:style|(["'])style\1)\s*:(?!:)/g)) {
    const open = opener(bare, m.index);
    if (
      bare[m.index] !== " " &&
      !(bare[open] === "{" && isType(bare, open)) &&
      !FORMAT_STYLE.test(code.slice(m.index + m[0].length))
    ) {
      report(m.index, "style", `an inline style write: ${snippet(code, m.index)}`);
    }
  }
  // A shorthand `{ style }` in an object literal writes the name's value; one
  // in a block, a body or a destructuring pattern writes none.
  for (const m of bare.matchAll(/(?<=[{,]\s*)style\s*(?=[,}])/g)) {
    const open = opener(bare, m.index);
    if (
      bare[open] === "{" &&
      /^(?:[(,=:[?|&!]|\.\.\.|return|yield|await|default)$/.test(tokenBefore(bare, open)) &&
      !inPattern(bare, open)
    ) {
      report(m.index, "style", `an inline style write: ${snippet(code, m.index)}`);
    }
  }
  for (const re of [
    /\bsetAttribute\(\s*["']style["']/g,
    /(?<=\s)style=/g,
    /\bcssText\b/g,
    /\battributeStyleMap\b/g,
  ]) {
    for (const m of code.matchAll(re)) {
      report(m.index, "style", `an inline style write: ${m[0]}`);
    }
  }

  for (const [re, detail] of [
    [/\binsertRule\s*\(/g, "a rule inserted into a sheet"],
    [/\bnew\s+CSSStyleSheet\b/g, "a sheet the app constructs"],
    [/\badoptedStyleSheets\b/g, "a sheet the app adopts"],
    [/<style[\s>]|\bcreateElement\(\s*["']style["']/g, "a <style> element"],
  ] as const) {
    for (const m of code.matchAll(re)) {
      report(m.index, "css", detail);
    }
  }
  for (const m of code.matchAll(/\bcustomElements\s*\.\s*define\s*\(/g)) {
    report(m.index, "element", "defines a custom element");
  }
  const windows = new Set<number>();
  for (const re of [
    /(?<![\w$])(?:window|self|globalThis|defaultView)\s*\??\.\s*(parent|top|opener|frameElement|open)\b/dg,
    /(?<![\w$])(?:window|self|globalThis)\s*\[\s*["'](parent|top|opener|frameElement|open)["']\s*\]/dg,
    /(?<![\w$]|\.\s*)(frameElement)\b(?!\s*:)/dg,
    /\{[^{}]*?(?<![\w$])(parent|top|opener|frameElement|open)\b[^{}]*\}\s*=\s*(?:window|self|globalThis)\b/dg,
  ]) {
    for (const m of code.matchAll(re)) {
      const name = m[1] ?? "";
      const at = m.indices?.[1]?.[0] ?? m.index;
      if (!windows.has(at)) {
        windows.add(at);
        report(at, "window", `reaches another window: ${name}`);
      }
    }
  }
  // Document.open with three arguments opens a window; with fewer it reopens
  // this document: https://html.spec.whatwg.org/multipage/dynamic-markup-insertion.html#dom-document-open-window
  for (const m of code.matchAll(/\bdocument\s*\.\s*open\s*\(/g)) {
    if (argumentCount(code, m.index + m[0].length) >= 3) {
      report(m.index, "window", "reaches another window: open");
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.finding);
}
