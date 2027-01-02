import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { parseForESLint } from "@typescript-eslint/parser";
import { AST_NODE_TYPES, TSESLint, type TSESTree } from "@typescript-eslint/utils";

interface Source {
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

type Node = TSESTree.Node;
type VisitorKeys = ReturnType<typeof parseForESLint>["visitorKeys"];

const kebab = (camel: string): string => camel.replace(/[A-Z]/g, (u) => `-${u.toLowerCase()}`);

/** `node` with the TypeScript wrappers and optional chains around it removed. */
function bareNode(node: Node): Node {
  while (
    node.type === AST_NODE_TYPES.TSAsExpression ||
    node.type === AST_NODE_TYPES.TSNonNullExpression ||
    node.type === AST_NODE_TYPES.TSSatisfiesExpression ||
    node.type === AST_NODE_TYPES.ChainExpression
  ) {
    node = node.expression;
  }
  return node;
}

const memberName = (node: Node): string | undefined => {
  node = bareNode(node);
  if (node.type !== AST_NODE_TYPES.MemberExpression) {
    return undefined;
  }
  if (!node.computed && node.property.type === AST_NODE_TYPES.Identifier) {
    return node.property.name;
  }
  return node.property.type === AST_NODE_TYPES.Literal && typeof node.property.value === "string"
    ? node.property.value
    : undefined;
};

const identifier = (node: Node): string | undefined => {
  node = bareNode(node);
  return node.type === AST_NODE_TYPES.Identifier ? node.name : undefined;
};

/** Whether `node` is some element's `.style`. */
const isStyle = (node: Node): boolean => memberName(node) === "style";

/** One parsed source: its tree, and each identifier's scope reference. */
interface Parsed {
  readonly path: string;
  readonly ast: TSESTree.Program;
  readonly keys: VisitorKeys;
  readonly refs: ReadonlyMap<TSESTree.Identifier, TSESLint.Scope.Reference>;
}

/** The trees of the `sources` that name `word`. What the lists look for needs it,
 *  and to parse every file of ui twice took 15 seconds. */
const parsed = (sources: readonly Source[], word: string): readonly Parsed[] =>
  sources.filter(({ text }) => text.includes(word)).map(parse);

function parse({ path, text }: Source): Parsed {
  const { ast, scopeManager, visitorKeys } = parseForESLint(text, {
    range: true,
    loc: true,
    filePath: path,
  });
  link(visitorKeys, ast);
  const refs = new Map<TSESTree.Identifier, TSESLint.Scope.Reference>();
  for (const scope of scopeManager?.scopes ?? []) {
    for (const ref of scope.references) {
      if (ref.identifier.type === AST_NODE_TYPES.Identifier) {
        refs.set(ref.identifier, ref);
      }
    }
  }
  return { path, ast, keys: visitorKeys, refs };
}

/** Each child node of `node`. */
function* children(keys: VisitorKeys, node: Node): Generator<Node> {
  for (const key of keys[node.type] ?? []) {
    const child: unknown = (node as unknown as Record<string, unknown>)[key];
    for (const c of Array.isArray(child) ? child : [child]) {
      if (typeof c === "object" && c !== null && "type" in c) {
        yield c as Node;
      }
    }
  }
}

/** Each node of `root`, parents before children. */
function* nodes(p: Parsed, root: Node = p.ast): Generator<Node> {
  yield root;
  for (const c of children(p.keys, root)) {
    yield* nodes(p, c);
  }
}

/** Sets each node's `parent`, which the parser leaves to ESLint's traversal. */
function link(keys: VisitorKeys, node: Node): void {
  for (const c of children(keys, node)) {
    (c as { parent: Node }).parent = node;
    link(keys, c);
  }
}

const literal = (node: Node): string | undefined => {
  node = bareNode(node);
  if (node.type === AST_NODE_TYPES.Literal && typeof node.value === "string") {
    return node.value;
  }
  return node.type === AST_NODE_TYPES.TemplateLiteral && node.expressions.length === 0
    ? (node.quasis[0]?.value.cooked ?? undefined)
    : undefined;
};

/** Every string `node` can be: a literal, an array of literals, or an
 *  identifier bound by a `const` to one, or by a `for…of` over one. */
function strings(p: Parsed, node: Node): string[] | undefined {
  node = bareNode(node);
  const one = literal(node);
  if (one !== undefined) {
    return [one];
  }
  if (node.type === AST_NODE_TYPES.ArrayExpression) {
    const items = node.elements.map((e) => (e === null ? undefined : literal(e)));
    return items.every((s) => s !== undefined) ? items : undefined;
  }
  if (node.type !== AST_NODE_TYPES.Identifier) {
    return undefined;
  }
  const def = p.refs.get(node)?.resolved?.defs[0];
  if (def?.type !== TSESLint.Scope.DefinitionType.Variable || def.parent.kind !== "const") {
    return undefined;
  }
  const loop = def.parent.parent;
  if (loop.type === AST_NODE_TYPES.ForOfStatement && loop.left === def.parent) {
    return strings(p, loop.right);
  }
  return def.node.init === null ? undefined : strings(p, def.node.init);
}

/** Whether `call` copies another element's own declaration of `arg`:
 *  `to.style.setProperty(name, from.style.getPropertyValue(name))`. */
function copies(call: TSESTree.CallExpression, arg: Node): boolean {
  const value = call.arguments[1];
  if (arg.type !== AST_NODE_TYPES.Identifier || value?.type !== AST_NODE_TYPES.CallExpression) {
    return false;
  }
  const from = bareNode(value.callee);
  const name = value.arguments[0];
  return (
    memberName(from) === "getPropertyValue" &&
    from.type === AST_NODE_TYPES.MemberExpression &&
    isStyle(from.object) &&
    name?.type === AST_NODE_TYPES.Identifier &&
    name.name === arg.name
  );
}

const lineOf = (node: Node): string => String(node.loc.start.line);

/** Every property `p` writes inline: `style.setProperty` and
 *  `removeProperty`, a `style.<name>` assignment and `Object.assign(style, {…})`.
 *  Throws naming `path:line` for a write whose name it cannot resolve. */
function writes(p: Parsed): string[] {
  const out: string[] = [];
  const unresolved = (node: Node): Error =>
    new Error(`${p.path}:${lineOf(node)}: name the property in a literal or a const`);
  for (const node of nodes(p)) {
    if (node.type === AST_NODE_TYPES.CallExpression) {
      const callee = bareNode(node.callee);
      const method = memberName(callee);
      const arg = node.arguments[0];
      if (
        (method === "setProperty" || method === "removeProperty") &&
        callee.type === AST_NODE_TYPES.MemberExpression &&
        isStyle(callee.object) &&
        arg !== undefined
      ) {
        if (copies(node, arg)) {
          continue;
        }
        const found = strings(p, arg);
        if (found === undefined) {
          throw unresolved(node);
        }
        out.push(...found);
      }
      const target = node.arguments[0];
      const props = node.arguments[1];
      if (
        callee.type === AST_NODE_TYPES.MemberExpression &&
        memberName(callee) === "assign" &&
        identifier(callee.object) === "Object" &&
        target !== undefined &&
        isStyle(target)
      ) {
        if (props?.type !== AST_NODE_TYPES.ObjectExpression) {
          throw unresolved(node);
        }
        for (const prop of props.properties) {
          const key =
            prop.type === AST_NODE_TYPES.Property && !prop.computed ? prop.key : undefined;
          const name =
            key?.type === AST_NODE_TYPES.Identifier
              ? key.name
              : key === undefined
                ? undefined
                : literal(key);
          if (name === undefined) {
            throw unresolved(prop);
          }
          out.push(kebab(name));
        }
      }
    }
    const left =
      node.type === AST_NODE_TYPES.AssignmentExpression ? bareNode(node.left) : undefined;
    if (left?.type === AST_NODE_TYPES.MemberExpression && isStyle(left.object)) {
      const name = memberName(left);
      if (name === undefined) {
        throw unresolved(node);
      }
      if (name !== "cssText") {
        out.push(name.startsWith("--") ? name : kebab(name));
      }
    }
  }
  return out;
}

/** Every property `sources` write inline, marked `"ui"`, and every custom
 *  property `css` reads and neither declares nor any source writes, marked
 *  `"app"`: the properties ui leaves for an app to set. Sorted by name. */
export function styleProperties(sources: readonly Source[], css: string): [string, "app" | "ui"][] {
  // `all` expands to every longhand, so listing it would let checkDOM pass any inline style.
  const ui = new Set(
    parsed(sources, "style")
      .flatMap(writes)
      .filter((n) => n !== "all"),
  );
  const sheet = bare(css);
  const declared = new Set(
    [...sheet.matchAll(/(?:^|[{;\s])(--[\w-]+)\s*:|@property\s+(--[\w-]+)/g)].map(
      (m) => m[1] ?? m[2] ?? "",
    ),
  );
  const app = [...sheet.matchAll(/var\(\s*(--[\w-]+)/g)]
    .map((m) => m[1] ?? "")
    .filter((n) => !declared.has(n) && !ui.has(n));
  return [
    ...sorted(ui).map((n) => [n, "ui"] as [string, "ui"]),
    ...sorted(app).map((n) => [n, "app"] as [string, "app"]),
  ].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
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
    parsed(sources, "customElements").flatMap((p) =>
      [...nodes(p)].flatMap((node) => {
        const callee =
          node.type === AST_NODE_TYPES.CallExpression ? bareNode(node.callee) : undefined;
        const name = node.type === AST_NODE_TYPES.CallExpression ? node.arguments[0] : undefined;
        return callee?.type === AST_NODE_TYPES.MemberExpression &&
          memberName(callee) === "define" &&
          (memberName(callee.object) ?? identifier(callee.object)) === "customElements" &&
          name !== undefined
          ? (strings(p, name) ?? [])
          : [];
      }),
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

const json = (value: string): string => JSON.stringify(value);
const set = (names: readonly string[]): string =>
  names.length === 0
    ? "new Set([])"
    : `new Set([\n${names.map((n) => `  ${json(n)},\n`).join("")}])`;
const list = (names: readonly string[]): string =>
  names.length === 0 ? "[]" : `[\n${names.map((n) => `  ${json(n)},\n`).join("")}]`;
const map = (entries: Iterable<readonly [string, string | number]>): string =>
  `new Map([\n${[...entries].map(([k, v]) => `  [${json(k)}, ${typeof v === "number" ? String(v) : json(v)}],\n`).join("")}])`;

/** `src/testing/lists.gen.js`, the lists `./testing` and `./eslint` share,
 *  as the package under `root` generates them. */
export async function generate(root: string): Promise<string> {
  const css = await readFile(join(root, "css", "system.css"), "utf8");
  const seeds = await readFile(join(root, "src", "foundations", "colour", "seeds.css"), "utf8");
  const sources = await shipped(root);
  const svg = await readdir(join(root, "icons", "svg"));
  return [
    '// @ts-self-types="./lists.gen.d.ts"',
    "// Written by `npm run testing:sync`; never edit.",
    "",
    `export const SYSTEM_CLASSES = ${set(systemClasses(css))};`,
    "",
    `export const STYLE_PROPERTIES = ${map(styleProperties(sources, css))};`,
    "",
    `export const SEED_PROPERTIES = ${list(seedProperties(seeds))};`,
    "",
    `export const SEED_DEFAULTS = ${map(seedDefaults(seeds))};`,
    "",
    `export const ELEMENTS = ${set(elements(sources))};`,
    "",
    `export const ICONS = ${set(icons(svg))};`,
    "",
  ].join("\n");
}
