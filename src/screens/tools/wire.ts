/**
 * wire.ts — what the tools page reads of the answers of toolbelt's `httpapi`.
 * @module
 * @internal
 */

import { each, part, read, sent, type Of, type Shape } from "../../core/call/shape.js";

const TOOL = {
  name: "text",
  source: "text?",
  version: "text?",
  description: "text?",
  origin: "text?",
  installed_version: "text?",
  latest: "text?",
  waiting_version: "text?",
  waiting_until: "number?",
  last_error: "text?",
  server_error: "text?",
  checksum: "text?",
  provenance: "text?",
  requires: "texts?",
  commands: "texts?",
  dependents: "texts?",
  installed_at: "number?",
  skipped_scripts: "texts?",
  pin: "yes?",
  allow_scripts: "yes?",
  prereleases: "yes?",
  disabled: "yes?",
  essential: "yes?",
  lsp: "yes?",
  installed: "yes",
  installing: "yes",
} as const satisfies Shape;
const OWN = {
  name: "text",
  description: "text?",
  version: "text",
  installed_version: "text?",
  last_error: "text?",
} as const satisfies Shape;
const IMAGE = { name: "text", installed: "yes" } as const satisfies Shape;
const APT = { name: "text", version: "text?" } as const satisfies Shape;
const LIMIT = {
  family: "text",
  reset_at: "number?",
  authenticated: "yes",
  secondary: "yes?",
} as const satisfies Shape;
const JOB = {
  id: "text",
  kind: "text",
  state: "text",
  error: "text?",
  names: "texts?",
  output_tail: "texts?",
} as const satisfies Shape;
const LIST = {
  generated: "text?",
  source: "text",
  url: "text?",
  last_error: "text?",
  entries: "number",
  fetched_at: "number?",
  scheduled: "yes",
} as const satisfies Shape;
const HIT = {
  name: "text",
  description: "text?",
  source: "text",
  version: "text?",
  lsp: "yes?",
  unavailable: "yes?",
  reason: "text?",
} as const satisfies Shape;
const FOUND = {
  apt_state: "text?",
  apt_reason: "text?",
  matched: "number?",
  apt_available: "yes",
  truncated: "yes",
} as const satisfies Shape;
const SETTINGS = { min_release_age_days: "number" } as const satisfies Shape;

/** A tool of the server's list, by toolbelt's `ToolInfo`. */
export type ToolInfo = Of<typeof TOOL>;
/** A program the app itself fixed, by toolbelt's `OwnToolInfo`. */
export type OwnTool = Of<typeof OWN>;
/** Why GitHub or GitLab takes no more requests, by toolbelt's `ForgeRateLimit`. */
export type Limit = Of<typeof LIMIT>;
/** What the server does or did, by toolbelt's `Job`. */
export type Job = Of<typeof JOB> & { readonly rate_limit?: Limit };
/** What the server has, by toolbelt's `Inventory`. */
export interface Inventory {
  readonly tools: readonly ToolInfo[];
  readonly system: readonly Of<typeof IMAGE>[];
  readonly own: readonly OwnTool[];
  readonly apt_packages: readonly Of<typeof APT>[];
}
export interface Jobs {
  readonly active?: Job;
  readonly waiting: readonly Job[];
  readonly recent: readonly Job[];
}
/** The public list the server knows, by toolbelt's `CatalogInfo`. */
export type ListInfo = Of<typeof LIST> & { readonly refs: Readonly<Record<string, string>> };
export type SearchHit = Of<typeof HIT>;
export type SearchAnswer = Of<typeof FOUND> & { readonly results: readonly SearchHit[] };

export function readLimit(from: unknown): Limit {
  return read(LIMIT, from);
}

function readJob(from: unknown): Job {
  const limit = part(from, "rate_limit");
  return { ...read(JOB, from), ...(limit !== undefined && { rate_limit: readLimit(limit) }) };
}

/** The job of an answer to a change, which may have started none. */
export function readStarted(from: unknown): Job | undefined {
  const job = sent(from, "job");
  return job === undefined ? undefined : readJob(job);
}

export function readInventory(from: unknown): Inventory {
  return {
    tools: each(sent(from, "tools"), (one) => read(TOOL, one)),
    system: each(sent(from, "system"), (one) => read(IMAGE, one)),
    own: each(part(from, "own"), (one) => read(OWN, one)),
    apt_packages: each(part(from, "apt_packages"), (one) => read(APT, one)),
  };
}

export function readJobs(from: unknown): Jobs {
  const active = part(from, "active");
  return {
    ...(active !== undefined && { active: readJob(active) }),
    waiting: each(sent(from, "waiting"), readJob),
    recent: each(sent(from, "recent"), readJob),
  };
}

export function readList(from: unknown): ListInfo {
  const refs = Object.entries(part(from, "refs") ?? {}).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  return { ...read(LIST, from), refs: Object.fromEntries(refs) };
}

export function readDays(from: unknown): number {
  return read(SETTINGS, from).min_release_age_days;
}

export function readSearch(from: unknown): SearchAnswer {
  return { ...read(FOUND, from), results: each(sent(from, "results"), (one) => read(HIT, one)) };
}
