import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { build } from "esbuild";
import { rolldown } from "rolldown";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PACKAGE_ROOT = resolve(import.meta.dirname, "..");

const pkg = JSON.parse(await readFile(join(PACKAGE_ROOT, "package.json"), "utf8")) as {
  exports: Record<string, string>;
  imports: Record<string, string>;
};
// No module does anything as it loads: each starts its work from a call. The
// one that is a program of its own, the messages' service worker, is all effect.
const PURE = Object.entries({ ...pkg.exports, ...pkg.imports }).filter(
  ([name, file]) => /\.[jt]s$/.test(file) && name !== "./pages/worker",
);

type Bundle = (entry: string) => Promise<string>;

const bundlers: Record<string, Bundle> = {
  esbuild: async (entry) => {
    const out = await build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      format: "esm",
      platform: "browser",
      logLevel: "silent",
    });
    return out.outputFiles.map((f) => f.text).join("");
  },
  rolldown: async (entry) => {
    const b = await rolldown({ input: entry, logLevel: "silent", platform: "browser" });
    try {
      const { output } = await b.generate({ format: "esm" });
      return output.map((c) => ("code" in c ? c.code : "")).join("");
    } finally {
      await b.close();
    }
  },
};

let dir = "";

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ui-side-effects-"));
  await mkdir(join(dir, "node_modules", "@cplieger"), { recursive: true });
  await symlink(PACKAGE_ROOT, join(dir, "node_modules", "@cplieger", "ui"), "dir");
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Bundle an entry that imports `file` of the package only for its effect. */
async function bundleEffectOnly(bundle: Bundle, file: string): Promise<string> {
  const entry = join(dir, `entry${file.replaceAll(/[./]+/g, "-")}.js`);
  await writeFile(entry, `import "./node_modules/@cplieger/ui/${file}";\n`);
  return bundle(entry);
}

// Nothing here is timed: a bundle is CPU work, which a loaded host stretches
// past node's 5 s default (6 s measured at a load of 60), so only a hang fails.
const BUNDLE_MS = 30_000;

describe.each(Object.entries(bundlers))("sideEffects under %s", (_name, bundle) => {
  it.each(PURE)(
    "an effect-only import of %s bundles to no code",
    async (_module, file) => {
      const code = await bundleEffectOnly(bundle, file);
      expect(code.replaceAll(/\/\/.*$/gm, "").trim()).toBe("");
    },
    BUNDLE_MS,
  );
});
