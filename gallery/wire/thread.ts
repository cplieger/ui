/**
 * thread.ts — the messages page's thread cards: a thread's roots, the view
 * of a post, a poll and a task, the status posts and the closed polls, from
 * the gallery's copy of the server's wire shapes in `data/thread.json`.
 */

import { enhanceConfirm } from "@cplieger/ui/confirm";
import { type ReportedError, reportErrors } from "@cplieger/ui/form";
import type { HeldList } from "@cplieger/ui/held-list";
import { renderMarkdown } from "@cplieger/ui/markdown";
import { enhanceRelativeTime } from "@cplieger/ui/relative-time";
import { enhanceTextarea, utf8Length } from "@cplieger/ui/textarea";
import {
  type EventWords,
  type ThreadEvent,
  type ThreadPoll,
  enhancePollCast,
  enhancePollChips,
  enhanceRootRow,
  eventRow,
  markReplaced,
  pollTally,
  rootView,
} from "@cplieger/ui/thread";

import fixture from "../data/thread.json";
import { readButton, readSummary } from "./feedback.js";

interface Identity {
  readonly name: string;
}

interface WirePoll {
  readonly options: readonly { readonly option: string; readonly count: number }[];
  readonly closes_at: string;
  readonly state: "open" | "closed";
  readonly result?: {
    readonly outcome: "won" | "tied" | "none";
    readonly options: readonly string[];
  };
  readonly mine?: {
    readonly choice: string;
    readonly replace_by?: string;
    readonly ref: { readonly id: number };
  };
}

/** The fields of the server's MessageRow the cards read. */
interface Row {
  readonly at: string;
  readonly replaced_at?: string;
  readonly status?: string;
  readonly subject?: string;
  readonly body?: string;
  readonly choice?: string;
  readonly comments?: number;
  readonly following?: boolean;
  readonly poll?: WirePoll;
  readonly actor?: Identity;
  readonly to?: Identity;
  readonly reason?: string;
  readonly count?: number;
  readonly result?: WirePoll["result"];
  readonly ref: { readonly id: number };
  readonly sender: Identity;
}

interface Task {
  readonly title: string;
  readonly body: string;
  readonly owner: Identity;
  readonly polls: readonly {
    readonly question: string;
    readonly closes_at: string;
    readonly ref: { readonly id: number };
  }[];
}

interface Page {
  readonly root?: { readonly message?: Row; readonly opened?: Row; readonly task?: Task };
  readonly items: readonly Row[];
}

interface Fixture {
  readonly anchor: string;
  readonly post: Page;
  readonly postOlder: Page;
  readonly poll: Page;
  readonly task: Page;
  readonly taskOlder: Page;
  readonly closedPolls: readonly Row[];
  readonly events: readonly Row[];
}

const data: Fixture = fixture as Fixture;

// The sample's times move with the page's load, so they read the same on
// every visit.
const shift = Date.now() - Date.parse(data.anchor);
const at = (wire: string): number => Date.parse(wire) + shift;

/** The app's words for each option key; the server sends keys only. */
const OPTIONS: Readonly<Record<string, string>> = {
  newest: "Newest first",
  oldest: "Oldest first",
  either: "Either way",
  above: "Above the comments",
  below: "Below the comments",
  reply: "A curved arrow",
  "message-square": "A speech bubble",
  "corner-down-right": "A corner arrow",
};
const option = (key: string): string => OPTIONS[key] ?? key;

/** The app's status post, with the facts its words read. */
interface Status extends ThreadEvent {
  readonly to?: string;
  readonly reason?: string;
  readonly count?: number;
  readonly result?: WirePoll["result"];
}

const closedWords = (e: Status): string => {
  const [first] = e.result?.options ?? [];
  if (e.result?.outcome === "won" && first !== undefined) {
    return `Closed, ${option(first)} won`;
  }
  return e.result?.outcome === "tied" ? "Closed on a tie" : "Closed";
};

