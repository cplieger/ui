import { describe, expect, it } from "vitest";
import { english } from "./words.en.js";
import { artificial, fill, parse, plainText, type Values } from "./words.js";

const say = (source: string, values: Values = {}, lang = "en"): string =>
  plainText(fill(source, values, lang));

describe("a sentence", () => {
  it("takes values, grouped only where it says number", () => {
    expect(say("{kind}, {year}", { kind: "Film", year: 1982 })).toBe("Film, 1982");
    expect(say("{n, number} of {m, number}", { n: 1200, m: 5500 })).toBe("1,200 of 5,500");
    expect(say("{n, number}", { n: 1200 }, "de")).toBe("1.200");
  });
  it("counts as the language counts", () => {
    const films = "{n, plural, =0 {no films} one {# film} other {# films}}";
    expect([0, 1, 2, 1000].map((n) => say(films, { n }))).toEqual([
      "no films",
      "1 film",
      "2 films",
      "1,000 films",
    ]);
    const polish = "{n, plural, one {# plik} few {# pliki} many {# plików} other {# pliku}}";
    expect([1, 3, 5, 22].map((n) => say(polish, { n }, "pl"))).toEqual([
      "1 plik",
      "3 pliki",
      "5 plików",
      "22 pliki",
    ]);
  });
  it("chooses by a word, and takes other for a word it does not know", () => {
    const s = "{state, select, done {It is done} other {It runs}}";
    expect(say(s, { state: "done" })).toBe("It is done");
    expect(say(s, { state: "new" })).toBe("It runs");
  });
  it("keeps a value as it came, whatever stands in it", () => {
    for (const v of ["<b>x</b>", "{year}", "<link>x</link>", "#", "}"]) {
      expect(say("Name: {name}", { name: v })).toBe(`Name: ${v}`);
    }
  });
  it("gives places as places, never as markup", () => {
    expect(fill("Read the <link>guide of {app}</link>.", { app: "<i>x</i>" }, "en")).toEqual([
      "Read the ",
      { place: "link", parts: ["guide of <i>x</i>"] },
      ".",
    ]);
    expect(fill("a <B>b</B> < c", {}, "en")).toEqual(["a <B>b</B> < c"]);
  });
  it("throws for a missing value instead of showing a hole", () => {
    expect(() => say("{a}")).toThrow("the value a is missing");
    expect(() => say("{n, plural, other {#}}")).toThrow("the value n is missing");
  });
  it.each([
    "{",
    "{a",
    "{a, plural, one {x}}",
    "}",
    "<link>x",
    "{A}",
    "{a, date}",
    "{n, plural, other {#}",
  ])("refuses %s", (bad) => {
    expect(() => parse(bad)).toThrow(SyntaxError);
  });
});

/** What a sentence needs and holds, for the check of a translation. */
function holes(source: string): {
  readonly values: Set<string>;
  readonly places: Set<string>;
} {
  const values = new Set<string>();
  const places = new Set<string>();
  const walk = (nodes: ReturnType<typeof parse>): void => {
    for (const n of nodes) {
      if (typeof n === "string" || "count" in n) {
        continue;
      }
      if ("value" in n) {
        values.add(n.value);
      } else if ("place" in n) {
        places.add(n.place);
        walk(n.nodes);
      } else {
        values.add(n.by);
        for (const c of n.cases.values()) {
          walk(c);
        }
      }
    }
  };
  walk(parse(source));
  return { values, places };
}

describe("the artificial languages", () => {
  const all = Object.entries(english);
  it("ask for the same values and places as the English", () => {
    for (const [, s] of all) {
      for (const lang of ["en-XA", "ar-XB"] as const) {
        expect(holes(artificial(s, lang))).toEqual(holes(s));
      }
    }
  });
  it("are at least 40 percent longer in en-XA", () => {
    // Values do not grow, so they are left out; the counted ones count to 5.
    const seen = (s: string): number =>
      say(s.replace(/\{[a-z_]+(, number)?\}/g, ""), { count: 5, total: 5, days: 5, min: 5, max: 5 })
        .length;
    for (const [key, s] of all) {
      expect(seen(artificial(s, "en-XA")), key).toBeGreaterThanOrEqual(seen(s) * 1.4);
    }
  });
});

describe("the library's own sentences", () => {
  it("can all be read, and hold neither an em dash nor a double blank", () => {
    for (const [key, s] of Object.entries(english)) {
      expect(() => parse(s), key).not.toThrow();
      expect(s, key).not.toMatch(/\u2014| {2}|^ | $/);
    }
  });
});
