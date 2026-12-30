import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it } from "vitest";

import { checked, placeOf } from "./test-helpers/samples.ts";

const [films] = placeOf("films");
let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cp-pages-"));
  cpSync(films, dir, { recursive: true });
});
afterEach(() => {
  rmSync(dir, { recursive: true });
});

const run = (...more: string[]) =>
  spawnSync(
    process.execPath,
    [
      join(import.meta.dirname, "cli.ts"),
      "check",
      dir,
      ...["--api", join(dir, "openapi.json"), "--client", join(dir, "client.gen.ts")],
      ...more,
    ],
    { encoding: "utf8" },
  );

it("ends with 0 and writes the plan of an app with nothing but notes", () => {
  const file = join(dir, "plan.json");
  const { status, stdout, stderr } = run("--plan", file);
  expect([status, stderr]).toEqual([0, ""]);
  expect(stdout.split("\n").filter((line) => !line.includes(": (note) "))).toEqual([
    "0 faults",
    "",
  ]);
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(checked("films").plan);
});

it("prints each fault with its place, then their number, and ends with 1", () => {
  const page = join(dir, "pages", "entry.json");
  writeFileSync(page, readFileSync(page, "utf8").replace('"/title"', '"/titel"'));
  const app = join(dir, "app.json");
  writeFileSync(app, readFileSync(app, "utf8").replace('"format": 1', '"format": 2'));
  const { status, stdout } = run();
  expect(status).toBe(1);
  expect(stdout.split("\n").filter((line) => !line.includes(": (note) "))).toEqual([
    "app.json /format: the pages are written in format 2, and this is 1",
    expect.stringMatching(
      /^pages\/entry\.json \/pieces\/copies\/row\/title: \/titel: there is no "titel"/,
    ),
    "2 faults",
    "",
  ]);
});

it("names a file that is no JSON, and ends with 1", () => {
  writeFileSync(join(dir, "pages", "entry.json"), "{");
  const { status, stderr } = run();
  expect(status).toBe(1);
  expect(stderr).toContain(`${join(dir, "pages", "entry.json")}: is no JSON`);
});

it("says how it is used where a file is not named", () => {
  const { status, stderr } = spawnSync(
    process.execPath,
    [join(import.meta.dirname, "cli.ts"), "check", dir],
    { encoding: "utf8" },
  );
  expect(status).toBe(1);
  expect(stderr).toContain("usage: cplieger-pages check");
});
