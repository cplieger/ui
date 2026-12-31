/**
 * state.ts — the tools of one server, kept current: what a page says of them
 * and what can be done, as data. It lives longer than the page.
 * @module
 * @internal
 */

import { safely } from "../../core/safely/safely.js";
import { ask } from "../../overlays/ask/ask.js";
import { calls } from "./calls.js";
import { passively, type Send } from "../../core/call/call.js";
import type { Change, Outcome, Refusal } from "./calls.js";
import { isLive, jobBook } from "./jobs.js";
import { kindOf, rowsOf } from "./rows.js";
import type { Act, Group, Row } from "./rows.js";
import { search } from "./search.js";
import type { Search } from "./search.js";
import {
  accountHelps,
  failure,
  heading,
  headline,
  limitText,
  listed,
  listFacts,
  moment,
  refusalText,
} from "./words.js";
import type { Inventory, Job, Limit, ListInfo, ToolInfo } from "./wire.js";

/** How often a page with no event stream reads again, while a job is under way and otherwise. */
const BUSY_MS = 2_000;
const IDLE_MS = 30_000;

/** What the server says by itself. */
export type News =
  | { readonly kind: "job"; readonly job: Job }
  | { readonly kind: "output"; readonly id: string; readonly lines: readonly string[] }
  /** Something about the tools or the jobs is another, and nobody says what. */
  | { readonly kind: "moved" }
  /** The stream is there again, so news may have been missed. */
  | { readonly kind: "connected" };

/** A question a person answers with yes or no. */
export interface Question {
  readonly title: string;
  readonly text?: string;
  readonly yes: string;
  /** What a yes does takes something away. */
  readonly danger: boolean;
}

/** Something a person should know, with what helps. */
export interface Note {
  readonly text: string;
  readonly act?: { readonly label: string; readonly run: () => void };
}

/** What the app gives. */
export interface ToolsOptions {
  /** The app's own name, as its texts say it. */
  readonly app: string;
  readonly send: Send;
  /**
   * Passes on the server's news until `signal` ends, `connected` each time the stream opens.
   * Without it the tools are read again and again while somebody looks at them.
   */
  readonly on?: (hear: (news: News) => void, signal: AbortSignal) => void;
  /** Asks the person. Default: ui's own question, `ask`. */
  readonly confirm?: (question: Question) => Promise<boolean>;
  readonly notify: (note: Note) => void;
  /** Opens the place where a person connects a GitHub account. */
  readonly connectGitHub?: () => void;
  /** Ends everything, for example with the sign-in. Jobs on the server go on. */
  readonly signal: AbortSignal;
}

/** A button above the rows. While its own job runs, `stop` takes its place. */
export interface BarAct extends Act {
  readonly stop?: Act;
}

/** The job that runs, or else ran last. */
export interface Work {
  readonly id: string;
  readonly headline: string;
  readonly lines: readonly string[];
  readonly live: boolean;
  readonly failed: boolean;
  /** Stops it. The two buttons above the rows stop their own jobs. */
  readonly stop?: Act;
}

/** What stands above the rows. */
export interface Bar {
  readonly update: BarAct;
  readonly refresh: BarAct;
  readonly work?: Work;
  /** What is known of the public list, a few words each, such as `702 tools`. */
  readonly list?: readonly string[];
}

/** What came of saving a setting. `now` is what the server has, when somebody else saved another. */
export type Saved =
  { readonly saved: true } | { readonly saved: false; readonly why: string; readonly now?: number };

/** The tools of the server, kept current. */
export interface Tools {
  /**
   * Calls `changed` now and after each change until `signal` ends, and keeps the tools current
   * meanwhile. So one function draws the page.
   */
  watch(changed: () => void, signal: AbortSignal): void;
  /** `undefined` until the first reading. With `servers`, the language servers alone. */
  rows(servers?: boolean): readonly Row[] | undefined;
  /** What stands above the rows of a group. */
  heading(group: Group): string;
  /** What stands there when there is no row. */
  empty(servers?: boolean): string;
  bar(): Bar;
  /** Why the tools could not be read, or `undefined`. */
  failed(): string | undefined;
  search(changed: () => void, signal: AbortSignal): Search;
  /** How many days a new version waits, `undefined` until it was read. */
  days(): number | undefined;
  saveDays(days: number): Promise<Saved>;
  /** Installs a tool from anywhere in the app and waits for the end of its job. */
  ensure(name: string, lines?: (all: readonly string[]) => void): Promise<Ensured>;
  /** Hears each reading, `undefined` for one that failed. */
  onInventory(hear: (inventory: Inventory | undefined) => void, signal: AbortSignal): void;
  /** Reads again now. */
  refresh(): Promise<void>;
}

