import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

import { HtmlValidate, type ConfigData, type RuleConfig } from "html-validate";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");

// The repo's html-validate config, which cplieger/ci syncs into every repo
// and every app's web lint runs, so an example an app copies passes there.
// Each rule below differs from it for a cause the config cannot know.
const SYNCED = JSON.parse(await readFile(join(ROOT, ".htmlvalidate.json"), "utf8")) as ConfigData;
const UI_RULES: RuleConfig = {
  // WebKit reads a list that draws no marker as a group unless it says
  // role="list": https://bugs.webkit.org/show_bug.cgi?id=134187
  "no-redundant-role": ["error", { exclude: ["list"] }],
  // A checkbox group posts one name many times, as Go's url.Values reads it.
  "form-dup-name": ["error", { shared: ["radio", "checkbox", "button", "reset", "submit"] }],
  // A filtered listbox and a drawn loader have no native element, and a
  // flush .cp-panel is a region only while it holds nothing that takes focus.
  "prefer-native-element": ["error", { exclude: ["listbox", "progressbar", "region"] }],
};
const DOCUMENTS = new HtmlValidate({
  ...SYNCED,
  root: true,
  rules: { ...SYNCED.rules, ...UI_RULES },
});
// A block is a fragment of a page, so it has no doctype, may name an id
// elsewhere on its page, and starts at whatever heading level its spot has.
const FRAGMENTS = new HtmlValidate({
  ...SYNCED,
  root: true,
  extends: (SYNCED.extends ?? []).filter((p) => p !== "html-validate:document"),
  rules: {
    ...SYNCED.rules,
    ...UI_RULES,
    "heading-level": ["error", { minInitialRank: "any", minSectioningRootInitialRank: "h6" }],
  },
});

// Markdown pages an app reads: npm ships README.md beside `files`.
const PAGES = ["README.md"];
// Whole HTML pages: the reference screens.
const DOCUMENT_DIRS = ["docs/system"];

interface Block {
  page: string;
  /** The page line of the block's first code line. */
  line: number;
  lang: string;
  code: string;
}

async function filesIn(dir: string, ext: string): Promise<string[]> {
  const entries = await readdir(join(ROOT, dir), { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && e.name.endsWith(ext))
    .map((e) => relative(ROOT, join(e.parentPath, e.name)));
}

const ALIASES: Partial<Record<string, string>> = { typescript: "ts", javascript: "js" };

/** Every fenced block on a page, its fence's indent taken off each line. */
function blocks(page: string, text: string): Block[] {
  const out: Block[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const open = /^( *)```(\w+)$/.exec(lines[i] ?? "");
    if (open === null) {
      continue;
    }
    const indent = open[1] ?? "";
    const start = i + 1;
    do {
      i++;
    } while (i < lines.length && !/^ *```$/.test(lines[i] ?? ""));
    const lang = open[2] ?? "";
    out.push({
      page,
      line: start + 1,
      lang: ALIASES[lang] ?? lang,
      code: lines
        .slice(start, i)
        .map((l) => (l.startsWith(indent) ? l.slice(indent.length) : l))
        .join("\n"),
    });
  }
  return out;
}

const pages = [...PAGES, ...(await filesIn("docs", ".md"))].sort();
const all = (
  await Promise.all(pages.map(async (p) => blocks(p, await readFile(join(ROOT, p), "utf8"))))
).flat();
const scripts = all.filter((b) => b.lang === "ts" || b.lang === "js");

const lineAt = (b: Block, index: number) =>
  `${b.page}:${String(b.line + b.code.slice(0, index).split("\n").length - 1)}`;

const sourceOf = (b: Block) =>
  ts.createSourceFile(
    `${b.page}.${b.lang}`,
    b.code,
    ts.ScriptTarget.ESNext,
    true,
    b.lang === "ts" ? ts.ScriptKind.TS : ts.ScriptKind.JS,
  );

const pkg = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8")) as {
  exports: Record<string, string>;
  imports: Record<string, string>;
};
// What an app may import, and the parts by their names inside the package.
const MODULES: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(pkg.exports).map(([key, file]) => [`@cplieger/ui${key.slice(1)}`, file]),
  ),
  ...pkg.imports,
};

/** The repo file `specifier` resolves to, or null when the package names none. */
function target(specifier: string): string | null {
  for (const [key, file] of Object.entries(MODULES)) {
    if (key === specifier) {
      return file.slice(2);
    }
    if (key.endsWith("/*") && specifier.startsWith(key.slice(0, -1))) {
      return file.slice(2, -1) + specifier.slice(key.length - 1);
    }
  }
  return null;
}

