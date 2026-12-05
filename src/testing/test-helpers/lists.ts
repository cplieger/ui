import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export interface Source {
  /** The path from the package root, as an error names it. */
  readonly path: string;
  readonly text: string;
}

/** `css` with each comment a space and each string `""`, so neither can
 *  name a class or a property. A newline ends a string, as CSS reads it:
 *  https://www.w3.org/TR/css-syntax-3/#consume-string-token */
function bare(css: string): string {
  let out = "";
  for (let k = 0; k < css.length;) {
    const c = css[k] ?? "";
    if (c === "/" && css[k + 1] === "*") {
      const close = css.indexOf("*/", k + 2);
      k = close === -1 ? css.length : close + 2;
      out += " ";
    } else if (c === '"' || c === "'") {
      let j = k + 1;
      while (j < css.length && css[j] !== c && css[j] !== "\n") {
        j += css[j] === "\\" ? 2 : 1;
      }
      k = j + 1;
      out += '""';
    } else {
      out += c;
      k++;
    }
  }
  return out;
}

const sorted = (names: Iterable<string>): string[] => [...new Set(names)].sort();

/** Every class a selector of `css` names, sorted. Throws for a sheet with no
 *  `cp-stack`, so a moved stylesheet cannot empty the list. */
export function systemClasses(css: string): string[] {
  const names: string[] = [];
  for (const m of bare(css).matchAll(/([^{};]*)\{/g)) {
    const prelude = (m[1] ?? "").trim();
    if (prelude.startsWith("@")) {
      continue;
    }
    for (const c of prelude.replace(/\[[^\]]*\]/g, "").matchAll(/\.(-?[A-Za-z_][\w-]*)/g)) {
      names.push(c[1] ?? "");
    }
  }
  const out = sorted(names);
  if (!out.includes("cp-stack")) {
    throw new Error("the stylesheet names no .cp-stack: is it css/system.css?");
  }
  return out;
}

/** `text` with each line that opens with a comment blanked, line count kept. */
const code = (text: string): string =>
  text
    .split("\n")
    .map((l) => (/^\s*(?:\/\/|\/\*|\*)/.test(l) ? "" : l))
    .join("\n");