/** Whether a tool is there now, or why not. */
export type Ensured = { readonly ok: true } | { readonly ok: false; readonly why: string };

/** Begins to keep the tools of one server, for as long as `signal` lasts. */
export function tools(options: ToolsOptions): Tools {
  const { app, notify, signal } = options;
  const confirm =
    options.confirm ??
    (({ title, text, yes, danger }: Question): Promise<boolean> =>
      ask(text ?? title, {
        ...(text !== undefined && { title }),
        ...(danger && { tone: "danger" }),
        confirmLabel: yes,
        signal,
      }));
  const call = calls(options.send, signal);
  const look = calls(passively(options.send), signal);
  /** What the reading under way is sent with. */
  let by = look;
  const over = (): boolean => signal.aborted;
  const watchers = new Set<() => void>();
  const hearers = new Set<(inventory: Inventory | undefined) => void>();
  const waits = new Set<() => void>();
  let inventory: Inventory | undefined;
  let list: ListInfo | undefined;
  let days: number | undefined;
  let failed: string | undefined;
  /** Set when the server says that it has no tools: asking again by itself is no use. */
  let off = false;
  let failures = 0;
  let listOld = true;
  let jobsOld = true;
  /** How often the stream opened. */
  let streams = 0;
  /** The news say only that something moved, so the output is read each time. */
  let isTold = false;
  let stopping = "";
  /** How often saving the days began or ended: a reading that overlaps one is not to be trusted. */
  let saves = 0;
  let reading: Promise<void> | undefined;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const newBook = (): ReturnType<typeof jobBook> =>
    jobBook((job, known) => {
      listOld ||= job.kind === "catalog-refresh";
      if (known && job.state === "failed" && job.rate_limit !== undefined) {
        noteLimit(job.rate_limit);
      }
    });
  let book = newBook();
  const changed = (): void => {
    for (const listener of [...waits, ...watchers]) {
      safely(listener, () => undefined);
    }
  };

  // --- reading ---

  const readJobs = async (): Promise<boolean> => {
    jobsOld = false;
    for (;;) {
      // With a stream the output is here already, unless a part of it was missed.
      const isRead = options.on === undefined || isTold || book.gaps();
      const output = isRead ? (book.shown()?.job.id ?? "") : "";
      const began = book.begin();
      const stream = streams;
      const got = await by.jobs(output);
      if (over() || got.kind !== "done") {
        return false;
      }
      if (stream !== streams) {
        // The answer is older than the news that were missed. The next reading asks again.
        return true;
      }
      book.settle(got.value, began, output);
      if (!book.gaps()) {
        return true;
      }
    }
  };
  const readList = async (): Promise<boolean> => {
    listOld = false;
    const before = saves;
    const [about, chosen] = await Promise.all([by.catalog(), by.days()]);
    if (about.kind === "done") {
      list = about.value;
    }
    if (chosen.kind === "done" && saves === before) {
      days = chosen.value;
    }
    const read = about.kind === "done" && chosen.kind === "done";
    listOld ||= !read;
    return read;
  };
  const once = async (): Promise<void> => {
    // The jobs first: a row that is read after its job ended says what came of it.
    const jobsRead = !(jobsOld || book.gaps()) || (await readJobs());
    const listRead = !listOld || (await readList());
    const got = await by.inventory();
    if (over()) {
      return;
    }
    if (got.kind === "done") {
      inventory = got.value;
      failed = undefined;
      off = false;
    } else {
      const refused = got.kind === "refused" ? got.refusal : undefined;
      off = refused?.code === "tools_unavailable";
      failed = off ? `Tools are off: ${refused?.message ?? ""}` : "The tools could not be read.";
    }
    failures = got.kind === "done" && jobsRead && listRead ? 0 : failures + 1;
    jobsOld ||= !jobsRead;
    for (const listener of hearers) {
      safely(
        () => {
          listener(got.kind === "done" ? got.value : undefined);
        },
        () => undefined,
      );
    }
    changed();
  };
  /** A person has asked for the reading that comes. */
  let isWanted = false;
  /** Reads until a reading began after this call. Two never run side by side. */
  const read = (isAsked = true): Promise<void> => {
    again = true;
    isWanted ||= isAsked;
    clearTimeout(timer);
    reading ??= (async () => {
      try {
        while (again && !over()) {
          by = isWanted ? call : look;
          again = isWanted = false;
          await once();
        }
      } finally {
        reading = undefined;
        plan();
      }
    })();
    return reading;
  };
  const plan = (): void => {
    clearTimeout(timer);
    // Who only listens is told of the news. A failed reading is repeated for them too.
    const wanted = watchers.size + waits.size + (failures > 0 ? hearers.size : 0);
    if (over() || off || wanted === 0) {
      return;
    }
    if (failures === 0 && options.on !== undefined) {
      return;
    }
    const pause =
      failures > 0 ? Math.min(IDLE_MS, 1_000 * 2 ** failures) : book.live() ? BUSY_MS : IDLE_MS;
    timer = setTimeout(() => {
      jobsOld = true;
      void read(false);
    }, pause);
  };
  const refresh = (): Promise<void> => {
    jobsOld = true;
    listOld = true;
    return read();
  };

  // --- news ---

  const hear = (news: News): void => {
    if (over()) {
      return;
    }
    switch (news.kind) {
      case "job":
        if (!book.take(news.job)) {
          return;
        }
        break;
      case "output":
        book.add(news.id, news.lines);
        changed();
        return;
      case "moved":
        isTold = true;
        jobsOld = true;
        break;
      case "connected":
        streams++;
        book.lost();
        jobsOld = true;
        listOld = true;
        break;
    }
    if (watchers.size + waits.size + hearers.size > 0) {
      void read(false);
    }
  };
  // First of all, so that a small install which ends before the answer that names it is heard.
  options.on?.(hear, signal);
  signal.addEventListener("abort", () => {
    clearTimeout(timer);
    inventory = undefined;
    list = undefined;
    days = undefined;
    book = newBook();
    changed();
    watchers.clear();
    hearers.clear();
  });

  // --- doing ---

  const noteLimit = (limit: Limit): void => {
    const run = options.connectGitHub;
    notify({
      text: limitText(limit),
      ...(run !== undefined &&
        limit.family !== "gitlab" &&
        accountHelps(limit) && { act: { label: "Connect GitHub", run } }),
    });
  };
  const refuse = (what: string, refusal: Refusal): void => {
    if (refusal.limit !== undefined) {
      noteLimit(refusal.limit);
    } else {
      notify({ text: `${what}: ${refusalText(refusal, app)}` });
    }
  };
  /** Takes the job of an answer, reads again, and says what a person has to know. */
  const settled = async (what: string, got: Outcome<Job | undefined>): Promise<void> => {
    if (over()) {
      return;
    }
    if (got.kind === "done" && got.value !== undefined) {
      book.take(got.value);
    }
    jobsOld = true;
    await read();
    if (over()) {
      return;
    }
    if (got.kind === "refused") {
      refuse(what, got.refusal);
    } else if (got.kind === "unknown") {
      const now =
        failed === undefined
          ? "The list shows what is true now."
          : "The list could not be read either, so look again in a moment.";
      notify({ text: `${what}: no answer came. ${now}` });
    }
  };
  /** What is being done now. A second press does nothing until the first one is through. */
  const pressed = new Set<string>();
  const press = (key: string, run: () => Promise<void>) => async (): Promise<void> => {
    if (pressed.has(key)) {
      return;
    }
    pressed.add(key);
    changed();
    try {
      await run();
    } finally {
      pressed.delete(key);
      changed();
    }
  };
  const does =
    (what: string, ask: () => Promise<Outcome<Job | undefined>>) => async (): Promise<void> =>
      settled(what, await ask());

  /**
   * Asks about the tools that need this one, and again when the server finds another by then. The
   * server gets the names that were said yes to and never takes one more.
   */
  const withOthers = async (
    what: string,
    known: readonly string[],
    ask: (others: readonly string[]) => Question,
    send: (others: readonly string[]) => Promise<Outcome<Job | undefined>>,
  ): Promise<void> => {
    let others = known;
    for (;;) {
      if (others.length > 0 && !(await confirm(ask(others)))) {
        return;
      }
      const got = await send(others);
      const more = got.kind === "refused" ? got.refusal.dependents : undefined;
      if (more === undefined || over()) {
        return settled(what, got);
      }
      others = more;
    }
  };
  const change = (what: string, name: string, to: Change): (() => Promise<void>) =>
    does(what, () => call.change(name, to));

  const switchOff = (tool: ToolInfo): Promise<void> =>
    withOthers(
      `Switch off ${tool.name}`,
      tool.dependents ?? [],
      (others) => ({
        title: `Switch off ${tool.name}?`,
        text: `${listed(others)} ${others.length === 1 ? "needs" : "need"} it and will be switched off too.`,
        yes: "Switch off",
        danger: true,
      }),
      (force) => call.change(tool.name, { disabled: true, ...(force.length > 0 && { force }) }),
    );
  const remove = async (tool: ToolInfo): Promise<void> => {
    const known = tool.dependents ?? [];
    if (
      known.length === 0 &&
      !(await confirm({ title: `Remove ${tool.name}?`, yes: "Remove", danger: true }))
    ) {
      return;
    }
    await withOthers(
      `Remove ${tool.name}`,
      known,
      (others) => ({
        title: `Remove ${tool.name}?`,
        text: `${listed(others)} ${others.length === 1 ? "needs" : "need"} it and will be removed too.`,
        yes: "Remove all",
        danger: true,
      }),
      async (along) => {
        const got = await call.remove(tool.name, along);
        if (got.kind !== "refused" || got.refusal.code !== "tool_essential") {
          return got;
        }
        const { essential } = got.refusal;
        const message =
          essential === undefined
            ? `${app} needs it. Switch it off to uninstall it and keep its entry.`
            : `${essential} needs it, and ${app} needs ${essential}.`;
        return { kind: "refused", refusal: { ...got.refusal, message } };
      },
    );
  };

  const actsOf = (tool: ToolInfo): Act[] => {
    const { name } = tool;
    const enabled = tool.disabled !== true;
    const use: Act = {
      name: "switch",
      label: "In use",
      on: enabled,
      run: enabled ? () => switchOff(tool) : change(`Switch on ${name}`, name, { disabled: false }),
    };
    if (tool.installing) {
      return [{ ...use, closed: "It is being installed." }];
    }
    const acts: Act[] = [];
    if (enabled && !tool.installed) {
      acts.push({
        name: "install",
        label: (tool.last_error ?? "") === "" ? "Install" : "Retry",
        first: true,
        run: does(`Install ${name}`, () => call.install(name)),
      });
    }
    // An update by name takes the newest version at once, one that still waits too.
    const waiting = tool.waiting_version ?? "";
    const next = waiting !== "" ? waiting : (tool.latest ?? "");
    if (enabled && tool.installed && next !== "") {
      acts.push({
        name: "update",
        label: `Update to ${next}`,
        first: true,
        run: async () => {
          const asks: Question = {
            title: `Update ${name} to ${next} now?`,
            text: `By itself this version waits until ${moment(tool.waiting_until ?? 0)}.`,
            yes: "Update now",
            danger: false,
          };
          if (waiting === "" || (await confirm(asks))) {
            await settled(`Update ${name}`, await call.update([name]));
          }
        },
      });
    }
    acts.push(use);
    if (enabled) {
      const pin = tool.pin !== true;
      acts.push({
        name: "pin",
        label: "Keep this version",
        on: !pin,
        run: change(`Keep the version of ${name}`, name, { pin }),
      });
    }
    const kind = kindOf(tool.source);
    if (kind !== "apt" && kind !== "manual") {
      const prereleases = tool.prereleases !== true;
      acts.push({
        name: "prereleases",
        label: "Take pre-releases",
        note: "Updates take versions that their maker calls unfinished.",
        inside: true,
        on: !prereleases,
        run: change(`Pre-releases of ${name}`, name, { prereleases }),
      });
    }
    if (kind === "npm") {
      const scripts = tool.allow_scripts !== true;
      acts.push({
        name: "scripts",
        label: "Run install scripts",
        note: "Its packages may run commands of their own while they are installed.",
        inside: true,
        on: !scripts,
        run: change(`Install scripts of ${name}`, name, { allow_scripts: scripts }),
      });
    }
    acts.push({
      name: "remove",
      label: "Remove",
      danger: true,
      ...(tool.essential === true && {
        closed: `${app} needs it. Switch it off to uninstall it and keep its entry.`,
      }),
      run: () => remove(tool),
    });
    return acts.map((one) => {
      const key = `${one.name} ${name}`;
      return { ...one, run: press(key, one.run), ...(pressed.has(key) && { busy: true }) };
    });
  };

  // --- above the rows ---

  const stop = (id: string, label = "Cancel"): Act => ({
    name: "stop",
    label,
    run: press(`stop ${id}`, async () => {
      stopping = id;
      changed();
      const got = await call.cancel(id);
      // One that ended by itself meanwhile is not there to be stopped, and that is no news.
      const gone = got.kind === "refused" && got.refusal.code === "not_found";
      if (got.kind !== "done" && stopping === id) {
        stopping = "";
      }
      await settled("Cancel", gone ? { kind: "done", value: undefined } : got);
    }),
  });
  const barAct = (name: string, kind: string, label: string, run: Act["run"]): BarAct => {
    const running = book.running();
    return {
      name,
      label,
      run: press(name, run),
      ...(pressed.has(name) && { busy: true }),
      ...(running?.kind === kind &&
        (running.id === stopping
          ? { closed: "It is being cancelled." }
          : {
              stop: stop(
                running.id,
                kind === "update" ? "Cancel the update" : "Cancel the refresh",
              ),
            })),
      ...(book.waits(kind) && { closed: "It waits for its turn." }),
    };
  };
  const bar = (): Bar => {
    const shown = book.shown();
    const refreshes = list?.url !== undefined && list.url !== "";
    const own = shown?.job.kind === "update" || shown?.job.kind === "catalog-refresh";
    return {
      update: barAct(
        "update",
        "update",
        "Update all",
        does("Update all", () => call.update([])),
      ),
      refresh: {
        ...barAct(
          "refresh",
          "catalog-refresh",
          "Refresh the list",
          does("Refresh the list", () => call.refreshCatalog()),
        ),
        ...(list !== undefined &&
          !refreshes && { closed: "This server has no place to refresh it from." }),
      },
      ...(list !== undefined && { list: listFacts(list) }),
      ...(shown !== undefined && {
        work: {
          id: shown.job.id,
          headline:
            stopping === shown.job.id && isLive(shown.job)
              ? `${headline(shown.job)}: being cancelled`
              : headline(shown.job),
          lines: shown.lines,
          live: isLive(shown.job),
          failed: shown.job.state === "failed",
          ...(isLive(shown.job) &&
            !own &&
            shown.job.id !== stopping && { stop: stop(shown.job.id) }),
        },
      }),
    };
  };

  // --- the days a version waits ---

  const save = async (wanted: number): Promise<Saved> => {
    const before = days;
    saves++;
    const got = await call.saveDays(wanted);
    saves++;
    if (got.kind === "done") {
      days = got.value;
      changed();
      return { saved: true };
    }
    if (got.kind === "refused") {
      return { saved: false, why: refusalText(got.refusal, app) };
    }
    const now = await call.days();
    if (now.kind !== "done") {
      return { saved: false, why: "No answer came, so it may or may not be saved." };
    }
    days = now.value;
    changed();
    if (days === wanted) {
      return { saved: true };
    }
    return days === before
      ? { saved: false, why: "No answer came, and it was not saved." }
      : { saved: false, why: "Somebody else saved another number meanwhile.", now: days };
  };

  /** The save before, which the next one waits for. So the last one that was asked for stays. */
  let saving: Promise<unknown> = Promise.resolve();
  const saveDays = (wanted: number): Promise<Saved> => {
    const mine = saving.then(() => save(wanted));
    saving = mine.catch(() => undefined);
    return mine;
  };

  // --- one tool from elsewhere ---

  /** Adds the tool, or installs or switches on the one that has an entry already. */
  const begin = async (name: string): Promise<Outcome<Job | undefined>> => {
    let got = await call.add(name);
    if (got.kind === "refused" && got.refusal.code === "tool_exists") {
      got = await call.install(name);
    }
    if (got.kind === "refused" && got.refusal.code === "tool_disabled") {
      got = await call.change(name, { disabled: false });
    }
    return got;
  };
  const ended = (
    id: string,
    lines: ((all: readonly string[]) => void) | undefined,
  ): Promise<Job | undefined> =>
    new Promise((resolve) => {
      let told: readonly string[] = [];
      const look = (): void => {
        const shown = book.shown();
        if (shown?.job.id === id && shown.lines !== told) {
          told = shown.lines;
          lines?.(told);
        }
        const job = book.get(id);
        if (over() || off || job === undefined || !isLive(job)) {
          waits.delete(look);
          resolve(job);
        }
      };
      waits.add(look);
      look();
      if (jobsOld && waits.has(look)) {
        // Something moved while nobody was waiting yet, and perhaps nothing does any more.
        void read();
      } else {
        plan();
      }
    });
  const ensure: Tools["ensure"] = async (name, lines) => {
    const got = await begin(name);
    if (got.kind === "refused") {
      return { ok: false, why: refusalText(got.refusal, app) };
    }
    let id = "";
    if (got.kind === "done" && got.value !== undefined) {
      book.take(got.value);
      ({ id } = got.value);
    }
    jobsOld = true;
    await read();
    // With its answer lost, a job that brings the tool may be this one or somebody else's.
    const mine = id !== "";
    id ||= book.bringing(name)?.id ?? "";
    const job = id === "" ? undefined : await ended(id, lines);
    if (over()) {
      return { ok: false, why: "You are signed out." };
    }
    if (off) {
      // Nobody asks any more, so the job's end would never be heard.
      return { ok: false, why: failed ?? "" };
    }
    if (job !== undefined && job.state !== "done") {
      return { ok: false, why: job.state === "cancelled" ? "It was cancelled." : failure(job) };
    }
    if (job === undefined || !mine) {
      // Its answer was lost, or the server started again: what is installed now decides.
      await read();
      const there = inventory?.tools.some((tool) => tool.name === name && tool.installed) === true;
      if (failed !== undefined || !there) {
        return { ok: false, why: "The install was interrupted. Try again." };
      }
    }
    return { ok: true };
  };

  return {
    watch: (listener, until) => {
      if (until.aborted || over()) {
        return;
      }
      watchers.add(listener);
      until.addEventListener("abort", () => {
        watchers.delete(listener);
        plan();
      });
      safely(listener, () => undefined);
      // Not every change is news: somebody may have pinned a tool elsewhere, or changed the days.
      void refresh();
    },
    rows: (servers = false) =>
      inventory === undefined ? undefined : rowsOf(inventory, actsOf, servers),
    heading: (group) => heading(group, app),
    empty: (servers = false) =>
      servers
        ? "No language servers in your list. Search for a language, such as Go or Python, to find one."
        : "No tools yet. The search finds runtimes, language servers and command-line tools.",
    bar,
    failed: () => failed,
    search: (listener, until) =>
      search(
        app,
        call,
        async (name, source) => {
          const got = await call.add(name, source);
          await settled(`Install ${name}`, got);
          return got;
        },
        listener,
        AbortSignal.any([signal, until]),
      ),
    days: () => days,
    saveDays,
    ensure,
    onInventory: (listener, until) => {
      if (until.aborted || over()) {
        return;
      }
      hearers.add(listener);
      until.addEventListener("abort", () => {
        hearers.delete(listener);
        plan();
      });
      plan();
    },
    refresh,
  };
}
