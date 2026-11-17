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

interface Span {
  readonly from: number;
  readonly to: number;
}

interface Literal {
  /** The opening quote. */
  readonly start: number;
  /** After the closing quote. */
  readonly end: number;
  /** The text between the quotes, escapes kept, each `${…}` filled with `\0`
   *  so an index into it is still an index into the source. */
  readonly body: string;
  /** Each `${…}`, its delimiters included. */
  readonly holes: readonly Span[];
}

/** A template literal still open: where it starts and its `${…}` so far. */
interface Template {
  readonly start: number;
  readonly holes: Span[];
  /** Where the current `${` starts, and the brace depth inside it. */
  hole: number;
  depth: number;
}

interface Lexed {
  /** The text with each comment blanked. */
  readonly code: string;
  /** `code` with each string, template and regular expression body blanked
   *  too, so a pattern matched on it never matches inside one. */
  readonly mask: string;
  readonly literals: readonly Literal[];
}

// A `/` after one of these, or after a keyword below, opens a regular expression.
const REGEX_AFTER = new Set("(,=:[!&|?{};+-*%<>~^".split(""));
const REGEX_KEYWORD = /(?:^|[^\w$])(?:return|typeof|case|do|else|in|of|void|yield|await)$/;

function lex(text: string): Lexed {
  // UTF-16 units, so an index into either array is an index into `text`.
  const code = text.split("");
  const mask = text.split("");
  const literals: Literal[] = [];
  const blank = (to: string[], from: number, end: number) => {
    for (let k = from; k < end; k++) {
      if (to[k] !== "\n") {
        to[k] = " ";
      }
    }
  };
  // Each template whose `${…}` the lexer is inside, innermost last.
  const templates: Template[] = [];
  const close = (t: Template, to: number, end: number) => {
    const body = text.slice(t.start + 1, to).split("");
    for (const h of t.holes) {
      body.fill("\0", h.from - t.start - 1, h.to - t.start - 1);
    }
    literals.push({ start: t.start, end, body: body.join(""), holes: t.holes });
  };
  const fresh = (start: number): Template => ({ start, holes: [], hole: 0, depth: 0 });
  // `start` is the opening quote, or the `}` that resumes `resume`.
  const string = (quote: string, start: number, resume?: Template): number => {
    let k = start + 1;
    while (k < text.length) {
      const c = text[k];
      if (c === "\\") {
        k += 2;
        continue;
      }
      if (c === quote) {
        blank(mask, start + 1, k);
        if (quote === "`") {
          close(resume ?? fresh(start), k, k + 1);
        } else {
          literals.push({ start, end: k + 1, body: text.slice(start + 1, k), holes: [] });
        }
        return k + 1;
      }
      if (quote === "`" && c === "$" && text[k + 1] === "{") {
        blank(mask, start + 1, k);
        const t = resume ?? fresh(start);
        t.hole = k;
        t.depth = 0;
        templates.push(t);
        return k + 2;
      }
      if (quote !== "`" && c === "\n") {
        break;
      }
      k++;
    }
    blank(mask, start + 1, k);
    if (quote === "`") {
      close(resume ?? fresh(start), k, k);
    } else {
      literals.push({ start, end: k, body: text.slice(start + 1, k), holes: [] });
    }
    return k;
  };
  let last = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i] ?? "";
    const next = text[i + 1];
    if (c === "/" && (next === "/" || next === "*")) {
      const end = next === "/" ? text.indexOf("\n", i) : text.indexOf("*/", i + 2);
      const stop = end === -1 ? text.length : next === "/" ? end : end + 2;
      blank(code, i, stop);
      blank(mask, i, stop);
      i = stop;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      i = string(c, i);
      last = c;
      continue;
    }
    const open = templates.at(-1);
    if (open !== undefined) {
      if (c === "}" && open.depth === 0) {
        templates.pop();
        open.holes.push({ from: open.hole, to: i + 1 });
        i = string("`", i, open);
        last = "`";
        continue;
      }
      if (c === "{" || c === "}") {
        open.depth += c === "{" ? 1 : -1;
      }
    }
    // A postfix `++` or `--` ends an operand, so a `/` after it divides.
    if ((c === "+" || c === "-") && next === c) {
      last = /[\w$)\]]/.test(last) ? "a" : c;
      i += 2;
      continue;
    }
    if (
      c === "/" &&
      (last === "" ||
        REGEX_AFTER.has(last) ||
        REGEX_KEYWORD.test(text.slice(Math.max(0, i - 12), i).trimEnd()))
    ) {
      let k = i + 1;
      let inClass = false;
      while (k < text.length && text[k] !== "\n" && (inClass || text[k] !== "/")) {
        if (text[k] === "\\") {
          k++;
        } else if (text[k] === "[") {
          inClass = true;
        } else if (text[k] === "]") {
          inClass = false;
        }
        k++;
      }
      blank(mask, i + 1, k);
      i = k + 1;
      last = "/";
      continue;
    }
    if (!/\s/.test(c)) {
      last = c;
    }
    i++;
  }
  return { code: code.join(""), mask: mask.join(""), literals };
}

