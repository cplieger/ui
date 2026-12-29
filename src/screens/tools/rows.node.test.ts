/** What a row says of each state of a tool. */

import { describe, expect, it } from "vitest";

import { rowsOf } from "./rows.js";
import { tool } from "./test-helpers/server.js";
import type { ToolInfo } from "./wire.js";

const row = (more: Partial<ToolInfo>) =>
  rowsOf({ tools: [tool("jq", more)], system: [], own: [], apt_packages: [] }, () => [], false)[0];

describe("a row", () => {
  it.each([
    [{ installing: true, installed: false }, "Installing", undefined],
    [{ disabled: true, installed: false, last_error: "old" }, "Switched off", undefined],
    [{}, "Installed", undefined],
    [{ last_error: "no net" }, "Installed", "The last update failed: no net"],
    [{ server_error: "no answer" }, "Installed, but does not serve", "no answer"],
    [{ installed: false, last_error: "no net" }, "Failed", "no net"],
    [{ installed: false }, "Not installed", undefined],
  ])("of %j reads %s", (more, text, error) => {
    expect(row(more)?.state.text).toBe(text);
    expect(row(more)?.error).toBe(error);
  });

  it.each([
    [{ source: "apt:jq", checksum: "unverified" }, ["apt"]],
    [{ source: "manual" }, ["By hand"]],
    [
      { source: "aqua:jqlang/jq", checksum: "unverified", lsp: true },
      ["Language server", "No checksum"],
    ],
    [{ source: "aqua:jqlang/jq", checksum: "verified" }, []],
    [{ source: "npm:jq" }, []],
  ])("of %j has the words %j", (more, words) => {
    expect(row(more)?.badges.map((badge) => badge.text)).toEqual(words);
  });
});

describe("the rows", () => {
  const inventory = {
    tools: [tool("mine"), tool("gopls", { essential: true, lsp: true })],
    system: [
      { name: "git", installed: true },
      { name: "gone", installed: false },
    ],
    own: [{ name: "kiro-cli", version: "2.0", installed_version: "1.9" }],
    apt_packages: [{ name: "curl", version: "8" }],
  };

  it("stand in groups, the app's own first", () => {
    expect(rowsOf(inventory, () => [], false).map((one) => [one.group, one.name])).toEqual([
      ["app", "kiro-cli"],
      ["needed", "gopls"],
      ["chosen", "mine"],
      ["image", "git"],
      ["apt", "curl"],
    ]);
  });

  it("are the language servers alone when those are asked for", () => {
    expect(rowsOf(inventory, () => [], true).map((one) => one.name)).toEqual(["gopls"]);
  });

  it("say which version of the app's own program works and which one comes", () => {
    expect(rowsOf(inventory, () => [], false)[0]).toMatchObject({ version: "1.9", newer: "2.0" });
  });
});