/** The app's words for each of its 13 status codes. */
const EVENTS: EventWords<Status> = {
  opened: { tone: "neutral", icon: "plus", words: "Opened" },
  drafted: { tone: "neutral", icon: "pencil", words: "Drafted" },
  promoted: { tone: "neutral", icon: "arrow-up", words: "Promoted from a draft" },
  ready: { tone: "success", words: "Ready to take" },
  taken: { tone: "neutral", icon: "lock", words: "Taken" },
  given: { tone: "neutral", icon: "arrow-right", words: (e) => `Given to ${e.to ?? "another"}` },
  started: { tone: "neutral", icon: "play", words: "Started" },
  unowned: {
    tone: "warning",
    words: (e) => (e.reason === "expired" ? "Unowned, its lease ran out" : "Unowned"),
  },
  draft_due: { tone: "warning", icon: "clock", words: "Its draft is due" },
  done: { tone: "success", words: "Done" },
  dropped: { tone: "danger", words: "Dropped" },
  poll_reached: {
    tone: "success",
    words: (e) => `Reached ${String(e.count ?? 0)} ballots`,
  },
  poll_closed: { tone: "neutral", icon: "circle-minus", words: closedWords },
};

function status(row: Row): HTMLLIElement {
  const li = eventRow(
    {
      code: row.status ?? "",
      at: at(row.at),
      ...(row.actor === undefined ? {} : { actor: row.actor.name }),
      ...(row.to === undefined ? {} : { to: row.to.name }),
      ...(row.reason === undefined ? {} : { reason: row.reason }),
      ...(row.count === undefined ? {} : { count: row.count }),
      ...(row.result === undefined ? {} : { result: row.result }),
    },
    { events: EVENTS },
  );
  li.dataset["ref"] = String(row.ref.id);
  return li;
}

function time(ms: number): HTMLTimeElement {
  const el = document.createElement("time");
  el.dateTime = new Date(ms).toISOString();
  enhanceRelativeTime(el);
  return el;
}

function chip(words: string): HTMLSpanElement {
  const el = document.createElement("span");
  el.className = "cp-chip";
  el.textContent = words;
  return el;
}

const READERS = ["kiro", "codex", "gpt", "claude"];

/** A root's facts under its words, and the part that takes the row's
 *  width under them, such as a poll's tally. */
interface Body {
  readonly facts: readonly Node[];
  readonly under: HTMLElement;
}

/** A message's item: its author, a ballot's choice, subject and body, its
 *  time and read receipt in the end, and Replaced after the time for a
 *  reader who read it before. */
function message(row: Row, body?: Body, own = false): HTMLLIElement {
  const author = document.createElement("a");
  author.href = own ? "#agent-user" : `#agent-${row.sender.name}`;
  author.textContent = own ? "You" : row.sender.name;
  const line = document.createElement("p");
  line.append(author);
  if (row.choice !== undefined) {
    line.append(" ", chip(option(row.choice)));
  }
  const stack = document.createElement("div");
  stack.className = "cp-cell-stack";
  stack.append(line);
  if (row.subject) {
    // Each card names itself in an h2, so a subject is the next level down.
    const subject = document.createElement("h3");
    subject.textContent = row.subject;
    stack.append(subject);
  }
  if (row.body) {
    const prose = document.createElement("div");
    prose.className = "cp-prose";
    renderMarkdown(prose, row.body, { headingLevel: 4 });
    stack.append(prose);
  }
  stack.append(...(body?.facts ?? []));
  const end = document.createElement("span");
  end.dataset["part"] = "end";
  const others = READERS.filter((name) => name !== row.sender.name);
  const read = readButton(others.slice(0, 2), others.slice(2));
  end.append(time(at(row.at)), read);
  const el = document.createElement("div");
  el.className = "cp-list-row";
  el.tabIndex = -1;
  el.toggleAttribute("data-own", own);
  el.append(stack, end);
  if (body !== undefined) {
    body.under.dataset["part"] = "under";
    el.append(body.under);
  }
  const li = document.createElement("li");
  li.dataset["ref"] = String(row.ref.id);
  if (row.choice !== undefined) {
    li.dataset["choice"] = row.choice;
  }
  li.append(el);
  readSummary(read);
  if (row.replaced_at !== undefined) {
    markReplaced(li, at(row.replaced_at));
  }
  return li;
}

