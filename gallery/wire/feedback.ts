/**
 * feedback.ts — the gallery's wiring for the feedback lane's cards that run
 * on the library: the region refreshing over its old content, a
 * message's read summaries, which load on first open, announcements that
 * reach a dialog, the proposals shown before they apply, the batched
 * action, the running jobs, and a row's action settling into its outcome
 * or waiting for an act still on its way.
 */

import { anchorTo } from "@cplieger/ui/anchor";
import { announce } from "@cplieger/ui/announce";
import { enhanceBatchedAction } from "@cplieger/ui/batch-report";
import { enhanceJobs } from "@cplieger/ui/jobs";
import { enhanceLoadMore } from "@cplieger/ui/load-more";
import { enhanceLoadingRegion } from "@cplieger/ui/loading-region";
import {
  enhanceOutcome,
  type Outcome,
  type OutcomeResult,
  type OutcomeWait,
} from "@cplieger/ui/outcome";
import { enhancePanel } from "@cplieger/ui/panel";
import { enhanceProposal } from "@cplieger/ui/proposal";
import { enhanceRelativeTime } from "@cplieger/ui/relative-time";

// The stale card's two buttons refresh one panel; data-fail makes the
// refresh fail as an app's would when its service does not answer.
for (const region of document.querySelectorAll<HTMLElement>("#stale-region")) {
  let fail = false;
  const checked = region.querySelector<HTMLTimeElement>("time");
  // From data-ago: feed.ts, which imports this module, writes the time's
  // dateTime only after this runs.
  const ago = Number(checked?.dataset["ago"] ?? Number.NaN);
  const sonarr = enhanceLoadingRegion(region, {
    ...(Number.isFinite(ago) ? { loadedAt: new Date(Date.now() - ago * 1000) } : {}),
    load: (signal) =>
      new Promise<void>((done, refuse) => {
        const timer = setTimeout(() => {
          if (fail) {
            refuse(new Error("Sonarr did not answer."));
          } else {
            done();
          }
        }, 1500);
        signal.addEventListener("abort", () => {
          clearTimeout(timer);
        });
      }),
    render: () => {
      if (checked !== null) {
        checked.dateTime = new Date().toISOString();
        enhanceRelativeTime(checked);
      }
      // The line leaving the panel's edge is seen, never heard.
      announce("Refreshed.");
    },
    words: {
      refreshFailed: (reason, at) =>
        `The refresh failed: ${reason instanceof Error ? reason.message : String(reason)} What you see is from ${new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(at)}.`,
      remedy: () => "Check that Sonarr is running, then press Retry.",
    },
  });
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    `[data-refresh="${CSS.escape(region.id)}"]`,
  )) {
    button.addEventListener("click", () => {
      fail = button.hasAttribute("data-fail");
      void sonarr.load(button);
    });
  }
}

function people(list: string | undefined): string[] {
  return (list ?? "").split(" ").filter((name) => name !== "");
}

/** One group of a receipt's panel: its heading item, then a row per
 *  name, each read name with when it was read in the row's end; skeleton
 *  bars in their place while `loading`. */
function readers(
  title: string,
  names: readonly string[],
  at: Date | null,
  loading: boolean,
): HTMLLIElement[] {
  if (names.length === 0) {
    return [];
  }
  const heading = document.createElement("h3");
  heading.className = "cp-list-heading";
  heading.textContent = title;
  const head = document.createElement("li");
  head.append(heading);
  const items = names.map((name, i) => {
    const row = document.createElement("div");
    row.className = "cp-list-row";
    const stack = document.createElement("div");
    stack.className = "cp-cell-stack";
    const line = document.createElement("p");
    const bar = () => {
      const el = document.createElement("span");
      el.className = "cp-skeleton";
      return el;
    };
    line.append(loading ? bar() : name);
    stack.append(line);
    row.append(stack);
    if (at !== null) {
      const end = document.createElement("span");
      end.dataset["part"] = "end";
      if (loading) {
        end.append(bar());
      } else {
        const time = document.createElement("time");
        time.dateTime = new Date(
          Math.min(Date.now(), at.getTime() + (i + 1) * 120_000),
        ).toISOString();
        enhanceRelativeTime(time);
        end.append(time);
      }
      row.append(end);
    }
    const item = document.createElement("li");
    item.append(row);
    return item;
  });
  return [head, ...items];
}

