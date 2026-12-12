/**
 * The `cp-shell-colours` command: writes an app's shell colours, from its
 * seeds file, to the JSON file webbundle's `ThemeColor` decodes, or with
 * `--check` reports that file stale. npm run system:sync builds it into
 * `bin/cp-shell-colours.js`.
 * @module
 */

import { open, readFile, rename, rm, writeFile } from "node:fs/promises";

import { envelopeFailures, parseSeeds, SeedError, shellColours } from "./shell-colours.js";

/** Where the command reports; `process` is one. */
export interface Io {
  stderr: { write(text: string): unknown };
}

const USAGE = "usage: cp-shell-colours [--check] <seeds.css> <out.json>";
const LIMIT = 1024 * 1024;

// A failure the command reports in words and exits 2 on, with no stack.
class Refusal extends Error {}

/** Runs the command on `argv`, the arguments after the command's name, and
 *  returns its exit code: 0 written or current, 1 stale under `--check`, 2
 *  any other failure. It prints only failures, never the file's content. */
export async function main(argv: readonly string[], io: Io): Promise<number> {
  const check = argv[0] === "--check";
  const files = check ? argv.slice(1) : argv;
  const [seeds, out] = files;
  if (files.length !== 2 || seeds === undefined || out === undefined || files.some(isOption)) {
    io.stderr.write(`${USAGE}\n`);
    return 2;
  }
  try {
    const text = render(await colours(seeds));
    if (!check) {
      await replace(out, text);
      return 0;
    }
    if ((await current(out)) === text) {
      return 0;
    }
    io.stderr.write(`${out} is stale: run npm run system:sync\n`);
    return 1;
  } catch (e) {
    if (e instanceof Refusal || e instanceof SeedError) {
      io.stderr.write(`${e.message}\n`);
      return 2;
    }
    throw e;
  }
}

function isOption(arg: string): boolean {
  return arg.startsWith("-");
}

async function colours(file: string) {
  const seeds = parseSeeds(await read(file), file);
  const failures = envelopeFailures(seeds);
  if (failures.length > 0) {
    throw new Refusal(
      `${file}: the seeds draw colours outside ui's envelope:\n${failures.map((f) => `  ${f}`).join("\n")}`,
    );
  }
  return shellColours(seeds);
}

// The size is read from the open file, so a larger file is refused before
// any of it is read.
async function read(file: string): Promise<string> {
  try {
    const handle = await open(file);
    try {
      if ((await handle.stat()).size > LIMIT) {
        throw new Refusal(`${file} is over 1 MiB`);
      }
      return await handle.readFile("utf8");
    } finally {
      await handle.close();
    }
  } catch (e) {
    throw e instanceof Refusal ? e : new Refusal(`cannot read ${file}: ${reason(e)}`);
  }
}

// The committed file, or null when there is none.
async function current(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (e) {
    if (code(e) === "ENOENT") {
      return null;
    }
    throw new Refusal(`cannot read ${file}: ${reason(e)}`);
  }
}

// A temporary file beside the target, renamed over it, so a reader never sees
// a half-written file.
async function replace(file: string, text: string): Promise<void> {
  const temp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    await writeFile(temp, text, { flag: "wx" });
    await rename(temp, file);
  } catch (e) {
    await rm(temp, { force: true });
    throw new Refusal(`cannot write ${file}: ${reason(e)}`);
  }
}

// One line a theme, as docs/design-colour.md shows the file.
function render(c: ReturnType<typeof shellColours>): string {
  const theme = (t: { shell: string; page: string }) =>
    `{ "shell": ${JSON.stringify(t.shell)}, "page": ${JSON.stringify(t.page)} }`;
  return `{\n  "light": ${theme(c.light)},\n  "dark": ${theme(c.dark)}\n}\n`;
}

function code(e: unknown): unknown {
  return typeof e === "object" && e !== null && "code" in e ? e.code : undefined;
}

function reason(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
