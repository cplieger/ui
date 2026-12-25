import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, it } from "vitest";

const run = promisify(execFile);
const COMMAND = join(import.meta.dirname, "../../bin/cp-message-words.js");
const ENGLISH = {
  "titles.heading": "Library",
  "message.title": "Post", // the library's own word, not a kind
  "message.fails": "The main branch of {name} fails.",
  "message.fails.name": "The main branch fails",
  "problem.title": "Trouble", // the page's word again
  "problem.site_refuses": "A site refuses the app's key",
};
let dir = "";
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "cp-words-"));
  await writeFile(join(dir, "package.json"), '{"type":"module"}');
});
afterAll(() => rm(dir, { recursive: true, force: true }));

const words = (name: string, all: object): Promise<void> =>
  writeFile(
    join(dir, name),
    `export const words = ${JSON.stringify(all)} as const;\nwords satisfies object;\n`,
  );
const command = (...args: string[]): Promise<{ stderr: string }> =>
  run(process.execPath, [COMMAND, ...args], { cwd: dir });

it("writes the sentences of each language by the names the server knows", async () => {
  await words("words.ts", ENGLISH);
  await words("words.de.ts", {
    "message.fails": "Der Hauptzweig von {name} ist kaputt.",
    "message.fails.name": "Der Hauptzweig ist kaputt",
  });
  expect((await command("words.ts", "words.de.ts", "to.json")).stderr).toBe("");
  expect(JSON.parse(await readFile(join(dir, "to.json"), "utf8"))).toEqual({
    en: {
      fails: "The main branch of {name} fails.",
      "fails.name": "The main branch fails",
      "problem.callers_unseen": expect.any(String),
      "problem.site_refuses": "A site refuses the app's key",
      other: "There is something new.",
      more: "There are more messages.",
      try: "Messages arrive here.",
      over: "Over: {text}",
    },
    de: {
      fails: "Der Hauptzweig von {name} ist kaputt.",
      "fails.name": "Der Hauptzweig ist kaputt",
    },
  });
  await command("--check", "words.ts", "words.de.ts", "to.json");
  await words("words.ts", { ...ENGLISH, "message.fails.name": "It fails" });
  await expect(command("--check", "words.ts", "words.de.ts", "to.json")).rejects.toThrow("is old");
});

it("refuses a sentence the server cannot fill", async () => {
  const many = "{n, plural, one {# branch fails} other {# branches fail}}";
  await words("words.ts", { ...ENGLISH, "message.fails": many });
  await expect(command("words.ts", "to.json")).rejects.toThrow("fails holds more than");
});
