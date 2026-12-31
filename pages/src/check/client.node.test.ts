import { describe, expect, it } from "vitest";

import { functionOf, readClient } from "./client.ts";

describe("readClient", () => {
  it("reads the codes and the version", () => {
    const client = readClient(`
const jobsBulkSetCodes = ["not_found", "job_running"] as const;
export type JobsBulkSetError = (typeof jobsBulkSetCodes)[number];
const jobsListCodes = [] as const;
export const WIRE_VERSION = "3.4";
`);
    expect(client.version).toBe("3.4");
    expect([...client.codes]).toEqual([
      ["jobsBulkSet", ["not_found", "job_running"]],
      ["jobsList", []],
    ]);
  });

  it("knows no version where there is none", () => {
    expect(readClient("").version).toBeUndefined();
    expect(readClient("").functions).toEqual([]);
  });
});

describe("functionOf", () => {
  it.each([
    ["dismissals.bulk_set", "dismissalsBulkSet"],
    ["settings.repositories.save", "settingsRepositoriesSave"],
  ])("%s is %s", (call, name) => {
    expect(functionOf(call)).toBe(name);
  });
});
