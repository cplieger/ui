/**
 * reads.ts — what a page reads: each call with its terms and with as many
 * pages of rows as were asked for, how it stands, and when it is read again.
 * @module
 */

import { accountHintOf } from "@cplieger/reactive/fetch";

import type { PagePlan, Read } from "../plan.ts";
import { sentBy } from "./address.ts";
import { whyOf, type Answer } from "./calls.ts";
import type { Live, Reading } from "./live.ts";
import type { App } from "./shown.ts";
import { at, isMissing, type Here } from "./values.ts";

/** How a read stands. */
export interface State {
  readonly is?: unknown;
  readonly account?: string | undefined;
  readonly failed?: string | undefined;
  readonly asOf?: number | undefined;
  /** Whether further rows are there. */
  readonly more: boolean;
}

export interface Reads {
  /** Takes what the address names now. A read whose values are the same goes
   *  on, one that lacks something waits for it. */
  go(path: Here["path"], terms: Readonly<Record<string, unknown>>): void;
  state(name: string): State;
  /** The answers there are, by the names of their reads. */
  data(): Readonly<Record<string, unknown>>;
  /** Reads `names` once more, or all, and ends when they are drawn. */
  now(names?: readonly string[]): Promise<void>;
  /** Reads one more page of rows. It rejects when that failed. */
  more(name: string): Promise<void>;
}

const NONE: State = { more: false };

/** A read that is kept right. */
interface Going {
  /** What it sends, as a text. */
  readonly sends: string;
  readonly shown: ReturnType<Live["show"]>;
  /** How many pages of rows a person has asked for. */
  pages: number;
}

export function readsOf(
  plan: Pick<PagePlan, "data" | "pieces">,
  {
    app,
    live,
    send,
    changed,
    signal,
  }: {
    readonly app: App;
    readonly live: Live;
    readonly send: (
      call: string,
      args: Readonly<Record<string, unknown>>,
      reading: Reading,
    ) => Promise<Answer>;
    /** Draws the page. */
    readonly changed: () => void;
    readonly signal: AbortSignal;
  },
): Reads {
  const states = new Map<string, State>();
  const going = new Map<string, Going>();
  /** The path of the thing the page is about. */
  let about = "";
  let last: { readonly path: Here["path"]; readonly terms: Readonly<Record<string, unknown>> } = {
    path: {},
    terms: {},
  };

  const data = (): Readonly<Record<string, unknown>> =>
    Object.fromEntries(
      [...states].flatMap(([name, { is }]) => (is === undefined ? [] : [[name, is]])),
    );
  const put = (name: string, state: Partial<State>): void => {
    states.set(name, { ...(states.get(name) ?? NONE), ...state });
    // What came may be what another read has waited for.
    begin();
    changed();
  };

  /** Reads as many pages as were asked for, as one answer. */
  const whole = async (
    name: string,
    { call }: Read,
    args: Readonly<Record<string, unknown>>,
    reading: Reading,
  ): Promise<Answer> => {
    const rows = rowsOf(plan, name);
    let all: readonly unknown[] = [];
    let cursor: unknown;
    let hasBegunAnew = false;
    for (let page = 1; ; page += 1) {
      const answer = await send(call, { ...args, ...(page > 1 && { cursor }) }, reading);
      if (!answer.ok) {
        if (hasBegunAnew || !("code" in answer) || answer.code !== "cursor_invalid") {
          return answer;
        }
        // The rows behind the cursor have moved: once more from the start.
        [hasBegunAnew, page, all] = [true, 0, []];
        continue;
      }
      const own = at(answer.data, `/${rows}`);
      cursor = at(answer.data, "/next_cursor");
      all = [...all, ...(Array.isArray(own) ? (own as readonly unknown[]) : [])];
      if (isMissing(cursor) || page >= (going.get(name)?.pages ?? 1)) {
        return page === 1
          ? answer
          : { ...answer, data: { ...(answer.data as object), [rows]: all } };
      }
    }
  };

  const start = (name: string, read: Read, args: Readonly<Record<string, unknown>>): Going => {
    going.get(name)?.shown.stop();
    const accounts = new WeakMap<object, string | undefined>();
    let failed: string | undefined;
    const shown = live.show({
      read: async (reading) => {
        const answer = await whole(name, read, args, reading);
        failed = answer.ok ? undefined : whyOf(answer, app);
        if (answer.ok && typeof answer.data === "object" && answer.data !== null) {
          accounts.set(answer.data, accountHintOf(answer.headers));
        }
        return answer;
      },
      draw: (is) => {
        put(name, {
          is,
          account: accounts.get(is as object),
          more: !isMissing(at(is, "/next_cursor")),
          failed: undefined,
          asOf: undefined,
        });
      },
      clear: () => {
        states.delete(name);
        changed();
      },
      onState: ({ is, since }) => {
        put(name, {
          failed: is === "current" ? undefined : failed,
          asOf: is === "current" ? undefined : since,
        });
      },
    });
    return { sends: JSON.stringify(args), shown, pages: 1 };
  };

  function begin(): void {
    const here: Here = { path: last.path ?? {}, data: data() };
    for (const [name, read] of Object.entries(plan.data)) {
      if (signal.aborted || needs(read).some((other) => !Object.hasOwn(here.data ?? {}, other))) {
        continue;
      }
      const args = sentBy(read, plan.data, last.terms, here);
      if (going.get(name)?.sends !== JSON.stringify(args)) {
        going.set(name, start(name, read, args));
      }
    }
  }

  const stop = (): void => {
    for (const { shown } of going.values()) {
      shown.stop();
    }
    going.clear();
  };
  signal.addEventListener("abort", stop);
  const now = async (names: readonly string[] = [...going.keys()]): Promise<void> => {
    await Promise.all(names.flatMap((name) => going.get(name)?.shown.now() ?? []));
  };
  return {
    go: (path, terms) => {
      if (JSON.stringify(path) !== about) {
        about = JSON.stringify(path);
        stop();
        states.clear();
      }
      last = { path, terms };
      begin();
    },
    state: (name) => states.get(name) ?? NONE,
    data,
    now,
    more: async (name) => {
      const one = going.get(name);
      if (one === undefined) {
        return;
      }
      one.pages += 1;
      await one.shown.now();
      const { failed } = states.get(name) ?? NONE;
      if (failed !== undefined) {
        one.pages -= 1;
        // The rows that stand there are as right as before.
        put(name, { failed: undefined, asOf: undefined });
        throw new Error(failed);
      }
    },
  };
}

/** The reads whose answers `read` takes something from. */
const needs = ({ args }: Read): readonly string[] =>
  args.flatMap(({ value }) => (value.from === "field" && value.of !== undefined ? [value.of] : []));

/** The field that holds the rows of the read `name`. */
const rowsOf = ({ pieces }: Pick<PagePlan, "pieces">, name: string): string => {
  const list = Object.values(pieces).find((piece) => piece.piece === "list" && piece.data === name);
  return list?.piece === "list" ? list.rows.slice(1) : "items";
};
