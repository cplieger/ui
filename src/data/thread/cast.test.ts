import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { rollText } from "../../core/roll/roll.js";
import { attributeWrites } from "../../core/test-helpers/writes.js";
import { installAnnouncer } from "../../feedback/announce/announce.js";
import { reported } from "../../feedback/test-helpers/reported.js";
import { useSystemSheet } from "../../system/test-helpers/css.js";
import { loadPolls } from "./test-helpers/polls.js";
import { enhancePollCast, type Ballot, type ThreadPoll } from "./thread.js";
import { copyInto, frame } from "../../core/test-helpers/frame.js";

let life = new AbortController();
let open: ThreadPoll;
let body = "";
let won: ThreadPoll;
// The open poll before the reader cast a ballot.
let fresh: ThreadPoll;

beforeAll(async () => {
  ({ open, body, won } = await loadPolls());
  const { mine: _, ...rest } = open;
  fresh = rest;
});

useSystemSheet({ still: true });

beforeEach(() => {
  installAnnouncer({ signal: life.signal });
});

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

function form(): HTMLFormElement {
  const el = document.createElement("form");
  el.className = "cp-form";
  document.body.append(el);
  return el;
}

const radios = (f: Element) => [...f.querySelectorAll<HTMLInputElement>("fieldset input")];
const area = (f: Element) => f.querySelector("textarea") as HTMLTextAreaElement;
const button = (f: Element) => f.querySelector('button[type="submit"]') as HTMLButtonElement;
const words = (f: Element) => rollText(button(f).querySelector(".cp-roll") as HTMLElement);
const notice = (f: Element) => f.querySelector(":scope > .cp-notice") as HTMLElement;
const polite = () => document.querySelector('[aria-live="polite"]')?.textContent;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A cast whose re-read the test gives. */
function pending() {
  let answer: (poll: ThreadPoll) => void = () => undefined;
  let fail: (reason: unknown) => void = () => undefined;
  const ballots: Ballot[] = [];
  return {
    run: (ballot: Ballot) => {
      ballots.push(ballot);
      return new Promise<ThreadPoll>((resolve, reject) => {
        answer = resolve;
        fail = reject;
      });
    },
    answer: (poll: ThreadPoll) => {
      answer(poll);
    },
    fail: (reason: unknown) => {
      fail(reason);
    },
    ballots,
  };
}

const committed = (choice: string, replaceBy?: number): ThreadPoll => ({
  ...fresh,
  mine: { choice, ...(replaceBy === undefined ? {} : { replaceBy }) },
});

