// What the checker holds as data about ui and the shared libraries is what
// they have.
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { WIRE_CODES } from "@cplieger/httpwire";
import { expect, it } from "vitest";

import { ICONS } from "./pieces.ts";
import { FASTER, SHARED_WORDS } from "./shared-words.ts";

it("has every icon of ui, and no other", () => {
  const files = readdirSync(join(import.meta.dirname, "../../../icons/svg"));
  expect([...ICONS].sort()).toEqual(files.map((file) => file.replace(/\.svg$/, "")).sort());
});

it("has a sentence for every code of the shared libraries", () => {
  const codes = [...WIRE_CODES, ...FASTER];
  expect(codes.filter((code) => !SHARED_WORDS.has(`errors.${code}`))).toEqual([]);
});
