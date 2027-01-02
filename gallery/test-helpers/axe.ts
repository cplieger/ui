import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

import type * as Axe from "axe-core";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { frameNames, pageNames, templateNames } from "../build.js";
import { serveGallery, type Served } from "../serve.js";

const AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const SYSTEM = join(import.meta.dirname, "..", "..", "docs", "system");

// Each ruled in docs/accessibility.md "axe rules". Frames are pages of their
// own here, so axe has none to look into.
const LEFT_OUT = [
  "aria-roledescription",
  "audio-caption",
  "frame-tested",
  "hidden-content",
  "landmark-complementary-is-top-level",
  "target-size",
];
/** Holds only where a person asks for more contrast. */
const ENHANCED = "color-contrast-enhanced";
// axe files these rules' real failures as needs review.
const DOUBT_FAILS = [
  "aria-braille-equivalent",
  "aria-prohibited-attr",
  "bypass",
  "duplicate-id-aria",
  "frame-title-unique",
  "identical-links-same-purpose",
  "no-autoplay-audio",
];

const wide = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };
const STATES = {
  "light, wide": { colorScheme: "light", viewport: wide },
  "dark, wide": { colorScheme: "dark", viewport: wide },
  "light, phone": { colorScheme: "light", viewport: phone },
  "dark, phone": { colorScheme: "dark", viewport: phone },
  "light, more contrast": { colorScheme: "light", viewport: wide, contrast: "more" },
  "dark, more contrast": { colorScheme: "dark", viewport: wide, contrast: "more" },
} as const satisfies Record<string, BrowserContextOptions>;

/** What a person presses to open something over the page. */
const OPENERS =
  "button:is([popovertarget], [commandfor], [aria-haspopup], [data-ask], [data-toast], [data-toast-kind], [data-toast-undo], [data-toast-sticky], [data-toast-busy], [data-toast-again], [data-full])";

declare const axe: typeof Axe;

/** Runs in the page: what is wrong in `within`, or in the page, one line for
 *  each element, and the rules that did not run. */
async function look(to: {
  within: string | null;
  enhanced: boolean;
  leftOut: string[];
  doubtFails: string[];
  rule: string;
}): Promise<string[]> {
  // axe takes a separator for plain structure. One that holds the focus is a
  // widget: https://www.w3.org/TR/wai-aria-1.2/#separator
  axe.configure({
    standards: { ariaRoles: { separator: { type: "widget" } } },
  } as unknown as Axe.Spec);
  const rules = to.enhanced
    ? [to.rule]
    : axe
        .getRules()
        .map((r) => r.ruleId)
        .filter((id) => id !== to.rule && !to.leftOut.includes(id));
  const run = await axe.run(to.within ?? document, {
    runOnly: { type: "rule", values: rules },
    iframes: false,
  });
  const ran = new Set(
    [run.violations, run.incomplete, run.passes, run.inapplicable].flat().map((r) => r.id),
  );
  return [
    ...rules
      .filter((id) => !ran.has(id) && !(id === "bypass" && to.within !== null))
      .map((id) => `${id} did not run`),
    ...(to.within === null && run.passes.length === 0 ? ["nothing was there to look at"] : []),
    ...[...run.violations, ...run.incomplete.filter((r) => to.doubtFails.includes(r.id))].flatMap(
      (r) => r.nodes.map((n) => `${r.id}: ${n.target.join(" ")} (${n.html.slice(0, 120)})`),
    ),
  ];
}

const PAGES = [
  ...[...pageNames, ...frameNames, ...templateNames].map((name) => `${name}.html`),
  ...readdirSync(SYSTEM)
    .filter((file) => file.endsWith(".html"))
    .map((file) => `docs/system/${file}`),
];

/** A test for each page in each of these states, in a file of their own, so
 *  that the files run side by side. */
