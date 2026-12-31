/**
 * reads.ts — what a page reads: each call with its terms and with as many
 * pages of rows as were asked for, how it stands, and when it is read again.
 * @module
 */

import { accountHintOf } from "@cplieger/reactive/fetch";

import type { PagePlan, Read } from "../plan.ts";
import { sentBy } from "./address.ts";
import { whyOf, WORDS, type Answer } from "./calls.ts";
import type { Live, Reading } from "./live.ts";
import type { App } from "./shown.ts";
import { at, isMissing, plain, type Here, withAt } from "./values.ts";

/** How a read stands. */
interface State {
  readonly is?: unknown;
  readonly account?: string | undefined;
  readonly failed?: string | undefined;
  readonly asOf?: number | undefined;
  /** Whether further rows are there. */
  readonly more: boolean;
  /** What `is` was asked for with, as a text. */
  readonly set?: string;
  /** Where the page of rows in it begins, for a table, empty for the first. */
  readonly place?: string;
  readonly cameAt?: number;
  /** Other values were asked for, and have not come yet. */
  readonly isWaiting?: boolean;
}

export interface Reads {
  /** Takes what the address names now. A read whose values are the same goes
   *  on, one that lacks something waits for it. */
  go(path: Here["path"], terms: Readonly<Record<string, unknown>>, depths?: Depths): void;
  /** How many pages of rows each read shows. */
  depths(): Depths;
  state(name: string): State;
  /** The answers there are, by the names of their reads. */
  data(): Readonly<Record<string, unknown>>;
  /** Reads `names` once more, or all, and ends when they are drawn. Whether
   *  the server has answered to all of them, be it with a refusal. */
  now(names?: readonly string[]): Promise<boolean>;
  /** Reads one more page of rows. It rejects when that failed. */
  more(name: string): Promise<void>;
}

export type Depths = Readonly<Record<string, number>>;

const NONE: State = { more: false };
type Good = Extract<Answer, { readonly ok: true }>;

