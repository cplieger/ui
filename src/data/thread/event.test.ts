import { beforeAll, describe, expect, it, onTestFinished } from "vitest";
import { cdp, server } from "vitest/browser";

import { dateWords } from "../../core/format/intl.js";
import { reported } from "../../feedback/test-helpers/reported.js";
import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";
import { eventRow, type EventWord, type EventWords, type ThreadEvent } from "./thread.js";

interface Wire {
  readonly at: string;
  readonly status: string;
  readonly actor?: { readonly name: string };
  readonly to?: { readonly name: string };
}

type Status = ThreadEvent & { readonly to?: string };

let wire: readonly Wire[] = [];
let statuses: readonly string[] = [];

// One status post per code, from the gallery's copy of the server's wire
// shapes, as an app maps them onto events.
beforeAll(async () => {
  const data = (await (
    await fetch(new URL("../../../gallery/data/thread.json", import.meta.url))
  ).json()) as { events: Wire[]; statuses: string[] };
  wire = data.events;
  statuses = data.statuses;
});

useSystemSheet({ still: true });

const toEvent = (w: Wire): Status => ({
  code: w.status,
  at: Date.parse(w.at),
  ...(w.actor === undefined ? {} : { actor: w.actor.name }),
  ...(w.to === undefined ? {} : { to: w.to.name }),
});

// An app's table: one entry per code, some with a glyph of their own.
const words: EventWords<Status> = {
  opened: { tone: "neutral", words: "Opened" },
  drafted: { tone: "neutral", icon: "pencil", words: "Drafted" },
  promoted: { tone: "neutral", words: "Promoted" },
  ready: { tone: "success", words: "Ready" },
  taken: { tone: "neutral", icon: "lock", words: "Taken" },
  given: { tone: "neutral", icon: "lock", words: (e) => `Given to ${e.to ?? ""}` },
  started: { tone: "neutral", icon: "play", words: "Started" },
  unowned: { tone: "warning", words: "Unowned" },
  draft_due: { tone: "warning", icon: "clock", words: "Draft due" },
  done: { tone: "success", words: "Done" },
  dropped: { tone: "danger", words: "Dropped" },
  poll_reached: { tone: "success", words: "Poll reached" },
  poll_closed: { tone: "neutral", words: "Poll closed" },
};

function entryOf(code: string): EventWord<Status> {
  const entry = words[code];
  if (entry === undefined) {
    throw new Error(`no words for ${code}`);
  }
  return entry;
}

const row = (li: HTMLLIElement) => q(li, ':scope > .cp-list-row[data-variant="event"]');
const state = (li: HTMLLIElement) => q(li, ".cp-state");

