/**
 * calls.ts — the calls the tools page makes, each sent with the app's own `send`,
 * and what came of it: done, refused, or nobody can say.
 * @module
 * @internal
 */

import {
  namesOf,
  readDays,
  readInventory,
  readJobs,
  readLimit,
  readList,
  readSearch,
  readStarted,
  textOf,
} from "./wire.js";
import type { Inventory, Job, Jobs, Limit, ListInfo, SearchAnswer } from "./wire.js";

/** How long an answer is waited for. A call that never ends would keep every later one waiting. */
const WAIT_MS = 60_000;

/** One call to the server. */
export interface Call {
  readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** What follows the prefix your server serves the tools at, such as `/jobs?output=`. */
  readonly path: string;
  /** Sent as JSON. A call without one has no body. */
  readonly body?: unknown;
  /** Ends the call, with the sign-in or after a minute. */
  readonly signal: AbortSignal;
}

/** What the server answered, a refusal too. */
export interface Answer {
  readonly status: number;
  /** The parsed JSON body, `undefined` when it was none. */
  readonly body: unknown;
}

/**
 * Sends one call and never repeats it. It rejects when no answer came, so that nobody can say
 * whether the server did what was asked.
 */
export type Send = (call: Call) => Promise<Answer>;

/** Why the server did not do what was asked. */
export interface Refusal {
  readonly code: string;
  readonly message: string;
  /** With `tool_has_dependents`: every tool that needs this one. */
  readonly dependents?: readonly string[];
  /** With `tool_essential`: the tool the app needs, when it is one that would go along. */
  readonly essential?: string;
  /** With `forge_rate_limited`. */
  readonly limit?: Limit;
}

/** What came of a call. `unknown` means that the server may or may not have done it. */
export type Outcome<T> =
  | { readonly kind: "done"; readonly value: T }
  | { readonly kind: "refused"; readonly refusal: Refusal }
  | { readonly kind: "unknown" };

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

/** Only the engine's own refusals have a code. A proxy's 502 says nothing about what was done. */
function refusal(body: unknown): Refusal | undefined {
  const code = textOf(body, "code");
  if (code === "") {
    return undefined;
  }
  const dependents =
    code === "tool_has_dependents" ? detail(() => namesOf(body, "dependents")) : undefined;
  const essential = code === "tool_essential" ? textOf(body, "dependent") : "";
  const limit =
    code === "forge_rate_limited"
      ? detail(() => readLimit((body as { readonly rate_limit?: unknown }).rate_limit))
      : undefined;
  return {
    code,
    message: textOf(body, "message"),
    ...(dependents !== undefined && { dependents }),
    ...(essential !== "" && { essential }),
    ...(limit !== undefined && { limit }),
  };
}

/**
 * The calls, each sent with `send`. Once `signal` has ended nothing is sent any more, and what
 * still comes is `unknown`.
 */
export function calls(send: Send, signal: AbortSignal): Calls {
  const call = async <T>(
    method: Call["method"],
    path: string,
    read: (body: unknown) => T,
    body?: unknown,
  ): Promise<Outcome<T>> => {
    const over = (): boolean => signal.aborted;
    if (over()) {
      return { kind: "unknown" };
    }
    let answer: Answer;
    try {
      const until = AbortSignal.any([signal, AbortSignal.timeout(WAIT_MS)]);
      const ended = new Promise<never>((_, reject) => {
        until.addEventListener("abort", () => {
          reject(new Error("no answer in time"));
        });
      });
      // A `send` that does not end with its signal keeps nobody waiting either.
      answer = await Promise.race([
        send({ method, path, signal: until, ...(body !== undefined && { body }) }),
        ended,
      ]);
    } catch {
      return { kind: "unknown" };
    }
    if (over()) {
      return { kind: "unknown" };
    }
    if (answer.status >= 200 && answer.status < 300) {
      try {
        return { kind: "done", value: read(answer.body) };
      } catch {
        return { kind: "unknown" };
      }
    }
    const no = refusal(answer.body);
    return no === undefined ? { kind: "unknown" } : { kind: "refused", refusal: no };
  };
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
