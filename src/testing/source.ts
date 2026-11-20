/** How a source writes a class, a style, a glyph or an element, reaches
 *  another window, uses a secure-context member or imports a module;
 *  `value` is the class, property, glyph, element, member, specifier or
 *  glob pattern, `""` when there is none. */
type Form =
  | "import"
  | "glob"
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
  /** An import's other specifiers, each part holding strings read as them. */
  readonly known?: readonly string[];
  /** A glob matched in any case. */
  readonly anyCase?: true;
}

/** A TypeScript source Node's type stripper refuses: `reason` is its
 *  message, `line` the line it names, when it names one. */
export interface Refusal {
  readonly form: "syntax";
  readonly line?: number;
  readonly reason: string;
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
  /** The `{` of each class body and of each object literal or pattern. */
  readonly classes: ReadonlySet<number>;
  readonly objects: ReadonlySet<number>;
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

/** An open bracket or template hole. */
interface Ctx {
  readonly kind: "(" | "[" | "block" | "object" | "body" | "hole";
  /** A `(` heading an if, while, for or with, or the body of a function or
   *  class expression. */
  readonly flag: boolean;
  /** Its `?`s whose `:` is still to come. */
  q: number;
}

/** A `function` or `class` whose body is still to come. */
interface Head {
  readonly kind: "function" | "class";
  readonly depth: number;
  readonly expr: boolean;
  /** A class read `extends`. */
  heritage: boolean;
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
const STATEMENT_WORDS = new Set(["else", "do", "try", "finally"]);
const OPERATOR_WORDS = new Set([
  ...BEFORE_EXPRESSION,
  ...CONTROL,
  "extends",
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
// The one line terminator of strings, comments, continuations and line
// counts, CRLF being one: https://tc39.es/ecma262/#sec-line-terminators
const LINE_END = /\r\n|[\n\r\u2028\u2029]/;
const LINE_ENDS = new RegExp(LINE_END.source, "g");
// https://tc39.es/ecma262/#sec-names-and-keywords
const IDENT_START = /[\p{ID_Start}$_#]/u;
const ESCAPED_START = /[\p{ID_Start}$_]/u;
const IDENT_PART = /[\p{ID_Continue}$\u200c\u200d]/u;
// https://tc39.es/ecma262/#prod-IdentifierName: a name's `\u` escapes
// spell its code points, and one spelling no start or part code point ends
// the name.
const IDENT_ESCAPE = /\\u(?:\{([\da-fA-F]+)\}|([\da-fA-F]{4}))/y;
const IDENT_ESCAPES = new RegExp(IDENT_ESCAPE.source, "g");
// https://tc39.es/ecma262/#sec-literals-numeric-literals
const NUMBER =
  /0[xX][\da-fA-F_]*n?|0[bBoO][\d_]*n?|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?[\d_]*)?n?/y;
const OPENS = new Set(["(", "[", "{"]);
// tsc's whitespace, which adds U+0085 and U+200B to ECMAScript's, and `;`.
const REGEX_TRIM = /[\s\u0085\u200b;]/;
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

/** Where a regular expression from `from` that a line end or the input's
 *  end stops at `to` ends: tsc's guess, its first unbalanced `)`, `]` or `}`
 *  with whitespace and `;` trimmed, so the tokens after it read as tsc reads
 *  them. https://github.com/microsoft/TypeScript/blob/v6.0.3/src/compiler/scanner.ts */
function unterminated(text: string, from: number, to: number): number {
  let k = from;
  let inClass = 0;
  let quantifier = false;
  let group = 0;
  for (; k < to; k++) {
    const u = text[k];
    if (u === "\\") {
      k++;
    } else if (u === "[") {
      inClass++;
    } else if (u === "]" && inClass > 0) {
      inClass--;
    } else if (inClass === 0) {
      if (u === "{") {
        quantifier = true;
      } else if (u === "}" && quantifier) {
        quantifier = false;
      } else if (!quantifier) {
        if (u === "(") {
          group++;
        } else if (u === ")" && group > 0) {
          group--;
        } else if (u === ")" || u === "]" || u === "}") {
          break;
        }
      }
    }
  }
  k = Math.min(k, to);
  while (k > from && REGEX_TRIM.test(text[k - 1] ?? "")) {
    k--;
  }
  return k;
}

/** The tokens of JavaScript `text`; `classic` reads a classic script's
 *  HTML-like comments. */
export function lex(text: string, classic: boolean): Lexed {
  const tokens: Token[] = [];
  const match = new Map<number, number>();
  const literals = new Map<number, Literal>();
  const classes = new Set<number>();
  const objects = new Set<number>();
  const open: Template[] = [];
  // Each open bracket and template hole. After a block's `}` a `/` opens a
  // regular expression, after an object's or an expression body's it divides.
  const ctx: Ctx[] = [{ kind: "block", flag: false, q: 0 }];
  // Each `function` or `class` whose body's `{` is still to come, with the
  // depth of `ctx` it was read at.
  const bodies: Head[] = [];
  // Whether the last `:` closed a `?`.
  let ternary = false;
  let nl = false;
  let regex = true;
  const push = (token: Omit<Token, "nl">): void => {
    tokens.push({ ...token, nl });
    nl = false;
  };
  const lineEnd = (k: number): number => {
    let j = k;
    while (j < text.length && !LINE_END.test(text[j] ?? "")) {
      j++;
    }
    return j;
  };
  // A backslash and the unit it escapes, a CRLF it continues over being one.
  const escaped = (k: number): number => (text.startsWith("\r\n", k + 1) ? 3 : 2);
  const escapeAt = (k: number, spells: RegExp): number => {
    IDENT_ESCAPE.lastIndex = k;
    const m = IDENT_ESCAPE.exec(text);
    const code = parseInt(m?.[1] ?? m?.[2] ?? "", 16);
    return m !== null && code <= 0x10ffff && spells.test(String.fromCodePoint(code))
      ? m[0].length
      : 0;
  };
  const unit = (k: number): string => String.fromCodePoint(text.codePointAt(k) ?? 0);
  // The name starting at `at`, its escapes decoded, and where it ends.
  const nameAt = (at: number): { word: string; end: number } | undefined => {
    if (!IDENT_START.test(unit(at)) && escapeAt(at, ESCAPED_START) === 0) {
      return undefined;
    }
    let k = at + (escapeAt(at, ESCAPED_START) || unit(at).length);
    for (;;) {
      const step = IDENT_PART.test(unit(k)) ? unit(k).length : escapeAt(k, IDENT_PART);
      if (k >= text.length || step === 0) {
        break;
      }
      k += step;
    }
    const word = text.slice(at, k).replace(IDENT_ESCAPES, (_, braced?: string, u4?: string) => {
      const code = parseInt(braced ?? u4 ?? "", 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : "";
    });
    return { word, end: k };
  };
  const inBlock = (): boolean => {
    const top = ctx.at(-1)?.kind;
    return top === "block" || top === "body";
  };
  // Whether a statement may start after `prev`, so a `{` there opens a
  // block; else it opens an object. Where only the grammar can tell, as
  // acorn's tokenizer guesses: https://github.com/acornjs/acorn/blob/master/acorn/src/tokencontext.js
  const blockAfter = (prev: Token | undefined, br: boolean): boolean => {
    if (prev === undefined) {
      return true;
    }
    if (prev.kind === "punct") {
      return (
        [";", ")", "}", "=>"].includes(prev.text) ||
        (prev.text === "{" && inBlock()) ||
        (prev.text === ":" && !ternary && inBlock())
      );
    }
    return (
      prev.kind === "name" && (STATEMENT_WORDS.has(prev.text) || (prev.text === "return" && br))
    );
  };
  // Whether a `function` or `class` after `prev` is an expression, whose
  // body's `}` a `/` divides after.
  const expressionAfter = (prev: Token | undefined, br: boolean): boolean => {
    switch (prev?.kind) {
      case undefined:
      case "number":
      case "string":
      case "regex":
        return false;
      case "template":
        return prev.part === "head" || prev.part === "middle";
      case "punct":
        return (
          ![";", "}", ")", "]", "++", "--"].includes(prev.text) &&
          !((prev.text === "{" || (prev.text === ":" && !ternary)) && inBlock())
        );
      case "name":
        // https://tc39.es/ecma262/#prod-AsyncFunctionExpression: no line
        // terminator between `async` and `function`.
        if (prev.text === "async" && !br) {
          return expressionAfter(tokens.at(-2), prev.nl);
        }
        return prev.text === "return"
          ? !br
          : !STATEMENT_WORDS.has(prev.text) && BEFORE_EXPRESSION.has(prev.text);
    }
  };
  // `start` is the backtick, or the `}` that ends `t`'s current `${…}`.
  const template = (start: number, t?: Template): number => {
    let k = start + 1;
    while (k < text.length && text[k] !== "`" && !(text[k] === "$" && text[k + 1] === "{")) {
      k += text[k] === "\\" ? escaped(k) : 1;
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
      ctx.push({ kind: "hole", flag: false, q: 0 });
    }
    regex = !closes;
    return stop;
  };
  let i = 0;
  // https://tc39.es/ecma262/#sec-hashbang
  if (text.startsWith("#!")) {
    i = lineEnd(0);
  }
  const close = (kinds: readonly Ctx["kind"][]): Ctx | undefined => {
    const at = ctx.findLastIndex((x) => kinds.includes(x.kind));
    const top = at > 0 ? ctx[at] : undefined;
    if (top !== undefined) {
      ctx.length = at;
    }
    while ((bodies.at(-1)?.depth ?? 0) > ctx.length) {
      bodies.pop();
    }
    return top;
  };
  while (i < text.length) {
    const c = text[i] ?? "";
    const next = text[i + 1] ?? "";
    if (LINE_END.test(c)) {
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
      const shut = text.indexOf("*/", i + 2);
      const stop = shut === -1 ? text.length : shut + 2;
      if (LINE_END.test(text.slice(i, stop))) {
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
    // https://tc39.es/ecma262/#sec-literals-string-literals: only a raw LF
    // or CR ends a string early; LS and PS are its text.
    if (c === '"' || c === "'") {
      let k = i + 1;
      while (k < text.length && text[k] !== c && text[k] !== "\n" && text[k] !== "\r") {
        k += text[k] === "\\" ? escaped(k) : 1;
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
      close(["hole"]);
      i = template(i, t);
      continue;
    }
    const pending = bodies.at(-1);
    // A `/` after a class's `extends` starts its heritage, never a division.
    const afterHead = pending?.depth === ctx.length && pending.heritage;
    if (c === "/" && (regex || afterHead)) {
      let k = i + 1;
      let inClass = false;
      while (k < text.length && !LINE_END.test(text[k] ?? "") && (inClass || text[k] !== "/")) {
        if (text[k] === "\\") {
          // https://tc39.es/ecma262/#prod-RegularExpressionBackslashSequence
          k += LINE_END.test(text[k + 1] ?? "\n") ? 1 : 2;
          continue;
        }
        if (text[k] === "[") {
          inClass = true;
        } else if (text[k] === "]") {
          inClass = false;
        }
        k++;
      }
      if (text[k] === "/") {
        k++;
        while (IDENT_PART.test(text[k] ?? "")) {
          k++;
        }
      } else {
        k = unterminated(text, i + 1, k);
      }
      push({ kind: "regex", text: text.slice(i, k), at: i });
      regex = false;
      i = k;
      continue;
    }
    const named = nameAt(i);
    if (named !== undefined) {
      const { word } = named;
      const prev = tokens.at(-1);
      const top = ctx.at(-1);
      if (!isDot(prev) && (word === "function" || word === "class")) {
        bodies.push({
          kind: word,
          depth: ctx.length,
          expr: expressionAfter(prev, nl),
          heritage: false,
        });
      } else if (word === "extends") {
        const h = bodies.at(-1);
        if (h?.kind === "class" && h.depth === ctx.length) {
          h.heritage = true;
        }
      }
      // `of` is an operator only after a for head's binding; after `++` or
      // `--` it is the operand.
      const forOf: boolean =
        top?.kind === "(" &&
        top.flag &&
        prev !== undefined &&
        (endsOperand(prev) || (isWord(prev, "of") && !regex)) &&
        !isPunct(prev, "++") &&
        !isPunct(prev, "--");
      regex = !isDot(prev) && (word === "of" ? forOf : BEFORE_EXPRESSION.has(word));
      push({ kind: "name", text: word, at: i });
      i = named.end;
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
    const top = ctx.at(-1);
    const h = bodies.at(-1)?.depth === ctx.length ? bodies.at(-1) : undefined;
    if (p === "(" || p === "[") {
      const control =
        p === "(" &&
        prev?.kind === "name" &&
        ((CONTROL.has(prev.text) && !isDot(tokens.at(-2))) ||
          (prev.text === "await" && isWord(tokens.at(-2), "for")));
      ctx.push({ kind: p, flag: control, q: 0 });
    } else if (p === "{") {
      const body = h === undefined ? undefined : bodies.pop();
      const kind = body !== undefined ? "body" : blockAfter(prev, nl) ? "block" : "object";
      ctx.push({ kind, flag: body?.expr === true, q: 0 });
      if (body?.kind === "class") {
        classes.add(tokens.length);
      } else if (kind === "object") {
        objects.add(tokens.length);
      }
    } else if (h !== undefined && (p === ";" || p === ",")) {
      bodies.pop();
    } else if (p === "?" && top !== undefined) {
      top.q++;
    } else if (p === ":") {
      ternary = (top?.q ?? 0) > 0;
      if (top !== undefined && ternary) {
        top.q--;
      }
    }
    if (t !== undefined && (p === "{" || p === "}")) {
      t.depth += p === "{" ? 1 : -1;
    }
    if (p === ")") {
      regex = close(["("])?.flag === true;
    } else if (p === "]") {
      close(["["]);
      regex = false;
    } else if (p === "}") {
      const b = close(["block", "object", "body"]);
      regex = b === undefined || b.kind === "block" || (b.kind === "body" && !b.flag);
    } else {
      regex = p !== "++" && p !== "--";
    }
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
  return { tokens, match, literals, classes, objects };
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
      return t.text === "in" || t.text === "instanceof";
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

/** The top-level items between the bracket at `open` and its partner, by
 *  position: an elision is `undefined`, and a trailing comma adds none. */
function slots(u: Lexed, open: number): (Range | undefined)[] {
  const close = end(u, open);
  const out: (Range | undefined)[] = [];
  let from = open + 1;
  for (let k = from; k < close; k = skip(u, k)) {
    if (isPunct(u.tokens[k], ",")) {
      out.push(k > from ? { from, to: k } : undefined);
      from = k + 1;
    }
  }
  if (close > from) {
    out.push({ from, to: close });
  }
  return out;
}

const list = (u: Lexed, open: number): Range[] => slots(u, open).filter((r) => r !== undefined);

const ESCAPES: ReadonlyMap<string, string> = new Map([
  ["n", "\n"],
  ["t", "\t"],
  ["r", "\r"],
  ["b", "\b"],
  ["f", "\f"],
  ["v", "\v"],
  ["0", "\0"],
]);

interface Mapped {
  readonly text: string;
  /** For each unit of `text`, the offset in the input it came from, plus
   *  one entry for the end. */
  readonly origin: readonly number[];
}

/** `text` with each match of `re` replaced by `value(match)`, mapped. */
function replaced(
  text: string,
  re: RegExp,
  value: (m: RegExpExecArray) => string | undefined,
): Mapped {
  let out = "";
  const origin: number[] = [];
  let last = 0;
  const copy = (to: number) => {
    out += text.slice(last, to);
    for (let k = last; k < to; k++) {
      origin.push(k);
    }
  };
  for (const m of text.matchAll(re)) {
    const v = value(m);
    if (v === undefined) {
      continue;
    }
    copy(m.index);
    out += v;
    origin.push(...Array<number>(v.length).fill(m.index));
    last = m.index + m[0].length;
  }
  copy(text.length);
  origin.push(text.length);
  return { text: out, origin };
}

/** A string or template literal's value; a raw CR or CRLF, which only a
 *  template holds, reads as LF.
 *  https://tc39.es/ecma262/#sec-literals-string-literals
 *  https://tc39.es/ecma262/#sec-static-semantics-tv */
function unescaped(body: string): Mapped {
  return replaced(
    body,
    new RegExp(
      String.raw`\\(?:u\{([\da-fA-F]+)\}|u([\da-fA-F]{4})|x([\da-fA-F]{2})|(${LINE_END.source}|[\s\S]))|\r\n?`,
      "g",
    ),
    ([, braced, u4, x2, c]) => {
      const code = parseInt(braced ?? u4 ?? x2 ?? "", 16);
      if (!Number.isNaN(code)) {
        return code <= 0x10ffff ? String.fromCodePoint(code) : "";
      }
      if (c === undefined) {
        return "\n";
      }
      return ESCAPES.get(c) ?? (LINE_END.test(c) ? "" : c);
    },
  );
}

export const unescape = (body: string): string => unescaped(body).text;

const valueOf = (l: Literal): string => (l.page === true ? l.body : unescape(l.body));

const REFERENCES: ReadonlyMap<string, string> = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", "\u00a0"],
]);

/** `text` with its character references decoded. Named references outside
 *  `REFERENCES` are kept as written. */
function decode(text: string): Mapped {
  return replaced(text, /&(?:#(\d+)|#[xX]([\da-fA-F]+)|([A-Za-z]+));/g, (m) => {
    const code = m[1] !== undefined ? Number(m[1]) : m[2] !== undefined ? parseInt(m[2], 16) : NaN;
    // https://html.spec.whatwg.org/multipage/parsing.html#numeric-character-reference-end-state
    return Number.isNaN(code)
      ? REFERENCES.get(m[3] ?? "")
      : code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
        ? String.fromCodePoint(code)
        : "\ufffd";
  });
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
type Plain =
  | "style"
  | "style-map"
  | "class-list"
  | "dataset"
  | "sheet"
  | "registry"
  | "Object"
  | "Reflect"
  | "true";

/** What an expression can hold, as far as the checks read it; anything else
 *  is unknown and holds no value. An array's items are by position unless
 *  `exact` is false, when a spread of unknown length came before one; an
 *  object's members are by name, and `partial` when it may hold others.
 *  A `method` is a function the checks read the calls of, read off
 *  `receiver`; `via` is its `.call`, `.apply` or `.bind`, and `bound` the
 *  arguments a `.bind` gave it. */
type Value =
  | { readonly kind: "literal"; readonly literal: Literal }
  | {
      readonly kind: "array";
      readonly items: readonly (readonly Value[])[];
      readonly exact: boolean;
    }
  | {
      readonly kind: "object";
      readonly members: ReadonlyMap<string, readonly Value[]>;
      readonly partial: boolean;
    }
  | { readonly kind: "global"; readonly global: Global }
  | {
      readonly kind: "method";
      readonly name: string;
      readonly receiver: readonly Value[];
      readonly via?: "call" | "apply" | "bind";
      readonly bound: readonly Arg[];
    }
  | { readonly kind: "spelled"; readonly range: Range }
  | { readonly kind: Plain };
type Of<K extends Value["kind"]> = Extract<Value, { readonly kind: K }>;

interface Arg {
  readonly values: readonly Value[];
  /** Its expression, when the call spells it. */
  readonly range?: Range;
}

/** A call's arguments by position; `exact` is false after a spread of
 *  unknown length. */
interface Args {
  readonly list: readonly Arg[];
  readonly exact: boolean;
}

/** The functions whose calls the checks read. */
const METHODS = new Set([
  "add",
  "replace",
  "toggle",
  "setAttribute",
  "setAttributeNS",
  "setProperty",
  "removeProperty",
  "set",
  "append",
  "insertRule",
  "addRule",
  "replaceSync",
  "createElement",
  "createElementNS",
  "define",
  "icon",
  "el",
  "assign",
  "defineProperty",
  "defineProperties",
  "get",
  "apply",
  "open",
]);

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
const INDEX = /^(?:0|[1-9]\d*)$/;

const has = (values: readonly Value[], kind: Value["kind"]): boolean =>
  values.some((v) => v.kind === kind);
const literalsOf = (values: readonly Value[]): Literal[] =>
  values.flatMap((v) => (v.kind === "literal" ? [v.literal] : []));
const objectsOf = (values: readonly Value[]): Of<"object">[] =>
  values.flatMap((v) => (v.kind === "object" ? [v] : []));
/** Every item of each array in `values`, as `for…of` or a spread reads them. */
const itemsOf = (values: readonly Value[]): Value[] =>
  values.flatMap((v) => (v.kind === "array" ? v.items.flat() : []));
const globals = (values: readonly Value[]): Set<Global> =>
  new Set(values.flatMap((v) => (v.kind === "global" ? [v.global] : [])));

/** The methods in `values`, one per name and `via`, so one call is read
 *  once: their receivers joined, the first one's bound arguments kept. */
function methodsOf(values: readonly Value[]): Of<"method">[] {
  const out = new Map<string, Of<"method">>();
  for (const v of values) {
    if (v.kind !== "method") {
      continue;
    }
    const key = `${v.name} ${v.via ?? ""}`;
    const known = out.get(key);
    out.set(
      key,
      known === undefined ? v : { ...known, receiver: [...known.receiver, ...v.receiver] },
    );
  }
  return [...out.values()];
}

/** What `name` read off each of `values` can hold. A member named
 *  `navigator` or `crypto` is that global whatever holds it, since every
 *  such object is guarded; a `style` is a declaration on anything but a
 *  dataset. An object's members are a `Map`, so an inherited name such as
 *  `constructor` holds nothing. */
function member(values: readonly Value[], name: string): Value[] {
  const out: Value[] = [];
  if (name === "navigator" || name === "crypto") {
    out.push({ kind: "global", global: name });
  }
  const plain = PLAIN_MEMBERS.get(name);
  if (plain !== undefined && !(plain === "style" && has(values, "dataset"))) {
    out.push({ kind: plain });
  }
  if (METHODS.has(name)) {
    out.push({ kind: "method", name, receiver: values, bound: [] });
  }
  for (const v of values) {
    if (v.kind === "object") {
      out.push(...(v.members.get(name) ?? []));
    } else if (v.kind === "array" && INDEX.test(name)) {
      out.push(...(v.exact ? (v.items[Number(name)] ?? []) : v.items.flat()));
    } else if (v.kind === "global") {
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
      }
    } else if (
      v.kind === "method" &&
      v.via === undefined &&
      (name === "call" || name === "apply" || name === "bind")
    ) {
      out.push({ ...v, via: name });
    }
  }
  return out;
}

/** What a member whose name is unknown can hold: every member of each
 *  object and every item of each array. */
const anyMember = (values: readonly Value[]): Value[] => [
  ...objectsOf(values).flatMap((o) => [...o.members.values()].flat()),
  ...itemsOf(values),
];

/** A key a pattern or a member read names, or the range of its computed
 *  `[…]` expression, read once the file's bindings are known. */
type KeyName = string | Range;

/** One step from a value to what a pattern's target takes: a member, the
 *  items from position `from` on (an array rest), the members but `keys`
 *  (an object rest), or each item (`for…of`). */
type Read =
  | { readonly kind: "member"; readonly key: KeyName }
  | { readonly kind: "tail"; readonly from: number }
  | { readonly kind: "without"; readonly keys: readonly KeyName[] }
  | { readonly kind: "items" };

interface Source {
  readonly range: Range;
  /** The reads from the range's value to the name's. */
  readonly path: readonly Read[];
}

interface Binding {
  readonly scope: Range;
  /** Its initialiser, each default and each later assignment. */
  readonly sources: Source[];
}

/** A destructured key, read off `source`'s value. */
interface Key {
  readonly at: number;
  readonly source: Source;
  readonly key: KeyName;
}

interface Unit extends Lexed {
  readonly bindings: ReadonlyMap<string, readonly Binding[]>;
  readonly keys: readonly Key[];
  readonly cache: Map<Binding, readonly Value[]>;
}

const REBIND = new Set(["=", "||=", "??=", "&&="]);

/** The property key a name, number or string token names. */
function literalKey(u: Lexed, k: number): string | undefined {
  const tk = u.tokens[k];
  if (tk?.kind === "name") {
    return tk.text;
  }
  if (tk?.kind === "number") {
    const n = Number(tk.text.replaceAll("_", ""));
    return Number.isNaN(n) ? tk.text : String(n);
  }
  const l = tk?.kind === "string" ? u.literals.get(k) : undefined;
  return l?.holes.length === 0 ? valueOf(l) : undefined;
}

type Bind = (k: number, sources: readonly Source[]) => void;

/** `lexed` with the names each scope declares: variables, parameters,
 *  functions, classes and imports, each with the values assigned to it. A
 *  `var` binds in its function, or the file, as a hoisted name does. */
function analyse(lexed: Lexed): Unit {
  const t = lexed.tokens;
  const bindings = new Map<string, Binding[]>();
  const keys: Key[] = [];
  const u: Unit = { ...lexed, bindings, keys, cache: new Map() };
  const handled = new Set<number>();
  const root: Range = { from: 0, to: t.length };
  const functions: Range[] = [];
  const declare =
    (scope: Range): Bind =>
    (k, sources) => {
      const name = t[k]?.text ?? "";
      handled.add(k);
      const known = bindings.get(name) ?? [];
      bindings.set(name, known);
      let b = known.find((x) => x.scope.from === scope.from && x.scope.to === scope.to);
      if (b === undefined) {
        b = { scope, sources: [] };
        known.push(b);
      }
      b.sources.push(...sources);
    };
  const assignTo: Bind = (k, sources) => {
    handled.add(k);
    lookup(u, t[k]?.text ?? "", k)?.sources.push(...sources);
  };
  const functionOf = (k: number): Range =>
    functions.reduce(
      (best, r) => (r.from <= k && k < r.to && r.to - r.from < best.to - best.from ? r : best),
      root,
    );
  const keyOf = (k: number): KeyName | undefined =>
    isPunct(t[k], "[") ? { from: k + 1, to: end(u, k) } : literalKey(u, k);
  const defaultOf = (from: number, to: number): Range | undefined => {
    for (let k = from; k < to; k = skip(u, k)) {
      if (isPunct(t[k], "=")) {
        return { from: k + 1, to };
      }
    }
    return undefined;
  };
  // The target of a declaration, parameter or pattern element at `k`, its
  // `= default` before `to` a source of its own.
  const target = (k: number, to: number, sources: readonly Source[], bind: Bind): void => {
    const tk = t[k];
    const named = tk?.kind === "name";
    const fallback = defaultOf(named ? k + 1 : skip(u, k), to);
    const all = fallback === undefined ? sources : [...sources, { range: fallback, path: [] }];
    const next = t[k + 1];
    if (named && !isDot(next) && !isPunct(next, "[") && !isPunct(next, "(")) {
      bind(k, all);
    } else if (isPunct(tk, "{") || isPunct(tk, "[")) {
      pattern(k, all, bind);
    }
  };
  const pattern = (open: number, sources: readonly Source[], bind: Bind): void => {
    handled.add(open);
    const via = (read: Read): Source[] =>
      sources.map((s) => ({ range: s.range, path: [...s.path, read] }));
    if (isPunct(t[open], "[")) {
      slots(u, open).forEach((item, i) => {
        if (item === undefined) {
          return;
        }
        if (isPunct(t[item.from], "...")) {
          target(item.from + 1, item.to, via({ kind: "tail", from: i }), bind);
        } else {
          target(item.from, item.to, via({ kind: "member", key: String(i) }), bind);
        }
      });
      return;
    }
    const named: KeyName[] = [];
    for (const item of list(u, open)) {
      const k = item.from;
      if (isPunct(t[k], "...")) {
        target(k + 1, item.to, via({ kind: "without", keys: [...named] }), bind);
        continue;
      }
      const key = keyOf(k);
      if (key === undefined) {
        continue;
      }
      named.push(key);
      for (const source of sources) {
        keys.push({ at: k, source, key });
      }
      const after = skip(u, k);
      if (isPunct(t[after], ":")) {
        target(after + 1, item.to, via({ kind: "member", key }), bind);
      } else if (t[k]?.kind === "name") {
        target(k, item.to, via({ kind: "member", key }), bind);
      }
    }
  };
  const statementEnd = (k: number): number => (isPunct(t[k], "{") ? skip(u, k) : exprEnd(u, k) + 1);
  const variables = (k: number, block: Range): void => {
    const head =
      isPunct(t[k - 1], "(") &&
      (isWord(t[k - 2], "for") || (isWord(t[k - 2], "await") && isWord(t[k - 3], "for")));
    const scope = isWord(t[k], "var")
      ? functionOf(k)
      : head
        ? { from: k - 1, to: statementEnd(skip(u, k - 1)) }
        : block;
    let d = k + 1;
    for (;;) {
      const named = t[d]?.kind === "name";
      if (!named && !isPunct(t[d], "{") && !isPunct(t[d], "[")) {
        return;
      }
      const name = named ? d + 1 : skip(u, d);
      let j = name;
      const op = t[j];
      const sources: Source[] = [];
      if (isPunct(op, "=") || isWord(op, "of")) {
        const range = { from: j + 1, to: exprEnd(u, j + 1) };
        sources.push({ range, path: isWord(op, "of") ? [{ kind: "items" }] : [] });
        j = range.to;
      } else if (isWord(op, "in")) {
        j = exprEnd(u, j + 1);
      }
      target(d, name, sources, declare(scope));
      if (!isPunct(t[j], ",")) {
        return;
      }
      d = j + 1;
    }
  };
  const arrowEnd = (arrow: number): number =>
    isPunct(t[arrow + 1], "{") ? skip(u, arrow + 1) : exprEnd(u, arrow + 1);
  const bodyOf = (close: number): { block: number } | { arrow: number } | undefined => {
    const next = t[close + 1];
    if (isPunct(next, "=>")) {
      return { arrow: close + 1 };
    }
    return isPunct(next, "{") ? { block: close + 1 } : undefined;
  };
  const params = (open: number, scope: Range): void => {
    for (const item of list(u, open)) {
      const k = isPunct(t[item.from], "...") ? item.from + 1 : item.from;
      target(k, item.to, [], declare(scope));
    }
  };
  // A `(` that opens a function's, method's, arrow's or catch's parameters.
  // A catch block is no function: a `var` in it binds outside.
  const fn = (open: number): void => {
    const close = end(u, open);
    const body = close === open ? undefined : bodyOf(close);
    // `class K extends f(c) {`: the group is a heritage call, its `{` the class body.
    if (body === undefined || ("block" in body && u.classes.has(body.block))) {
      return;
    }
    if ("arrow" in body) {
      const scope = { from: open, to: arrowEnd(body.arrow) };
      functions.push(scope);
      params(open, scope);
      return;
    }
    const prev = t[open - 1];
    const named = prev?.kind === "name" && !CONTROL.has(prev.text) && prev.text !== "await";
    if (named || isPunct(prev, "*")) {
      const scope = { from: open, to: skip(u, body.block) };
      if (!isWord(prev, "catch")) {
        functions.push(scope);
      }
      params(open, scope);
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
      if (tk.kind === "name" && tk.text !== "as" && !isWord(t[j + 1], "as")) {
        declare(root)(j, []);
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
      if (t[n]?.kind === "name" && !isWord(t[n], "extends")) {
        declare(block)(n, []);
      }
    } else if (tk.text === "import") {
      imports(k);
    } else if (isPunct(t[k + 1], "=>")) {
      const scope = { from: k, to: arrowEnd(k + 1) };
      functions.push(scope);
      declare(scope)(k, []);
    }
  }
  const rhs = (eq: number): Source[] => [
    { range: { from: eq + 1, to: exprEnd(u, eq + 1) }, path: [] },
  ];
  for (let k = 0; k < t.length; k++) {
    const tk = t[k];
    const prev = t[k - 1];
    if (handled.has(k) || isDot(prev)) {
      continue;
    }
    const op = t[k + 1];
    if (tk?.kind === "name" && op?.kind === "punct" && REBIND.has(op.text)) {
      assignTo(k, rhs(k + 1));
      continue;
    }
    const eq = end(u, k) + 1;
    if (!isPunct(t[eq], "=") || eq === k + 1) {
      continue;
    }
    // `[a] = …` after an operand is an index write, and `{…} =` is a
    // pattern only where an expression starts.
    const array =
      isPunct(tk, "[") &&
      (prev === undefined ||
        ["{", "}", ";", "(", ",", "=", "["].some((p) => isPunct(prev, p)) ||
        (!endsOperand(prev) && !isPunct(prev, ":")));
    const object = isPunct(tk, "{") && ["(", ",", "=", "["].some((p) => isPunct(prev, p));
    if (array || object) {
      pattern(k, rhs(eq), assignTo);
    }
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
  const out = b.sources.flatMap((s) => through(u, s));
  u.cache.set(b, out);
  return out;
}

/** What `source`'s range holds once its path is read. */
const through = (u: Unit, source: Source): readonly Value[] =>
  source.path.reduce<readonly Value[]>((v, read) => follow(u, v, read), evaluate(u, source.range));

/** The keys a computed key's expression can be, `undefined` when unknown. */
function keysOf(u: Unit, range: Range): string[] | undefined {
  const known = range.to === range.from + 1 ? literalKey(u, range.from) : undefined;
  if (known !== undefined && u.tokens[range.from]?.kind !== "name") {
    return [known];
  }
  const found = strings(u, range);
  return found.length === 0 ? undefined : found;
}

const namesOf = (u: Unit, key: KeyName): string[] | undefined =>
  typeof key === "string" ? [key] : keysOf(u, key);

function follow(u: Unit, values: readonly Value[], read: Read): readonly Value[] {
  switch (read.kind) {
    case "member": {
      const names = namesOf(u, read.key);
      return names === undefined ? anyMember(values) : names.flatMap((n) => member(values, n));
    }
    case "items":
      return itemsOf(values);
    case "tail":
      return values.flatMap((v) =>
        v.kind === "array" ? [{ ...v, items: v.exact ? v.items.slice(read.from) : v.items }] : [],
      );
    case "without": {
      const omit = new Set(read.keys.flatMap((k) => namesOf(u, k) ?? []));
      return objectsOf(values).map((o) => ({
        ...o,
        members: new Map([...o.members].filter(([k]) => !omit.has(k))),
      }));
    }
  }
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

/** The operands the expression in `range` takes its value from: each branch
 *  of `?:`, `||` and `??`, the last operand of `&&`, through parentheses,
 *  `await` and assignments; none for an arrow function. */
function operands(u: Unit, { from, to }: Range): Range[] {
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
  if (top.length === 1 && isPunct(t[from], "(")) {
    return operands(u, { from: from + 1, to: end(u, from) });
  }
  const assign = top.find((k) => {
    const tk = t[k];
    return tk?.kind === "punct" && ASSIGN.has(tk.text);
  });
  if (assign !== undefined) {
    return operands(u, { from: assign + 1, to });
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
        return [...operands(u, { from: q + 1, to: k }), ...operands(u, { from: k + 1, to })];
      }
    }
    return [];
  }
  const ors = top.filter((k) => isPunct(t[k], "||") || isPunct(t[k], "??"));
  if (ors.length > 0) {
    let start = from;
    const out: Range[] = [];
    for (const cut of [...ors, to]) {
      out.push(...operands(u, { from: start, to: cut }));
      start = cut + 1;
    }
    return out;
  }
  const and = top.findLast((k) => isPunct(t[k], "&&"));
  if (and !== undefined) {
    return operands(u, { from: and + 1, to });
  }
  if (isWord(t[from], "await")) {
    return operands(u, { from: from + 1, to });
  }
  return [{ from, to }];
}

/** What the expression in `range` can hold, read through `operands`; an
 *  operand with any other operator holds nothing known. */
function evaluate(u: Unit, range: Range): Value[] {
  return operands(u, range).flatMap((op): Value[] => {
    if (plusCuts(u, op) !== undefined || concatCall(u, op) !== undefined) {
      return [{ kind: "spelled", range: op }];
    }
    const c = chain(u, op.from);
    return c?.end === op.to ? [...c.values] : [];
  });
}

/** Each string `values` can be. */
const textOf = (values: readonly Value[]): string[] =>
  literalsOf(values)
    .filter((l) => l.holes.length === 0)
    .map(valueOf);

/** Each string the expression in `range` can be. */
const strings = (u: Unit, range: Range): string[] => textOf(evaluate(u, range));

/** The arguments a spread of `values` passes. */
function spreadOf(values: readonly Value[]): Args {
  const [only] = values;
  return values.length === 1 && only?.kind === "array" && only.exact
    ? { list: only.items.map((v) => ({ values: v })), exact: true }
    : { list: [{ values: itemsOf(values) }], exact: false };
}

function argsOf(u: Unit, ranges: readonly Range[]): Args {
  const list: Arg[] = [];
  let exact = true;
  for (const range of ranges) {
    if (!isPunct(u.tokens[range.from], "...")) {
      list.push({ values: evaluate(u, range), range });
      continue;
    }
    const spread = spreadOf(evaluate(u, { from: range.from + 1, to: range.to }));
    list.push(...spread.list);
    exact &&= spread.exact;
  }
  return { list, exact };
}

/** The function a `.bind` call of `m` with `args` returns. */
function bound(m: Of<"method">, args: Args): Of<"method"> {
  const [self, ...rest] = args.list;
  return {
    kind: "method",
    name: m.name,
    receiver: [...m.receiver, ...(self?.values ?? [])],
    bound: [...m.bound, ...rest],
  };
}

/** What the name at `k` holds. `el` and `icon` are also the library's
 *  functions however they are bound, as an import or a parameter holds
 *  nothing known. */
function named(u: Unit, k: number): readonly Value[] {
  const name = u.tokens[k]?.text ?? "";
  const b = lookup(u, name, k);
  const own: Value[] =
    name === "el" || name === "icon" ? [{ kind: "method", name, receiver: [], bound: [] }] : [];
  if (b !== undefined) {
    return [...valuesOf(u, b), ...own];
  }
  if (own.length > 0) {
    return own;
  }
  const g = GLOBAL_NAMES.get(name);
  if (g !== undefined) {
    return [{ kind: "global", global: g }];
  }
  if (name === "customElements") {
    return [{ kind: "registry" }];
  }
  return name === "Object" || name === "Reflect" || name === "true" ? [{ kind: name }] : [];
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
  const items: (readonly Value[])[] = [];
  let exact = true;
  for (const item of slots(u, open)) {
    if (item === undefined || !isPunct(u.tokens[item.from], "...")) {
      items.push(item === undefined ? [] : evaluate(u, item));
      continue;
    }
    const spread = evaluate(u, { from: item.from + 1, to: item.to });
    const [only] = spread;
    if (spread.length === 1 && only?.kind === "array" && only.exact) {
      items.push(...only.items);
    } else {
      exact = false;
      items.push(itemsOf(spread));
    }
  }
  return [{ kind: "array", items, exact }];
}

/** An object literal's members: a spread's, a shorthand name's and each
 *  keyed value's; a method or accessor holds no value read here. */
function object(u: Unit, open: number): Value[] {
  const t = u.tokens;
  const members = new Map<string, readonly Value[]>();
  let partial = false;
  for (const item of list(u, open)) {
    const k = item.from;
    const tk = t[k];
    if (isPunct(tk, "...")) {
      const spread = objectsOf(evaluate(u, { from: k + 1, to: item.to }));
      partial ||= spread.length === 0 || spread.some((o) => o.partial);
      for (const o of spread) {
        for (const [key, values] of o.members) {
          members.set(key, [...(members.get(key) ?? []), ...values]);
        }
      }
      continue;
    }
    if (item.to === k + 1 && tk?.kind === "name") {
      members.set(tk.text, named(u, k));
      continue;
    }
    const colon = skip(u, k);
    if (!isPunct(t[colon], ":")) {
      continue;
    }
    const key = isPunct(tk, "[") ? keysOf(u, { from: k + 1, to: end(u, k) }) : literalKey(u, k);
    if (key === undefined) {
      partial = true;
      continue;
    }
    const values = evaluate(u, { from: colon + 1, to: item.to });
    for (const name of typeof key === "string" ? [key] : key) {
      members.set(name, values);
    }
  }
  return [{ kind: "object", members, partial }];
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
      if (tk.text === "{") {
        return { values: object(u, k), end: skip(u, k) };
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
    } else if (isPunct(tk, "[")) {
      const names = keysOf(u, { from: k + 1, to: end(u, k) });
      steps.push({ at: k, receiver, names: names ?? [] });
      values =
        names === undefined ? anyMember(receiver) : names.flatMap((n) => member(receiver, n));
      k = skip(u, k);
    } else if (isPunct(tk, "(")) {
      const args = list(u, k);
      steps.push({ at: k, receiver, args });
      values = receiver.flatMap((v): Value[] =>
        v.kind === "method" && v.via === "bind" ? [bound(v, argsOf(u, args))] : [],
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

// HTML's whitespace is ASCII's; every other Unicode space is part of the name
// or value it sits in: https://infra.spec.whatwg.org/#ascii-whitespace
const SPACES = "\\t\\n\\f\\r ";
const HTML_SPACE = new RegExp(`[${SPACES}]`);
const HTML_WORDS = new RegExp(`[^${SPACES}]+`, "g");
const HTML_TRIM = new RegExp(`^[${SPACES}]+|[${SPACES}]+$`, "g");
/** `s` with the HTML whitespace at its ends removed. */
export const trimHTML = (s: string): string => s.replace(HTML_TRIM, "");
const asciiLower = (s: string): string => s.replace(/[A-Z]+/g, (m) => m.toLowerCase());

/** The names between `from` and `to` in `lit`'s body, leaving out each one a
 *  `${…}` touches unless the `${…}` is the whole name, whose values are read
 *  instead. `markup` decodes character references, as an attribute value's. */
function names(u: Unit, lit: Literal, from = 0, to = lit.body.length, markup = false): string[] {
  const out: string[] = [];
  for (const m of lit.body.slice(from, to).matchAll(HTML_WORDS)) {
    const token = m[0];
    if (!token.includes("\0")) {
      const text = lit.page === true ? token : unescape(token);
      out.push(...((markup ? decode(text).text : text).match(HTML_WORDS) ?? []));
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
  "plaintext",
]);
/** How `tags` reads its text: an HTML page as the HTML tokenizer does, or a
 *  string literal's markup, which may be cut short, may start inside a tag
 *  with no name, quotes values with `\"` and holds `\0` for each `${…}`. */
type Markup = "page" | "literal" | "in-tag";

const TAG_NAMES: Readonly<Record<"page" | "literal", RegExp>> = {
  page: new RegExp(`</?([A-Za-z][^${SPACES}/>]*)`, "y"),
  literal: new RegExp(`</?([A-Za-z][^${SPACES}/>\\0"'\\\\]*)`, "y"),
};
// On a page `=` may start an attribute's name, and `"`, `'` and `<` are part
// of one: https://html.spec.whatwg.org/multipage/parsing.html#before-attribute-name-state
const ATTRIBUTE_NAMES: Readonly<Record<"page" | "literal", RegExp>> = {
  page: new RegExp(`[^${SPACES}/>][^${SPACES}/>=]*`, "y"),
  literal: new RegExp(`[^${SPACES}"'>/=\\0\\\\]+`, "y"),
};

/** Whether `c`, one code unit, is HTML whitespace. */
export const isSpace = (c: string | undefined): boolean =>
  c !== undefined && c !== "" && HTML_SPACE.test(c);

function after(s: string, k: number): number {
  let j = k;
  while (j < s.length && isSpace(s[j])) {
    j++;
  }
  return j;
}

/** Where a comment, doctype, bogus comment or other markup declaration at
 *  the `<` at `lt` ends, or `undefined` when a start tag, an end tag or text
 *  is there: https://html.spec.whatwg.org/multipage/parsing.html#tag-open-state */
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
  if (c === "/" && /[A-Za-z]/.test(body[lt + 2] ?? "")) {
    return undefined;
  }
  return c === "!" || c === "?" || c === "/" ? close(body.indexOf(">", lt + 1), 1) : undefined;
}

const SCRIPT_END = /<\/script(?=[\t\n\f\r />]|$)/iy;
const SCRIPT_START = /<script[\t\n\f\r />]/iy;
const SCRIPT_CLOSE = /<\/script[\t\n\f\r />]/iy;

const matchesAt = (re: RegExp, body: string, k: number): boolean => {
  re.lastIndex = k;
  return re.test(body);
};

/** Where a script's content that starts at `k` ends: a `</script>` inside
 *  `<!--<script>` does not end it.
 *  https://html.spec.whatwg.org/multipage/parsing.html#script-data-state */
function scriptEnd(body: string, k: number, to: number): number {
  let state: "data" | "escaped" | "double" = "data";
  let dashes = 0;
  for (let i = k; i < to; i++) {
    if (state === "data") {
      i = body.indexOf("<", i);
      if (i === -1 || i >= to) {
        return to;
      }
      if (body.startsWith("<!--", i)) {
        state = "escaped";
        dashes = 2;
        i += 3;
      } else if (matchesAt(SCRIPT_END, body, i)) {
        return i;
      }
      continue;
    }
    const c = body[i];
    if (c === "-") {
      dashes++;
      continue;
    }
    const closes = c === ">" && dashes >= 2;
    dashes = 0;
    if (closes) {
      state = "data";
    } else if (c === "<" && state === "escaped") {
      if (matchesAt(SCRIPT_END, body, i)) {
        return i;
      }
      if (matchesAt(SCRIPT_START, body, i)) {
        state = "double";
      }
    } else if (c === "<" && matchesAt(SCRIPT_CLOSE, body, i)) {
      state = "escaped";
    }
  }
  return to;
}

/** Where a raw-text element's content that starts at `k` ends. */
function rawEnd(body: string, name: string, k: number, to: number): number {
  if (name === "script") {
    return scriptEnd(body, k, to);
  }
  if (name === "plaintext") {
    return to;
  }
  const re = new RegExp(String.raw`</${name}(?=[\t\n\f\r />]|$)`, "gi");
  re.lastIndex = k;
  const m = re.exec(body);
  return m === null || m.index >= to ? to : m.index;
}

/** The start tags between `from` and `to`, read in the HTML tokenizer's
 *  states: comments, raw text, quoted values and end tags hold no tags or
 *  attributes, names are ASCII-lowercased and a repeated attribute is
 *  dropped. A page drops a tag the end of its text cuts, as the tokenizer
 *  does; a literal keeps it. */
export function tags(body: string, from: number, to: number, markup: Markup): Tag[] {
  const text = body.slice(0, to);
  const page = markup === "page";
  const tagName = TAG_NAMES[page ? "page" : "literal"];
  const attributeName = ATTRIBUTE_NAMES[page ? "page" : "literal"];
  const out: Tag[] = [];
  let tag: Tag | undefined =
    markup === "in-tag" ? { name: "", at: from, attributes: [] } : undefined;
  let closing = false;
  let k = from;
  while (k < to) {
    if (tag === undefined) {
      const lt = text.indexOf("<", k);
      if (lt === -1) {
        break;
      }
      const skipped = declaration(text, lt, to);
      if (skipped !== undefined) {
        k = skipped;
        continue;
      }
      tagName.lastIndex = lt;
      const m = tagName.exec(text);
      if (m === null) {
        k = lt + 1;
        continue;
      }
      closing = text[lt + 1] === "/";
      tag = { name: asciiLower(m[1] ?? ""), at: lt, attributes: [] };
      k = lt + m[0].length;
      continue;
    }
    if (text[k] === ">") {
      k++;
      if (!closing) {
        out.push(tag);
        if (RAW.has(tag.name)) {
          const stop = rawEnd(text, tag.name, k, to);
          tag.content = { from: k, to: stop };
          k = stop;
        }
      }
      tag = undefined;
      continue;
    }
    attributeName.lastIndex = k;
    const m = attributeName.exec(text);
    if (m === null) {
      k++;
      continue;
    }
    const at = k;
    const name = asciiLower(m[0]);
    const add = (attribute: Attribute) => {
      if (tag !== undefined && !tag.attributes.some((a) => a.name === name)) {
        tag.attributes.push(attribute);
      }
    };
    k = after(text, k + m[0].length);
    if (text[k] !== "=") {
      add({ name, at });
      continue;
    }
    let v = after(text, k + 1);
    const escaped = !page && text[v] === "\\" && /["']/.test(text[v + 1] ?? "");
    const quote = escaped ? text[v + 1] : /["']/.test(text[v] ?? "") ? text[v] : undefined;
    let stop: number;
    if (quote === undefined) {
      stop = v;
      while (stop < to && !isSpace(text[stop]) && text[stop] !== ">") {
        stop++;
      }
      k = stop;
    } else {
      v += escaped ? 2 : 1;
      const close = text.indexOf(quote, v);
      stop = close === -1 ? to : close;
      k = Math.min(stop + 1, to);
      if (escaped && text[stop - 1] === "\\") {
        stop--;
      }
    }
    add({ name, at, value: { from: v, to: stop } });
  }
  if (tag !== undefined && !page && !closing) {
    out.push(tag);
  }
  return out;
}

type Found = Omit<Hit, "line"> & { readonly at: number };

type Add = (at: number, form: Form, values?: readonly string[], tag?: string) => void;

const collector = (found: Found[]): Add => {
  return (at, form, values = [], tag) => {
    for (const value of values.length === 0 ? [""] : values) {
      found.push(tag === undefined || tag === "" ? { at, form, value } : { at, form, value, tag });
    }
  };
};

/** The findings of the `on*` attribute value between `from` and `to` in
 *  `lit`'s body, read as a classic script; a `${…}` in it is a name with no
 *  value. */
function handler(lit: Literal, from: number, to: number): Found[] {
  const raw = lit.body.slice(from, to);
  const escapes = lit.page === true ? undefined : unescaped(raw);
  const d = decode(escapes?.text ?? raw);
  const base = lit.start + 1 + from;
  return shift(source(d.text.replaceAll("\0", "_"), true), (at) => {
    const k = d.origin[at] ?? 0;
    return base + (escapes?.origin[k] ?? k);
  });
}

/** The findings of `list`, tags read in `lit`'s body. */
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
      } else if (name.startsWith("on")) {
        for (const f of handler(lit, value.from, value.to)) {
          add(f.at, f.form, [f.value], f.tag);
        }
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
  const list = tags(text, from, to, "page");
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
    if (tag.name !== "script" || tag.content === undefined || attribute(tag, "src") !== undefined) {
      continue;
    }
    const type = asciiLower(trimHTML(attribute(tag, "type") ?? ""));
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
 *  markup as markup. A TypeScript source is read through Node's type
 *  stripper, so it needs a `node:module` with `stripTypeScriptTypes` (a
 *  TypeError elsewhere), and one the stripper refuses is that one `Refusal`. */
export function scan(text: string, markup = false): readonly Hit[] | readonly [Refusal] {
  if (markup) {
    return lines(text, page(text, 0, text.length), true);
  }
  const js = stripped(text);
  return typeof js === "string" ? lines(js, source(js, false), false) : [js];
}

interface NodeProcess {
  readonly getBuiltinModule?: (id: string) => unknown;
  emitWarning: (warning: string | Error, ...rest: unknown[]) => void;
}

type Strip = (code: string, options: { readonly mode: "strip" }) => string;

const REFUSED = new Set(["ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX", "ERR_INVALID_TYPESCRIPT_SYNTAX"]);

/** `text` with its types blanked, each line kept, or why the stripper
 *  refuses it. https://nodejs.org/api/module.html#modulestriptypescripttypescode-options */
function stripped(text: string): string | Refusal {
  const proc = (globalThis as { readonly process?: NodeProcess }).process;
  const node = proc?.getBuiltinModule?.("node:module") as
    { readonly stripTypeScriptTypes?: unknown } | undefined;
  const strip = node?.stripTypeScriptTypes;
  if (proc === undefined || typeof strip !== "function") {
    throw new TypeError(
      "a TypeScript source is read through node:module's stripTypeScriptTypes: run it in Node 22.13 or later on the 22 line, or 23.2 or later",
    );
  }
  // Node warns once per process that the stripper is experimental, which
  // only the library could act on; every other warning goes through.
  const emit = proc.emitWarning;
  proc.emitWarning = (warning, ...rest) => {
    const type =
      typeof rest[0] === "string" ? rest[0] : (rest[0] as { type?: unknown } | undefined)?.type;
    if (type !== "ExperimentalWarning" || !String(warning).startsWith("stripTypeScriptTypes")) {
      Reflect.apply(emit, proc, [warning, ...rest]);
    }
  };
  const attempt = (code: string): string | Refused => {
    try {
      return (strip as Strip)(code, { mode: "strip" });
    } catch (e) {
      const {
        code: id,
        message,
        stack,
      } = e as { code?: unknown; message?: unknown; stack?: unknown };
      if (typeof id !== "string" || !REFUSED.has(id)) {
        throw e;
      }
      // Node heads the stack with `<file>:<line>` and the line, the file
      // empty here: https://github.com/nodejs/node/blob/main/lib/internal/modules/typescript.js
      const line = /^:(\d+)\n/.exec(String(stack))?.[1];
      return { id, reason: String(message), line: line === undefined ? undefined : Number(line) };
    }
  };
  try {
    const first = attempt(text);
    if (typeof first === "string") {
      return first;
    }
    const { reason, line } = first;
    return line === undefined
      ? { form: "syntax", reason }
      : {
          form: "syntax",
          line: placed(text, line, (variant) => {
            const r = attempt(variant);
            return typeof r !== "string" && r.id === first.id && r.reason === reason
              ? r.line
              : undefined;
          }),
          reason,
        };
  } finally {
    proc.emitWarning = emit;
  }
}

interface Refused {
  readonly id: string;
  readonly reason: string;
  readonly line: number | undefined;
}

const SWC_LINE_END = /\r\n?|\n/g;

/** The source's own line of a refusal Node places on `line`, which swc
 *  counts at LF, CR and CRLF only. An LS or PS on that line is before the
 *  refused syntax when, turned into a CR, or a backslash and a CR inside a
 *  string, it moves the same refusal one line down; `refusedAt` is that
 *  refusal's line in a variant of `text`, `undefined` for any other outcome.
 *  The first one that leaves the refusal on its line ends the walk. */
function placed(
  text: string,
  line: number,
  refusedAt: (variant: string) => number | undefined,
): number {
  const breaks = [...text.matchAll(SWC_LINE_END)];
  const prior = breaks[line - 2];
  const start = prior === undefined ? 0 : prior.index + prior[0].length;
  const stop = breaks[line - 1]?.index ?? text.length;
  let before = 0;
  for (let q = start; q < stop; q++) {
    if (text[q] !== "\u2028" && text[q] !== "\u2029") {
      continue;
    }
    const as = (end: string): number | undefined =>
      refusedAt(text.slice(0, q) + end + text.slice(q + 1));
    let moved = as("\r");
    if (moved !== line && moved !== line + 1) {
      moved = as("\\\r");
    }
    if (moved === line) {
      break;
    }
    if (moved === line + 1) {
      before++;
    }
  }
  return lineOf(text, false)(start) + before;
}

/** The findings of JavaScript `text`; `classic` for a classic script. */
function source(text: string, classic: boolean): Found[] {
  return find(analyse(lex(text, classic)));
}

const TEXT_START = new RegExp(`[^${SPACES}\\0]`);
const STARTS_IN_TAG = new RegExp(`^[A-Za-z_:][\\w:.-]*[${SPACES}]*=`);
const WINDOW_MEMBERS = new Set(["parent", "top", "opener", "frameElement"]);
const SECURE_MEMBERS: ReadonlyMap<Global, ReadonlySet<string>> = new Map([
  ["navigator", new Set(["locks", "clipboard"])],
  ["crypto", new Set(["subtle"])],
]);

// https://tc39.es/ecma262/#prod-ClassElement
const MODIFIERS = new Set(["static", "get", "set", "async", "accessor"]);

/** The name token of each class element and object method: a property name,
 *  which reads no binding. https://tc39.es/ecma262/#prod-ClassElementName */
function propertyNames(u: Lexed): ReadonlySet<number> {
  const t = u.tokens;
  const out = new Set<number>();
  const modifier = (k: number): boolean => {
    const word = t[k];
    const next = t[k + 1];
    if (isPunct(word, "*")) {
      return true;
    }
    if (word?.kind !== "name" || !MODIFIERS.has(word.text) || next === undefined) {
      return false;
    }
    // No line terminator after `async` (https://tc39.es/ecma262/#prod-AsyncMethod)
    // or `accessor` (https://github.com/tc39/proposal-decorators).
    if (next.nl && (word.text === "async" || word.text === "accessor")) {
      return false;
    }
    return (
      ["name", "string", "number"].includes(next.kind) || isPunct(next, "[") || isPunct(next, "*")
    );
  };
  for (const open of u.classes) {
    const close = end(u, open);
    let k = open + 1;
    while (k < close) {
      if (isPunct(t[k], ";")) {
        k++;
        continue;
      }
      while (k < close - 1 && modifier(k)) {
        k++;
      }
      if (t[k]?.kind === "name") {
        out.add(k);
      }
      k = skip(u, k);
      if (isPunct(t[k], "(")) {
        k = skip(u, k);
        k = isPunct(t[k], "{") ? skip(u, k) : k;
      } else if (isPunct(t[k], "{")) {
        k = skip(u, k);
      } else if (isPunct(t[k], "=")) {
        k = exprEnd(u, k + 1, close);
      }
    }
  }
  for (const open of u.objects) {
    for (const r of list(u, open)) {
      let k = r.from;
      while (k < r.to - 1 && modifier(k)) {
        k++;
      }
      if (t[k]?.kind === "name" && isPunct(t[k + 1], "(")) {
        out.add(k);
      }
    }
  }
  return out;
}

function find(u: Unit): Found[] {
  const t = u.tokens;
  const props = propertyNames(u);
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
  const nameValues =
    (form: "class" | "icon") =>
    (k: number, values: readonly Value[] = [], tag?: string): void => {
      const list = new Set(literalsOf(values).flatMap((l) => names(u, l)));
      if (list.size > 0) {
        add(at(k), form, [...list], tag);
      }
    };
  const classValues = nameValues("class");
  const iconValues = nameValues("icon");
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
  // A `[[Set]]` of `names` on `receiver`, as `=`, `Object.assign` and
  // `Reflect.set` write.
  const write = (
    receiver: readonly Value[],
    names: readonly string[],
    op: string,
    rhs: () => readonly Value[],
    k: number,
  ): void => {
    const set = REBIND.has(op);
    const dataset = has(receiver, "dataset");
    if (names.length === 0 && has(receiver, "style")) {
      add(at(k), "property");
    }
    for (const name of names) {
      if (name === "className" && (set || op === "+=") && !dataset) {
        classValues(k, rhs());
      } else if (
        set &&
        // `classList` forwards a write to `value` (DOM, [PutForwards=value]).
        ((name === "value" && has(receiver, "class-list")) || name === "classList")
      ) {
        classValues(k, rhs());
      } else if (name === "cpIcon" && set && dataset) {
        iconValues(k, rhs());
      } else if (
        name === "cssText" ||
        // `style` forwards a write to `cssText` (CSSOM, [PutForwards=cssText]).
        (name === "style" && (set || op === "+=") && !dataset)
      ) {
        add(at(k), "css-text");
      } else if (has(receiver, "style")) {
        add(at(k), "property", [kebab(name)]);
      }
    }
  };
  const assign = (k: number, { list }: Args): void => {
    const [into, ...props] = list;
    if (into === undefined) {
      return;
    }
    for (const p of props) {
      const objects = objectsOf(p.values);
      if (objects.length === 0 || objects.some((o) => o.partial)) {
        write(into.values, [], "=", () => [], k);
      }
      for (const [key, values] of objects.flatMap((o) => [...o.members])) {
        write(into.values, [key], "=", () => values, k);
      }
    }
  };
  // A definition runs no setter but a named property setter's, of which
  // only a dataset's is read (WebIDL, legacy platform object
  // [[DefineOwnProperty]]: https://webidl.spec.whatwg.org/#legacy-platform-object-defineownproperty).
  const define = (k: number, into: readonly Value[], key: string, desc: readonly Value[]) => {
    const data = objectsOf(desc).filter((o) => o.members.has("value"));
    if (has(into, "dataset") && data.length > 0) {
      write(into, [key], "=", () => data.flatMap((o) => o.members.get("value") ?? []), k);
    }
  };
  const el = (k: number, { list: [element, attrs] }: Args): void => {
    const tag = element === undefined ? undefined : textOf(element.values)[0];
    for (const o of objectsOf(attrs?.values ?? [])) {
      for (const [key, values] of o.members) {
        // Every key but `className` and a few properties goes to
        // `setAttribute`, which lowercases it (DOM, setAttribute step 2).
        const name = key === "className" ? "class" : key.toLowerCase();
        if (name === "class") {
          classValues(k, values, tag);
        } else if (name === "data-cp-icon") {
          iconValues(k, values);
        } else if (name === "style") {
          add(at(k), "key-style");
        }
      }
    }
  };
  const call = (receiver: readonly Value[], name: string, args: Args, k: number): void => {
    const { list } = args;
    const [first, second, third] = list;
    const reflect = has(receiver, "Reflect");
    switch (name) {
      case "add":
      case "replace":
      case "toggle":
        if (has(receiver, "class-list")) {
          for (const arg of name === "toggle" ? list.slice(0, 1) : list) {
            classValues(k, arg.values);
          }
        }
        if (name === "replace" && has(receiver, "sheet")) {
          add(at(k), "insert-rule", [name]);
        }
        break;
      case "setAttribute":
      case "setAttributeNS": {
        const [attr, value] = name === "setAttribute" ? list : list.slice(1);
        // An HTML element lowercases the name (DOM, setAttribute step 2).
        const attrs = new Set(textOf(attr?.values ?? []).map((s) => s.toLowerCase()));
        if (attrs.has("class")) {
          classValues(k, value?.values);
        }
        if (attrs.has("data-cp-icon")) {
          iconValues(k, value?.values);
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
        } else if (!(
          name === "setProperty" &&
          first.range !== undefined &&
          second?.range !== undefined &&
          copies(first.range, second.range)
        )) {
          add(at(k), "property", textOf(first.values));
        }
        break;
      case "set":
      case "append":
        if (has(receiver, "style-map")) {
          add(at(k), "property", textOf(first?.values ?? []));
        }
        if (name === "set" && reflect && first !== undefined) {
          write(first.values, textOf(second?.values ?? []), "=", () => third?.values ?? [], k);
        }
        break;
      case "get":
        for (const key of reflect && first !== undefined ? textOf(second?.values ?? []) : []) {
          access(first?.values ?? [], key, k);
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
        if (textOf(element?.values ?? []).some((s) => s.toLowerCase() === "style")) {
          add(at(k), "style-element");
        }
        break;
      }
      case "define":
        if (has(receiver, "registry")) {
          add(at(k), "element", textOf(first?.values ?? []));
        }
        break;
      case "icon":
        iconValues(k, first?.values);
        break;
      case "el":
        el(k, args);
        break;
      case "assign":
        if (has(receiver, "Object")) {
          assign(k, args);
        }
        break;
      case "defineProperty":
        if ((reflect || has(receiver, "Object")) && first !== undefined) {
          for (const key of textOf(second?.values ?? [])) {
            define(k, first.values, key, third?.values ?? []);
          }
        }
        break;
      case "defineProperties":
        if (has(receiver, "Object") && first !== undefined) {
          for (const [key, desc] of objectsOf(second?.values ?? []).flatMap((o) => [
            ...o.members,
          ])) {
            define(k, first.values, key, desc);
          }
        }
        break;
      case "apply":
        if (reflect) {
          const self = second?.values ?? [];
          const passed = third === undefined ? { list: [], exact: false } : spreadOf(third.values);
          for (const m of methodsOf(first?.values ?? [])) {
            invoke({ ...m, receiver: [...m.receiver, ...self] }, passed, k);
          }
        }
        break;
      case "open": {
        const g = globals(receiver);
        if (g.has("window")) {
          add(at(k), "window", ["window.open"]);
        }
        // Only the three-argument form opens a window; the others open the
        // document for writing (HTML, document.open()).
        if (g.has("document") && (!args.exact || list.length >= 3)) {
          add(at(k), "window", ["document.open"]);
        }
        break;
      }
    }
  };
  // A call of `m` with `args`, through its `.call` or `.apply`.
  const invoke = (m: Of<"method">, args: Args, k: number): void => {
    if (m.via === "bind") {
      return;
    }
    const [self, second] = args.list;
    const receiver = m.via === undefined ? m.receiver : [...m.receiver, ...(self?.values ?? [])];
    const own =
      m.via === undefined
        ? args
        : m.via === "call"
          ? { list: args.list.slice(1), exact: args.exact }
          : second === undefined
            ? { list: [], exact: args.exact }
            : spreadOf(second.values);
    call(receiver, m.name, { list: [...m.bound, ...own.list], exact: own.exact }, k);
  };
  // A property name: `{ k: v }`.
  const isKey = (k: number): boolean =>
    isPunct(t[k + 1], ":") && (isPunct(t[k - 1], "{") || isPunct(t[k - 1], ","));

  for (const lit of u.literals.values()) {
    const first = lit.body.search(TEXT_START);
    const inTag = first !== -1 && STARTS_IN_TAG.test(lit.body.slice(first));
    markupFinds(u, lit, tags(lit.body, 0, lit.body.length, inTag ? "in-tag" : "literal"), add);
  }
  for (const c of chains) {
    const first = t[c.start];
    if (isWord(first, "new") && has(c.base, "sheet")) {
      add(at(c.start), "sheet");
    }
    if (
      (isWord(first, "frameElement") || isWord(first, "randomUUID")) &&
      lookup(u, first?.text ?? "", c.start) === undefined &&
      !isKey(c.start) &&
      !props.has(c.start)
    ) {
      add(at(c.start), isWord(first, "frameElement") ? "window" : "secure", [first?.text ?? ""]);
    }
    c.steps.forEach((s, i) => {
      for (const name of s.names ?? []) {
        access(s.receiver, name, s.at);
      }
      if (s.args !== undefined) {
        const args = argsOf(u, s.args);
        for (const m of methodsOf(s.receiver)) {
          invoke(m, args, c.steps[i - 1]?.at ?? c.start);
        }
      }
    });
    const last = c.steps.at(-1);
    const op = t[c.end];
    if (last?.names !== undefined && op?.kind === "punct" && ASSIGN.has(op.text)) {
      const rhs = { from: c.end + 1, to: exprEnd(u, c.end + 1) };
      write(last.receiver, last.names, op.text, () => evaluate(u, rhs), last.at);
    }
  }
  for (const key of u.keys) {
    const values = through(u, key.source);
    for (const name of namesOf(u, key.key) ?? []) {
      access(values, name, key.at);
    }
  }
  for (const s of specifiers(u)) {
    if (s.form === "glob") {
      found.push(
        ...s.patterns.map((value) =>
          s.anyCase
            ? { at: at(s.at), form: s.form, value, anyCase: true as const }
            : { at: at(s.at), form: s.form, value },
        ),
      );
    } else {
      found.push(
        ...s.spellings.map(({ text, known }) =>
          known.length === 1 && known[0] === text
            ? { at: at(s.at), form: s.form, value: text }
            : { at: at(s.at), form: s.form, value: text, known },
        ),
      );
    }
  }
  return found;
}

/** A module a source imports, or an `import.meta.glob` pattern; `at` is the
 *  token its line is read from. */
type Specifier =
  | { readonly at: number; readonly form: "import"; readonly spellings: readonly Spelling[] }
  | {
      readonly at: number;
      readonly form: "glob";
      readonly patterns: readonly string[];
      readonly anyCase: boolean;
    };

/** A specifier as written, each template hole and each operand that spells
 *  no string written `${…}`, and `known`, each specifier it is once every
 *  such part holding strings is read as them. */
interface Spelling {
  readonly text: string;
  readonly known: readonly string[];
}

const HOLE = "${…}";
/** Past this many known specifiers, a part is read as any text, so a chain
 *  of parts holding several strings each cannot grow without bound. */
const KNOWN_LIMIT = 256;

function joined(parts: readonly Spelling[]): Spelling {
  let known = [""];
  for (const p of parts) {
    known =
      known.length * p.known.length > KNOWN_LIMIT
        ? known.map((k) => k + HOLE)
        : known.flatMap((k) => p.known.map((x) => k + x));
  }
  return { text: parts.map((p) => p.text).join(""), known: [...new Set(known)] };
}

const plain = (text: string): Spelling => ({ text, known: [text] });

/** The specifiers `values` spell: a bundler reads each hole of a template as
 *  a wildcard whatever it holds.
 *  https://github.com/rollup/plugins/tree/master/packages/dynamic-import-vars#how-it-works */
function specifiersOf(u: Unit, values: readonly Value[]): Spelling[] {
  return values.flatMap((v): Spelling[] => {
    if (v.kind === "spelled") {
      return [spelling(u, v.range) ?? plain(HOLE)];
    }
    if (v.kind !== "literal") {
      return [];
    }
    const l = v.literal;
    const parts: Spelling[] = [];
    let from = 0;
    for (const h of l.holes) {
      parts.push(plain(unescape(l.body.slice(from, h.from - l.start - 1))));
      parts.push({ text: HOLE, known: held(u, h.tokens) });
      from = h.to - l.start - 1;
    }
    parts.push(plain(unescape(l.body.slice(from))));
    return [joined(parts)];
  });
}

/** Each specifier the expression in `range` can be, `${…}` when none. */
function held(u: Unit, range: Range): readonly string[] {
  const known = specifiersOf(u, evaluate(u, range)).flatMap((s) => s.known);
  return known.length === 0 ? [HOLE] : known;
}

/** An operand or argument of a concatenation: itself when it spells a
 *  specifier, else `${…}` known as each specifier it holds. */
const part = (u: Unit, range: Range): Spelling =>
  spelling(u, range) ?? { text: HOLE, known: held(u, range) };

/** The binary operators binding no tighter than `+`: a `+` chain holding
 *  one at its top level is no concatenation. */
const LOOSER = new Set([
  "-",
  "<<",
  ">>",
  ">>>",
  "<",
  ">",
  "<=",
  ">=",
  "==",
  "!=",
  "===",
  "!==",
  "&",
  "^",
  "|",
  "&&",
  "||",
  "??",
  "?",
  ":",
  ",",
  "=>",
]);

/** The specifier `range` spells as a string, a template, a top-level `+`
 *  chain or a `.concat` call on one, else `undefined`, as Rollup globs each
 *  form, esbuild each but `.concat`.
 *  https://github.com/rollup/plugins/tree/master/packages/dynamic-import-vars#how-it-works
 *  https://esbuild.github.io/api/#glob */
function spelling(u: Unit, range: Range): Spelling | undefined {
  const { from, to } = range;
  const l = u.literals.get(from);
  if (l !== undefined && skip(u, from) === to) {
    return specifiersOf(u, [{ kind: "literal", literal: l }])[0];
  }
  const cuts = plusCuts(u, range);
  if (cuts !== undefined) {
    return joined(
      [...cuts, to].map((end, i) =>
        part(u, { from: i === 0 ? from : (cuts[i - 1] ?? from) + 1, to: end }),
      ),
    );
  }
  const call = concatCall(u, range);
  if (call === undefined) {
    return undefined;
  }
  return joined([part(u, call.receiver), ...list(u, call.open).map((a) => part(u, a))]);
}

/** Whether a glob's options can only leave `caseSensitive` at its default,
 *  `true`: each value an object that holds no other `caseSensitive`.
 *  https://vite.dev/guide/features.html#glob-import */
const caseSensitive = (options: readonly Value[]): boolean =>
  options.length > 0 &&
  options.every((o) => {
    const set = o.kind === "object" ? o.members.get("caseSensitive") : undefined;
    return (
      o.kind === "object" &&
      !o.partial &&
      (set === undefined || (set.length > 0 && set.every((v) => v.kind === "true")))
    );
  });

/** The `+` of a top-level `+` chain in `range`, or `undefined` when it holds
 *  no such chain. */
function plusCuts(u: Unit, { from, to }: Range): number[] | undefined {
  const t = u.tokens;
  const cuts: number[] = [];
  for (let k = from; k < to; k = skip(u, k)) {
    const tk = t[k];
    const prev = t[k - 1];
    const binary = k > from && prev !== undefined && endsOperand(prev);
    if (isWord(tk, "in") || isWord(tk, "instanceof")) {
      return undefined;
    }
    if (tk?.kind !== "punct" || !binary) {
      continue;
    }
    if (tk.text === "+") {
      cuts.push(k);
    } else if (LOOSER.has(tk.text) || ASSIGN.has(tk.text)) {
      return undefined;
    }
  }
  return cuts.length === 0 ? undefined : cuts;
}

/** The receiver and the `(` of a `.concat(…)` or `.concat?.(…)` call that
 *  ends `range`, else `undefined`. */
function concatCall(u: Unit, { from, to }: Range): { receiver: Range; open: number } | undefined {
  const t = u.tokens;
  let last = from;
  for (let k = from; k < to; k = skip(u, k)) {
    last = k;
  }
  const callee = isPunct(t[last - 1], "?.") ? last - 2 : last - 1;
  return callee - 1 > from &&
    isPunct(t[last], "(") &&
    isWord(t[callee], "concat") &&
    isDot(t[callee - 1])
    ? { receiver: { from, to: callee - 1 }, open: last }
    : undefined;
}

/** Each runtime import, re-export and `import()` with a literal, constant,
 *  template or concatenated specifier, and each include pattern of an
 *  `import.meta.glob` call (one starting `!` only excludes). A clause
 *  binding no value, `{}` once its types are stripped, is erased as tsc and
 *  esbuild emit it. https://vite.dev/guide/features.html#glob-import */
function specifiers(u: Unit): Specifier[] {
  const t = u.tokens;
  const out: Specifier[] = [];
  const literal = (k: number): Specifier => ({
    at: k,
    form: "import",
    spellings: strings(u, { from: k, to: k + 1 }).map(plain),
  });
  // `X`, `* as X` and `{…}`, then `from` and the specifier.
  const clause = (k: number): void => {
    let value = false;
    for (let j = k; j < t.length; j = skip(u, j)) {
      const tk = t[j];
      if (isWord(tk, "from") && t[j + 1]?.kind === "string") {
        if (value) {
          out.push(literal(j + 1));
        }
        return;
      }
      if (isPunct(tk, "{")) {
        value ||= list(u, j).length > 0;
      } else if (tk?.kind === "name" || isPunct(tk, "*")) {
        value = true;
      } else if (!isPunct(tk, ",")) {
        return;
      }
    }
  };
  for (let k = 0; k < t.length; k++) {
    const next = t[k + 1];
    if (isDot(t[k - 1]) || !(isWord(t[k], "import") || isWord(t[k], "export"))) {
      continue;
    }
    if (isWord(t[k], "export")) {
      if (isPunct(next, "*") || isPunct(next, "{")) {
        clause(k + 1);
      }
    } else if (isPunct(next, "(")) {
      const [arg] = slots(u, k + 1);
      if (arg !== undefined && arg.from < arg.to) {
        out.push({ at: arg.from, form: "import", spellings: specifiersOf(u, evaluate(u, arg)) });
      }
    } else if (next?.kind === "string") {
      out.push(literal(k + 1));
    } else if (
      isPunct(next, ".") &&
      isWord(t[k + 2], "meta") &&
      isPunct(t[k + 3], ".") &&
      isWord(t[k + 4], "glob") &&
      isPunct(t[k + 5], "(")
    ) {
      const [arg, options] = slots(u, k + 5);
      const values = arg === undefined ? [] : evaluate(u, arg);
      const patterns = [...textOf(values), ...textOf(itemsOf(values))];
      out.push({
        at: k,
        form: "glob",
        patterns: patterns.filter((p) => !p.startsWith("!")),
        anyCase: options !== undefined && !caseSensitive(evaluate(u, options)),
      });
    } else if (!isDot(next)) {
      clause(k + 1);
    }
  }
  return out;
}

/** The 1-based line of each index into `src`. HTML ends a line at CRLF, CR
 *  or LF; ECMAScript at LS and PS too.
 *  https://html.spec.whatwg.org/multipage/parsing.html#preprocessing-the-input-stream
 *  https://tc39.es/ecma262/#sec-line-terminators */
export function lineOf(src: string, markup: boolean): (at: number) => number {
  const breaks = [...src.matchAll(markup ? /\r\n?|\n/g : LINE_ENDS)].map((m) => m.index);
  return (at) => {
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
}

function lines(src: string, found: readonly Found[], markup: boolean): readonly Hit[] {
  const line = lineOf(src, markup);
  return [...found]
    .sort((a, b) => a.at - b.at)
    .map(({ at, ...hit }) => ({ ...hit, line: line(at) }));
}
