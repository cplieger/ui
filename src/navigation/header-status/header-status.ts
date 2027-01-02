/**
 * `createHeaderStatus()` keeps the header's status pill, its panel and the
 * urgent banner in step with the app's own model: worst level first, offline
 * only after the stream has been down a while, the panel's rows patched in
 * place by id, and a polite word when things turn worse or come right.
 * @module
 */

import { ASYNC_TIMING } from "@cplieger/reactive/dom";

import { safeHref } from "../../core/href/href.js";
import { copyInlineStyle } from "../../core/inline-style/inline-style.js";
import { h, setAttr, type Child, uid } from "../../core/tree/tree.js";
import { announce } from "../../feedback/announce/announce.js";
import { notice } from "../../feedback/notice/notice.js";
import { cancelRegion, writeRegion } from "../../feedback/announce/region.js";
import { markKept } from "../../data/list-row/list-row.js";
import { focusOn, landing } from "../../data/list-row/row.js";
import { enhanceRelativeTime } from "../../data/relative-time/relative-time.js";
import { spin } from "../../buttons/turn/spin.js";
import { ask, type AskOptions } from "../../overlays/ask/ask.js";
import { enhancePanel } from "../../overlays/panel/panel.js";
import { isElement, isHTML, isTag } from "../../core/realm/realm.js";

export type StatusLevel = "problem" | "warning";

export interface StatusCondition {
  /** Stable across updates. */
  readonly id: string;
  readonly level: StatusLevel;
  /** Reaches every screen: its title names the pill unless a worse level
   *  holds, and it stands as the banner in its level's tone. */
  readonly urgent?: boolean;
  /** The condition's sentence, short enough to name the pill when urgent. */
  readonly title: string;
  /** One line each under the title. */
  readonly reasons?: readonly string[];
  /** When it began; the longest-standing comes first within its level. */
  readonly since?: Date | number;
  /** When it was last observed, in an urgent condition's banner. */
  readonly seen?: Date | number;
  /** Where it is fixed: the whole row links there. */
  readonly href?: string;
  /** The banner's one link; without it the banner links `href` as
   *  `words.fix`. */
  readonly docs?: { readonly href: string; readonly label: string };
}

/** The yes or no question a Cancel asks first, through `ask()`; destroy()
 *  answers it as declined. */
export interface StopQuestion extends Omit<
  AskOptions,
  "input" | "choices" | "confirmLabel" | "signal"
> {
  readonly message: string;
  readonly confirmLabel?: string;
}

export interface StatusWork {
  readonly id: string;
  /** The work and its scope, "Scanning Sonarr". */
  readonly title: string;
  readonly phase?: string;
  readonly value?: number;
  readonly max?: number;
  /** Waiting to run: shown with Cancel, never counted as running. */
  readonly queued?: boolean;
  readonly href?: string;
  /** `run` settles once the app has asked; its rejection's message is the
   *  row's reason line. The row reads "Cancelling…" until it leaves. */
  readonly stop?: { readonly run: () => Promise<void>; readonly ask?: StopQuestion };
}

/** Work the person can start from the panel, the mirror of a Cancel. */
export interface StatusStart {
  /** Stable across updates. */
  readonly id: string;
  /** The button's words, "Quick check". */
  readonly label: string;
  /** The button reads "Starting…" until it settles; its rejection's
   *  message is the start's reason line. The started work shows once the
   *  app puts it in `work`. */
  readonly run: () => Promise<void>;
  /** The `id` of the work it began. While that runs and has a `stop`, its
   *  Cancel stands in the start's place, and the work's row has none. */
  readonly work?: string;
  /** Why it cannot start now, shown under it and as the button's tip; the
   *  button stays focusable and pressing it runs nothing. */
  readonly unavailable?: string;
  /** A drawing from `@cplieger/ui/icons` before the label, as `ask()`
   *  takes one; the panel draws its own copy. */
  readonly icon?: Element;
  /** The icon turns while it starts, as `./turn` does. */
  readonly turn?: boolean;
  /** What it does, the button's tip and its description. */
  readonly tip?: string;
}

export interface StatusModel {
  /** Nobody has said how the app is: the words that stand in place of
   *  `words.ok` then, such as "Looking…". No level is announced meanwhile. */
  readonly unsaid?: string;
  /** Shown first, so they never move. */
  readonly starts?: readonly StatusStart[];
  readonly conditions: readonly StatusCondition[];
  /** Newest first; the panel shows three: running work first, then the
   *  queue, each in this order. */
  readonly work: readonly StatusWork[];
  /** The idle line while nothing runs, "Next scan 03:00". */
  readonly next?: string;
  /** How many run when the app sends only the newest few. */
  readonly workTotal?: number;
  /** The app's running page, "Show all N running". */
  readonly workHref?: string;
  readonly notices?: readonly {
    readonly id: string;
    readonly title: string;
    readonly href?: string;
  }[];
  /** Newest first; the panel shows the first five. */
  readonly recent?: readonly {
    readonly id: string;
    readonly words: string;
    readonly at: Date | number;
    readonly href?: string;
  }[];
  /** The app's history page, held at the panel's foot. */
  readonly history?: { readonly href: string; readonly label: string };
  /** Retry while offline, or while nobody has said how the app is. */
  readonly reconnect?: () => void;
}

