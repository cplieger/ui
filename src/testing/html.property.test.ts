import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";

import { tags } from "./source.js";
import { checkDOM, checkSource } from "./testing.js";

// The browser's HTML parser is the oracle for where a tag's name, an
// attribute's name and an unquoted value end, and for how a class list and a
// srcset split. Each splits at ASCII whitespace only, so every other Unicode
// space is part of the name, value or URL it sits in:
// https://html.spec.whatwg.org/multipage/parsing.html#tokenization
const ASCII_SPACES = ["\t", "\n", "\f", "\r", " "];
const SPACES = [
  ...ASCII_SPACES,
  "\v",
  "\u0085",
  "\u00a0",
  "\u1680",
  "\u180e",
  "\u2000",
  "\u2005",
  "\u200a",
  "\u2028",
  "\u2029",
  "\u202f",
  "\u205f",
  "\u3000",
  "\ufeff",
];
const PAGE_UNITS = [
  ...SPACES,
  "<",
  ">",
  "/",
  "=",
  '"',
  "'",
  "\\",
  "<!--",
  "-->",
  "<textarea>",
  "</textarea>",
  "div",
  "x-y",
  "class",
  "data-x",
  "app-1",
  "x",
  "\u00c9",
  "\u0130",
];

afterEach(() => {
  for (const n of document.querySelectorAll("[data-fixture]")) {
    n.remove();
  }
});

/** Each element the browser builds from `html`, its name and attributes. */
function parsed(html: string): [string, [string, string][]][] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return [...doc.querySelectorAll("*")]
    .filter((el) => !["html", "head", "body"].includes(el.localName))
    .map((el) => [el.localName, [...el.attributes].map((a) => [a.name, a.value])]);
}

// The input stream turns CRLF and CR into LF before tokenizing:
// https://html.spec.whatwg.org/multipage/parsing.html#preprocessing-the-input-stream
const preprocessed = (s: string): string => s.replace(/\r\n?/g, "\n");

function read(html: string): [string, [string, string][]][] {
  return tags(html, 0, html.length, false).map((t) => [
    t.name,
    t.attributes.map((a) => [
      a.name,
      a.value === undefined ? "" : preprocessed(html.slice(a.value.from, a.value.to)),
    ]),
  ]);
}

const page = fc.array(fc.constantFrom(...PAGE_UNITS), { maxLength: 40 }).map((u) => u.join(""));

const CLASS_UNITS = [...SPACES, "app-1", "app-2", "x", "\u00c9"];
const classList = fc
  .array(fc.constantFrom(...CLASS_UNITS), { minLength: 1, maxLength: 8 })
  .map((u) => u.join(""));

/** The class findings `checkSource` reports for the page at `index.html`. */
const reported = (html: string): string[] =>
  checkSource("index.html", html)
    .filter((f) => f.rule === "class")
    .map((f) => /^class "([\s\S]*)" is not in the stylesheet$/.exec(f.detail)?.[1] ?? "");

describe("the page reader against the browser's HTML parser", () => {
  it("reads every tag and attribute the browser builds", () => {
    fc.assert(
      fc.property(page, (html) => {
        expect(read(html), JSON.stringify(html)).toEqual(parsed(html));
      }),
    );
  });

  it("reports each class the browser's class list holds, quoted or not", () => {
    fc.assert(
      fc.property(classList, fc.constantFrom('"', "'", ""), (list, quote) => {
        const html = `<main class=${quote}${list}${quote}>x</main>`;
        const doc = new DOMParser().parseFromString(html, "text/html");
        const want = [...(doc.querySelector("main")?.classList ?? [])];
        expect(new Set(reported(html)), JSON.stringify(html)).toEqual(new Set(want));
      }),
    );
  });
});