export function axeTests(...states: (keyof typeof STATES)[]): void {
  // A page with sixty menus takes a while. Three minutes of silence would end
  // the run (src/testing/test-helpers/silence-probe.ts).
  describe("axe finds nothing on any page of the gallery", { timeout: 120_000 }, () => {
    let browser: Browser;
    let served: Served;
    beforeAll(async () => {
      [browser, served] = await Promise.all([chromium.launch(), serveGallery()]);
    }, 120_000);
    afterAll(async () => {
      await browser.close();
      await served.close();
    });

    const check = (page: Page, within: string | null, enhanced: boolean): Promise<string[]> =>
      page.evaluate(look, {
        within,
        enhanced,
        leftOut: LEFT_OUT,
        doubtFails: DOUBT_FAILS,
        rule: ENHANCED,
      });

    it("sees a button without a name", async () => {
      const page = await browser.newPage();
      await page.setContent(
        '<!doctype html><html lang="en"><title>A</title><main><h1>A</h1><button></button></main></html>',
      );
      await page.addScriptTag({ path: AXE });
      expect(await check(page, null, false)).toEqual([
        expect.stringMatching(/^button-name: button /u),
      ]);
      await page.close();
    });

    describe.for(states)("%s", (state) => {
      const options: BrowserContextOptions = STATES[state];
      const enhanced = options.contrast === "more";
      let context: BrowserContext;
      beforeAll(async () => {
        context = await browser.newContext({
          ...options,
          reducedMotion: "reduce",
          bypassCSP: true,
        });
      });
      afterAll(async () => {
        await context.close();
      });

      it.for(PAGES)("%s", async (name) => {
        const wrong: Record<string, string[]> = {};
        const add = (at: string, found: string[]): void => {
          if (found.length > 0) {
            wrong[at] = found;
          }
        };
        const page = await context.newPage();
        const broken: string[] = [];
        page.on("pageerror", (e) => broken.push(String(e)));
        await page.goto(
          name.startsWith("docs/")
            ? pathToFileURL(join(SYSTEM, basename(name))).href
            : `${served.origin}/${name}`,
        );
        // A gallery page is written in the light theme, whatever the device
        // asks for.
        await page.evaluate(
          (theme) => {
            document.documentElement.dataset["theme"] = theme;
          },
          state.startsWith("dark") ? "dark" : "light",
        );
        await page.addScriptTag({ path: AXE });
        // A page that draws itself late is looked at once it has come to rest.
        await page.evaluate(
          () =>
            new Promise<void>((done) => {
              for (const el of document.querySelectorAll<HTMLDetailsElement>(
                "details:not([open])",
              )) {
                el.removeAttribute("name");
                el.open = true;
              }
              // The app puts its task here, with the page's heading.
              const task = document.querySelector("#gate-panel:empty");
              task?.append(Object.assign(document.createElement("h1"), { textContent: "Sign in" }));
              const end = setTimeout(done, 4000);
              let quiet = setTimeout(done, 400);
              new MutationObserver(() => {
                clearTimeout(quiet);
                quiet = setTimeout(() => {
                  clearTimeout(end);
                  done();
                }, 400);
              }).observe(document, { childList: true, attributes: true, subtree: true });
            }),
        );
        const openers = await page.evaluate((sel) => {
          return [...document.querySelectorAll<HTMLElement>(sel)]
            .filter((el) => el.checkVisibility())
            .map((el, n) => {
              el.dataset["axeOpener"] = String(n);
              return [n, el.getAttribute("aria-label") ?? el.textContent.trim()] as const;
            });
        }, OPENERS);
        add("at rest", await check(page, null, enhanced));
        const seen = new Set<string>();
        for (const [n, words] of openers) {
          const open = await page.evaluate(async (at) => {
            document.querySelector<HTMLElement>(`[data-axe-opener="${String(at)}"]`)?.click();
            // A colour is measured once what opened has stopped fading. What
            // runs longer is no fade, such as the time a toast stays.
            await new Promise((done) => setTimeout(done, 50));
            await Promise.allSettled(
              document
                .getAnimations()
                .filter((a) => Number(a.effect?.getComputedTiming().endTime) <= 1000)
                .map((a) => a.finished),
            );
            const shown = [
              ...document.querySelectorAll<HTMLElement>("[popover]:popover-open, dialog[open]"),
            ].filter((el) => el.checkVisibility() && el.textContent.trim() !== "");
            for (const el of shown) {
              el.setAttribute("data-axe-at", "");
            }
            return shown.map((el) => el.textContent).join("\n");
          }, n);
          // A menu that says the same for each row is looked at once.
          if (open !== "" && !seen.has(open)) {
            seen.add(open);
            add(`"${words}" pressed`, await check(page, "[data-axe-at]", enhanced));
          } else if (open === "") {
            add(`"${words}"`, ["opens nothing"]);
          }
          await page.evaluate(() => {
            for (const el of document.querySelectorAll<HTMLElement>("[data-axe-at]")) {
              el.removeAttribute("data-axe-at");
            }
            for (const el of document.querySelectorAll<HTMLElement>("[popover]:popover-open")) {
              el.hidePopover();
            }
            for (const el of document.querySelectorAll<HTMLDialogElement>("dialog[open]")) {
              el.close();
            }
          });
        }
        add("its script", broken);
        await page.close();
        expect(wrong).toEqual({});
      });
    });

    it("missed no file of a page", () => {
      expect([...served.missing]).toEqual([]);
    });
  });
}