export interface StatusWords {
  /** Default "All good". */
  readonly ok: string;
  /** Default "1 problem", "3 problems". */
  readonly problems: (n: number) => string;
  /** Default "1 warning", "2 warnings". */
  readonly warnings: (n: number) => string;
  /** Several items running. Default "Working: 3". */
  readonly working: (n: number) => string;
  /** The one running item. Default its title, then "3/8" when it has a
   *  value and a max. */
  readonly progress: (work: StatusWork) => string;
  /** The detail while the stream is down and not yet offline. Default
   *  "Reconnecting…". */
  readonly reconnecting: string;
  /** Default "Offline". */
  readonly offline: string;
  /** The panel's heading while offline. Default "Offline since 14:02". */
  readonly offlineSince: (time: string) => string;
  /** Default "Retry". */
  readonly retry: string;
  /** A kept row's line while offline. Default "As of 14:02". */
  readonly asOf: (time: string) => string;
  /** A condition's glyph, for a reader. Default "Problem", "Warning". */
  readonly level: (level: StatusLevel) => string;
  /** The end of a linked condition's name, and its banner link's words.
   *  Default "Details and fix". */
  readonly fix: string;
  /** The words before a banner's last-seen time. Default "Last seen". */
  readonly seen: (condition: StatusCondition) => string;
  /** Default "12 of 40". */
  readonly amount: (value: number, max: number) => string;
  /** The name of an item's Cancel for a reader, from its shown word. Default
   *  "Cancel Scanning Sonarr". */
  readonly stopName: (verb: string, work: StatusWork) => string;
  /** Default "Cancel", "Cancelling…" and "Queued". */
  readonly cancel: string;
  /** What declines the question before it, where the app gives it no
   *  `cancelLabel`. Default "Keep it running". */
  readonly keep: string;
  readonly stopping: string;
  readonly queued: string;
  /** The reason line where that was refused. Default the error's message,
   *  else "Could not cancel". */
  readonly refused: (error: unknown) => string;
  /** A start's word while its `run` is pending. Default "Starting…". */
  readonly starting: string;
  /** A start's name for a reader, from its shown word. Default the label,
   *  then "Starting… Quick check" while it starts. */
  readonly startName: (verb: string, start: StatusStart) => string;
  /** A refused start's reason line. Default the error's message, else
   *  "Could not start". */
  readonly startRefused: (error: unknown) => string;
  /** Default "Show all 12 running". */
  readonly showAll: (n: number) => string;
  /** The sections' headings. Default "Problems and warnings", "Running",
   *  "Notices" and "Recent". */
  readonly sections: {
    readonly conditions: string;
    readonly work: string;
    readonly notices: string;
    readonly recent: string;
  };
}

export interface HeaderStatusOptions {
  readonly words?: Partial<StatusWords>;
  /** Formats the counts and times. Default: the browser's. */
  readonly locale?: string;
  /** How long the stream stays down before the pill turns offline, in ms,
   *  from 0 to 2147483647 (a RangeError otherwise). Default 10000. */
  readonly offlineAfter?: number;
}

export interface HeaderStatusParts {
  /** The `.cp-header-status` button. */
  readonly button: HTMLButtonElement;
  /** Its `.cp-popover.cp-status-panel`, whose content the module writes. */
  readonly panel: HTMLElement;
  /** Where urgent conditions stand as the every-screen banner, first in the
   *  page's banner place. The module owns its children, one `.cp-notice`
   *  each, and hides it while none holds. The banners take no live role:
   *  the pill's announcement already names a new urgent condition. */
  readonly banner?: HTMLElement;
}

export interface HeaderStatus {
  /** Renders `model`, the whole state each time. Throws a RangeError for an
   *  invalid date. */
  update(model: StatusModel): void;
  /** The app's stream dropped (`"lost"`) or came back (`"live"`). */
  connection(state: "live" | "lost"): void;
  /** Stops the offline timer and the panel's listeners and times; later
   *  calls do nothing. The pill and panel keep what they last showed. */
  destroy(): void;
}

type PillState = "offline" | "problem" | "warning" | "working" | "ok" | "unsaid";

interface Pill {
  readonly state: PillState;
  readonly words: string;
  readonly detail?: string | undefined;
}

/** How long after a start and its Cancel changed places a press among the
 *  starts does nothing: it was meant for what stood there before, in ms. */
const SWAP_PAUSE = 500;

const RANK = { problem: 0, warning: 2 } as const;

const rankOf = (c: StatusCondition): number => RANK[c.level] + (c.urgent === true ? 0 : 1);

const time = (d: Date | number | undefined): number =>
  d === undefined ? Number.POSITIVE_INFINITY : +d;

/** Problems before warnings, urgent first within each; the longest-standing
 *  first within a rank, so a cause comes before what it causes. */
function conditionOrder(conditions: readonly StatusCondition[]): StatusCondition[] {
  return conditions.toSorted((a, b) => rankOf(a) - rankOf(b) || time(a.since) - time(b.since));
}

const isProblem = (c: StatusCondition): boolean => c.level === "problem";

function wordsFor(options: HeaderStatusOptions): StatusWords {
  const n = new Intl.NumberFormat(options.locale);
  const count = (one: string, many: string) => (k: number) =>
    `${n.format(k)} ${k === 1 ? one : many}`;
  return {
    ok: "All good",
    problems: count("problem", "problems"),
    warnings: count("warning", "warnings"),
    working: (k) => `Working: ${n.format(k)}`,
    progress: (w) =>
      w.value !== undefined && w.max !== undefined
        ? `${w.title} ${n.format(w.value)}/${n.format(w.max)}`
        : w.title,
    reconnecting: "Reconnecting…",
    offline: "Offline",
    offlineSince: (t) => `Offline since ${t}`,
    retry: "Retry",
    asOf: (t) => `As of ${t}`,
    level: (l) => (l === "problem" ? "Problem" : "Warning"),
    fix: "Details and fix",
    seen: () => "Last seen",
    amount: (v, m) => `${n.format(v)} of ${n.format(m)}`,
    stopName: (v, x) => `${v} ${x.title}`,
    cancel: "Cancel",
    keep: "Keep it running",
    stopping: "Cancelling…",
    queued: "Queued",
    refused: (e) => (e instanceof Error && e.message !== "" ? e.message : "Could not cancel"),
    starting: "Starting…",
    startName: (v, s) => (v === s.label ? v : `${v} ${s.label}`),
    startRefused: (e) => (e instanceof Error && e.message !== "" ? e.message : "Could not start"),
    showAll: (k) => `Show all ${n.format(k)} running`,
    sections: {
      conditions: "Problems and warnings",
      work: "Running",
      notices: "Notices",
      recent: "Recent",
    },
    ...options.words,
  };
}