const LITERAL = String.raw`(?:"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|` + "`[^`$]*`)";
const IDENT = String.raw`[A-Za-z_$][\w$]*`;
const IS_IDENT = new RegExp(`^${IDENT}$`);
const ENTRY = new RegExp(String.raw`^(${IDENT}|${LITERAL})\s*:\s*`);

const unquote = (literal: string): string => literal.slice(1, -1).replace(/\\(.)/g, "$1");
const unescape = (body: string): string => body.replace(/\\(.)/g, "$1");
const escape = (name: string): string => name.replaceAll("$", "\\$");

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

const isSpace = (c: string | undefined): boolean => c !== undefined && /\s/.test(c);

/** The last non-space index before `k`, inclusive; -1 when none. */
function before(s: string, k: number): number {
  let j = k;
  while (j >= 0 && isSpace(s[j])) {
    j--;
  }
  return j;
}

/** The first non-space index from `k`. */
function after(s: string, k: number): number {
  let j = k;
  while (j < s.length && isSpace(s[j])) {
    j++;
  }
  return j;
}

/** The index of the bracket that closes the one at `open`, or `s.length`. */
function closing(s: string, open: number): number {
  let depth = 0;
  for (let k = open; k < s.length; k++) {
    const c = s[k];
    if (c === "(" || c === "[" || c === "{") {
      depth++;
    } else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) {
        return k;
      }
    }
  }
  return s.length;
}

/** The top-level items between the bracket at `open` and its match. */
function items(mask: string, open: number): Span[] {
  const list: Span[] = [];
  let depth = 0;
  let from = open + 1;
  const push = (to: number) => {
    const a = after(mask, from);
    const b = before(mask, to - 1) + 1;
    if (a < b) {
      list.push({ from: a, to: b });
    }
  };
  for (let k = open; k < mask.length; k++) {
    const c = mask[k];
    if (c === "(" || c === "[" || c === "{") {
      depth++;
    } else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) {
        push(k);
        return list;
      }
    } else if (c === "," && depth === 1) {
      push(k);
      from = k + 1;
    }
  }
  return list;
}

/** Where the expression starting at `from` ends: a top-level `;` or `,`, an
 *  unmatched closing bracket, or a line break no operator carries over. */
