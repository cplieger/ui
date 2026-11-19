import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";

import { chromium, firefox, webkit, type Browser, type BrowserType, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildGallery, frameNames, pageNames, templateNames } from "./build.js";

const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".vtt": "text/vtt",
  ".webm": "video/webm",
};
const ENGINES: Record<string, BrowserType> = { chromium, firefox, webkit };
const browsers = (process.env["CPLIEGER_BROWSERS"] ?? "chromium").split(",");

// The cards of a page whose stylesheet, by its gallery-classes list, draws
// `loader` and the chrome classes `card` and `stage`.
const REVIEW_CLASSES = "card loader stage";
const REVIEW_MAIN = `<main class="play">
<article class="card" id="legacy"><h2>Legacy</h2><div class="stage"><span class="loader"></span></div></article>
<article class="card" id="library"><h2>Library</h2><div class="stage"><span class="cp-loader"></span></div></article>
<article class="card" id="footer"><h2>Footer</h2><p>Text</p><footer><span class="loader"></span></footer></article>
</main>`;

let out = "";
let origin = "";
let close = (): void => undefined;
const missing = new Set<string>();

beforeAll(async () => {
  out = await mkdtemp(join(tmpdir(), "ui-gallery-"));
  await buildGallery(out);
  const page = await readFile(join(out, "index.html"), "utf8");
  await writeFile(
    join(out, "review-fixture.html"),
    page
      .replace(/(<meta name="gallery-classes" content=")[^"]*/, `$1${REVIEW_CLASSES}`)
      .replace(/<main[\s\S]*<\/main>/, REVIEW_MAIN),
  );
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    // A page framed the way a preview tab frames it: sandboxed, so at an
    // opaque origin, where reading a stylesheet's rules throws.
    const framed = /^\/framed\/([\w-]+)$/.exec(path);
    if (framed !== null) {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(
        `<link rel="icon" href="data:,"><iframe sandbox="allow-scripts" width="1200" height="800" src="/${framed[1] ?? ""}.html"></iframe>`,
      );
      return;
    }
    // normalize() of a rooted path cannot climb above it, so the join stays under out.
    const file = join(out, normalize(decodeURIComponent(path)));
    readFile(file).then(
      (body) => {
        // An opaque-origin page fetches its module script and fonts by CORS.
        res.writeHead(200, {
          "content-type": TYPES[extname(file)] ?? "application/octet-stream",
          "access-control-allow-origin": "*",
        });
        res.end(body);
      },
      () => {
        missing.add(path);
        res.writeHead(404).end();
      },
    );
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  close = () => {
    server.close();
  };
}, 60_000);

afterAll(async () => {
  close();
  await rm(out, { recursive: true, force: true });
});

/** Each element of `selector` whose words hold less than `least` against
 *  the first painted background at or above it, in `theme`, as "theme
 *  words: ratio". */
async function lowContrast(
  tab: Page,
  selector: string,
  theme: string,
  least: number,
): Promise<string[]> {
  return tab.evaluate(
    ([sel, t, want]) => {
      document.documentElement.dataset["theme"] = t;
      const ctx = document.createElement("canvas").getContext("2d", {
        willReadFrequently: true,
      }) as CanvasRenderingContext2D;
      const rgba = (css: string): number[] => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        return [...ctx.getImageData(0, 0, 1, 1).data];
      };
      // WCAG 2.2 relative luminance, https://www.w3.org/TR/WCAG22/#dfn-relative-luminance
      const lum = (c: number[]): number => {
        const [r = 0, g = 0, b = 0] = c.map((v) => {
          const s = v / 255;
          return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const under = (e: Element): number[] => {
        for (let at: Element | null = e; at !== null; at = at.parentElement) {
          const c = rgba(getComputedStyle(at).backgroundColor);
          if ((c[3] ?? 0) > 0) {
            return c;
          }
        }
        return [255, 255, 255, 255];
      };
      return [...document.querySelectorAll(sel)].flatMap((e) => {
        const bg = under(e);
        const fg = rgba(getComputedStyle(e).color);
        const a = (fg[3] ?? 255) / 255;
        const ink = [0, 1, 2].map((i) => (fg[i] ?? 0) * a + (bg[i] ?? 0) * (1 - a));
        const [hi, lo] = [lum(ink), lum(bg)].sort((x, y) => y - x);
        const ratio = ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
        return ratio < want ? [`${t} ${e.textContent.trim()}: ${ratio.toFixed(2)}`] : [];
      });
    },
    [selector, theme, least] as const,
  );
}

interface Outline {
  /** Each landmark as its role and quoted name, as `navigation "Main"`. */
  readonly landmarks: string[];
  /** Each link's words, lower-cased with punctuation dropped, and its document. */
  readonly links: { name: string; to: string }[];
}

/** The landmarks and links of the page and of each frame in it, the page
 *  first, from the accessibility tree a screen reader lists them from. A
 *  frame under `inert` or `aria-hidden` is out of that tree, so it lists none. */
async function outline(tab: Page): Promise<Outline[]> {
  const docs: Outline[] = [];
  for (const frame of tab.frames()) {
    const hidden =
      frame.parentFrame() !== null &&
      (await (
        await frame.frameElement()
      ).evaluate((e) => (e as Element).closest('[inert], [aria-hidden="true"]') !== null));
    if (hidden) {
      continue;
    }
    const lines = (await frame.locator("body").ariaSnapshot()).split("\n");
    const landmarks: string[] = [];
    const links: { name: string; to: string }[] = [];
    for (const [i, line] of lines.entries()) {
      const landmark = /^\s*- '?(banner|main|navigation)(?: ("[^"]*"))?/.exec(line);
      if (landmark !== null) {
        landmarks.push(
          landmark[2] === undefined ? (landmark[1] ?? "") : `${landmark[1] ?? ""} ${landmark[2]}`,
        );
      }
      const link = /^\s*- '?link "([^"]*)"/.exec(line);
      const url = /^\s*- \/url: "?([^"]*)"?$/.exec(lines[i + 1] ?? "");
      if (link !== null && url !== null) {
        const to = new URL(url[1] ?? "", frame.url());
        to.hash = "";
        const name = (link[1] ?? "")
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, " ")
          .trim();
        links.push({ name, to: to.href });
      }
    }
    docs.push({ landmarks, links });
  }
  return docs;
}

