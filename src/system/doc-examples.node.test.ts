import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { runInNewContext } from "node:vm";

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
const PAGES = ["README.md", "templates/README.md"];
// Whole HTML pages: the page templates and the reference screens.
const DOCUMENT_DIRS = ["templates", "docs/system"];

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
};

/** The repo file `@cplieger/ui/<sub>` resolves to, or null when no export names it. */
function target(sub: string): string | null {
  for (const [key, file] of Object.entries(pkg.exports)) {
    if (key === `./${sub}`) {
      return file.slice(2);
    }
    if (key.endsWith("/*") && `./${sub}`.startsWith(key.slice(0, -1))) {
      return file.slice(2, -1) + sub.slice(key.length - 3);
    }
  }
  return null;
}

/** The names each module export gives an importer, read by the compiler. */
function exportedNames(): Map<string, Set<string>> {
  const modules = Object.entries(pkg.exports)
    .filter(([, file]) => /\.[jt]s$/.test(file))
    .map(([key, file]) => [key.slice(2), join(ROOT, file)] as const);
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
    modules.map(([sub, file]) => {
      const source = program.getSourceFile(file);
      const symbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
      const names = symbol === undefined ? [] : checker.getExportsOfModule(symbol);
      return [sub, new Set(names.map((s) => s.name))];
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

  it("import only the package's exports, and only the names each one exports", async () => {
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
    ].filter((u) => u.specifier.startsWith("@cplieger/ui/"));
    for (const u of uiUses) {
      const sub = u.specifier.slice("@cplieger/ui/".length);
      const file = target(sub);
      if (file === null || !(await stat(join(ROOT, file)).catch(() => null))?.isFile()) {
        wrong.push(`${u.at}: no export ${u.specifier}`);
        continue;
      }
      const exported = names.get(sub) ?? new Set<string>();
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

describe("the page templates and reference screens", () => {
  it("pass html-validate", async () => {
    const files = (await Promise.all(DOCUMENT_DIRS.map((d) => filesIn(d, ".html")))).flat();
    expect(files.length).toBeGreaterThan(10);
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

describe("the stream example of the video page", () => {
  const page = "docs/media/video.md";
  const code = all.find((b) => b.page === page && b.code.includes("sourceopen"))?.code ?? "";

  /** What the example did in a browser that has the media sources `has` and
   *  plays the types `plays` allows. */
  function played(
    has: readonly ("MediaSource" | "ManagedMediaSource")[],
    plays = (type: string) => type.startsWith("video/mp4;"),
  ): { readonly used: string; readonly fed: string[]; readonly offered: boolean } {
    const fed: string[] = [];
    const element = { disableRemotePlayback: false, addEventListener: () => undefined };
    let opened: EventTarget | undefined;
    const kind = (name: string) =>
      Object.defineProperty(
        class extends EventTarget {
          static readonly isTypeSupported = plays;
          duration = 0;
          addSourceBuffer(type: string): object {
            if (!plays(type)) {
              throw new DOMException(type, "NotSupportedError");
            }
            return { type };
          }
        },
        "name",
        { value: name },
      );
    runInNewContext(ts.transpile(code, { target: ts.ScriptTarget.ESNext }), {
      ...Object.fromEntries(has.map((name) => [name, kind(name)])),
      URL: { createObjectURL: (s: EventTarget) => (opened = s) },
      pane: { querySelector: () => element },
      video: {
        // Safari opens a managed one only while remote playback is off.
        load: () => {
          const managed = opened?.constructor.name === "ManagedMediaSource";
          opened = managed && !element.disableRemotePlayback ? undefined : opened;
        },
      },
      item: { seconds: 60 },
      stream: (buffer: { readonly type: string }) => fed.push(buffer.type),
      restartStreamAt: () => undefined,
    });
    opened?.dispatchEvent(new Event("sourceopen"));
    return {
      used: opened?.constructor.name ?? "none",
      fed,
      offered: !element.disableRemotePlayback,
    };
  }

  it("opens and feeds a stream on an iPhone, which has ManagedMediaSource alone", () => {
    const did = played(["ManagedMediaSource"]);
    expect(did.used).toBe("ManagedMediaSource");
    expect(did.fed).toHaveLength(1);
  });

  it("feeds a MediaSource where there is one, and leaves the video offered to other screens", () => {
    for (const has of [["MediaSource"], ["MediaSource", "ManagedMediaSource"]] as const) {
      const did = played(has);
      expect(did).toMatchObject({ used: "MediaSource", offered: true });
      expect(did.fed).toHaveLength(1);
    }
  });

  it("says so where the browser cannot play the type or has no media source", () => {
    expect(() => played(["MediaSource"], () => false)).toThrow("cannot play");
    expect(() => played([])).toThrow("cannot play");
  });
});
