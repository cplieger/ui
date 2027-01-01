/**
 * calls.ts — the calls of storewire's `needsapi`: what waits for a person, what
 * is muted, and what is new to them.
 * @module
 * @internal
 */

import { caller, type Outcome, type Refused, type Send } from "../../core/call/call.js";
import { each, part, read, sent, type Of, type Shape } from "../../core/call/shape.js";

const NEED = {
  code: "text",
  id: "text",
  mark: "text",
  kind: "text",
  new: "yes",
  since: "text?",
  since_at_least: "yes?",
  muted_at: "text?",
  muted_until: "text?",
  muted_by: "text?",
} as const satisfies Shape;

/** What every app says of one thing that waits. */
export type Need = Of<typeof NEED>;
/** One row of the list, with what else the app says of it. */
export type NeedRow = Need & Readonly<Record<string, unknown>>;

export interface NeedList {
  readonly items: readonly NeedRow[];
  /** The server's time of the answer. */
  readonly at: string;
  readonly total: number;
  readonly next?: string;
  /** How many of all are new, where it was asked for and the app counts. */
  readonly fresh?: number;
}

const readList = (from: unknown): NeedList => {
  const {
    at,
    total,
    next_cursor: next,
  } = read({ at: "text", total: "number", next_cursor: "text?" } as const, from);
  const counts = part(from, "counts");
  const isNew = counts === undefined ? undefined : part(counts, "new");
  // Without any that is new, their number is left out.
  const fresh = isNew === undefined ? (counts === undefined ? undefined : 0) : part(isNew, "true");
  return {
    at,
    total,
    ...(next !== undefined && { next }),
    ...(counts !== undefined && { fresh: typeof fresh === "number" ? fresh : 0 }),
    items: each(sent(from, "items"), (one) => ({ ...(one as object), ...read(NEED, one) })),
  };
};
const readRefused = (from: unknown): readonly Which[] =>
  each(sent(from, "refused"), (one) => read({ code: "text", id: "text" } as const, one));

export type Which = Pick<Need, "code" | "id">;
export type Asked = Pick<Need, "code" | "id" | "mark">;

export interface Calls {
  list(query: Readonly<Record<string, string>>): Promise<Outcome<NeedList>>;
  /** Gives those that were not muted. */
  mute(needs: readonly Asked[], until: string | undefined): Promise<Outcome<readonly Which[]>>;
  unmute(needs: readonly Which[]): Promise<Outcome<undefined>>;
  seen(at: string): Promise<Outcome<undefined>>;
}

export function calls(send: Send, signal: AbortSignal): Calls {
  const call = caller(send, signal, (refused: Refused) => refused);
  const nothing = (): undefined => undefined;
  const which = ({ code, id }: Which): Which => ({ code, id });
  return {
    list: (query) => call("GET", `?${new URLSearchParams(query).toString()}`, readList),
    mute: (needs, until) =>
      call("POST", "/mute", readRefused, {
        needs: needs.map((one) => ({ ...which(one), mark: one.mark })),
        ...(until !== undefined && { until }),
      }),
    unmute: (needs) => call("POST", "/unmute", nothing, { needs: needs.map(which) }),
    seen: (at) => call("POST", "/seen", nothing, { at }),
  };
}
