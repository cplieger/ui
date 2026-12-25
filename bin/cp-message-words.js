#!/usr/bin/env node
// Writes the sentences an app's server needs to say its messages by itself:
// for a browser while no page is open, and for a web request to a chat.
//
//   cp-message-words [--check] src/words.ts [src/words.de.ts ...] messages.gen.json
//
// `words.ts` is English, `words.de.ts` German. With --check it writes nothing
// and fails when the file is not what it would write.
import { readFile, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

/** The library's own sentences around those of an app. */
const AROUND = ["other", "more", "try", "over"];
/** The words of the page about problems. Every other one names a problem. */
const PAGE = new Set(["title", "count", "grave", "minor", "since", "repair"]);

/** Reads the library's word files. Node takes no types out of a file below
 *  node_modules, and these have a single one each, at their end. */
async function own() {
  const all = {};
  for (const name of ["messages", "settings"]) {
    const from = new URL(`../pages/src/words.${name}.en.ts`, import.meta.url);
    const text = (await readFile(from, "utf8")).replace(/\} as const;\s*$/, "};");
    const file = await import(`data:text/javascript,${encodeURIComponent(text)}`);
    Object.assign(all, ...Object.values(file));
  }
  return all;
}

/** The sentences of one language, by the names the server knows. A kind has
 *  two: the message, and what it is called where no names may stand. An open
 *  problem has one for both. */
function sentences(words, file) {
  const out = {};
  for (const [key, text] of Object.entries(words)) {
    const kind = /^message\.([a-z][a-z0-9_]*)$/.exec(key)?.[1];
    const name = kind === undefined ? undefined : words[`${key}.name`];
    if (kind !== undefined && name !== undefined) {
      out[kind] = text;
      out[`${kind}.name`] = name;
    }
  }
  for (const [key, text] of Object.entries(words)) {
    const code = /^problem\.([a-z][a-z0-9_]*)$/.exec(key)?.[1];
    if (code !== undefined && !PAGE.has(code)) {
      out[key] = text;
    }
  }
  for (const key of AROUND) {
    const text = words[`message.${key}`];
    if (text !== undefined) {
      out[key] = text;
    }
  }
  for (const [key, text] of Object.entries(out)) {
    if (/\{\s*\w+\s*,|<\w+>/.test(text)) {
      throw new Error(
        `${file}: ${key} holds more than plain {places}, and the server fills it: ${text}`,
      );
    }
  }
  return out;
}

async function main(args) {
  const check = args[0] === "--check";
  const files = check ? args.slice(1) : args;
  const to = files.pop();
  if (to === undefined || files.length === 0 || !to.endsWith(".json")) {
    throw new Error("use: cp-message-words [--check] src/words.ts [src/words.de.ts ...] <to>.json");
  }
  const all = {};
  for (const file of files) {
    const lang = /^words\.([A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*)\.[jt]s$/.exec(basename(file))?.[1] ?? "en";
    const { words } = await import(pathToFileURL(resolve(file)).href);
    if (typeof words !== "object" || words === null) {
      throw new Error(`${file} exports no words`);
    }
    all[lang] = sentences(lang === "en" ? { ...(await own()), ...words } : words, file);
  }
  const text = `${JSON.stringify(all, null, 2)}\n`;
  if (!check) {
    await writeFile(to, text);
  } else if ((await readFile(to, "utf8").catch(() => "")) !== text) {
    throw new Error(`${to} is old: run cp-message-words without --check`);
  }
}

main(process.argv.slice(2)).catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