/** The receipt's list: "Read", then "Not read yet". */
function readersList(
  button: HTMLButtonElement,
  sent: Date | null,
  loading = false,
): HTMLUListElement {
  const list = document.createElement("ul");
  list.className = "cp-list";
  list.dataset["surface"] = "plain";
  list.dataset["density"] = "control";
  list.setAttribute("role", "list");
  list.append(
    ...readers("Read", people(button.dataset["readers"]), sent ?? new Date(), loading),
    ...readers("Not read yet", people(button.dataset["waiting"]), null, loading),
  );
  return list;
}

let readSeq = 0;
const LOADING_READERS = "Loading who read it…";

/** Writes a receipt's state, name and glyph from the names it holds: one
 *  check while no one has read it, two while some have, two in the
 *  accent's mark once all have. */
function markRead(button: HTMLButtonElement): void {
  const read = people(button.dataset["readers"]).length;
  const all = read + people(button.dataset["waiting"]).length;
  const state = read === 0 ? "none" : read === all ? "all" : "some";
  button.dataset["read"] = state;
  button.setAttribute("aria-label", `Read by ${String(read)} of ${String(all)}`);
  const icon = document.createElement("span");
  icon.className = "cp-icon";
  icon.dataset["cpIcon"] = state === "none" ? "check" : "check-check";
  icon.setAttribute("aria-hidden", "true");
  if (state === "all") {
    const mark = document.createElement("span");
    mark.dataset["part"] = "mark";
    mark.append(icon);
    button.replaceChildren(mark);
  } else {
    button.replaceChildren(icon);
  }
}

/** A message's read receipt, "Read by 1 of 3", holding the names its panel lists. */
export function readButton(read: readonly string[], waiting: readonly string[]): HTMLButtonElement {
  const button = document.createElement("button");
  button.className = "cp-button";
  button.dataset["variant"] = "quiet";
  button.dataset["size"] = "sm";
  button.type = "button";
  button.dataset["part"] = "read";
  button.dataset["readers"] = read.join(" ");
  button.dataset["waiting"] = waiting.join(" ");
  markRead(button);
  return button;
}

/**
 * Gives a receipt its panel after the message's row, opened by a press or
 * a mouse's rest, which loads the names on each open after 600 ms. A
 * button marked data-read-fails fails its first load, so the panel shows
 * its Retry.
 */
export function readSummary(button: HTMLButtonElement): void {
  const panel = document.createElement("div");
  panel.className = "cp-popover";
  panel.dataset["variant"] = "panel";
  panel.popover = "auto";
  panel.id = `msg-readers-${String(++readSeq)}`;
  const heading = document.createElement("h2");
  heading.textContent = button.getAttribute("aria-label");
  const region = document.createElement("div");
  panel.append(heading, region);
  button.setAttribute("popovertarget", panel.id);
  (button.closest("li") ?? button.parentElement)?.append(panel);
  anchorTo(panel, button);
  enhancePanel(panel, { hover: true });
  const sent = (): Date | null => {
    const time = button.closest("[data-part='end']")?.querySelector("time");
    return time?.dateTime ? new Date(time.dateTime) : null;
  };
  let fails = button.hasAttribute("data-read-fails");
  const names = enhanceLoadingRegion(region, {
    load: (signal) =>
      new Promise<void>((done, refuse) => {
        const timer = setTimeout(() => {
          if (fails) {
            fails = false;
            refuse(new Error("The server did not answer."));
          } else {
            done();
          }
        }, 600);
        signal.addEventListener("abort", () => {
          clearTimeout(timer);
          refuse(signal.reason);
        });
      }),
    // The button holds the names, so the placeholder has the list's shape,
    // hidden from a screen reader, which hears the loading words once.
    placeholder: () => {
      const said = document.createElement("span");
      said.className = "cp-visually-hidden";
      said.textContent = LOADING_READERS;
      const shape = readersList(button, sent(), true);
      shape.setAttribute("aria-hidden", "true");
      const placeholder = document.createDocumentFragment();
      placeholder.append(said, shape);
      return placeholder;
    },
    render: () => {
      region.replaceChildren(readersList(button, sent()));
    },
    words: { loading: LOADING_READERS, failed: "The readers could not be loaded." },
  });
  panel.addEventListener("toggle", (e) => {
    if (e.newState === "open") {
      void names.load();
    }
  });
}

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-announce]")) {
  button.addEventListener("click", () => {
    announce(button.dataset["announce"] ?? "");
  });
}