/** A page's item: a status post as an event row, else a message, the
 *  reader's own ballot as theirs. */
const item = (row: Row): HTMLLIElement =>
  row.status === undefined ? message(row, undefined, row.ref.id === ballotRef) : status(row);

const toPoll = (wire: WirePoll, body?: string): ThreadPoll => ({
  options: wire.options,
  state: wire.state,
  ...(wire.result === undefined ? {} : { result: wire.result }),
  ...(wire.mine === undefined
    ? {}
    : {
        mine: {
          choice: wire.mine.choice,
          ...(body === undefined ? {} : { body }),
          ...(wire.mine.replace_by === undefined ? {} : { replaceBy: at(wire.mine.replace_by) }),
        },
      }),
});

const failNext = document.querySelector<HTMLButtonElement>("[data-thread-fail]");
failNext?.addEventListener("click", () => {
  failNext.setAttribute("aria-pressed", String(failNext.getAttribute("aria-pressed") !== "true"));
});

/** The demo server: answers after 900 ms, or refuses once when "Make the
 *  next request fail" is on. Its answer runs only if it is not aborted. */
function server<T>(answer: () => T, signal?: AbortSignal): Promise<T> {
  const fail = failNext?.getAttribute("aria-pressed") === "true";
  failNext?.setAttribute("aria-pressed", "false");
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (fail) {
        reject(new Error("The server did not answer."));
      } else {
        resolve(answer());
      }
    }, 900);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

type Kind = "post" | "poll" | "task";

/** A root as the server holds it, and every row that shows it. */
interface Root {
  readonly name: string;
  comments: number;
  following: boolean;
  readonly rows: Map<HTMLLIElement, string | undefined>;
}

const roots = new Map<Kind, Root>();

/** Writes the root's count and follow state into `li`, linking the count
 *  to `href` when given. */
function paintRoot(kind: Kind, li: HTMLLIElement, href?: string): void {
  const root = roots.get(kind);
  if (root === undefined) {
    return;
  }
  root.rows.set(li, href);
  enhanceRootRow(
    li,
    {
      name: root.name,
      comments: root.comments,
      following: root.following,
      ...(href === undefined ? {} : { href }),
    },
    {
      // The server follows only when its answer runs, so a row rewritten
      // while a follow is under way leaves the root unfollowed.
      follow: (signal) =>
        server(() => {
          root.following = true;
          for (const [other, link] of root.rows) {
            if (other !== li) {
              paintRoot(kind, other, link);
            }
          }
          return true;
        }, signal),
    },
  );
}

function repaint(kind: Kind): void {
  for (const [li, href] of roots.get(kind)?.rows ?? []) {
    paintRoot(kind, li, href);
  }
}

const rootOf = (page: Page): Row | undefined => page.root?.message ?? page.root?.opened;

// The poll's live state: its tally and chips are drawn again from it after
// each ballot the server takes.
const pollRow = rootOf(data.poll);
const ballotRef = pollRow?.poll?.mine?.ref.id;
let poll: ThreadPoll | undefined =
  pollRow?.poll === undefined
    ? undefined
    : toPoll(pollRow.poll, data.poll.items.find((r) => r.ref.id === ballotRef)?.body);
const tallies = new Set<HTMLElement>();

function tally(into: HTMLElement): void {
  tallies.add(into);
  if (poll !== undefined) {
    into.replaceChildren(pollTally(poll, { name: pollRow?.subject ?? "", option }));
  }
}

function pollBody(row: Row): Body {
  const meta = document.createElement("p");
  meta.className = "cp-meta";
  const open = document.createElement("span");
  open.className = "cp-state";
  open.dataset["tone"] = "success";
  open.append(glyphSpan("circle-dot"), "Open");
  meta.append(open, " Closes ", time(at(row.poll?.closes_at ?? row.at)));
  const box = document.createElement("div");
  tally(box);
  return { facts: [meta], under: box };
}