describe("enhancePollCast", () => {
  it("writes a choice row per option, the reason and one primary Cast", () => {
    const f = form();
    enhancePollCast(f, fresh, { cast: pending().run, signal: life.signal });
    expect(f.hidden).toBe(false);
    expect(f.noValidate).toBe(true);
    expect(notice(f).matches('.cp-notice[data-tone="danger"]')).toBe(true);
    expect(notice(f).hidden).toBe(true);
    const set = f.querySelector("fieldset.cp-choices") as HTMLFieldSetElement;
    expect(set.querySelector(":scope > legend.cp-label")?.textContent).toBe("Your choice");
    const rows = [...set.querySelectorAll(":scope > label.cp-list-row")];
    expect(rows.map((r) => r.textContent)).toEqual(["newest", "oldest", "either"]);
    expect(radios(f).map((r) => [r.type, r.value, r.checked])).toEqual([
      ["radio", "newest", false],
      ["radio", "oldest", false],
      ["radio", "either", false],
    ]);
    expect(new Set(radios(f).map((r) => r.name)).size).toBe(1);
    expect(radios(f).every((r) => r.matches(".cp-radio"))).toBe(true);
    expect(area(f).matches("textarea.cp-input")).toBe(true);
    expect(area(f).labels[0]?.textContent).toBe("Your reason");
    expect(f.querySelector(".cp-textarea-count")).toBeNull();
    expect(button(f).dataset["variant"]).toBe("primary");
    expect(f.querySelectorAll("button")).toHaveLength(1);
    expect(words(f)).toBe("Cast your ballot");
  });

  it("opens holding the reader's ballot, to replace while the server allows it", () => {
    const f = form();
    const poll = { ...open, mine: { ...open.mine, choice: "oldest", body } } as ThreadPoll;
    enhancePollCast(f, poll, { cast: pending().run, signal: life.signal });
    expect(radios(f).map((r) => r.checked)).toEqual([false, true, false]);
    expect(area(f).value).toBe(body);
    expect(words(f)).toBe("Replace your ballot");
  });

  it("holds only the words Your ballot is in once the ballot can no longer be replaced", () => {
    const f = form();
    enhancePollCast(f, fresh, { cast: pending().run, signal: life.signal });
    enhancePollCast(f, committed("newest"), { cast: pending().run, signal: life.signal });
    expect(f.hidden).toBe(false);
    expect(f.querySelector("fieldset, textarea, button")).toBeNull();
    expect(f.querySelector(':scope > p[data-part="cast"]')?.textContent).toBe("Your ballot is in");
  });

  it("offers nothing, hidden, for a closed poll", () => {
    const f = form();
    enhancePollCast(f, won, { cast: pending().run, signal: life.signal });
    expect(f.hidden).toBe(true);
    expect(f.childElementCount).toBe(0);
  });

  it("counts the reason against the app's limit", () => {
    const f = form();
    enhancePollCast(f, fresh, { cast: pending().run, reason: { max: 10 }, signal: life.signal });
    const count = f.querySelector(".cp-textarea-count") as HTMLElement;
    expect(count.textContent).toBe("0 / 10");
    expect(area(f).getAttribute("aria-describedby")).toContain(count.id);
  });

  it("asks for a choice, and casts nothing, when none is chosen", async () => {
    const f = form();
    const c = pending();
    enhancePollCast(f, fresh, { cast: c.run, signal: life.signal });
    button(f).click();
    await wait(50);
    expect(c.ballots).toEqual([]);
    const [first] = radios(f);
    expect(first?.getAttribute("aria-invalid")).toBe("true");
    const error = document.getElementById(first?.getAttribute("aria-describedby") ?? "");
    expect(error?.textContent).toBe("Choose one to cast your ballot.");
    expect(error?.hidden).toBe(false);
    expect(document.activeElement).toBe(first);
  });

  it("asks for a shorter reason, and casts nothing, past the limit", async () => {
    const f = form();
    const c = pending();
    enhancePollCast(f, fresh, { cast: c.run, reason: { max: 10 }, signal: life.signal });
    radios(f)[0]?.click();
    area(f).value = "Newest first, always.";
    button(f).click();
    await wait(50);
    expect(c.ballots).toEqual([]);
    expect(area(f).getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(area(f));
    expect(f.querySelector(".cp-field-error:not([hidden])")?.textContent).toBe(
      "Shorten your reason to send it.",
    );
  });

  it("stays pending until the re-read holds the ballot, then offers to replace it", async () => {
    const f = form();
    const c = pending();
    enhancePollCast(f, fresh, { cast: c.run, signal: life.signal });
    radios(f)[1]?.click();
    area(f).value = "Top to bottom.";
    button(f).click();
    await wait(200);
    expect(c.ballots).toEqual([{ choice: "oldest", body: "Top to bottom.", replace: false }]);
    expect(button(f).getAttribute("aria-busy")).toBe("true");
    button(f).click();
    await wait(50);
    expect(c.ballots).toHaveLength(1);
    c.answer(committed("oldest", Date.now() + 3_600_000));
    await wait(450);
    expect(button(f).hasAttribute("aria-busy")).toBe(false);
    expect(words(f)).toBe("Replace your ballot");
    expect(radios(f).map((r) => r.checked)).toEqual([false, true, false]);
    await expect.poll(polite).toBe("Your ballot is in");
  });

  it("sends a replace while it offers one", async () => {
    const f = form();
    const c = pending();
    enhancePollCast(f, open, { cast: c.run, signal: life.signal });
    radios(f)[2]?.click();
    button(f).click();
    await wait(50);
    expect(c.ballots).toEqual([{ choice: "either", body: "", replace: true }]);
  });

  it("puts Your ballot is in, focused, in the form's place once the re-read leaves no replace window", async () => {
    const f = form();
    const c = pending();
    enhancePollCast(f, open, { cast: c.run, signal: life.signal });
    radios(f)[2]?.click();
    button(f).focus();
    button(f).click();
    await wait(50);
    c.answer(committed("either"));
    await wait(100);
    const line = f.querySelector(':scope > p[data-part="cast"]');
    expect(line?.textContent).toBe("Your ballot is in");
    expect(f.querySelector("fieldset")).toBeNull();
    expect(document.activeElement).toBe(line);
  });

  it("says the cast failed when the re-read lacks the ballot", async () => {
    const f = form();
    const c = pending();
    enhancePollCast(f, fresh, { cast: c.run, signal: life.signal });
    radios(f)[0]?.click();
    button(f).click();
    await wait(50);
    c.answer(fresh);
    await wait(100);
    expect(notice(f).hidden).toBe(false);
    expect(notice(f).textContent).toBe("Could not cast your ballot. Try again.");
    expect(document.activeElement).toBe(notice(f));
    expect(words(f)).toBe("Cast your ballot");
  });

  it("shows the app's words for what the cast rejected with, and clears them on the next try", async () => {
    const f = form();
    const c = pending();
    enhancePollCast(f, fresh, {
      cast: c.run,
      words: { castFailed: (reason) => `Refused: ${String(reason)}` },
      signal: life.signal,
    });
    radios(f)[0]?.click();
    button(f).click();
    await wait(50);
    c.fail("poll_closed");
    await wait(100);
    expect(notice(f).textContent).toBe("Refused: poll_closed");
    button(f).click();
    await wait(50);
    expect(notice(f).hidden).toBe(true);
    expect(c.ballots).toHaveLength(2);
  });

  it("says the default when the app's failure words throw, and reports the throw", async () => {
    const errors = reported();
    const thrown = new Error("no words");
    const f = form();
    const c = pending();
    enhancePollCast(f, fresh, {
      cast: c.run,
      words: {
        castFailed: () => {
          throw thrown;
        },
      },
      signal: life.signal,
    });
    radios(f)[0]?.click();
    button(f).click();
    await wait(50);
    c.fail(new Error("offline"));
    await wait(100);
    expect(notice(f).textContent).toBe("Could not cast your ballot. Try again.");
    expect(errors).toEqual([thrown]);
  });

  it("heads the summary in the default words when the app's throw, and reports the throw", async () => {
    const errors = reported();
    const thrown = new Error("no words");
    const f = form();
    const c = pending();
    enhancePollCast(f, fresh, {
      cast: c.run,
      reason: { max: 10 },
      words: {
        castFix: () => {
          throw thrown;
        },
      },
      signal: life.signal,
    });
    area(f).value = "Newest first, always.";
    button(f).click();
    await wait(50);
    expect(c.ballots).toEqual([]);
    const heading = f.querySelector(":scope > .cp-notice:not([hidden]) strong");
    expect(heading?.textContent).toBe("2 fields need a fix before your ballot is cast");
    expect(f.querySelectorAll(".cp-field-error:not([hidden])")).toHaveLength(2);
    expect(errors).toEqual([thrown]);
  });

  it("gives way to Your ballot is in when the replace window passes with the form open", async () => {
    const f = form();
    const c = pending();
    enhancePollCast(f, committed("oldest", Date.now() + 50), { cast: c.run, signal: life.signal });
    expect(words(f)).toBe("Replace your ballot");
    button(f).focus();
    await wait(150);
    const line = f.querySelector(':scope > p[data-part="cast"]');
    expect(line?.textContent).toBe("Your ballot is in");
    expect(f.querySelector("fieldset, textarea, button")).toBeNull();
    expect(document.activeElement).toBe(line);
  });

  it("opens as Your ballot is in for a ballot whose replace window has passed", () => {
    const f = form();
    enhancePollCast(f, committed("oldest", Date.now() - 1), {
      cast: pending().run,
      signal: life.signal,
    });
    expect(f.querySelector("fieldset, textarea, button")).toBeNull();
    expect(f.querySelector(':scope > p[data-part="cast"]')?.textContent).toBe("Your ballot is in");
  });

  it("lets a cast under way when the window passes settle, then gives way", async () => {
    const f = form();
    const c = pending();
    enhancePollCast(f, committed("oldest", Date.now() + 100), { cast: c.run, signal: life.signal });
    radios(f)[0]?.click();
    button(f).click();
    await wait(200);
    expect(button(f).getAttribute("aria-busy")).toBe("true");
    c.answer(committed("newest"));
    await wait(450);
    expect(f.querySelector("fieldset, button")).toBeNull();
    expect(f.querySelector(':scope > p[data-part="cast"]')?.textContent).toBe("Your ballot is in");
  });

  it("says the new choice was not cast, focused, when a replace is refused past its window", async () => {
    const f = form();
    const c = pending();
    enhancePollCast(f, committed("oldest", Date.now() + 100), { cast: c.run, signal: life.signal });
    radios(f)[0]?.click();
    button(f).focus();
    button(f).click();
    await wait(200);
    c.fail("poll_closed");
    await wait(100);
    const line = f.querySelector(':scope > p[data-part="cast"]');
    expect(line?.textContent).toBe("Your new choice was not cast. Your earlier ballot stands.");
    expect(f.querySelector("fieldset, textarea, button")).toBeNull();
    expect(document.activeElement).toBe(line);
  });

  it("says the app's words when the re-read past the window still holds the earlier ballot", async () => {
    const f = form();
    const c = pending();
    enhancePollCast(f, committed("oldest", Date.now() + 100), {
      cast: c.run,
      words: { castReplaceRefused: "Votre ancien bulletin reste" },
      signal: life.signal,
    });
    radios(f)[0]?.click();
    button(f).click();
    button(f).blur();
    await wait(200);
    c.answer(committed("oldest"));
    await wait(450);
    expect(f.querySelector(':scope > p[data-part="cast"]')?.textContent).toBe(
      "Votre ancien bulletin reste",
    );
    await expect.poll(polite).toBe("Votre ancien bulletin reste");
  });

  it("keeps the form once ended, past its replace window", async () => {
    const f = form();
    const own = new AbortController();
    enhancePollCast(f, committed("oldest", Date.now() + 50), {
      cast: pending().run,
      signal: own.signal,
    });
    own.abort();
    await wait(150);
    expect(words(f)).toBe("Replace your ballot");
  });

  it("writes the app's words and option words", () => {
    const f = form();
    enhancePollCast(f, open, {
      cast: pending().run,
      option: (key) => key.toUpperCase(),
      words: { choose: "Votre choix", reason: "Pourquoi", replace: "Remplacer votre bulletin" },
      signal: life.signal,
    });
    expect(f.querySelector("legend")?.textContent).toBe("Votre choix");
    expect(area(f).labels[0]?.textContent).toBe("Pourquoi");
    expect([...f.querySelectorAll("label.cp-list-row")].map((r) => r.textContent)).toEqual([
      "NEWEST",
      "OLDEST",
      "EITHER",
    ]);
    expect(words(f)).toBe("Remplacer votre bulletin");
  });

  it("throws before writing for a poll the server could not have sent", () => {
    const f = form();
    expect(() => {
      enhancePollCast(f, { ...fresh, mine: { choice: "sideways" } }, { cast: pending().run });
    }).toThrow(TypeError);
    expect(f.childElementCount).toBe(0);
  });
});

describe("enhancePollCast in a second document", () => {
  it("puts Your ballot is in, focused, in the form's place", async () => {
    const { doc } = frame();
    const f = copyInto(doc, form());
    const c = pending();
    enhancePollCast(f, open, { cast: c.run, signal: life.signal });
    radios(f)[2]?.click();
    button(f).focus();
    button(f).click();
    await wait(50);
    c.answer(committed("either"));
    await wait(100);
    const line = f.querySelector(':scope > p[data-part="cast"]');
    expect(line?.textContent).toBe("Your ballot is in");
    expect(doc.activeElement).toBe(line);
  });
});

describe("enhancePollCast writes only what changed", () => {
  it("rewrites no default choice when a replace lands the choice it held", async () => {
    const f = form();
    const c = pending();
    enhancePollCast(f, open, { cast: c.run, signal: life.signal });
    const held = open.mine?.choice ?? "";
    button(f).click();
    await wait(50);
    const writes = await attributeWrites(f, async () => {
      c.answer(committed(held, Date.now() + 3_600_000));
      await wait(450);
    }, ["checked"]);
    expect(writes).toEqual([]);
  });

  it("rewrites no default reason when a replace lands the reason it held", async () => {
    const f = form();
    const c = pending();
    const held = open.mine?.choice ?? "";
    const poll = { ...open, mine: { ...open.mine, body } } as ThreadPoll;
    enhancePollCast(f, poll, { cast: c.run, signal: life.signal });
    button(f).click();
    await wait(50);
    expect(c.ballots).toEqual([{ choice: held, body, replace: true }]);
    // A textarea's default is its child text, so a write shows as a
    // childList record, not an attribute one.
    const records: MutationRecord[] = [];
    const watch = new MutationObserver((taken) => records.push(...taken));
    watch.observe(area(f), { childList: true, characterData: true, subtree: true });
    c.answer(committed(held, Date.now() + 3_600_000));
    await wait(450);
    records.push(...watch.takeRecords());
    watch.disconnect();
    expect(words(f)).toBe("Replace your ballot");
    expect(area(f).defaultValue).toBe(body);
    const text = (nodes: NodeList) => [...nodes].map((n) => n.textContent);
    expect(records.map((r) => [r.type, text(r.removedNodes), text(r.addedNodes)])).toEqual([]);
  });
});
