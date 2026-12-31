import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";

import { build, type Metafile } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ceiling, MEASURED } from "./system/test-helpers/budgets.js";

const ROOT = resolve(import.meta.dirname, "..");
const DOCS = join(ROOT, "docs");
const TSC = join(ROOT, "node_modules", ".bin", "tsc");
const run = promisify(execFile);

// Modules a /menu import must never pull in: each is a screen's worth of code.
const HEAVY = ["@cplieger/ui/src/data/chart/", "@cplieger/ui/src/screens/"];

// The subpaths that reach @cplieger/reactive, an optional peer an app installs
// only for these, as the README and each one's doc say.
const REACTIVE_SUBPATHS = [
  "@cplieger/ui/account",
  "@cplieger/ui/backups",
  "@cplieger/ui/batch-report",
  "@cplieger/ui/confirm",
  "@cplieger/ui/copy",
  "@cplieger/ui/file",
  "@cplieger/ui/form",
  "@cplieger/ui/header-status",
  "@cplieger/ui/keyed-list",
  "@cplieger/ui/list",
  "@cplieger/ui/load-more",
  "@cplieger/ui/loading-region",
  "@cplieger/ui/markdown",
  "@cplieger/ui/needs",
  "@cplieger/ui/outcome",
  "@cplieger/ui/output",
  "@cplieger/ui/parts",
  "@cplieger/ui/proposal",
  "@cplieger/ui/settings",
  "@cplieger/ui/setup",
  "@cplieger/ui/thread",
  "@cplieger/ui/tools",
  "@cplieger/ui/turn",
];

// An app's compiler options. ui ships TypeScript source, so an app's own tsc
// checks every ui file it imports under these.
const APP_COMPILER_OPTIONS = {
  strict: true,
  target: "ESNext",
  module: "ESNext",
  moduleResolution: "bundler",
  lib: ["ESNext", "DOM", "DOM.Iterable"],
  noEmit: true,
  esModuleInterop: true,
  skipLibCheck: true,
  forceConsistentCasingInFileNames: true,
  isolatedModules: true,
  noUnusedLocals: true,
  noUnusedParameters: true,
  noFallthroughCasesInSwitch: true,
  noImplicitReturns: true,
  noImplicitOverride: true,
  noUncheckedIndexedAccess: true,
  exactOptionalPropertyTypes: true,
  noPropertyAccessFromIndexSignature: true,
  allowUnreachableCode: false,
  allowUnusedLabels: false,
};

// Packing, installing and type-checking the whole source is CPU work, which a
// loaded runner stretches past vitest's defaults, so only a hang fails.
const SETUP_MS = 180_000;
const CHECK_MS = 120_000;

interface Manifest {
  exports: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

async function docPages(): Promise<string[]> {
  const entries = await readdir(DOCS, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && e.name.endsWith(".md"))
    .map((e) => relative(ROOT, join(e.parentPath, e.name)))
    .sort();
}

/** Every specifier an app can import: each fixed key, and each repo file a wildcard key names. */
async function specifiers(exports: Manifest["exports"]): Promise<string[]> {
  const out: string[] = [];
  for (const [key, target] of Object.entries(exports)) {
    if (!key.endsWith("/*")) {
      out.push(`@cplieger/ui${key.slice(1)}`);
      continue;
    }
    const files = await readdir(join(ROOT, target.slice(2, -1)), { withFileTypes: true });
    for (const f of files.filter((e) => e.isFile())) {
      out.push(`@cplieger/ui${key.slice(1, -1)}${f.name}`);
    }
  }
  return out;
}

/** The shortest import chain from `entry` to an input under `node_modules/` and one of `targets`, or none. */
function chainTo(meta: Metafile, entry: string, targets: readonly string[]): string[] | null {
  const back = new Map<string, string>([[entry, ""]]);
  const queue = [entry];
  for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
    const path = at;
    if (targets.some((t) => path.includes(`node_modules/${t}`))) {
      const chain = [path];
      for (let from = back.get(path); from; from = back.get(from)) {
        chain.unshift(from);
      }
      return chain;
    }
    for (const imp of meta.inputs[path]?.imports ?? []) {
      if (!back.has(imp.path)) {
        back.set(imp.path, path);
        queue.push(imp.path);
      }
    }
  }
  return null;
}

/** The text tsc prints for `project`, empty when it type-checks. */
async function typeCheck(project: string): Promise<string> {
  try {
    await run(TSC, ["-p", project], { maxBuffer: 16 * 1024 * 1024 });
    return "";
  } catch (err) {
    const { stdout, stderr } = err as { stdout?: string; stderr?: string };
    return `${stdout ?? ""}${stderr ?? ""}`.trim() || String(err);
  }
}

