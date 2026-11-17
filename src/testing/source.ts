/** How a source writes a class, a style, a glyph or an element, reaches
 *  another window or uses a secure-context member; `value` is the class,
 *  property, glyph, element or member, `""` when there is none. */
type Form =
  | "class"
  | "icon"
  | "window"
  | "secure"
  | "template-style"
  | "key-style"
  | "css-text"
  | "attribute-style"
  | "sheet"
  | "insert-rule"
  | "style-element"
  | "property"
  | "element";

export interface Hit {
  readonly form: Form;
  readonly line: number;
  readonly value: string;
  /** The element a class is written on, when the source names it. */
  readonly tag?: string;
}

/** The tokens from `from` up to `to`, `to` left out. */
interface Range {
  readonly from: number;
  readonly to: number;
}

interface Hole {
  /** Where its `${` starts and where its `}` ends, in the text. */
  readonly from: number;
  readonly to: number;
  readonly tokens: Range;
}

interface Literal {
  /** The opening quote. */
  readonly start: number;
  /** After the closing quote. */
  readonly end: number;
  /** The text between the quotes, each `${…}` filled with `\0` so an index
   *  into it is still an index into the source. */
  readonly body: string;
  readonly holes: readonly Hole[];
  /** An HTML page's text, whose backslashes are not escapes. */
  readonly page?: true;
}

interface Token {
  readonly kind: "name" | "number" | "string" | "template" | "regex" | "punct";
  readonly text: string;
  readonly at: number;
  /** A line break comes before it. */
  readonly nl: boolean;
  /** A template's piece: `whole` holds no `${`, `head` ends at the first,
   *  `middle` runs between two, `tail` closes it. */
  readonly part?: "whole" | "head" | "middle" | "tail";
}

interface Lexed {
  readonly tokens: readonly Token[];
  /** Each opening bracket's partner, and each template head's tail. */
  readonly match: ReadonlyMap<number, number>;
  /** Each string and template, by its first token. */
  readonly literals: ReadonlyMap<number, Literal>;
}

/** A template the lexer is inside a `${…}` of. */
interface Template {
  readonly head: number;
  readonly start: number;
  readonly holes: Hole[];
  hole: number;
  first: number;
  depth: number;
}

const PUNCTUATORS = [
  ">>>=",
  "...",
  "===",
  "!==",
  "**=",
  "<<=",
  ">>=",
  ">>>",
  "&&=",
  "||=",
  "??=",
  "=>",
  "==",
  "!=",
  "<=",
  ">=",
  "&&",
  "||",
  "??",
  "?.",
  "++",
  "--",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "&=",
  "|=",
  "^=",
  "**",
  "<<",
  ">>",
];
// A `/` after one of these words opens a regular expression.
const BEFORE_EXPRESSION = new Set([
  "return",
  "typeof",
  "case",
  "do",
  "else",
  "in",
  "of",
  "void",
  "yield",
  "await",
  "delete",
  "throw",
  "new",
  "instanceof",
]);
const CONTROL = new Set(["if", "while", "for", "with", "switch"]);
const OPERATOR_WORDS = new Set([
  ...BEFORE_EXPRESSION,
  ...CONTROL,
  "as",
  "satisfies",
  "extends",
  "keyof",
  "const",
  "let",
  "var",
  "import",
  "export",
  "function",
  "class",
  "try",
  "catch",
  "finally",
]);
const LINE_BREAK = /[\n\r\u2028\u2029]/;
const IDENT_START = /[A-Za-z_$#\u0080-\uffff]/;
const IDENT_PART = /[\w$\u0080-\uffff]/;
const NUMBER = /(?:\d\w*(?:\.\d*)?|\.\d\w*)(?:[eE][+-]?\d+)?/y;
const OPENS = new Set(["(", "[", "{"]);
const CLOSES: ReadonlyMap<string, string> = new Map([
  [")", "("],
  ["]", "["],
  ["}", "{"],
]);

const isPunct = (t: Token | undefined, text: string): boolean =>
  t?.kind === "punct" && t.text === text;
const isWord = (t: Token | undefined, text: string): boolean =>
  t?.kind === "name" && t.text === text;
const isDot = (t: Token | undefined): boolean => isPunct(t, ".") || isPunct(t, "?.");

/** The tokens of TypeScript `text`; `classic` reads a classic script's
 *  HTML-like comments. */
function lex(text: string, classic: boolean): Lexed {
  const tokens: Token[] = [];
  const match = new Map<number, number>();
  const literals = new Map<number, Literal>();
  const open: Template[] = [];
  // Whether each open `(` heads an if, while, for or with, after whose `)` a
  // `/` opens a regular expression.
  const parens: boolean[] = [];
  let nl = false;
  let regex = true;
  const push = (token: Omit<Token, "nl">): void => {
    tokens.push({ ...token, nl });
    nl = false;
  };
  const lineEnd = (k: number): number => {
    let j = k;
    while (j < text.length && !LINE_BREAK.test(text[j] ?? "")) {
      j++;
    }
    return j;
  };
  // `start` is the backtick, or the `}` that ends `t`'s current `${…}`.
  const template = (start: number, t?: Template): number => {
    let k = start + 1;
    while (k < text.length && text[k] !== "`" && !(text[k] === "$" && text[k + 1] === "{")) {
      k += text[k] === "\\" ? 2 : 1;
    }
    const closes = text[k] !== "$";
    const stop = Math.min(closes ? k + 1 : k + 2, text.length);
    if (t !== undefined) {
      t.holes.push({ from: t.hole, to: start + 1, tokens: { from: t.first, to: tokens.length } });
    }
    const index = tokens.length;
    const current = t ?? { head: index, start, holes: [], hole: 0, first: 0, depth: 0 };
    const part = t === undefined ? (closes ? "whole" : "head") : closes ? "tail" : "middle";
    push({ kind: "template", text: text.slice(start, stop), at: start, part });
    if (closes) {
      const body = text.slice(current.start + 1, Math.min(k, text.length)).split("");
      for (const h of current.holes) {
        body.fill("\0", h.from - current.start - 1, h.to - current.start - 1);
      }
      literals.set(current.head, {
        start: current.start,
        end: stop,
        body: body.join(""),
        holes: current.holes,
      });
      if (t !== undefined) {
        match.set(current.head, index);
      }
    } else {
      current.hole = k;
      current.first = tokens.length;
      current.depth = 0;
      open.push(current);
    }
    regex = !closes;
    return stop;
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i] ?? "";
    const next = text[i + 1] ?? "";
    if (LINE_BREAK.test(c)) {
      nl = true;
      i++;
      continue;
    }
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === "/" && next === "/") {
      i = lineEnd(i);
      continue;
    }
    if (c === "/" && next === "*") {
      const close = text.indexOf("*/", i + 2);
      const stop = close === -1 ? text.length : close + 2;
      if (LINE_BREAK.test(text.slice(i, stop))) {
        nl = true;
      }
      i = stop;
      continue;
    }
    // https://tc39.es/ecma262/#sec-html-like-comments
    const lineStart = nl || tokens.length === 0;
    if (classic && (text.startsWith("<!--", i) || (lineStart && text.startsWith("-->", i)))) {
      i = lineEnd(i);
      continue;
    }
    if (c === '"' || c === "'") {
      let k = i + 1;
      while (k < text.length && text[k] !== c && !LINE_BREAK.test(text[k] ?? "")) {
        k += text[k] === "\\" ? 2 : 1;
      }
      const stop = Math.min(text[k] === c ? k + 1 : k, text.length);
      literals.set(tokens.length, {
        start: i,
        end: stop,
        body: text.slice(i + 1, Math.min(k, text.length)),
        holes: [],
      });
      push({ kind: "string", text: text.slice(i, stop), at: i });
      regex = false;
      i = stop;
      continue;
    }
    if (c === "`") {
      i = template(i);
      continue;
    }
    const t = open.at(-1);
    if (c === "}" && t?.depth === 0) {
      open.pop();
      i = template(i, t);
      continue;
    }
    if (c === "/" && regex) {
      let k = i + 1;
      let inClass = false;
      while (k < text.length && !LINE_BREAK.test(text[k] ?? "") && (inClass || text[k] !== "/")) {
        if (text[k] === "\\") {
          k++;
        } else if (text[k] === "[") {
          inClass = true;
        } else if (text[k] === "]") {
          inClass = false;
        }
        k++;
      }
      k++;
      while (IDENT_PART.test(text[k] ?? "")) {
        k++;
      }
      push({ kind: "regex", text: text.slice(i, k), at: i });
      regex = false;
      i = k;
      continue;
    }
    if (IDENT_START.test(c)) {
      let k = i + 1;
      while (IDENT_PART.test(text[k] ?? "")) {
        k++;
      }
      const word = text.slice(i, k);
      regex = !isDot(tokens.at(-1)) && BEFORE_EXPRESSION.has(word);
      push({ kind: "name", text: word, at: i });
      i = k;
      continue;
    }
    if (/\d/.test(c) || (c === "." && /\d/.test(next))) {
      NUMBER.lastIndex = i;
      NUMBER.test(text);
      const k = Math.max(NUMBER.lastIndex, i + 1);
      push({ kind: "number", text: text.slice(i, k), at: i });
      regex = false;
      i = k;
      continue;
    }
    let p = PUNCTUATORS.find((q) => text.startsWith(q, i)) ?? c;
    if (p === "?." && /\d/.test(text[i + 2] ?? "")) {
      p = "?";
    }
    const prev = tokens.at(-1);
    if (p === "(") {
      parens.push(
        prev?.kind === "name" &&
          ((CONTROL.has(prev.text) && !isDot(tokens.at(-2))) ||
            (prev.text === "await" && isWord(tokens.at(-2), "for"))),
      );
    }
    if (t !== undefined && (p === "{" || p === "}")) {
      t.depth += p === "{" ? 1 : -1;
    }
    regex = p === ")" ? parens.pop() === true : p !== "]" && p !== "++" && p !== "--";
    push({ kind: "punct", text: p, at: i });
    i += p.length;
  }
  const stack: number[] = [];
  tokens.forEach((tk, k) => {
    if (tk.kind !== "punct") {
      return;
    }
    const want = CLOSES.get(tk.text);
    if (want === undefined) {
      if (OPENS.has(tk.text)) {
        stack.push(k);
      }
      return;
    }
    const at = stack.findLastIndex((o) => tokens[o]?.text === want);
    if (at !== -1) {
      match.set(stack[at] ?? 0, k);
      stack.length = at;
    }
  });
  return { tokens, match, literals };
}