/** The names each module gives an importer, read by the compiler. */
function exportedNames(): Map<string, Set<string>> {
  const modules = Object.entries(MODULES)
    .filter(([, file]) => /\.[jt]s$/.test(file))
    .map(([key, file]) => [key, join(ROOT, file)] as const);
  const program = ts.createProgram(
    modules.map(([, file]) => file),
    {
      allowJs: true,
      noEmit: true,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ESNext,
      lib: ["lib.esnext.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
      types: [],
      skipLibCheck: true,
    },
  );
  const checker = program.getTypeChecker();
  return new Map(
    modules.map(([key, file]) => {
      const source = program.getSourceFile(file);
      const symbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
      const names = symbol === undefined ? [] : checker.getExportsOfModule(symbol);
      return [key, new Set(names.map((s) => s.name))];
    }),
  );
}

interface Use {
  at: string;
  specifier: string;
  /** The names a named or default import takes, as the module exports them. */
  names: string[];
}

/** Every module a script block imports, exports from or `import()`s. */
function uses(b: Block): Use[] {
  const out: Use[] = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier !== undefined &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const names: string[] = [];
      const clause = ts.isImportDeclaration(node) ? node.importClause : undefined;
      if (clause?.name !== undefined) {
        names.push("default");
      }
      const bindings =
        clause?.namedBindings ?? (ts.isExportDeclaration(node) ? node.exportClause : undefined);
      if (bindings !== undefined && (ts.isNamedImports(bindings) || ts.isNamedExports(bindings))) {
        names.push(...bindings.elements.map((e) => (e.propertyName ?? e.name).text));
      }
      out.push({
        at: lineAt(b, node.getStart()),
        specifier: node.moduleSpecifier.text,
        names,
      });
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] !== undefined &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      out.push({ at: lineAt(b, node.getStart()), specifier: node.arguments[0].text, names: [] });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceOf(b));
  return out;
}

describe("the docs' examples", () => {
  it("parse as the TypeScript or JavaScript their fence names", () => {
    const broken = scripts.flatMap((b) => {
      const diagnostics = ts.transpileModule(b.code, {
        fileName: `example.${b.lang}`,
        reportDiagnostics: true,
        compilerOptions: { target: ts.ScriptTarget.ESNext, allowJs: true },
      }).diagnostics;
      return (diagnostics ?? []).map(
        (d) =>
          `${lineAt(b, d.start ?? 0)}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`,
      );
    });
    expect(broken).toEqual([]);
  });

  // theme's localStorage key and the shell colours command, which are no class.
  const NOT_CLASSES = new Set(["cp-theme", "cp-shell-colours"]);
  it("name only the cp- classes css/system.css draws", async () => {
    const drawn = new Set(
      (await readFile(join(ROOT, "css/system.css"), "utf8")).match(
        /(?<=\.)cp-[a-z0-9]+(?:-[a-z0-9]+)*/g,
      ),
    );
    const named = (b: Block): [string, number][] => {
      if (b.lang === "html") {
        return [...b.code.matchAll(/\bclass="([^"]*)"/g)].flatMap((m) =>
          (m[1] ?? "")
            .split(/\s+/)
            .filter((c) => c.startsWith("cp-"))
            .map((c): [string, number] => [c, m.index]),
        );
      }
      const pattern =
        b.lang === "css"
          ? /(?<=\.)cp-[a-z0-9]+(?:-[a-z0-9]+)*/g
          : // A cp- word right before "-${" is an id prefix, and --cp- and
            // data-cp- are a property and an attribute.
            /(?<![-\w$])cp-[a-z0-9]+(?:-[a-z0-9]+)*(?![-\w$])/g;
      return [...b.code.matchAll(pattern)]
        .map((m): [string, number] => [m[0], m.index])
        .filter(([c]) => !NOT_CLASSES.has(c));
    };
    const missing = all.flatMap((b) =>
      named(b)
        .filter(([c]) => !drawn.has(c))
        .map(([c, i]) => `${lineAt(b, i)}: ${c}`),
    );
    expect(missing).toEqual([]);
  });

  it("import only modules the package names, and only what each one exports", async () => {
    const names = exportedNames();
    const wrong: string[] = [];
    const uiUses = [
      ...scripts.flatMap(uses),
      ...all
        .filter((b) => b.lang === "css")
        .flatMap((b) =>
          [...b.code.matchAll(/@import\s+(?:url\()?["']([^"']+)["']/g)].map((m) => ({
            at: lineAt(b, m.index),
            specifier: m[1] ?? "",
            names: [],
          })),
        ),
    ].filter((u) => /^(#|@cplieger\/ui\/)/.test(u.specifier));
    for (const u of uiUses) {
      const file = target(u.specifier);
      if (file === null || !(await stat(join(ROOT, file)).catch(() => null))?.isFile()) {
        wrong.push(`${u.at}: no module ${u.specifier}`);
        continue;
      }
      const exported = names.get(u.specifier) ?? new Set<string>();
      for (const n of u.names.filter((x) => !exported.has(x))) {
        wrong.push(`${u.at}: ${u.specifier} exports no ${n}`);
      }
    }
    expect(uiUses.length, "the docs import from the package").toBeGreaterThan(100);
    expect(wrong).toEqual([]);
  });

  it("pass html-validate as a fragment of a page", async () => {
    const found: string[] = [];
    for (const b of all.filter((x) => x.lang === "html")) {
      const report = await FRAGMENTS.validateString(b.code, b.page);
      for (const m of report.results.flatMap((r) => r.messages)) {
        found.push(`${b.page}:${String(b.line + m.line - 1)}: ${m.ruleId}: ${m.message}`);
      }
    }
    expect(found).toEqual([]);
  });
});

describe("the reference screens", () => {
  it("pass html-validate", async () => {
    const files = (await Promise.all(DOCUMENT_DIRS.map((d) => filesIn(d, ".html")))).flat();
    expect(files.length).toBeGreaterThan(3);
    const found: string[] = [];
    for (const file of files) {
      const report = await DOCUMENTS.validateFile(join(ROOT, file));
      for (const m of report.results.flatMap((r) => r.messages)) {
        found.push(`${file}:${String(m.line)}: ${m.ruleId}: ${m.message}`);
      }
    }
    expect(found).toEqual([]);
  });
});
