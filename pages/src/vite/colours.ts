/**
 * colours.ts — the colours of the browser's own bars, which ui works out from
 * the app's seeds.
 * @module
 */

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

interface Theme {
  readonly shell: string;
  readonly page: string;
}
export interface Colours {
  readonly light: Theme;
  readonly dark: Theme;
}

const SEED = /^--cp-(?:brand|accent|neutral)-[hc]\s*:\s*[\w.%()-]+$/u;

/** Whether `css` has nothing but seeds on `:root`. */
function holdsSeeds(css: string): boolean {
  const text = css.replaceAll(/\/\*[^]*?\*\//gu, " ");
  const rest = text.replaceAll(/:root\s*\{([^{}]*)\}/gu, (_, body: string) =>
    body.split(";").every((one) => one.trim() === "" || SEED.test(one.trim())) ? "" : "?",
  );
  return rest.trim() === "";
}

/** Asks ui's `cp-shell-colours` for the colours of the stylesheet `seeds`, or
 *  without one for those of ui itself. Throws with what it refuses. */
export async function coloursOf(seeds: string | undefined, root: string): Promise<Colours> {
  // The file goes into the bundle, and the look of all apps is ui's.
  if (seeds !== undefined && !holdsSeeds(await readFile(seeds, "utf8"))) {
    throw new Error(`${seeds}: only the colour seeds belong there`);
  }
  const sheet = createRequire(join(root, "app")).resolve("@cplieger/ui/css/system");
  const command = join(sheet, "..", "..", "bin", "cp-shell-colours.js");
  const folder = await mkdtemp(join(tmpdir(), "cplieger-pages-"));
  try {
    const none = join(folder, "seeds.css");
    const out = join(folder, "colours.json");
    await writeFile(none, "");
    await promisify(execFile)(process.execPath, [command, seeds ?? none, out]);
    return JSON.parse(await readFile(out, "utf8")) as Colours;
  } catch (err) {
    const said = err instanceof Error && "stderr" in err ? String(err.stderr).trim() : "";
    throw said === "" ? err : new Error(said, { cause: err });
  } finally {
    await rm(folder, { recursive: true });
  }
}
