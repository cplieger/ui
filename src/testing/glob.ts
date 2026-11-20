/** One piece of a glob: a character, `?`, a `*` run, a class, or text whose
 *  matches the reader does not work out, which may spell anything. */
export type Piece =
  | { readonly kind: "char" | "one" | "star" | "unknown"; readonly text: string }
  | { readonly kind: "set"; readonly text: string; readonly source: string };

/** Past this many alternatives a glob is not expanded, so a chain of brace
 *  pairs cannot hang the check; the caller reads it as matching anything. */
const LIMIT = 1024;

/** Where each structure of a glob closes: `pairs` maps a `(` or `{` to its
 *  partner, `ends` a class's `[` or a quote's `"` to its closing `]` or `"`,
 *  -1 when the glob ends first. */
interface Spans {
  readonly pairs: ReadonlyMap<number, number>;
  readonly ends: ReadonlyMap<number, number>;
}

/** The index of the `]` closing the class opened at `open`, or -1. A `]`
 *  first in the class, or first after `^`, is a member, and a POSIX class
 *  such as `[:alpha:]` closes at its own `:]`. */
function classEnd(g: string, open: number): number {
  let k = open + 1;
  if (g[k] === "^") {
    k++;
  }
  if (g[k] === "]") {
    k++;
  }
  while (k < g.length) {
    if (g[k] === "\\") {
      k += 2;
    } else if (g[k] === "[" && g[k + 1] === ":") {
      const posix = g.indexOf(":]", k + 2);
      k = posix === -1 ? k + 1 : posix + 2;
    } else if (g[k] === "]") {
      return k;
    } else {
      k++;
    }
  }
  return -1;
}

function quoteEnd(g: string, from: number): number {
  for (let k = from; k < g.length; k++) {
    if (g[k] === "\\") {
      k++;
    } else if (g[k] === '"') {
      return k;
    }
  }
  return -1;
}

/** A `[` opens a class only when a `]` follows somewhere, and an unclosed
 *  quote makes the rest of the glob text, as picomatch's parser reads them.
 *  https://github.com/micromatch/picomatch/blob/master/lib/parse.js */
function spans(g: string): Spans {
  const pairs = new Map<number, number>();
  const ends = new Map<number, number>();
  const open: number[] = [];
  for (let k = 0; k < g.length; k++) {
    const c = g[k];
    if (c === "\\") {
      k++;
    } else if (c === '"' || (c === "[" && g.includes("]", k + 1))) {
      const close = c === '"' ? quoteEnd(g, k + 1) : classEnd(g, k);
      ends.set(k, close);
      if (close === -1) {
        break;
      }
      k = close;
    } else if (c === "(" || c === "{") {
      open.push(k);
    } else if (c === ")" || c === "}") {
      const top = open.at(-1);
      if (top !== undefined && g[top] === (c === ")" ? "(" : "{")) {
        pairs.set(top, k);
        open.pop();
      }
    }
  }
  return { pairs, ends };
}

/** The pieces a backslash at `k` spells and the index after them. Before a
 *  letter or digit it is a RegExp escape such as `\x63`, which may spell
 *  any text, so it takes the hex digits and braces after it too. */
function escape(g: string, k: number): [Piece, number] {
  const next = g[k + 1];
  if (next === undefined) {
    return [{ kind: "char", text: "\\" }, k + 1];
  }
  if (!/[\dA-Za-z]/.test(next)) {
    return [{ kind: "char", text: next }, k + 2];
  }
  const tail = /^[\dA-Fa-f{}]*/.exec(g.slice(k + 2))?.[0] ?? "";
  return [{ kind: "unknown", text: g.slice(k, k + 2 + tail.length) }, k + 2 + tail.length];
}

/** A class as a RegExp class, the source picomatch writes for it. */
function set(text: string): Piece {
  const inner = text.slice(1, -1);
  let source = "";
  for (let k = 0; k < inner.length; k++) {
    const c = inner[k] ?? "";
    if (c === "\\") {
      source += inner.slice(k, k + 2);
      k++;
    } else if (c === "[" || (c === "]" && (k === 0 || (k === 1 && inner.startsWith("^"))))) {
      source += `\\${c}`;
    } else {
      source += c;
    }
  }
  if (inner.includes("[:")) {
    return { kind: "unknown", text };
  }
  try {
    new RegExp(`[${source}]`);
  } catch {
    return { kind: "unknown", text };
  }
  return { kind: "set", text, source: `[${source}]` };
}

/** A brace range, `{c..s}`, as picomatch's braces write it: the class of
 *  its sorted ends, else its ends joined by two wildcard characters. Any
 *  other glob syntax inside makes it text that may spell anything.
 *  https://github.com/micromatch/picomatch/blob/master/lib/parse.js */
function range(inner: string): Piece[] {
  const text = `{${inner}}`;
  if (!/^[\w.-]*$/.test(inner)) {
    return [{ kind: "unknown", text }];
  }
  const ends = [...inner.matchAll(/[\w-]+|\.+/g)]
    .map((m) => m[0])
    .filter((v) => !v.startsWith(".") || v.length % 2 === 1)
    .map((v) => (v.startsWith(".") ? "." : v))
    .sort();
  const source = `[${ends.join("-")}]`;
  try {
    new RegExp(source);
    return [{ kind: "set", text, source }];
  } catch {
    const one: Piece = { kind: "one", text: "." };
    return ends.flatMap((v, i) => [
      ...(i > 0 ? [one, one] : []),
      ...Array.from(v, (c): Piece => ({ kind: "char", text: c })),
    ]);
  }
}

