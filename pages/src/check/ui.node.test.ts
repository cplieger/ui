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

// The reasons stand in sqlitestore's page about conditions, which also says for
// each what helps.
it("says for each reason why the store did not open what helps", () => {
  const said = (reason: string): string =>
    SHARED_WORDS.get(`conditions.store_unreadable.${reason}`) ?? "";
  const helps = {
    copied: /backup.*store confirm/u,
    damaged: /backup/u,
    full: /Make room/u,
    log_alone: /log.*back beside it.*backup/u,
    log_missing: /backup.*store confirm.*--without-log/u,
    missing: /disk.*backup/u,
    newer: /newer version again.*store back/u,
    next_start: /Restart the app/u,
    no_access: /user the app runs as/u,
    read_only: /mounted read-only/u,
  };
  for (const [reason, step] of Object.entries(helps)) {
    expect(said(reason), reason).toMatch(step);
  }
  // Every row is still there, and a backup would take back the newest of them.
  for (const reason of ["full", "newer", "next_start", "no_access", "read_only"]) {
    expect(said(reason), reason).not.toContain("backup");
  }
  expect(SHARED_WORDS.get("conditions.store_unreadable")).not.toContain("backup");
});