/** The pill's state and words for `model`, the stream live. */
function pillOf(model: StatusModel, w: StatusWords): Pill {
  const running = model.work.filter((x) => x.queued !== true);
  const total = model.workTotal ?? running.length;
  const [one] = running;
  const work =
    total === 0 ? undefined : total === 1 && one !== undefined ? w.progress(one) : w.working(total);
  const ordered = conditionOrder(model.conditions);
  const problems = ordered.filter(isProblem).length;
  const [first] = ordered;
  if (problems > 0) {
    return first?.urgent === true
      ? { state: "problem", words: first.title, detail: problems > 1 ? w.problems(problems) : work }
      : { state: "problem", words: w.problems(problems), detail: work };
  }
  if (first !== undefined) {
    const many = ordered.length > 1 ? w.warnings(ordered.length) : work;
    return first.urgent === true
      ? { state: "warning", words: first.title, detail: many }
      : { state: "warning", words: w.warnings(ordered.length), detail: work };
  }
  if (work !== undefined) {
    return { state: "working", words: work };
  }
  return model.unsaid === undefined
    ? { state: "ok", words: w.ok }
    : { state: "unsaid", words: model.unsaid };
}

/** The level the person is told about: 2 for a problem, 1 for a warning. */
const severity = (conditions: readonly StatusCondition[]): number =>
  conditions.some(isProblem) ? 2 : conditions.length > 0 ? 1 : 0;

function writePill(button: HTMLButtonElement, pill: Pill): void {
  button.dataset["state"] = pill.state;
  let words = button.querySelector<HTMLElement>(":scope > span:not([data-part])");
  if (words === null) {
    words = document.createElement("span");
    button.prepend(words);
  }
  if (words.textContent !== pill.words) {
    words.textContent = pill.words;
  }
  let detail = button.querySelector<HTMLElement>(':scope > [data-part="detail"]');
  if (pill.detail === undefined) {
    detail?.remove();
    return;
  }
  if (detail === null) {
    detail = document.createElement("span");
    detail.dataset["part"] = "detail";
    words.after(detail);
  }
  if (detail.textContent !== pill.detail) {
    detail.textContent = pill.detail;
  }
}

const icon = (name: string, tone?: string): HTMLElement =>
  h("span", { class: "cp-icon", "data-cp-icon": name, "data-tone": tone, "aria-hidden": "true" });

const copyIcon = (from: Element): HTMLElement => {
  const span = h("span", {
    class: "cp-icon",
    "data-cp-icon": from.getAttribute("data-cp-icon") ?? undefined,
    "data-cp-icon-size": from.getAttribute("data-cp-icon-size") ?? undefined,
    "aria-hidden": "true",
  });
  if (isHTML(from)) {
    copyInlineStyle(from, span);
  }
  return span;
};

const hidden = (text: string): HTMLElement => h("span", { class: "cp-visually-hidden" }, text);

const stamp = (d: Date | number): HTMLTimeElement =>
  h("time", { datetime: new Date(+d).toISOString() });

/** Throws before `model` is kept, so the kept model always renders. */
function checkDates(model: StatusModel): void {
  const dates = [
    ...model.conditions.flatMap((c) => [c.since, c.seen]),
    ...(model.recent ?? []).map((r) => r.at),
  ];
  for (const d of dates) {
    if (d !== undefined && Number.isNaN(new Date(+d).getTime())) {
      throw new RangeError(`createHeaderStatus: invalid date ${String(d)}`);
    }
  }
}

const chevron = (): HTMLElement => icon("chevron-right");

/** A row of a list section: `a.cp-list-row` when it links, else a div. */
function row(to: string | undefined, ...kids: readonly Child[]): HTMLElement {
  const href = safeHref(to);
  return href === undefined
    ? h("div", { class: "cp-list-row" }, ...kids)
    : h("a", { class: "cp-list-row", href }, ...kids, chevron());
}

const item = (key: string | undefined, kid: Node): HTMLLIElement =>
  h("li", { "data-cp-key": key }, kid);

/** Puts `kids` in `parent` in order, removing the rest first, so a child
 *  already in place is never re-inserted: that would drop its focus and
 *  restart its animations. */
function place(parent: Element, kids: readonly Element[]): void {
  const keep = new Set(kids);
  for (const child of [...parent.children]) {
    // A question asked from the panel, `@cplieger/ui/ask`'s, is mounted in
    // it so the panel stays open under it.
    if (!keep.has(child) && !isTag(child, "dialog")) {
      child.remove();
    }
  }
  kids.forEach((kid, i) => {
    const at = parent.children[i];
    if (at !== kid) {
      parent.insertBefore(kid, at ?? null);
    }
  });
}

/** Whether another module wrote this attribute on a node the panel keeps,
 *  so the patch leaves it: the tooltip sets its anchor in `style` and its
 *  own `aria-describedby` on a control with none, and a turning start's
 *  cycle its `data-async-status`. The panel writes `style` only on a
 *  copied icon, whose drawing from `@cplieger/ui/icons` always has one,
 *  and describes only by its own `cp-status-` ids. */
const foreign = (name: string, value: string): boolean =>
  name === "style" ||
  name === "data-async-status" ||
  (name === "aria-describedby" && !value.startsWith("cp-status-"));

/** Makes `old` read as `fresh`, keeping every node whose tag holds, so a
 *  focused control keeps its focus. A time whose moment holds keeps the
 *  words relative-time keeps current. Returns the node to keep. */
function patch(old: Element, fresh: Element): Element {
  if (old.tagName !== fresh.tagName) {
    return fresh;
  }
  if (isTag(old, "time") && old.dateTime === (fresh as HTMLTimeElement).dateTime) {
    return old;
  }
  const focused = old === old.ownerDocument.activeElement;
  for (const { name, value } of [...old.attributes]) {
    if (
      fresh.hasAttribute(name) ||
      (focused && name === "tabindex") ||
      foreign(name, value) ||
      (name === "aria-busy" && old.getAttribute("data-async-status") === "busy")
    ) {
      continue;
    }
    old.removeAttribute(name);
  }
  for (const { name, value } of [...fresh.attributes]) {
    if (old.getAttribute(name) === value) {
      continue;
    }
    // A strict content policy refuses a `style` set as an attribute.
    if (name === "style" && isHTML(old) && isHTML(fresh)) {
      copyInlineStyle(fresh, old);
    } else {
      old.setAttribute(name, value);
    }
  }
  const was = [...old.childNodes];
  const now = [...fresh.childNodes];
  const alike =
    was.length === now.length &&
    was.every(
      (n, i) =>
        n.nodeType === now[i]?.nodeType &&
        (!isElement(n) || n.tagName === (now[i] as Element).tagName),
    );
  if (!alike) {
    old.replaceChildren(...now);
    return old;
  }
  was.forEach((n, i) => {
    const m = now[i] as Node;
    if (isElement(n)) {
      const kept = patch(n, m as Element);
      if (kept !== n) {
        n.replaceWith(kept);
      }
    } else if (n.nodeValue !== m.nodeValue) {
      n.nodeValue = m.nodeValue;
    }
  });
  return old;
}