const lineAt = (text: string, at: number): number => text.slice(0, at).split("\n").length;
const kebab = (camel: string): string => camel.replace(/[A-Z]/g, (u) => `-${u.toLowerCase()}`);
const QUOTED = /^(["'`])([^"'`$]*)\1$/;

/** The property names an argument of `style.setProperty` can be: a literal,
 *  a same-file `const`, or the variable of a `for…of` over literals. */
function names(text: string, arg: string): string[] | undefined {
  const literal = QUOTED.exec(arg)?.[2];
  if (literal !== undefined) {
    return [literal];
  }
  if (!/^[A-Za-z_$][\w$]*$/.test(arg)) {
    return undefined;
  }
  const constant = new RegExp(`\\bconst ${arg}\\s*=\\s*(["'])([^"']*)\\1`).exec(text)?.[2];
  if (constant !== undefined) {
    return [constant];
  }
  const loop = new RegExp(`for \\(const ${arg} of \\[([^\\]]*)\\]\\)`).exec(text)?.[1];
  const items = loop?.split(",").map((s) => QUOTED.exec(s.trim())?.[2]);
  return items?.every((s) => s !== undefined) === true ? items : undefined;
}

/** The keys of the object literal opening at `text[from]`, its nested
 *  template holes removed first. */
function keys(text: string, from: number): string[] {
  let depth = 0;
  let to = from;
  for (; to < text.length; to++) {
    depth += text[to] === "{" ? 1 : text[to] === "}" ? -1 : 0;
    if (depth === 0) {
      break;
    }
  }
  let body = text.slice(from + 1, to);
  for (let prev = ""; prev !== body;) {
    prev = body;
    body = body.replace(/\$\{[^{}]*\}/g, "");
  }
  return [...body.matchAll(/(?:^|,)\s*([A-Za-z]+)\s*:/g)].map((m) => m[1] ?? "");
}

/** Every property `sources` write inline, and every custom property `css`
 *  reads and never declares, sorted. Throws naming `path:line` for a write
 *  whose name it cannot resolve. */
export function styleProperties(sources: readonly Source[], css: string): string[] {
  const out: string[] = [];
  for (const { path, text: raw } of sources) {
    const text = code(raw);
    for (const m of text.matchAll(/\.style\.(?:setProperty|removeProperty)\(\s*([^,)]+)([^;]*)/g)) {
      const arg = (m[1] ?? "").trim();
      const copy = `.style.getPropertyValue(${arg})`;
      if (/^[A-Za-z_$][\w$]*$/.test(arg) && (m[2] ?? "").replace(/\s+/g, "").includes(copy)) {
        continue;
      }
      const found = names(text, arg);
      if (found === undefined) {
        throw new Error(
          `${path}:${String(lineAt(text, m.index))}: name the property in a literal or a const`,
        );
      }
      out.push(...found);
    }
    for (const m of text.matchAll(/\.style\.([A-Za-z]+)\s*=(?!=)/g)) {
      if (m[1] !== "cssText") {
        out.push(kebab(m[1] ?? ""));
      }
    }
    for (const m of text.matchAll(/Object\.assign\(\s*[^,]*?\.style\s*,\s*\{/g)) {
      out.push(...keys(text, m.index + m[0].length - 1).map(kebab));
    }
  }
  const sheet = bare(css);
  const declared = new Set(
    [...sheet.matchAll(/(?:^|[{;\s])(--[\w-]+)\s*:|@property\s+(--[\w-]+)/g)].map(
      (m) => m[1] ?? m[2] ?? "",
    ),
  );
  for (const m of sheet.matchAll(/var\(\s*(--[\w-]+)/g)) {
    if (!declared.has(m[1] ?? "")) {
      out.push(m[1] ?? "");
    }
  }
  // `all` expands to every longhand, so listing it would let checkDOM pass any inline style.
  return sorted(out.filter((n) => n !== "all"));
}

/** Every `--cp-*-h` and `--cp-*-c` the `:root` rule of `seeds` declares,
 *  the tone pair left out, in declaration order. */
export function seedProperties(seeds: string): string[] {
  const root = /(?:^|\})\s*:root\s*\{([^}]*)\}/.exec(bare(seeds))?.[1] ?? "";
  return [...root.matchAll(/(--cp-[\w-]+-[hc])\s*:/g)]
    .map((m) => m[1] ?? "")
    .filter((name) => name !== "--cp-tone-h" && name !== "--cp-tone-c");
}

/** Each seed of `seedProperties` that the `:root` rule of `seeds` sets to a
 *  bare number, with that number, in declaration order. */
export function seedDefaults(seeds: string): Map<string, number> {
  const root = /(?:^|\})\s*:root\s*\{([^}]*)\}/.exec(bare(seeds))?.[1] ?? "";
  const names = new Set(seedProperties(seeds));
  return new Map(
    [...root.matchAll(/(--cp-[\w-]+)\s*:\s*(-?[\d.]+)\s*(?:;|$)/g)]
      .filter((m) => names.has(m[1] ?? ""))
      .map((m) => [m[1] ?? "", Number(m[2])] as const),
  );
}

/** The glyph name of each `.svg` file in `files`, sorted. */
export function icons(files: readonly string[]): string[] {
  return sorted(files.flatMap((f) => (f.endsWith(".svg") ? [f.slice(0, -".svg".length)] : [])));
}

/** Every custom element `sources` define, sorted. */
export function elements(sources: readonly Source[]): string[] {
  return sorted(
    sources.flatMap(({ text }) =>
      [...code(text).matchAll(/customElements\.define\(\s*(["'])([^"']+)\1/g)].map(
        (m) => m[2] ?? "",
      ),
    ),
  );
}

/** ui's shipped modules: no test, test helper or declaration file, and not
 *  src/testing, whose own probe writes every listed property. */
async function shipped(root: string): Promise<Source[]> {
  const files = (await readdir(join(root, "src"), { recursive: true }))
    .map((f) => `src/${f.replaceAll("\\", "/")}`)
    .filter(
      (f) =>
        f.endsWith(".ts") &&
        !f.endsWith(".test.ts") &&
        !f.endsWith(".d.ts") &&
        !f.includes("/test-helpers/") &&
        !f.startsWith("src/testing/"),
    )
    .sort();
  return Promise.all(
    files.map(async (path) => ({ path, text: await readFile(join(root, path), "utf8") })),
  );
}

const set = (names: readonly string[]): string =>
  names.length === 0 ? "new Set([])" : `new Set([\n${names.map((n) => `  "${n}",\n`).join("")}])`;
const list = (names: readonly string[]): string =>
  names.length === 0 ? "[]" : `[\n${names.map((n) => `  "${n}",\n`).join("")}]`;

const map = (entries: ReadonlyMap<string, number>): string =>
  `new Map([\n${[...entries].map(([k, v]) => `  ["${k}", ${String(v)}],\n`).join("")}])`;

/** `src/testing/lists.gen.ts` as the package under `root` generates it. */
export async function generate(root: string): Promise<string> {
  const css = await readFile(join(root, "css", "system.css"), "utf8");
  const seeds = await readFile(join(root, "src", "foundations", "colour", "seeds.css"), "utf8");
  const sources = await shipped(root);
  const svg = await readdir(join(root, "icons", "svg"));
  return [
    "// Written by `npm run testing:sync`; never edit.",
    "",
    "/** Every class a selector of `css/system.css` names. */",
    `export const SYSTEM_CLASSES: ReadonlySet<string> = ${set(systemClasses(css))};`,
    "",
    "/** Every property ui's modules write inline, and the custom properties",
    " *  `css/system.css` reads for an app to set. */",
    `export const STYLE_PROPERTIES: ReadonlySet<string> = ${set(styleProperties(sources, css))};`,
    "",
    "/** The seeds an app may set on `:root`. */",
    `export const SEED_PROPERTIES: readonly string[] = ${list(seedProperties(seeds))};`,
    "",
    "/** The number ui sets each seed to, where it sets one. */",
    `export const SEED_DEFAULTS: ReadonlyMap<string, number> = ${map(seedDefaults(seeds))};`,
    "",
    "/** The custom elements ui defines. */",
    `export const ELEMENTS: ReadonlySet<string> = ${set(elements(sources))};`,
    "",
    "/** Every glyph `icons/svg/` holds. */",
    `export const ICONS: ReadonlySet<string> = ${set(icons(svg))};`,
    "",
  ].join("\n");
}

/** `src/eslint/lists.gen.js`, the lists the eslint plugin reads, as the
 *  package under `root` generates them. */
export async function generatePlugin(root: string): Promise<string> {
  const css = await readFile(join(root, "css", "system.css"), "utf8");
  const sources = await shipped(root);
  const svg = await readdir(join(root, "icons", "svg"));
  return [
    "// Written by `npm run testing:sync`; never edit.",
    "",
    "/** @type {ReadonlySet<string>} */",
    `export const SYSTEM_CLASSES = ${set(systemClasses(css))};`,
    "",
    "/** @type {ReadonlySet<string>} */",
    `export const STYLE_PROPERTIES = ${set(styleProperties(sources, css))};`,
    "",
    "/** @type {ReadonlySet<string>} */",
    `export const ICONS = ${set(icons(svg))};`,
    "",
  ].join("\n");
}