describe.each(browsers)("the gallery in %s", (name) => {
  let browser: Browser | undefined;

  beforeAll(async () => {
    const engine = ENGINES[name];
    if (engine === undefined) {
      throw new TypeError(`unknown browser ${name}`);
    }
    browser = await engine.launch();
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
  });

  it.each([...pageNames, ...frameNames, ...templateNames])(
    "loads %s with no error, every icon painted, every row title an element and nothing wider than a phone",
    async (page) => {
      const report: Record<string, unknown> = {};
      for (const width of [1440, 390]) {
        const tab = await (browser as Browser).newPage({ viewport: { width, height: 900 } });
        const errors: string[] = [];
        tab.on("pageerror", (e) => errors.push(e.message));
        await tab.goto(`${origin}/${page}.html`);
        await tab.evaluate(() => document.fonts.ready.then(() => undefined));
        const state = await tab.evaluate(() => ({
          wide: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          unpainted: [...document.querySelectorAll<HTMLElement>(".cp-icon")].filter(
            (i) =>
              getComputedStyle(i).getPropertyValue("--cp-icon-image") === "" &&
              i.checkVisibility({ visibilityProperty: true }),
          ).length,
          // A row's lines are set as a pair only when its title is an element.
          bareTitles: [
            ...document.querySelectorAll(".cp-list > li > .cp-list-row > .cp-cell-stack"),
          ].filter(
            (s) =>
              s.childElementCount > 0 &&
              [...s.childNodes].some(
                (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "",
              ),
          ).length,
        }));
        if (
          errors.length > 0 ||
          (width === 390 && state.wide) ||
          state.unpainted > 0 ||
          state.bareTitles > 0
        ) {
          report[String(width)] = { errors, ...state };
        }
        await tab.close();
      }
      expect(report).toEqual({});
    },
    60_000,
  );

  it("clears every row of a choices set whose legend has a button under the floats, and no other set's", async () => {
    const wrong: string[] = [];
    let floated = 0;
    for (const page of ["forms", "settings", "overlays"]) {
      const tab = await (browser as Browser).newPage();
      await tab.goto(`${origin}/${page}.html`);
      const seen = await tab.evaluate(() => {
        const out = { floated: 0, wrong: [] as string[] };
        for (const set of document.querySelectorAll(".cp-choices")) {
          const legend = set.firstElementChild;
          const button = legend?.nextElementSibling;
          const has = legend?.localName === "legend" && button?.matches(".cp-button") === true;
          out.floated += has ? 1 : 0;
          for (const row of set.children) {
            const want = has && row !== legend && row !== button ? "both" : "none";
            if (getComputedStyle(row).clear !== want) {
              out.wrong.push(`${row.outerHTML.slice(0, 80)}: not ${want}`);
            }
          }
        }
        return out;
      });
      floated += seen.floated;
      wrong.push(...seen.wrong.map((w) => `${page}: ${w}`));
      await tab.close();
    }
    expect(floated).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  }, 60_000);

  // A `:has()` left of a combinator whose last compound names no class, type
  // or attribute makes Chromium restyle the whole page on every insertion,
  // about 9,800 elements here; Chromium's trace counts the elements each
  // restyle visits. How Blink's `:has()` invalidation works:
  // https://blogs.igalia.com/blee/posts/2023/05/31/how-blink-invalidates-styles-when-has-in-use.html
  it.runIf(name === "chromium")(
    "restyles under a tenth of the page, not all of it, once a node is added to a chart",
    async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/charts.html`);
      // A font load restyles the whole tree in Blink, so the page settles and
      // flushes before the bracketed insertion.
      await tab.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(requestAnimationFrame);
        void getComputedStyle(document.body).color;
      });
      const cdp = await tab.context().newCDPSession(tab);
      const events: Record<string, unknown>[] = [];
      cdp.on("Tracing.dataCollected", (e) => events.push(...e.value));
      const done = new Promise((ok) => cdp.once("Tracing.tracingComplete", ok));
      await cdp.send("Tracing.start", { categories: "devtools.timeline" });
      const page = await tab.evaluate(() => {
        const plot = document.querySelector('.cp-chart > [data-part="plot"]') as Element;
        void getComputedStyle(plot).color;
        console.timeStamp("insert:start");
        plot.append(document.createElement("span"));
        void getComputedStyle(plot).color;
        console.timeStamp("insert:end");
        return document.getElementsByTagName("*").length;
      });
      await cdp.send("Tracing.end");
      await done;
      await tab.close();
      const mark = (message: string): number | undefined =>
        events.find(
          (e) =>
            e["name"] === "TimeStamp" &&
            (e["args"] as { data?: { message?: unknown } } | undefined)?.data?.message === message,
        )?.["ts"] as number | undefined;
      const start = mark("insert:start") ?? Infinity;
      const end = mark("insert:end") ?? -Infinity;
      const counts = events.flatMap((e) => {
        const count = (e["args"] as { elementCount?: unknown } | undefined)?.elementCount;
        const ts = e["ts"] as number;
        return e["name"] === "UpdateLayoutTree" &&
          typeof count === "number" &&
          ts > start &&
          ts < end
          ? [count]
          : [];
      });
      expect(counts).toHaveLength(1);
      expect(counts[0]).toBeLessThan(page / 10);
    },
    60_000,
  );

  it("finds every file the pages ask for", () => {
    expect([...missing]).toEqual([]);
  });

  // docs/design-colour.md "Contrast": secondary text 4.5:1, and 7:1 with more contrast.
  it("draws the layouts page's frame notes at 4.5:1, 7:1 with more contrast", async () => {
    const low: string[] = [];
    let seen = 0;
    for (const contrast of ["no-preference", "more"] as const) {
      for (const theme of ["light", "dark"]) {
        for (const width of [1440, 390]) {
          const tab = await (browser as Browser).newPage({
            viewport: { width, height: 900 },
            contrast,
          });
          await tab.goto(`${origin}/layouts.html`);
          await tab.evaluate(async (t) => {
            document.documentElement.dataset["theme"] = t;
            await new Promise(requestAnimationFrame);
            await Promise.all(
              document
                .getAnimations()
                .filter((a) => a instanceof CSSTransition)
                .map((a) => a.finished.catch(() => undefined)),
            );
          }, theme);
          const ratios = await tab.evaluate(() => {
            const ctx = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
            if (ctx === null) {
              throw new Error("no 2d context");
            }
            const lum = (): number => {
              const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
              const lin = (v: number) =>
                v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4;
              return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
            };
            const paint = (colour: string): void => {
              ctx.fillStyle = colour;
              ctx.fillRect(0, 0, 1, 1);
            };
            return [...document.querySelectorAll<HTMLElement>(".f-box > small")]
              .filter((s) => s.checkVisibility())
              .map((small) => {
                const chain: Element[] = [];
                for (let e = small.parentElement; e; e = e.parentElement) {
                  chain.unshift(e);
                }
                paint("#fff");
                for (const e of chain) {
                  paint(getComputedStyle(e).backgroundColor);
                }
                const bg = lum();
                paint(getComputedStyle(small).color);
                const [hi, lo] = [bg, lum()].sort((x, y) => y - x) as [number, number];
                return { text: small.textContent, ratio: (hi + 0.05) / (lo + 0.05) };
              });
          });
          await tab.close();
          seen += ratios.length;
          const floor = contrast === "more" ? 7 : 4.5;
          for (const { text, ratio } of ratios) {
            if (ratio < floor) {
              low.push(
                `${contrast} ${theme} ${String(width)}: ${String(text)} ${ratio.toFixed(2)}`,
              );
            }
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(0);
    expect(low).toEqual([]);
  }, 60_000);

  // WAI-ARIA 1.2 prohibits aria-label on a label, which has no role, so only the label's own text
  // names its radio in every engine.
  it("names the settings page's accent swatches by their labels' own words", async () => {
    const tab = await (browser as Browser).newPage();
    await tab.goto(`${origin}/settings.html`);
    const swatches = await tab.evaluate(() =>
      [...document.querySelectorAll<HTMLInputElement>("input[name='g-accent']")].map((radio) => ({
        words: radio.labels?.[0]?.textContent.trim(),
        labelNamed: radio.labels?.[0]?.hasAttribute("aria-label"),
      })),
    );
    await tab.close();
    expect(swatches).toEqual(
      ["Blue", "Teal", "Violet", "Pink"].map((words) => ({
        words,
        labelNamed: false,
      })),
    );
  }, 60_000);

  it("shows a template's destination as a route change, focus on its h1", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/templates/app.html`);
    const item = tab.locator(".cp-header .cp-nav-item:not([aria-current])").first();
    const label = await item.locator(".cp-nav-label").textContent();
    await item.click();
    const state = await tab.evaluate(() => ({
      heading: document.querySelector("main h1")?.textContent,
      current: document.querySelector(".cp-nav-item[aria-current='page'] .cp-nav-label")
        ?.textContent,
      focused: document.activeElement === document.querySelector("main h1"),
    }));
    await tab.close();
    expect(state).toEqual({ heading: label, current: label, focused: true });
  }, 60_000);

  it.each(pageNames)(
    "runs the library's pointer tier and press on %s, a held header link marked",
    async (page) => {
      const tab = await (browser as Browser).newPage();
      await tab.goto(`${origin}/${page}.html`);
      const link = tab.locator(".g-nav a").first();
      const box = await link.boundingBox();
      if (box === null) {
        throw new Error("the header's first link has no box");
      }
      await tab.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await tab.mouse.down();
      const state = {
        tier: await tab.evaluate(() => document.documentElement.dataset["pointer"]),
        pressed: await link.getAttribute("data-cp-pressed"),
      };
      await tab.close();
      expect(state).toEqual({ tier: "fine", pressed: "" });
    },
    60_000,
  );

  it("marks a button while a mouse or Space holds it, and clears it on release", async () => {
    const tab = await (browser as Browser).newPage();
    await tab.goto(`${origin}/buttons.html`);
    const button = tab.locator("main button.cp-button:not(:disabled)").first();
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    if (box === null) {
      throw new Error("the buttons page's first button has no box");
    }
    const pressed = (): Promise<string | null> => button.getAttribute("data-cp-pressed");
    const released = (): Promise<unknown> =>
      button.evaluate(
        (b) =>
          new Promise<void>((done) => {
            const check = (): void => {
              if (b.hasAttribute("data-cp-pressed")) {
                requestAnimationFrame(check);
              } else {
                done();
              }
            };
            check();
          }),
      );
    await tab.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await tab.mouse.down();
    const byMouse = await pressed();
    await tab.mouse.up();
    await released();
    await button.focus();
    await tab.keyboard.down(" ");
    const byKey = await pressed();
    await tab.keyboard.up(" ");
    await released();
    const after = await pressed();
    await tab.close();
    expect({ byMouse, byKey, after }).toEqual({ byMouse: "", byKey: "", after: null });
  }, 60_000);

  it("runs the page chrome: controls, ladders, frames and the full-screen preview", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/index.html`);
    const landmark = await tab.getByRole("complementary", { name: "Gallery controls" }).count();
    await tab.selectOption('.controls [name="theme"]', "dark");
    await tab.check('.controls [name="motion"]');
    const index = await tab.evaluate(() => ({
      theme: document.documentElement.dataset["theme"],
      motion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      ladders: [...document.querySelectorAll(".g-ladder")].map((r) => r.children.length),
    }));
    await tab.goto(`${origin}/layouts.html`);
    const frame = tab.locator(".g-shell[data-frame-name]").first();
    await frame.getByRole("radio", { name: "Phone, 390px" }).check();
    const frames = await tab.evaluate(() => ({
      groups: [...document.querySelectorAll(".g-shell[data-frame-name]")].map(
        (s) => s.querySelectorAll(':scope > [role="radiogroup"] input[type="radio"]').length,
      ),
      first: document.querySelector(".g-shell-page")?.getAttribute("aria-label"),
    }));
    await tab.goto(`${origin}/feedback.html`);
    const screen = tab.locator(".screen").first();
    await tab.locator("[data-full]").first().click();
    const opened = await screen.evaluate((s) => s.classList.contains("is-full"));
    await tab.keyboard.press("Escape");
    const closed = await screen.evaluate((s) => s.classList.contains("is-full"));
    await tab.close();
    expect({ landmark, index, frames, opened, closed }).toEqual({
      landmark: 1,
      index: { theme: "dark", motion: true, ladders: [14, 14, 14, 14, 14] },
      frames: { groups: [3], first: "Settings, at 390px" },
      opened: true,
      closed: false,
    });
  }, 60_000);

  it("gives every gallery control a target of 24px or more on a phone", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 390, height: 844 } });
    await tab.goto(`${origin}/index.html`);
    const small = await tab.evaluate(() =>
      [...document.querySelectorAll("aside.controls :is(select, input)")].flatMap((c) => {
        const r = c.getBoundingClientRect();
        const size = `${r.width.toFixed(1)}x${r.height.toFixed(1)}`;
        return r.width < 24 || r.height < 24 ? [`${c.getAttribute("name") ?? ""} ${size}`] : [];
      }),
    );
    await tab.close();
    expect(small).toEqual([]);
  }, 60_000);

  it("keeps every gallery control clear of the bottom bar on a phone", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 390, height: 844 } });
    await tab.goto(`${origin}/index.html`);
    const covered = await tab.evaluate(() =>
      [...document.querySelectorAll("aside.controls :is(select, input)")].flatMap((c) => {
        const r = c.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return hit === c || c.contains(hit) ? [] : [c.getAttribute("name") ?? ""];
      }),
    );
    await tab.close();
    expect(covered).toEqual([]);
  }, 60_000);

  it("stops focus and scrolling above the gallery controls at every width", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/index.html`);
    const short: string[] = [];
    for (const width of [1440, 700, 390, 320]) {
      await tab.setViewportSize({ width, height: 800 });
      const [pad, bar] = await tab.evaluate(async () => {
        await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
        const top = document.querySelector("aside.controls")?.getBoundingClientRect().top ?? 0;
        const end = getComputedStyle(document.documentElement).scrollPaddingBlockEnd;
        return [Number.parseFloat(end), innerHeight - top];
      });
      if (!(pad >= bar)) {
        short.push(`${String(width)}: ${String(pad)} under ${String(bar)}`);
      }
    }
    await tab.close();
    expect(short).toEqual([]);
  }, 60_000);

  it("keeps the gallery controls' field corners concentric with the bar's at every width", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/index.html`);
    const off: string[] = [];
    for (const width of [1440, 390]) {
      await tab.setViewportSize({ width, height: 800 });
      off.push(
        ...(await tab.evaluate((w) => {
          const bar = document.querySelector("aside.controls");
          if (!bar) {
            return ["no bar"];
          }
          const b = bar.getBoundingClientRect();
          const declared = Number.parseFloat(getComputedStyle(bar).borderTopLeftRadius);
          // CSS Backgrounds 3 "Overlapping Curves": radii scale down to fit the box.
          const used = declared * Math.min(1, b.width / (2 * declared), b.height / (2 * declared));
          return [...bar.querySelectorAll("select, input")].flatMap((f) => {
            const r = f.getBoundingClientRect();
            const own = Number.parseFloat(getComputedStyle(f).borderTopLeftRadius);
            if (own >= Math.min(r.width, r.height) / 2) {
              return [];
            }
            const v = Math.min(r.top - b.top, b.bottom - r.bottom);
            const h = Math.min(r.left - b.left, b.right - r.right);
            const inArc = v <= used + 0.75 && h <= used + 0.75;
            const nests = Math.abs(v - h) <= 0.75 && Math.abs(own - (used - v)) <= 0.75;
            const name = f.getAttribute("name") ?? "";
            return inArc && !nests ? [`${String(w)} ${name}: ${own} in ${used} at ${v}, ${h}`] : [];
          });
        }, width)),
      );
    }
    await tab.close();
    expect(off).toEqual([]);
  }, 60_000);

  it("writes the gallery controls' choices at 7:1 or more under more contrast", async () => {
    const tab = await (browser as Browser).newPage({
      viewport: { width: 1440, height: 900 },
      contrast: "more",
    });
    await tab.goto(`${origin}/index.html`);
    const low: string[] = [];
    for (const theme of ["light", "dark"]) {
      low.push(...(await lowContrast(tab, "aside.controls select", theme, 7)));
    }
    await tab.close();
    expect(low).toEqual([]);
  }, 60_000);

  it.each(pageNames)(
    "names %s's banner and main apart from its frames', its main by its heading",
    async (page) => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/${page}.html`);
      const docs = await outline(tab);
      const heading = await tab.evaluate(() =>
        document.querySelector("main h1")?.textContent.trim().replace(/\s+/g, " "),
      );
      await tab.close();
      const landmarks = docs.flatMap((d) =>
        d.landmarks.filter((l) => l.startsWith("banner") || l.startsWith("main")),
      );
      expect({
        twice: landmarks.filter((l, i) => landmarks.indexOf(l) !== i),
        main: docs[0]?.landmarks.find((l) => l.startsWith("main")),
      }).toEqual({ twice: [], main: `main "${heading ?? ""}"` });
    },
    60_000,
  );

  it.each(pageNames)(
    "names no link on %s or in its frames as another leading elsewhere",
    async (page) => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/${page}.html`);
      const docs = await outline(tab);
      await tab.close();
      // WCAG 2.4.9 reads a link's purpose from its words, so one name leads to
      // one document; a fragment is a place in that document.
      const leads = new Map<string, Set<string>>();
      for (const link of docs.flatMap((d) => d.links)) {
        leads.set(link.name, (leads.get(link.name) ?? new Set()).add(link.to));
      }
      expect(
        [...leads].flatMap(([name, to]) => (to.size > 1 ? [`${name}: ${[...to].join(" ")}`] : [])),
      ).toEqual([]);
    },
    60_000,
  );

  // WCAG 2.4.7: a frame holding nothing to operate would be a Tab stop that shows no focus.
  it.each(pageNames)(
    "keeps %s's frames with nothing to focus out of the tab order",
    async (page) => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/${page}.html`);
      const stops: string[] = [];
      for (const frame of tab.frames().slice(1)) {
        const focusable = await frame.evaluate(
          () =>
            document.querySelector(
              'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])',
            ) !== null,
        );
        const element = await frame.frameElement();
        const out = await element.evaluate(
          (e) => (e as HTMLElement).tabIndex < 0 || (e as HTMLElement).closest("[inert]") !== null,
        );
        if (!focusable && !out) {
          stops.push((await element.getAttribute("src")) ?? "");
        }
      }
      await tab.close();
      expect(stops).toEqual([]);
    },
    60_000,
  );

  it("stops the icon grid's spinner-arc under reduced motion", async () => {
    const tab = await (browser as Browser).newPage({ reducedMotion: "reduce" });
    await tab.goto(`${origin}/index.html`);
    const spinning = await tab.evaluate(() => {
      const spinner = document.querySelector('.g-icons .cp-icon[data-cp-icon="spinner-arc"]');
      return spinner === null
        ? null
        : spinner
            .getAnimations()
            .filter((a) => a instanceof CSSAnimation && a.playState === "running")
            .map((a) => (a as CSSAnimation).animationName);
    });
    await tab.close();
    expect(spinning).toEqual([]);
  }, 60_000);

  // What a page shows under reduced motion: the library's loader pulse, its
  // scripts' reading and its press scale, all from prefers-reduced-motion.
  const motionLook = (): {
    pulse: number[];
    moving: number;
    script: boolean;
    press: string;
  } => {
    const loader = document.querySelector("#progress .cp-loader");
    const running =
      loader?.getAnimations({ subtree: true }).filter((a) => a.playState === "running") ?? [];
    const pulse = running.filter((a) => (a as CSSAnimation).animationName === "cp-loader-pulse");
    return {
      pulse: pulse.map((a) => Number(a.effect?.getTiming().duration)),
      moving: running.length - pulse.length,
      script: matchMedia("(prefers-reduced-motion: reduce)").matches,
      press: getComputedStyle(document.documentElement).getPropertyValue("--cp-press-scale").trim(),
    };
  };

  it("shows the library's reduced-motion looks under the Reduced motion switch, in a preview tab's sandbox", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/framed/feedback`);
    const frame = tab.frames()[1];
    if (frame === undefined) {
      throw new Error("no framed page");
    }
    await frame.check('.controls [name="motion"]');
    const reduced = await frame.evaluate(motionLook);
    await frame.uncheck('.controls [name="motion"]');
    const full = await frame.evaluate(motionLook);
    await tab.close();
    expect({ reduced, full: { ...full, moving: full.moving > 0 } }).toEqual({
      reduced: { pulse: [2000], moving: 0, script: true, press: "1" },
      full: { pulse: [], moving: true, script: false, press: "0.97" },
    });
  }, 60_000);

  it("starts the Reduced motion switch at the system's setting, and turns motion back on", async () => {
    const tab = await (browser as Browser).newPage({ reducedMotion: "reduce" });
    await tab.goto(`${origin}/feedback.html`);
    const motion = tab.locator('.controls [name="motion"]');
    const checked = await motion.isChecked();
    const system = await tab.evaluate(motionLook);
    await motion.uncheck();
    const full = await tab.evaluate(motionLook);
    await tab.close();
    expect({ checked, system, full: { ...full, moving: full.moving > 0 } }).toEqual({
      checked: true,
      system: { pulse: [2000], moving: 0, script: true, press: "1" },
      full: { pulse: [], moving: true, script: false, press: "0.97" },
    });
  }, 60_000);

  it("carries the Reduced motion switch into the page's frames", async () => {
    const tab = await (browser as Browser).newPage();
    await tab.goto(`${origin}/navigation.html`);
    await tab.check('.controls [name="motion"]');
    const frame = tab.frames().find((f) => f.url().endsWith("/frame-bottom-nav.html"));
    const look = (): Promise<{ script: boolean; press: string } | undefined> =>
      frame === undefined
        ? Promise.resolve(undefined)
        : frame.evaluate(() => ({
            script: matchMedia("(prefers-reduced-motion: reduce)").matches,
            press: getComputedStyle(document.documentElement)
              .getPropertyValue("--cp-press-scale")
              .trim(),
          }));
    await expect.poll(look).toEqual({ script: true, press: "1" });
    await tab.uncheck('.controls [name="motion"]');
    await expect.poll(look).toEqual({ script: false, press: "0.97" });
    await tab.close();
  }, 60_000);

  // The language's reduced motion keeps fades and drops movement (css/system.css,
  // "Motion"); roll() changes its words at once.
  it("keeps the gallery's own effects to fades under reduced motion", async () => {
    const tab = await (browser as Browser).newPage({ reducedMotion: "reduce" });
    await tab.goto(`${origin}/settings.html`);
    const effects = await tab.evaluate(() => {
      const probe = document.createElement("div");
      probe.innerHTML =
        '<button class="cp-button btn-done"><span class="roll"><span>Save</span></span></button>' +
        '<div class="cp-panel g-refused"></div>' +
        '<nav class="cp-settings-nav"><a href="#x" data-dirty>X</a></nav>';
      document.body.append(probe);
      const style = (selector: string, pseudo?: string): CSSStyleDeclaration =>
        getComputedStyle(probe.querySelector(selector) as Element, pseudo);
      const read = {
        done: style(".btn-done").transitionProperty,
        roll: style(".roll").transitionProperty,
        line: style(".roll > span").transitionProperty,
        refused: style(".g-refused").animationName,
        dirty: style("a[data-dirty]", "::after").animationName,
      };
      probe.remove();
      return read;
    });
    await tab.close();
    expect(effects).toEqual({
      done: "background-color, color",
      roll: "none",
      line: "none",
      refused: "none",
      dirty: "cp-fade-in",
    });
  }, 60_000);

  // WCAG 2.4.3 and 2.4.11: focus stays on what covers the page, and 4.1.2 names it.
  it("opens the feedback page's full screen as a modal dialog named for its app, keeping focus in it", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/feedback.html`);
    const button = tab.getByRole("button", { name: "View full screen" });
    // Past a modal dialog's last stop Tab may go to the browser's own
    // controls, where no page element holds focus; never to the page behind.
    const inside = (): Promise<boolean> =>
      tab.evaluate(() => {
        const at = document.activeElement;
        return at === null || at === document.body || at.closest("dialog:modal") !== null;
      });
    await button.focus();
    await tab.keyboard.press("Enter");
    const dialog = tab.getByRole("dialog", { name: "Release tracker, full screen" });
    const opened = await dialog.count();
    const named = /^- dialog "([^"]*)"/.exec(await dialog.ariaSnapshot())?.[1];
    const focused = [await inside()];
    for (let i = 0; i < 3; i += 1) {
      await tab.keyboard.press("Tab");
      focused.push(await inside());
    }
    await tab.keyboard.press("Escape");
    const back = await button.evaluate((b) => b === document.activeElement);
    const shut = await dialog.count();
    await button.click();
    await tab.mouse.click(40, 40);
    const clicked = {
      open: await tab.evaluate(() => document.querySelector("dialog:modal") !== null),
      back: await button.evaluate((b) => b === document.activeElement),
      full: await tab.locator(".screen.is-full").count(),
    };
    await tab.close();
    expect({ opened, named, focused, back, shut, clicked }).toEqual({
      opened: 1,
      named: "Release tracker, full screen",
      focused: [true, true, true, true],
      back: true,
      shut: 0,
      clicked: { open: false, back: true, full: 0 },
    });
  }, 60_000);

  it("rests the feedback page's loaders, and Play again or the full screen moves them again", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/feedback.html`);
    // How many of each #progress card's loaders have an animation running.
    const moving = (): Promise<number[][]> =>
      tab.evaluate(() =>
        [...document.querySelectorAll("#progress .card:has([data-replay])")].map((card) =>
          [...card.querySelectorAll(".cp-loader")].map(
            (l) =>
              l.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length,
          ),
        ),
      );
    await expect.poll(moving, { timeout: 10_000, interval: 250 }).toEqual([[0, 0, 0], [0]]);
    await tab.waitForTimeout(1500);
    const rested = await moving();
    await tab.locator("#progress [data-full]").click();
    await expect.poll(async () => (await moving())[1]?.[0]).toBeGreaterThan(0);
    await tab.keyboard.press("Escape");
    for (const button of await tab.locator("#progress [data-replay]").all()) {
      await button.click();
    }
    await expect.poll(async () => (await moving()).flat().every((n) => n > 0)).toBe(true);
    const replayed = await moving();
    await tab.close();
    expect(rested).toEqual([[0, 0, 0], [0]]);
    expect(replayed.map((card) => card.length)).toEqual([3, 1]);
  }, 60_000);

  // WCAG 2.4.7: a control whose ring shows at rest shows no change when focused. An inert
  // node is not exposed to accessibility APIs, https://html.spec.whatwg.org/multipage/interaction.html#inert-subtrees
  // (Playwright's aria snapshot does not apply inert, so the test reads the attribute).
  it("keeps the Focus card's ringed demo out of the tab order and the accessibility tree", async () => {
    const tab = await (browser as Browser).newPage();
    await tab.goto(`${origin}/index.html`);
    const demos = await tab.locator(".g-focus-demo").evaluateAll((all) =>
      all.map((e) => {
        (e as HTMLElement).focus();
        return { focused: document.activeElement === e, inert: e.closest("[inert]") !== null };
      }),
    );
    await tab.close();
    expect(demos).toEqual([
      { focused: false, inert: true },
      { focused: false, inert: true },
    ]);
  }, 60_000);

  // WCAG 2.4.13: a scroller clips at its padding box, which a ring drawn outside the link crosses.
  it("draws each gallery nav link's whole focus ring inside the scrolling nav", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/scope.html`);
    await tab.keyboard.press("Shift");
    const wrong = await tab.evaluate(() => {
      const nav = document.querySelector(".g-nav") as HTMLElement;
      const box = nav.getBoundingClientRect();
      return [...nav.querySelectorAll<HTMLElement>(":scope > .cp-nav-item")].flatMap((link) => {
        link.focus();
        const s = getComputedStyle(link);
        const r = link.getBoundingClientRect();
        const width = parseFloat(s.outlineWidth);
        const out = parseFloat(s.outlineOffset) + width;
        const name = link.textContent.trim();
        if (!link.matches(":focus-visible") || s.outlineStyle !== "solid" || width < 2) {
          return [`${name}: no ring`];
        }
        return r.top - out < box.top - 0.5 ||
          r.bottom + out > box.bottom + 0.5 ||
          r.left - out < box.left - 0.5 ||
          r.right + out > box.right + 0.5
          ? [`${name}: clipped`]
          : [];
      });
    });
    await tab.close();
    expect(wrong).toEqual([]);
  }, 60_000);

  it("names no navigation on the navigation page as its frame names one, each skip link for its place", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/navigation.html`);
    const [page, ...frames] = await outline(tab);
    await tab.close();
    const navs = (d: Outline | undefined) =>
      d?.landmarks.filter((l) => l.startsWith("navigation")) ?? [];
    const framed = frames.flatMap(navs);
    const skip = (d: Outline | undefined) =>
      d?.links.filter((l) => l.name.startsWith("skip to")).map((l) => l.name) ?? [];
    expect({
      navs: navs(page).filter((n) => framed.includes(n)),
      skips: [skip(page), ...frames.map(skip)],
    }).toEqual({ navs: [], skips: [["skip to the releases"], ["skip to the content"]] });
  }, 60_000);

  it("names the overlays page's Filters button by its words and its count", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/overlays.html`);
    const trigger = tab.locator('button[popovertarget="p-filters"]:not([popovertargetaction])');
    const named = async () => ({
      label: await trigger.getAttribute("aria-label"),
      // Engines differ on a space where an inline box ends before a comma.
      name: /^- button "([^"]*)"/.exec(await trigger.ariaSnapshot())?.[1]?.replace(/ ,/g, ","),
    });
    const two = await named();
    // The panel's own clicks, not a pointer's: the panel glides as it opens.
    const press = (selector: string) =>
      tab
        .locator(selector)
        .first()
        .evaluate((e) => {
          (e as HTMLElement).click();
        });
    await press('button[popovertarget="p-filters"]:not([popovertargetaction])');
    await press("#p-filters [data-panel-clear]");
    const none = await named();
    await press("#p-filters .cp-checkbox");
    const one = await named();
    await tab.close();
    expect({ two, none, one }).toEqual({
      two: { label: null, name: "Filters, 2 on" },
      none: { label: null, name: "Filters" },
      one: { label: null, name: "Filters, 1 on" },
    });
  }, 60_000);

  it("writes the ladders' numbers and the frames' words at 4.5:1 or more in both themes", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    const low: string[] = [];
    for (const [page, words] of [
      ["index", ".g-ladder > span:not(:first-child)"],
      ["layouts", ".f-box > small"],
    ] as const) {
      await tab.goto(`${origin}/${page}.html`);
      for (const theme of ["light", "dark"]) {
        low.push(...(await lowContrast(tab, words, theme, 4.5)));
      }
    }
    const ladders = await tab.goto(`${origin}/index.html`).then(() =>
      tab.evaluate(() => {
        const box = document.querySelector(".g-ladders");
        return [
          box?.getAttribute("role"),
          box?.getAttribute("tabindex"),
          box?.getAttribute("aria-label"),
        ];
      }),
    );
    await tab.close();
    expect({ low, ladders }).toEqual({ low: [], ladders: ["region", "0", "Colour ladders"] });
  }, 60_000);

  it("draws the series card with ranked bars in its slots and badges the scope page built", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/index.html`);
    const card = tab.locator(".card", { hasText: "In use: a series" });
    const series = await card.evaluate((c) => {
      const paint = (css: string) => {
        const probe = document.createElement("i");
        probe.style.setProperty("color", css);
        document.body.append(probe);
        const colour = getComputedStyle(probe).color;
        probe.remove();
        return colour;
      };
      const fills = [...c.querySelectorAll<HTMLElement>('[data-part="bar"] > span')];
      return {
        build: c.dataset["build"],
        widths: fills.map((f) => Math.round(f.getBoundingClientRect().width)),
        colours: fills.map(
          (f, i) =>
            getComputedStyle(f).backgroundColor === paint(`var(--cp-series-${String(i + 1)})`),
        ),
      };
    });
    await tab.goto(`${origin}/scope.html`);
    const scope = await tab.evaluate(() => document.body.dataset["build"]);
    await tab.close();
    // 6rem bars at 16px: 96px for the largest, the rest in proportion.
    expect({ ...series, scope }).toEqual({
      build: "built",
      widths: [96, 79, 52, 38],
      colours: [true, true, true, true],
      scope: "built",
    });
  }, 60_000);

  it("flips the header card's mark on five presses and turns its cog one tooth", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/navigation.html`);
    const header = tab.locator(".card", { hasText: "Skip to the releases" }).first();
    const wordmark = header.locator(".cp-wordmark");
    // The flip and the stars end within a second, so record them as they start.
    await wordmark.evaluate((w) => {
      const seen = { stars: 0, to: "" };
      Object.assign(window, { seen });
      new MutationObserver((records) => {
        for (const r of records) {
          for (const n of r.addedNodes) {
            if (n instanceof HTMLElement && n.classList.contains("cp-sparkle")) {
              seen.stars++;
            }
          }
        }
      }).observe(document.body, { childList: true });
      w.addEventListener("click", () => {
        const effect = w.querySelector(".cp-mark")?.getAnimations()[0]?.effect;
        seen.to ||= String(
          (effect as KeyframeEffect | undefined)?.getKeyframes().at(-1)?.["rotate"] ?? "",
        );
      });
    });
    // In one task, so the five presses fall within 1.5 seconds under any load.
    await wordmark.evaluate((w) => {
      for (let i = 0; i < 5; i++) {
        (w as HTMLElement).click();
      }
    });
    const flip = await tab.evaluate(
      () => (window as unknown as { seen: { stars: number; to: string } }).seen,
    );
    const settings = header.getByRole("button", { name: "Settings" });
    await settings.evaluate((b) => {
      b.addEventListener("click", () => {
        const effect = b.querySelector(".cp-icon")?.getAnimations()[0]?.effect;
        const to = (effect as KeyframeEffect | undefined)?.getKeyframes().at(-1)?.["rotate"];
        b.dataset["seen"] = String(parseFloat(String(to)) * 6);
      });
    });
    await settings.click();
    const cog = Number(await settings.getAttribute("data-seen"));
    await tab.close();
    expect({ flip, cog: Math.round(cog) }).toEqual({
      flip: { stars: 14, to: "y 1turn" },
      cog: 1,
    });
  }, 60_000);

  it("runs no flip and throws no stars from the header card's mark under the system's reduced motion", async () => {
    const tab = await (browser as Browser).newPage({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    await tab.goto(`${origin}/navigation.html`);
    const wordmark = tab
      .locator(".card", { hasText: "Skip to the releases" })
      .first()
      .locator(".cp-wordmark");
    const seen = await wordmark.evaluate(async (w) => {
      let stars = 0;
      new MutationObserver((records) => {
        for (const r of records) {
          stars += [...r.addedNodes].filter(
            (n) => n instanceof HTMLElement && n.classList.contains("cp-sparkle"),
          ).length;
        }
      }).observe(document.body, { childList: true, subtree: true });
      let turns = 0;
      w.addEventListener("click", () => {
        turns = Math.max(turns, w.querySelector(".cp-mark")?.getAnimations().length ?? 0);
      });
      for (let i = 0; i < 5; i++) {
        (w as HTMLElement).click();
      }
      await new Promise((settled) => setTimeout(settled, 100));
      return { stars, turns, motion: document.documentElement.dataset["motion"] ?? "" };
    });
    await tab.close();
    expect(seen).toEqual({ stars: 0, turns: 0, motion: "" });
  }, 60_000);

  it("says only what the header status module says as the header card steps through its states", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/navigation.html`);
    const card = tab.locator(".card", { hasText: "Skip to the releases" }).first();
    const pill = card.locator(".cp-header-status");
    // Every message the page's announcer regions take, in turn.
    await tab.evaluate(() => {
      const said: string[] = [];
      Object.assign(window, { said });
      new MutationObserver((records) => {
        for (const r of records) {
          const region = r.target;
          if (
            region instanceof HTMLElement &&
            region.parentElement?.hasAttribute("data-cp-live-regions") === true &&
            region.textContent !== ""
          ) {
            said.push(region.textContent);
          }
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
    const pills: string[] = [];
    for (const words of ["Working: 3", "1 warning", "2 problems", "Offline", "All good"]) {
      await card.getByRole("button", { name: "Next status" }).click();
      await expect
        .poll(() => pill.locator(":scope > span:not([data-part])").textContent())
        .toBe(words);
      // The announcer says a message after its 100ms pause.
      await tab.waitForTimeout(300);
      pills.push(`${(await pill.getAttribute("data-state")) ?? ""} ${words}`);
    }
    const said = await tab.evaluate(() => (window as unknown as { said: string[] }).said);
    await tab.close();
    expect({ pills, said }).toEqual({
      pills: [
        "working Working: 3",
        "warning 1 warning",
        "problem 2 problems",
        "offline Offline",
        "ok All good",
      ],
      said: [
        "1 warning: The Nyaa indexer is slow",
        "2 problems: Sonarr rejected the API key",
        "Offline",
        "All good",
      ],
    });
  }, 60_000);

  it("rolls the buttons page's zoom up, down and back to 100% on a press", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/buttons.html`);
    const zoom = tab.getByRole("group", { name: "Zoom" });
    const value = zoom.locator("[data-demo-zoom]");
    // Each line the roll brings in, with the way it enters, read as it starts.
    await value.evaluate((b) => {
      const seen: string[] = [];
      Object.assign(window, { seen });
      new MutationObserver((records) => {
        for (const r of records) {
          for (const n of r.addedNodes) {
            const effect = (n as Element).getAnimations()[0]?.effect as KeyframeEffect | undefined;
            const from = String(effect?.getKeyframes()[0]?.["translate"] ?? "");
            const y = Number.parseFloat(from.split(" ")[1] ?? "0");
            seen.push(`${n.textContent} ${y > 0 ? "up" : y < 0 ? "down" : "still"}`);
          }
        }
      }).observe(b.querySelector(".cp-roll") as Element, { childList: true });
    });
    await zoom.getByRole("button", { name: "Zoom in" }).click();
    await zoom.getByRole("button", { name: "Zoom out" }).click();
    await zoom.getByRole("button", { name: "Zoom out" }).click();
    await value.click();
    const seen = await tab.evaluate(() => (window as unknown as { seen: string[] }).seen);
    await tab.close();
    // The first is the bare text taken into a line before the first roll.
    expect(seen).toEqual(["100% still", "110% up", "100% down", "90% down", "100% up"]);
  }, 60_000);

  it("describes the buttons page's zoom value as resetting to 100%, by keyboard and by pointer", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/buttons.html`);
    const zoom = tab.getByRole("group", { name: "Zoom" });
    const value = zoom.locator("[data-demo-zoom]");
    // The description accname computes from aria-describedby's targets.
    const described = () =>
      value.evaluate((b) =>
        (b.getAttribute("aria-describedby") ?? "")
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? "")
          .join(" ")
          .trim(),
      );
    await zoom.getByRole("button", { name: "Zoom out" }).click();
    await zoom.getByRole("button", { name: "90%", exact: true }).waitFor();
    await tab.keyboard.press("Tab");
    const byKey = {
      focused: await value.evaluate((b) => b === document.activeElement),
      description: await described(),
    };
    await tab.keyboard.press("Escape");
    await tab.mouse.move(0, 0);
    await value.hover();
    await tab
      .waitForFunction(
        () => document.querySelector("[data-demo-zoom]")?.hasAttribute("aria-describedby") === true,
        undefined,
        { timeout: 3000 },
      )
      .catch(() => undefined);
    const byPointer = await described();
    await tab.close();
    expect({ ...byKey, byPointer }).toEqual({
      focused: true,
      description: "Reset to 100%",
      byPointer: "Reset to 100%",
    });
  }, 60_000);

  it("describes the forms page's upload field by its error only while a refused file shows it", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/forms.html`);
    await tab.getByRole("button", { name: "Add a file…" }).click();
    const field = tab.locator("#up-file");
    const described = () => field.evaluate((f) => f.getAttribute("aria-describedby"));
    const rest = await described();
    await field.setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("x"),
    });
    const refused = await described();
    await field.setInputFiles({
      name: "episode.srt",
      mimeType: "text/plain",
      buffer: Buffer.from("x"),
    });
    const taken = await described();
    await tab.close();
    expect({ rest, refused, taken }).toEqual({ rest: null, refused: "up-file-error", taken: null });
  }, 60_000);

  it("highlights a whole search word on the search page when a shorter word is its start", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/search.html`);
    const input = tab.getByRole("textbox", { name: "Search the library and releases" });
    await input.fill("re");
    await input.press("Enter");
    await input.fill("release");
    await tab.waitForFunction(() => {
      const results = document.getElementById("results");
      return results?.hasAttribute("aria-busy") === false && results.querySelector("mark") !== null;
    });
    const firsts = await tab
      .locator('#results > li[data-kind="release"]:not([hidden]) small')
      .evaluateAll((smalls) => smalls.map((s) => s.querySelector("mark")?.textContent ?? ""));
    await tab.close();
    expect(firsts).toEqual(["Release", "Release", "Release"]);
  }, 60_000);

  it("runs the settings page's appearance on the theme module and the accent's swatches", async () => {
    const tab = await (browser as Browser).newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
    });
    await tab.goto(`${origin}/settings.html`);
    const appearance = tab.locator("#st-appearance");
    const theme = appearance.getByRole("radiogroup", { name: "Theme" });
    const accent = appearance.getByRole("radiogroup", { name: "Accent colour" });
    const state = () =>
      tab.evaluate(() => ({
        theme: document.documentElement.dataset["theme"],
        chosen: document.querySelector<HTMLInputElement>('[name="g-theme"]:checked')?.value,
        saved: document.querySelector<HTMLInputElement>('[name="g-theme"]:checked')?.defaultChecked,
        select: document.querySelector<HTMLSelectElement>('.controls [name="theme"]')?.value,
      }));
    // A reveal marks <html> while it runs; record it as it starts.
    await tab.evaluate(() => {
      const seen = { reveal: false };
      Object.assign(window, { seen });
      new MutationObserver(() => {
        seen.reveal ||= document.documentElement.hasAttribute("data-cp-reveal");
      }).observe(document.documentElement, { attributes: true });
    });
    const system = await theme.locator("label").first().innerText();
    const start = await state();
    await theme.getByRole("radio", { name: "Dark", exact: true }).check();
    await tab.waitForFunction(() => document.documentElement.dataset["theme"] === "dark");
    const dark = await state();
    const reveal = await tab.evaluate(
      () =>
        (window as unknown as { seen: { reveal: boolean } }).seen.reveal ||
        !("startViewTransition" in document),
    );
    await theme.getByRole("radio", { name: "System (now dark)" }).check();
    const followed = await state();
    await tab.selectOption('.controls [name="theme"]', "light");
    const pinned = await state();
    await accent.getByRole("radio", { name: "Violet" }).check();
    const violet = await tab.evaluate(() => ({
      hue: document.documentElement.style.getPropertyValue("--cp-accent-h"),
      control: document.querySelector<HTMLInputElement>('.controls [name="hue"]')?.value,
      chroma: document.documentElement.style.getPropertyValue("--cp-accent-c"),
      fill: Math.round(
        Number.parseFloat(
          document
            .querySelector<HTMLInputElement>('.controls [name="hue"]')
            ?.style.getPropertyValue("--cp-range-fill") ?? "",
        ),
      ),
      swatches: new Set(
        [...document.querySelectorAll("#st-appearance .cp-swatch")].map(
          (s) => getComputedStyle(s).backgroundColor,
        ),
      ).size,
    }));
    await tab.evaluate(() => {
      const hue = document.querySelector<HTMLInputElement>('.controls [name="hue"]');
      if (hue !== null) {
        hue.value = "200";
        hue.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    const teal = await accent.getByRole("radio", { name: "Teal" }).isChecked();
    await tab.evaluate(() => {
      const hue = document.querySelector<HTMLInputElement>('.controls [name="hue"]');
      if (hue !== null) {
        hue.value = "120";
        hue.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    const off = await accent.locator("input:checked").count();
    await tab.close();
    expect({ system, start, dark, reveal, followed, pinned, violet, teal, off }).toEqual({
      system: "System (now dark)",
      start: { theme: "light", chosen: "light", saved: true, select: "light" },
      dark: { theme: "dark", chosen: "dark", saved: true, select: "dark" },
      reveal: true,
      followed: { theme: "dark", chosen: "system", saved: true, select: "dark" },
      pinned: { theme: "light", chosen: "light", saved: true, select: "light" },
      violet: { hue: "300", control: "300", chroma: "0.13", fill: 84, swatches: 4 },
      teal: true,
      off: 0,
    });
  }, 60_000);

  it("runs the overlays page's shortcuts from one map, with the list, the rows and the switch", async () => {
    const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(`${origin}/overlays.html`);
    await tab.waitForFunction(() => document.querySelector("[data-build]") !== null);
    const card = tab.locator("#keys-sec .card");
    const list = tab.locator("#keys");
    const groups = () =>
      list
        .locator(".cp-keys > section")
        .evaluateAll((s) =>
          s.map((x) => [...x.querySelectorAll("h3, dt")].map((n) => n.textContent).join(", ")),
        );
    await tab.keyboard.press("?");
    const open = await list.evaluate((d) => (d as HTMLDialogElement).open);
    const drawn = await groups();
    await tab.keyboard.press("Escape");
    await tab.waitForFunction(() => !(document.getElementById("keys") as HTMLDialogElement).open);
    const blur = () =>
      tab.evaluate(() => {
        (document.activeElement as HTMLElement).blur();
      });
    await blur();
    await tab.keyboard.press("j");
    await tab.keyboard.press("j");
    await tab.keyboard.press("x");
    const row = await tab.evaluate(() => document.activeElement?.textContent);
    const boxes = await card
      .getByRole("checkbox")
      .evaluateAll((b) => b.map((x) => (x as HTMLInputElement).checked));
    await card.getByRole("switch", { name: "Single-key shortcuts" }).click();
    const off = await groups();
    await blur();
    await tab.keyboard.press("k");
    const still = await tab.evaluate(() => document.activeElement?.localName);
    await tab.keyboard.press("Control+k");
    const palette = await tab.evaluate(
      () => (document.getElementById("palette") as HTMLDialogElement).open,
    );
    await tab.close();
    expect({ open, drawn, row, boxes, off, still, palette }).toEqual({
      open: true,
      drawn: [
        "Anywhere, Command palette, Go to the command palette, This list",
        "Library, Next row, Previous row, Select the row",
      ],
      row: "Mushishi",
      boxes: [false, true, false],
      off: ["Anywhere, Command palette"],
      still: "body",
      palette: true,
    });
  }, 60_000);

  it("marks a card Mockup while it holds a class the gallery's stylesheet draws", async () => {
    const tab = await (browser as Browser).newPage();
    const errors: string[] = [];
    tab.on("pageerror", (e) => errors.push(e.message));
    await tab.goto(`${origin}/review-fixture.html`);
    await tab
      .waitForFunction(() => document.querySelector("[data-build]") !== null, null, {
        timeout: 10_000,
      })
      .catch(() => undefined);
    const builds = await tab.$$eval(".card", (cards) =>
      cards.map((c) => [c.id, c.getAttribute("data-build")]),
    );
    await tab.close();
    expect({ errors, builds }).toEqual({
      errors: [],
      builds: [
        ["legacy", "mockup"],
        ["library", "built"],
        ["footer", "built"],
      ],
    });
  }, 60_000);

  it.each(pageNames)(
    "runs %s's script to its end inside a sandboxed frame, as a preview tab shows it",
    async (page) => {
      const tab = await (browser as Browser).newPage();
      const errors: string[] = [];
      tab.on("pageerror", (e) => errors.push(e.message));
      await tab.goto(`${origin}/framed/${page}`);
      const frame = tab.frames()[1];
      // The marks run last, so a page they reach ran every wiring before them.
      // The module runs to its end before the frame loads, which delays the
      // tab's load that goto waits for: a later look could find nothing more.
      const marked = await frame?.evaluate(() => document.querySelector("[data-build]") !== null);
      await tab.close();
      expect({ errors, marked }).toEqual({ errors: [], marked: true });
    },
    60_000,
  );
});
