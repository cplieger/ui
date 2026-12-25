/**
 * words.ts: sentences in word files: reading them, filling them, and the
 * types that make a missing word or value a compile error.
 *
 * The form is a small part of ICU MessageFormat: `{name}`, `{n, number}`,
 * `{n, plural, =0 {none} one {# film} other {# films}}`,
 * `{state, select, done {is done} other {runs}}` and named places
 * `<link>words</link>`. A sentence becomes text and named places, never
 * markup, so nothing in a translation or a value can become a page element.
 * @module
 */

/** A filled sentence: text, and named places holding more of it. */
export type Part = string | { readonly place: string; readonly parts: readonly Part[] };
export type Values = Readonly<Record<string, string | number>>;

type Node =
  | string
  | { readonly value: string; readonly grouped: boolean }
  | { readonly count: true }
  | {
      readonly by: string;
      readonly plural: boolean;
      readonly cases: ReadonlyMap<string, readonly Node[]>;
    }
  | { readonly place: string; readonly nodes: readonly Node[] };

/** Reads a sentence. Throws a `SyntaxError` that names the place. */
export function parse(source: string): readonly Node[] {
  let i = 0;
  const fail = (what: string): never => {
    throw new SyntaxError(`${what} at ${String(i)} in “${source}”`);
  };
  const take = (re: RegExp, what: string): string => {
    re.lastIndex = i;
    const m = re.exec(source);
    if (m === null) {
      return fail(`${what} expected`);
    }
    i = re.lastIndex;
    return m[0];
  };
  // Each step ends at the thing it takes, so a long run is read once.
  const space = (): string => take(/\s*/y, "");
  const word = (re: RegExp, what: string): string => {
    space();
    const w = take(re, what);
    space();
    return w;
  };
  const body = (end: string, counted: boolean): readonly Node[] => {
    const out: Node[] = [];
    let text = "";
    const flush = (): void => {
      if (text !== "") {
        out.push(text);
      }
      text = "";
    };
    for (;;) {
      if (end !== "" && source.startsWith(end, i)) {
        i += end.length;
        break;
      }
      const c = source[i];
      if (c === undefined) {
        if (end !== "") {
          fail(`${end} expected`);
        }
        break;
      }
      const place = /<([a-z][a-z0-9_]*)>/y;
      place.lastIndex = i;
      const opened = c === "<" ? place.exec(source)?.[1] : undefined;
      if (c === "{") {
        flush();
        out.push(argument());
      } else if (c === "}") {
        fail("a } without its {");
      } else if (c === "#" && counted) {
        i += 1;
        flush();
        out.push({ count: true });
      } else if (opened !== undefined) {
        i = place.lastIndex;
        flush();
        out.push({ place: opened, nodes: body(`</${opened}>`, counted) });
      } else {
        text += c;
        i += 1;
      }
    }
    flush();
    return out;
  };
  const argument = (): Node => {
    i += 1;
    const name = word(/[a-z][a-z0-9_]*/y, "a name");
    if (take(/[,}]/y, ", or }") === "}") {
      return { value: name, grouped: false };
    }
    const kind = word(/number|plural|select/y, "number, plural or select");
    if (kind === "number") {
      take(/\}/y, "}");
      return { value: name, grouped: true };
    }
    take(/,/y, ",");
    space();
    const cases = new Map<string, readonly Node[]>();
    while (source[i] !== "}") {
      const key = word(/=\d+|[A-Za-z0-9_.-]+/y, "a case");
      take(/\{/y, "{");
      cases.set(key, body("}", kind === "plural"));
      space();
    }
    i += 1;
    if (!cases.has("other")) {
      fail("the case other is missing");
    }
    return { by: name, plural: kind === "plural", cases };
  };
  return body("", false);
}

/** What a sentence needs and holds, for the check of a translation. */
export function holes(source: string): {
  readonly values: Set<string>;
  readonly places: Set<string>;
} {
  const values = new Set<string>();
  const places = new Set<string>();
  const walk = (nodes: readonly Node[]): void => {
    for (const n of nodes) {
      if (typeof n === "string" || "count" in n) {
        continue;
      }
      if ("value" in n) {
        values.add(n.value);
      } else if ("place" in n) {
        places.add(n.place);
        walk(n.nodes);
      } else {
        values.add(n.by);
        for (const c of n.cases.values()) {
          walk(c);
        }
      }
    }
  };
  walk(parse(source));
  return { values, places };
}