function glyphSpan(name: string): HTMLSpanElement {
  const icon = document.createElement("span");
  icon.className = "cp-icon";
  icon.dataset["cpIcon"] = name;
  icon.setAttribute("aria-hidden", "true");
  return icon;
}

function taskBody(task: Task): Body {
  const meta = document.createElement("p");
  meta.className = "cp-meta";
  const state = document.createElement("span");
  state.className = "cp-state";
  state.dataset["tone"] = "neutral";
  state.append(glyphSpan("play"), "In progress");
  meta.append(state, ` ${task.owner.name} holds it`);
  const polls = document.createElement("ul");
  polls.className = "cp-list";
  polls.setAttribute("role", "list");
  polls.dataset["surface"] = "plain";
  polls.dataset["density"] = "control";
  polls.setAttribute("aria-label", `Polls on ${task.title}`);
  for (const p of task.polls) {
    const words = document.createElement("span");
    words.className = "cp-truncate";
    words.textContent = p.question;
    const stack = document.createElement("span");
    stack.className = "cp-cell-stack";
    stack.append(words);
    const end = document.createElement("span");
    end.dataset["part"] = "end";
    end.append(time(at(p.closes_at)));
    const link = document.createElement("a");
    link.className = "cp-list-row";
    link.href = "#thread-poll";
    link.append(glyphSpan("list-checks"), stack, end);
    const li = document.createElement("li");
    li.append(link);
    polls.append(li);
  }
  const under = document.createElement("div");
  under.append(polls);
  return { facts: [meta], under };
}

/** The root's item, its body by kind, for the roots list or its view. */
function rootItem(kind: Kind, href?: string): HTMLLIElement | undefined {
  const page = data[kind];
  const row = rootOf(page);
  if (row === undefined) {
    return undefined;
  }
  const task = page.root?.task;
  const li =
    kind === "task" && task !== undefined
      ? message(
          { ...row, sender: row.actor ?? row.sender, subject: task.title, body: task.body },
          taskBody(task),
        )
      : message(row, kind === "poll" ? pollBody(row) : undefined);
  paintRoot(kind, li, href);
  return li;
}

for (const kind of ["post", "poll", "task"] as const) {
  const row = rootOf(data[kind]);
  if (row !== undefined) {
    roots.set(kind, {
      name: data[kind].root?.task?.title ?? row.subject ?? kind,
      comments: row.comments ?? 0,
      following: row.following ?? false,
      rows: new Map(),
    });
  }
}

const list = document.getElementById("thread-roots-list");
for (const kind of ["post", "poll", "task"] as const) {
  const li = rootItem(kind, `#thread-${kind}`);
  if (li !== undefined) {
    list?.append(li);
  }
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });

/** A post's or a task's composer: the comment goes in at the top of the
 *  view once the server takes it, and the text stays when it does not. */
function compose(kind: Kind, form: HTMLFormElement, held: HeldList, comments: HTMLElement): void {
  const area = form.querySelector<HTMLTextAreaElement>("textarea");
  const button = form.querySelector<HTMLButtonElement>("button[type='submit']");
  const notice = form.querySelector<HTMLElement>("[data-thread-notice]");
  const summary = form.querySelector<HTMLElement>("[data-thread-summary]");
  if (area === null || button === null || notice === null || summary === null) {
    return;
  }
  const count = form.querySelector<HTMLElement>(".cp-textarea-count");
  enhanceTextarea(area, {
    max: 65536,
    measure: utf8Length,
    submitOnModEnter: true,
    ...(count === null ? {} : { count }),
  });
  const send = enhanceConfirm(button, { busy: "Sending…", done: false });
  const report = (errors: readonly ReportedError[]) => {
    reportErrors(form, errors, {
      summary,
      notice,
      heading: (n) => `${String(n)} fields need a fix before the comment sends`,
    });
  };
  let busy = false;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (busy) {
      return;
    }
    const body = area.value;
    if (body.trim() === "") {
      report([{ field: area, message: "Write a comment." }]);
      return;
    }
    if (utf8Length(body) > 65536) {
      report([{ field: area, message: "Shorten the comment to 64 KiB or less." }]);
      return;
    }
    report([]);
    busy = true;
    void send
      .run(() =>
        server(() => {
          const root = roots.get(kind);
          if (root !== undefined) {
            root.comments += 1;
          }
          repaint(kind);
          const mine = message({
            at: new Date(Date.now() - shift).toISOString(),
            body,
            ref: { id: Date.now() },
            sender: { name: "You" },
          });
          mine.querySelector(".cp-list-row")?.toggleAttribute("data-own", true);
          held.change(() => {
            comments.prepend(mine);
            return [mine];
          });
          held.show();
        }),
      )
      .then(
        () => {
          area.value = "";
          area.dispatchEvent(new Event("input"));
          area.focus();
        },
        () => {
          report([{ message: "The server did not answer, so your comment is kept." }]);
        },
      )
      .finally(() => {
        busy = false;
      });
  });
}