function product(heads: Piece[][], tails: readonly Piece[][]): Piece[][] | undefined {
  return heads.length * tails.length > LIMIT
    ? undefined
    : heads.flatMap((h) => tails.map((t) => [...h, ...t]));
}

/** Whether the glob between `from` and `to` holds a `..` outside a nested
 *  brace pair, or a `,` outside any nested pair, skipping escapes, classes
 *  and quotes. */
function holds(g: string, from: number, to: number, sp: Spans, what: "," | ".."): boolean {
  for (let k = from; k < to; k++) {
    const close = sp.pairs.get(k);
    const after = sp.ends.get(k);
    if (g[k] === "\\") {
      k++;
    } else if (after !== undefined) {
      k = after === -1 ? to : after;
    } else if (close !== undefined && (g[k] === "{" || what === ",")) {
      k = close;
    } else if (g.startsWith(what, k)) {
      return true;
    }
  }
  return false;
}

/** How picomatch reads a brace pair: a `..` makes it a range, whatever
 *  else it holds, a top-level `,` a list, and anything else text. */
function braceKind(g: string, from: number, to: number, sp: Spans): "range" | "list" | "text" {
  return holds(g, from, to, sp, "..") ? "range" : holds(g, from, to, sp, ",") ? "list" : "text";
}

/** The alternatives of the glob between `from` and `to`: a `|` splits them,
 *  and a `,` too inside a brace list. */
function level(
  g: string,
  from: number,
  to: number,
  list: boolean,
  sp: Spans,
): Piece[][] | undefined {
  const out: Piece[][] = [];
  let current: Piece[][] | undefined = [[]];
  const push = (...ps: Piece[]): void => {
    current = current?.map((c) => [...c, ...ps]);
  };
  for (let k = from; k < to && current !== undefined;) {
    const c = g[k] ?? "";
    const after = sp.ends.get(k);
    const close = sp.pairs.get(k);
    if (c === "\\") {
      const [p, next] = escape(g, k);
      push(p);
      k = next;
    } else if (after !== undefined && c === "[") {
      push(after === -1 ? { kind: "unknown", text: g.slice(k) } : set(g.slice(k, after + 1)));
      k = after === -1 ? g.length : after + 1;
    } else if (after !== undefined) {
      const end = after === -1 ? g.length : after;
      for (let j = k + 1; j < end;) {
        const [p, next]: [Piece, number] =
          g[j] === "\\" ? escape(g, j) : [{ kind: "char", text: g[j] ?? "" }, j + 1];
        push(p);
        j = next;
      }
      k = end + 1;
    } else if (c === "(" && close !== undefined) {
      const inner = level(g, k + 1, close, false, sp);
      current = inner === undefined ? undefined : product(current, inner);
      k = close + 1;
    } else if (c === "{" && close !== undefined && braceKind(g, k + 1, close, sp) !== "text") {
      const inner =
        braceKind(g, k + 1, close, sp) === "range"
          ? [range(g.slice(k + 1, close))]
          : level(g, k + 1, close, true, sp);
      current = inner === undefined ? undefined : product(current, inner);
      k = close + 1;
    } else if (c === "|" || (list && c === ",")) {
      out.push(...current);
      current = [[]];
      k++;
    } else if (c === "*") {
      const stars = /^\*+/.exec(g.slice(k))?.[0] ?? "*";
      push({ kind: "star", text: stars });
      k += stars.length;
    } else {
      push({ kind: c === "?" ? "one" : "char", text: c });
      k++;
    }
  }
  if (current === undefined) {
    return undefined;
  }
  out.push(...current);
  return out.length > LIMIT ? undefined : out;
}

/** Each alternative `glob`'s braces, ranges, groups and pipes expand to, as
 *  picomatch compiles it with extglobs off, the options Vite's
 *  `import.meta.glob` passes, so `@(a|b)` is the text `@` and a group:
 *  https://github.com/vitejs/vite/blob/main/packages/vite/src/node/plugins/importMetaGlob.ts
 *  `undefined` past `LIMIT` alternatives. */
export function alternatives(glob: string): readonly (readonly Piece[])[] | undefined {
  return level(glob, 0, glob.length, false, spans(glob));
}

export const spell = (pieces: readonly Piece[]): string => pieces.map((p) => p.text).join("");

/** Whether a file the pieces match can end in `suffix`, which holds no `/`:
 *  read from the end, a `*` or a piece that may spell anything takes the
 *  rest of the suffix. */
export function endsIn(pieces: readonly Piece[], suffix: string, anyCase: boolean): boolean {
  let j = suffix.length;
  for (let i = pieces.length - 1; i >= 0 && j > 0; i--) {
    const p = pieces[i];
    const c = suffix[j - 1] ?? "";
    if (p === undefined || p.kind === "star" || p.kind === "unknown") {
      return true;
    }
    const fits =
      p.kind === "one" ||
      (p.kind === "set"
        ? new RegExp(`^${p.source}$`, anyCase ? "i" : "").test(c)
        : anyCase
          ? p.text.toLowerCase() === c.toLowerCase()
          : p.text === c);
    if (!fits) {
      return false;
    }
    j--;
  }
  return j === 0;
}
