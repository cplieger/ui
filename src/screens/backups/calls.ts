/**
 * calls.ts — the calls the page of the backups makes.
 * @module
 * @internal
 */

import {
  caller,
  type Caller,
  type Outcome as Came,
  type Refused,
  type Send,
} from "../../core/call/call.js";
import { textOf } from "../../core/call/shape.js";
import {
  readAsked,
  readAttempt,
  readBegun,
  readFolders,
  readReplaced,
  readRuns,
  readState,
} from "./wire.js";
import type { Attempt, Folders, Replaced, Runs, State } from "./wire.js";

export interface Refusal extends Refused {
  /** With `backup_not_agreed`: what a person has to agree to. */
  readonly reason: string;
}
export type Outcome<T> = Came<T, Refusal>;

/** What comes back: a backup with the files a person was told of, or what a
 *  change has replaced. */
export type Target =
  { readonly run: string; readonly files: readonly string[] } | { readonly state: string };

/** A person may have to sign in once more before one of these is sent. */
const SIGN_IN_MS = 600_000;

/** Each call of storewire's `backupapi` that the page makes. */
export interface Calls {
  state(): Promise<Outcome<State>>;
  runs(): Promise<Outcome<Runs>>;
  replaced(): Promise<Outcome<Replaced>>;
  folders(): Promise<Outcome<Folders>>;
  /** Begins a backup and gives the name of the attempt. */
  make(): Promise<Outcome<string>>;
  attempt(name: string): Promise<Outcome<Attempt>>;
  remove(run: string): Promise<Outcome<undefined>>;
  /** Asks for `target`. The same `wish` sent twice runs once. It gives the
   *  time of the wish, as the server wrote it. */
  bring(target: Target, agreed: readonly string[], wish: string): Promise<Outcome<string>>;
  withdraw(asked: string): Promise<Outcome<undefined>>;
  move(folder: string): Promise<Outcome<undefined>>;
  /** Begins to bring the settings of a backup back alone, and gives the name of
   *  the attempt. */
  settings(run: string, agreed: readonly string[]): Promise<Outcome<string>>;
}

/** The calls, each sent with `send` until `signal` ends. */
export function calls(send: Send, signal: AbortSignal): Calls {
  const ask = caller(send, signal, (refused: Refused, body): Refusal => ({
    ...refused,
    reason: textOf(body, "reason"),
  }));
  /** Every other code says that nothing was done. This one can come after a
   *  file of several was deleted, or with the wish written down. */
  const call: Caller<Refusal> = async (...what) => {
    const came = await ask(...what);
    return came.kind === "refused" && came.refusal.code === "internal_error"
      ? { kind: "unknown" }
      : came;
  };
  const nothing = (): undefined => undefined;
  return {
    state: () => call("GET", "/state", readState),
    runs: () => call("GET", "/runs", readRuns),
    replaced: () => call("GET", "/replaced", readReplaced),
    folders: () => call("GET", "/folders", readFolders),
    make: () => call("POST", "/make", readBegun),
    attempt: (name) => call("GET", `/attempts/${encodeURIComponent(name)}`, readAttempt),
    remove: (run) =>
      call("DELETE", `/runs/${encodeURIComponent(run)}`, nothing, undefined, SIGN_IN_MS),
    bring: (target, agreed, wish) =>
      call(
        "POST",
        "run" in target ? "/restore" : "/back",
        readAsked,
        { ...target, wish, ...(agreed.length > 0 && { agreed }) },
        SIGN_IN_MS,
      ),
    withdraw: (asked) => call("POST", "/withdraw", nothing, { asked }, SIGN_IN_MS),
    move: (folder) => call("POST", "/move", nothing, { folder }, SIGN_IN_MS),
    settings: (run, agreed) =>
      call(
        "POST",
        "/settings",
        readBegun,
        { run, ...(agreed.length > 0 && { agreed }) },
        SIGN_IN_MS,
      ),
  };
}