// A srcset candidate's URL ends at ASCII whitespace, and a candidate whose
// descriptors do not parse is dropped:
// https://html.spec.whatwg.org/multipage/images.html#parse-a-srcset-attribute
// A scheme with no fetch behind it fails each image at once.
const FALLBACK = "x-none:/fallback.png";
const URL_UNITS = [...SPACES.filter((s) => !ASCII_SPACES.includes(s)), "/a", ".svg", ".png", "x"];
const srcset = fc
  .tuple(
    fc.array(fc.constantFrom(",", ...SPACES), { maxLength: 3 }),
    fc.constantFrom("x-none:/a", "x-none:/b.png"),
    fc.array(fc.constantFrom(...URL_UNITS), { maxLength: 6 }),
    fc.constantFrom(
      "",
      " 1x",
      "\t2x",
      "\n1x ",
      "\f1x\r",
      " 1.5x",
      " 1e0x",
      " 0x",
      " 100w",
      " 100w 100h",
      " 1x,",
      " 1x\u00a0",
      " 1x\v",
      " x",
      " -1x",
      " 1X",
      " 0w",
      " 1x 2x",
      " 1x 100h",
      " (1x)",
    ),
  )
  .map(([lead, first, rest, tail]) => `${lead.join("")}${first}${rest.join("")}${tail}`);

/** A picture whose one source has `set` and `type`, when given, and whose
 *  image falls back to `FALLBACK`, and the URL the browser shows from it. */
async function picture(
  set: string,
  type?: string,
): Promise<{ readonly box: HTMLElement; readonly url: URL }> {
  const box = document.createElement("div");
  box.dataset["fixture"] = "";
  const pic = document.createElement("picture");
  const source = document.createElement("source");
  source.setAttribute("srcset", set);
  if (type !== undefined) {
    source.setAttribute("type", type);
  }
  const img = document.createElement("img");
  img.alt = "";
  pic.append(source, img);
  box.append(pic);
  document.body.append(box);
  // Set last, so the browser selects once the picture is whole.
  const settled = new Promise((resolve) => {
    img.addEventListener("load", resolve, { once: true });
    img.addEventListener("error", resolve, { once: true });
  });
  img.src = FALLBACK;
  await settled;
  return { box, url: new URL(img.currentSrc) };
}

describe("checkDOM's srcset against the browser's", () => {
  it("reports a source exactly when the URL the browser shows from it is an SVG file", async () => {
    await fc.assert(
      fc.asyncProperty(srcset, async (set) => {
        const { box, url } = await picture(set);
        const icons = checkDOM(box).filter((f) => f.rule === "icon");
        const svg = url.href !== FALLBACK && url.pathname.toLowerCase().endsWith(".svg");
        expect(icons.length, JSON.stringify(set)).toBe(svg ? 1 : 0);
        box.remove();
      }),
      { numRuns: 200 },
    );
  });

  // A source's type is a MIME type, which trims HTTP whitespace only:
  // https://mimesniff.spec.whatwg.org/#parse-a-mime-type
  it("reports a source exactly when the browser reads its type as SVG", async () => {
    const type = fc.tuple(
      fc.array(fc.constantFrom(...SPACES), { maxLength: 2 }),
      fc.constantFrom("image/svg+xml", "IMAGE/SVG+XML", "image/png"),
      fc.array(fc.constantFrom(...SPACES), { maxLength: 2 }),
      fc.constantFrom("", ";charset=x", " ;q"),
    );
    await fc.assert(
      fc.asyncProperty(type, async ([lead, essence, trail, rest]) => {
        const t = `${lead.join("")}${essence}${trail.join("")}${rest}`;
        const { box, url } = await picture("x-none:/m", t);
        const svg = url.href !== FALLBACK && essence.toLowerCase() === "image/svg+xml";
        const icons = checkDOM(box).filter((f) => f.rule === "icon");
        expect(icons.length, JSON.stringify(t)).toBe(svg ? 1 : 0);
        box.remove();
      }),
      { numRuns: 200 },
    );
  });
});