const end = (u: Lexed, k: number): number => u.match.get(k) ?? k;
const skip = (u: Lexed, k: number): number => end(u, k) + 1;

function endsOperand(t: Token): boolean {
  switch (t.kind) {
    case "name":
      return !OPERATOR_WORDS.has(t.text);
    case "punct":
      return (
        t.text === ")" || t.text === "]" || t.text === "}" || t.text === "++" || t.text === "--"
      );
    case "template":
      return t.part === "whole" || t.part === "tail";
    case "number":
    case "string":
    case "regex":
      return true;
  }
}

/** Whether `t` carries the expression before it over a line break, so no
 *  semicolon is inserted there (ECMA-262, automatic semicolon insertion). */
function continues(t: Token): boolean {
  switch (t.kind) {
    case "name":
      return (
        t.text === "in" || t.text === "instanceof" || t.text === "as" || t.text === "satisfies"
      );
    case "punct":
      return !["{", "!", "~", "++", "--"].includes(t.text);
    case "template":
      return true;
    case "number":
    case "string":
    case "regex":
      return false;
  }
}

/** Where the expression from `from` ends: a top-level `,` or `;`, a closing
 *  bracket or template piece, or a line break that ends the statement. */
function exprEnd(u: Lexed, from: number, limit = u.tokens.length): number {
  let last: Token | undefined;
  for (let k = from; k < limit; k = skip(u, k)) {
    const t = u.tokens[k];
    if (t === undefined) {
      return limit;
    }
    if (t.kind === "punct" && [")", "]", "}", ",", ";"].includes(t.text)) {
      return k;
    }
    if (t.part === "middle" || t.part === "tail") {
      return k;
    }
    if (t.nl && last !== undefined && endsOperand(last) && !continues(t)) {
      return k;
    }
    last = u.tokens[end(u, k)];
  }
  return limit;
}

/** The top-level items between the bracket at `open` and its partner. */
function list(u: Lexed, open: number): Range[] {
  const close = end(u, open);
  const out: Range[] = [];
  let from = open + 1;
  for (let k = from; k < close; k = skip(u, k)) {
    if (isPunct(u.tokens[k], ",")) {
      if (k > from) {
        out.push({ from, to: k });
      }
      from = k + 1;
    }
  }
  if (close > from) {
    out.push({ from, to: close });
  }
  return out;
}

const ESCAPES: ReadonlyMap<string, string> = new Map([
  ["n", "\n"],
  ["t", "\t"],
  ["r", "\r"],
  ["b", "\b"],
  ["f", "\f"],
  ["v", "\v"],
  ["0", "\0"],
]);

/** A string literal's value: https://tc39.es/ecma262/#sec-literals-string-literals */
function unescape(body: string): string {
  return body.replace(
    /\\(?:u\{([\da-fA-F]+)\}|u([\da-fA-F]{4})|x([\da-fA-F]{2})|(\r\n|[\s\S]))/g,
    (_, braced?: string, u4?: string, x2?: string, c?: string) => {
      const code = parseInt(braced ?? u4 ?? x2 ?? "", 16);
      if (!Number.isNaN(code)) {
        return code <= 0x10ffff ? String.fromCodePoint(code) : "";
      }
      const char = c ?? "";
      return ESCAPES.get(char) ?? (LINE_BREAK.test(char) ? "" : char);
    },
  );
}

const valueOf = (l: Literal): string => (l.page === true ? l.body : unescape(l.body));

const REFERENCES: ReadonlyMap<string, string> = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", "\u00a0"],
]);

/** `text` with its character references decoded, and for each decoded unit
 *  the offset in `text` it came from, plus one for the end. Named
 *  references outside `REFERENCES` are kept as written. */
