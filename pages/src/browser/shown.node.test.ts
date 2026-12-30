import { textOf, type Thing } from "@cplieger/ui/list";
import { describe, expect, test } from "vitest";

import type { From, Show, Shown } from "../plan.ts";
import { thingOf, type App } from "./shown.ts";

const app: App = {
  words: {
    "values.state.open": "Open",
    "values.state.shut": "Shut",
    "pages.film.found": "{title} of {year}",
    "pages.film.runs": "{n, plural, one {# run} other {# runs}}",
    "pages.film.why.old": "Too old, {title}",
  },
  looks: { state: { open: { tone: "success" }, shut: { icon: "lock" } } },
  href: ({ page }) => `/${page}`,
};
const row = {
  title: "Heat",
  year: 1995,
  state: "open",
  why: "old",
  runs: 1200,
  site: "https://films.example/heat",
  none: "",
  tags: ["crime", "city", "night"],
  parts: [{ name: "One" }, { name: "" }, { name: "Two" }],
};
const field = (name: string): From => ({ from: "field", at: `/${name}` });
const plain = (name: string): Shown => ({ value: field(name), show: "plain" });
const shows = (part: Shown): unknown => thingOf(part, { row }, app);

describe("a value", () => {
  test.each<[Show, string | number | boolean, unknown]>([
    ["plain", 1995, "1995"],
    ["plain", true, "true"],
    ["count", 1200, "1,200"],
    ["count", "many", "many"],
    ["bytes", 1_500_000, "1.5\u00A0MB"],
    ["percent", 0.25, "25%"],
    ["ago", "2026-12-29T10:00:00Z", { at: Date.UTC(2026, 11, 29, 10) }],
    ["ago", "soon", "soon"],
    ["code", "a b", { code: "a b" }],
    ["short", "0123456789", { code: "0123456" }],
  ])("as %s: %j", (show, value, thing) => {
    expect(thingOf({ value: { from: "is", value }, show }, {}, app)).toEqual(thing);
  });

  test("a day is the day that is written, wherever the reader is", () => {
    const day = (value: string): unknown =>
      thingOf({ value: { from: "is", value }, show: "day" }, {}, app);
    expect(day("2026-12-29")).toBe(day("2026-12-29T12:00:00"));
  });

  test("of a fixed list is its word in its look", () => {
    const state = { value: field("state"), show: "word", words: "values.state" } as const;
    expect(shows(state)).toBe("Open");
    expect(shows({ ...state, looks: "state" })).toEqual({ state: "Open", tone: "success" });
    expect(shows({ ...state, looks: "state", show: "icon" })).toBe("Open");
    const shut = { ...state, value: { from: "is", value: "shut" }, looks: "state" } as const;
    expect(shows(shut)).toEqual({ state: "Shut", icon: "lock" });
    expect(shows({ ...shut, show: "icon" })).toEqual({ icon: "lock" });
  });

  test("that is newer than the page is written as it is", () => {
    const value = { from: "is", value: "torn" } as const;
    expect(shows({ value, show: "word", words: "values.state", looks: "state" })).toBe("torn");
  });

  test("that is secret is never written", () => {
    expect(() => shows({ value: field("title"), show: "secret" })).toThrow(TypeError);
  });
});

describe("what stands there instead", () => {
  test("where a value is missing", () => {
    expect(shows(plain("none"))).toBeUndefined();
    expect(shows({ ...plain("none"), else: plain("title") })).toBe("Heat");
  });

  test("where the condition does not hold", () => {
    const when = [{ value: field("state"), is: "shut" }];
    expect(shows({ ...plain("title"), when })).toBeUndefined();
    expect(shows({ ...plain("title"), when, else: plain("year") })).toBe("1995");
  });
});

describe("a sentence", () => {
  test("is filled with what is shown", () => {
    const fill = { title: plain("title"), year: plain("year") };
    expect(shows({ words: "pages.film.found", fill })).toBe("Heat of 1995");
  });

  test("takes its form from the number and not from how it is written", () => {
    const fill = { n: { value: field("runs"), show: "count" } } as const;
    expect(shows({ words: "pages.film.runs", fill })).toBe("1,200 runs");
  });

  test("takes its form from the number that stands there instead", () => {
    const fewer = { value: { from: "is", value: 1 }, show: "count" } as const;
    const none = { value: field("none"), show: "count", else: fewer } as const;
    expect(shows({ words: "pages.film.runs", fill: { n: none } })).toBe("1 run");
    const when = [{ value: field("state"), is: "shut" }];
    const shut = { value: field("runs"), show: "count", when, else: fewer } as const;
    expect(shows({ words: "pages.film.runs", fill: { n: shut } })).toBe("1 run");
  });

  test("is chosen by a value, and is none where that is missing", () => {
    const why = { words: "pages.film.why", fill: { title: plain("title") } };
    expect(shows({ ...why, by: field("why") })).toBe("Too old, Heat");
    expect(shows({ ...why, by: field("none"), else: plain("year") })).toBe("1995");
  });
});

describe("a list in a row", () => {
  test("stands with commas, and what is left out is counted", () => {
    const tags = { each: "/tags", of: "self" } as const;
    expect(shows(tags)).toBe("crime, city, night");
    expect(shows({ ...tags, most: 1 })).toBe("crime +2");
  });

  test("of nothing but gaps is nothing", () => {
    const gaps = { each: "/tags", of: "self", else: plain("title") } as const;
    expect(thingOf(gaps, { row: { title: "Heat", tags: [null, ""] } }, app)).toBe("Heat");
    expect(thingOf(gaps, { row: { title: "Heat", tags: [null, "city"] } }, app)).toBe("city");
  });

  test("is one thing among others, so nobody puts a second comma in", () => {
    const go = { page: "film", with: {} };
    const links = shows({ each: "/parts", of: { ...plain("name"), go } });
    expect(textOf(links as Thing, ", ")).toBe("One, Two");
    expect(links).toEqual([[{ text: "One", href: "/film" }, ", ", { text: "Two", href: "/film" }]]);
  });

  test("leaves out what shows nothing, and is nothing without the rest", () => {
    expect(shows({ each: "/parts", of: plain("name") })).toBe("One, Two");
    expect(shows({ each: "/parts", of: plain("none"), else: plain("title") })).toBe("Heat");
  });
});

describe("a way to somewhere", () => {
  test("holds the words of what is shown", () => {
    const go = { page: "film", with: {} };
    const state: Shown = {
      value: field("state"),
      show: "word",
      words: "values.state",
      looks: "state",
    };
    expect(shows({ ...plain("title"), go })).toEqual({ text: "Heat", href: "/film" });
    expect(shows({ ...state, go })).toEqual({ text: "Open", href: "/film" });
  });

  test("outside is none where there is no address", () => {
    expect(shows({ ...plain("title"), link: "/site" })).toEqual({ text: "Heat", out: row.site });
    expect(shows({ ...plain("title"), link: "/none" })).toBe("Heat");
  });
});