/** Fills a sentence. */
export function fill(source: string, values: Values, lang: string): readonly Part[] {
  const grouped = new Intl.NumberFormat(lang);
  const plain = new Intl.NumberFormat(lang, { useGrouping: false });
  const walk = (nodes: readonly Node[], count: number): readonly Part[] => {
    const out: Part[] = [];
    const add = (p: Part): void => {
      const last = out.at(-1);
      if (typeof p === "string" && typeof last === "string") {
        out[out.length - 1] = last + p;
      } else if (p !== "") {
        out.push(p);
      }
    };
    for (const n of nodes) {
      if (typeof n === "string") {
        add(n);
      } else if ("count" in n) {
        add(grouped.format(count));
      } else if ("place" in n) {
        add({ place: n.place, parts: walk(n.nodes, count) });
      } else if ("value" in n) {
        const v = values[n.value];
        if (v === undefined) {
          throw new TypeError(`the value ${n.value} is missing for “${source}”`);
        }
        add(typeof v === "number" ? (n.grouped ? grouped : plain).format(v) : v);
      } else {
        const v = values[n.by];
        if (v === undefined) {
          throw new TypeError(`the value ${n.by} is missing for “${source}”`);
        }
        const key = n.plural ? new Intl.PluralRules(lang).select(Number(v)) : String(v);
        const found =
          n.cases.get(n.plural ? `=${String(v)}` : key) ?? n.cases.get(key) ?? n.cases.get("other");
        for (const p of walk(found ?? [], n.plural ? Number(v) : count)) {
          add(p);
        }
      }
    }
    return out;
  };
  return walk(parse(source), 0);
}

/** A filled sentence as plain text, its places as their words. */
export const plainText = (parts: readonly Part[]): string =>
  parts.map((p) => (typeof p === "string" ? p : plainText(p.parts))).join("");

const ACCENTS: Readonly<Record<string, string>> = {
  a: "á",
  c: "ç",
  e: "é",
  i: "í",
  n: "ñ",
  o: "ô",
  s: "š",
  u: "ü",
  y: "ý",
  z: "ž",
  A: "Å",
  C: "Ç",
  E: "É",
  I: "Î",
  N: "Ñ",
  O: "Ö",
  S: "Š",
  U: "Û",
  Y: "Ý",
  Z: "Ž",
};
const MIRROR = "אבגדהוזחטיכלמנסעפצקרשת";

/** An artificial language, to see on a screen what a real one would break:
 *  `en-XA` has accents, brackets and at least 40 percent more text, `ar-XB`
 *  is written from right to left. Values and places stay. */
export function artificial(source: string, lang: "en-XA" | "ar-XB"): string {
  let size = 0;
  const text = (s: string): string => {
    size += s.length;
    return s.replace(/[A-Za-z]/g, (c) =>
      lang === "en-XA" ? (ACCENTS[c] ?? c) : (MIRROR[c.toLowerCase().charCodeAt(0) - 97] ?? c),
    );
  };
  const write = (nodes: readonly Node[]): string =>
    nodes
      .map((n) => {
        if (typeof n === "string") {
          return text(n);
        }
        if ("count" in n) {
          return "#";
        }
        if ("value" in n) {
          return n.grouped ? `{${n.value}, number}` : `{${n.value}}`;
        }
        if ("place" in n) {
          return `<${n.place}>${write(n.nodes)}</${n.place}>`;
        }
        const cases = [...n.cases].map(([k, c]) => `${k} {${write(c)}}`).join(" ");
        return `{${n.by}, ${n.plural ? "plural" : "select"}, ${cases}}`;
      })
      .join("");
  const out = write(parse(source));
  if (lang === "ar-XB") {
    return out;
  }
  // Short words double, sentences grow by 40 percent.
  const more = Math.max(1, Math.ceil(size * (size < 12 ? 1 : 0.4)));
  return `[${out} ${"one two three four five six seven eight nine ten ".repeat(9).slice(0, more).trim()}]`;
}

// ---- types: the values a sentence needs, read out of the English text ----

type Named<
  N extends string,
  V,
> = N extends `${string}${" " | "#" | "{" | "}" | "<" | "." | ","}${string}`
  ? unknown
  : Readonly<Record<N, V>>;
/** The values `S` needs. A case that holds one bare word, `one {film}`,
 *  reads as a value; write `one {# film}`. */
export type Holes<S extends string> = S extends `${string}{${infer R}`
  ? (R extends `${infer N}, plural,${string}` ? Named<N, number> : unknown) &
      (R extends `${infer N}, number}${string}` ? Named<N, number> : unknown) &
      (R extends `${infer N}, select,${string}` ? Named<N, string> : unknown) &
      (R extends `${infer N}}${string}` ? Named<N, string | number> : unknown) &
      Holes<R>
  : unknown;
export type Sentences = Readonly<Record<string, string>>;
/** The fields of `Row` that can stand in a sentence. */
type Sayable<Row> = {
  [F in keyof Row]-?: NonNullable<Row[F]> extends
    string | number | boolean | readonly (string | number)[]
    ? F
    : never;
}[keyof Row];
/** The words whose values are all fields of `Row` that can be said. */
export type FilledBy<W extends Sentences, Row> = {
  [K in keyof W & string]: keyof Holes<W[K]> extends Sayable<Row> ? K : never;
}[keyof W & string];
