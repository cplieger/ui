/** How a source writes a class, a style or an element; `value` is the class
 *  name, the property name or the element name, `""` when there is none. */
type Form =
  | "class"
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
}

interface Literal {
  readonly start: number;
  /** The text between the quotes, escapes kept; a `${` ends it with `\0`. */
  readonly body: string;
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
  // The brace depth inside each open template's current `${`.
  const templates: number[] = [];
  const string = (quote: string, start: number): number => {
    let k = start + 1;
    while (k < text.length) {
      const c = text[k];
      if (c === "\\") {
        k += 2;
        continue;
      }
      if (c === quote) {
        literals.push({ start, body: text.slice(start + 1, k) });
        blank(mask, start + 1, k);
        return k + 1;
      }
      if (quote === "`" && c === "$" && text[k + 1] === "{") {
        literals.push({ start, body: `${text.slice(start + 1, k)}\0` });
        blank(mask, start + 1, k);
        templates.push(0);
        return k + 2;
      }
      if (quote !== "`" && c === "\n") {
        break;
      }
      k++;
    }
    literals.push({ start, body: text.slice(start + 1, k) });
    blank(mask, start + 1, k);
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
    if (templates.length > 0) {
      const depth = templates.at(-1) ?? 0;
      if (c === "}" && depth === 0) {
        templates.pop();
        i = string("`", i);
        last = "`";
        continue;
      }
      if (c === "{" || c === "}") {
        templates[templates.length - 1] = depth + (c === "{" ? 1 : -1);
      }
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

/** `text` with each comment blanked to spaces, its newlines kept, so a
 *  position in the result is on the same line as in `text`. */
export function code(text: string): string {
  return lex(text).code;
}

const LITERAL = String.raw`(?:"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|` + "`[^`$]*`)";
const IDENT = String.raw`[A-Za-z_$][\w$]*`;
const IS_LITERAL = new RegExp(`^${LITERAL}$`);
const IS_IDENT = new RegExp(`^${IDENT}$`);
const ENTRY = new RegExp(String.raw`^(${IDENT}|${LITERAL})\s*:\s*([\s\S]*)$`);

const unquote = (literal: string): string => literal.slice(1, -1).replace(/\\(.)/g, "$1");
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

interface Span {
  readonly from: number;
  readonly to: number;
}

/** The top-level items between the bracket at `open` and its match. */
function items(mask: string, open: number): Span[] {
  const list: Span[] = [];
  let depth = 0;
  let from = open + 1;
  const push = (to: number) => {
    let a = from;
    let b = to;
    while (a < b && /\s/.test(mask[a] ?? "")) {
      a++;
    }
    while (b > a && /\s/.test(mask[b - 1] ?? "")) {
      b--;
    }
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

/** The class names a literal's body holds, leaving out each one a `${…}` touches. */
const classNames = (body: string): string[] =>
  body.split(/\s+/).filter((name) => name !== "" && !name.includes("\0"));

/** The body of a string or template literal, `undefined` for anything else. */
function literalBody(arg: string): string | undefined {
  if (IS_LITERAL.test(arg)) {
    return unquote(arg);
  }
  if (arg.length > 1 && arg.startsWith("`") && arg.endsWith("`")) {
    return arg.slice(1, -1).replace(/\$\{[^}]*\}/g, "\0");
  }
  return undefined;
}

/** Each string `arg` can hold: a literal, a same-file `const`, or the variable
 *  of an enclosing `for (const x of [literals])`; `[]` when it is unknown. */
function resolve(arg: string, text: string, at: number): string[] {
  if (IS_LITERAL.test(arg)) {
    return [unquote(arg)];
  }
  if (!IS_IDENT.test(arg)) {
    return [];
  }
  const constant = new RegExp(String.raw`\bconst\s+${escape(arg)}\s*=\s*(${LITERAL})`).exec(text);
  if (constant?.[1] !== undefined) {
    return [unquote(constant[1])];
  }
  const loop = [
    ...text
      .slice(0, at)
      .matchAll(new RegExp(String.raw`for\s*\(\s*const\s+${escape(arg)}\s+of\s*\[([^\]]*)\]`, "g")),
  ].at(-1)?.[1];
  const names = loop
    ?.split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  return names?.every((s) => IS_LITERAL.test(s)) === true ? names.map(unquote) : [];
}

/** An HTML page's text with each comment blanked, read as one markup literal. */
function page(text: string): Lexed {
  const blanked = text.replace(/<!--[\s\S]*?(?:-->|$)/g, (c) => c.replace(/[^\n]/g, " "));
  return { code: blanked, mask: blanked, literals: [{ start: -1, body: blanked }] };
}

/** Every class literal, style write and element definition in a TypeScript
 *  source's text, or in an HTML page's when `markup` is set, comments left out. */
export function scan(text: string, markup = false): readonly Hit[] {
  const { code: src, mask, literals } = markup ? page(text) : lex(text);
  const found: { at: number; form: Form; value: string }[] = [];
  const add = (at: number, form: Form, values: readonly string[] = []) => {
    for (const value of values.length === 0 ? [""] : values) {
      found.push({ at, form, value });
    }
  };
  const all = (re: RegExp) => [...mask.matchAll(re)].map((m) => ({ m, at: m.index }));
  const argsAt = (at: number, length: number) =>
    items(mask, at + length - 1).map((s) => src.slice(s.from, s.to));
  const classWrite = (at: number, arg: string | undefined) => {
    const names = classNames((arg === undefined ? undefined : literalBody(arg)) ?? "");
    if (names.length > 0) {
      add(at, "class", names);
    }
  };
  const entries = (at: number): [string, string][] =>
    items(mask, at)
      .map((s) => src.slice(s.from, s.to))
      .flatMap((entry): [string, string][] => {
        if (IS_IDENT.test(entry)) {
          return [[entry, entry]];
        }
        const m = ENTRY.exec(entry);
        const key = m?.[1];
        if (key === undefined) {
          return [];
        }
        return [[/^["'`]/.test(key) ? unquote(key) : key, m?.[2] ?? ""]];
      });

  for (const lit of literals) {
    const attributes = /(?<![\w$.-])(class|style)\s*=\s*(?:\\?(["'])|(?=[^\s"'\\>]))/g;
    for (const m of lit.body.matchAll(attributes)) {
      const from = m.index + m[0].length;
      const quote = m[2];
      const end =
        quote === undefined ? lit.body.slice(from).search(/[\s>]/) : lit.body.indexOf(quote, from);
      const to = end === -1 ? undefined : quote === undefined ? from + end : end;
      const at = lit.start + 1 + m.index;
      if (m[1] === "class") {
        add(at, "class", classNames(lit.body.slice(from, to).replaceAll("\\", "")));
      } else {
        add(at, "template-style");
      }
    }
    for (const m of lit.body.matchAll(/<style[\s>/]/gi)) {
      add(lit.start + 1 + m.index, "style-element");
    }
  }
  if (markup) {
    return lines(src, found);
  }
  for (const { m, at } of all(/(?<![\w$])className\s*\+?=(?![=>])\s*/g)) {
    const rest = src.slice(at + m[0].length);
    classWrite(at, new RegExp(`^${LITERAL}`).exec(rest)?.[0]);
  }
  for (const { m, at } of all(/\.classList\s*\.\s*(add|toggle|replace)\s*\(/g)) {
    const list = argsAt(at, m[0].length);
    for (const arg of m[1] === "toggle" ? list.slice(0, 1) : list) {
      classWrite(at, arg);
    }
  }
  for (const { m, at } of all(/\.setAttribute\s*\(/g)) {
    const [name, value] = argsAt(at, m[0].length);
    const attribute = name !== undefined && IS_LITERAL.test(name) ? unquote(name) : "";
    if (attribute === "class") {
      classWrite(at, value);
    } else if (attribute === "style") {
      add(at, "attribute-style");
    }
  }
  for (const { m, at } of all(/(?<![\w$.])el\s*\(/g)) {
    const spans = items(mask, at + m[0].length - 1);
    const attrs = spans[1];
    if (attrs === undefined || mask[attrs.from] !== "{") {
      continue;
    }
    for (const [key, value] of entries(attrs.from)) {
      if (key === "class" || key === "className") {
        classWrite(at, value.trim());
      } else if (key === "style") {
        add(at, "key-style");
      }
    }
  }
  for (const { at } of all(/\.cssText\s*\+?=(?![=>])/g)) {
    add(at, "css-text");
  }
  for (const { at } of all(/\bnew\s+CSSStyleSheet\b/g)) {
    add(at, "sheet");
  }
  for (const { at } of all(/\.insertRule\s*\(/g)) {
    add(at, "insert-rule");
  }
  for (const { m, at } of all(/\bcreateElement\s*\(/g)) {
    const [name] = argsAt(at, m[0].length);
    if (name !== undefined && IS_LITERAL.test(name) && unquote(name).toLowerCase() === "style") {
      add(at, "style-element");
    }
  }
  for (const { m, at } of all(/\.style\s*\.\s*(setProperty|removeProperty)\s*\(/g)) {
    const [name = "", value = ""] = argsAt(at, m[0].length);
    const copy = new RegExp(
      String.raw`\.style\s*\.\s*getPropertyValue\s*\(\s*${escape(name)}\s*\)`,
    );
    if (m[1] === "setProperty" && IS_IDENT.test(name) && copy.test(value)) {
      continue;
    }
    add(at, "property", resolve(name, src, at));
  }
  for (const { m, at } of all(/\.style\s*\.\s*([A-Za-z_$][\w$]*)\s*[-+*/]?=(?![=>])/g)) {
    if (m[1] !== "cssText") {
      add(at, "property", [kebab(m[1] ?? "")]);
    }
  }
  for (const { m, at } of all(/\.style\s*\[/g)) {
    const end = items(mask, at + m[0].length - 1);
    const key = end[0];
    const close = key === undefined ? -1 : mask.indexOf("]", key.to);
    if (key !== undefined && /^\s*[-+*/]?=(?![=>])/.test(mask.slice(close + 1))) {
      add(at, "property", resolve(src.slice(key.from, key.to), src, at).map(kebab));
    }
  }
  for (const { m, at } of all(/\bObject\s*\.\s*assign\s*\(/g)) {
    const spans = items(mask, at + m[0].length - 1);
    const [target, ...props] = spans;
    if (target === undefined || !src.slice(target.from, target.to).endsWith(".style")) {
      continue;
    }
    const objects = props.every((p) => mask[p.from] === "{");
    add(
      at,
      "property",
      objects ? props.flatMap((p) => entries(p.from).map(([k]) => kebab(k))) : [],
    );
  }
  for (const { m, at } of all(/\bcustomElements\s*\.\s*define\s*\(/g)) {
    const [name = ""] = argsAt(at, m[0].length);
    add(at, "element", resolve(name, src, at));
  }

  return lines(src, found);
}

function lines(
  src: string,
  found: readonly { at: number; form: Form; value: string }[],
): readonly Hit[] {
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
    .map(({ at, form, value }) => ({ form, line: lineOf(at), value }));
}