/** A read that is kept right. */
interface Going {
  /** What it sends, as a text. */
  sends: string;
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
    moved,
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
    /** Told of a table's place that another one has taken, by its name in the
     *  address. */
    readonly moved: (place: Readonly<Record<string, string | null>>) => void;
    readonly signal: AbortSignal;
  },
): Reads {
  const states = new Map<string, State>();
  /** How often each was read, and which of these times the server answered to
   *  last. */
  const begun = new Map<string, number>();
  const answered = new Map<string, number>();
  const going = new Map<string, Going>();
  /** The path of the thing the page is about. */
  let about = "";
  let last: {
    readonly path: Here["path"];
    readonly terms: Readonly<Record<string, unknown>>;
    readonly depths: Depths;
  } = { path: {}, terms: {}, depths: {} };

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

  /** Reads one page of rows. When its place is gone, or nothing stands there any
   *  more, it is the page before, else the first. `args` are those it has. */
  const oneOf = async (
    name: string,
    { call }: Read,
    args: Readonly<Record<string, unknown>>,
    reading: Reading,
  ): Promise<{ readonly answer: Answer; readonly args: Readonly<Record<string, unknown>> }> => {
    const { cursor, ...first } = args;
    const from = async (own: Readonly<Record<string, unknown>>) => ({
      answer: await send(call, own, reading),
      args: own,
    });
    const isGone = (answer: Answer): boolean =>
      answer.ok
        ? isMissing(at(answer.data, `${rowsOf(plan, name)}/0`))
        : "code" in answer && answer.code === "cursor_invalid";
    let came = await from(args);
    if (cursor === undefined || !isGone(came.answer)) {
      return came;
    }
    const before = came.answer.ok ? at(came.answer.data, "/prev_cursor") : undefined;
    if (!isMissing(before)) {
      came = await from({ ...first, cursor: before });
    }
    return isMissing(before) || isGone(came.answer) ? from(first) : came;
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
    let first: Good | undefined;
    let cursor: unknown;
    let hasBegunAnew = false;
    /** The pages that belong together so far. */
    let before: Good | undefined;
    for (let page = 1; ; page += 1) {
      const answer = await send(call, { ...args, ...(page > 1 && { cursor }) }, reading);
      if (page === 1 && answer.ok) {
        first = answer;
      }
      if (isOfAnother(first, answer)) {
        if (hasBegunAnew && before !== undefined) {
          // They go on moving: those that belong together, and the rest behind
          // "Show more".
          return before;
        }
        // The rows have moved between two pages: once more from the start.
        [hasBegunAnew, page, all] = [true, 0, []];
        continue;
      }
      if (!answer.ok) {
        return answer;
      }
      const own = at(answer.data, rows);
      cursor = at(answer.data, "/next_cursor");
      all = [...all, ...(Array.isArray(own) ? (own as readonly unknown[]) : [])];
      before = page === 1 ? answer : { ...(first ?? answer), data: withAt(answer.data, rows, all) };
      if (isMissing(cursor) || page >= (going.get(name)?.pages ?? last.depths[name] ?? 1)) {
        return before;
      }
    }
  };

  const start = (name: string, read: Read, args: Readonly<Record<string, unknown>>): Going => {
    going.get(name)?.shown.stop();
    const accounts = new WeakMap<object, string | undefined>();
    let failed: string | undefined;
    let hasDrawn = false;
    let own = args;
    /** Another page than the one that was asked for has come. */
    const settle = (now: typeof args): void => {
      const { turns } = read;
      const mine = going.get(name);
      if (turns !== undefined && mine?.shown === shown && now !== own) {
        own = now;
        mine.sends = JSON.stringify(now);
        const place = { [turns]: isMissing(now["cursor"]) ? null : plain(now["cursor"]) };
        last = { ...last, terms: { ...last.terms, ...place } };
        moved(place);
      }
    };
    states.set(name, { ...(states.get(name) ?? NONE), isWaiting: true });
    const shown = live.show({
      call: read.call,
      read: async (reading) => {
        const nth = (begun.get(name) ?? 0) + 1;
        begun.set(name, nth);
        let answer: Answer;
        if (read.turns === undefined) {
          answer = await whole(name, read, args, reading);
        } else {
          const came = await oneOf(name, read, own, reading);
          ({ answer } = came);
          if (!reading.signal.aborted && answer.ok) {
            settle(came.args);
          }
        }
        if (!reading.signal.aborted && hasCome(answer)) {
          answered.set(name, nth);
        }
        failed = answer.ok ? undefined : whyOf(answer, app);
        const { is, isWaiting } = states.get(name) ?? NONE;
        if (
          failed !== undefined &&
          (is === undefined || isWaiting === true) &&
          !reading.signal.aborted
        ) {
          put(name, { failed, isWaiting: false });
        }
        if (answer.ok && typeof answer.data === "object" && answer.data !== null) {
          accounts.set(answer.data, accountHintOf(answer.headers));
        }
        return answer;
      },
      draw: (is) => {
        hasDrawn = true;
        put(name, {
          is,
          account: accounts.get(is as object),
          more: !isMissing(at(is, "/next_cursor")),
          set: JSON.stringify({ ...own, cursor: undefined }),
          place: plain(own["cursor"] ?? ""),
          cameAt: Date.now(),
          isWaiting: false,
          failed: undefined,
          asOf: undefined,
        });
      },
      clear: () => {
        states.delete(name);
        changed();
      },
      onState: ({ is, since }) => {
        const { cameAt } = states.get(name) ?? NONE;
        put(name, {
          failed: is === "current" ? undefined : (failed ?? WORDS.unreachable),
          // What stands there can be of another search, and `since` is of this one.
          asOf: is === "current" ? undefined : hasDrawn ? since : cameAt,
        });
      },
    });
    return { sends: JSON.stringify(args), shown, pages: last.depths[name] ?? 1 };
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
  const now = async (names: readonly string[] = [...going.keys()]): Promise<boolean> => {
    const own = names.filter((name) => going.has(name));
    const before = new Map(begun);
    await Promise.all(own.flatMap((name) => going.get(name)?.shown.now() ?? []));
    // One that was under way already says what was so before.
    return own.every((name) => (answered.get(name) ?? 0) > (before.get(name) ?? 0));
  };
  return {
    go: (path, terms, depths = {}) => {
      if (JSON.stringify(path) !== about) {
        about = JSON.stringify(path);
        stop();
        states.clear();
      }
      last = { path, terms, depths };
      begin();
    },
    depths: () => Object.fromEntries([...going].map(([name, { pages }]) => [name, pages])),
    state: (name) => states.get(name) ?? NONE,
    data,
    now,
    more: async (name) => {
      const one = going.get(name);
      if (one === undefined) {
        return;
      }
      one.pages += 1;
      const { failed, asOf } = states.get(name) ?? NONE;
      const { ok } = await one.shown.now();
      if (!ok && going.get(name) === one) {
        one.pages -= 1;
        const { failed: why = WORDS.unreachable } = states.get(name) ?? NONE;
        // The rows that stand there are as right as before.
        put(name, { failed, asOf });
        throw new Error(why);
      }
    },
  };
}

/** Whether a page of rows does not go on where `first` ended: its place is
 *  gone, or it is of another version of the list. */
const isOfAnother = (first: Good | undefined, next: Answer): boolean =>
  next.ok
    ? first !== undefined && versionOf(first) !== versionOf(next)
    : "code" in next && next.code === "cursor_invalid";
const versionOf = ({ headers }: Good): string | null => headers.get("List-Version");

/** Whether the server has said what is so, and be it that there is nothing any
 *  more. That it cannot say it just now is no such answer. */
const hasCome = ({ ok, status }: Answer): boolean =>
  ok || (status >= 400 && status < 500 && status !== 429);

/** The reads whose answers `read` takes something from. */
const needs = ({ args }: Read): readonly string[] =>
  args.flatMap(({ value }) => (value.from === "field" && value.of !== undefined ? [value.of] : []));

/** The field that holds the rows of the read `name`. */
const rowsOf = ({ pieces }: Pick<PagePlan, "pieces">, name: string): string => {
  const list = Object.values(pieces).find((piece) => piece.piece === "list" && piece.data === name);
  return list?.piece === "list" ? list.rows : "/items";
};