// The heard log reads what the library wrote into its live regions, so it
// shows where a message was said from, not where the gallery meant it to go.
for (const log of document.querySelectorAll<HTMLOListElement>("ol#heard")) {
  new MutationObserver((records) => {
    for (const { target } of records) {
      const said = target.textContent ?? "";
      if (
        !(target instanceof HTMLElement) ||
        !target.matches("[data-cp-live-regions] > [aria-live]") ||
        said === ""
      ) {
        continue;
      }
      const quote = document.createElement("q");
      quote.textContent = said;
      const item = document.createElement("li");
      item.append(
        quote,
        target.closest("dialog") === null
          ? ", from the page's live region"
          : ", from the dialog's own live region, while the page is inert",
      );
      log.append(item);
    }
  }).observe(document.body, { childList: true, subtree: true });
}

/** Settles after `ms`, as an app's request to its server would. */
function after(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
    });
  });
}

for (const card of document.querySelectorAll<HTMLElement>("#proposal .cp-proposal")) {
  const unchecked = card.dataset["variant"] === "unverified";
  enhanceProposal(card, {
    apply: (signal) => after(900, signal),
    undo: (signal) => after(600, signal),
    words: {
      applied: unchecked
        ? "Applied: +0.400 s, not checked against a reference."
        : "Applied: +1.250 s with drift corrected.",
    },
    ...(unchecked
      ? {
          confirm: {
            title: "Apply an unchecked change?",
            message: "Nothing confirmed that +0.400 s matches the audio.",
            cancelLabel: "Keep the current timing",
          },
        }
      : {}),
  });
}

/** The episodes the gallery's last batch fails to start, with their reasons. */
const UNSTARTED = [
  {
    name: "Kaiba, episode 4",
    reason: "No provider has Basque subtitles",
    note: "Checked 6 providers",
  },
  { name: "Kaiba, episode 9", reason: "The video file is missing" },
];

// A batched action names its report by data-report, its total by
// data-batch-total and a press's share by data-batch-size.
for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-batch-total]")) {
  const report = document.getElementById(button.dataset["report"] ?? "");
  if (report === null) {
    continue;
  }
  // The second press holds 12 back, which the third sends again; the last
  // refuses two for good.
  const total = Number(button.dataset["batchTotal"]);
  let left = total;
  enhanceBatchedAction(button, report, {
    total,
    size: Number(button.dataset["batchSize"]),
    send: async (count, signal) => {
      await after(900, signal);
      const pending = left === total - 100 ? 12 : 0;
      const missed = count === left ? UNSTARTED : [];
      left -= count - pending;
      return { started: count - missed.length - pending, missed, pending };
    },
  });
}

// Once Run the jobs is pressed, each job gains a step every 700 ms and
// finishes at its end: a job's end is said, so it never starts on view.
// Stop takes 600 ms, and the foot adds the three other running jobs.
function wireJobs(list: HTMLElement): void {
  const template = list.querySelector("li:has(> .cp-list-row)")?.cloneNode(true);
  const jobs = enhanceJobs(list, { stop: (_row, signal) => after(600, signal) });
  const step = (): void => {
    setInterval(() => {
      for (const row of list.querySelectorAll<HTMLElement>(".cp-list-row:not([data-ended])")) {
        const bar = row.querySelector("progress");
        if (bar === null || row.querySelector('[aria-busy="true"]') !== null) {
          continue;
        }
        jobs.progress(row, bar.value + 1);
        if (bar.value === bar.max) {
          const kind = row.querySelector('[data-part="kind"]')?.textContent ?? "A job";
          jobs.end(row, {
            words: "Finished",
            tone: "success",
            cause: `All ${String(bar.max)} done`,
            said: `${kind} finished`,
          });
        }
      }
    }, 700);
  };
  const run = list.parentElement?.querySelector<HTMLButtonElement>("[data-jobs-run]");
  run?.addEventListener("click", () => {
    if (run.getAttribute("aria-disabled") === "true") {
      return;
    }
    run.setAttribute("aria-disabled", "true");
    step();
  });
  const more = list.querySelector<HTMLButtonElement>(".cp-list-foot > button");
  if (more === null || !(template instanceof HTMLElement)) {
    return;
  }
  enhanceLoadMore(more, {
    load: async (signal) => {
      await after(600, signal);
      const added = Array.from({ length: 3 }, () => template.cloneNode(true) as HTMLElement);
      for (const item of added) {
        jobs.progress(item, 0);
      }
      return { items: added, more: false };
    },
    words: { count: (n) => (n === 1 ? "1 more job" : `${String(n)} more jobs`) },
  });
}
const jobList = document.getElementById("jobs");
if (jobList !== null) {
  wireJobs(jobList);
}

