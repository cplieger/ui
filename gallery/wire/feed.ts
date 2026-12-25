/**
 * feed.ts — the gallery's lists, conversations and times, on the library.
 */

import { announce, installAnnouncer } from "@cplieger/ui/announce";
import { enhanceConfirm } from "@cplieger/ui/confirm";
import { enhanceConnectionTest } from "@cplieger/ui/connection-test";
import { type FieldError, reportErrors } from "@cplieger/ui/form";
import { type HeldList, enhanceHeldList } from "@cplieger/ui/held-list";
import { enhanceLoadMore } from "@cplieger/ui/load-more";
import { renderMarkdown } from "@cplieger/ui/markdown";
import { enhanceRelativeTime } from "@cplieger/ui/relative-time";
import { enhanceReorder } from "@cplieger/ui/reorder";
import { enhanceTextarea, utf8Length } from "@cplieger/ui/textarea";

import { readButton, readSummary } from "./feedback.js";

installAnnouncer();

// A card writes its times as seconds before the page loaded, in data-ago,
// so they read the same on every visit.
for (const time of document.querySelectorAll<HTMLTimeElement>("time[data-ago]")) {
  time.dateTime ||= new Date(Date.now() - Number(time.dataset["ago"]) * 1000).toISOString();
  const style = time.dataset["style"];
  enhanceRelativeTime(time, style === "long" || style === "short" ? { style } : {});
}

const dot = document.querySelector<HTMLElement>("[data-dot-demo]");
const dotWords = dot?.nextElementSibling;
document.querySelector("[data-dot-next]")?.addEventListener("click", () => {
  if (dot == null || dotWords == null) {
    return;
  }
  const live = !dot.hasAttribute("data-live");
  dot.toggleAttribute("data-live", live);
  dot.dataset["tone"] = live ? "success" : "neutral";
  dotWords.textContent = live ? "Checking now" : "Waiting";
  announce(dotWords.textContent);
});

for (const list of document.querySelectorAll<HTMLOListElement>("ol[data-reorder]")) {
  enhanceReorder(list);
}

// A provider's test passes after a second for any key, and fails for none.
for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-provider-test]")) {
  const status = document.getElementById(button.dataset["providerTest"] ?? "");
  const key = document.getElementById(button.dataset["key"] ?? "");
  const mark = document.getElementById(`${key?.id ?? ""}-error`);
  const card = button.closest<HTMLElement>("section");
  const name = card?.closest<HTMLElement>("li")?.dataset["name"] ?? "The provider";
  if (status === null || !(key instanceof HTMLInputElement) || mark === null || card === null) {
    continue;
  }
  enhanceConnectionTest(button, status, {
    root: card,
    run: (signal) =>
      new Promise((done, fail) => {
        const timer = setTimeout(() => {
          done(
            key.value.trim() === ""
              ? { ok: false, message: `${name} needs an API key.`, field: "key" }
              : { ok: true, message: `Connected to ${name}` },
          );
        }, 1000);
        signal.addEventListener("abort", () => {
          clearTimeout(timer);
          fail(new DOMException("The check was ended.", "AbortError"));
        });
      }),
    fields: { key: { input: key, mark } },
  });
}

const AGENTS = ["kiro", "codex", "gpt", "claude"];

function smallButton(words: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.className = "cp-button";
  button.dataset["size"] = "sm";
  button.type = "button";
  button.textContent = words;
  return button;
}

function state(kind: "busy" | "failed", words: string): HTMLSpanElement {
  const el = document.createElement("span");
  el.className = "cp-state";
  el.dataset["cpState"] = kind;
  el.textContent = words;
  return el;
}

// A message's body is its author's markdown, which the markup holds in data-md.
for (const prose of document.querySelectorAll<HTMLElement>(".cp-prose[data-md]")) {
  renderMarkdown(prose, prose.dataset["md"] ?? "", { headingLevel: 5 });
  delete prose.dataset["md"];
}

interface Post {
  readonly author: string;
  readonly subject: string;
  readonly body: string;
  /** Seconds before now. */
  readonly ago?: number;
}

/** A message's item: its author, subject and body, and its time in the end. */
function message(post: Post, own: boolean): HTMLLIElement {
  const author = document.createElement("a");
  author.href = own ? "#agent-user" : `#agent-${post.author}`;
  author.textContent = own ? "You" : post.author;
  const line = document.createElement("p");
  line.append(author);
  const subject = document.createElement("h4");
  subject.textContent = post.subject;
  const prose = document.createElement("div");
  prose.className = "cp-prose";
  renderMarkdown(prose, post.body, { headingLevel: 5 });
  const stack = document.createElement("div");
  stack.className = "cp-cell-stack";
  stack.append(line, subject, prose);
  const time = document.createElement("time");
  time.dateTime = new Date(Date.now() - (post.ago ?? 0) * 1000).toISOString();
  enhanceRelativeTime(time);
  const end = document.createElement("span");
  end.dataset["part"] = "end";
  end.append(time);
  const row = document.createElement("div");
  row.className = "cp-list-row";
  row.tabIndex = -1;
  row.toggleAttribute("data-own", own);
  row.append(stack, end);
  const item = document.createElement("li");
  item.append(row);
  return item;
}

