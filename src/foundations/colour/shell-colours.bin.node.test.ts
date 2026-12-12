import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";

import { build } from "esbuild";
import { describe, expect, it } from "vitest";

// Node strips no types under node_modules, so the command ships built. This
// file imports no ui module: the weekly mutation run tests against an
// instrumented src/, whose bundle never equals the committed file.
const ROOT = resolve(import.meta.dirname, "../../..");
const BIN = join(ROOT, "bin", "cp-shell-colours.js");
const SYNC = process.env["npm_lifecycle_event"] === "system:sync";
const WRITTEN =
  '{\n  "light": { "shell": "#3672bb", "page": "#f5f7fa" },\n  "dark": { "shell": "#113866", "page": "#111316" }\n}\n';

describe("bin/cp-shell-colours.js", () => {
  // The entry is the one statement that runs the command; the module exports main alone.
  it("is built from shell-colours.cli.ts", async () => {
    const out = await build({
      stdin: {
        contents:
          'import process from "node:process";\nimport { main } from "./shell-colours.cli.ts";\n\nprocess.exitCode = await main(process.argv.slice(2), process);\n',
        loader: "ts",
        resolveDir: import.meta.dirname,
        sourcefile: "cp-shell-colours.ts",
      },
      absWorkingDir: ROOT,
      platform: "node",
      format: "esm",
      bundle: true,
      minify: false,
      banner: { js: "#!/usr/bin/env node" },
      metafile: true,
      write: false,
      logLevel: "silent",
    });
    const text = out.outputFiles[0]?.text ?? "";
    if (SYNC) {
      await mkdir(dirname(BIN), { recursive: true });
      await writeFile(BIN, text, { mode: 0o755 });
    }
    expect(
      await readFile(BIN, "utf8").catch(() => ""),
      "bin/cp-shell-colours.js is built: run npm run system:sync",
    ).toBe(text);
    // The package keeps no runtime dependency: Node's own modules alone.
    const imports = Object.values(out.metafile.outputs).flatMap((o) =>
      o.imports.map((i) => i.path),
    );
    expect([...new Set(imports)].toSorted()).toEqual(["node:fs/promises", "node:process"]);
  });

  it("runs as an app's script runs it, printing nothing", async () => {
    expect((await readFile(BIN, "utf8")).startsWith("#!/usr/bin/env node\n")).toBe(true);
    const dir = await mkdtemp(join(tmpdir(), "cp-shell-colours-bin-"));
    try {
      const seeds = join(dir, "seeds.css");
      const file = join(dir, "theme-color.gen.json");
      await writeFile(seeds, "");
      const node = promisify(execFile);
      expect(await node(process.execPath, [BIN, seeds, file])).toEqual({ stdout: "", stderr: "" });
      expect(await readFile(file, "utf8")).toBe(WRITTEN);
      await writeFile(file, "{}\n");
      await expect(node(process.execPath, [BIN, "--check", seeds, file])).rejects.toMatchObject({
        code: 1,
        stdout: "",
        stderr: `${file} is stale: run npm run system:sync\n`,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
