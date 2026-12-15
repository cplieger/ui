import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { dateWords } from "../../core/format/intl.js";
import { markReplaced } from "./thread.js";
import { copyInto, frame } from "../../core/test-helpers/frame.js";
import { sameValueWrites } from "../../core/test-helpers/writes.js";

interface Comment {
  readonly at: string;
  readonly replaced_at?: string;
}

let replacedAt = "";

// The comment the reader read an earlier version of, from the gallery's
// copy of the server's wire shapes.
beforeAll(async () => {
  const data = (await (
    await fetch(new URL("../../../gallery/data/thread.json", import.meta.url))
  ).json()) as { post: { items: Comment[] } };
  replacedAt = data.post.items.find((c) => c.replaced_at !== undefined)?.replaced_at ?? "";
});

afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.removeAttribute("lang");
});

function message(end: readonly string[] = ["time"]): HTMLLIElement {
  const li = document.createElement("li");
  const row = document.createElement("div");
  row.className = "cp-list-row";
  const stack = document.createElement("div");
  stack.className = "cp-cell-stack";
  stack.textContent = "codex";
  row.append(stack);
  if (end.length > 0) {
    const part = document.createElement("span");
    part.dataset["part"] = "end";
    for (const tag of end) {
      const el = document.createElement(tag);
      if (el instanceof HTMLTimeElement) {
        el.dateTime = "2026-12-12T15:52:00Z";
        el.textContent = "8m ago";
      } else {
        el.textContent = "read";
      }
      part.append(el);
    }
    row.append(part);
  }
  li.append(row);
  document.body.append(li);
  return li;
}

const marks = (li: Element) => li.querySelectorAll('[data-part="end"] > [data-part="replaced"]');

describe("markReplaced", () => {
  it("puts a Replaced time after the row's time, naming when", () => {
    const li = message(["time", "button"]);
    const at = Date.parse(replacedAt);
    markReplaced(li, at);
    const end = li.querySelector('[data-part="end"]') as HTMLElement;
    expect([...end.children].map((c) => c.localName)).toEqual(["time", "time", "button"]);
    const mark = end.children[1] as HTMLTimeElement;
    const exact = dateWords(at, "datetime", undefined);
    expect(mark.dataset["part"]).toBe("replaced");
    expect(mark.dateTime).toBe(new Date(at).toISOString());
    expect(mark.dataset["cpTip"]).toBe(exact);
    expect(mark.textContent).toBe(`Replaced ${exact}`);
    expect(mark.querySelector(".cp-visually-hidden")?.textContent).toBe(` ${exact}`);
  });

  it("writes no same-value part, tip or datetime when it marks an end again at the same time", async () => {
    const li = message(["time"]);
    const at = Date.parse(replacedAt);
    markReplaced(li, at);
    const writes = await sameValueWrites(li, () => {
      markReplaced(li, at);
    }, ["data-part", "data-cp-tip", "datetime"]);
    expect(writes).toEqual([]);
  });

  it("leads an end that holds no time", () => {
    const li = message(["button"]);
    markReplaced(li.firstElementChild as Element, new Date(replacedAt));
    const end = li.querySelector('[data-part="end"]') as HTMLElement;
    expect([...end.children].map((c) => c.getAttribute("data-part") ?? c.localName)).toEqual([
      "replaced",
      "button",
    ]);
  });

  it("rewrites its one mark on a second call, and takes it away for null", () => {
    const li = message();
    markReplaced(li, Date.parse(replacedAt));
    markReplaced(li, Date.parse("2026-12-12T15:59:00Z"));
    expect(marks(li)).toHaveLength(1);
    expect((marks(li)[0] as HTMLTimeElement).dateTime).toBe("2026-12-12T15:59:00.000Z");
    markReplaced(li, null);
    expect(marks(li)).toHaveLength(0);
    expect(li.querySelector("time")?.textContent).toBe("8m ago");
  });

  it("writes the app's word, in the language around the row", () => {
    const li = message();
    li.lang = "fr";
    const at = Date.parse(replacedAt);
    markReplaced(li, at, { words: { replaced: "Remplacé" } });
    const mark = marks(li)[0] as HTMLTimeElement;
    expect(mark.textContent).toBe(`Remplacé ${dateWords(at, "datetime", "fr")}`);
    markReplaced(li, at, { locale: "de" });
    expect((marks(li)[0] as HTMLTimeElement).dataset["cpTip"]).toBe(
      dateWords(at, "datetime", "de"),
    );
  });

  it("takes the page's language for a row with none around it", () => {
    document.documentElement.lang = "de";
    const li = message();
    li.remove();
    const at = Date.parse(replacedAt);
    markReplaced(li, at);
    expect((marks(li)[0] as HTMLTimeElement).dataset["cpTip"]).toBe(
      dateWords(at, "datetime", "de"),
    );
  });

  it("throws before writing for an invalid date or a row with no end", () => {
    const li = message();
    expect(() => {
      markReplaced(li, Number.NaN);
    }).toThrow(TypeError);
    expect(() => {
      markReplaced(li, new Date("not a date"));
    }).toThrow(TypeError);
    expect(() => {
      markReplaced(li, 1e20);
    }).toThrow(TypeError);
    expect(marks(li)).toHaveLength(0);
    expect(() => {
      markReplaced(message([]), Date.parse(replacedAt));
    }).toThrow(TypeError);
  });
});

describe("markReplaced in a second document", () => {
  it("takes its own page's language for a row with none around it", () => {
    const { doc } = frame();
    doc.documentElement.lang = "de";
    const li = copyInto(doc, message());
    li.remove();
    const at = Date.parse(replacedAt);
    markReplaced(li, at);
    expect((marks(li)[0] as HTMLTimeElement).dataset["cpTip"]).toBe(
      dateWords(at, "datetime", "de"),
    );
  });
});
