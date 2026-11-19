import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { pieces, read } from "../css.js";
import { hits, sources } from "./gate.js";

export interface Source {
  /** The path from the package root, as a finding names it. */
  readonly path: string;
  readonly text: string;
}

/** `css` as `read` gives it, with each comment a space and each string `""`. */
const bare = (raw: string): string => {
  const css = read(raw);
  return pieces(css)
    .map((p) => (p.kind === "comment" ? " " : p.kind === "string" ? '""' : css.slice(p.from, p.to)))
    .join("");
};

const sorted = (names: Iterable<string>): string[] => [...new Set(names)].sort();

/** Every class a selector of `css` names, sorted. Throws for a sheet with no
 *  `cp-stack`, so a moved stylesheet cannot empty the list. */
export function systemClasses(css: string): string[] {
  const names: string[] = [];
  for (const m of bare(css).matchAll(/([^{};]*)\{/g)) {
    const prelude = (m[1] ?? "").replace(/^[\t\n ]+|[\t\n ]+$/g, "");
    if (prelude.startsWith("@")) {
      continue;
    }
    const selector = prelude.replace(/\[[^\]]*\]/g, "");
    for (const c of selector.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)) {
      names.push(c[1] ?? "");
    }
  }
  const out = sorted(names);
  if (!out.includes("cp-stack")) {
    throw new Error("the stylesheet names no .cp-stack: is it css/system.css?");
  }
  return out;
}

/** Every property `sources` write inline, and every custom property `css`
 *  reads and never declares, sorted. Throws naming `path:line` for a write
 *  whose name it cannot resolve. */
export function styleProperties(sources: readonly Source[], css: string): string[] {
  const names: string[] = [];
  for (const { path, text } of sources) {
    for (const hit of hits(path, text)) {
      if (hit.form !== "property") {
        continue;
      }
      if (hit.value === "") {
        throw new Error(`${path}:${String(hit.line)}: name the property in a literal or a const`);
      }
      // `all` expands to every longhand, so listing it would let checkDOM pass any inline style.
      if (hit.value !== "all") {
        names.push(hit.value);
      }
    }
  }
  const sheet = bare(css);
  const declared = new Set(
    [...sheet.matchAll(/(?:^|[{;\t\n ])(--[\w-]+)[\t\n ]*:|@property[\t\n ]+(--[\w-]+)/g)].map(
      (m) => m[1] ?? m[2] ?? "",
    ),
  );
  for (const m of sheet.matchAll(/var\([\t\n ]*(--[\w-]+)/g)) {
    const name = m[1] ?? "";
    if (!declared.has(name)) {
      names.push(name);
    }
  }
  return sorted(names);
}

/** Every `--cp-*-h` and `--cp-*-c` the `:root` rule of `seeds` declares,
 *  the tone pair left out, in declaration order. */
export function seedProperties(seeds: string): string[] {
  const root = /(?:^|\})[\t\n ]*:root[\t\n ]*\{([^}]*)\}/.exec(bare(seeds))?.[1] ?? "";
  return [...root.matchAll(/(--cp-[\w-]+-[hc])[\t\n ]*:/g)]
    .map((m) => m[1] ?? "")
    .filter((name) => name !== "--cp-tone-h" && name !== "--cp-tone-c");
}

/** The glyph name of each `.svg` file in `files`, sorted. */
export function icons(files: readonly string[]): string[] {
  return sorted(files.flatMap((f) => (f.endsWith(".svg") ? [f.slice(0, -".svg".length)] : [])));
}

/** Every custom element `sources` define, sorted. */
export function elements(sources: readonly Source[]): string[] {
  return sorted(
    sources.flatMap(({ path, text }) =>
      hits(path, text).flatMap((hit) =>
        hit.form === "element" && hit.value !== "" ? [hit.value] : [],
      ),
    ),
  );
}

const set = (names: readonly string[]): string =>
  names.length === 0 ? "new Set([])" : `new Set([\n${names.map((n) => `  "${n}",\n`).join("")}])`;
const list = (names: readonly string[]): string =>
  names.length === 0 ? "[]" : `[\n${names.map((n) => `  "${n}",\n`).join("")}]`;

/** `src/testing/lists.gen.ts` as the package under `root` generates it. */
export async function generate(root: string): Promise<string> {
  const css = await readFile(join(root, "css", "system.css"), "utf8");
  const seeds = await readFile(join(root, "src", "foundations", "colour", "seeds.css"), "utf8");
  const all = await sources(root);
  // The checks' own probe sets every listed property on a detached element and draws nothing.
  const drawing = all.filter((s) => !s.path.startsWith("src/testing/"));
  const svg = await readdir(join(root, "icons", "svg"));
  return [
    "// Written by `npm run testing:sync`; never edit.",
    "",
    "/** Every class a selector of `css/system.css` names. */",
    `export const SYSTEM_CLASSES: ReadonlySet<string> = ${set(systemClasses(css))};`,
    "",
    "/** Every property ui's sources write inline, and the custom properties",
    " *  `css/system.css` reads for an app to set. */",
    `export const STYLE_PROPERTIES: ReadonlySet<string> = ${set(styleProperties(drawing, css))};`,
    "",
    "/** The seeds an app may set on `:root`. */",
    `export const SEED_PROPERTIES: readonly string[] = ${list(seedProperties(seeds))};`,
    "",
    "/** The custom elements ui defines. */",
    `export const ELEMENTS: ReadonlySet<string> = ${set(elements(all))};`,
    "",
    "/** Every glyph `icons/svg/` holds. */",
    `export const ICONS: ReadonlySet<string> = ${set(icons(svg))};`,
    "",
  ].join("\n");
}