function expression(mask: string, from: number): number {
  let depth = 0;
  for (let k = from; k < mask.length; k++) {
    const c = mask[k] ?? "";
    if (c === "(" || c === "[" || c === "{") {
      depth++;
    } else if (c === ")" || c === "]" || c === "}") {
      if (depth === 0) {
        return k;
      }
      depth--;
    } else if (depth === 0 && (c === ";" || c === ",")) {
      return k;
    } else if (depth === 0 && c === "\n") {
      const prev = mask[before(mask, k - 1)] ?? "";
      const next = mask[after(mask, k)] ?? "";
      if (!/[?:|&+\-*/%=.,(<>!]/.test(prev) && !/[?:|&.+*%=<>]/.test(next)) {
        return k;
      }
    }
  }
  return mask.length;
}

type Global = "window" | "document" | "navigator" | "crypto";

const GLOBALS: ReadonlyMap<string, Global> = new Map([
  ["window", "window"],
  ["self", "window"],
  ["globalThis", "window"],
  ["document", "document"],
  ["navigator", "navigator"],
  ["crypto", "crypto"],
]);

/** The global `object.seg` is, if it is one. A member named `navigator` or
 *  `crypto` is one whatever holds it, since every such object is guarded. */
function step(object: Global | undefined, seg: string): Global | undefined {
  if (seg === "navigator" || seg === "crypto") {
    return seg;
  }
  if (object === "window") {
    return GLOBALS.get(seg);
  }
  return object === "document" && seg === "defaultView" ? "window" : undefined;
}

/** A member read on a global, through any spelling of it. */
interface Access {
  readonly at: number;
  readonly object: Global;
  readonly member: string;
  readonly call: boolean;
}

/** A source after the normalising pass every rule reads: comments blanked,
 *  `x["name"]` read as `x.name`, and each read of a guarded global's member
 *  resolved through qualifier chains, aliases and destructuring. */
interface Normal {
  readonly code: string;
  readonly mask: string;
  readonly literals: readonly Literal[];
  readonly literalAt: ReadonlyMap<number, Literal>;
  readonly accesses: readonly Access[];
  /** Each destructured key's position. */
  readonly keys: ReadonlySet<number>;
}

const KEYWORDS = new Set([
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

/** Whether the `[` at `p` indexes the operand before it. */
function indexes(mask: string, p: number): boolean {
  const prev = before(mask, p - 1);
  const c = mask[prev] ?? "";
  if (c === ")" || c === "]") {
    return true;
  }
  if (c === ".") {
    return mask[prev - 1] === "?";
  }
  if (!/[\w$]/.test(c)) {
    return false;
  }
  const word = /[\w$]+$/.exec(mask.slice(Math.max(0, prev - 15), prev + 1))?.[0] ?? "";
  return !KEYWORDS.has(word);
}

const SEP = String.raw`\s*!?\s*\??\.\s*`;
const SEGMENT = new RegExp(`${SEP}(${IDENT})`, "y");
const CAST = String.raw`\(\s*(${IDENT})\s+as\b[^()]*\)`;
const CHAIN = new RegExp(
  String.raw`(?:(?<![\w$.])(${IDENT})|${CAST}|(?<=[)\]]))((?:${SEP}${IDENT})+)`,
  "g",
);
const WHOLE_CHAIN = new RegExp(`^(?:(${IDENT})|${CAST})((?:${SEP}${IDENT})*)$`);

function segments(text: string, base: number): { at: number; name: string; end: number }[] {
  const out: { at: number; name: string; end: number }[] = [];
  SEGMENT.lastIndex = 0;
  for (let m = SEGMENT.exec(text); m !== null; m = SEGMENT.exec(text)) {
    const name = m[1] ?? "";
    out.push({
      at: base + m.index + m[0].length - name.length,
      name,
      end: base + SEGMENT.lastIndex,
    });
  }
  return out;
}

function normalize({ code: lexedCode, mask: lexedMask, literals: all }: Lexed): Normal {
  const code = lexedCode.split("");
  const mask = lexedMask.split("");
  const literals: Literal[] = [];
  for (const lit of all) {
    const p = before(lexedMask, lit.start - 1);
    const q = after(lexedMask, lit.end);
    if (
      lit.holes.length === 0 &&
      IS_IDENT.test(lit.body) &&
      lexedMask[p] === "[" &&
      lexedMask[q] === "]" &&
      indexes(lexedMask, p)
    ) {
      const dotted = (lexedMask[before(lexedMask, p - 1)] === "." ? "" : ".") + lit.body;
      for (let k = p; k <= q; k++) {
        const c = dotted[k - p] ?? " ";
        code[k] = c;
        mask[k] = c;
      }
    } else {
      literals.push(lit);
    }
  }
  const src = code.join("");
  const masked = mask.join("");

  const aliases = new Map<string, Global>();
  const objectOf = (from: number, to: number): Global | undefined => {
    const m = WHOLE_CHAIN.exec(masked.slice(from, to).trim());
    if (m === null) {
      return undefined;
    }
    const base = m[1] ?? m[2] ?? "";
    let object = GLOBALS.get(base) ?? aliases.get(base);
    for (const seg of segments(m[3] ?? "", 0)) {
      object = step(object, seg.name);
    }
    return object;
  };
  const rhs = (k: number): Span | undefined => {
    const eq = after(masked, k);
    if (masked[eq] !== "=" || /[=>]/.test(masked[eq + 1] ?? "")) {
      return undefined;
    }
    return { from: eq + 1, to: expression(masked, eq + 1) };
  };
  const declarations = [
    ...masked.matchAll(
      new RegExp(String.raw`\b(?:const|let|var)\s+(${IDENT})\s*(?::[^=;\n]*)?`, "g"),
    ),
  ];
  const patterns = [...masked.matchAll(/(?:\b(?:const|let|var)\s*|\(\s*)\{/g)].flatMap((m) => {
    const open = m.index + m[0].length - 1;
    const close = closing(masked, open);
    let k = after(masked, close + 1);
    if (masked[k] === ":") {
      k = masked.slice(k).search(/[=;\n]/) + k;
    }
    const value = rhs(k);
    return value === undefined ? [] : [{ open, value }];
  });
  const accesses: Access[] = [];
  const keys = new Set<number>();
  // `emit` is false while aliases are still being collected.
  const destructure = (open: number, object: Global, emit: boolean) => {
    for (const s of items(masked, open)) {
      const text = src.slice(s.from, s.to);
      const key = new RegExp(`^(?:${IDENT}|${LITERAL})`).exec(text)?.[0];
      if (key === undefined || text.startsWith("...")) {
        continue;
      }
      const name = /^["'`]/.test(key) ? unquote(key) : key;
      const inner = step(object, name);
      const colon = after(masked, s.from + key.length);
      const target = masked[colon] === ":" ? after(masked, colon + 1) : -1;
      if (inner !== undefined) {
        if (target !== -1 && masked[target] === "{") {
          destructure(target, inner, emit);
        } else {
          const alias = target === -1 ? name : /^[\w$]+/.exec(masked.slice(target))?.[0];
          if (alias !== undefined) {
            aliases.set(alias, inner);
          }
        }
      } else if (emit) {
        accesses.push({ at: s.from, object, member: name, call: true });
        keys.add(s.from);
      }
    }
  };
  for (let round = 0, size = -1; round < 4 && size !== aliases.size; round++) {
    size = aliases.size;
    for (const m of declarations) {
      const value = rhs(m.index + m[0].length);
      const object = value === undefined ? undefined : objectOf(value.from, value.to);
      if (object !== undefined && m[1] !== undefined) {
        aliases.set(m[1], object);
      }
    }
    for (const { open, value } of patterns) {
      const object = objectOf(value.from, value.to);
      if (object !== undefined) {
        destructure(open, object, false);
      }
    }
  }
  for (const { open, value } of patterns) {
    const object = objectOf(value.from, value.to);
    if (object !== undefined) {
      destructure(open, object, true);
    }
  }
  for (const m of masked.matchAll(CHAIN)) {
    const base = m[1] ?? m[2];
    let object = base === undefined ? undefined : (GLOBALS.get(base) ?? aliases.get(base));
    const tail = m[3] ?? "";
    for (const seg of segments(tail, m.index + m[0].length - tail.length)) {
      const next = step(object, seg.name);
      if (next === undefined && object !== undefined) {
        const k = after(masked, seg.end);
        const call = masked[k] === "(" || masked.startsWith("?.(", k);
        accesses.push({ at: seg.at, object, member: seg.name, call });
      }
      object = next;
    }
  }
  return {
    code: src,
    mask: masked,
    literals,
    literalAt: new Map(literals.map((l) => [l.start, l])),
    accesses,
    keys,
  };
}

interface Operator {
  readonly at: number;
  readonly op: "?" | ":" | "||" | "??" | "&&" | "=>";
}

/** The `?:`, `||`, `??`, `&&` and `=>` operators between `from` and `to`
 *  outside any bracket. */
function operators(mask: string, from: number, to: number): Operator[] {
  const out: Operator[] = [];
  let depth = 0;
  for (let k = from; k < to; k++) {
    const c = mask[k];
    const next = mask[k + 1] ?? "";
    if (c === "(" || c === "[" || c === "{") {
      depth++;
    } else if (c === ")" || c === "]" || c === "}") {
      depth--;
    } else if (depth !== 0) {
      continue;
    } else if (c === "?" && next === "?") {
      out.push({ at: k, op: "??" });
      k++;
    } else if (c === "?" && next === "." && !/\d/.test(mask[k + 2] ?? "")) {
      k++;
    } else if (c === "?" || c === ":") {
      out.push({ at: k, op: c });
    } else if ((c === "|" || c === "&") && next === c) {
      out.push({ at: k, op: c === "|" ? "||" : "&&" });
      k++;
    } else if (c === "=" && next === ">") {
      out.push({ at: k, op: "=>" });
      k++;
    }
  }
  return out;
}

/** The string literals the expression between `from` and `to` can be: each
 *  branch of `?:`, `??` and `||`, the last operand of `&&`, through
 *  parentheses. A concatenation or any other expression has none. */
function branches(n: Normal, from: number, to: number): Literal[] {
  const a = after(n.mask, from);
  const b = before(n.mask, to - 1) + 1;
  if (a >= b) {
    return [];
  }
  const lit = n.literalAt.get(a);
  if (lit?.end === b) {
    return [lit];
  }
  if (n.mask[a] === "(" && closing(n.mask, a) === b - 1) {
    return branches(n, a + 1, b - 1);
  }
  const ops = operators(n.mask, a, b);
  if (ops.some((o) => o.op === "=>")) {
    return [];
  }
  const q = ops.find((o) => o.op === "?");
  if (q !== undefined) {
    let depth = 0;
    for (const o of ops.slice(ops.indexOf(q) + 1)) {
      if (o.op === "?") {
        depth++;
      } else if (o.op === ":" && depth-- === 0) {
        return [...branches(n, q.at + 1, o.at), ...branches(n, o.at + 1, b)];
      }
    }
    return [];
  }
  const ors = ops.filter((o) => o.op === "||" || o.op === "??");
  if (ors.length > 0) {
    const cuts = [a - 2, ...ors.map((o) => o.at), b];
    return cuts.slice(1).flatMap((end, k) => branches(n, (cuts[k] ?? a) + 2, end));
  }
  const and = ops.filter((o) => o.op === "&&").at(-1);
  return and === undefined ? [] : branches(n, and.at + 2, b);
}

/** The names between `from` and `to` in `lit`'s body, leaving out each one a
 *  `${…}` touches unless the `${…}` is the whole name, whose literal
 *  branches are read instead. */
function names(n: Normal, lit: Literal, from = 0, to = lit.body.length): string[] {
  const out: string[] = [];
  for (const m of lit.body.slice(from, to).matchAll(/\S+/g)) {
    const token = m[0];
    if (!token.includes("\0")) {
      out.push(unescape(token));
      continue;
    }
    const at = lit.start + 1 + from + m.index;
    const hole = lit.holes.find((h) => h.from === at && h.to === at + token.length);
    if (hole !== undefined) {
      out.push(...branches(n, hole.from + 2, hole.to - 1).flatMap((l) => names(n, l)));
    }
  }
  return out;
}

/** Each string the expression in `span` can hold: its literal branches, a
 *  same-file `const`, or the variable of an enclosing
 *  `for (const x of [literals])`; `[]` when it is unknown. */
function strings(n: Normal, span: Span, at: number): string[] {
  const literal = branches(n, span.from, span.to).filter((l) => l.holes.length === 0);
  if (literal.length > 0) {
    return literal.map((l) => unescape(l.body));
  }
  const arg = n.code.slice(span.from, span.to).trim();
  if (!IS_IDENT.test(arg)) {
    return [];
  }
  const constant = new RegExp(String.raw`\bconst\s+${escape(arg)}\s*=\s*(${LITERAL})`).exec(n.code);
  if (constant?.[1] !== undefined) {
    return [unquote(constant[1])];
  }
  const loop = [
    ...n.code
      .slice(0, at)
      .matchAll(new RegExp(String.raw`for\s*\(\s*const\s+${escape(arg)}\s+of\s*\[([^\]]*)\]`, "g")),
  ].at(-1)?.[1];
  const list = loop
    ?.split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  return list?.every((s) => new RegExp(`^${LITERAL}$`).test(s)) === true ? list.map(unquote) : [];
}

interface Attribute {
  readonly name: string;
  readonly at: number;
  readonly value?: Span;
}

interface Tag {
  readonly name: string;
  readonly at: number;
  readonly attributes: Attribute[];
  /** The text of a raw-text element, which holds no markup. */
  content?: Span;
}

const RAW = new Set(["script", "style", "textarea", "title"]);
const TAG_NAME = /<([A-Za-z][^\s/>\0"'\\]*)/y;
const ATTRIBUTE_NAME = /[^\s"'>/=\0\\]+/y;

/** The start tags between `from` and `to`, each attribute name lower-cased
 *  as the HTML parser does, a quoted value never read as attributes. When
 *  `inTag` is set the text starts inside a tag with no name. A value quoted
 *  by `\"` or `\'` is read too, for markup in a string literal. */
function tags(body: string, from: number, to: number, inTag: boolean): Tag[] {
  const out: Tag[] = [];
  const lower = body.toLowerCase();
  let tag: Tag | undefined = inTag ? { name: "", at: from, attributes: [] } : undefined;
  let k = from;
  while (k < to) {
    if (tag === undefined) {
      const lt = body.indexOf("<", k);
      if (lt === -1 || lt >= to) {
        break;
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
        const close = lower.indexOf(`</${tag.name}`, k);
        const end = close === -1 || close > to ? to : close;
        tag.content = { from: k, to: end };
        k = end;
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
    let end: number;
    if (quote === undefined) {
      end = v;
      while (end < to && !/[\s>]/.test(body[end] ?? "")) {
        end++;
      }
      k = end;
    } else {
      v += escaped ? 2 : 1;
      const close = body.indexOf(quote, v);
      end = close === -1 || close > to ? to : close;
      k = Math.min(end + 1, to);
      if (escaped && body[end - 1] === "\\") {
        end--;
      }
    }
    tag.attributes.push({ name, at, value: { from: v, to: end } });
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
function markupFinds(n: Normal, lit: Literal, list: readonly Tag[], add: Add): void {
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
        const found = names(n, lit, value.from, value.to);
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

const spaces = (text: string): string => text.replace(/[^\n]/g, " ");

/** The findings of an HTML page's text between `from` and `to`. */
function page(text: string, from: number, to: number): Found[] {
  const found: Found[] = [];
  const add = collector(found);
  const whole: Literal = { start: -1, end: text.length + 1, body: text, holes: [] };
  const n: Normal = {
    code: text,
    mask: text,
    literals: [],
    literalAt: new Map(),
    accesses: [],
    keys: new Set(),
  };
  const list = tags(text, from, to, false);
  markupFinds(n, whole, list, add);
  const valueOf = (tag: Tag, name: string) => {
    const v = tag.attributes.find((a) => a.name === name);
    return v === undefined
      ? undefined
      : v.value === undefined
        ? ""
        : text.slice(v.value.from, v.value.to);
  };
  for (const tag of list) {
    for (const { name, value } of tag.attributes) {
      if (name.startsWith("on") && value !== undefined) {
        found.push(...source(text.slice(value.from, value.to), value.from));
      }
    }
    if (tag.name !== "script" || tag.content === undefined || valueOf(tag, "src") !== undefined) {
      continue;
    }
    const type = (valueOf(tag, "type") ?? "").trim().toLowerCase();
    const { from: a, to: b } = tag.content;
    if (JAVASCRIPT.has(type)) {
      found.push(...source(text.slice(a, b), a));
    } else if (MARKUP.has(type)) {
      found.push(...page(text, a, b));
    }
  }
  return found;
}

/** Every class, glyph, style and element a source writes, each read of
 *  another window and each secure-context member it uses, in a TypeScript
 *  source's text or, when `markup` is set, an HTML page's, comments left out.
 *  A page's scripts and `on*` attributes are read as TypeScript on the page's
 *  lines, a data block holding markup as markup. */
export function scan(text: string, markup = false): readonly Hit[] {
  if (!markup) {
    return lines(text, source(text, 0));
  }
  const blanked = text.replace(/<!--[\s\S]*?(?:-->|$)/g, spaces);
  return lines(text, page(blanked, 0, blanked.length));
}

/** The findings of TypeScript `text` that starts at `base` in its file. */
function source(text: string, base: number): Found[] {
  return find(normalize(lex(text))).map((f) => ({ ...f, at: f.at + base }));
}

const STARTS_IN_TAG = /^[A-Za-z_:][\w:.-]*\s*=/;
const WINDOW_MEMBERS = new Set(["parent", "top", "opener", "frameElement"]);
const SECURE_MEMBERS: ReadonlyMap<Global, ReadonlySet<string>> = new Map([
  ["navigator", new Set(["locks", "clipboard"])],
  ["crypto", new Set(["subtle"])],
]);

function find(n: Normal): Found[] {
  const { code: src, mask } = n;
  const found: Found[] = [];
  const add = collector(found);
  const all = (re: RegExp) => [...mask.matchAll(re)].map((m) => ({ m, at: m.index }));
  const args = (at: number, length: number) => items(mask, at + length - 1);
  const rest = (at: number, length: number): Span => ({
    from: at + length,
    to: expression(mask, at + length),
  });
  const nameWrite =
    (form: "class" | "icon") =>
    (at: number, span: Span | undefined, tag?: string): void => {
      const list =
        span === undefined ? [] : branches(n, span.from, span.to).flatMap((l) => names(n, l));
      if (list.length > 0) {
        add(at, form, list, tag);
      }
    };
  const classWrite = nameWrite("class");
  const iconWrite = nameWrite("icon");
  const entries = (open: number): { key: string; value: Span }[] =>
    items(mask, open).flatMap((s) => {
      const text = src.slice(s.from, s.to);
      if (IS_IDENT.test(text)) {
        return [{ key: text, value: s }];
      }
      const m = ENTRY.exec(text);
      const key = m?.[1];
      if (m === null || key === undefined) {
        return [];
      }
      return [
        {
          key: /^["'`]/.test(key) ? unquote(key) : key,
          value: { from: s.from + m[0].length, to: s.to },
        },
      ];
    });

  for (const lit of n.literals) {
    const first = lit.body.search(/[^\s\0]/);
    const inTag = first !== -1 && STARTS_IN_TAG.test(lit.body.slice(first));
    markupFinds(n, lit, tags(lit.body, 0, lit.body.length, inTag), add);
  }
  for (const { m, at } of all(/(?<![\w$])className\s*\+?=(?![=>])/g)) {
    classWrite(at, rest(at, m[0].length));
  }
  for (const { m, at } of all(/\.classList\s*\??\.\s*(add|toggle|replace)\s*\(/g)) {
    const list = args(at, m[0].length);
    for (const arg of m[1] === "toggle" ? list.slice(0, 1) : list) {
      classWrite(at, arg);
    }
  }
  for (const { m, at } of all(/\.setAttribute(NS)?\s*\(/g)) {
    const [name, value] = args(at, m[0].length).slice(m[1] === undefined ? 0 : 1);
    // An HTML element lowercases the name (DOM, setAttribute step 2).
    const attributes = new Set(
      name === undefined ? [] : strings(n, name, at).map((s) => s.toLowerCase()),
    );
    if (attributes.has("class")) {
      classWrite(at, value);
    }
    if (attributes.has("data-cp-icon")) {
      iconWrite(at, value);
    }
    if (attributes.has("style")) {
      add(at, "attribute-style");
    }
  }
  for (const { m, at } of all(/(?<![\w$.])el\s*\(/g)) {
    const [element, attrs] = args(at, m[0].length);
    if (attrs === undefined || mask[attrs.from] !== "{") {
      continue;
    }
    const tag = element === undefined ? undefined : strings(n, element, at)[0];
    for (const { key, value } of entries(attrs.from)) {
      if (key === "class" || key === "className") {
        classWrite(at, value, tag);
      } else if (key === "data-cp-icon") {
        iconWrite(at, value);
      } else if (key === "style") {
        add(at, "key-style");
      }
    }
  }
  for (const { m, at } of all(/\.dataset\s*\??\.\s*cpIcon\s*=(?![=>])/g)) {
    iconWrite(at, rest(at, m[0].length));
  }
  for (const { m, at } of all(/\.dataset\s*(?:\?\.)?\s*\[/g)) {
    const [key] = args(at, m[0].length);
    const close = key === undefined ? -1 : mask.indexOf("]", key.to);
    const assign = /^\s*=(?![=>])/.exec(mask.slice(close + 1));
    if (key !== undefined && assign !== null && strings(n, key, at).includes("cpIcon")) {
      iconWrite(at, rest(close + 1, assign[0].length));
    }
  }
  for (const { m, at } of all(/(?<![\w$])icon\s*\(/g)) {
    iconWrite(at, args(at, m[0].length)[0]);
  }
  for (const a of n.accesses) {
    if (
      (a.object === "window" && WINDOW_MEMBERS.has(a.member)) ||
      ((a.object === "window" || a.object === "document") && a.member === "open" && a.call)
    ) {
      add(a.at, "window", [`${a.object}.${a.member}`]);
    } else if (SECURE_MEMBERS.get(a.object)?.has(a.member) === true) {
      add(a.at, "secure", [`${a.object}.${a.member}`]);
    }
  }
  for (const { at } of all(/(?<![\w$.])frameElement(?![\w$])/g)) {
    if (!n.keys.has(at)) {
      add(at, "window", ["frameElement"]);
    }
  }
  for (const { at } of all(/(?<![\w$])randomUUID(?![\w$])/g)) {
    add(at, "secure", ["randomUUID"]);
  }
  for (const { at } of all(/\.cssText\s*\+?=(?![=>])/g)) {
    add(at, "css-text");
  }
  // `style` forwards a write to `cssText` (CSSOM, [PutForwards=cssText]).
  for (const { at } of all(/(?<!\bdataset\s*)\.style\s*\+?=(?![=>])/g)) {
    add(at, "css-text");
  }
  for (const { at } of all(/\bnew\s+(?:[\w$]+\s*\.\s*)*CSSStyleSheet\b/g)) {
    add(at, "sheet");
  }
  for (const { m, at } of all(/\.(insertRule|addRule)\s*\(/g)) {
    add(at, "insert-rule", [m[1] ?? ""]);
  }
  for (const { m, at } of all(/\bcreateElement\s*\(/g)) {
    const [name] = args(at, m[0].length);
    if (name !== undefined && strings(n, name, at).some((s) => s.toLowerCase() === "style")) {
      add(at, "style-element");
    }
  }
  for (const { m, at } of all(/\.style\s*\??\.\s*(setProperty|removeProperty)\s*\(/g)) {
    const [name, value] = args(at, m[0].length);
    if (name === undefined) {
      add(at, "property");
      continue;
    }
    const arg = src.slice(name.from, name.to);
    const copy = new RegExp(
      String.raw`\.style\s*\??\.\s*getPropertyValue\s*\(\s*${escape(arg)}\s*\)`,
    );
    if (
      m[1] === "setProperty" &&
      IS_IDENT.test(arg) &&
      value !== undefined &&
      copy.test(src.slice(value.from, value.to))
    ) {
      continue;
    }
    add(at, "property", strings(n, name, at));
  }
  for (const { m, at } of all(/\.attributeStyleMap\s*\??\.\s*(?:set|append)\s*\(/g)) {
    const [name] = args(at, m[0].length);
    add(at, "property", name === undefined ? [] : strings(n, name, at));
  }
  for (const { m, at } of all(/\.style\s*\??\.\s*([A-Za-z_$][\w$]*)\s*[-+*/]?=(?![=>])/g)) {
    if (m[1] !== "cssText") {
      add(at, "property", [kebab(m[1] ?? "")]);
    }
  }
  for (const { m, at } of all(/\.style\s*(?:\?\.)?\s*\[/g)) {
    const [key] = args(at, m[0].length);
    const close = key === undefined ? -1 : mask.indexOf("]", key.to);
    if (key !== undefined && /^\s*[-+*/]?=(?![=>])/.test(mask.slice(close + 1))) {
      const list = strings(n, key, at);
      const others = list.filter((s) => s !== "cssText");
      if (others.length < list.length) {
        add(at, "css-text");
      }
      if (others.length > 0 || list.length === 0) {
        add(at, "property", others.map(kebab));
      }
    }
  }
  for (const { m, at } of all(/\bObject\s*\.\s*assign\s*\(/g)) {
    const [target, ...props] = args(at, m[0].length);
    if (target === undefined || !/\.style\s*$/.test(mask.slice(target.from, target.to))) {
      continue;
    }
    const objects = props.every((p) => mask[p.from] === "{");
    add(
      at,
      "property",
      objects ? props.flatMap((p) => entries(p.from).map(({ key }) => kebab(key))) : [],
    );
  }
  for (const { m, at } of all(/\bcustomElements\s*\.\s*define\s*\(/g)) {
    const [name] = args(at, m[0].length);
    add(at, "element", name === undefined ? [] : strings(n, name, at));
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
