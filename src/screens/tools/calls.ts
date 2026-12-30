/**
 * calls.ts — the calls the tools page makes.
 * @module
 * @internal
 */

import { caller, type Refused, type Outcome as Came, type Send } from "../../core/call/call.js";
import { namesOf, part, textOf } from "../../core/call/shape.js";
import {
  readDays,
  readInventory,
  readJobs,
  readLimit,
  readList,
  readSearch,
  readStarted,
} from "./wire.js";
import type { Inventory, Job, Jobs, Limit, ListInfo, SearchAnswer } from "./wire.js";

/** Why the server did not do what was asked. */
export interface Refusal extends Refused {
  /** With `tool_has_dependents`: every tool that needs this one. */
  readonly dependents?: readonly string[];
  /** With `tool_essential`: the tool the app needs, when it is one that would go along. */
  readonly essential?: string;
  /** With `forge_rate_limited`. */
  readonly limit?: Limit;
}

export type Outcome<T> = Came<T, Refusal>;

/** The fields a tool is changed by. `force` names the tools that may be switched off with it. */
export interface Change {
  readonly disabled?: boolean;
  readonly pin?: boolean;
  readonly prereleases?: boolean;
  readonly allow_scripts?: boolean;
  readonly force?: readonly string[];
}

/** Each call of toolbelt's `httpapi` that the page makes. */
export interface Calls {
  inventory(): Promise<Outcome<Inventory>>;
  /** The jobs, with the output of the one named alone. */
  jobs(output: string): Promise<Outcome<Jobs>>;
  catalog(): Promise<Outcome<ListInfo>>;
  days(): Promise<Outcome<number>>;
  saveDays(days: number): Promise<Outcome<number>>;
  /** `unavailable` adds what cannot be installed on this server, with the reason. */
  search(text: string, unavailable: boolean): Promise<Outcome<SearchAnswer>>;
  /** `source` is needed for what the catalog does not hold, such as a Debian package. */
  add(name: string, source?: string): Promise<Outcome<Job | undefined>>;
  install(name: string): Promise<Outcome<Job | undefined>>;
  /** Updates the tools named, or with none every one that is neither pinned nor switched off. */
  update(names: readonly string[]): Promise<Outcome<Job | undefined>>;
  change(name: string, change: Change): Promise<Outcome<Job | undefined>>;
  /** Removes a tool, and the tools in `along` that need it. */
  remove(name: string, along: readonly string[]): Promise<Outcome<Job | undefined>>;
  refreshCatalog(): Promise<Outcome<Job | undefined>>;
  cancel(job: string): Promise<Outcome<undefined>>;
}

/** A detail the refusal should carry, left out when it does not read as one. */
function detail<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/** What toolbelt's refusal says beside its code. */
function refusal(refused: Refused, body: unknown): Refusal {
  const { code } = refused;
  const dependents =
    code === "tool_has_dependents" ? detail(() => namesOf(body, "dependents")) : undefined;
  const essential = code === "tool_essential" ? textOf(body, "dependent") : "";
  const limit =
    code === "forge_rate_limited" ? detail(() => readLimit(part(body, "rate_limit"))) : undefined;
  return {
    ...refused,
    ...(dependents !== undefined && { dependents }),
    ...(essential !== "" && { essential }),
    ...(limit !== undefined && { limit }),
  };
}

/** The calls, each sent with `send` until `signal` ends. */
export function calls(send: Send, signal: AbortSignal): Calls {
  const call = caller(send, signal, refusal);
  const one = (name: string): string => `/${encodeURIComponent(name)}`;
  return {
    inventory: () => call("GET", "", readInventory),
    jobs: (output) => call("GET", `/jobs?output=${encodeURIComponent(output)}`, readJobs),
    catalog: () => call("GET", "/catalog", readList),
    days: () => call("GET", "/settings", readDays),
    saveDays: (days) => call("PUT", "/settings", readDays, { min_release_age_days: days }),
    search: (words, unavailable) =>
      call(
        "GET",
        `/search?q=${encodeURIComponent(words)}${unavailable ? "&unavailable=true" : ""}`,
        readSearch,
      ),
    add: (name, source) =>
      call("POST", "", readStarted, { name, ...(source !== undefined && { source }) }),
    install: (name) => call("POST", `${one(name)}/install`, readStarted),
    update: (names) => call("POST", "/update", readStarted, names.length > 0 ? { names } : {}),
    change: (name, change) => call("PATCH", one(name), readStarted, change),
    remove: (name, along) =>
      call(
        "DELETE",
        along.length > 0
          ? `${one(name)}?force=${along.map(encodeURIComponent).join(",")}`
          : one(name),
        readStarted,
      ),
    refreshCatalog: () => call("POST", "/catalog/refresh", readStarted),
    cancel: (job) => call("POST", `/jobs/${encodeURIComponent(job)}/cancel`, () => undefined),
  };
}