const dayWords = new Intl.DateTimeFormat(document.documentElement.lang, {
  weekday: "long",
  day: "numeric",
  month: "long",
});
/** Writes `day`, a local day, into a day heading's `time`. */
function markDay(time: HTMLTimeElement, day: Date): void {
  const pad = (n: number) => String(n).padStart(2, "0");
  time.dateTime = `${String(day.getFullYear())}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
  time.textContent = dayWords.format(day);
}
/** A day heading's item, naming the local day of `at`. */
export function dayItem(at: Date): HTMLLIElement {
  const time = document.createElement("time");
  markDay(time, at);
  const heading = document.createElement("h3");
  heading.className = "cp-list-heading";
  heading.append(time);
  const item = document.createElement("li");
  item.append(heading);
  return item;
}
// Each day heading names the day of the message after it.
for (const time of document.querySelectorAll<HTMLTimeElement>(
  ".cp-list-heading > time[data-day]",
)) {
  const next = time.closest("li")?.nextElementSibling?.querySelector("[data-part='end'] > time");
  markDay(time, next instanceof HTMLTimeElement ? new Date(next.dateTime) : new Date());
}

/** The open conversation's arrivals, which the conversation list shows anew on each open. */
export let messageThread: HeldList | undefined;

const thread = document.getElementById("msg-thread");
const compose = document.getElementById("msg-compose");

if (thread instanceof HTMLOListElement && compose instanceof HTMLFormElement) {
  const held = enhanceHeldList(thread, {
    edge: "start",
    arrive: "insert",
    words: { count: (n) => (n === 1 ? "1 new message" : `${String(n)} new messages`) },
  });
  messageThread = held;
  for (const button of thread.querySelectorAll<HTMLButtonElement>("button[data-read]")) {
    readSummary(button);
  }

  /** Puts `items` at the top, under today's heading, which it adds when the top is another day. */
  const atTop = (items: readonly HTMLLIElement[]): HTMLLIElement[] => {
    const first = thread.firstElementChild;
    const today = dayItem(new Date());
    const heading =
      first?.querySelector(".cp-list-heading > time")?.getAttribute("datetime") ===
      today.querySelector("time")?.getAttribute("datetime")
        ? first
        : null;
    if (heading === null) {
      thread.prepend(today, ...items);
      return [today, ...items];
    }
    heading.after(...items);
    return [...items];
  };

  const failNext = document.querySelector<HTMLButtonElement>("[data-msg-fail]");
  failNext?.addEventListener("click", () => {
    failNext.setAttribute("aria-pressed", String(failNext.getAttribute("aria-pressed") !== "true"));
  });

  const endOf = (item: HTMLLIElement) => item.querySelector<HTMLElement>("[data-part='end']");
  function sending(item: HTMLLIElement): void {
    item.querySelector("[data-retry]")?.remove();
    endOf(item)?.replaceChildren(state("busy", "Sending…"));
  }
  function sent(item: HTMLLIElement): void {
    const time = document.createElement("time");
    time.dateTime = new Date().toISOString();
    enhanceRelativeTime(time);
    const read = readButton([], AGENTS);
    endOf(item)?.replaceChildren(time, read);
    readSummary(read);
  }
  function failed(item: HTMLLIElement): void {
    endOf(item)?.replaceChildren(state("failed", "Not sent"));
    const retry = smallButton("Retry");
    retry.dataset["retry"] = "";
    item.querySelector(".cp-list-row")?.append(retry);
  }
  // A send takes 900 ms, and fails when "Make the next send fail" is on.
  function deliver(item: HTMLLIElement): Promise<void> {
    sending(item);
    const fail = failNext?.getAttribute("aria-pressed") === "true";
    failNext?.setAttribute("aria-pressed", "false");
    return new Promise((resolve, reject) => {
      setTimeout(() => {
        if (fail) {
          failed(item);
          reject(new Error("The server did not answer."));
        } else {
          sent(item);
          resolve();
        }
      }, 900);
    });
  }

  const subject = compose.elements.namedItem("subject");
  const body = compose.elements.namedItem("body");
  const count = document.getElementById("msg-body-count");
  const sendButton = document.getElementById("msg-send");
  const summary = compose.querySelector<HTMLElement>(".cp-notice");
  if (
    subject instanceof HTMLInputElement &&
    body instanceof HTMLTextAreaElement &&
    sendButton instanceof HTMLButtonElement &&
    summary !== null
  ) {
    enhanceTextarea(body, {
      max: 65536,
      measure: utf8Length,
      submitOnModEnter: true,
      words: (n, max) => `${n.toLocaleString()} of ${(max ?? 0).toLocaleString()} bytes`,
      ...(count === null ? {} : { count }),
    });
    const send = enhanceConfirm(sendButton, { busy: "Sending…", done: false });
    const report = (errors: readonly FieldError[]) => {
      reportErrors(compose, errors, {
        summary,
        heading: (n) => `${String(n)} fields need a fix before the message sends`,
      });
    };
    // The failed message whose text the composer still holds: sending that
    // text again retries the message rather than adding a second one.
    let kept: HTMLLIElement | null = null;
    const texts = new WeakMap<HTMLLIElement, string>();
    const holds = (item: HTMLLIElement) =>
      item.querySelector("h4")?.textContent === subject.value && texts.get(item) === body.value;
    const clear = () => {
      kept = null;
      subject.value = "";
      body.value = "";
      body.dispatchEvent(new Event("input"));
      report([]);
    };
    let busy = false;
    compose.addEventListener("submit", (e) => {
      e.preventDefault();
      if (busy) {
        return;
      }
      const errors: FieldError[] = [];
      if (subject.value.trim() === "") {
        errors.push({ field: subject, message: "Enter a subject." });
      }
      if (body.value.trim() === "") {
        errors.push({ field: body, message: "Write a message." });
      } else if (utf8Length(body.value) > 65536) {
        errors.push({ field: body, message: "Shorten the message to 64 KiB or less." });
      }
      report(errors);
      if (errors.length > 0) {
        return;
      }
      let item = kept?.isConnected === true && holds(kept) ? kept : null;
      if (item === null) {
        const made = message({ author: "You", subject: subject.value, body: body.value }, true);
        texts.set(made, body.value);
        held.change(() => atTop([made]));
        item = made;
      }
      // The reader sees their own message go in, the caret left in the composer.
      held.show();
      const sending = item;
      busy = true;
      void send
        .run(() => deliver(sending))
        .then(
          () => {
            clear();
            body.focus();
          },
          () => {
            kept = sending;
            report([
              { field: body, message: "The server did not answer, so your message is kept." },
            ]);
          },
        )
        .finally(() => {
          busy = false;
        });
    });
    // Retry leaves with the failed state, so focus waits on its message.
    thread.addEventListener("click", (e) => {
      const retry = e.target instanceof Element ? e.target.closest("[data-retry]") : null;
      const item = retry?.closest<HTMLLIElement>("#msg-thread > li");
      const row = item?.querySelector<HTMLElement>(".cp-list-row");
      if (item == null || row == null) {
        return;
      }
      row.focus({ preventScroll: true });
      void deliver(item).then(
        () => {
          if (item !== kept) {
            return;
          }
          if (holds(item)) {
            clear();
          } else {
            kept = null;
            report([]);
          }
        },
        () => undefined,
      );
    });
  }

  const arrivals: readonly Post[] = [
    {
      author: "codex",
      subject: "Queue",
      body: "The scroll fix merged, so `internal/feed` is mine now.",
    },
    {
      author: "gpt",
      subject: "Phone check",
      body: "On a phone the composer stays above the keyboard.",
    },
  ];
  let round = 0;
  document.querySelector("[data-msg-arrive]")?.addEventListener("click", () => {
    round += 1;
    // Newest first, so the later arrival goes in above the earlier one.
    const items = arrivals
      .map((post) => message({ ...post, subject: `${post.subject} ${String(round)}` }, false))
      .toReversed();
    for (const item of items) {
      const read = readButton(["kiro"], ["You", "claude"]);
      endOf(item)?.append(read);
      readSummary(read);
    }
    held.change(() => atTop(items), items.length);
    // The offer line says what arrived while the reader is in older
    // messages; at the top, the arrivals are said here.
    setTimeout(() => {
      if (held.held === 0) {
        announce("New messages from codex and gpt");
      }
    });
  });

  const OLDER: readonly Post[] = [
    {
      author: "claude",
      subject: "Reservation",
      body: "Who holds `internal/feed` this week?",
      ago: 260_000,
    },
    { author: "kiro", subject: "Scroll keeping", body: "I take it from Monday.", ago: 270_000 },
  ];
  const older = thread.querySelector<HTMLButtonElement>("[data-msg-older]");
  if (older !== null) {
    enhanceLoadMore(older, {
      load: async () => {
        await new Promise((resolve) => setTimeout(resolve, 700));
        const [first] = OLDER;
        const items = OLDER.map((post) => message(post, false));
        return {
          items:
            first === undefined
              ? items
              : [dayItem(new Date(Date.now() - (first.ago ?? 0) * 1000)), ...items],
          more: false,
        };
      },
      words: { count: (n) => (n === 1 ? "1 older message" : `${String(n)} older messages`) },
    });
  }
}