/** Patches `list`'s children to `fresh` by their `data-cp-key`. */
function syncList(list: Element, fresh: readonly HTMLElement[]): void {
  const old = new Map<string | undefined, Element>();
  for (const li of list.children) {
    old.set((li as HTMLElement).dataset["cpKey"], li);
  }
  place(
    list,
    fresh.map((li) => {
      const prior = old.get(li.dataset["cpKey"]);
      return prior === undefined ? li : patch(prior, li);
    }),
  );
}

/** A place focus held in the panel: its row's key, the keys of the rows
 *  after it, and its section's name. */
interface Spot {
  readonly key: string | undefined;
  readonly after: readonly string[];
  readonly name: string | undefined;
}

/**
 * Takes over `parts.button`'s state and words and writes `parts.panel`'s
 * content, which it enhances with `enhancePanel`, and `parts.banner`'s. The
 * app calls `update()` with its whole model on every change and
 * `connection()` as its stream drops and returns; the first `update()` is
 * never announced.
 */
export function createHeaderStatus(
  parts: HeaderStatusParts,
  options: HeaderStatusOptions = {},
): HeaderStatus {
  const { button, panel } = parts;
  const { offlineAfter = 10_000, locale } = options;
  // A timer longer than a signed 32-bit count of ms fires at once
  // (https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html#timers).
  if (!Number.isFinite(offlineAfter) || offlineAfter < 0 || offlineAfter > 2_147_483_647) {
    throw new RangeError(
      "createHeaderStatus: offlineAfter must be a number of ms from 0 to 2147483647",
    );
  }
  const w = wordsFor(options);
  const clock = new Intl.DateTimeFormat(locale, { timeStyle: "short" });
  const life = new AbortController();
  let model: StatusModel = { conditions: [], work: [] };
  let link: "live" | "lost" | "offline" = "live";
  let lostAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gone = false;
  let started = false;
  /** What the person was last told: the level, the problems, the ids. */
  let toldLevel = 0;
  let toldProblems = 0;
  let toldIds = new Set<string>();
  /** Trouble was said and the return to all good not yet. */
  let troubled = false;
  /** Retry was pressed since the stream went offline. */
  let retried = false;
  /** Each stop in flight by id, its token telling a late answer from an
   *  earlier stop of an item that left and came back. */
  const stopping = new Map<string, object>();
  const refused = new Map<string, string>();
  /** Each work that is there, until it leaves: an `id` can come back as another
   *  run, which no earlier question was about. */
  const there = new Map<string, object>();
  /** The same for starts, by start id, `busy` once the start has run past
   *  the busy delay. */
  const starting = new Map<string, { busy: boolean; readonly own: AbortController }>();
  const startRefused = new Map<string, string>();
  const kept = new Set<Element>();
  /** One signal per shown time, so a time that leaves or is enhanced again
   *  releases its relative-time entry rather than holding it until destroy. */
  const times = new Map<HTMLTimeElement, AbortController>();

  const id = uid("status");
  const title = h("h2", { id: `${id}-h`, tabindex: "-1" });
  // What the person's own press in the panel did, said from inside it.
  const said = h("div", {
    class: "cp-visually-hidden",
    "aria-live": "polite",
    "aria-atomic": "true",
  });
  const retry = h(
    "button",
    { class: "cp-button", "data-size": "sm", type: "button", "data-cp-retry": "" },
    w.retry,
  );
  // The panel lies in the page's own header, where these two would be a
  // second banner and a second contentinfo.
  const head = h("header", { role: "none" }, title);
  const foot = h("footer", { role: "none" });
  const sections = new Map<string, HTMLElement>();
  panel.replaceChildren(head, said);
  if (!panel.hasAttribute("aria-label") && !panel.hasAttribute("aria-labelledby")) {
    panel.setAttribute("aria-labelledby", title.id);
  }
  enhancePanel(panel, { signal: life.signal });

  const section = (name: string): HTMLElement => {
    let s = sections.get(name);
    if (s === undefined) {
      s = h("section", { "data-cp-status": name });
      sections.set(name, s);
    }
    return s;
  };

  /** A section of one list under its heading, or none when it has no rows. */
  const listSection = (
    name: keyof StatusWords["sections"],
    rows: readonly HTMLLIElement[],
  ): HTMLElement | undefined => {
    if (rows.length === 0) {
      return undefined;
    }
    const s = section(name);
    if (s.childElementCount === 0) {
      s.append(
        h("h3", { class: "cp-list-heading", id: `${id}-${name}`, tabindex: "-1" }),
        // WebKit reads a list drawn with no markers as a group unless its
        // role says list: https://scottohara.me/blog/2019/01/12/lists-and-safari.html
        h("ul", {
          class: "cp-list",
          role: "list",
          "data-surface": "plain",
          "data-density": "control",
          "aria-labelledby": `${id}-${name}`,
        }),
      );
    }
    const [heading, list] = s.children as unknown as [HTMLElement, HTMLElement];
    if (heading.textContent !== w.sections[name]) {
      heading.textContent = w.sections[name];
    }
    syncList(list, rows);
    return s;
  };

  const conditionRow = (c: StatusCondition): HTMLLIElement => {
    const problem = isProblem(c);
    const lead = icon(problem ? "circle-x" : "triangle-alert", problem ? "danger" : "warning");
    lead.removeAttribute("aria-hidden");
    lead.setAttribute("role", "img");
    lead.setAttribute("aria-label", w.level(problem ? "problem" : "warning"));
    const body = h(
      "span",
      { class: "cp-cell-stack" },
      h("span", {}, c.title),
      ...(c.reasons ?? []).map((r) => h("small", {}, r)),
    );
    const end = c.since !== undefined && h("span", { "data-part": "end" }, stamp(c.since));
    const fix = safeHref(c.href) !== undefined && hidden(`, ${w.fix}`);
    return item(c.id, row(c.href, lead, body, end, fix));
  };

  /** The start that `x` stands in for with its Cancel: the first to name it. */
  const beganBy = (x: StatusWork): StatusStart | undefined =>
    x.stop === undefined || x.queued === true
      ? undefined
      : model.starts?.find((s) => s.work === x.id);
  /** An item of its own, so the start's button is never re-made into it. */
  const cancelItem = (x: StatusWork): HTMLLIElement => {
    const busy = stopping.has(x.id);
    const verb = busy ? w.stopping : w.cancel;
    return h(
      "li",
      { "data-cp-key": `cancel ${x.id}` },
      h(
        "button",
        {
          class: "cp-button",
          "data-size": "sm",
          type: "button",
          "data-cp-stop": x.id,
          "aria-disabled": busy ? "true" : undefined,
          "aria-label": w.stopName(verb, x),
        },
        icon("spinner-arc"),
        verb,
      ),
      h(
        "small",
        { "data-cp-refused": "", hidden: refused.has(x.id) ? undefined : "" },
        refused.get(x.id),
      ),
    );
  };
  const startItem = (s: StatusStart, i: number): HTMLLIElement => {
    const begun = model.work.find((x) => beganBy(x) === s);
    if (begun !== undefined) {
      return cancelItem(begun);
    }
    const busy = starting.get(s.id)?.busy === true;
    const verb = busy ? w.starting : s.label;
    const reason = s.unavailable ?? startRefused.get(s.id);
    const line = `${id}-start-${String(i)}`;
    const about = `${line}-tip`;
    // The tip's own copy describes the button, so a reader hears the tip
    // whether or not the tooltip is showing.
    const describedBy = [reason === undefined ? "" : line, s.tip === undefined ? "" : about];
    // The line and the tip's copy are always there, hidden when empty, so
    // the button is never re-made, which would drop its focus.
    return h(
      "li",
      { "data-cp-key": s.id },
      h(
        "button",
        {
          class: "cp-button",
          "data-size": "sm",
          type: "button",
          "data-cp-start": s.id,
          "data-cp-tip": s.unavailable ?? s.tip,
          "aria-disabled": s.unavailable !== undefined ? "true" : undefined,
          "aria-busy": busy ? "true" : undefined,
          "aria-label": w.startName(verb, s),
          "aria-describedby": describedBy.filter((x) => x !== "").join(" ") || undefined,
        },
        s.icon !== undefined && copyIcon(s.icon),
        verb,
      ),
      h("small", { id: line, hidden: reason === undefined ? "" : undefined }, reason),
      h(
        "span",
        { id: about, class: "cp-visually-hidden", hidden: s.tip === undefined ? "" : undefined },
        s.tip,
      ),
    );
  };

  const workRow = (x: StatusWork): HTMLLIElement => {
    const busy = stopping.has(x.id);
    const isAbove = beganBy(x) !== undefined;
    const verb = busy ? w.stopping : w.cancel;
    const action =
      x.stop !== undefined &&
      !isAbove &&
      h(
        "button",
        {
          class: "cp-button",
          "data-size": "sm",
          type: "button",
          "data-cp-stop": x.id,
          "aria-disabled": busy ? "true" : undefined,
          "aria-label": w.stopName(verb, x),
        },
        verb,
      );
    const href = safeHref(x.href);
    const whole = href !== undefined && action === false;
    const reason = isAbove ? undefined : refused.get(x.id);
    const body = h(
      "span",
      { class: "cp-cell-stack" },
      href !== undefined && !whole ? h("a", { href }, x.title) : h("span", {}, x.title),
      reason !== undefined && h("small", { "data-cp-refused": "" }, reason),
    );
    const end =
      x.queued === true &&
      h("span", { "data-part": "end" }, h("span", { class: "cp-state" }, w.queued));
    const amount =
      x.value !== undefined && x.max !== undefined ? w.amount(x.value, x.max) : undefined;
    const line = [amount, x.phase].filter((s) => s !== undefined && s !== "").join(" · ");
    const under = x.queued !== true && [
      h("progress", {
        "aria-label": x.title,
        value: amount === undefined ? undefined : String(x.value),
        max: amount === undefined ? undefined : String(x.max),
      }),
      line !== "" && h("small", {}, line),
    ];
    const tail = under === false ? [] : under;
    return item(
      x.id,
      whole
        ? h("a", { class: "cp-list-row", href }, body, end, chevron(), ...tail)
        : h("div", { class: "cp-list-row" }, body, end, action, ...tail),
    );
  };

  /** `.cp-notice`'s banner form: with reasons, the stacked head, list and
   *  foot; without, the glyph beside the title over its foot. */
  const bannerOf = (c: StatusCondition): HTMLElement => {
    const docs = safeHref(c.docs?.href);
    const href = docs ?? safeHref(c.href);
    const foot: Child[] = [];
    if (c.seen !== undefined) {
      foot.push(`${w.seen(c)} `, stamp(c.seen), ".");
    }
    if (href !== undefined) {
      foot.push(
        foot.length > 0 && " ",
        h("a", { href }, docs === undefined ? w.fix : c.docs?.label),
      );
    }
    const reasons = c.reasons ?? [];
    const box = notice(
      isProblem(c) ? "danger" : "warning",
      reasons.length > 0 ? c.title : h("strong", {}, c.title),
      { banner: true, reasons, foot },
    );
    box.dataset["cpKey"] = c.id;
    return box;
  };

  const renderBanner = (): void => {
    const { banner } = parts;
    if (banner === undefined) {
      return;
    }
    const urgent = conditionOrder(model.conditions).filter((c) => c.urgent === true);
    syncList(banner, urgent.map(bannerOf));
    setAttr(banner, "hidden", urgent.length === 0 ? "" : null);
    enhanceTimes(banner);
  };

  const enhanceTimes = (root: Element): void => {
    for (const t of root.querySelectorAll<HTMLTimeElement>("time:not([data-cp-tip])")) {
      times.get(t)?.abort();
      const own = new AbortController();
      times.set(t, own);
      enhanceRelativeTime(t, {
        signal: AbortSignal.any([life.signal, own.signal]),
        ...(locale === undefined ? {} : { locale }),
      });
    }
  };

  const releaseTimes = (): void => {
    for (const [t, own] of times) {
      if (!panel.contains(t) && parts.banner?.contains(t) !== true) {
        own.abort();
        times.delete(t);
        // enhanceTimes skips a time with the tip, and a cached row can bring
        // this one back with the same moment.
        delete t.dataset["cpTip"];
      }
    }
  };

  const renderPanel = (pill: Pill): void => {
    const offline = link === "offline";
    const words = offline
      ? w.offlineSince(clock.format(lostAt))
      : pill.detail === undefined
        ? pill.words
        : `${pill.words} · ${pill.detail}`;
    if (title.textContent !== words) {
      title.textContent = words;
    }
    const canRetry = model.reconnect !== undefined && (offline || model.unsaid !== undefined);
    place(head, canRetry ? [title, retry] : [title]);

    for (const r of kept) {
      markKept(r, null);
    }
    kept.clear();

    const kids: HTMLElement[] = [head];
    const starts = model.starts ?? [];
    if (starts.length > 0) {
      const s = section("starts");
      let list = s.firstElementChild;
      if (list === null) {
        list = h("ul", { class: "cp-cluster", role: "list" });
        s.append(list);
      }
      syncList(list, starts.map(startItem));
      kids.push(s);
    }
    const conditions = listSection(
      "conditions",
      conditionOrder(model.conditions).map(conditionRow),
    );
    const shown = [
      ...model.work.filter((x) => x.queued !== true),
      ...model.work.filter((x) => x.queued === true),
    ].slice(0, 3);
    const total = model.workTotal ?? model.work.filter((x) => x.queued !== true).length;
    const runningShown = shown.filter((x) => x.queued !== true).length;
    const workRows = shown.map(workRow);
    const workHref = safeHref(model.workHref);
    if (total === 0 && runningShown === 0 && model.next !== undefined) {
      workRows.push(
        item(
          undefined,
          row(undefined, icon("clock"), h("span", { class: "cp-cell-stack" }, model.next)),
        ),
      );
    } else if (workHref !== undefined && total > runningShown) {
      workRows.push(
        h(
          "li",
          { class: "cp-list-foot" },
          h("a", { class: "cp-button", href: workHref }, w.showAll(total)),
        ),
      );
    }
    const work = listSection("work", workRows);
    const notices = listSection(
      "notices",
      (model.notices ?? []).map((n) =>
        item(n.id, row(n.href, icon("info"), h("span", { class: "cp-cell-stack" }, n.title))),
      ),
    );
    const recent = listSection(
      "recent",
      (model.recent ?? [])
        .slice(0, 5)
        .map((r) =>
          item(
            r.id,
            row(
              r.href,
              h("span", { class: "cp-cell-stack" }, r.words),
              h("span", { "data-part": "end" }, stamp(r.at)),
            ),
          ),
        ),
    );
    for (const s of [conditions, work, notices, recent]) {
      if (s !== undefined) {
        kids.push(s);
      }
    }
    const history = safeHref(model.history?.href);
    if (history !== undefined) {
      const a = h("a", { href: history }, model.history?.label);
      const [prior] = foot.children;
      if (prior === undefined) {
        foot.append(a);
      } else {
        patch(prior, a);
      }
      kids.push(foot);
    }
    kids.push(said);
    place(panel, kids);
    enhanceTimes(panel);
    if (offline) {
      for (const s of [conditions, work]) {
        for (const li of s?.querySelectorAll("li[data-cp-key]") ?? []) {
          markKept(
            li,
            { from: lostAt },
            {
              words: (t) => w.asOf(t),
              ...(locale === undefined ? {} : { locale }),
            },
          );
          kept.add(li);
          // A refusal is the person's own press, newer than the drop, so it
          // stays in sight among the kept lines.
          const own = li.querySelector<HTMLElement>("[data-cp-refused]");
          if (own !== null) {
            own.hidden = false;
          }
        }
      }
    }
  };

  /** Where focus is in the panel: its row, the rows after it and its
   *  section, for land(). */
  const spotOf = (el: Element): Spot => {
    const li = el.closest<HTMLElement>("li[data-cp-key]");
    const after: string[] = [];
    for (let n = li?.nextElementSibling; isHTML(n); n = n.nextElementSibling) {
      const key = n.dataset["cpKey"];
      if (key !== undefined) {
        after.push(key);
      }
    }
    const name = el.closest<HTMLElement>("section[data-cp-status]")?.dataset["cpStatus"];
    return { key: li?.dataset["cpKey"], after, name };
  };
  /** Focuses `spot`'s row, else the next row of its section that is
   *  there, else that section's heading, else the panel's heading. */
  const land = (spot: Spot): void => {
    const s = spot.name === undefined ? undefined : sections.get(spot.name);
    const rows =
      s?.isConnected === true ? [...s.querySelectorAll<HTMLElement>("li[data-cp-key]")] : [];
    const find = (key: string | undefined): HTMLElement | undefined =>
      rows.find((r) => r.dataset["cpKey"] === key);
    const target = find(spot.key) ?? spot.after.map(find).find((r) => r !== undefined);
    if (target !== undefined) {
      focusOn(landing(target), { preventScroll: true });
    } else {
      const heading = s?.isConnected === true ? s.querySelector<HTMLElement>("h3") : null;
      (heading ?? title).focus({ preventScroll: true });
    }
  };
  /** The element focus is on in the panel, if any. */
  const focusIn = (): HTMLElement | null => {
    const active = panel.ownerDocument.activeElement;
    return isHTML(active) && active !== panel && panel.contains(active) ? active : null;
  };

  /** Where the same work is started or stopped now, for a button that left. */
  const twinOf = ({ dataset }: HTMLElement): HTMLElement | null => {
    const starts = model.starts ?? [];
    const work = dataset["cpStop"] ?? starts.find((s) => s.id === dataset["cpStart"])?.work;
    const from = starts.find((s) => work !== undefined && s.work === work)?.id;
    return work === undefined
      ? null
      : (panel.querySelector<HTMLElement>(`[data-cp-stop="${CSS.escape(work)}"]`) ??
          panel.querySelector<HTMLElement>(`[data-cp-start="${CSS.escape(from ?? "")}"]`));
  };

  /** Hands the focus of a button that left to its work's other button, else
   *  on as land() does. */
  const handOn = (from: HTMLElement, spot: Spot): void => {
    const twin = twinOf(from);
    if (twin === null) {
      land(spot);
    } else {
      twin.focus({ preventScroll: true });
    }
  };

  /** Renders, keeping focus in the panel. */
  const render = (): void => {
    const pill: Pill =
      link === "offline" ? { state: "offline", words: w.offline } : pillOf(model, w);
    const shown: Pill =
      link !== "lost"
        ? pill
        : pill.state === "unsaid"
          ? { state: "unsaid", words: w.reconnecting }
          : { ...pill, detail: w.reconnecting };
    writePill(button, shown);
    // On a narrow screen the glyph alone says it.
    setAttr(button, "data-link", link === "lost" ? "lost" : null);
    const active = focusIn();
    const spot = active === null ? undefined : spotOf(active);
    renderPanel(shown);
    renderBanner();
    releaseTimes();
    if (active === null || spot === undefined || panel.ownerDocument.activeElement === active) {
      return;
    }
    if (active.isConnected && panel.contains(active)) {
      active.focus({ preventScroll: true });
      return;
    }
    handOn(active, spot);
  };

  /** Says what got worse or the return to all good; true when it said one. */
  const tell = (): boolean => {
    if (model.unsaid !== undefined) {
      return false;
    }
    const ordered = conditionOrder(model.conditions);
    const level = severity(ordered);
    const problems = ordered.filter(isProblem).length;
    const fresh = ordered.filter((c) => !toldIds.has(c.id));
    const newUrgent = fresh.find((c) => c.urgent === true);
    const worse = level > toldLevel || (level === 2 && problems > toldProblems);
    let told = false;
    if (newUrgent !== undefined || worse) {
      const cause =
        newUrgent ?? fresh.find((c) => (level === 2 ? isProblem(c) : true)) ?? ordered[0];
      if (cause !== undefined) {
        announce(
          cause.urgent === true
            ? cause.title
            : `${level === 2 ? w.problems(problems) : w.warnings(ordered.length)}: ${cause.title}`,
        );
        troubled = true;
        told = true;
      }
    } else if (troubled && pillOf(model, w).state === "ok") {
      announce(w.ok);
      troubled = false;
      told = true;
    }
    toldLevel = level;
    toldProblems = problems;
    toldIds = new Set(ordered.map((c) => c.id));
    return told;
  };

  // Read after an await, where a destroy() may have run meanwhile.
  const ended = (): boolean => gone;

  const stop = async (key: string): Promise<void> => {
    const work = model.work.find((x) => x.id === key);
    const here = there.get(key);
    if (gone || work?.stop === undefined || stopping.has(key)) {
      return;
    }
    const question = work.stop.ask;
    if (question !== undefined) {
      const { message, ...rest } = question;
      // The question's dialog gives focus back to what held it, which a
      // press does not give a button in Safari
      // (https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/button#clicking_and_focus),
      // so Cancel takes it first.
      const stopper = panel.querySelector<HTMLElement>(`[data-cp-stop="${CSS.escape(key)}"]`);
      stopper?.focus({ preventScroll: true });
      const spot = spotOf(stopper ?? title);
      const yes = await ask(message, { cancelLabel: w.keep, ...rest, signal: life.signal });
      if (ended()) {
        return;
      }
      if (focusIn() === null && panel.matches(":popover-open")) {
        handOn(stopper ?? title, spot);
      }
      if (!yes || there.get(key) !== here) {
        return;
      }
    }
    // The model may have moved while the question was open: stop the item
    // shown now, never the one read at the click.
    const current = model.work.find((x) => x.id === key);
    if (current?.stop === undefined || stopping.has(key)) {
      return;
    }
    const mine = {};
    stopping.set(key, mine);
    refused.delete(key);
    render();
    try {
      await current.stop.run();
    } catch (error) {
      if (ended() || stopping.get(key) !== mine) {
        return;
      }
      stopping.delete(key);
      const reason = w.refused(error);
      refused.set(key, reason);
      announce(reason);
      render();
    }
  };

  const start = async (key: string): Promise<void> => {
    const s = model.starts?.find((x) => x.id === key);
    if (gone || s === undefined || s.unavailable !== undefined || starting.has(key)) {
      return;
    }
    // A turning start's cycle ends when the start leaves the model or the
    // panel is destroyed, so a start that comes back finds its button at rest.
    const mine = { busy: false, own: new AbortController() };
    life.signal.addEventListener(
      "abort",
      () => {
        mine.own.abort();
      },
      { once: true, signal: mine.own.signal },
    );
    starting.set(key, mine);
    const shown = (busy: boolean): void => {
      if (!ended() && starting.get(key) === mine && mine.busy !== busy) {
        mine.busy = busy;
        render();
      }
    };
    const el = panel.querySelector<HTMLButtonElement>(`[data-cp-start="${CSS.escape(key)}"]`);
    const button = s.turn === true && s.icon !== undefined ? el : null;
    // The panel's wait ends with the start's lifetime; the app's promise is
    // still watched, so its late refusal is never unhandled.
    const released = new Promise<void>((resolve) => {
      mine.own.signal.addEventListener(
        "abort",
        () => {
          resolve();
        },
        { once: true },
      );
    });
    const begun = (): Promise<unknown> => {
      startRefused.delete(key);
      render();
      return Promise.race([s.run(), released]);
    };
    if (button === null) {
      startRefused.delete(key);
      render();
    }
    // A turning start's busy state is the shared cycle's, which writes its
    // aria-busy; Starting… follows that cycle's own changes.
    const busy =
      button === null
        ? setTimeout(() => {
            shown(true);
          }, ASYNC_TIMING.busyDelay)
        : undefined;
    let reason: string | undefined;
    let ran = true;
    try {
      if (button === null) {
        await Promise.race([s.run(), released]);
      } else {
        // An outgoing cycle's rest draw may end this start before it runs.
        ran = await spin(button, () => (mine.own.signal.aborted ? Promise.resolve() : begun()), {
          signal: mine.own.signal,
          draw: (status) => {
            shown(status === "busy");
          },
        });
      }
    } catch (error) {
      reason = w.startRefused(error);
    }
    clearTimeout(busy);
    // The cycle has rested, so this only drops the listener on the panel's life.
    mine.own.abort();
    if (ended()) {
      // The panel is gone, so its button rests on the start's latest words.
      const latest = model.starts?.find((x) => x.id === key) ?? s;
      if (el !== null && !el.hasAttribute("data-async-status")) {
        el.lastChild?.replaceWith(latest.label);
        el.setAttribute("aria-label", w.startName(latest.label, latest));
        el.removeAttribute("aria-busy");
      }
      return;
    }
    if (!ran && starting.get(key) === mine) {
      // The cycle refused the press, so nothing ran.
      starting.delete(key);
      render();
      return;
    }
    // update() drops the entry of a start that left, so a late answer to
    // one that left, or to an earlier press, ends here.
    if (starting.get(key) !== mine) {
      render();
      return;
    }
    starting.delete(key);
    if (reason !== undefined) {
      // An unavailable start shows its own reason, newer than the press.
      if (model.starts?.find((x) => x.id === key)?.unavailable === undefined) {
        startRefused.set(key, reason);
      }
      announce(reason);
    }
    render();
    const settled = model.starts?.find((x) => x.id === key);
    if (reason === undefined && settled !== undefined) {
      writeRegion(said, settled.label);
    }
  };

  /** The work whose Cancel stands in each start's place, by the start. */
  let places = new Map<string, string | undefined>();
  let swapped = -SWAP_PAUSE;
  let pressed: number | undefined;
  /** Whether a press among the starts was meant for what stood there before. */
  const isLate = (e: MouseEvent): boolean => {
    // A finger's click goes to what is under it when it lifts.
    const byKey = e.detail === 0;
    const at = (byKey ? undefined : pressed) ?? performance.now();
    pressed = undefined;
    const late = at - swapped < SWAP_PAUSE;
    if (late && byKey) {
      // A held key presses on for as long as it is down.
      swapped = at;
    }
    return late;
  };
  panel.addEventListener(
    "pointerdown",
    () => {
      pressed = performance.now();
    },
    { passive: true, signal: life.signal },
  );

  panel.addEventListener(
    "click",
    (e) => {
      const target = isElement(e.target) ? e.target : null;
      const stopper = target?.closest<HTMLElement>("[data-cp-stop]");
      const starter = target?.closest<HTMLElement>("[data-cp-start]");
      if (target !== null && sections.get("starts")?.contains(target) === true && isLate(e)) {
        return;
      }
      if (stopper !== null && stopper !== undefined) {
        void stop(stopper.dataset["cpStop"] ?? "");
      } else if (starter !== null && starter !== undefined) {
        void start(starter.dataset["cpStart"] ?? "");
      } else if (target?.closest("[data-cp-retry]") !== null && target !== null) {
        retried = true;
        model.reconnect?.();
      } else if (
        target?.closest("a[href]") !== null &&
        target !== null &&
        e.button === 0 &&
        !(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) &&
        panel.matches(":popover-open")
      ) {
        // A link opened here may land on this page, such as on a component's
        // status heading: the panel goes first so that heading keeps the
        // focus the arrival gives it, and nothing covers it.
        panel.hidePopover();
      }
    },
    { signal: life.signal },
  );

  render();

  return {
    update(next) {
      if (gone) {
        return;
      }
      checkDates(next);
      model = next;
      const before = places;
      places = new Map(
        next.starts?.map((s) => [s.id, next.work.find((x) => beganBy(x) === s)?.id]),
      );
      if ([...places].some(([key, by]) => before.has(key) && before.get(key) !== by)) {
        swapped = performance.now();
      }
      const present = new Set(model.work.map((x) => x.id));
      for (const key of there.keys()) {
        if (!present.has(key)) {
          there.delete(key);
        }
      }
      for (const key of present) {
        if (!there.has(key)) {
          there.set(key, {});
        }
      }
      for (const key of [...stopping.keys(), ...refused.keys()]) {
        if (!present.has(key)) {
          stopping.delete(key);
          refused.delete(key);
        }
      }
      const starts = new Map((model.starts ?? []).map((s) => [s.id, s]));
      for (const key of [...starting.keys(), ...startRefused.keys()]) {
        const s = starts.get(key);
        if (s === undefined) {
          starting.get(key)?.own.abort();
          starting.delete(key);
          startRefused.delete(key);
        } else if (s.unavailable !== undefined) {
          startRefused.delete(key);
        }
      }
      render();
      if (model.unsaid !== undefined) {
        return;
      }
      if (retried && link === "live") {
        retried = false;
        writeRegion(said, title.textContent);
      }
      if (!started) {
        started = true;
        const ordered = conditionOrder(model.conditions);
        toldLevel = severity(ordered);
        toldProblems = ordered.filter(isProblem).length;
        toldIds = new Set(ordered.map((c) => c.id));
        return;
      }
      if (link !== "offline") {
        tell();
      }
    },
    connection(state) {
      if (gone) {
        return;
      }
      if (state === "live") {
        clearTimeout(timer);
        timer = undefined;
        const was = link;
        link = "live";
        render();
        // Retry's answer is what the pill now says, unless tell() said more.
        // While nobody has said how the app is, it is still to come.
        if (model.unsaid === undefined) {
          if (was === "offline" && !tell() && retried) {
            writeRegion(said, title.textContent);
          }
          retried = false;
        }
        return;
      }
      if (link !== "live") {
        return;
      }
      link = "lost";
      lostAt = Date.now();
      render();
      timer = setTimeout(() => {
        timer = undefined;
        link = "offline";
        render();
        announce(w.offline);
        troubled = true;
      }, offlineAfter);
    },
    destroy() {
      gone = true;
      clearTimeout(timer);
      cancelRegion(said);
      life.abort();
    },
  };
}
