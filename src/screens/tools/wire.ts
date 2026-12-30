/**
 * wire.ts — what the tools page reads of the answers of toolbelt's `httpapi`,
 * field by field. A field that is not named here may change on the server
 * without the page. A body that does not read as said is no answer.
 * @module
 * @internal
 */

interface Kinds {
  readonly text: string;
  readonly number: number;
  readonly yes: boolean;
  readonly texts: readonly string[];
}
type Kind = keyof Kinds;
/** The fields of an object. With `?` a field may be missing. */
type Shape = Readonly<Record<string, Kind | `${Kind}?`>>;
type Of<S extends Shape> = {
  readonly [N in keyof S as S[N] extends Kind ? N : never]: Kinds[S[N] & Kind];
} & {
  readonly [N in keyof S as S[N] extends Kind ? never : N]?: S[N] extends `${infer K extends Kind}?`
    ? Kinds[K]
    : never;
};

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

const IS: { readonly [K in Kind]: (value: unknown) => value is Kinds[K] } = {
  text: (value) => typeof value === "string",
  number: (value): value is number => Number.isFinite(value),
  yes: (value) => typeof value === "boolean",
  texts: (value): value is string[] =>
    Array.isArray(value) && value.every((one) => typeof one === "string"),
};

/** A member of `from`, `undefined` when it is missing or `null`. */
function part(from: unknown, name: string): unknown {
  if (typeof from !== "object" || from === null) {
    throw new TypeError("tools: no object");
  }
  return Object.hasOwn(from, name)
    ? ((from as Readonly<Record<string, unknown>>)[name] ?? undefined)
    : undefined;
}

function read<S extends Shape>(shape: S, from: unknown): Of<S> {
  const out: Record<string, unknown> = {};
  for (const [name, said] of Object.entries(shape)) {
    const value = part(from, name);
    const kind = said.replace("?", "") as Kind;
    if (value === undefined ? kind === said : !IS[kind](value)) {
      throw new TypeError(`tools: ${name} is no ${kind}`);
    }
    if (value !== undefined) {
      out[name] = value;
    }
  }
  return out as Of<S>;
}

/** A member that is always sent, `undefined` when it is `null`. */
function sent(from: unknown, name: string): unknown {
  const value = part(from, name);
  if (value === undefined && !Object.hasOwn(from as object, name)) {
    throw new TypeError(`tools: no ${name}`);
  }
  return value;
}

/** The things of a list. Go writes an empty one as `null` too. */
function each<T>(from: unknown, one: (from: unknown) => T): readonly T[] {
  if (from !== undefined && !Array.isArray(from)) {
    throw new TypeError("tools: no list");
  }
  return (from ?? []).filter((value: unknown) => value !== null).map(one);
}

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

/** A text of a refusal's body, or empty. */
export function textOf(from: unknown, name: string): string {
  try {
    const value = part(from, name);
    return typeof value === "string" ? value : "";
  } catch {
    return "";
  }
}

/** The names of a refusal's body, or `undefined`. */
export function namesOf(from: unknown, name: string): readonly string[] | undefined {
  const value = part(from, name);
  return IS.texts(value) ? value : undefined;
}