// A row's Download settles into its result; the one marked
// data-outcome="fail" fails once, and its Retry then succeeds; the one
// marked data-outcome="final" fails for good, with no Retry.
class Gone extends Error {}
for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-outcome]")) {
  const final = button.dataset["outcome"] === "final";
  let fails = button.dataset["outcome"] === "fail";
  enhanceOutcome(button, {
    run: async (signal) => {
      await after(1400, signal);
      if (final) {
        throw new Gone("The provider removed this release.");
      }
      if (fails) {
        fails = false;
        throw new Error("The provider timed out.");
      }
      return { href: "#table", words: "Downloaded · Pinned" };
    },
    retryable: (reason) => !(reason instanceof Gone),
    words: {
      busy: "Downloading…",
      said: () => "Downloaded and pinned.",
      failedSaid: (reason) =>
        reason instanceof Gone
          ? "Download failed: the provider removed this release."
          : "Download failed: the provider timed out.",
    },
  });
}

// Mute and Add triage settle into words with Undo; Add triage's first Undo
// is refused once, so its failure shows above Undo.
for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-outcome-undo]")) {
  const triage = button.dataset["outcomeUndo"] === "triage";
  let refuse = triage;
  enhanceOutcome(button, {
    run: async (signal) => {
      await after(900, signal);
      const undo = async (undoSignal: AbortSignal): Promise<void> => {
        await after(700, undoSignal);
        if (refuse) {
          refuse = false;
          throw new Error("GitHub refused the change. Try again.");
        }
      };
      return triage
        ? { href: "#cards", words: "Added triage", undo }
        : { words: "Muted until a new push", undo };
    },
    words: { busy: triage ? "Adding…" : "Muting…" },
  });
}

/** httpwire's refusal of a press while the act's first press is unseen,
 *  sent two minutes ago under a 30-minute bound. */
class Unresolved extends Error {
  readonly code = "action_unresolved";
  readonly detail = { since: new Date(Date.now() - 120_000).toISOString() };
  readonly retryAfterMs = 28 * 60_000;
}

/** A press whose answer was lost, so it may have run. */
class Lost extends Error {}

// Each row stands in for an app's record of its re-run, which `check` reads
// and the feed's timer moves, as outcome.md's app does. "lost" and "bound"
// lose the press's answer though GitHub got it: "lost" then sees the run,
// and "bound" passes the bound and offers the act again. "refused" meets
// another tab's press still on its way.
for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-outcome-wait]")) {
  const kind = button.dataset["outcomeWait"];
  const facts = (since: Date): OutcomeWait => ({
    act: "Re-run",
    by: kind === "refused" ? "Ana" : "you",
    since,
    waitingFor: "GitHub to show it",
    nextCheck: new Date(Date.now() + 120_000),
  });
  let record: OutcomeWait | OutcomeResult | undefined =
    kind === "refused" ? facts(new Date(Date.now() - 120_000)) : undefined;
  const draw = (): void => {
    if (record === undefined) {
      outcome.rest();
    } else if ("words" in record) {
      outcome.succeed(record);
    } else {
      outcome.wait(record);
    }
  };
  const outcome: Outcome = enhanceOutcome(button, {
    run: async (signal) => {
      await after(1400, signal);
      if (kind === "refused") {
        throw new Unresolved("The act's first press is still on its way.");
      }
      if (record !== undefined) {
        return { href: "#table", words: "Run 302" };
      }
      const sent = facts(new Date());
      record = sent;
      setTimeout(
        () => {
          record =
            kind === "bound" ? { ...sent, overdue: true } : { href: "#table", words: "Run 413" };
          draw();
        },
        kind === "bound" ? 4000 : 8000,
      );
      throw new Lost("GitHub did not answer.");
    },
    mayHaveRun: (reason) => reason instanceof Lost,
    check: async (signal) => {
      await after(300, signal);
      draw();
    },
    words: {
      busy: "Re-running…",
      again: "Re-run again",
      checking: "Checking whether the re-run was sent",
    },
  });
}
