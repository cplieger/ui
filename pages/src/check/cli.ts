#!/usr/bin/env node
/**
 * The `cplieger-pages` command: `check` prints each fault of an app's pages,
 * one a line, and ends with 1 when there is one. `--plan` writes the plan.
 * @module
 */

import { writeFileSync } from "node:fs";
import process from "node:process";
import { parseArgs } from "node:util";

import { check, type Fault } from "./check.ts";
import { readApp } from "./read-app.ts";

const USAGE =
  "usage: cplieger-pages check <web folder> --api <openapi.json> --client <client.gen.ts> [--plan <file>]";

const lineOf = ({ file, at, why, note }: Fault): string =>
  `${file} ${at || "/"}: ${note === true ? "(note) " : ""}${why}`;

function run(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { api: { type: "string" }, client: { type: "string" }, plan: { type: "string" } },
  });
  const [command, folder, ...more] = positionals;
  const { api, client } = values;
  if (command !== "check" || folder === undefined || more.length > 0 || !api || !client) {
    console.error(USAGE);
    return 1;
  }
  const { faults, plan } = check(readApp(folder, api, client));
  const count = faults.filter((fault) => fault.note !== true).length;
  const end = `${String(count)} ${count === 1 ? "fault" : "faults"}`;
  process.stdout.write(`${[...faults.map(lineOf), end].join("\n")}\n`);
  if (plan === undefined) {
    return 1;
  }
  if (values.plan !== undefined) {
    writeFileSync(values.plan, `${JSON.stringify(plan, null, 2)}\n`);
  }
  return 0;
}

try {
  process.exitCode = run();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
