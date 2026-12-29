/**
 * words.ts — the sentences of the tools page.
 * @module
 * @internal
 */

import type { Refusal } from "./calls.js";
import type { Group } from "./rows.js";
import type { Job, Limit, ListInfo } from "./wire.js";

/** A moment as the reader's own clock says it, with its day when that is not today. */
export function moment(at: number, now: number = Date.now()): string {
  const day = (ms: number): string => new Date(ms).toDateString();
  return new Date(at).toLocaleString(
    [],
    day(at) === day(now)
      ? { hour: "2-digit", minute: "2-digit" }
      : { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" },
  );
}

/** `a`, `a and b`, or `a, b and c`. */
export function listed(names: readonly string[]): string {
  return names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
}

/** What stands above the rows of a group. */
export function heading(group: Group, app: string): string {
  switch (group) {
    case "app":
      return `Part of ${app}`;
    case "needed":
      return `${app} needs these`;
    case "chosen":
      return "Added by you";
    case "image":
      return "Built into the image";
    case "apt":
      return "Installed with apt, not by this page";
  }
}

/** What is known of the public list, a few words each. */
export function listFacts(list: ListInfo): string[] {
  const has = (text: string | undefined): text is string => text !== undefined && text !== "";
  const refs = Object.entries(list.refs).map(([name, ref]) => `${name} ${ref}`);
  const facts = [`${String(list.entries)} tools`];
  if (refs.length > 0) {
    facts.push(listed(refs.sort()));
  }
  if (has(list.generated)) {
    facts.push(`made ${moment(Date.parse(list.generated))}`);
  }
  if ((list.fetched_at ?? 0) > 0) {
    facts.push(`looked at ${moment(list.fetched_at ?? 0)}`);
  } else if (list.source === "baked") {
    facts.push("from the image, not refreshed yet");
  } else if (list.source === "cached") {
    facts.push("from an earlier run");
  }
  if (has(list.url)) {
    facts.push(list.scheduled ? "refreshes by itself" : "refreshes by this button alone");
  }
  if (has(list.last_error)) {
    facts.push("the last refresh failed, so this is the list of before");
  }
  return facts;
}

/** Whether an account ends the limit: only the hourly one of requests without an account. */
export function accountHelps(limit: Limit): boolean {
  return !limit.authenticated && limit.secondary !== true;
}

/** Why GitHub or GitLab stopped a call, and what helps. */
export function limitText(limit: Limit): string {
  const forge = limit.family === "gitlab" ? "GitLab" : "GitHub";
  const reset = limit.reset_at ?? 0;
  if (limit.secondary === true) {
    return `${forge} takes no more requests for now. Try again ${reset > 0 ? `after ${moment(reset)}` : "in a minute"}.`;
  }
  const until = reset > 0 ? ` It ends at ${moment(reset)}.` : "";
  return limit.authenticated
    ? `${forge}'s limit was reached.${until}`
    : `${forge}'s limit for requests without an account was reached.${until} An account raises it.`;
}

/** What a refusal says to a person. */
export function refusalText(refusal: Refusal, app: string): string {
  switch (refusal.code) {
    case "forge_rate_limited":
      return refusal.limit === undefined ? refusal.message : limitText(refusal.limit);
    case "tool_upstream_failed":
      return `The tool's registry failed, or sent an answer that ${app} could not read. Try again later.`;
    case "tool_upstream_refused":
      return "The tool's registry refused the request, and trying again will not help. Check the tool's source and version.";
    default:
      return refusal.message;
  }
}

const WORK: Readonly<Record<string, readonly [now: string, then: string]>> = {
  install: ["Installing", "Installed"],
  uninstall: ["Removing", "Removed"],
  disable: ["Switching off", "Switched off"],
  update: ["Updating", "Updated"],
  reconcile: ["Setting up the tools", "Set up the tools"],
  "catalog-refresh": ["Refreshing the list", "Refreshed the list"],
  own: ["Installing", "Installed"],
};

/** Names a job and how far it is, or how it ended and why. */
export function headline(job: Job): string {
  const [now, then] = (Object.hasOwn(WORK, job.kind) ? WORK[job.kind] : undefined) ?? [
    job.kind,
    job.kind,
  ];
  const names = listed(job.names ?? []);
  const what = (verb: string): string =>
    names !== "" ? `${verb} ${names}` : job.kind === "update" ? `${verb} all tools` : verb;
  switch (job.state) {
    case "queued":
      return `${what(now)}: waits for its turn`;
    case "running":
      return what(now);
    case "done":
      return what(then);
    case "cancelled":
      return `${what(now)}: cancelled`;
    default:
      return `${what(now)} failed: ${failure(job)}`;
  }
}

/** Why a job failed. */
export function failure(job: Job): string {
  return job.rate_limit !== undefined
    ? limitText(job.rate_limit)
    : (job.error ?? "no reason given");
}
