/**
 * rows.ts — one row for each tool, as data: what it says and what can be done
 * with it.
 * @module
 * @internal
 */

import { moment } from "./words.js";
import type { Inventory, OwnTool, ToolInfo } from "./wire.js";

/** Where a row stands. A heading is needed only when there is more than one group. */
export type Group = "app" | "needed" | "chosen" | "image" | "apt";

/** A word on a row, with what it means. */
export interface Badge {
  readonly text: string;
  readonly why?: string;
}

/** Something that can be done. */
export interface Act {
  readonly name: string;
  readonly label: string;
  /** What it does, where the label does not say all of it. For those inside alone. */
  readonly note?: string;
  /** It stands in the row itself. */
  readonly first?: boolean;
  /** It stands in what unfolds under the row. */
  readonly inside?: boolean;
  /** It is a switch, and this is where it stands. */
  readonly on?: boolean;
  readonly danger?: boolean;
  /** It was pressed and is not through yet. */
  readonly busy?: boolean;
  /** Why it cannot be done now. */
  readonly closed?: string;
  /** Does it. It settles when the rows show what came of it, and never rejects. */
  readonly run: () => Promise<void>;
}

/** One tool, as the page shows it. */
export interface Row {
  readonly key: string;
  readonly group: Group;
  readonly name: string;
  readonly about?: string;
  readonly state: {
    readonly text: string;
    readonly tone: "success" | "accent" | "danger" | "neutral";
  };
  /** Why the last install, or the language server, failed. */
  readonly error?: string;
  /** The version that is installed, or else the one that is asked for. */
  readonly version?: string;
  /** The version an update of all tools would bring. */
  readonly newer?: string;
  /** A version that waits, and until when, in Unix milliseconds. */
  readonly waiting?: { readonly version: string; readonly until: number };
  readonly badges: readonly Badge[];
  /** What unfolds under the row, a sentence each. */
  readonly facts: readonly string[];
  readonly acts: readonly Act[];
}

/** The kind of a source such as `npm:prettier`. */
export function kindOf(source: string | undefined): string {
  return (source ?? "").split(":", 1)[0] ?? "";
}

function has(text: string | undefined): text is string {
  return text !== undefined && text !== "";
}

function stateOf(tool: ToolInfo): Row["state"] {
  if (tool.installing) {
    return { text: "Installing", tone: "accent" };
  }
  if (tool.disabled === true) {
    return { text: "Switched off", tone: "neutral" };
  }
  if (tool.installed) {
    return has(tool.server_error)
      ? { text: "Installed, but does not serve", tone: "danger" }
      : { text: "Installed", tone: "success" };
  }
  return has(tool.last_error)
    ? { text: "Failed", tone: "danger" }
    : { text: "Not installed", tone: "neutral" };
}

function errorOf(tool: ToolInfo): string | undefined {
  if (tool.disabled === true || tool.installing) {
    return undefined;
  }
  if (!has(tool.last_error)) {
    return has(tool.server_error) ? tool.server_error : undefined;
  }
  return tool.installed ? `The last update failed: ${tool.last_error}` : tool.last_error;
}

function badgesOf(tool: ToolInfo): Badge[] {
  const badges: Badge[] = tool.lsp === true ? [{ text: "Language server" }] : [];
  switch (kindOf(tool.source)) {
    case "apt":
      badges.push({
        text: "apt",
        why: "A Debian package. It is installed again at every start, in the version apt has then.",
      });
      break;
    case "manual":
      badges.push({ text: "By hand", why: "It has its own install commands and gets no updates." });
      break;
    default:
      if (tool.checksum === "unverified") {
        badges.push({
          text: "No checksum",
          why: "Its publisher states no checksum, so the download was compared with nothing.",
        });
      }
  }
  return badges;
}

function factsOf(tool: ToolInfo): string[] {
  const facts: string[] = [];
  if (has(tool.source)) {
    facts.push(`Source: ${tool.source}`);
  }
  if (has(tool.origin)) {
    facts.push(`From: ${tool.origin}`);
  }
  if ((tool.commands ?? []).length > 0) {
    facts.push(`Commands: ${(tool.commands ?? []).join(", ")}`);
  }
  if ((tool.requires ?? []).length > 0) {
    facts.push(`Needs: ${(tool.requires ?? []).join(", ")}`);
  }
  if ((tool.dependents ?? []).length > 0) {
    facts.push(`Needed by: ${(tool.dependents ?? []).join(", ")}`);
  }
  if (tool.installed_at !== undefined) {
    facts.push(`Installed: ${moment(tool.installed_at)}`);
  }
  if (tool.checksum === "verified") {
    facts.push("The download has the checksum its publisher or GitHub states.");
  }
  if (tool.provenance === "attested") {
    facts.push("GitHub attests that the publisher's own build made this file.");
  }
  if ((tool.skipped_scripts ?? []).length > 0) {
    facts.push(`Install scripts that did not run: ${(tool.skipped_scripts ?? []).join(", ")}`);
  }
  return facts;
}

function toolRow(tool: ToolInfo, acts: readonly Act[]): Row {
  const error = errorOf(tool);
  const version =
    tool.installed && has(tool.installed_version) ? tool.installed_version : tool.version;
  return {
    key: `tool ${tool.name}`,
    group: tool.essential === true ? "needed" : "chosen",
    name: tool.name,
    state: stateOf(tool),
    badges: badgesOf(tool),
    facts: factsOf(tool),
    acts,
    ...(has(tool.description) && { about: tool.description }),
    ...(error !== undefined && { error }),
    ...(has(version) && { version }),
    ...(has(tool.latest) && { newer: tool.latest }),
    ...(has(tool.waiting_version) && {
      waiting: { version: tool.waiting_version, until: tool.waiting_until ?? 0 },
    }),
  };
}

function ownRow(tool: OwnTool): Row {
  const there = has(tool.installed_version);
  const newer = there && tool.installed_version !== tool.version;
  return {
    key: `app ${tool.name}`,
    group: "app",
    name: tool.name,
    state: there
      ? { text: "Installed", tone: "success" }
      : has(tool.last_error)
        ? { text: "Failed", tone: "danger" }
        : { text: "Not installed", tone: "neutral" },
    version: there ? (tool.installed_version ?? "") : tool.version,
    badges: [],
    facts: [],
    acts: [],
    ...(has(tool.description) && { about: tool.description }),
    ...(has(tool.last_error) && { error: tool.last_error }),
    ...(newer && { newer: tool.version }),
  };
}

/** The rows of a reading, in the order of their groups. `acts` gives what can be done with a tool. */
export function rowsOf(
  inventory: Inventory,
  acts: (tool: ToolInfo) => readonly Act[],
  servers: boolean,
): Row[] {
  const tools = inventory.tools.filter((tool) => !servers || tool.lsp === true);
  const rows = tools.map((tool) => toolRow(tool, acts(tool)));
  if (servers) {
    return rows;
  }
  const there: Row["state"] = { text: "Installed", tone: "success" };
  const plain = { state: there, badges: [], facts: [], acts: [] };
  return [
    ...inventory.own.map(ownRow),
    ...rows.filter((row) => row.group === "needed"),
    ...rows.filter((row) => row.group === "chosen"),
    ...inventory.system
      .filter((tool) => tool.installed)
      .map(({ name }): Row => ({ ...plain, key: `image ${name}`, group: "image", name })),
    ...inventory.apt_packages.map(({ name, version }): Row => ({
      ...plain,
      key: `apt ${name} ${version ?? ""}`,
      group: "apt",
      name,
      ...(has(version) && { version }),
    })),
  ];
}