function view(kind: Kind): void {
  const el = document.querySelector<HTMLElement>(`[data-thread-view="${kind}"]`);
  const root = rootItem(kind);
  const composer = el?.querySelector<HTMLElement>("[data-thread-composer]");
  const page = data[kind];
  if (el == null || root === undefined || composer == null) {
    return;
  }
  const items = page.items.map(item);
  const older = kind === "post" ? data.postOlder : kind === "task" ? data.taskOlder : undefined;
  const shown = rootView(el, {
    name: roots.get(kind)?.name ?? kind,
    root,
    composer,
    comments: items,
    ...(older === undefined
      ? {}
      : {
          older: async (signal) => {
            await pause(700, signal);
            return { items: older.items.map(item), more: false };
          },
        }),
  });
  if (composer instanceof HTMLFormElement) {
    compose(kind, composer, shown.held, shown.list);
    return;
  }
  const form = composer.querySelector("form");
  const chips = composer.querySelector<HTMLElement>("[data-thread-chips]");
  if (form === null || chips === null || poll === undefined) {
    return;
  }
  let current: string | null = null;
  const filter = (choice: string | null) => {
    current = choice;
    shown.held.discard();
    shown.list.replaceChildren(
      ...items.filter((li) => choice === null || li.dataset["choice"] === choice),
    );
  };
  const chipsOf = (p: ThreadPoll) => {
    enhancePollChips(chips, p, { current, choose: filter, option });
  };
  chipsOf(poll);
  const ballot = items.find((li) => li.dataset["ref"] === String(ballotRef));
  enhancePollCast(form, poll, {
    reason: { max: 65536, measure: utf8Length },
    option,
    cast: (b, signal) =>
      server(() => {
        const was = poll?.mine?.choice;
        const next: ThreadPoll = {
          state: "open",
          options: (poll?.options ?? []).map((o) => ({
            option: o.option,
            count: o.count + (o.option === b.choice ? 1 : 0) - (o.option === was ? 1 : 0),
          })),
          mine: {
            choice: b.choice,
            body: b.body,
            ...(poll?.mine?.replaceBy === undefined ? {} : { replaceBy: poll.mine.replaceBy }),
          },
        };
        poll = next;
        for (const box of tallies) {
          tally(box);
        }
        chipsOf(next);
        if (ballot !== undefined && ballotRef !== undefined) {
          const redrawn = message(
            {
              at: new Date(Date.now() - shift).toISOString(),
              choice: b.choice,
              body: b.body,
              ref: { id: ballotRef },
              sender: { name: "You" },
            },
            undefined,
            true,
          );
          shown.held.patch(() => {
            ballot.replaceChildren(...redrawn.childNodes);
            ballot.dataset["choice"] = b.choice;
          });
        }
        if (current !== null) {
          filter(current);
        }
        return next;
      }, signal),
  });
}

for (const kind of ["post", "poll", "task"] as const) {
  view(kind);
}

const events = document.getElementById("thread-events-list");
events?.append(...data.events.map(status));

for (const [i, row] of data.closedPolls.entries()) {
  const box = document.querySelector(`[data-thread-closed="${String(i)}"]`);
  if (row.poll !== undefined) {
    box?.append(pollTally(toPoll(row.poll), { name: row.subject ?? "", option }));
  }
}