describe("the published package", () => {
  let dir = "";
  let app = "";
  let packed: string[] = [];
  let manifest: Manifest = { exports: {} };

  // The tarball itself, listed by tar: npm's --json shape differs between npm
  // majors. Then installed as an app installs it, with every first-party peer
  // at the version ui tests against, into a project outside the repo, so
  // nothing resolves through ui's own tree. Each peer is packed from ui's own
  // install: npm ci caches tarballs, not the registry's metadata, so an offline
  // install by version finds nothing on a fresh runner. eslint stays out, since
  // only an app's eslint config loads it.
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "cp-ui-pack-"));
    await run("npm", ["pack", "--ignore-scripts", "--pack-destination", dir], { cwd: ROOT });
    const [tarball = ""] = (await readdir(dir)).filter((f) => f.endsWith(".tgz"));
    const { stdout } = await run("tar", ["-tzf", join(dir, tarball)], {
      maxBuffer: 16 * 1024 * 1024,
    });
    packed = stdout
      .split("\n")
      .filter(Boolean)
      .map((p) => p.replace(/^package\//, ""));
    manifest = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8")) as Manifest;

    const peer = join(dir, "peer");
    await mkdir(peer);
    const names = Object.keys(manifest.peerDependencies ?? {}).filter((name) =>
      name.startsWith("@cplieger/"),
    );
    for (const name of names) {
      if (manifest.devDependencies?.[name] === undefined) {
        throw new Error(`peer ${name} has no devDependency to test against`);
      }
      await run("npm", ["pack", "--ignore-scripts", "--pack-destination", peer], {
        cwd: join(ROOT, "node_modules", name),
      });
    }
    const peers = (await readdir(peer)).filter((f) => f.endsWith(".tgz")).map((f) => join(peer, f));

    app = join(dir, "app");
    await mkdir(app);
    await writeFile(
      join(app, "package.json"),
      JSON.stringify({ name: "app", private: true, type: "module" }),
    );
    await run(
      "npm",
      [
        "install",
        "--offline",
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        join(dir, tarball),
        ...peers,
      ],
      { cwd: app },
    );
  }, SETUP_MS);

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /** Bundle `source`, written as `name` in the app, the way an app's bundler does. */
  async function bundle(name: string, source: string, minify = false) {
    await writeFile(join(app, name), source);
    return build({
      absWorkingDir: app,
      entryPoints: [name],
      bundle: true,
      minify,
      write: false,
      metafile: true,
      outdir: "out",
      format: "esm",
      platform: "browser",
      loader: { ".svg": "file", ".woff2": "file" },
      logLevel: "silent",
    });
  }

  // An app's agent reads the docs in node_modules, so they describe the tag the app pins.
  it("ships every doc page and no doc image on npm", async () => {
    expect(packed.filter((p) => p.startsWith("docs/")).sort()).toEqual(await docPages());
  });

  it("ships nothing of the package in pages/", () => {
    expect(packed.filter((p) => p.startsWith("pages/"))).toEqual([]);
  });

  it("ships every doc page on JSR", async () => {
    const jsr = JSON.parse(await readFile(join(ROOT, "jsr.json"), "utf8")) as {
      publish: { include: string[]; exclude: string[] };
    };
    expect(jsr.publish.include).toContain("docs/**/*.md");
    expect(jsr.publish.exclude.filter((p) => p.startsWith("docs"))).toEqual([]);
  });

  it("resolves every export to a shipped file", async () => {
    const require = createRequire(join(app, "package.json"));
    const missing = (await specifiers(manifest.exports)).filter((s) => {
      try {
        require.resolve(s);
        return false;
      } catch {
        return true;
      }
    });
    expect(missing).toEqual([]);
  });

  // The ESLint plugin is JavaScript Node loads from an app's eslint config,
  // so it is loaded here and left out of the browser checks below.
  it("loads the ESLint plugin in Node", async () => {
    const { stdout } = await run(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        'const p = await import("@cplieger/ui/eslint"); console.log(Object.keys(p.default.rules).length)',
      ],
      { cwd: app },
    );
    expect(Number(stdout)).toBeGreaterThan(0);
  });

  // From node_modules, as an app's system:sync runs it.
  it("runs cp-shell-colours from the installed package", async () => {
    await writeFile(join(app, "seeds.css"), "");
    const out = await run(
      join(app, "node_modules", ".bin", "cp-shell-colours"),
      ["seeds.css", "theme-color.gen.json"],
      { cwd: app },
    );
    expect(out).toEqual({ stdout: "", stderr: "" });
    expect(JSON.parse(await readFile(join(app, "theme-color.gen.json"), "utf8"))).toEqual({
      light: { shell: "#3672bb", page: "#f5f7fa" },
      dark: { shell: "#113866", page: "#111316" },
    });
  });

  it(
    "type-checks every module subpath and a live menu and toast under an app's compiler options",
    async () => {
      const modules = Object.entries(manifest.exports)
        .filter(([key, target]) => /\.ts$/.test(target) && !key.includes("*"))
        .map(([key]) => key.slice(2));
      await writeFile(
        join(app, "all.ts"),
        modules
          .map((m) => `export * as ${m.replaceAll("-", "_")} from "@cplieger/ui/${m}";\n`)
          .join(""),
      );
      await writeFile(join(app, "live.ts"), LIVE_MENU + LIVE_TOAST);
      await writeFile(
        join(app, "tsconfig.json"),
        JSON.stringify({ compilerOptions: APP_COMPILER_OPTIONS, include: ["all.ts", "live.ts"] }),
      );
      expect(await typeCheck(join(app, "tsconfig.json"))).toBe("");
    },
    CHECK_MS,
  );

  it(
    "type-checks @cplieger/ui/worker in a service worker, under the WebWorker lib alone",
    async () => {
      const sw = join(app, "sw");
      await mkdir(sw, { recursive: true });
      await writeFile(join(sw, "sw.ts"), LIVE_WORKER);
      await writeFile(
        join(sw, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: { ...APP_COMPILER_OPTIONS, lib: ["ESNext", "WebWorker"] },
          include: ["sw.ts"],
        }),
      );
      expect(await typeCheck(join(sw, "tsconfig.json"))).toBe("");
    },
    CHECK_MS,
  );

  it(
    "bundles every module subpath from the installed files, reaching reactive only from its subpaths",
    async () => {
      const modules = Object.entries(manifest.exports)
        .filter(([key, target]) => /\.ts$/.test(target) && !key.includes("*"))
        .map(([key]) => key.slice(2));
      const out = await bundle(
        "all.js",
        modules.map((m, i) => `export * as m${String(i)} from "@cplieger/ui/${m}";\n`).join(""),
      );
      expect(out.errors).toEqual([]);
      const reach = (out.metafile.inputs["all.js"]?.imports ?? [])
        .filter((imp) => chainTo(out.metafile, imp.path, ["@cplieger/reactive/"]) !== null)
        .map((imp) => imp.original);
      expect(reach.sort()).toEqual(REACTIVE_SUBPATHS);
    },
    CHECK_MS,
  );

  it(
    "bundles a live menu that reaches neither chart nor account, within its budget",
    async () => {
      const out = await bundle("live-menu.ts", LIVE_MENU, true);
      const entry = Object.keys(out.metafile.inputs).find((p) => p.endsWith("live-menu.ts")) ?? "";
      expect(chainTo(out.metafile, entry, HEAVY)?.join(" -> ") ?? null).toBeNull();
      const bytes = gzipSync(out.outputFiles.map((f) => f.text).join("")).length;
      expect(bytes, `measured at ${String(bytes)} bytes`).toBeLessThanOrEqual(
        ceiling(MEASURED.menu),
      );
    },
    CHECK_MS,
  );

  // The README and each subpath's doc tell an app to install the optional
  // httpwire peer for exactly these subpaths.
  it(
    "bundles the httpwire peer into only the subpaths that read instants",
    async () => {
      const modules = Object.entries(manifest.exports)
        .filter(([key, target]) => /\.ts$/.test(target) && !key.includes("*"))
        .map(([key]) => key.slice(2));
      const outs = await Promise.all(
        modules.map((m, i) =>
          bundle(`reach-${String(i)}.js`, `export * as m from "@cplieger/ui/${m}";\n`),
        ),
      );
      const reach = modules.filter((_, i) =>
        Object.keys(outs[i]?.metafile.inputs ?? {}).some((p) => p.includes("@cplieger/httpwire")),
      );
      expect(reach.sort()).toEqual(["account", "chart", "frame", "outcome", "setup"]);
    },
    CHECK_MS,
  );

  it(
    "bundles the stylesheet with every font and glyph it points at",
    async () => {
      const out = await bundle("app.css", '@import "@cplieger/ui/css/system";\n');
      const assets = out.outputFiles.filter((f) => /\.(svg|woff2)$/.test(f.path)).length;
      expect(assets).toBeGreaterThan(0);
    },
    CHECK_MS,
  );

  it.each(["@cplieger/ui/src/content/markdown/markdown.ts", "@cplieger/ui/css/system.css"])(
    "refuses the deep import %s",
    async (specifier) => {
      await expect(bundle("deep.js", `import "${specifier}";\n`)).rejects.toThrow(
        /Could not resolve|is not exported/,
      );
    },
    CHECK_MS,
  );
});

const LIVE_MENU = `import { enhanceMenu } from "@cplieger/ui/menu";

const menu = document.querySelector<HTMLElement>("[role=menu]");
if (menu !== null) {
  enhanceMenu(menu, { signal: new AbortController().signal });
}
`;

const LIVE_TOAST = `import { toast } from "@cplieger/ui/toast";

toast({ title: "Saved", kind: "success" }).dismiss();
`;

const LIVE_WORKER = `import { toastClicked } from "@cplieger/ui/worker";

declare const self: ServiceWorkerGlobalScope;
self.addEventListener("notificationclick", (e) => {
  if (toastClicked(e)) {
    return;
  }
});
`;
