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
    expect(readClient("").functions.size).toBe(0);
    const { functions } = readClient(
      `export function filmsList(opts?: ClientOpts): Promise<X> {
export function filmsHide(args: FilmsHideArgs, opts?: ClientOpts): Promise<Y> {
export function filmsWatchAddress(args: FilmsWatchArgs, account: string | undefined): string {
function hidden(opts?: ClientOpts): void {`,
    );
    expect([...functions]).toEqual([
      ["filmsList", ["opts"]],
      ["filmsHide", ["args", "opts"]],
      ["filmsWatchAddress", ["args", "account"]],
    ]);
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