function decode(text: string): { readonly text: string; readonly origin: readonly number[] } {
  let out = "";
  const origin: number[] = [];
  let last = 0;
  const copy = (to: number) => {
    out += text.slice(last, to);
    for (let k = last; k < to; k++) {
      origin.push(k);
    }
  };
  for (const m of text.matchAll(/&(?:#(\d+)|#[xX]([\da-fA-F]+)|([A-Za-z]+));/g)) {
    const code = m[1] !== undefined ? Number(m[1]) : m[2] !== undefined ? parseInt(m[2], 16) : NaN;
    // https://html.spec.whatwg.org/multipage/parsing.html#numeric-character-reference-end-state
    const value = Number.isNaN(code)
      ? REFERENCES.get(m[3] ?? "")
      : code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
        ? String.fromCodePoint(code)
        : "\ufffd";
    if (value === undefined) {
      continue;
    }
    copy(m.index);
    out += value;
    origin.push(...Array<number>(value.length).fill(m.index));
    last = m.index + m[0].length;
  }
  copy(text.length);
  origin.push(text.length);
  return { text: out, origin };
}

/** The kebab-case CSS name of a `CSSStyleDeclaration` key. */
function kebab(key: string): string {
  if (key.startsWith("--")) {
    return key;
  }
  if (key === "cssFloat") {
    return "float";
  }
  const name = key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  return /^(webkit|moz|ms)-/.test(name) ? `-${name}` : name;
}

type Global = "window" | "document" | "navigator" | "crypto";
type Plain = "style" | "style-map" | "class-list" | "dataset" | "sheet" | "registry" | "object";

/** What an expression can hold, as far as the checks read it: `member` is
 *  a guarded global's member, `bind` its `.bind`, whose call gives it back. */
type Value =
  | { readonly kind: "literal"; readonly literal: Literal }
  | { readonly kind: "array"; readonly items: readonly Literal[] }
  | { readonly kind: "global"; readonly global: Global }
  | { readonly kind: "member" | "bind"; readonly global: Global; readonly member: string }
  | { readonly kind: Plain };

const GLOBAL_NAMES: ReadonlyMap<string, Global> = new Map([
  ["window", "window"],
  ["self", "window"],
  ["globalThis", "window"],
  ["document", "document"],
  ["navigator", "navigator"],
  ["crypto", "crypto"],
]);
const PLAIN_MEMBERS: ReadonlyMap<string, Plain> = new Map([
  ["style", "style"],
  ["attributeStyleMap", "style-map"],
  ["classList", "class-list"],
  ["dataset", "dataset"],
]);

const has = (values: readonly Value[], kind: Value["kind"]): boolean =>
  values.some((v) => v.kind === kind);
const literalsOf = (values: readonly Value[]): Literal[] =>
  values.flatMap((v) => (v.kind === "literal" ? [v.literal] : []));
const itemsOf = (values: readonly Value[]): Literal[] =>
  values.flatMap((v) => (v.kind === "array" ? v.items : []));
const globals = (values: readonly Value[]): Set<Global> =>
  new Set(values.flatMap((v) => (v.kind === "global" ? [v.global] : [])));

/** What `name` read off each of `values` can hold. A member named
 *  `navigator` or `crypto` is that global whatever holds it, since every
 *  such object is guarded; a `style` is a declaration on anything but a
 *  dataset. */
function member(values: readonly Value[], name: string): Value[] {
  const out: Value[] = [];
  if (name === "navigator" || name === "crypto") {
    out.push({ kind: "global", global: name });
  }
  const plain = PLAIN_MEMBERS.get(name);
  if (plain !== undefined && !(plain === "style" && has(values, "dataset"))) {
    out.push({ kind: plain });
  }
  for (const v of values) {
    if (v.kind === "global") {
      const g =
        v.global === "window"
          ? GLOBAL_NAMES.get(name)
          : v.global === "document" && name === "defaultView"
            ? "window"
            : undefined;
      if (g === "window" || g === "document") {
        out.push({ kind: "global", global: g });
      } else if (g === undefined && v.global === "window" && name === "customElements") {
        out.push({ kind: "registry" });
      } else if (g === undefined) {
        out.push({ kind: "member", global: v.global, member: name });
      }
    } else if (v.kind === "member" && (name === "call" || name === "apply")) {
      out.push(v);
    } else if (v.kind === "member" && name === "bind") {
      out.push({ kind: "bind", global: v.global, member: v.member });
    }
  }
  return out;
}

interface Source {
  readonly range: Range;
  /** The members read off the value, for a destructured name. */
  readonly path: readonly string[];
  /** The name takes each item of the value, as `for…of` does. */
  readonly items: boolean;
}

interface Binding {
  readonly scope: Range;
  /** Its initialiser and each later assignment. */
  readonly sources: Source[];
}

/** A destructured key `name`, read off `value` after `path`. */
interface Key {
  readonly at: number;
  readonly value: Range;
  readonly path: readonly string[];
  readonly name: string;
}

interface Unit extends Lexed {
  readonly bindings: ReadonlyMap<string, readonly Binding[]>;
  readonly keys: readonly Key[];
  readonly cache: Map<Binding, readonly Value[]>;
}

const MODIFIERS = new Set(["public", "private", "protected", "readonly", "override"]);
// A `{` after one of these, in a return type, opens an object type.
const TYPE_BEFORE = new Set([
  ":",
  "|",
  "&",
  "<",
  ",",
  "(",
  "=>",
  "?",
  "keyof",
  "typeof",
  "extends",
  "is",
  "infer",
]);
const REBIND = new Set(["=", "||=", "??=", "&&="]);

/** `lexed` with the names each scope declares: variables, parameters,
 *  functions, classes and imports, each with the values assigned to it. */
function analyse(lexed: Lexed): Unit {
  const t = lexed.tokens;
  const bindings = new Map<string, Binding[]>();
  const keys: Key[] = [];
  const u: Unit = { ...lexed, bindings, keys, cache: new Map() };
  const declared = new Set<number>();
  const root: Range = { from: 0, to: t.length };
  const declare = (k: number, scope: Range, source?: Source): void => {
    const name = t[k]?.text ?? "";
    declared.add(k);
    const known = bindings.get(name) ?? [];
    bindings.set(name, known);
    let b = known.find((x) => x.scope.from === scope.from && x.scope.to === scope.to);
    if (b === undefined) {
      b = { scope, sources: [] };
      known.push(b);
    }
    if (source !== undefined) {
      b.sources.push(source);
    }
  };
  const keyOf = (k: number): string | undefined => {
    const tk = t[k];
    if (tk?.kind === "name" || tk?.kind === "number") {
      return tk.text;
    }
    const l = u.literals.get(tk?.kind === "string" ? k : k + 1);
    if (tk?.kind === "string" || (isPunct(tk, "[") && end(u, k) === k + 2)) {
      return l?.holes.length === 0 ? valueOf(l) : undefined;
    }
    return undefined;
  };
  const target = (k: number, scope: Range, source?: Source): void => {
    if (t[k]?.kind === "name") {
      declare(k, scope, source);
    } else if (isPunct(t[k], "{") || isPunct(t[k], "[")) {
      pattern(k, scope, source);
    }
  };
  const pattern = (open: number, scope: Range, source?: Source): void => {
    const object = isPunct(t[open], "{");
    for (const item of list(u, open)) {
      const k = item.from;
      if (isPunct(t[k], "...")) {
        target(k + 1, scope);
        continue;
      }
      if (!object) {
        target(k, scope);
        continue;
      }
      const key = keyOf(k);
      const child =
        source === undefined || key === undefined
          ? undefined
          : { ...source, path: [...source.path, key] };
      if (source !== undefined && key !== undefined && !source.items) {
        keys.push({ at: k, value: source.range, path: source.path, name: key });
      }
      const after = skip(u, k);
      if (isPunct(t[after], ":")) {
        target(after + 1, scope, child);
      } else if (t[k]?.kind === "name") {
        declare(k, scope, child);
      }
    }
  };
  const typeEnd = (from: number): number => {
    let angle = 0;
    let last: Token | undefined;
    for (let k = from; k < t.length; k = skip(u, k)) {
      const tk = t[k];
      if (tk === undefined) {
        break;
      }
      if (tk.kind === "punct") {
        const depth = /^>+$/.test(tk.text) ? tk.text.length : 0;
        angle += tk.text === "<" ? 1 : -depth;
        if (angle <= 0 && depth === 0 && ["=", ",", ";", ")", "]", "}"].includes(tk.text)) {
          return k;
        }
      }
      if (angle <= 0 && (isWord(tk, "of") || isWord(tk, "in"))) {
        return k;
      }
      if (angle <= 0 && tk.nl && last !== undefined && endsOperand(last) && !continues(tk)) {
        return k;
      }
      last = t[end(u, k)];
    }
    return t.length;
  };
  const statementEnd = (k: number): number => (isPunct(t[k], "{") ? skip(u, k) : exprEnd(u, k) + 1);
  const variables = (k: number, block: Range): void => {
    if (isWord(t[k - 1], "as")) {
      return;
    }
    const head =
      isPunct(t[k - 1], "(") &&
      (isWord(t[k - 2], "for") || (isWord(t[k - 2], "await") && isWord(t[k - 3], "for")));
    const scope = head ? { from: k - 1, to: statementEnd(skip(u, k - 1)) } : block;
    let d = k + 1;
    for (;;) {
      const named = t[d]?.kind === "name";
      if (!named && !isPunct(t[d], "{") && !isPunct(t[d], "[")) {
        return;
      }
      let j = named ? d + 1 : skip(u, d);
      if (isPunct(t[j], "!")) {
        j++;
      }
      if (isPunct(t[j], ":")) {
        j = typeEnd(j + 1);
      }
      const op = t[j];
      let source: Source | undefined;
      if (isPunct(op, "=") || isWord(op, "of")) {
        const range = { from: j + 1, to: exprEnd(u, j + 1) };
        source = { range, path: [], items: isWord(op, "of") };
        j = range.to;
      } else if (isWord(op, "in")) {
        j = exprEnd(u, j + 1);
      }
      target(d, scope, source);
      if (!isPunct(t[j], ",")) {
        return;
      }
      d = j + 1;
    }
  };
  const arrowEnd = (arrow: number): number =>
    isPunct(t[arrow + 1], "{") ? skip(u, arrow + 1) : exprEnd(u, arrow + 1);
  const bodyOf = (close: number): { block: number } | { arrow: number } | undefined => {
    let j = close + 1;
    if (isPunct(t[j], ":")) {
      for (j += 1; j < t.length; j = skip(u, j)) {
        const tk = t[j];
        if (isPunct(tk, "=>")) {
          return { arrow: j };
        }
        if (isPunct(tk, "{") && !TYPE_BEFORE.has(t[j - 1]?.text ?? "")) {
          return { block: j };
        }
        if (tk?.kind === "punct" && [";", ",", ")", "=", "}"].includes(tk.text)) {
          return undefined;
        }
      }
      return undefined;
    }
    if (isPunct(t[j], "=>")) {
      return { arrow: j };
    }
    return isPunct(t[j], "{") ? { block: j } : undefined;
  };
  const params = (open: number, scope: Range): void => {
    for (const item of list(u, open)) {
      let k = item.from;
      while (MODIFIERS.has(t[k]?.text ?? "") && k + 1 < item.to) {
        k++;
      }
      if (isPunct(t[k], "...")) {
        k++;
      }
      if (!isWord(t[k], "this")) {
        target(k, scope);
      }
    }
  };
  // A `(` that opens a function's, method's, arrow's or catch's parameters.
  const fn = (open: number): void => {
    const close = end(u, open);
    const body = close === open ? undefined : bodyOf(close);
    if (body === undefined) {
      return;
    }
    if ("arrow" in body) {
      params(open, { from: open, to: arrowEnd(body.arrow) });
      return;
    }
    const prev = t[open - 1];
    const named = prev?.kind === "name" && !CONTROL.has(prev.text);
    if (named || isPunct(prev, ">") || isPunct(prev, "*")) {
      params(open, { from: open, to: skip(u, body.block) });
    }
  };
  const imports = (k: number): void => {
    if (isPunct(t[k + 1], "(") || isDot(t[k + 1])) {
      return;
    }
    for (let j = k + 1; j < t.length; j++) {
      const tk = t[j];
      if (tk === undefined || tk.kind === "string" || isWord(tk, "from") || isPunct(tk, ";")) {
        return;
      }
      if (tk.kind === "name" && tk.text !== "type" && tk.text !== "as" && !isWord(t[j + 1], "as")) {
        declare(j, root);
      }
    }
  };
  const blocks: Range[] = [root];
  for (let k = 0; k < t.length; k++) {
    while (blocks.length > 1 && (blocks.at(-1)?.to ?? 0) <= k) {
      blocks.pop();
    }
    const block = blocks.at(-1) ?? root;
    const tk = t[k];
    if (isPunct(tk, "{")) {
      blocks.push({ from: k, to: skip(u, k) });
    } else if (isPunct(tk, "(")) {
      fn(k);
    } else if (tk?.kind !== "name" || isDot(t[k - 1])) {
      continue;
    } else if (tk.text === "const" || tk.text === "let" || tk.text === "var") {
      variables(k, block);
    } else if (tk.text === "function" || tk.text === "class") {
      const n = isPunct(t[k + 1], "*") ? k + 2 : k + 1;
      if (t[n]?.kind === "name" && !isWord(t[n], "extends") && !isWord(t[n], "implements")) {
        declare(n, block);
      }
    } else if (tk.text === "import") {
      imports(k);
    } else if (isPunct(t[k + 1], "=>")) {
      declare(k, { from: k, to: arrowEnd(k + 1) });
    }
  }
  for (let k = 0; k < t.length; k++) {
    const tk = t[k];
    const op = t[k + 1];
    if (
      tk?.kind !== "name" ||
      declared.has(k) ||
      isDot(t[k - 1]) ||
      op?.kind !== "punct" ||
      !REBIND.has(op.text)
    ) {
      continue;
    }
    lookup(u, tk.text, k)?.sources.push({
      range: { from: k + 2, to: exprEnd(u, k + 2) },
      path: [],
      items: false,
    });
  }
  return u;
}

/** The innermost binding of `name` whose scope holds token `at`. */
function lookup(u: Unit, name: string, at: number): Binding | undefined {
  let best: Binding | undefined;
  for (const b of u.bindings.get(name) ?? []) {
    const { from, to } = b.scope;
    if (
      from <= at &&
      at < to &&
      (best === undefined || to - from < best.scope.to - best.scope.from)
    ) {
      best = b;
    }
  }
  return best;
}

function valuesOf(u: Unit, b: Binding): readonly Value[] {
  const known = u.cache.get(b);
  if (known !== undefined) {
    return known;
  }
  // A binding that reaches itself through its own sources adds nothing.
  u.cache.set(b, []);
  const out = b.sources.flatMap((s) => {
    let values: readonly Value[] = evaluate(u, s.range);
    if (s.items) {
      values = itemsOf(values).map((literal) => ({ kind: "literal", literal }) as const);
    }
    for (const name of s.path) {
      values = member(values, name);
    }
    return values;
  });
  u.cache.set(b, out);
  return out;
}

const ASSIGN = new Set([
  "=",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "**=",
  "<<=",
  ">>=",
  ">>>=",
  "&=",
  "|=",
  "^=",
  "&&=",
  "||=",
  "??=",
]);

/** What the expression in `range` can hold: each branch of `?:`, `||` and
 *  `??`, the last operand of `&&`, through parentheses, `as`, `satisfies`,
 *  `!`, `await` and assignments. Any other operator holds nothing known. */
function evaluate(u: Unit, { from, to }: Range): Value[] {
  const t = u.tokens;
  if (from >= to) {
    return [];
  }
  const top: number[] = [];
  for (let k = from; k < to; k = skip(u, k)) {
    top.push(k);
  }
  if (top.some((k) => isPunct(t[k], "=>"))) {
    return [];
  }
  const assign = top.find((k) => {
    const tk = t[k];
    return tk?.kind === "punct" && ASSIGN.has(tk.text);
  });
  if (assign !== undefined) {
    return evaluate(u, { from: assign + 1, to });
  }
  const q = top.find((k) => isPunct(t[k], "?"));
  if (q !== undefined) {
    let nest = 0;
    for (const k of top) {
      if (k <= q) {
        continue;
      }
      if (isPunct(t[k], "?")) {
        nest++;
      } else if (isPunct(t[k], ":") && nest-- === 0) {
        return [...evaluate(u, { from: q + 1, to: k }), ...evaluate(u, { from: k + 1, to })];
      }
    }
    return [];
  }
  const ors = top.filter((k) => isPunct(t[k], "||") || isPunct(t[k], "??"));
  if (ors.length > 0) {
    let start = from;
    const out: Value[] = [];
    for (const cut of [...ors, to]) {
      out.push(...evaluate(u, { from: start, to: cut }));
      start = cut + 1;
    }
    return out;
  }
  const and = top.findLast((k) => isPunct(t[k], "&&"));
  if (and !== undefined) {
    return evaluate(u, { from: and + 1, to });
  }
  const cast = top.find(
    (k) => k > from && (isWord(t[k], "as") || isWord(t[k], "satisfies")) && !isDot(t[k - 1]),
  );
  if (cast !== undefined) {
    return evaluate(u, { from, to: cast });
  }
  if (isWord(t[from], "await")) {
    return evaluate(u, { from: from + 1, to });
  }
  const c = chain(u, from);
  return c?.end === to ? [...c.values] : [];
}

/** Each string the expression in `range` can be. */
function strings(u: Unit, range: Range): string[] {
  return literalsOf(evaluate(u, range))
    .filter((l) => l.holes.length === 0)
    .map(valueOf);
}

function named(u: Unit, k: number): readonly Value[] {
  const name = u.tokens[k]?.text ?? "";
  const b = lookup(u, name, k);
  if (b !== undefined) {
    return valuesOf(u, b);
  }
  const g = GLOBAL_NAMES.get(name);
  if (g !== undefined) {
    return [{ kind: "global", global: g }];
  }
  if (name === "customElements") {
    return [{ kind: "registry" }];
  }
  return name === "Object" ? [{ kind: "object" }] : [];
}

function construct(u: Unit, k: number): { values: readonly Value[]; end: number } {
  const t = u.tokens;
  let j = k + 1;
  let last: string | undefined;
  while (t[j]?.kind === "name") {
    last = t[j]?.text;
    j++;
    if (!isPunct(t[j], ".")) {
      break;
    }
    j++;
  }
  if (isPunct(t[j], "(")) {
    j = skip(u, j);
  }
  return { values: last === "CSSStyleSheet" ? [{ kind: "sheet" }] : [], end: j };
}

function array(u: Unit, open: number): Value[] {
  const items = list(u, open).flatMap((item) => {
    const spread = isPunct(u.tokens[item.from], "...");
    const values = evaluate(u, spread ? { from: item.from + 1, to: item.to } : item);
    return spread ? itemsOf(values) : literalsOf(values);
  });
  return items.length === 0 ? [] : [{ kind: "array", items }];
}

function primary(u: Unit, k: number): { values: readonly Value[]; end: number } | undefined {
  const tk = u.tokens[k];
  const literal = (): Value[] => {
    const l = u.literals.get(k);
    return l === undefined ? [] : [{ kind: "literal", literal: l }];
  };
  switch (tk?.kind) {
    case undefined:
      return undefined;
    case "string":
      return { values: literal(), end: k + 1 };
    case "template":
      return tk.part === "whole" || tk.part === "head"
        ? { values: literal(), end: skip(u, k) }
        : undefined;
    case "number":
    case "regex":
      return { values: [], end: k + 1 };
    case "punct":
      if (tk.text === "(") {
        return { values: evaluate(u, { from: k + 1, to: end(u, k) }), end: skip(u, k) };
      }
      return tk.text === "[" ? { values: array(u, k), end: skip(u, k) } : undefined;
    case "name":
      return tk.text === "new" ? construct(u, k) : { values: named(u, k), end: k + 1 };
  }
}

interface Step {
  /** The member's name token, or the call's `(`. */
  readonly at: number;
  readonly receiver: readonly Value[];
  /** A member's names; none for an index whose name is unknown. */
  readonly names?: readonly string[];
  readonly args?: readonly Range[];
}

interface Chain {
  readonly start: number;
  /** What the chain's first operand holds. */
  readonly base: readonly Value[];
  readonly steps: readonly Step[];
  readonly values: readonly Value[];
  readonly end: number;
}

/** The operand at `start` with every member, index, call and `!` after it. */
function chain(u: Unit, start: number): Chain | undefined {
  const t = u.tokens;
  const p = primary(u, start);
  if (p === undefined) {
    return undefined;
  }
  const steps: Step[] = [];
  let values = p.values;
  let k = p.end;
  for (;;) {
    const tk = t[k];
    const receiver = values;
    if (isDot(tk) && t[k + 1]?.kind === "name") {
      const name = t[k + 1]?.text ?? "";
      steps.push({ at: k + 1, receiver, names: [name] });
      values = member(receiver, name);
      k += 2;
    } else if (isPunct(tk, "?.") && (isPunct(t[k + 1], "(") || isPunct(t[k + 1], "["))) {
      k++;
    } else if (tk === undefined || tk.nl) {
      break;
    } else if (isPunct(tk, "!")) {
      k++;
    } else if (isPunct(tk, "[")) {
      const names = strings(u, { from: k + 1, to: end(u, k) });
      steps.push({ at: k, receiver, names });
      values = names.flatMap((n) => member(receiver, n));
      k = skip(u, k);
    } else if (isPunct(tk, "(")) {
      steps.push({ at: k, receiver, args: list(u, k) });
      values = receiver.flatMap((v): Value[] =>
        v.kind === "bind" ? [{ kind: "member", global: v.global, member: v.member }] : [],
      );
      k = skip(u, k);
    } else if (tk.part === "whole" || tk.part === "head") {
      values = [];
      k = skip(u, k);
    } else {
      break;
    }
  }
  return { start, base: p.values, steps, values, end: k };
}

/** Whether a chain starts at token `k`, rather than continuing one. */
function starts(u: Unit, k: number): boolean {
  const tk = u.tokens[k];
  const prev = u.tokens[k - 1];
  if (tk === undefined || isDot(prev)) {
    return false;
  }
  const operand = prev !== undefined && !tk.nl && endsOperand(prev);
  switch (tk.kind) {
    case "name":
    case "string":
    case "number":
    case "regex":
      return true;
    case "template":
      return (tk.part === "whole" || tk.part === "head") && !operand;
    case "punct":
      return (tk.text === "(" || tk.text === "[") && !operand;
  }
}

const HTML_SPACE = /[^\t\n\f\r ]+/g;

/** The names between `from` and `to` in `lit`'s body, leaving out each one a
 *  `${…}` touches unless the `${…}` is the whole name, whose values are read
 *  instead. `markup` decodes character references, as an attribute value's. */
function names(u: Unit, lit: Literal, from = 0, to = lit.body.length, markup = false): string[] {
  const out: string[] = [];
  for (const m of lit.body.slice(from, to).matchAll(HTML_SPACE)) {
    const token = m[0];
    if (!token.includes("\0")) {
      const text = lit.page === true ? token : unescape(token);
      out.push(...((markup ? decode(text).text : text).match(HTML_SPACE) ?? []));
      continue;
    }
    const at = lit.start + 1 + from + m.index;
    const hole = lit.holes.find((h) => h.from === at && h.to === at + token.length);
    if (hole !== undefined) {
      out.push(...literalsOf(evaluate(u, hole.tokens)).flatMap((l) => names(u, l)));
    }
  }
  return out;
}

interface Attribute {
  readonly name: string;
  readonly at: number;
  readonly value?: { readonly from: number; readonly to: number };
}

interface Tag {
  readonly name: string;
  readonly at: number;
  readonly attributes: Attribute[];
  /** The text of a raw-text or escapable raw-text element, which holds no
   *  markup. */
  content?: { readonly from: number; readonly to: number };
}

// https://html.spec.whatwg.org/multipage/syntax.html#elements-2
const RAW = new Set([
  "script",
  "style",
  "textarea",
  "title",
  "xmp",
  "iframe",
  "noembed",
  "noframes",
]);
const TAG_NAME = /<([A-Za-z][^\s/>\0"'\\]*)/y;
const ATTRIBUTE_NAME = /[^\s"'>/=\0\\]+/y;

const isSpace = (c: string | undefined): boolean => c !== undefined && /\s/.test(c);

function after(s: string, k: number): number {
  let j = k;
  while (j < s.length && isSpace(s[j])) {
    j++;
  }
  return j;
}

/** Where a comment, doctype, end tag or other markup declaration at the `<`
 *  at `lt` ends, or `undefined` when a start tag or text is there:
 *  https://html.spec.whatwg.org/multipage/parsing.html#tag-open-state */
function declaration(body: string, lt: number, to: number): number | undefined {
  const close = (k: number, length: number) => (k === -1 || k >= to ? to : k + length);
  if (body.startsWith("<!--", lt)) {
    if (body.startsWith(">", lt + 4) || body.startsWith("->", lt + 4)) {
      return close(body.indexOf(">", lt + 4), 1);
    }
    const plain = body.indexOf("-->", lt + 4);
    const bang = body.indexOf("--!>", lt + 4);
    return bang !== -1 && (plain === -1 || bang < plain) ? close(bang, 4) : close(plain, 3);
  }
  const c = body[lt + 1] ?? "";
  return c === "!" || c === "?" || c === "/" ? close(body.indexOf(">", lt + 1), 1) : undefined;
}

/** Where a raw-text element's content that starts at `k` ends. */
function rawEnd(body: string, name: string, k: number, to: number): number {
  const re = new RegExp(String.raw`</${name}(?=[\t\n\f\r />]|$)`, "gi");
  re.lastIndex = k;
  const m = re.exec(body);
  return m === null || m.index >= to ? to : m.index;
}

/** The start tags between `from` and `to`, read in the HTML tokenizer's
 *  states: comments, raw text and quoted values hold no tags or attributes,
 *  and attribute names are lower-cased. When `inTag` is set the text starts
 *  inside a tag with no name. A value quoted by `\"` or `\'` is read too,
 *  for markup in a string literal. */
function tags(body: string, from: number, to: number, inTag: boolean): Tag[] {
  const out: Tag[] = [];
  let tag: Tag | undefined = inTag ? { name: "", at: from, attributes: [] } : undefined;
  let k = from;
  while (k < to) {
    if (tag === undefined) {
      const lt = body.indexOf("<", k);
      if (lt === -1 || lt >= to) {
        break;
      }
      const skipped = declaration(body, lt, to);
      if (skipped !== undefined) {
        k = skipped;
        continue;
      }
      TAG_NAME.lastIndex = lt;
      const m = TAG_NAME.exec(body);
      if (m === null || lt + m[0].length > to) {
        k = lt + 1;
        continue;
      }
      tag = { name: (m[1] ?? "").toLowerCase(), at: lt, attributes: [] };
      k = lt + m[0].length;
      continue;
    }
    if (body[k] === ">") {
      out.push(tag);
      k++;
      if (RAW.has(tag.name)) {
        const stop = rawEnd(body, tag.name, k, to);
        tag.content = { from: k, to: stop };
        k = stop;
      }
      tag = undefined;
      continue;
    }
    ATTRIBUTE_NAME.lastIndex = k;
    const m = ATTRIBUTE_NAME.exec(body);
    if (m === null || k + m[0].length > to) {
      k++;
      continue;
    }
    const at = k;
    const name = m[0].toLowerCase();
    k = after(body, k + m[0].length);
    if (body[k] !== "=") {
      tag.attributes.push({ name, at });
      continue;
    }
    let v = after(body, k + 1);
    const escaped = body[v] === "\\" && /["']/.test(body[v + 1] ?? "");
    const quote = escaped ? body[v + 1] : /["']/.test(body[v] ?? "") ? body[v] : undefined;
    let stop: number;
    if (quote === undefined) {
      stop = v;
      while (stop < to && !/[\s>]/.test(body[stop] ?? "")) {
        stop++;
      }
      k = stop;
    } else {
      v += escaped ? 2 : 1;
      const close = body.indexOf(quote, v);
      stop = close === -1 || close > to ? to : close;
      k = Math.min(stop + 1, to);
      if (escaped && body[stop - 1] === "\\") {
        stop--;
      }
    }
    tag.attributes.push({ name, at, value: { from: v, to: stop } });
  }
  if (tag !== undefined) {
    out.push(tag);
  }
  return out;
}

interface Found {
  readonly at: number;
  readonly form: Form;
  readonly value: string;
  readonly tag?: string;
}

type Add = (at: number, form: Form, values?: readonly string[], tag?: string) => void;

const collector = (found: Found[]): Add => {
  return (at, form, values = [], tag) => {
    for (const value of values.length === 0 ? [""] : values) {
      found.push(tag === undefined || tag === "" ? { at, form, value } : { at, form, value, tag });
    }
  };
};

/** The class, glyph and style findings of `list`, tags read in `lit`'s body. */
function markupFinds(u: Unit, lit: Literal, list: readonly Tag[], add: Add): void {
  const base = lit.start + 1;
  for (const tag of list) {
    if (tag.name === "style") {
      add(base + tag.at, "style-element");
    }
    for (const { name, at, value } of tag.attributes) {
      if (value === undefined) {
        continue;
      }
      if (name === "class" || name === "data-cp-icon") {
        const found = names(u, lit, value.from, value.to, true);
        if (found.length > 0) {
          add(base + at, name === "class" ? "class" : "icon", found, tag.name);
        }
      } else if (name === "style") {
        add(base + at, "template-style");
      }
    }
  }
}

// https://mimesniff.spec.whatwg.org/#javascript-mime-type
const JAVASCRIPT = new Set([
  "",
  "module",
  "application/ecmascript",
  "application/javascript",
  "application/x-ecmascript",
  "application/x-javascript",
  "text/ecmascript",
  "text/javascript",
  "text/javascript1.0",
  "text/javascript1.1",
  "text/javascript1.2",
  "text/javascript1.3",
  "text/javascript1.4",
  "text/javascript1.5",
  "text/jscript",
  "text/livescript",
  "text/x-ecmascript",
  "text/x-javascript",
]);
/** The data-block types a page holds markup in for a script to insert. */
const MARKUP = new Set(["text/html", "text/template", "text/x-template"]);

const NONE = analyse(lex("", false));

const shift = (found: readonly Found[], by: (at: number) => number): Found[] =>
  found.map((f) => ({ ...f, at: by(f.at) }));

/** The findings of an HTML page's text between `from` and `to`. */
function page(text: string, from: number, to: number): Found[] {
  const found: Found[] = [];
  const add = collector(found);
  const whole: Literal = { start: -1, end: text.length + 1, body: text, holes: [], page: true };
  const list = tags(text, from, to, false);
  markupFinds(NONE, whole, list, add);
  const attribute = (tag: Tag, name: string) => {
    const a = tag.attributes.find((x) => x.name === name);
    return a === undefined
      ? undefined
      : a.value === undefined
        ? ""
        : decode(text.slice(a.value.from, a.value.to)).text;
  };
  for (const tag of list) {
    for (const { name, value } of tag.attributes) {
      if (name.startsWith("on") && value !== undefined) {
        const d = decode(text.slice(value.from, value.to));
        found.push(...shift(source(d.text, true), (at) => value.from + (d.origin[at] ?? 0)));
      }
    }
    if (tag.name !== "script" || tag.content === undefined || attribute(tag, "src") !== undefined) {
      continue;
    }
    const type = (attribute(tag, "type") ?? "").trim().toLowerCase();
    const { from: a, to: b } = tag.content;
    if (JAVASCRIPT.has(type)) {
      found.push(...shift(source(text.slice(a, b), type !== "module"), (at) => at + a));
    } else if (MARKUP.has(type)) {
      found.push(...page(text, a, b));
    }
  }
  return found;
}

/** Every class, glyph, style and element a source writes, each read of
 *  another window and each secure-context member it uses, in a TypeScript
 *  source or, when `markup` is set, an HTML page, comments left out. Values
 *  are followed through the file's own names; a page's scripts and `on*`
 *  attributes are read as script on the page's lines, a data block holding
 *  markup as markup. */
export function scan(text: string, markup = false): readonly Hit[] {
  return lines(text, markup ? page(text, 0, text.length) : source(text, false));
}

/** The findings of TypeScript `text`; `classic` for a classic script. */
function source(text: string, classic: boolean): Found[] {
  return find(analyse(lex(text, classic)));
}

const STARTS_IN_TAG = /^[A-Za-z_:][\w:.-]*\s*=/;
const WINDOW_MEMBERS = new Set(["parent", "top", "opener", "frameElement"]);
const SECURE_MEMBERS: ReadonlyMap<Global, ReadonlySet<string>> = new Map([
  ["navigator", new Set(["locks", "clipboard"])],
  ["crypto", new Set(["subtle"])],
]);

function find(u: Unit): Found[] {
  const t = u.tokens;
  const found: Found[] = [];
  const add = collector(found);
  const at = (k: number): number => t[k]?.at ?? 0;
  const chains: Chain[] = [];
  const receivers = new Map<number, readonly Value[]>();
  for (let k = 0; k < t.length; k++) {
    const c = starts(u, k) ? chain(u, k) : undefined;
    if (c === undefined) {
      continue;
    }
    chains.push(c);
    for (const s of c.steps) {
      if (s.names !== undefined) {
        receivers.set(s.at, s.receiver);
      }
    }
  }
  const nameWrite =
    (form: "class" | "icon") =>
    (k: number, r: Range | undefined, tag?: string): void => {
      if (r === undefined) {
        return;
      }
      const spread = isPunct(t[r.from], "...");
      const values = evaluate(u, spread ? { from: r.from + 1, to: r.to } : r);
      const list = (spread ? itemsOf(values) : literalsOf(values)).flatMap((l) => names(u, l));
      if (list.length > 0) {
        add(at(k), form, list, tag);
      }
    };
  const classWrite = nameWrite("class");
  const iconWrite = nameWrite("icon");
  const entries = (open: number): { keys: string[]; value: Range }[] =>
    list(u, open).flatMap((item) => {
      const tk = t[item.from];
      if (tk === undefined || isPunct(tk, "...")) {
        return [];
      }
      if (item.to === item.from + 1 && tk.kind === "name") {
        return [{ keys: [tk.text], value: item }];
      }
      const colon = skip(u, item.from);
      if (!isPunct(t[colon], ":")) {
        return [];
      }
      const value = { from: colon + 1, to: item.to };
      if (isPunct(tk, "[")) {
        return [{ keys: strings(u, { from: item.from + 1, to: end(u, item.from) }), value }];
      }
      const l = u.literals.get(item.from);
      if (tk.kind === "string" && l !== undefined) {
        return [{ keys: [valueOf(l)], value }];
      }
      return tk.kind === "name" || tk.kind === "number" ? [{ keys: [tk.text], value }] : [];
    });
  const access = (receiver: readonly Value[], name: string, k: number): void => {
    for (const g of globals(receiver)) {
      if (g === "window" && WINDOW_MEMBERS.has(name)) {
        add(at(k), "window", [`window.${name}`]);
      } else if (SECURE_MEMBERS.get(g)?.has(name) === true) {
        add(at(k), "secure", [`${g}.${name}`]);
      }
    }
    if (name === "randomUUID") {
      add(at(k), "secure", ["randomUUID"]);
    }
  };
  // `for (const name of a.style) b.style.setProperty(name, a.style.getPropertyValue(name))`
  // copies a declaration the library wrote; the copy writes nothing new.
  const copies = (name: Range, value: Range): boolean => {
    const n = t[name.from];
    if (name.to !== name.from + 1 || n?.kind !== "name") {
      return false;
    }
    for (let j = value.from; j < value.to; j++) {
      if (
        isWord(t[j], "getPropertyValue") &&
        has(receivers.get(j) ?? [], "style") &&
        isPunct(t[j + 1], "(") &&
        isWord(t[j + 2], n.text) &&
        isPunct(t[j + 3], ")")
      ) {
        return true;
      }
    }
    return false;
  };
  const assign = (k: number, args: readonly Range[]): void => {
    const [targetRange, ...props] = args;
    if (targetRange === undefined) {
      return;
    }
    const style = has(evaluate(u, targetRange), "style");
    for (const p of props) {
      if (!isPunct(t[p.from], "{") || end(u, p.from) !== p.to - 1) {
        if (style) {
          add(at(k), "property");
        }
        continue;
      }
      for (const { keys, value } of entries(p.from)) {
        for (const key of keys) {
          if (!style) {
            if (key === "className") {
              classWrite(k, value);
            }
          } else if (key === "cssText") {
            add(at(k), "css-text");
          } else {
            add(at(k), "property", [kebab(key)]);
          }
        }
      }
    }
  };
  const call = (receiver: readonly Value[], name: string, args: readonly Range[], k: number) => {
    const [first, second] = args;
    switch (name) {
      case "add":
      case "replace":
      case "toggle":
        if (has(receiver, "class-list")) {
          for (const arg of name === "toggle" ? args.slice(0, 1) : args) {
            classWrite(k, arg);
          }
        }
        if (name === "replace" && has(receiver, "sheet")) {
          add(at(k), "insert-rule", [name]);
        }
        break;
      case "setAttribute":
      case "setAttributeNS": {
        const [attr, value] = name === "setAttribute" ? args : args.slice(1);
        // An HTML element lowercases the name (DOM, setAttribute step 2).
        const attrs = new Set(
          attr === undefined ? [] : strings(u, attr).map((s) => s.toLowerCase()),
        );
        if (attrs.has("class")) {
          classWrite(k, value);
        }
        if (attrs.has("data-cp-icon")) {
          iconWrite(k, value);
        }
        if (attrs.has("style")) {
          add(at(k), "attribute-style");
        }
        break;
      }
      case "setProperty":
      case "removeProperty":
        if (!has(receiver, "style")) {
          break;
        }
        if (first === undefined) {
          add(at(k), "property");
        } else if (!(name === "setProperty" && second !== undefined && copies(first, second))) {
          add(at(k), "property", strings(u, first));
        }
        break;
      case "set":
      case "append":
        if (has(receiver, "style-map")) {
          add(at(k), "property", first === undefined ? [] : strings(u, first));
        }
        break;
      case "insertRule":
      case "addRule":
      case "replaceSync":
        add(at(k), "insert-rule", [name]);
        break;
      case "createElement":
      case "createElementNS": {
        const element = name === "createElement" ? first : second;
        if (element !== undefined && strings(u, element).some((s) => s.toLowerCase() === "style")) {
          add(at(k), "style-element");
        }
        break;
      }
      case "define":
        if (has(receiver, "registry")) {
          add(at(k), "element", first === undefined ? [] : strings(u, first));
        }
        break;
      case "icon":
        iconWrite(k, first);
        break;
      case "assign":
        if (has(receiver, "object")) {
          assign(k, args);
        }
        break;
    }
  };
  const write = (
    receiver: readonly Value[],
    names: readonly string[],
    op: string,
    rhs: Range,
    k: number,
  ): void => {
    const set = REBIND.has(op);
    if (names.length === 0 && has(receiver, "style")) {
      add(at(k), "property");
    }
    for (const name of names) {
      if (name === "className" && (set || op === "+=")) {
        classWrite(k, rhs);
      } else if (name === "value" && set && has(receiver, "class-list")) {
        classWrite(k, rhs);
      } else if (name === "cpIcon" && set && has(receiver, "dataset")) {
        iconWrite(k, rhs);
      } else if (
        name === "cssText" ||
        // `style` forwards a write to `cssText` (CSSOM, [PutForwards=cssText]).
        (name === "style" && (set || op === "+=") && !has(receiver, "dataset"))
      ) {
        add(at(k), "css-text");
      } else if (has(receiver, "style")) {
        add(at(k), "property", [kebab(name)]);
      }
    }
  };
  const el = (k: number, args: readonly Range[]): void => {
    const [element, attrs] = args;
    if (attrs === undefined || !isPunct(t[attrs.from], "{")) {
      return;
    }
    const tag = element === undefined ? undefined : strings(u, element)[0];
    for (const { keys, value } of entries(attrs.from)) {
      for (const key of keys) {
        if (key === "class" || key === "className") {
          classWrite(k, value, tag);
        } else if (key === "data-cp-icon") {
          iconWrite(k, value);
        } else if (key === "style") {
          add(at(k), "key-style");
        }
      }
    }
  };
  // A property or member name: `{ k: v }`, `{ a; k?: T }`.
  const isKey = (k: number): boolean => {
    const prev = t[k - 1];
    const typed = isPunct(t[k + 1], ":") || (isPunct(t[k + 1], "?") && isPunct(t[k + 2], ":"));
    return typed && (["{", ",", ";"].some((p) => isPunct(prev, p)) || isWord(prev, "readonly"));
  };

  for (const lit of u.literals.values()) {
    const first = lit.body.search(/[^\s\0]/);
    const inTag = first !== -1 && STARTS_IN_TAG.test(lit.body.slice(first));
    markupFinds(u, lit, tags(lit.body, 0, lit.body.length, inTag), add);
  }
  for (const c of chains) {
    const first = t[c.start];
    if (isWord(first, "new") && has(c.base, "sheet")) {
      add(at(c.start), "sheet");
    }
    if (
      (isWord(first, "frameElement") || isWord(first, "randomUUID")) &&
      lookup(u, first?.text ?? "", c.start) === undefined &&
      !isKey(c.start)
    ) {
      add(at(c.start), isWord(first, "frameElement") ? "window" : "secure", [first?.text ?? ""]);
    }
    c.steps.forEach((s, i) => {
      const following = c.steps[i + 1]?.args;
      for (const name of s.names ?? []) {
        access(s.receiver, name, s.at);
        if (following !== undefined) {
          call(s.receiver, name, following, s.at);
        }
      }
      if (s.args === undefined) {
        return;
      }
      for (const v of s.receiver) {
        if (
          v.kind === "member" &&
          v.member === "open" &&
          (v.global === "window" || v.global === "document")
        ) {
          add(at(c.steps[i - 1]?.at ?? c.start), "window", [`${v.global}.open`]);
        }
      }
    });
    const head = c.steps[0]?.args;
    if (head !== undefined && isWord(first, "el")) {
      el(c.start, head);
    } else if (head !== undefined && isWord(first, "icon")) {
      iconWrite(c.start, head[0]);
    }
    const last = c.steps.at(-1);
    const op = t[c.end];
    if (last?.names !== undefined && op?.kind === "punct" && ASSIGN.has(op.text)) {
      write(
        last.receiver,
        last.names,
        op.text,
        { from: c.end + 1, to: exprEnd(u, c.end + 1) },
        last.at,
      );
    }
  }
  for (const key of u.keys) {
    let values: readonly Value[] = evaluate(u, key.value);
    for (const name of key.path) {
      values = member(values, name);
    }
    access(values, key.name, key.at);
  }
  return found;
}

function lines(src: string, found: readonly Found[]): readonly Hit[] {
  const breaks: number[] = [];
  for (let k = 0; k < src.length; k++) {
    if (src[k] === "\n") {
      breaks.push(k);
    }
  }
  const lineOf = (at: number): number => {
    let lo = 0;
    let hi = breaks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((breaks[mid] ?? 0) < at) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo + 1;
  };
  return [...found]
    .sort((a, b) => a.at - b.at)
    .map(({ at, form, value, tag }) =>
      tag === undefined
        ? { form, line: lineOf(at), value }
        : { form, line: lineOf(at), value, tag },
    );
}