describe("eventRow", () => {
  it("writes one line per status: its state, its actor and its time", () => {
    expect(wire.map((w) => w.status)).toEqual(statuses);
    for (const w of wire) {
      const li = eventRow(toEvent(w), { events: words });
      const entry = entryOf(w.status);
      expect(li.localName).toBe("li");
      const r = row(li);
      expect([...r.children].map((c) => c.className || c.getAttribute("data-part"))).toEqual([
        "cp-cell-stack",
        "end",
      ]);
      const s = state(li);
      expect(s.dataset["tone"]).toBe(entry.tone);
      const icon = q(s, ":scope > .cp-icon");
      expect(icon.getAttribute("aria-hidden")).toBe("true");
      expect(icon.dataset["cpIcon"]).toBe(
        entry.icon ??
          {
            neutral: "info",
            success: "circle-check",
            warning: "triangle-alert",
            danger: "circle-x",
          }[entry.tone],
      );
      expect(s.textContent).toBe(
        typeof entry.words === "string" ? entry.words : `Given to ${w.to?.name ?? ""}`,
      );
      const actor = li.querySelector('[data-part="actor"]');
      if (w.actor === undefined) {
        expect(actor).toBeNull();
      } else {
        expect(actor?.localName).toBe("bdi");
        expect(actor?.textContent).toBe(w.actor.name);
        expect(actor?.previousElementSibling).toBe(s);
      }
      const time = q(li, ':scope > .cp-list-row > [data-part="end"] > time') as HTMLTimeElement;
      expect(time.dateTime).toBe(new Date(Date.parse(w.at)).toISOString());
      expect(time.dataset["cpTip"]).toBeTruthy();
      expect(time.textContent).toContain(time.dataset["cpTip"]);
    }
  });

  it("reads a given status's words from its own facts", () => {
    const given = wire.find((w) => w.status === "given");
    const li = eventRow(toEvent(given as Wire), { events: words });
    expect(state(li).textContent).toBe("Given to codex");
    expect(q(li, ".cp-cell-stack > p").textContent).toBe("Given to codex by kiro");
  });

  it("names the actor in the app's eventBy words, the name isolated where they hold it", () => {
    const given = toEvent(wire.find((w) => w.status === "given") as Wire);
    const li = eventRow(given, {
      events: words,
      words: { eventBy: (name) => `par ${name}, en direct` },
    });
    expect(q(li, ".cp-cell-stack > p").textContent).toBe("Given to codex par kiro, en direct");
    expect(q(li, '[data-part="actor"]').textContent).toBe("kiro");
    const short = eventRow({ code: "done", at: 0, actor: "b" }, { events: words });
    expect(q(short, '[data-part="actor"]').previousSibling?.textContent).toBe("by ");
    const unnamed = eventRow(
      { code: "done", at: 0, actor: "kiro" },
      { events: words, words: { eventBy: () => "by a teammate" } },
    );
    expect(unnamed.querySelector('[data-part="actor"]')).toBeNull();
    expect(q(unnamed, ".cp-cell-stack > p").textContent).toBe("Done by a teammate");
  });

  it("names the actor in the default words when the app's eventBy throws, and reports the throw", () => {
    const errors = reported();
    const thrown = new Error("no words");
    const li = eventRow(
      { code: "done", at: 0, actor: "kiro" },
      {
        events: words,
        words: {
          eventBy: () => {
            throw thrown;
          },
        },
      },
    );
    expect(q(li, ".cp-cell-stack > p").textContent).toBe("Done by kiro");
    expect(q(li, '[data-part="actor"]').textContent).toBe("kiro");
    expect(errors).toEqual([thrown]);
  });

  it("says a code the table lacks in the default words, neutral", () => {
    for (const code of ["reopened", "constructor", "__proto__"]) {
      const li = eventRow({ code, at: Date.now() }, { events: words });
      expect(state(li).dataset["tone"]).toBe("neutral");
      expect(q(state(li), ".cp-icon").dataset["cpIcon"]).toBe("info");
      expect(state(li).textContent).toBe("Updated");
    }
    const li = eventRow(
      { code: "reopened", at: Date.now() },
      {
        events: words,
        words: { otherEvent: "Changed" },
      },
    );
    expect(state(li).textContent).toBe("Changed");
  });

  it("says the default words when the app's words throw, and reports the throw", () => {
    const thrown = new Error("no words");
    const errors = reported();
    const li = eventRow({ code: "boom", at: Date.now() } as ThreadEvent, {
      events: {
        boom: {
          tone: "danger",
          words: () => {
            throw thrown;
          },
        },
      },
    });
    expect(errors).toEqual([thrown]);
    expect(state(li).textContent).toBe("Updated");
    expect(state(li).dataset["tone"]).toBe("danger");
  });

  it("keeps an app tone that brings its glyph, and refuses one without", () => {
    const own: EventWords<ThreadEvent> = { held: { tone: "best", icon: "pin", words: "Held" } };
    const li = eventRow({ code: "held", at: 0 }, { events: own });
    expect(state(li).dataset["tone"]).toBe("best");
    expect(q(state(li), ".cp-icon").dataset["cpIcon"]).toBe("pin");
    expect(() =>
      eventRow({ code: "held", at: 0 }, { events: { held: { tone: "best", words: "Held" } } }),
    ).toThrow(TypeError);
  });

  it("refuses a time that is not a date", () => {
    for (const at of [Number.NaN, 8.64e15 + 1, new Date("never")]) {
      expect(() => eventRow({ code: "done", at }, { events: words })).toThrow(TypeError);
    }
  });

  it("writes the time in the given language", () => {
    const at = Date.parse((wire[0] as Wire).at);
    const fr = q(eventRow(toEvent(wire[0] as Wire), { events: words, locale: "fr" }), "time");
    const en = q(eventRow(toEvent(wire[0] as Wire), { events: words, locale: "en" }), "time");
    expect(fr.dataset["cpTip"]).toBe(dateWords(at, "datetime", "fr"));
    expect(fr.dataset["cpTip"]).not.toBe(en.dataset["cpTip"]);
  });
});

describe("an event row among message cards", () => {
  const list = (theme: "light" | "dark") =>
    build(
      `<ol class="cp-list" data-surface="card" data-lines="wrap">
        <li><div class="cp-list-row" id="card"><div class="cp-cell-stack"><p><a href="#a">kiro</a></p><div class="cp-prose"><p>Merging now.</p></div></div><span data-part="end"><time>3m ago</time></span></div></li>
        <li id="slot"></li>
      </ol>`,
      theme,
    );

  for (const theme of ["light", "dark"] as const) {
    it(`takes no card fill and one line's height, in the ${theme} theme`, () => {
      const host = list(theme);
      const li = eventRow(toEvent(wire[4] as Wire), { events: words });
      q(host, "#slot").replaceWith(li);
      const ev = row(li);
      const card = q(host, "#card");
      expect(getComputedStyle(card).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
      expect(getComputedStyle(ev).backgroundColor).toBe("rgba(0, 0, 0, 0)");
      expect(getComputedStyle(ev).paddingInlineStart).toBe(
        getComputedStyle(card).paddingInlineStart,
      );
      const time = q(li, "time");
      // One line: the state, the actor and the time share the row's height.
      const line = Math.max(state(li).offsetHeight, time.offsetHeight);
      expect(ev.getBoundingClientRect().height).toBeLessThan(line + 12);
      expect(
        Math.abs(state(li).getBoundingClientRect().top - ev.getBoundingClientRect().top),
      ).toBeLessThan(12);
    });
  }

  it.skipIf(server.browser !== "chromium")("draws no card outline in forced colours", async () => {
    await cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: "forced-colors", value: "active" }],
    });
    onTestFinished(async () => {
      await cdp().send("Emulation.setEmulatedMedia", { features: [] });
    });
    const host = list("light");
    const li = eventRow(toEvent(wire[4] as Wire), { events: words });
    q(host, "#slot").replaceWith(li);
    expect(getComputedStyle(q(host, "#card")).outlineStyle).toBe("solid");
    expect(getComputedStyle(row(li)).outlineStyle).toBe("none");
  });
});
