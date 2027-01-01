import { describe, expect, it } from "vitest";

import { markHidden } from "./hidden.js";

describe("a text that somebody decides about", () => {
  it.each([
    ["a direction override", "\u202Egpj.exe\u202C", "<U+202E>gpj.exe<U+202C>"],
    ["a direction isolate", "a\u2067b\u2069", "a<U+2067>b<U+2069>"],
    ["a space with no width", "pay\u200Bpal", "pay<U+200B>pal"],
    ["a soft hyphen and a word joiner", "a\u00ADb\u2060c\uFEFF", "a<U+00AD>b<U+2060>c<U+FEFF>"],
    ["a joiner between two Latin letters", "a\u200Db\u200Cc", "a<U+200D>b<U+200C>c"],
    ["tag letters", "ok\u{E0061}\u{E007F}", "ok<U+E0061><U+E007F>"],
    ["fillers that look like a space", "a\u3164b\u2800c", "a<U+3164>b<U+2800>c"],
    ["an escape and a bare return", "\u001B[2Kx\ry", "<U+001B>[2Kx<U+000D>y"],
    ["half a letter", "a\uD83Db", "a<U+D83D>b"],
    ["a colour selector on a letter", "a\uFE0Fb", "a<U+FE0F>b"],
    ["a colour selector on a sign of the keyboard", "~\uFE0F/old", "~<U+FE0F>/old"],
    ["a joiner between two signs that are no pictures", "€\u200D€", "€<U+200D>€"],
    ["tag letters behind a flag that is not black", "🇬🇧\u{E0067}", "🇬🇧<U+E0067>"],
  ])("has %s written out", (_, text, seen) => {
    expect(markHidden(text)).toBe(seen);
  });

  it.each([
    ["plain words in lines", "Snowed In\n\té 日本 · €5"],
    ["the spaces that keep a number and its unit together", "3\u00A0days, 9:30\u202FAM"],
    ["an emoji with its colour and a joined one", "⚠\uFE0F 👩\u200D💻 👩🏽\u200D💻 ❤\uFE0F\u200D🔥"],
    [
      "a number on a keycap and the flag of Wales",
      "1\uFE0F\u20E3 🏴\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}",
    ],
    ["a Japanese name in its own form", "葛\u{E0100}城市"],
    ["Mongolian with the form of a letter", "\u1820\u180B"],
    ["Persian with its joiners", "می\u200Cخواهم"],
    ["Hindi with its joiners", "क्\u200Dष"],
    ["Hebrew with the mark of its direction", "שלום (1)\u200F"],
  ])("keeps %s", (_, text) => {
    expect(markHidden(text)).toBe(text);
  });
});
