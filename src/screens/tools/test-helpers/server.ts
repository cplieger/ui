/**
 * server.ts — a server that answers what a test wrote down, and an app around it.
 * @module
 */

import type { Answer, Call, Send } from "../../../core/call/call.js";
import type { News, Note, Question, ToolsOptions } from "../state.js";
import type { Inventory, Job, Jobs, ListInfo, SearchAnswer, ToolInfo } from "../wire.js";

type Loose<T> = { -readonly [K in keyof T]: T[K] };

export function tool(name: string, more: Partial<ToolInfo> = {}): ToolInfo {
  return { name, source: `npm:${name}`, installed: true, installing: false, ...more };
}

export function job(id: string, state: string, more: Partial<Job> = {}): Job {
  return { id, kind: "install", state, names: ["jq"], ...more };
}

export function refused(status: number, code: string, more: object = {}): Answer {
  return { status, body: { code, message: `${code}, said the server`, ...more } };
}

/** `stream` gives the app the server's news. */
export function bench(tools: ToolInfo[] = [], stream = true) {
  const asked: string[] = [];
  const bodies: unknown[] = [];
  const questions: Question[] = [];
  const notes: Note[] = [];
  const once = new Map<string, (() => Answer | Promise<Answer>)[]>();
  const end = new AbortController();
  let hear: ((news: News) => void) | undefined;
  const state = {
    inventory: { tools, system: [], own: [], apt_packages: [] } as Loose<Inventory>,
    jobs: { waiting: [], recent: [] } as Loose<Jobs>,
    catalog: {
      source: "refreshed",
      url: "https://example.com",
      entries: 700,
      scheduled: true,
      refs: {},
    } as Loose<ListInfo>,
    days: 0,
    found: { results: [], apt_available: true, truncated: false } as Loose<SearchAnswer>,
    yes: true,
  };
  const standing = (call: Call): Answer => {
    const path = call.path.split("?")[0] ?? "";
    if (call.method === "GET") {
      const body = {
        "": state.inventory,
        "/jobs": state.jobs,
        "/catalog": state.catalog,
        "/settings": { min_release_age_days: state.days },
        "/search": state.found,
      }[path];
      return { status: 200, body: structuredClone(body) };
    }
    if (call.path === "/settings") {
      state.days = (call.body as { min_release_age_days: number }).min_release_age_days;
      return { status: 200, body: { min_release_age_days: state.days } };
    }
    return { status: 202, body: { job: null } };
  };
  const send: Send = async (call) => {
    const line = `${call.method} ${call.path}`;
    asked.push(line);
    if (call.body !== undefined) {
      bodies.push(call.body);
    }
    const planned = once.get(line)?.shift();
    return planned === undefined ? standing(call) : planned();
  };
  const options: ToolsOptions = {
    app: "testapp",
    send,
    confirm: (question) => {
      questions.push(question);
      return Promise.resolve(state.yes);
    },
    notify: (note) => {
      notes.push(note);
    },
    signal: end.signal,
    ...(stream && {
      on: (listener: (news: News) => void) => {
        hear = listener;
      },
    }),
  };
  return {
    asked,
    bodies,
    questions,
    notes,
    state,
    options,
    end,
    /** What the calls were since the last look. */
    since: (): string[] => asked.splice(0),
    news: (news: News): void => hear?.(news),
    /** Answers the next call of this line so, once for each time it is said. */
    next: (line: string, answer: () => Answer | Promise<Answer>): void => {
      once.set(line, [...(once.get(line) ?? []), answer]);
    },
  };
}

/** An answer that comes when the test says so. */
export function late() {
  let give: (answer: Answer) => void = () => undefined;
  const answer = new Promise<Answer>((resolve) => {
    give = resolve;
  });
  return { answer: () => answer, give };
}

/** Lets every answer that is under way arrive. */
export async function arrive(): Promise<void> {
  for (let i = 0; i < 50; i++) {
    await Promise.resolve();
  }
}
