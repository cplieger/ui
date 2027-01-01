import { execFile } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const run = promisify(execFile);
const REPOSITORY = join(import.meta.dirname, "..", "..");
const MODULES = join(REPOSITORY, "node_modules");
// Packing and building are CPU work, which a loaded runner stretches.
const SLOW_MS = 180_000;

/** An app that has the package as npm gives it, and never this repository's. */
let root: string;
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "pages-package-"));
  // What an older build has left there.
  mkdirSync(join(REPOSITORY, "pages", "dist"), { recursive: true });
  writeFileSync(join(REPOSITORY, "pages", "dist", "gone.js"), "");
  cpSync(join(import.meta.dirname, "vite", "testdata", "reel"), root, { recursive: true });
  const ours = join(root, "node_modules", "@cplieger");
  mkdirSync(ours, { recursive: true });
  for (const [name, folder] of [
    ["pages", join(REPOSITORY, "pages")],
    ["ui", REPOSITORY],
  ] as const) {
    const to = join(root, `${name}-packed`);
    mkdirSync(to);
    // What the release reads from it has to be JSON and nothing else.
    const { stdout } = await run("npm", ["pack", "--json", "--pack-destination", to], {
      cwd: folder,
    });
    expect(JSON.parse(stdout)).toHaveLength(1);
    const [tarball = ""] = readdirSync(to);
    await run("tar", ["-xzf", join(to, tarball), "-C", to]);
    symlinkSync(join(to, "package"), join(ours, name));
  }
  for (const name of ["access", "httpwire", "reactive"]) {
    symlinkSync(join(MODULES, "@cplieger", name), join(ours, name));
  }
  symlinkSync(join(MODULES, "vite"), join(root, "node_modules", "vite"));
}, SLOW_MS);
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const node = (...args: string[]) => run(process.execPath, args, { cwd: root });
const packed = (path: string): string => join(root, "pages-packed", "package", path);

describe("the published package", () => {
  it("has its licence and no test", () => {
    expect(readFileSync(packed("LICENSE"), "utf8")).toBe(
      readFileSync(join(REPOSITORY, "LICENSE"), "utf8"),
    );
    const all = readdirSync(packed("."), { recursive: true }).map(String);
    expect(all.filter((name) => /\.test\.|test-helpers|testdata|gone/u.test(name))).toEqual([]);
  });

  it("checks an app from the command line", async () => {
    const { stdout } = await node(
      packed("dist/check/cli.js"),
      "check",
      "web",
      "--api",
      "openapi.json",
      "--client",
      "web/api/client.gen.ts",
    );
    expect(stdout.trim().split("\n").at(-1)).toBe("0 faults");
  });

  it(
    "builds an app with Vite",
    async () => {
      writeFileSync(
        join(root, "vite.config.js"),
        // On a busy machine the bundler would say on stderr how long a plugin took.
        'import { pages } from "@cplieger/pages/vite";\nexport default { plugins: [pages()], logLevel: "warn", build: { rolldownOptions: { checks: { bundlerTimings: false } } } };\n',
      );
      const { stderr } = await node(join(MODULES, "vite", "bin", "vite.js"), "build");
      expect(stderr).toBe("");
      expect(existsSync(join(root, "dist", "index.html"))).toBe(true);
    },
    SLOW_MS,
  );

  it(
    "gives its types to a configuration in TypeScript",
    async () => {
      writeFileSync(
        join(root, "vite.config.ts"),
        'import { pages } from "@cplieger/pages/vite";\nimport { defineConfig } from "vite";\nexport default defineConfig({ plugins: [pages({ web: "web" })] });\n',
      );
      writeFileSync(
        join(root, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            strict: true,
            module: "ESNext",
            moduleResolution: "bundler",
            target: "ESNext",
            lib: ["ESNext", "DOM"],
            types: [],
            noEmit: true,
            skipLibCheck: true,
          },
          files: ["vite.config.ts"],
        }),
      );
      const said = await run(join(MODULES, ".bin", "tsc"), ["-p", root]).then(
        ({ stdout }) => stdout,
        ({ stdout }: { readonly stdout: string }) => stdout,
      );
      expect(said).toBe("");
    },
    SLOW_MS,
  );
});
