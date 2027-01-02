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

// The reasons, and what helps for each, are those of sqlitestore's page about
// conditions. A new one there has to be written down here too.
it("says what helps for the reasons why the store did not open", () => {
  const said = (reason: string): string =>
    SHARED_WORDS.get(`conditions.store_unreadable.${reason}`) ?? "";
  const helps = {
    // Whoever still has every change is told how to keep them before any backup.
    copied:
      /its own log lies beside it.*stop the app .*“store confirm \{id\}”.*put the file back beside its log.* backup back/u,
    damaged: /backup back/u,
    full: /Make room, then restart the app/u,
    // A backup beside the log, or an older copy, would let the store empty the log,
    // and SQLite lays an older log over newer rows without a word.
    log_alone:
      /copy the log .*keep it.*no older copy and no backup, and restart the app.*move the log away, then bring a backup back/u,
    log_missing:
      /the very log that was here, put it back beside the file and restart the app.*Never take one from an older copy.*closed it in order.*stop the app .*“store confirm \{id\} --without-log”.* backup back/u,
    missing: /disk is there.*put it back.*restart the app.* backup back/u,
    newer: /newer version again.*stop the app .*“store back”.*30 days/u,
    next_start: /Restart the app/u,
    no_access:
      /data folder and everything in it to the user the app runs as, then restart the app/u,
    read_only: /mounted read-only, and mount it so that the app can write.*restart the app/u,
  };
  for (const [reason, steps] of Object.entries(helps)) {
    expect(said(reason), reason).toMatch(steps);
  }
  // Every row is still there, and a backup would take back the newest of them.
  for (const reason of ["full", "newer", "next_start", "no_access", "read_only"]) {
    expect(said(reason), reason).not.toContain("backup");
  }
  // For "other", and for a reason that came later.
  const whole = SHARED_WORDS.get("conditions.store_unreadable");
  expect(whole).toMatch(/log says why\.$/u);
  expect(whole).not.toContain("backup");
});
