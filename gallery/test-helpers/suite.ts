import { readdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { build, type Plugin } from "esbuild";
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserType,
  type ElementHandle,
  type Frame,
  type Page,
} from "playwright";
import { afterAll, beforeAll, describe, expect, it as every } from "vitest";

import { frameNames, pageNames, templateNames } from "../build.js";
import { serveGallery, type Served } from "../serve.js";

const ENGINES: Record<string, BrowserType> = { chromium, firefox, webkit };
const SYSTEM_DIR = join(import.meta.dirname, "..", "..", "docs", "system");
const SYSTEM_SCREENS = readdirSync(SYSTEM_DIR).filter((file) => file.endsWith(".html"));

/** Runs in the page, and changes it: the id of each aria-required control with
 *  no mark from step 2 of the forms pattern, the field's `.cp-help` reading
 *  "Required." or a `.cp-required` reading "(Required)" in the control's label
 *  or a `.cp-label` of its field. Nothing else counts. A control with no box
 *  first has its closed `details`, `dialog` and popover ancestors opened and every
 *  ancestor's `hidden` dropped; one still without a box is missing. The mark must
 *  pass `checkVisibility`, be at least a pixel each way in the page's scroll area,
 *  lie inside each ancestor clipping its overflow (not a scroller), and show its text uncut. */
const requiredWithoutMark = (): string[] => {
  const root = document.documentElement;
  const start =
    getComputedStyle(root).direction === "rtl" ? root.clientWidth - root.scrollWidth : 0;
  const inScrollArea = (rect: DOMRect): boolean =>
    rect.left >= start - scrollX - 0.5 &&
    rect.right <= start + root.scrollWidth - scrollX + 0.5 &&
    rect.top >= -scrollY - 0.5 &&
    rect.bottom <= root.scrollHeight - scrollY + 0.5;
  const clips = (el: Element): [boolean, boolean] => {
    const style = getComputedStyle(el);
    const paint = /paint|strict|content/.test(style.contain);
    const axis = (overflow: string) => paint || overflow === "hidden" || overflow === "clip";
    return [axis(style.overflowX), axis(style.overflowY)];
  };
  const insideClips = (mark: Element, rect: DOMRect): boolean => {
    for (let el = mark.parentElement; el !== null && el !== root; el = el.parentElement) {
      const [x, y] = clips(el);
      const box = el.getBoundingClientRect();
      const left = box.left + el.clientLeft;
      const top = box.top + el.clientTop;
      if (
        (x && (rect.left < left - 0.5 || rect.right > left + el.clientWidth + 0.5)) ||
        (y && (rect.top < top - 0.5 || rect.bottom > top + el.clientHeight + 0.5))
      ) {
        return false;
      }
    }
    return true;
  };
  // An inline box's clientWidth is 0 (https://www.w3.org/TR/cssom-view-1/#dom-element-clientwidth),
  // and Gecko still reports its scrollWidth, so only a box that clips its own overflow is measured.
  const whole = (mark: Element): boolean => {
    const [x, y] = clips(mark);
    return (
      (!x || mark.scrollWidth <= mark.clientWidth) && (!y || mark.scrollHeight <= mark.clientHeight)
    );
  };
  const shows = (mark: HTMLElement, field: Element): boolean => {
    const away = mark.closest(".cp-visually-hidden");
    if (away !== null && field.contains(away)) {
      return false;
    }
    const rect = mark.getBoundingClientRect();
    return (
      mark.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
        contentVisibilityAuto: true,
      }) &&
      rect.width >= 1 &&
      rect.height >= 1 &&
      inScrollArea(rect) &&
      insideClips(mark, rect) &&
      whole(mark)
    );
  };
  const reveal = (control: Element): void => {
    for (let el = control.parentElement; el !== null; el = el.parentElement) {
      if (el instanceof HTMLDetailsElement) {
        el.open = true;
      } else if (el instanceof HTMLDialogElement && !el.open) {
        el.show();
      } else if (el instanceof HTMLElement && el.matches("[popover]:not(:popover-open)")) {
        el.showPopover();
      }
      el.removeAttribute("hidden");
    }
  };
  return [...document.querySelectorAll<HTMLElement>('[aria-required="true"]')].flatMap(
    (control) => {
      const id = control.id !== "" ? control.id : control.outerHTML;
      const field = control.closest(".cp-field, .cp-choices");
      if (field === null) {
        return [id];
      }
      const labels = [
        ...((control as Partial<HTMLInputElement>).labels ?? []),
        ...field.querySelectorAll(".cp-label"),
      ];
      const marks = [
        ...[...field.querySelectorAll<HTMLElement>(".cp-help")].filter(
          (help) => help.textContent.trim() === "Required.",
        ),
        ...labels
          .flatMap((label) => [...label.querySelectorAll<HTMLElement>(".cp-required")])
          .filter((mark) => mark.textContent.trim() === "(Required)"),
      ];
      if (!control.checkVisibility()) {
        reveal(control);
      }
      if (!control.checkVisibility()) {
        return [id];
      }
      return marks.some((mark) => shows(mark, field)) ? [] : [id];
    },
  );
};

// The cards of a page whose stylesheet, by its gallery-classes list, draws
// `loader` and the chrome classes `card` and `stage`.
const REVIEW_CLASSES = "card loader stage";
const REVIEW_MAIN = `<main class="play">
<article class="card" id="legacy"><h2>Legacy</h2><div class="stage"><span class="loader"></span></div></article>
<article class="card" id="library"><h2>Library</h2><div class="stage"><span class="cp-loader"></span></div></article>
<article class="card" id="footer"><h2>Footer</h2><p>Text</p><footer><span class="loader"></span></footer></article>
</main>`;

/** Runs in the page: the start of each form owning a control that matches `field`
 *  whose method or a submitter's formmethod is not dialog, and whether `#su-key` is
 *  owned by a form it holds. A control belongs to its `.form`, so one outside the form
 *  by a `form` attribute counts, and an image submitter, which `form.elements` leaves
 *  out, is read too. */
const sendingForms = (field: string): { sending: string[]; keyHeld: boolean } => {
  const controls = [
    ...document.querySelectorAll<
      HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >("button, input, select, textarea"),
  ];
  const kept = new Set(
    controls.flatMap((c) => (c.form !== null && c.matches(field) ? [c.form] : [])),
  );
  const methods = (f: HTMLFormElement) => [
    f.method,
    ...controls
      .filter(
        (c): c is HTMLButtonElement | HTMLInputElement =>
          c.form === f &&
          (c instanceof HTMLButtonElement || c instanceof HTMLInputElement) &&
          (c.type === "submit" || c.type === "image") &&
          c.hasAttribute("formmethod"),
      )
      .map((c) => c.formMethod),
  ];
  const key = document.querySelector("#su-key");
  return {
    sending: [...kept]
      .filter((f) => methods(f).some((m) => m !== "dialog"))
      .map((f) => f.outerHTML.slice(0, 80)),
    keyHeld: key instanceof HTMLInputElement && key.form !== null && kept.has(key.form),
  };
};

/** The live region's words once they read `want`, or what it holds after 5s:
 *  a count waits out its debounce and announce's gap, which run late under load. */
async function heardIn(tab: Page, region: string, want: string): Promise<string | undefined> {
  await tab
    .waitForFunction(
      ([sel, words]) => document.querySelector(sel)?.textContent.trim() === words,
      [region, want] as const,
      { timeout: 5_000 },
    )
    .catch(() => undefined);
  return tab.evaluate((sel) => document.querySelector(sel)?.textContent.trim(), region);
}

/** Records every nonempty write to an announcer region from the page's start,
 *  which `heardSoFar` reads. */
async function recordHeard(tab: Page): Promise<void> {
  await tab.addInitScript(() => {
    const heard: string[] = [];
    Object.assign(globalThis, { cpHeard: heard });
    new MutationObserver((records) => {
      for (const record of records) {
        const node = record.target;
        const region = (node instanceof Element ? node : node.parentElement)?.closest(
          "[data-cp-live-regions] > [aria-live]",
        );
        const words = region?.textContent.trim() ?? "";
        if (words !== "") {
          heard.push(words);
        }
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
}

/** Each update of a live region so far; one can hold several announcements. */
function heardSoFar(tab: Page): Promise<string[] | undefined> {
  return tab.evaluate(() => (globalThis as { cpHeard?: string[] }).cpHeard);
}

// WCAG 2.5.3 Label in Name: an account button is named by the initials it
// shows then ", account", or "Account" alone over an avatar with no text.
// Runs in the page, so it closes over nothing.
const misnamedAccounts = (): string[] =>
  [...document.querySelectorAll<HTMLElement>(".cp-account")].flatMap((b) => {
    const text = b.innerText.trim();
    const name = b.getAttribute("aria-label") ?? "";
    return name === (text === "" ? "Account" : `${text}, account`) ? [] : [`${name} / ${text}`];
  });

// The library's source with each `export function enhance…` wrapped to count
// its calls per element in `globalThis.cpCalls`, so a test sees every owner
// of a control: the gallery's calls and a component's calls inside the library.
// The helper is a function declaration, hoisted above the module's own exports.
const COUNT_CALLS = `
function cpCountCalls(name, enhance) {
  return function (el, ...rest) {
    const calls = (globalThis.cpCalls ??= new Map());
    if (el instanceof Element) {
      const seen = calls.get(el) ?? {};
      seen[name] = (seen[name] ?? 0) + 1;
      calls.set(el, seen);
    }
    return enhance.call(this, el, ...rest);
  };
}
`;
const countEnhancers: Plugin = {
  name: "count-enhancers",
  setup(on) {
    on.onLoad({ filter: /[\\/]src[\\/].*\.ts$/ }, async ({ path }) => {
      const source = await readFile(path, "utf8");
      const names = [
        ...new Set([...source.matchAll(/^export function (enhance\w+)/gm)].map((m) => m[1] ?? "")),
      ];
      if (names.length === 0) {
        return undefined;
      }
      let contents = source;
      for (const name of names) {
        contents = contents.replace(
          new RegExp(`^export function ${name}\\b`, "gm"),
          `function ${name}Raw`,
        );
      }
      for (const name of names) {
        contents += `\nexport const ${name} = cpCountCalls("${name}", ${name}Raw);`;
      }
      return { contents: contents + COUNT_CALLS, loader: "ts" };
    });
  },
};
/** Where the counted bundles are: gallery.js and frame.js built with countEnhancers. */
let counted = "";
let origin = "";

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

/** Resolves once the page's loading regions have drawn: the count of
 *  `aria-busy` regions has held still for 1.5 s, or at once when none is
 *  busy. A demo that never answers stays busy, so the count, not zero, is
 *  the signal. It ticks on `setTimeout`, which a sweep that stops the
 *  page's `setInterval` leaves running. The account page draws some eighty
 *  screens, so a check there begins with it. */
async function drawn(tab: Page): Promise<void> {
  // A read shows nothing for its first 150 ms (skeletonTiming), so a region
  // that has just begun one counts as busy only after them.
  await tab.evaluate(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, 200);
      }),
  );
  await tab.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const busy = (): number => document.querySelectorAll('[aria-busy="true"]').length;
        let last = busy();
        if (last === 0) {
          resolve();
          return;
        }
        let still = 0;
        const tick = (): void => {
          const now = busy();
          still = now === last ? still + 100 : 0;
          last = now;
          if (still >= 1500) {
            resolve();
          } else {
            setTimeout(tick, 100);
          }
        };
        setTimeout(tick, 100);
      }),
  );
}

type Kind = "self" | "one" | "none" | "many";
interface Point {
  readonly x: number;
  readonly y: number;
}
/** The page side of the hover and row sweeps, which `installProbe` sets
 *  on the tab's `globalThis.cpProbe`. */
interface Probe {
  readonly park: Point;
  /** How many popovers and dialogs the page has. */
  layers(): number;
  /** Shows layer `i`; says whether it shows. */
  open(i: number): boolean;
  close(i: number): void;
  /** Gathers the non-controls a `:hover` rule could paint, in layer `i`
   *  or, given null, the page; returns their count. */
  hoverables(layer: number | null): number;
  /** Scrolls hoverable `i` into view and takes its paint, with the mouse
   *  parked; the point to hover it at, null when controls cover it, or
   *  why it cannot be hovered. */
  aim(i: number): Point | string | null;
  /** What hovering hoverable `i` changed. */
  diff(i: number): Promise<string[]>;
  /** Whether the paint, the mouse parked, matches neither the last aim's,
   *  which a hover rule reverts to, nor the last diff's, which a hover that
   *  sticks keeps: the page changed by itself, as a live job that ends. */
  strayed(): Promise<boolean>;
  /** Gathers the rows in layer `i` or the page; returns their kinds. */
  rows(layer: number | null): Kind[];
  /** Scrolls row `i` into view and takes its paint: a one-action row's
   *  point is its far end, any other's a point of it no control covers. */
  aimRow(i: number): Point | string;
  /** Whether row `i`'s box moved since its last aim, as content above it
   *  that a fake server fills late; WebKit keeps no scroll anchor. */
  rowMoved(i: number): boolean;
  /** What hovering, then pressing, row `i` did wrong. */
  checkRow(i: number, step: "hover" | "press" | "ring"): Promise<string[]>;
  /** Gathers one-action row `i`'s parts other than its action that are
   *  focusable or carry a tip; returns whether each toggles on a tap. */
  parts(i: number): boolean[];
  /** Scrolls part `j` into view; the point to hover it at, its centre once
   *  layout settles. Arms the rest and the tip's wait for the mouse's move
   *  there. The press's click is caught unless `tap`, whose click the tip
   *  toggles at. */
  aimPart(j: number, tap?: boolean): Promise<Point>;
  /** Whether the mouse's move reached the last aimed part where it was
   *  aimed, rather than where a layout change since moved it. */
  landed(): Promise<boolean>;
  /** What part `j` did wrong under the mouse resting on it, the mouse
   *  held down on it or a press on it; or, in a page with a touchscreen,
   *  after a finger's tap on it ("tap") and a second tap ("untap"). */
  checkPart(j: number, step: "rest" | "down" | "press" | "tap" | "untap"): Promise<string[]>;
}

/**
 * Sets `globalThis.cpProbe`. Self-contained, since Playwright sends this
 * function's source to the page. A control is one by its tag or role, or
 * a row the library marks as one action; a hover is any paint change.
 */
async function installProbe(): Promise<void> {
  const ACTION =
    'a[href], button, input:not([type="hidden"]), select, textarea, summary, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="switch"], [role="tab"], [role="slider"], [role="spinbutton"], [role="combobox"], [role="option"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="treeitem"]';
  const CONTROL = `${ACTION}, [data-cp-row-action]`;
  // A popup's option is a list row whose popup marks the reached option
  // and draws its hover; css/system.css's popup option tests hold those.
  const ROWS =
    '.cp-list-row:not([role="option"], [role^="menuitem"]), .cp-table tbody tr:not([data-part="spacer"])';
  const SELECTED =
    '[aria-current]:not([aria-current="false"]), label:has(> :is(.cp-checkbox, .cp-radio):checked), [aria-selected="true"]';
  const PAINT = [
    "background-color",
    "background-image",
    "border-top-color",
    "border-right-color",
    "border-bottom-color",
    "border-left-color",
    "color",
    "box-shadow",
    "outline-style",
    "outline-color",
    "text-decoration-line",
    "text-decoration-color",
    "opacity",
    "filter",
    "scale",
    "transform",
    "translate",
  ];
  const isControl = (el: Element): boolean =>
    el.matches(CONTROL) || (el instanceof HTMLLabelElement && el.control !== null);
  /** Whether `el` or an ancestor up to `top`, or to the root, is a control. */
  const underControl = (el: Element, top: Element | null): boolean => {
    for (let n: Element | null = el; n !== null; n = n === top ? null : n.parentElement) {
      if (isControl(n)) {
        return true;
      }
    }
    return false;
  };
  const name = (el: Element): string =>
    `${el.localName}${[...el.classList].map((c) => `.${c}`).join("")} "${el.textContent.trim().replace(/\s+/g, " ").slice(0, 30)}"`;
  const where = (el: Element): string =>
    el.closest(".card")?.querySelector("h2, h3")?.textContent.trim() ??
    el.closest("[popover], dialog")?.id ??
    "";

  const style = document.createElement("style");
  style.textContent =
    "*, *::before, *::after { transition: none !important; animation-play-state: paused !important; }";
  document.head.append(style);
  const park = document.createElement("div");
  Object.assign(park.style, {
    position: "fixed",
    insetBlockEnd: "0",
    insetInlineEnd: "0",
    inlineSize: "4px",
    blockSize: "4px",
    zIndex: "2147483647",
  });
  document.body.append(park);

  const split = (sel: string): string[] => {
    const out: string[] = [];
    let depth = 0;
    let cur = "";
    for (const ch of sel) {
      depth += "([".includes(ch) ? 1 : ")]".includes(ch) ? -1 : 0;
      if (ch === "," && depth === 0) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    return [...out, cur.trim()].filter((s) => s !== "");
  };
  /** The selector up to the end of the compound holding :hover, unhovered. */
  const hovered = (sel: string): string | null => {
    const at = sel.indexOf(":hover");
    if (at < 0) {
      return null;
    }
    let depth = 0;
    let end = at + 6;
    for (; end < sel.length; end++) {
      const ch = sel.charAt(end);
      if ("([".includes(ch)) {
        depth++;
      } else if (")]".includes(ch)) {
        if (depth === 0) {
          break;
        }
        depth--;
      } else if (depth === 0 && /[\s>+~]/.test(ch)) {
        break;
      }
    }
    return sel.slice(0, end).replaceAll(":hover", "") || "*";
  };
  const compounds = new Set<string>();
  const visit = (rules: CSSRuleList, parents: string[]): void => {
    for (const rule of rules) {
      let sels = parents;
      if (rule instanceof CSSStyleRule) {
        const own = split(rule.selectorText);
        sels =
          parents.length === 0
            ? own
            : parents.flatMap((p) =>
                own.map((s) =>
                  s.includes("&") ? s.replaceAll("&", `:is(${p})`) : `:is(${p}) ${s}`,
                ),
              );
        for (const s of sels) {
          const h = hovered(s);
          if (h !== null) {
            compounds.add(h);
          }
        }
      }
      if ("cssRules" in rule) {
        visit(rule.cssRules as CSSRuleList, sels);
      }
    }
  };
  for (const sheet of document.styleSheets) {
    visit(sheet.cssRules, []);
  }

  const layers = [...document.querySelectorAll<HTMLElement>("[popover], dialog")];
  const scopeOf = (layer: number | null): ParentNode =>
    layer === null ? document : (layers[layer] ?? document);
  const shown = (el: Element): boolean => {
    const box = el.getBoundingClientRect();
    return el.checkVisibility() && box.width > 0 && box.height > 0 && el !== park;
  };
  const paint = (el: Element, pseudo?: string): string[] => {
    const cs = getComputedStyle(el, pseudo);
    return PAINT.map((p) => cs.getPropertyValue(p));
  };
  interface Shot {
    readonly el: Element;
    readonly pseudo: string | undefined;
    readonly value: string[];
  }
  const take = (els: Iterable<Element>, also: Element | null): Shot[] => [
    ...[...els].map((el) => ({ el, pseudo: undefined, value: paint(el) })),
    ...(also === null
      ? []
      : ["::before", "::after"].map((pseudo) => ({
          el: also,
          pseudo,
          value: paint(also, pseudo),
        }))),
  ];
  const changes = (shots: readonly Shot[]): string[] =>
    shots.flatMap(({ el, pseudo, value }) => {
      const now = paint(el, pseudo);
      const props = PAINT.filter((_, k) => now[k] !== value[k]);
      return props.length === 0 ? [] : [`${name(el)}${pseudo ?? ""} ${props.join(",")}`];
    });
  // A part of an open layer is in view already; scrolling the page under
  // an anchored popover leaves it a frame behind in WebKit.
  const reveal = (el: Element): void => {
    if (el.closest(":popover-open, dialog[open]") === null) {
      el.scrollIntoView({ block: "center", inline: "nearest" });
    }
  };
  const frame = (): Promise<void> =>
    new Promise((ok) => {
      requestAnimationFrame(() => {
        ok();
      });
    });
  /** A point of `el` in view whose hit, up to `el`, is no control. */
  const blank = (el: Element): Point | null => {
    for (const box of el.getClientRects()) {
      for (const fy of [0.5, 0.2, 0.8, 0.1, 0.35, 0.65, 0.9]) {
        for (const fx of [0.5, 0.15, 0.85, 0.03, 0.97, 0.3, 0.7]) {
          // Firefox and WebKit truncate a fractional mouse position, so the
          // point tested is the whole pixel the mouse will reach.
          const x = Math.floor(box.left + box.width * fx);
          const y = Math.floor(box.top + box.height * fy);
          if (x < 0 || y < 0 || x >= innerWidth - 8 || y >= innerHeight - 8) {
            continue;
          }
          const hit = document.elementFromPoint(x, y);
          if (hit !== null && el.contains(hit) && !underControl(hit, el)) {
            return { x, y };
          }
        }
      }
    }
    return null;
  };

  let hoverables: Element[] = [];
  let shots: Shot[] = [];
  let lit: Shot[] = [];
  let rows: { row: Element; kind: Kind; action: HTMLElement | null }[] = [];
  let parts: {
    part: HTMLElement;
    row: (typeof rows)[number];
    at: Point;
    idle: string[];
  }[] = [];
  let pressed: EventTarget | null = null;
  let aimed = "";
  const boxOf = (el: Element): string => {
    const b = el.getBoundingClientRect();
    return `${String(b.left)},${String(b.top)},${String(b.width)},${String(b.height)}`;
  };
  // Only a row's press is caught, so a layer's opener still opens it.
  let catching = false;
  addEventListener(
    "click",
    (e) => {
      if (catching) {
        pressed = e.target;
        e.preventDefault();
        e.stopPropagation();
      }
    },
    { capture: true },
  );

  const classify = (row: Element): { row: Element; kind: Kind; action: HTMLElement | null } => {
    // A checkbox or radio row is the label of its own input, a press on it
    // the input's.
    if (
      row.matches("a[href], button") ||
      (row instanceof HTMLLabelElement && row.control !== null && row.contains(row.control))
    ) {
      return { row, kind: "self", action: row as HTMLElement };
    }
    // A tip toggle keeps its own target and never counts, as list-row.ts rules.
    const actions = [...row.querySelectorAll<HTMLElement>(ACTION)].filter((a) => {
      if (a.matches("[data-cp-tip-toggle]")) {
        return false;
      }
      const layer = a.parentElement?.closest("[popover]");
      return layer == null || layer.contains(row);
    });
    const [only] = actions;
    if (actions.length === 1 && only?.matches("a[href], button") === true) {
      return { row, kind: "one", action: only };
    }
    return { row, kind: actions.length === 0 ? "none" : "many", action: null };
  };

  const FOCUSABLE = '[tabindex]:not([tabindex="-1"]), [data-cp-tip-toggle]';
  /** A row's fill: its own background, and a table row's cells'. */
  const fills = (row: Element): string[] =>
    [row, ...(row instanceof HTMLTableRowElement ? row.cells : [])].map(
      (el) => getComputedStyle(el).backgroundColor,
    );
  const tipSays = (): string | null => {
    const tip = document.querySelector(".cp-tooltip");
    return tip?.matches(":popover-open") === true ? tip.textContent : null;
  };
  /** Polls for the tip to say `words`, as long as a mouse rest takes. */
  const tipFor = async (words: string): Promise<boolean> => {
    for (let n = 0; n < 40; n++) {
      if (tipSays() === words) {
        return true;
      }
      await new Promise((ok) => setTimeout(ok, 50));
    }
    return false;
  };
  let armed = new AbortController();
  let landing: Promise<boolean> = Promise.resolve(false);
  let tipShown: Promise<boolean> = Promise.resolve(false);
  // Playwright's move resolves once the page has had its events, so a
  // read after it finds the move delivered or never coming.
  let moved = false;
  const landedNow = (): Promise<boolean> => (moved ? landing : Promise.resolve(false));
  /** Waits for the mouse's move to `at`: whether `part` is still centred
   *  there, and from then, for the tip to say `words` within the 2 s a
   *  mouse rest takes, read once more at its end. */
  const arm = (part: HTMLElement, at: Point, words: string | undefined): void => {
    let land = (_still: boolean): void => undefined;
    let say = (_shows: boolean): void => undefined;
    landing = new Promise((ok) => {
      land = ok;
    });
    tipShown = new Promise((ok) => {
      say = ok;
    });
    armed.abort();
    moved = false;
    const off = new AbortController();
    armed = off;
    // Only the move to `at` counts: an engine's own move on a layout
    // change, the mouse still parked, does not start the rest.
    addEventListener(
      "pointermove",
      (e) => {
        if (Math.abs(e.clientX - at.x) > 1 || Math.abs(e.clientY - at.y) > 1) {
          return;
        }
        off.abort();
        moved = true;
        const box = part.getBoundingClientRect();
        land(
          Math.abs(box.left + box.width / 2 - at.x) < 0.5 &&
            Math.abs(box.top + box.height / 2 - at.y) < 0.5,
        );
        if (words === undefined) {
          say(true);
          return;
        }
        const done = (shows: boolean): void => {
          clearTimeout(end);
          seen.disconnect();
          heard.abort();
          say(shows);
        };
        const look = (): void => {
          if (tipSays() === words) {
            done(true);
          }
        };
        const end = setTimeout(() => {
          done(tipSays() === words);
        }, 2000);
        const seen = new MutationObserver(look);
        seen.observe(document.body, { childList: true, characterData: true, subtree: true });
        const heard = new AbortController();
        addEventListener("toggle", look, { capture: true, signal: heard.signal });
      },
      { capture: true, signal: off.signal },
    );
  };
  const probe: Probe = {
    park: { x: innerWidth - 2, y: innerHeight - 2 },
    layers: () => layers.length,
    open(i) {
      const l = layers[i];
      if (l === undefined) {
        return false;
      }
      // A layer opens as a person opens it, through its opener in view,
      // which pairs an anchored popover with it; shown by script alone,
      // WebKit places the popover at its opener's place in the page.
      const opener =
        l.id === ""
          ? null
          : document.querySelector<HTMLElement>(
              `[popovertarget="${CSS.escape(l.id)}"]:not([popovertargetaction="hide"])`,
            );
      if (opener?.checkVisibility() === true) {
        opener.scrollIntoView({ block: "start", inline: "nearest" });
        opener.click();
        if (l.matches(":popover-open")) {
          return shown(l);
        }
      }
      try {
        if (l instanceof HTMLDialogElement) {
          l.show();
        } else {
          l.showPopover();
        }
      } catch {
        return false;
      }
      return shown(l);
    },
    close(i) {
      const l = layers[i];
      if (l instanceof HTMLDialogElement) {
        l.close();
      } else if (l?.matches(":popover-open") === true) {
        l.hidePopover();
      }
    },
    hoverables(layer) {
      const scope = scopeOf(layer);
      const found = new Set<Element>();
      for (const c of compounds) {
        try {
          for (const el of scope.querySelectorAll(c)) {
            if (shown(el) && !underControl(el, null)) {
              found.add(el);
            }
          }
        } catch {
          // A compound only a :has() or :not() argument held, cut mid-way.
        }
      }
      hoverables = [...found];
      return hoverables.length;
    },
    aim(i) {
      const el = hoverables[i];
      if (el === undefined) {
        return null;
      }
      reveal(el);
      const at = blank(el);
      const parent = el.parentElement;
      const near =
        parent !== null && parent.getElementsByTagName("*").length < 1500
          ? [parent, ...parent.querySelectorAll("*")]
          : [el, ...el.querySelectorAll("*")];
      shots = take(near, el);
      const box = el.getBoundingClientRect();
      const inView =
        box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth;
      return at ?? (inView ? null : `${where(el)}: ${name(el)} is out of the window`);
    },
    async diff(i) {
      await frame();
      const el = hoverables[i];
      if (el === undefined) {
        return [];
      }
      const said = `${where(el)}: hovering ${name(el)}`;
      lit = shots.map(({ el: e, pseudo }) => ({ el: e, pseudo, value: paint(e, pseudo) }));
      return el.matches(":hover")
        ? changes(shots).map((c) => `${said} changed ${c}`)
        : [`${said} did not hover it`];
    },
    async strayed() {
      await frame();
      return changes(shots).length > 0 && changes(lit).length > 0;
    },
    rows(layer) {
      // A disabled choice's row is no target, so it takes no hover or ring.
      rows = [...scopeOf(layer).querySelectorAll(ROWS)]
        .filter(shown)
        .filter((r) => !(r instanceof HTMLLabelElement && r.control?.matches(":disabled") === true))
        .map(classify);
      return rows.map((r) => r.kind);
    },
    aimRow(i) {
      const r = rows[i];
      if (r === undefined) {
        return "gone";
      }
      reveal(r.row);
      shots = take([r.row, ...r.row.querySelectorAll("*")], null);
      aimed = boxOf(r.row);
      pressed = null;
      catching = true;
      if (r.kind === "self" || r.kind === "one") {
        const box = r.row.getBoundingClientRect();
        return { x: box.right - 3, y: box.top + box.height / 2 };
      }
      return (
        blank(r.row) ??
        `${where(r.row)}: ${r.kind}-action row ${name(r.row)} has no part free of controls`
      );
    },
    rowMoved(i) {
      const r = rows[i];
      return r !== undefined && boxOf(r.row) !== aimed;
    },
    async checkRow(i, step) {
      await frame();
      const r = rows[i];
      if (r === undefined) {
        return [];
      }
      const said = `${where(r.row)}: ${r.kind}-action row ${name(r.row)}`;
      const whole = r.kind === "self" || r.kind === "one";
      if (step === "hover") {
        const changed = changes(shots);
        if (whole && changed.length === 0 && !r.row.matches(SELECTED)) {
          return [`${said} shows no hover at its far end`];
        }
        return whole ? [] : changed.map((c) => `${said} changed ${c} under the mouse`);
      }
      if (step === "press") {
        catching = false;
        const t = pressed instanceof Element ? pressed : null;
        if (whole) {
          return t !== null && r.action?.contains(t) === true
            ? []
            : [`${said}: a press at its far end reached ${t === null ? "nothing" : name(t)}`];
        }
        return t !== null && underControl(t, r.row)
          ? [`${said}: a press on its blank part reached ${name(t)}`]
          : [];
      }
      if (!whole || r.action === null) {
        return [];
      }
      (document.activeElement as HTMLElement | null)?.blur();
      // A label row's focus and its ring are its input's.
      const input = r.row instanceof HTMLLabelElement ? r.row.control : null;
      const focused = input ?? r.action;
      focused.focus({ focusVisible: true });
      const box = r.row.getBoundingClientRect();
      const ring =
        input !== null
          ? getComputedStyle(input)
          : r.kind === "one"
            ? getComputedStyle(r.action, "::after")
            : getComputedStyle(r.row);
      const drawn =
        ring.outlineStyle === "solid" &&
        (r.kind === "self" ||
          (Math.abs(parseFloat(ring.width) - box.width) <= 1 &&
            Math.abs(parseFloat(ring.height) - box.height) <= 1));
      focused.blur();
      return drawn ? [] : [`${said} draws no ring round itself on focus`];
    },
    parts(i) {
      const r = rows[i];
      const action = r?.action;
      if (r?.kind !== "one" || action == null) {
        parts = [];
        return [];
      }
      parts = [...r.row.querySelectorAll<HTMLElement>(`${FOCUSABLE}, [data-cp-tip]`)]
        .filter((part) => !action.contains(part) && shown(part))
        .map((part) => ({ part, row: r, at: { x: 0, y: 0 }, idle: [] }));
      return parts.map(({ part }) => part.matches("[data-cp-tip-toggle]"));
    },
    async aimPart(j, tap = false) {
      const p = parts[j];
      if (p === undefined) {
        return { x: 0, y: 0 };
      }
      reveal(p.part);
      await frame();
      const box = p.part.getBoundingClientRect();
      p.at = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      p.idle = fills(p.row.row);
      pressed = null;
      catching = !tap;
      arm(p.part, p.at, p.part.dataset["cpTip"]);
      return p.at;
    },
    landed: landedNow,
    async checkPart(j, step) {
      const p = parts[j];
      if (p === undefined) {
        return [];
      }
      const { part, row, at } = p;
      const said = `${where(row.row)}: ${name(part)} in one-action row ${name(row.row)}`;
      const own = part.matches(FOCUSABLE);
      const words = part.dataset["cpTip"];
      if (step === "rest") {
        const hit = document.elementFromPoint(at.x, at.y);
        const wrong =
          own && (hit === null || !part.contains(hit))
            ? [`${said} is covered by ${hit === null ? "nothing" : name(hit)}`]
            : [];
        const still = moved;
        if (!(await landedNow())) {
          wrong.push(`${said} kept moving between its aim and the mouse's move`);
        }
        if (own && fills(row.row).join() !== p.idle.join()) {
          wrong.push(`${said} shows the row's hover fill, though a press on it follows nothing`);
        }
        return still && (await tipShown)
          ? wrong
          : [...wrong, `${said} shows no tip to a mouse resting on it`];
      }
      if (step === "down") {
        await frame();
        return own && fills(row.row).join() !== p.idle.join()
          ? [`${said} shows the row's pressed fill, though a press on it follows nothing`]
          : [];
      }
      if (step === "press") {
        catching = false;
        const t = pressed instanceof Element ? pressed : null;
        const followed = t !== null && row.action?.contains(t) === true;
        if (own === followed) {
          return [`${said}: a press on it ${own ? "followed" : "missed"} the row's action`];
        }
        return [];
      }
      // The tip toggles at the browser's click for the tap, which in
      // Chromium comes a task after the lift, so both steps poll.
      if (step === "tap") {
        return words !== undefined && (await tipFor(words))
          ? []
          : [`${said} shows no tip on a tap`];
      }
      for (let n = 0; n < 40 && tipSays() !== null; n++) {
        await new Promise((ok) => setTimeout(ok, 50));
      }
      return tipSays() === null ? [] : [`${said} keeps its tip through a second tap`];
    },
  };
  (globalThis as unknown as { cpProbe: () => Probe }).cpProbe = () => probe;
  // A pause takes effect at a later frame, and until then an animation runs
  // on. Its `ready` may never settle, so the frames are the wait.
  await frame();
  await frame();
}

// The page's global, which installProbe sets; only callbacks sent to the
// page call it.
declare const cpProbe: () => Probe;

/** Registers one third of the gallery's checks in engine `name`, every third
 *  one, a file each: vitest runs a file's tests in series and files in
 *  parallel. A check opens what it needs, so it can stand in any third. */
export function galleryTests(name: string, third: 1 | 2 | 3): void {
  let count = 0;
  const isMine = (): boolean => {
    count += 1;
    return count % 3 === third - 1;
  };
  const it = Object.assign(
    (...args: Parameters<typeof every>) => {
      if (isMine()) {
        every(...args);
      }
    },
    {
      each: (rows: readonly unknown[]) => every.each(rows.filter(isMine)),
      runIf:
        (isWanted: boolean) =>
        (...args: Parameters<typeof every>) => {
          if (isMine()) {
            every.runIf(isWanted)(...args);
          }
        },
    },
  ) as unknown as typeof every;
  let served: Served | undefined;

  beforeAll(async () => {
    served = await serveGallery(async (out) => {
      counted = join(out, "counted");
      await build({
        entryPoints: [
          { in: join(import.meta.dirname, "..", "main.ts"), out: "gallery" },
          { in: join(import.meta.dirname, "..", "frame.ts"), out: "frame" },
        ],
        bundle: true,
        format: "esm",
        platform: "browser",
        outdir: counted,
        ignoreAnnotations: true,
        logLevel: "warning",
        plugins: [countEnhancers],
      });
      const page = await readFile(join(out, "index.html"), "utf8");
      await writeFile(
        join(out, "review-fixture.html"),
        page
          .replace(/(<meta name="gallery-classes" content=")[^"]*/, `$1${REVIEW_CLASSES}`)
          .replace(/<main[\s\S]*<\/main>/, REVIEW_MAIN),
      );
    });
    origin = served.origin;
  }, 60_000);

  // Runs after the engine's browser closes; close() waits for open requests,
  // so the set holds what every check asked for, not only the checks before
  // "finds every file the pages ask for".
  afterAll(async () => {
    await served?.close();
    expect([...(served?.missing ?? [])]).toEqual([]);
  });

  describe(`the gallery in ${name}`, () => {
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

    /** Presses Tab once: whether it reached the page's first tabbable element,
     *  what it reached, and the page's scroll after it. */
    const tabFromStart = async (tab: Page) => {
      await tab.keyboard.press("Tab");
      return tab.evaluate(() => {
        const first = [
          ...document.querySelectorAll<HTMLElement>(
            "a[href], button, input, select, textarea, summary, [tabindex]",
          ),
        ].find(
          (el) =>
            el.tabIndex >= 0 &&
            !el.matches(":disabled") &&
            el.checkVisibility() &&
            el.closest("[inert], [hidden], dialog:not([open])") === null,
        );
        return {
          first: first !== undefined && document.activeElement === first,
          at: document.activeElement?.outerHTML.slice(0, 60) ?? "",
          y: scrollY,
        };
      });
    };

    it.each([...pageNames, ...frameNames, ...templateNames])(
      "loads %s with no error, every icon painted, every row title an element, nothing wider than a phone and each account button named by its text",
      async (page) => {
        const report: Record<string, unknown> = {};
        for (const width of [1440, 390]) {
          const tab = await (browser as Browser).newPage({ viewport: { width, height: 900 } });
          const errors: string[] = [];
          tab.on("pageerror", (e) => errors.push(e.message));
          await tab.goto(`${origin}/${page}.html`);
          await tab.evaluate(() => document.fonts.ready.then(() => undefined));
          const state = {
            ...(await tab.evaluate(() => ({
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
            }))),
            misnamed: await tab.evaluate(misnamedAccounts),
          };
          if (
            errors.length > 0 ||
            (width === 390 && state.wide) ||
            state.unpainted > 0 ||
            state.bareTitles > 0 ||
            state.misnamed.length > 0
          ) {
            report[String(width)] = { errors, ...state };
          }
          await tab.close();
        }
        expect(report).toEqual({});
      },
      60_000,
    );

    it("names an account button by its initials, or Account alone over an empty avatar", async () => {
      const tab = await (browser as Browser).newPage();
      const button = (name: string, text: string): string =>
        `<button class="cp-button cp-account" type="button" aria-label="${name}"><span class="cp-avatar" data-size="sm">${text}</span></button>`;
      await tab.setContent(
        [
          button("CP, account", "CP"),
          button("C, account", "C"),
          button("Account", ""),
          button("Account", "CP"),
          button("CP, account", ""),
        ].join(""),
      );
      const misnamed = await tab.evaluate(misnamedAccounts);
      await tab.close();
      expect(misnamed).toEqual(["Account / CP", "CP, account / "]);
    }, 60_000);

    it("fills the sign-in page's gate panel with the account screen, refusing a wrong password in its words", async () => {
      const tab = await (browser as Browser).newPage();
      await tab.goto(`${origin}/sign-in.html`);
      const panel = tab.locator("main.cp-gate > .cp-panel");
      // The screen draws its form once the demo's state read answers.
      await panel.locator("form").first().waitFor({ state: "attached" });
      expect(await tab.locator("h1").allInnerTexts()).toEqual(["Sign in"]);
      expect(await tab.locator("main [class*='g-']").count()).toBe(0);
      await panel.getByLabel("Email address").fill("ada@home");
      await panel.getByLabel("Password", { exact: true }).fill("wrong");
      await panel.locator("button[type='submit']").first().click();
      await expect
        .poll(() => panel.locator(".cp-notice[data-tone='danger']:not([hidden])").innerText(), {
          timeout: 10_000,
        })
        .toContain("email address or password");
      await tab.close();
    }, 60_000);

    // WCAG 3.2.1 On Focus and 2.4.3 Focus Order: a demo that fills and sends a
    // card's form moves focus, so it waits for that card's Run.
    it("moves focus on the account page only by Tab, and a card's Run runs its demo with focus in the card", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/account.html`);
      await drawn(tab);
      const card = (title: string) =>
        tab
          .locator(".card")
          .filter({ has: tab.locator("h2", { hasText: new RegExp(`^${title}$`) }) });
      const wrong = card("A wrong password");
      const refused = wrong.locator(".cp-notice[data-tone='danger']:not([hidden])");
      await expect
        .poll(() => wrong.locator("form").count(), { timeout: 10_000 })
        .toBeGreaterThan(0);
      await tab.evaluate(() => {
        const log = { strays: [] as string[], tabbed: false };
        (globalThis as { focusLog?: typeof log }).focusLog = log;
        addEventListener("keydown", (e) => (log.tabbed ||= e.key === "Tab"), true);
        addEventListener(
          "focusin",
          (e) => {
            if (!log.tabbed) {
              log.strays.push((e.target as Element).outerHTML.slice(0, 80));
            }
            log.tabbed = false;
          },
          true,
        );
      });
      const past = card("Too many attempts");
      let presses = 0;
      while (presses < 300 && !(await past.evaluate((c) => c.contains(document.activeElement)))) {
        await tab.keyboard.press("Tab");
        presses += 1;
      }
      // The page's fake server takes 900ms at most to answer a sent form.
      await tab.waitForTimeout(1_500);
      const walk = await tab.evaluate(
        () => (globalThis as { focusLog?: { strays: string[] } }).focusLog?.strays,
      );
      expect([presses < 300, walk, await refused.count()]).toEqual([true, [], 0]);

      await wrong.getByRole("button", { name: "Run, A wrong password" }).focus();
      await tab.keyboard.press("Enter");
      await expect.poll(() => refused.count(), { timeout: 10_000 }).toBe(1);
      expect(await wrong.evaluate((c) => c.contains(document.activeElement))).toBe(true);
      await tab.close();
    }, 120_000);

    // WCAG 2.4.6: a value that resets on a press says so in its description.
    it("describes the buttons page's zoom value as resetting to 100%, by keyboard and by pointer", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/buttons.html`);
      const value = tab.getByRole("group", { name: "Zoom" }).locator(".cp-stepper-value");
      // The description accname computes from aria-describedby's targets.
      const described = () =>
        value.evaluate((b) =>
          (b.getAttribute("aria-describedby") ?? "")
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent ?? "")
            .join(" ")
            .trim(),
        );
      await value.focus();
      await tab.keyboard.press("Shift+Tab");
      await tab.keyboard.press("Tab");
      const byKey = {
        focused: await value.evaluate((b) => b === document.activeElement),
        description: await described(),
      };
      await tab.keyboard.press("Escape");
      await tab.mouse.move(0, 0);
      await value.hover();
      await expect.poll(described, { timeout: 3_000 }).not.toBe("");
      const byPointer = await described();
      await tab.close();
      expect({ ...byKey, byPointer }).toEqual({
        focused: true,
        description: "Reset to 100%",
        byPointer: "Reset to 100%",
      });
    }, 60_000);

    // A demo starts on a press, never on view: the Jobs card's endings are
    // polite messages said over whatever the reader does on another card.
    it("keeps the data page's jobs still and silent until Run the jobs is pressed", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await recordHeard(tab);
      await tab.clock.install();
      await tab.goto(`${origin}/data.html`);
      const jobs = tab.locator("#jobs");
      const bars = () =>
        jobs.evaluate((list) => [...list.querySelectorAll("progress")].map((bar) => bar.value));
      await expect.poll(() => jobs.locator("progress").count(), { timeout: 10_000 }).toBe(2);
      const before = await bars();
      // Running, the demo steps every 700ms and its first job ends at 4.2s;
      // controlled time goes past both seeded endings.
      await tab.clock.runFor(30_000);
      expect(await bars()).toEqual(before);
      expect(await heardSoFar(tab)).toEqual([]);
      await tab.getByRole("button", { name: "Run the jobs" }).click();
      await tab.clock.runFor(1_400);
      expect((await bars())[0] ?? 0).toBeGreaterThan(before[0] ?? 0);
      await tab.close();
    }, 60_000);

    // A danger toast stays until dismissed, past a passing toast's 7 seconds.
    it("raises a danger toast that stays from the feedback page's Danger, stays", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/feedback.html`);
      await tab.getByRole("button", { name: "Danger, stays" }).click();
      const raised = tab.locator('.cp-toast[data-kind="danger"]');
      await expect.poll(() => raised.count(), { timeout: 5_000 }).toBe(1);
      await tab.waitForTimeout(8_000);
      const left = await raised.count();
      await tab.close();
      expect(left).toBe(1);
    }, 60_000);

    // The tab has no notification grant, so a browser-or-page toast shows in
    // the page whether or not the engine reads it as looking.
    it("raises, replaces, opens and closes the feedback page's Away from the page toast", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await recordHeard(tab);
      await tab.goto(`${origin}/feedback.html`);
      const raised = tab.locator(".cp-toast");
      await tab.getByRole("button", { name: "Raise in 5 seconds" }).click();
      const early = await raised.count();
      await expect.poll(() => raised.count(), { timeout: 10_000 }).toBe(1);
      const first = await raised.locator(".cp-toast-open").textContent();
      await tab.getByRole("button", { name: "Raise again, same subject" }).click();
      const again = {
        count: await raised.count(),
        title: await raised.locator(".cp-toast-open").textContent(),
      };
      await raised.locator(".cp-toast-open").click();
      await expect.poll(() => raised.count(), { timeout: 5_000 }).toBe(0);
      await expect
        .poll(
          async () => (await heardSoFar(tab))?.some((said) => said.endsWith("Opening the check")),
          {
            timeout: 5_000,
          },
        )
        .toBe(true);
      await tab.getByRole("button", { name: "Raise again, same subject" }).click();
      await expect.poll(() => raised.count(), { timeout: 5_000 }).toBe(1);
      await tab.getByRole("button", { name: "Close the check's toasts" }).click();
      await expect.poll(() => raised.count(), { timeout: 5_000 }).toBe(0);
      await tab.close();
      expect({ early, first, again }).toEqual({
        early: 0,
        first: "Check finished",
        again: { count: 1, title: "Check finished again" },
      });
    }, 60_000);

    it("asks from the feedback page's Allow notifications switch and says the answer", async () => {
      // A stand-in Notification answers the prompt, since a headless engine
      // never shows one, so every engine sees the switch's own ask.
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.addInitScript(() => {
        class Asked {
          static permission = "default";
          static asks = 0;
          static requestPermission(): Promise<string> {
            Asked.asks += 1;
            Asked.permission = "denied";
            return Promise.resolve("denied");
          }
        }
        Object.defineProperty(window, "Notification", { configurable: true, value: Asked });
      });
      await recordHeard(tab);
      await tab.goto(`${origin}/feedback.html`);
      const ask = tab.getByRole("switch", { name: "Browser notifications" });
      const help = tab.locator(`#${(await ask.getAttribute("aria-describedby")) ?? ""}`);
      const resting = await help.textContent();
      const refusal =
        "This browser blocks notifications from this page. Allow them in its site settings.";
      await ask.click();
      await expect.poll(() => help.textContent(), { timeout: 10_000 }).toBe(refusal);
      await expect
        .poll(async () => (await heardSoFar(tab))?.includes(refusal), { timeout: 5_000 })
        .toBe(true);
      const asks = await tab.evaluate(() => (Notification as unknown as { asks: number }).asks);
      const checked = await ask.isChecked();
      await tab.close();
      expect({ resting, asks, checked }).toEqual({
        resting: "Toasts reach this browser while you are away from the page.",
        asks: 1,
        checked: false,
      });
    }, 60_000);

    it("keeps the feedback page's Allow notifications switch off when it was turned off while the prompt was open", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.addInitScript(() => {
        class Asked {
          static permission = "default";
          static asks = 0;
          static answer: (value: string) => void = () => undefined;
          static requestPermission(): Promise<string> {
            Asked.asks += 1;
            return new Promise((resolve) => {
              Asked.answer = (value) => {
                Asked.permission = value;
                resolve(value);
              };
            });
          }
        }
        Object.defineProperty(window, "Notification", { configurable: true, value: Asked });
      });
      await tab.goto(`${origin}/feedback.html`);
      const ask = tab.getByRole("switch", { name: "Browser notifications" });
      await ask.click();
      const on = {
        asks: await tab.evaluate(() => (Notification as unknown as { asks: number }).asks),
        checked: await ask.isChecked(),
      };
      await ask.click();
      const off = await ask.isChecked();
      // The answer's reaction runs before the timer task this waits for.
      await tab.evaluate(
        () =>
          new Promise((resolve) => {
            (Notification as unknown as { answer: (value: string) => void }).answer("granted");
            setTimeout(resolve);
          }),
      );
      const after = await ask.isChecked();
      await tab.close();
      expect({ on, off, after }).toEqual({
        on: { asks: 1, checked: true },
        off: false,
        after: false,
      });
    }, 60_000);

    it("takes back the feedback page's Away from the page notification when Browser notifications turns off", async () => {
      // A stand-in Notification holds the grant and counts what it shows and
      // closes, and the page reads as not looked at, so the raise goes there.
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.addInitScript(() => {
        class Shown {
          static permission = "granted";
          static shown = 0;
          static closed = 0;
          static requestPermission(): Promise<string> {
            return Promise.resolve("granted");
          }
          constructor() {
            Shown.shown += 1;
          }
          addEventListener(): void {
            // Neither a click nor a close comes from this stand-in.
          }
          close(): void {
            Shown.closed += 1;
          }
        }
        Object.defineProperty(window, "Notification", { configurable: true, value: Shown });
        Object.defineProperty(document, "hasFocus", { configurable: true, value: () => false });
      });
      await tab.goto(`${origin}/feedback.html`);
      const counts = () =>
        tab.evaluate(() => {
          const n = Notification as unknown as { shown: number; closed: number };
          return { shown: n.shown, closed: n.closed };
        });
      const ask = tab.getByRole("switch", { name: "Browser notifications" });
      await ask.click();
      await expect.poll(() => ask.isChecked(), { timeout: 5_000 }).toBe(true);
      await tab.getByRole("button", { name: "Raise again, same subject" }).click();
      await expect.poll(counts, { timeout: 5_000 }).toEqual({ shown: 1, closed: 0 });
      await ask.click();
      await expect.poll(counts, { timeout: 5_000 }).toEqual({ shown: 1, closed: 1 });
      const inPage = await tab.locator(".cp-toast").count();
      await tab.close();
      expect(inPage).toBe(0);
    }, 60_000);

    it("keeps the feedback page's Away from the page toast that fell back to the page when Browser notifications turns off", async () => {
      // A stand-in Notification holds the grant but, as on Android, shows
      // only from a worker registration, and the page has none, so the raise
      // starts as the browser's and falls back to the page.
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.addInitScript(() => {
        class WorkerOnly {
          static permission = "granted";
          static requestPermission(): Promise<string> {
            return Promise.resolve("granted");
          }
          constructor() {
            throw new TypeError("Illegal constructor");
          }
        }
        Object.defineProperty(window, "Notification", { configurable: true, value: WorkerOnly });
        Object.defineProperty(navigator, "serviceWorker", {
          configurable: true,
          value: {
            controller: null,
            getRegistration: () => Promise.resolve(undefined),
            addEventListener: () => undefined,
          },
        });
        Object.defineProperty(document, "hasFocus", { configurable: true, value: () => false });
      });
      await tab.goto(`${origin}/feedback.html`);
      const showing = tab.locator(".cp-toast-slot:not([data-cp-leaving])");
      const ask = tab.getByRole("switch", { name: "Browser notifications" });
      await ask.click();
      await expect.poll(() => ask.isChecked(), { timeout: 5_000 }).toBe(true);
      await tab.getByRole("button", { name: "Raise again, same subject" }).click();
      await expect.poll(() => showing.count(), { timeout: 5_000 }).toBe(1);
      await ask.click();
      const off = await ask.isChecked();
      const kept = await showing.count();
      await tab.close();
      expect({ off, kept }).toEqual({ off: false, kept: 1 });
    }, 60_000);

    it("counts in the tab's title and swaps the tab icon from the navigation page's Outside the page", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/navigation.html`);
      const title = await tab.title();
      const icons = () =>
        tab.evaluate(() =>
          [...document.querySelectorAll('link[rel~="icon"]')].map((l) => l.getAttribute("href")),
        );
      await tab.getByRole("button", { name: "Add one" }).click();
      await tab.getByRole("button", { name: "Add one" }).click();
      const counted = await tab.title();
      await tab.getByRole("switch", { name: "Variant icon" }).check();
      const variant = await icons();
      await tab.getByRole("button", { name: "Clear" }).click();
      await tab.getByRole("switch", { name: "Variant icon" }).uncheck();
      const after = { title: await tab.title(), icons: await icons() };
      await tab.close();
      expect(counted).toBe(`(2) ${title}`);
      expect(variant).toEqual([expect.stringMatching(/^data:image\/svg\+xml,/)]);
      expect(after).toEqual({ title, icons: ["data:,"] });
    }, 60_000);

    // A final failure leaves its sentence in the cell with no Retry and no link.
    it("fails the data page's third Download for good, its sentence alone in the cell", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/data.html`);
      const download = tab.getByRole("button", { name: "Download [Kaizoku] Frieren S01E04" });
      // Found by its row: the button turns inert once the failure is final.
      const cell = tab
        .locator("tr", { hasText: "[Kaizoku] Frieren S01E04" })
        .locator('td[data-col="actions"] .cp-outcome');
      await download.click();
      const failed = cell.locator('.cp-state[data-cp-state="failed"]');
      await expect.poll(() => failed.count(), { timeout: 10_000 }).toBe(1);
      const seen = await cell.evaluate((outcome) => ({
        sentence: outcome.querySelector(".cp-state")?.textContent,
        focused: document.activeElement === outcome.querySelector(".cp-state"),
        links: outcome.querySelectorAll("a").length,
        live: [...outcome.querySelectorAll("button")].filter((b) => !b.inert).length,
      }));
      await tab.close();
      expect(seen).toEqual({
        sentence: "The provider removed this release.",
        focused: true,
        links: 0,
        live: 0,
      });
    }, 60_000);

    // WCAG 2.4.6 Headings and Labels: each card mounts its own copy of a
    // screen, so a 320px window gives many cards an "API keys, table" region.
    it("gives every region on the account page its own name in a 320px window", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 320, height: 800 } });
      await tab.goto(`${origin}/account.html`);
      await drawn(tab);
      const tables = tab.locator(".card .cp-panel[role='region']");
      await expect.poll(() => tables.count(), { timeout: 10_000 }).toBeGreaterThan(1);
      const names = await tab.evaluate(() =>
        [...document.querySelectorAll("[role='region']")].map((r) => {
          const by = r.getAttribute("aria-labelledby");
          return by === null
            ? (r.getAttribute("aria-label") ?? "")
            : by
                .split(" ")
                .map((id) => document.getElementById(id)?.textContent ?? "")
                .join(" ");
        }),
      );
      await tab.close();
      expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    }, 60_000);

    // The demo server maps a name as access does: a lone U+FEFF is refused, never
    // trimmed to empty.
    it("keeps the stored display name when the account page's demo server refuses a lone U+FEFF", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/account.html`);
      await drawn(tab);
      const card = (title: string) =>
        tab
          .locator(".card")
          .filter({ has: tab.locator("h2", { hasText: new RegExp(`^${title}$`) }) });
      const whole = card("The whole screen");
      const name = whole.getByLabel("Display name");
      await expect.poll(() => name.inputValue(), { timeout: 10_000 }).toBe("Mika Laine");
      await name.fill("\uFEFF");
      await whole.getByRole("button", { name: "Save profile" }).click();
      await expect
        .poll(() => whole.getByText("Some characters cannot be used in a name").count(), {
          timeout: 10_000,
        })
        .toBe(1);
      // Read again draws the server's stored name as the field's default and
      // keeps what was typed; the session line is redrawn by the same read.
      await whole
        .locator("[data-part='session'] p")
        .first()
        .evaluate((p) => {
          p.setAttribute("data-read", "before");
        });
      await whole.getByRole("button", { name: "Read again" }).click();
      await expect
        .poll(() => whole.locator("[data-part='session'] p[data-read]").count(), {
          timeout: 10_000,
        })
        .toBe(0);
      const stored = await name.evaluate((i) => (i as HTMLInputElement).defaultValue);
      expect([await name.inputValue(), stored]).toEqual(["\uFEFF", "Mika Laine"]);
      await tab.close();
    }, 60_000);

    // A key label of spaces is refused on rename as on create.
    it("keeps the stored key label when the account page's demo server refuses one of spaces", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/account.html`);
      await drawn(tab);
      const keys = tab
        .locator(".card")
        .filter({ has: tab.locator("h2", { hasText: /^API keys$/ }) });
      const actions = keys
        .getByRole("row")
        .filter({ hasText: "backup script" })
        .locator("[data-col='actions']");
      const more = actions.locator("[popovertarget]");
      const field = keys.getByRole("textbox", { name: "Rename backup script" });
      await expect.poll(() => more.count(), { timeout: 10_000 }).toBe(1);
      // A keys read the page starts itself waits while the menu is open.
      await more.click();
      // By the keys: a pointer can miss a menu that still glides into its place.
      await actions.locator("[role='menuitem']", { hasText: "Rename…" }).press("Enter");
      await field.fill("   ");
      await field.press("Enter");
      await expect
        .poll(() => keys.getByText("Give it a name.").count(), { timeout: 10_000 })
        .toBe(1);
      await field.press("Escape");
      const row = keys.getByRole("row").filter({ hasText: "backup script" });
      // A window focus reads the keys again; the row drawn from it is new.
      await row.evaluate((r) => {
        r.setAttribute("data-read", "before");
      });
      await tab.evaluate(() => dispatchEvent(new FocusEvent("focus")));
      await expect.poll(() => keys.locator("tr[data-read]").count(), { timeout: 10_000 }).toBe(0);
      expect(await row.count()).toBe(1);
      await tab.close();
    }, 60_000);

    // The demo server's fixed rules: any joiner and the sample name "invalid" are
    // refused; access owns the real username rules.
    it("refuses a joiner and the sample name on the account page's demo server", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/account.html`);
      await drawn(tab);
      const whole = tab
        .locator(".card")
        .filter({ has: tab.locator("h2", { hasText: /^The whole screen$/ }) });
      const name = whole.getByLabel("Display name");
      const save = whole.getByRole("button", { name: "Save profile" });
      await expect.poll(() => name.inputValue(), { timeout: 10_000 }).toBe("Mika Laine");
      // A saved name becomes the field's default value; a refusal leaves it alone.
      // Each refusal follows the save of a name of its own, so the save it waits
      // for has landed and its aria-invalid is the refusal's.
      const refusals = ["\u0915\u094D\u200D\u0937", "invalid", "Auth\u200Celia"];
      for (const [i, refused] of refusals.entries()) {
        const good = `Noor ${String(i + 1)}`;
        await name.fill(good);
        await save.click();
        await expect
          .poll(() => name.evaluate((n) => (n as HTMLInputElement).defaultValue), {
            timeout: 10_000,
          })
          .toBe(good);
        expect(await name.getAttribute("aria-invalid")).toBeNull();
        await name.fill(refused);
        await save.click();
        await expect
          .poll(() => name.getAttribute("aria-invalid"), { timeout: 10_000, message: refused })
          .toBe("true");
        expect(await whole.getByText("Some characters cannot be used in a name").count()).toBe(1);
        expect(await name.evaluate((n) => (n as HTMLInputElement).defaultValue)).toBe(good);
      }
      await tab.close();
    }, 60_000);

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
              (e["args"] as { data?: { message?: unknown } } | undefined)?.data?.message ===
                message,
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

    it.each([...pageNames, ...frameNames, ...templateNames])(
      "keeps %s's tip toggles named buttons, any under aria-hidden out of the keyboard's reach, each info glyph bare on its text's cap band",
      async (page) => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
        await tab.goto(`${origin}/${page}.html`);
        await tab.evaluate(() => document.fonts.ready.then(() => undefined));
        const wrong = await tab.evaluate(() => {
          const found: string[] = [];
          const name = (el: Element) =>
            `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent).trim().slice(0, 40)}"`;
          const glyphs = new Set(["info", "circle-help"]);
          for (const b of document.querySelectorAll('button, [role="button"]')) {
            const kids = [...b.children];
            if (
              kids.length > 0 &&
              kids.every((k) => glyphs.has(k.getAttribute("data-cp-icon") ?? "")) &&
              b.textContent.trim() === ""
            ) {
              found.push(`an icon button in place of an info glyph: ${name(b)}`);
            }
          }
          // A press toggles a tip, and HTML-AAM names a button by its content,
          // so an exposed toggle is a plain button holding its own words; one
          // under aria-hidden only repeats exposed words, so it takes no focus.
          for (const t of document.querySelectorAll<HTMLElement>("[data-cp-tip-toggle]")) {
            if (t.closest('[aria-hidden="true"]') !== null) {
              if (t.tabIndex >= 0) {
                found.push(`a hidden tip toggle the keyboard reaches: ${name(t)}`);
              }
            } else if (
              !t.matches('button[type="button"]') ||
              t.hasAttribute("role") ||
              t.hasAttribute("aria-label") ||
              t.textContent.trim() === ""
            ) {
              found.push(`a tip toggle that is not a button named by its words: ${name(t)}`);
            }
          }
          for (const g of document.querySelectorAll<HTMLElement>(".cp-info")) {
            if (!g.checkVisibility()) {
              continue;
            }
            const text = g.parentElement as HTMLElement;
            const probe = document.createElement("span");
            Object.assign(probe.style, {
              display: "inline-block",
              inlineSize: "0",
              blockSize: "1cap",
            });
            text.append(probe);
            const band = probe.getBoundingClientRect();
            probe.remove();
            const box = g.getBoundingClientRect();
            const off = box.top + box.height / 2 - (band.top + band.height / 2);
            if (text.textContent.trim() === "" || Math.abs(off) > 0.5) {
              found.push(`an info glyph ${off.toFixed(2)}px off its text's cap band: ${name(g)}`);
            }
            for (const state of ["rest", "focus"]) {
              if (state === "focus") {
                g.focus({ focusVisible: true });
              }
              const cs = getComputedStyle(g);
              const sides = [
                cs.borderTopStyle,
                cs.borderRightStyle,
                cs.borderBottomStyle,
                cs.borderLeftStyle,
              ];
              if (
                cs.backgroundColor !== "rgba(0, 0, 0, 0)" ||
                cs.backgroundImage !== "none" ||
                sides.some((s) => s !== "none") ||
                cs.boxShadow !== "none"
              ) {
                found.push(`an info glyph with a box at ${state}: ${name(g)}`);
              }
            }
            g.blur();
          }
          return found;
        });
        await tab.close();
        expect(wrong).toEqual([]);
      },
      60_000,
    );

    it.each([
      ...[...pageNames, ...frameNames, ...templateNames].map((page) => `${page}.html`),
      ...SYSTEM_SCREENS.map((file) => `docs/system/${file}`),
    ])(
      "keeps %s's markerless lists a list in Safari, and each avatar out of the name beside it or an image named alone",
      async (page) => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
        await tab.goto(
          page.startsWith("docs/system/")
            ? pathToFileURL(join(SYSTEM_DIR, page.slice("docs/system/".length))).href
            : `${origin}/${page}`,
        );
        const wrong = await tab.evaluate(() => {
          const found: string[] = [];
          const label = (el: Element): string =>
            el.getAttribute("aria-label") ?? el.outerHTML.slice(0, 160);
          // WebKit reads a list that draws no marker as a group unless its
          // role says list.
          for (const list of document.querySelectorAll("ul, ol")) {
            const items = [...list.children].filter((c) => c instanceof HTMLLIElement);
            const bare = items.every((li) => {
              const cs = getComputedStyle(li);
              return cs.display !== "list-item" || cs.listStyleType === "none";
            });
            if (items.length > 0 && bare && !list.hasAttribute("role")) {
              found.push(`a markerless list with no list role: ${label(list)}`);
            }
          }
          // Beside the name it stands for, an avatar's letters would be said
          // before the name; alone, it is an image the whole name names. A
          // control its own label names reads no avatar inside it.
          for (const avatar of document.querySelectorAll(".cp-avatar")) {
            if (
              avatar.closest('[aria-hidden="true"]') !== null ||
              avatar.parentElement?.closest("[aria-label], [aria-labelledby]") != null
            ) {
              continue;
            }
            if (
              avatar.getAttribute("role") !== "img" ||
              (avatar.getAttribute("aria-label") ?? "") === ""
            ) {
              found.push(
                `an avatar neither hidden beside its name nor a named image: ${avatar.textContent.trim()}`,
              );
            }
          }
          return found;
        });
        await tab.close();
        expect(wrong).toEqual([]);
      },
      60_000,
    );

    it("states a component's failing rule in its details, beside how often it is checked, with no glyph on its state", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/navigation.html`);
      const blocks = await tab.evaluate(async () => {
        const uls = [
          ...document.querySelectorAll<HTMLElement>('ul.cp-list[aria-labelledby^="cs-"]'),
        ];
        for (const ul of uls) {
          (ul.querySelector("details") as HTMLDetailsElement).open = true;
        }
        // Chromium reads the content as skipped early in its opening glide.
        await Promise.all(document.getAnimations().map((a) => a.finished));
        return uls.map((ul) => {
          const details = ul.querySelector("details") as HTMLDetailsElement;
          const facts = [...ul.querySelectorAll(".cp-facts > dt")].map((dt) => [
            dt.textContent.trim(),
            (dt.nextElementSibling as Element).textContent.trim(),
            (dt as HTMLElement).checkVisibility(),
          ]);
          const outside = (s: string) =>
            [...ul.querySelectorAll(s)].filter((el) => !details.contains(el)).length;
          return {
            name: ul.getAttribute("aria-labelledby"),
            facts,
            stateGlyphs: ul.querySelectorAll(
              '.cp-state :is(.cp-info, [data-cp-tip-toggle], [data-cp-icon="info"])',
            ).length,
            tips: outside("[data-cp-tip-toggle], .cp-info, [data-cp-icon='info']"),
            stateTip: ul.querySelector(".cp-state")?.hasAttribute("data-cp-tip"),
          };
        });
      });
      await tab.close();
      const rule = {
        "cs-sonarr": "2 failed checks in a row",
        "cs-seadex": "2 unanswered checks in a row",
      };
      expect(blocks.map((b) => b.name)).toEqual(Object.keys(rule));
      for (const b of blocks) {
        const at = b.facts.findIndex(([dt]) => dt === "Checked");
        expect(b.facts[at + 1], `${b.name} rule beside Checked`).toEqual([
          "Fails after",
          rule[b.name as keyof typeof rule],
          true,
        ]);
        expect([b.stateGlyphs, b.tips, b.stateTip], `${b.name} glyphs`).toEqual([0, 0, false]);
      }
    }, 60_000);

    it.each([...pageNames, ...frameNames, ...templateNames])(
      "changes nothing on %s under the mouse but its controls",
      async (page) => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
        await tab.goto(`${origin}/${page}.html`);
        await tab.evaluate(() => document.fonts.ready.then(() => undefined));
        await tab.evaluate(installProbe);
        const park = await tab.evaluate(() => cpProbe().park);
        const wrong: string[] = [];
        const layers = await tab.evaluate(() => cpProbe().layers());
        for (const layer of [null, ...Array.from({ length: layers }, (_, k) => k)]) {
          if (layer !== null && !(await tab.evaluate((l) => cpProbe().open(l), layer))) {
            continue;
          }
          const count = await tab.evaluate((l) => cpProbe().hoverables(l), layer);
          /** What hovering hoverable `i` changed. */
          const hover = async (i: number): Promise<string[]> => {
            await tab.mouse.move(park.x, park.y);
            const at = await tab.evaluate((k) => cpProbe().aim(k), i);
            if (typeof at === "string") {
              return [at];
            }
            if (at === null) {
              return [];
            }
            await tab.mouse.move(at.x, at.y);
            return tab.evaluate((k) => cpProbe().diff(k), i);
          };
          const strayed = async (): Promise<boolean> => {
            await tab.mouse.move(park.x, park.y);
            return tab.evaluate(() => cpProbe().strayed());
          };
          for (let i = 0; i < count; i++) {
            const first = await hover(i);
            let found = first;
            for (let n = 0; n < 2 && found.length > 0 && (await strayed()); n++) {
              found = await hover(i);
            }
            wrong.push(...(found.length === 0 ? [] : first));
          }
          if (layer !== null) {
            await tab.evaluate((l) => {
              cpProbe().close(l);
            }, layer);
          }
        }
        await tab.close();
        expect(wrong).toEqual([]);
      },
      300_000,
    );

    /** What each tip toggle among one-action rows' parts on `page` did wrong
     *  under a finger's taps, in a page with a touchscreen: the engine makes
     *  the click a tip toggles at. That page matches `(hover: none)`, so the
     *  mouse checks run in a page of their own. */
    const taps = async (page: string): Promise<string[]> => {
      const tab = await (browser as Browser).newPage({
        viewport: { width: 1440, height: 900 },
        hasTouch: true,
      });
      // A live demo moves the rows mid-sweep here too, as the mouse page rules.
      await tab.addInitScript(() => {
        globalThis.setInterval = (() => 0) as unknown as typeof setInterval;
      });
      await tab.goto(`${origin}/${page}.html`);
      await tab.evaluate(() => document.fonts.ready.then(() => undefined));
      await drawn(tab);
      await tab.evaluate(installProbe);
      const wrong: string[] = [];
      const layers = await tab.evaluate(() => cpProbe().layers());
      for (const layer of [null, ...Array.from({ length: layers }, (_, k) => k)]) {
        if (layer !== null && !(await tab.evaluate((l) => cpProbe().open(l), layer))) {
          continue;
        }
        const kinds = await tab.evaluate((l) => cpProbe().rows(l), layer);
        for (const [i] of kinds.entries()) {
          const toggles = await tab.evaluate((k) => cpProbe().parts(k), i);
          for (const [j, toggle] of toggles.entries()) {
            if (!toggle) {
              continue;
            }
            const at = await tab.evaluate((p) => cpProbe().aimPart(p, true), j);
            const url = tab.url();
            await tab.touchscreen.tap(at.x, at.y);
            wrong.push(...(await tab.evaluate((p) => cpProbe().checkPart(p, "tap"), j)));
            await tab.touchscreen.tap(at.x, at.y);
            wrong.push(...(await tab.evaluate((p) => cpProbe().checkPart(p, "untap"), j)));
            if (tab.url() !== url) {
              wrong.push(`${page}: a tap on a tip toggle left for ${tab.url()}`);
              await tab.close();
              return wrong;
            }
          }
        }
        if (layer !== null) {
          await tab.evaluate((l) => {
            cpProbe().close(l);
          }, layer);
        }
      }
      await tab.close();
      return wrong;
    };

    // Every second row in a test of its own: all rows of the data page take
    // longer than the silence CI takes for a hang.
    it.each(
      [...pageNames, ...frameNames, ...templateNames].flatMap((page) =>
        ([1, 2] as const).map((half) => [page, half] as const),
      ),
    )(
      "makes each row on %s of one action that action, whole, and leaves any other row to its controls, half %i",
      async (page, half) => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
        // A live demo, such as a job that ends, changes a row's kind and
        // moves the rows under it mid-sweep, so the page's repeating timers
        // never run here.
        await tab.addInitScript(() => {
          globalThis.setInterval = (() => 0) as unknown as typeof setInterval;
        });
        await tab.goto(`${origin}/${page}.html`);
        await tab.evaluate(() => document.fonts.ready.then(() => undefined));
        // Regions a fake server fills grow the page as they answer, and with
        // no scroll anchor in WebKit a row below them moves under the mouse.
        await drawn(tab);
        await tab.evaluate(installProbe);
        const park = await tab.evaluate(() => cpProbe().park);
        const wrong: string[] = [];
        const layers = await tab.evaluate(() => cpProbe().layers());
        for (const layer of [null, ...Array.from({ length: layers }, (_, k) => k)]) {
          if (layer !== null && !(await tab.evaluate((l) => cpProbe().open(l), layer))) {
            continue;
          }
          const kinds = await tab.evaluate((l) => cpProbe().rows(l), layer);
          /** What row `i` did wrong, through each step. */
          const sweep = async (i: number): Promise<string[]> => {
            await tab.mouse.move(park.x, park.y);
            const at = await tab.evaluate((k) => cpProbe().aimRow(k), i);
            if (typeof at === "string") {
              return [at];
            }
            await tab.mouse.move(at.x, at.y);
            const out = await tab.evaluate((k) => cpProbe().checkRow(k, "hover"), i);
            await tab.mouse.down();
            await tab.mouse.up();
            out.push(...(await tab.evaluate((k) => cpProbe().checkRow(k, "press"), i)));
            if (out.length > 0 && (await tab.evaluate((k) => cpProbe().rowMoved(k), i))) {
              out.push(`row ${String(i)} moved between its aim and its press`);
            }
            await tab.mouse.move(park.x, park.y);
            // A key press puts the page in keyboard modality, so the ring
            // step's focus() matches :focus-visible after the mouse press.
            await tab.keyboard.press("Shift");
            out.push(...(await tab.evaluate((k) => cpProbe().checkRow(k, "ring"), i)));
            const toggles = await tab.evaluate((k) => cpProbe().parts(k), i);
            for (const j of toggles.keys()) {
              // A layout change between the aim and the move, as a font or a
              // relative time redrawn, aims again at where the part now is.
              for (let n = 0; n < 3; n++) {
                await tab.mouse.move(park.x, park.y);
                const part = await tab.evaluate((p) => cpProbe().aimPart(p), j);
                await tab.mouse.move(part.x, part.y);
                if (await tab.evaluate(() => cpProbe().landed())) {
                  break;
                }
              }
              out.push(...(await tab.evaluate((p) => cpProbe().checkPart(p, "rest"), j)));
              await tab.mouse.down();
              out.push(...(await tab.evaluate((p) => cpProbe().checkPart(p, "down"), j)));
              await tab.mouse.up();
              out.push(...(await tab.evaluate((p) => cpProbe().checkPart(p, "press"), j)));
            }
            return out;
          };
          for (const i of kinds.keys()) {
            if (i % 2 === half - 1) {
              wrong.push(...(await sweep(i)));
            }
          }
          if (layer !== null) {
            await tab.evaluate((l) => {
              cpProbe().close(l);
            }, layer);
          }
        }
        await tab.close();
        expect(wrong).toEqual([]);
      },
      300_000,
    );

    it.each([...pageNames, ...frameNames, ...templateNames])(
      "makes each row on %s of one action that action under a finger too",
      async (page) => {
        expect(await taps(page)).toEqual([]);
      },
      300_000,
    );

    it("finds every file the pages ask for", () => {
      expect([...(served?.missing ?? [])]).toEqual([]);
    });

    describe("the conversation's address", () => {
      const M = "/messages.html";
      /** The conversations the page knows by address, with their titles: the
       *  list's rows, then the first page Show older brings in. */
      const KNOWN: Record<string, string> = {
        "c-internal": "/workspace/grelot/internal",
        "c-announce": "Announcements",
        "c-kiro-codex": "@kiro and @codex",
        "c-ui-data": "/workspace/ui/src/data",
        "c-marotte": "/workspace/marotte/static-src",
        "c-claude-gpt": "@claude and @gpt",
        "c-kiro-gpt": "@kiro and @gpt",
        "c-leads": "@library-reorg-lead and @ui-design-research",
        "c-ci": "/workspace/ci/.github/workflows",
        "c-codex-claude": "@codex and @claude",
        "c-monitoring": "/workspace/monitoring/alerts/rules",
      };
      type Action =
        | `load ${string}`
        | `press #${string}`
        | `chip #${string}`
        | `svg #${string}`
        | `area #${string}`
        | `malformed ${string}`
        | `unseen #${string}`
        | `unseen-chip #${string}`
        | `filter ${string}`
        | `focus #${string}`
        | `resize ${number}`
        | "author"
        | "ctrl-author"
        | "older"
        | "close"
        | "escape"
        | "back"
        | "forward"
        | "reload";
      /** An action, the address it ends on, and where focus ends when that is the point.
       *  Close and Escape default to the closed row, or the list's tab stop; a chip
       *  that opened the entry takes focus back, as list-detail returns it to its opener. */
      type Step = readonly [Action, string, string?];
      interface Want {
        readonly address: string;
        readonly length?: number;
        readonly focus?: string;
        readonly top?: number;
        readonly scrollY?: number;
        /** An element whose top must sit in the viewport. */
        readonly inView?: string;
        /** The page's scroll before a press on what is shown, and how far the
         *  heading lay outside the viewport: it must be wholly in view, the
         *  page moved by no more than that. */
        readonly reveal?: { readonly y: number; readonly most: number };
      }

      // In every document of the tab: the feed's scroller, and a record of
      // the rows made current from the moment `cpWatch()` is called.
      const helpers = () => {
        Object.assign(window, {
          cpScroller: (): Element => {
            for (let at = document.getElementById("msg-thread")?.parentElement; at;) {
              const y = getComputedStyle(at).overflowY;
              if ((y === "auto" || y === "scroll") && at.scrollHeight > at.clientHeight) {
                return at;
              }
              at = at.parentElement;
            }
            return document.documentElement;
          },
          cpWatch: (): void => {
            const made: string[] = [];
            Object.assign(window, { cpMade: made });
            new MutationObserver((records) => {
              for (const r of records) {
                if (r.target instanceof Element && r.target.hasAttribute("aria-current")) {
                  made.push(r.target.getAttribute("href") ?? "");
                }
              }
            }).observe(document.getElementById("msg-list") ?? document, {
              subtree: true,
              attributeFilter: ["aria-current"],
            });
          },
        });
      };
      interface Helpers {
        cpScroller: () => Element;
        cpWatch: () => void;
        cpMade?: string[];
      }

      /** Invariant 1 on the page now, and `want`'s address, history length,
       *  focus, feed scroll and page scroll: each one that does not hold. */
      const broken = (tab: Page, want: Want) =>
        tab.evaluate(
          ({ w, known }) => {
            const out: string[] = [];
            const at = location.pathname + location.hash;
            if (at !== w.address) {
              out.push(`address ${at}`);
            }
            if (w.length !== undefined && history.length !== w.length) {
              out.push(`history.length ${String(history.length)}, was ${String(w.length)}`);
            }
            if (location.pathname !== "/messages.html") {
              return out;
            }
            if (document.querySelector("[data-build]") === null) {
              return [...out, "not wired yet"];
            }
            const title = document.getElementById("msg-title");
            const detail = title?.closest<HTMLElement>(".cp-detail");
            const dialog = document.querySelector<HTMLDialogElement>("#msg + dialog");
            const docked = document.getElementById("msg")?.hasAttribute("data-cp-docked") === true;
            const shown = detail?.hidden === false && (docked || dialog?.open === true);
            const name = known[location.hash.slice(1)];
            if (name === undefined ? shown : !shown || title?.textContent !== name) {
              out.push(`shows ${shown ? (title?.textContent ?? "") : "nothing"}`);
            }
            const rows = [...document.querySelectorAll("#msg-list a.cp-list-row")];
            const current = rows
              .filter((a) => a.hasAttribute("aria-current"))
              .map((a) => a.getAttribute("href"))
              .join(" ");
            const loaded = rows.some((a) => a.getAttribute("href") === location.hash);
            if (current !== (name !== undefined && loaded ? location.hash : "")) {
              out.push(`current "${current}"`);
            }
            const focused = document.activeElement;
            if (w.focus !== undefined && focused?.matches(w.focus) !== true) {
              out.push(`focus on ${focused?.outerHTML.slice(0, 50) ?? "nothing"}`);
            }
            if (w.top !== undefined) {
              const top = (window as unknown as Helpers).cpScroller().scrollTop;
              if (Math.abs(top - w.top) > 1) {
                out.push(`feed scrolled to ${String(top)}`);
              }
            }
            if (w.scrollY !== undefined && Math.abs(scrollY - w.scrollY) > 1) {
              out.push(`page scrolled to ${String(scrollY)}, was ${String(w.scrollY)}`);
            }
            const vh = document.documentElement.clientHeight;
            if (w.inView !== undefined) {
              const top = document.querySelector(w.inView)?.getBoundingClientRect().top;
              if (top === undefined || top < 0 || top >= vh) {
                out.push(`${w.inView}'s top at ${String(top)}`);
              }
            }
            if (w.reveal !== undefined) {
              const r = title?.getBoundingClientRect();
              const pad =
                Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
              if (r === undefined || r.top < pad - 1 || r.bottom > vh + 1) {
                out.push(`heading at ${String(r?.top)} to ${String(r?.bottom)}`);
              }
              if (w.reveal.most < 0) {
                out.push("the heading was in view before the press");
              } else if (Math.abs(scrollY - w.reveal.y) > w.reveal.most + 1) {
                out.push(
                  `page scrolled ${String(scrollY - w.reveal.y)}, past ${String(w.reveal.most)}`,
                );
              }
            }
            return out;
          },
          { w: want, known: KNOWN },
        );
      /** What still breaks once the page settles: polled up to 5 s, then read again. */
      const settle = async (tab: Page, want: Want): Promise<string[]> => {
        const read = () =>
          broken(tab, want).catch((e: unknown) => [`unreadable: ${String(e).slice(0, 60)}`]);
        let last = await read();
        for (const end = Date.now() + 5000; last.length > 0 && Date.now() < end;) {
          await tab.waitForTimeout(100);
          last = await read();
        }
        await tab.waitForTimeout(300);
        return read();
      };
      /** Waits until two rendering updates in a row leave the feed's scroller,
       *  its scroll and size, and the page's scroll as they were, up to 5 s.
       *  The context panel docks a frame after its resize observer runs, which
       *  moves the feed into another scroller, so a scroll set before then is
       *  lost. */
      const still = (tab: Page) =>
        tab.evaluate(async () => {
          const read = () => {
            const s = (window as unknown as Helpers).cpScroller();
            return [s, s.scrollTop, s.scrollHeight, s.clientHeight, scrollY] as const;
          };
          const rendered = () =>
            new Promise((done) => {
              requestAnimationFrame(() => {
                setTimeout(done);
              });
            });
          let last = read();
          let same = 0;
          for (const end = performance.now() + 5000; same < 2 && performance.now() < end;) {
            await rendered();
            const now = read();
            same = now.every((v, i) => v === last[i]) ? same + 1 : 0;
            last = now;
          }
        });
      // From Firefox 161 a focused <area> gets no key events, so Enter neither
      // clicks nor follows it (https://bugzilla.mozilla.org/show_bug.cgi?id=135040).
      // An area takes its own click instead, which every engine routes alike.
      const activate = async (tab: Page, area = false) => {
        if (area) {
          await tab.evaluate(() => {
            (document.activeElement as HTMLElement).click();
          });
        } else {
          await tab.keyboard.press("Enter");
        }
      };
      const enter = async (tab: Page, selector: string, area = false) => {
        await tab.locator(selector).first().focus();
        await activate(tab, area);
      };

      /** Runs `steps` on a tab `width` wide and reports each step that broke an invariant. */
      const run = async (width: number, fresh: boolean, steps: readonly Step[]) => {
        const tab = await (browser as Browser).newPage({ viewport: { width, height: 800 } });
        await tab.addInitScript(helpers);
        const errors: string[] = [];
        tab.on("pageerror", (e) => errors.push(e.message));
        if (!fresh) {
          await tab.goto(`${origin}/index.html`);
        }
        const wide = width >= 52 * 16;
        const report: string[] = [];
        for (const [i, [action, address, focus]] of steps.entries()) {
          const [verb = "", arg = ""] = action.split(" ");
          let want: Want = focus === undefined ? { address } : { address, focus };
          const before = await tab
            .evaluate(() => ({
              length: history.length,
              href: location.href,
              hidden: document.querySelector("#msg-title")?.closest<HTMLElement>(".cp-detail")
                ?.hidden,
              // Invariant 2's focus: the closed row, or the list's tab stop when it is not drawn.
              closes:
                document.querySelector(`#msg-list a.cp-list-row[href="${location.hash}"]`) === null
                  ? '#msg-list a.cp-list-row[tabindex="0"]'
                  : `#msg-list a.cp-list-row[href="${location.hash}"]`,
            }))
            .catch(() => undefined);
          switch (verb) {
            case "load":
            case "reload": {
              await (verb === "load" ? tab.goto(`${origin}/${arg}`) : tab.reload());
              const named = KNOWN[new URL(tab.url()).hash.slice(1)] !== undefined;
              // Invariant 3: docked with focus at the page's start, or in the phone's dialog.
              want = { ...want, focus: focus ?? (wide || !named ? "body" : "#msg-title") };
              break;
            }
            case "press":
            case "chip":
            case "svg":
            case "area":
            case "malformed": {
              if (verb === "svg" || verb === "area" || verb === "malformed") {
                // A link to `arg` under the detail's heading: an SVG <a>, an image
                // map's <area>, or an HTML <a> whose address does not parse. That
                // one's default is cancelled after the router's listener, so the
                // row reads the router alone, not the browser's own handling.
                await tab.evaluate(
                  ([kind, href]) => {
                    document.getElementById("probe-link")?.closest(".probe")?.remove();
                    const box = document.createElement("p");
                    box.className = "probe";
                    if (kind === "svg") {
                      const ns = "http://www.w3.org/2000/svg";
                      const svg = document.createElementNS(ns, "svg");
                      svg.setAttribute("width", "80");
                      svg.setAttribute("height", "20");
                      const a = document.createElementNS(ns, "a");
                      a.id = "probe-link";
                      a.setAttribute("href", href);
                      const text = document.createElementNS(ns, "text");
                      text.setAttribute("y", "15");
                      text.textContent = "Open";
                      a.append(text);
                      svg.append(a);
                      box.append(svg);
                    } else if (kind === "malformed") {
                      const a = Object.assign(document.createElement("a"), { id: "probe-link" });
                      a.setAttribute("href", href);
                      a.textContent = "Open";
                      box.append(a);
                      addEventListener("click", (e) => e.preventDefault(), { once: true });
                    } else {
                      const img = document.createElement("img");
                      Object.assign(img, {
                        src: "media/graph.svg",
                        alt: "",
                        width: 80,
                        height: 20,
                      });
                      img.useMap = "#probe-map";
                      const map = document.createElement("map");
                      map.name = "probe-map";
                      const area = document.createElement("area");
                      Object.assign(area, { id: "probe-link", shape: "rect", coords: "0,0,80,20" });
                      Object.assign(area, { href, alt: "Open" });
                      map.append(area);
                      box.append(img, map);
                    }
                    document.getElementById("msg-title")?.after(box);
                  },
                  [verb, arg] as const,
                );
              }
              const selector =
                verb === "press"
                  ? `#msg-list a.cp-list-row[href="${arg}"]`
                  : verb === "chip"
                    ? `#agent-history a.cp-filter-chip[href="${arg}"]`
                    : "#probe-link";
              if (before?.hidden === false && new URL(before.href).hash === arg) {
                // Invariant 4: a press on what is shown keeps history and both
                // scrolls, and focuses its heading. The page leaves 10px of the
                // heading in view below the sticky bar's scroll padding, with the
                // reader's focus on what they press.
                await still(tab);
                const y = await tab.evaluate(() => {
                  (window as unknown as Helpers).cpScroller().scrollTop = 120;
                  const bottom = document
                    .getElementById("msg-title")
                    ?.getBoundingClientRect().bottom;
                  const pad =
                    Number.parseFloat(
                      getComputedStyle(document.documentElement).scrollPaddingTop,
                    ) || 0;
                  scrollTo(0, (bottom ?? 0) + scrollY - pad - 10);
                  return scrollY;
                });
                await tab.waitForFunction(
                  (at) =>
                    Math.abs((window as unknown as Helpers).cpScroller().scrollTop - 120) <= 1 &&
                    Math.abs(scrollY - at) <= 1,
                  y,
                );
                want = {
                  ...want,
                  length: before.length,
                  focus: "#msg-title",
                  top: 120,
                  scrollY: y,
                };
                await tab.evaluate((sel) => {
                  document.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true });
                }, selector);
                await activate(tab, verb === "area");
                break;
              }
              if (before !== undefined && KNOWN[new URL(before.href).hash.slice(1)] !== undefined) {
                // A press on another entry while one is shown replaces the entry.
                want = { ...want, length: before.length };
              }
              if (verb === "malformed" && before !== undefined) {
                want = { ...want, length: before.length, focus: "#probe-link" };
              }
              await enter(tab, selector, verb === "area");
              break;
            }
            case "unseen":
            case "unseen-chip": {
              const selector =
                verb === "unseen"
                  ? `#msg-list a.cp-list-row[href="${arg}"]`
                  : `#agent-history a.cp-filter-chip[href="${arg}"]`;
              // The heading lies 200px above the viewport when the reader presses.
              await still(tab);
              const out = await tab.evaluate(() => {
                const bottom = document.getElementById("msg-title")?.getBoundingClientRect().bottom;
                scrollTo(0, (bottom ?? 0) + scrollY + 200);
                return { y: scrollY };
              });
              await tab.waitForFunction((y) => Math.abs(scrollY - y) <= 1, out.y);
              const most = await tab.evaluate((sel) => {
                document.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true });
                const r = document.getElementById("msg-title")?.getBoundingClientRect();
                // How far the heading lies above the band the sticky bar's scroll padding keeps clear.
                return r === undefined || r.bottom > 0
                  ? -1
                  : (Number.parseFloat(
                      getComputedStyle(document.documentElement).scrollPaddingTop,
                    ) || 0) - r.top;
              }, selector);
              want = {
                ...want,
                ...(before === undefined ? {} : { length: before.length }),
                focus: "#msg-title",
                reveal: { y: out.y, most },
              };
              await tab.keyboard.press("Enter");
              break;
            }
            case "author":
              await enter(tab, '#msg-thread .cp-cell-stack > p > a[href="#agent-codex"]');
              want = { ...want, focus: focus ?? "#agent-codex", inView: "#agent-codex" };
              break;
            case "ctrl-author": {
              // Opens the agent in another tab, so this page navigates nothing.
              const link = '#msg-thread .cp-cell-stack > p > a[href="#agent-codex"]';
              await tab.locator(link).first().focus();
              await tab.keyboard.press("ControlOrMeta+Enter");
              want = { ...want, ...(before === undefined ? {} : { length: before.length }) };
              break;
            }
            case "filter":
              await enter(tab, `#msg-filters a[data-show="${arg}"]`);
              break;
            case "focus":
              await tab.locator(`#msg-list a.cp-list-row[href="${arg}"]`).focus();
              break;
            case "resize":
              await tab.setViewportSize({ width: Number(arg), height: 800 });
              break;
            case "older": {
              const rows = () => document.querySelectorAll("#msg-list a.cp-list-row").length;
              const had = await tab.evaluate(rows);
              await tab.locator("[data-msg-older-rows]").click();
              await tab
                .waitForFunction(
                  (n) => document.querySelectorAll("#msg-list a.cp-list-row").length > n,
                  had,
                  {
                    timeout: 5000,
                  },
                )
                .catch(() => undefined);
              want = { ...want, ...(before === undefined ? {} : { length: before.length }) };
              break;
            }
            case "close":
            case "escape":
              want = {
                ...want,
                focus: focus ?? before?.closes ?? "body",
                ...(verb === "escape" && focus !== undefined ? { inView: focus } : {}),
              };
              await tab.evaluate(() => {
                (window as unknown as Helpers).cpWatch();
              });
              await (verb === "close"
                ? tab.locator(".cp-detail [data-detail-close]").click()
                : tab.keyboard.press("Escape"));
              break;
            case "back":
              await tab.goBack();
              want = focus === undefined ? want : { ...want, inView: focus };
              break;
            case "forward":
              await tab.goForward();
              break;
          }
          const left = await settle(tab, want);
          if (errors.length > 0) {
            left.push(`page error: ${errors.splice(0).join("; ")}`);
          }
          if ((verb === "load" || verb === "reload") && want.focus === "body") {
            // Invariant 3: a load moves no focus and no scroll, so Tab starts at the page's start.
            const y = await tab.evaluate(() => scrollY);
            if (verb === "load" && y > 1) {
              left.push(`load scrolled the page to ${String(y)}`);
            }
            const tabbed = await tabFromStart(tab);
            if (!tabbed.first || (verb === "load" && tabbed.y > 1)) {
              left.push(`Tab reached ${tabbed.at} at ${String(tabbed.y)}`);
            }
            // The next step starts from the load's focus again.
            await tab.evaluate(() => {
              (document.activeElement as HTMLElement | null)?.blur();
            });
          }
          if (verb === "close" || verb === "escape") {
            // Invariant 2: at most one Back, so no entry on the way shows its row.
            const made = await tab
              .evaluate(() => (window as unknown as Helpers).cpMade ?? [])
              .catch(() => []);
            if (made.length > 0) {
              left.push(`made current on the way: ${made.join(" ")}`);
            }
          }
          if (left.length > 0) {
            report.push(`${String(i + 1)} ${action} → ${address}: ${left.join("; ")}`);
          }
        }
        await tab.close();
        return report;
      };

      const W = 1280;
      const P = 390;
      const AFTER = false;
      const FRESH = true;
      it.each<readonly [string, number, boolean, readonly Step[]]>([
        [
          "two presses, then Close, Back and Forward, and a press",
          W,
          AFTER,
          [
            ["load messages.html", `${M}#c-internal`],
            ["press #c-announce", `${M}#c-announce`],
            ["press #c-kiro-codex", `${M}#c-kiro-codex`],
            ["close", M],
            ["back", `${M}#c-kiro-codex`],
            ["forward", M],
            ["press #c-announce", `${M}#c-announce`],
          ],
        ],
        [
          "Back and Forward through the list between two docked conversations, then Close",
          W,
          AFTER,
          [
            ["load messages.html", `${M}#c-internal`],
            ["close", M],
            ["press #c-marotte", `${M}#c-marotte`],
            ["back", M],
            ["back", `${M}#c-internal`],
            ["forward", M],
            ["forward", `${M}#c-marotte`],
            ["close", M],
            ["back", `${M}#c-internal`],
          ],
        ],
        [
          "the list, a press, a press on another row, Close, Back",
          W,
          AFTER,
          [
            ["load messages.html", `${M}#c-internal`],
            ["close", M],
            ["press #c-marotte", `${M}#c-marotte`],
            ["press #c-announce", `${M}#c-announce`],
            ["close", M],
            ["back", `${M}#c-internal`],
          ],
        ],
        [
          "the list, a press, a press on another row, Back",
          W,
          AFTER,
          [
            ["load messages.html", `${M}#c-internal`],
            ["close", M],
            ["press #c-marotte", `${M}#c-marotte`],
            ["press #c-announce", `${M}#c-announce`],
            ["back", M, '#msg-list a[href="#c-announce"]'],
            ["forward", `${M}#c-announce`],
          ],
        ],
        [
          "Close, a press, Close, then Back out of the page",
          W,
          AFTER,
          [
            ["load messages.html", `${M}#c-internal`],
            ["close", M],
            ["press #c-marotte", `${M}#c-marotte`],
            ["close", M],
            ["back", `${M}#c-internal`],
            ["back", "/index.html"],
          ],
        ],
        [
          "a load on a conversation a later page brings in, Show older, Close",
          W,
          AFTER,
          [
            ["load messages.html#c-ci", `${M}#c-ci`],
            ["older", `${M}#c-ci`],
            ["close", M],
            ["back", `${M}#c-ci`],
            ["back", "/index.html"],
          ],
        ],
        [
          "a load on a conversation a later page brings in, Show older, Close, a press",
          W,
          FRESH,
          [
            ["load messages.html#c-ci", `${M}#c-ci`],
            ["older", `${M}#c-ci`],
            ["close", M],
            ["press #c-marotte", `${M}#c-marotte`],
          ],
        ],
        [
          "a wide load on a conversation, a resize to a phone, Close",
          W,
          AFTER,
          [
            ["load messages.html#c-marotte", `${M}#c-marotte`],
            ["resize 390", `${M}#c-marotte`, "#msg-title"],
            ["close", M],
            ["back", `${M}#c-marotte`],
          ],
        ],
        [
          "Close, a press, focus moved to another row, Back",
          W,
          AFTER,
          [
            ["load messages.html", `${M}#c-internal`],
            ["close", M],
            ["press #c-marotte", `${M}#c-marotte`],
            ["focus #c-announce", `${M}#c-marotte`, '#msg-list a[href="#c-announce"]'],
            ["back", M, '#msg-list a[href="#c-announce"]'],
          ],
        ],
        [
          "a press, an author link, Back, Close",
          W,
          AFTER,
          [
            ["load messages.html", `${M}#c-internal`],
            ["press #c-marotte", `${M}#c-marotte`],
            ["author", `${M}#agent-codex`],
            ["back", `${M}#c-marotte`],
            ["close", M],
            ["back", `${M}#c-marotte`],
          ],
        ],
        [
          "an author link, Back, Close",
          W,
          AFTER,
          [
            ["load messages.html", `${M}#c-internal`],
            ["author", `${M}#agent-codex`],
            ["back", `${M}#c-internal`],
            ["close", M],
            ["back", `${M}#c-internal`],
          ],
        ],
        [
          "a press on the open row and on its chip, then Close",
          W,
          AFTER,
          [
            ["load messages.html#c-internal", `${M}#c-internal`],
            ["press #c-internal", `${M}#c-internal`],
            ["chip #c-internal", `${M}#c-internal`],
            ["close", M, '#agent-history a[href="#c-internal"]'],
            ["back", `${M}#c-internal`],
            ["back", "/index.html"],
          ],
        ],
        [
          "a press on the open row and on its chip with its heading out of view, then Close",
          W,
          AFTER,
          [
            ["load messages.html#c-internal", `${M}#c-internal`],
            ["unseen #c-internal", `${M}#c-internal`],
            ["unseen-chip #c-internal", `${M}#c-internal`],
            ["close", M, '#agent-history a[href="#c-internal"]'],
            ["back", `${M}#c-internal`],
          ],
        ],
        [
          "Close, a press, a filter that leaves its row out, Close",
          W,
          AFTER,
          [
            ["load messages.html", `${M}#c-internal`],
            ["close", M],
            ["press #c-marotte", `${M}#c-marotte`],
            ["filter Direct", `${M}#c-marotte`],
            ["close", M],
            ["back", `${M}#c-internal`],
          ],
        ],
        [
          "a press on the open row, Close, a press",
          W,
          FRESH,
          [
            ["load messages.html#c-ui-data", `${M}#c-ui-data`],
            ["press #c-ui-data", `${M}#c-ui-data`],
            ["close", M],
            ["press #c-marotte", `${M}#c-marotte`],
          ],
        ],
        [
          "a press, the same row again, a chip to another, Close",
          W,
          AFTER,
          [
            ["load messages.html", `${M}#c-internal`],
            ["press #c-marotte", `${M}#c-marotte`],
            ["press #c-marotte", `${M}#c-marotte`],
            ["chip #c-kiro-codex", `${M}#c-kiro-codex`],
            ["close", M, '#agent-history a[href="#c-kiro-codex"]'],
            ["back", `${M}#c-kiro-codex`],
          ],
        ],
        [
          "a reload after a press, then Close",
          W,
          AFTER,
          [
            ["load messages.html", `${M}#c-internal`],
            ["press #c-marotte", `${M}#c-marotte`],
            ["reload", `${M}#c-marotte`],
            ["close", M],
            ["back", `${M}#c-marotte`],
          ],
        ],
        [
          "two presses on a page that loaded on one, Close, Back and Forward, then a press",
          W,
          AFTER,
          [
            ["load messages.html#c-ui-data", `${M}#c-ui-data`],
            ["press #c-marotte", `${M}#c-marotte`],
            ["press #c-announce", `${M}#c-announce`],
            ["close", M],
            ["back", `${M}#c-announce`],
            ["forward", M],
            ["press #c-ui-data", `${M}#c-ui-data`],
          ],
        ],
        [
          "Back out of the page and Forward into it, then Close",
          W,
          AFTER,
          [
            ["load messages.html#c-ui-data", `${M}#c-ui-data`],
            ["press #c-marotte", `${M}#c-marotte`],
            ["back", "/index.html"],
            ["forward", `${M}#c-marotte`],
            ["close", M],
            ["back", `${M}#c-marotte`],
          ],
        ],
        [
          "a load on an address that names no conversation, a press, Close",
          W,
          AFTER,
          [
            ["load messages.html#agent-kiro", `${M}#agent-kiro`],
            ["press #c-marotte", `${M}#c-marotte`],
            ["close", `${M}#agent-kiro`],
            ["back", "/index.html"],
          ],
        ],
        [
          "a phone's load on a conversation, then Close",
          P,
          AFTER,
          [
            ["load messages.html#c-ui-data", `${M}#c-ui-data`],
            ["close", M],
            ["back", `${M}#c-ui-data`],
            ["back", "/index.html"],
          ],
        ],
        [
          "a phone's load on the list, a press, Back, a press, Escape",
          P,
          AFTER,
          [
            ["load messages.html", M],
            ["press #c-marotte", `${M}#c-marotte`],
            ["back", M, '#msg-list a[href="#c-marotte"]'],
            ["press #c-marotte", `${M}#c-marotte`],
            ["escape", M],
            ["back", "/index.html"],
          ],
        ],
        [
          "a phone's load on a conversation a later page brings in, Close, Show older, a press",
          P,
          FRESH,
          [
            ["load messages.html#c-ci", `${M}#c-ci`],
            ["close", M],
            ["older", M],
            ["press #c-ci", `${M}#c-ci`],
            ["close", M],
          ],
        ],
        [
          "a phone's reload after a press, then Close",
          P,
          AFTER,
          [
            ["load messages.html", M],
            ["press #c-marotte", `${M}#c-marotte`],
            ["reload", `${M}#c-marotte`],
            ["close", M],
            ["back", "/index.html"],
          ],
        ],
        [
          "a phone's press, an author link, Back, Close",
          P,
          AFTER,
          [
            ["load messages.html", M],
            ["press #c-marotte", `${M}#c-marotte`],
            ["author", `${M}#agent-codex`],
            ["back", `${M}#c-marotte`],
            ["close", M],
            ["back", "/index.html"],
          ],
        ],
        [
          "a press, Ctrl+Enter on an author link, Back",
          W,
          AFTER,
          [
            ["load messages.html#agent-kiro", `${M}#agent-kiro`],
            ["press #c-marotte", `${M}#c-marotte`],
            ["ctrl-author", `${M}#c-marotte`],
            ["back", `${M}#agent-kiro`, '#msg-list a[href="#c-marotte"]'],
          ],
        ],
        [
          "a phone's press, Ctrl+Enter on an author link, Back",
          P,
          AFTER,
          [
            ["load messages.html", M],
            ["press #c-marotte", `${M}#c-marotte`],
            ["ctrl-author", `${M}#c-marotte`],
            ["back", M, '#msg-list a[href="#c-marotte"]'],
          ],
        ],
        [
          "a phone's press, Ctrl+Enter on an author link, Escape",
          P,
          AFTER,
          [
            ["load messages.html", M],
            ["press #c-marotte", `${M}#c-marotte`],
            ["ctrl-author", `${M}#c-marotte`],
            ["escape", M, '#msg-list a[href="#c-marotte"]'],
          ],
        ],
        [
          "a phone's press on a chip, then Close",
          P,
          AFTER,
          [
            ["load messages.html", M],
            ["chip #c-announce", `${M}#c-announce`],
            ["close", M, '#agent-history a[href="#c-announce"]'],
            ["back", "/index.html"],
          ],
        ],
        [
          "a press on a link whose address does not parse, with a conversation shown",
          W,
          AFTER,
          [
            ["load messages.html#c-internal", `${M}#c-internal`],
            ["malformed http://[::1", `${M}#c-internal`],
            ["close", M],
          ],
        ],
        ...(["svg", "area"] as const).flatMap(
          (kind): (readonly [string, number, boolean, readonly Step[]])[] => [
            [
              `the list, a press, an ${kind} link to another conversation, Close, Back`,
              W,
              AFTER,
              [
                ["load messages.html", `${M}#c-internal`],
                ["close", M],
                ["press #c-marotte", `${M}#c-marotte`],
                [`${kind} #c-leads`, `${M}#c-leads`],
                ["close", M],
                ["back", `${M}#c-internal`],
              ],
            ],
            [
              `a phone's press, an ${kind} link in the sheet to another conversation, Close`,
              P,
              AFTER,
              [
                ["load messages.html", M],
                ["press #c-marotte", `${M}#c-marotte`],
                [`${kind} #c-leads`, `${M}#c-leads`],
                ["close", M],
                ["back", "/index.html"],
              ],
            ],
            [
              `an ${kind} link to the open conversation, then Close`,
              W,
              AFTER,
              [
                ["load messages.html#c-internal", `${M}#c-internal`],
                [`${kind} #c-internal`, `${M}#c-internal`],
                ["close", M],
                ["back", `${M}#c-internal`],
                ["back", "/index.html"],
              ],
            ],
          ],
        ),
      ])(
        "holds after each step of %s",
        async (_, width, fresh, steps) => {
          expect(await run(width, fresh, steps)).toEqual([]);
        },
        120_000,
      );

      it("keeps the app's own keys in each entry's state through a press, Close and Forward", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: W, height: 800 } });
        await tab.goto(`${origin}/index.html`);
        await tab.goto(`${origin}${M}`);
        await tab.waitForFunction(() => document.querySelector("[data-build]") !== null);
        const own = (key: string) =>
          tab.evaluate((k) => {
            history.replaceState({ ...(history.state as object), app: k }, "");
          }, key);
        const read = () =>
          tab.evaluate(() => (history.state as Record<string, unknown> | null)?.["app"]);
        // Close on the docked conversation the page loaded with pushes the list's address.
        await tab.locator(".cp-detail [data-detail-close]").click();
        await tab.waitForFunction(() => location.hash === "");
        await own("list");
        await enter(tab, '#msg-list a.cp-list-row[href="#c-marotte"]');
        await tab.waitForFunction(() => location.hash === "#c-marotte");
        await own("marotte");
        await tab.locator(".cp-detail [data-detail-close]").click();
        await tab.waitForFunction(() => location.hash === "");
        const listed = await read();
        await tab.goForward();
        await tab.waitForFunction(() => location.hash === "#c-marotte");
        const forward = await read();
        await tab.close();
        expect({ listed, forward }).toEqual({ listed: "list", forward: "marotte" });
      }, 60_000);

      it("keeps the list a wide Close showed closed through a reload", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: W, height: 800 } });
        await tab.goto(`${origin}/index.html`);
        await tab.goto(`${origin}${M}`);
        await tab.waitForFunction(() => document.querySelector("[data-build]") !== null);
        await tab.locator(".cp-detail [data-detail-close]").click();
        await tab.waitForFunction(() => location.hash === "");
        const length = await tab.evaluate(() => history.length);
        await tab.reload();
        // The router starts before the gallery marks the page built.
        await tab.waitForFunction(() => document.querySelector("[data-build]") !== null);
        const left = await broken(tab, { address: M, length });
        await tab.close();
        expect(left).toEqual([]);
      }, 60_000);
    });

    describe("the master and detail's address", () => {
      const N = "/navigation.html";
      /** The address, what the detail shows, the rows marked current, and the focused row's href. */
      const read = (tab: Page | Frame) =>
        tab.evaluate(() => {
          const root = document.getElementById("md");
          const title = document.getElementById("md-title");
          const docked = root?.hasAttribute("data-cp-docked") === true;
          const open = document.querySelector<HTMLDialogElement>("#md + dialog")?.open === true;
          const hidden = title?.closest<HTMLElement>(".cp-detail")?.hidden !== false;
          return {
            address: location.pathname + location.hash,
            shows: !hidden && (docked || open) ? (title?.textContent ?? "") : "nothing",
            current: [...(root?.querySelectorAll("a.cp-list-row[aria-current]") ?? [])].map((a) =>
              a.getAttribute("href"),
            ),
            focus: ((el) => el?.getAttribute("href") ?? (el?.id || el?.tagName))(
              document.activeElement,
            ),
            app: (history.state as Record<string, unknown> | null)?.["app"],
          };
        });
      /** Waits for `address`, a detail at rest (docked, in its open sheet, or
       *  back in the box once the sheet's exit has ended) and, when given, focus
       *  as `read` names it, which the sheet's close event can move last. */
      const at = async (tab: Page | Frame, address: string, focus?: string) => {
        await tab.waitForFunction(
          ({ a, f }) => {
            const root = document.getElementById("md");
            const dialog = document.querySelector<HTMLDialogElement>("#md + dialog");
            const detail = document.getElementById("md-title")?.closest<HTMLElement>(".cp-detail");
            if (location.pathname + location.hash !== a || !root || !dialog || !detail) {
              return false;
            }
            if (dialog.getAnimations().length > 0 || dialog.hasAttribute("data-cp-leaving")) {
              return false;
            }
            const home = !detail.hidden && !root.hasAttribute("data-cp-docked") ? dialog : root;
            const el = document.activeElement;
            return (
              detail.parentElement === home &&
              (home === root || dialog.open) &&
              (f === undefined || (el?.getAttribute("href") ?? (el?.id || el?.tagName)) === f)
            );
          },
          { a: address, f: focus },
          { timeout: 5000 },
        );
        return read(tab);
      };
      const press = async (tab: Page, href: string) => {
        await tab.locator(`#md a.cp-list-row[href="${href}"]`).focus();
        await tab.keyboard.press("Enter");
      };
      const closeDetail = (tab: Page | Frame) =>
        tab.locator("#md-title ~ [data-detail-close]").click();
      const wired = (tab: Page | Frame) =>
        tab.waitForFunction(() => document.querySelector("[data-build]") !== null);

      // Each target names this top-level page, so the press navigates it.
      it.each([
        ["no target", null, null],
        ["target=_SELF", "_SELF", null],
        ["target=_top", "_top", null],
        ["target=_Parent", "_Parent", null],
        ["target=the window's name", "md-page", "md-page"],
      ] as const)(
        "replaces the entry on a press on another row while one is open, so Close ends on the list, %s",
        async (_, target, name) => {
          const tab = await (browser as Browser).newPage({
            viewport: { width: 1280, height: 800 },
          });
          await tab.goto(`${origin}/index.html`);
          await tab.goto(`${origin}${N}`);
          await wired(tab);
          if (target !== null) {
            await tab.locator('#md a.cp-list-row[href="#md/mushishi"]').evaluate(
              (a, [t, n]) => {
                a.setAttribute("target", t);
                if (n !== null) {
                  window.name = n;
                }
              },
              [target, name] as const,
            );
          }
          await press(tab, "#md/frieren");
          await at(tab, `${N}#md/frieren`);
          const opened = await tab.evaluate(() => history.length);
          await press(tab, "#md/mushishi");
          const second = await at(tab, `${N}#md/mushishi`).catch(() => read(tab));
          const replaced = await tab.evaluate(() => history.length);
          await closeDetail(tab);
          const closed = await at(tab, N).catch(() => read(tab));
          const length = await tab.evaluate(() => history.length);
          await tab.goForward();
          const forward = await at(tab, `${N}#md/mushishi`).catch(() => read(tab));
          await tab.close();
          expect({
            second: second.shows,
            replaced,
            closed,
            length,
            forward: forward.shows,
          }).toEqual({
            second: "Mushishi",
            replaced: opened,
            closed: {
              address: N,
              shows: "nothing",
              current: [],
              focus: "#md/mushishi",
              app: undefined,
            },
            length: opened,
            forward: "Mushishi",
          });
        },
        60_000,
      );

      it("leaves a press on another row to the browser when the page's base opens a new window", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1280, height: 800 } });
        await tab.goto(`${origin}/index.html`);
        await tab.goto(`${origin}${N}`);
        await wired(tab);
        await press(tab, "#md/frieren");
        await at(tab, `${N}#md/frieren`);
        const opened = await tab.evaluate(() => {
          const base = document.createElement("base");
          base.target = "_blank";
          document.head.append(base);
          return history.length;
        });
        const popup = tab.waitForEvent("popup", { timeout: 5000 }).catch(() => null);
        await press(tab, "#md/mushishi");
        const other = await popup;
        const url = other === null ? null : new URL(other.url());
        await other?.close();
        const stays = await at(tab, `${N}#md/frieren`).catch(() => read(tab));
        const length = await tab.evaluate(() => history.length);
        await tab.close();
        expect({
          popup: url === null ? null : url.pathname + url.hash,
          shows: stays.shows,
          length,
        }).toEqual({
          popup: `${N}#md/mushishi`,
          shows: "Frieren: Beyond Journey's End",
          length: opened,
        });
      }, 60_000);

      /** Opens Frieren from the list at `width`, gives `href` a `download`
       *  attribute (a row, or a link added to the detail when `inDetail`), presses
       *  it, then Close, reading the address, history and scroll after each. */
      const pressDownload = async (width: number, href: string, inDetail = false) => {
        const tab = await (browser as Browser).newPage({ viewport: { width, height: 800 } });
        await tab.goto(`${origin}/index.html`);
        await tab.goto(`${origin}${N}`);
        await wired(tab);
        await press(tab, "#md/frieren");
        await at(tab, `${N}#md/frieren`, "md-title");
        // WebKit scrolls to a focused element on a zero-delay timer
        // (https://github.com/WebKit/WebKit/blob/main/Source/WebCore/page/LocalFrameView.cpp,
        // scheduleScrollToFocusedElement), so the heading is in view only after it.
        await tab.waitForFunction(() => {
          const r = document.getElementById("md-title")?.getBoundingClientRect();
          return r !== undefined && r.top >= 0 && r.bottom <= document.documentElement.clientHeight;
        });
        const marks = () =>
          tab.evaluate(() => ({
            length: history.length,
            state: history.state as unknown,
            y: Math.round(scrollY),
          }));
        const before = await marks();
        const link = await tab.evaluate(
          ([h, d]) => {
            let a = document.querySelector<HTMLAnchorElement>(`#md a.cp-list-row[href="${h}"]`);
            if (d) {
              a = document.createElement("a");
              a.href = h;
              a.textContent = "Download";
              document.getElementById("md-title")?.after(a);
            }
            a?.setAttribute("download", "");
            a?.focus({ preventScroll: true });
            return a?.closest("dialog") !== null;
          },
          [href, inDetail] as const,
        );
        await tab.keyboard.press("Enter");
        const pressed = await at(tab, `${N}${href}`, "md-title").catch(() => read(tab));
        const afterPress = await marks();
        await closeDetail(tab);
        const closed = await at(tab, N, href).catch(() => read(tab));
        const afterClose = await marks();
        await tab.close();
        return { link, before, pressed, afterPress, closed, afterClose };
      };

      it.each([
        ["another row at 1280 wide", 1280, "#md/mushishi", false, "Mushishi"],
        ["the open row at 1280 wide", 1280, "#md/frieren", false, "Frieren: Beyond Journey's End"],
        [
          "a link in the sheet at 390 wide",
          390,
          "#md/frieren",
          true,
          "Frieren: Beyond Journey's End",
        ],
      ] as const)(
        "routes a press on a download link to an entry like any press, so Close is one Back, %s",
        async (_, width, href, inDetail, shows) => {
          const r = await pressDownload(width, href, inDetail);
          // A press on the open entry also keeps the page's scroll.
          const same = href === "#md/frieren";
          expect({
            inSheet: r.link,
            pressed: [r.pressed.address, r.pressed.shows, r.pressed.focus],
            afterPress: same ? r.afterPress : { ...r.afterPress, y: r.before.y },
            closed: [r.closed.address, r.closed.shows, r.closed.focus],
            afterClose: r.afterClose.length,
          }).toEqual({
            inSheet: inDetail,
            pressed: [`${N}${href}`, shows, "md-title"],
            afterPress: r.before,
            closed: [N, "nothing", href],
            afterClose: r.before.length,
          });
        },
        60_000,
      );

      /** Waits for the address to leave `from`, then for the detail at rest there. */
      const leave = async (tab: Page | Frame, from: string) => {
        await tab.waitForFunction((f) => location.pathname + location.hash !== f, from, {
          timeout: 5000,
        });
        return at(tab, await tab.evaluate(() => location.pathname + location.hash));
      };

      it("closes onto the list after a press on another row as soon as the detail shows", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1280, height: 800 } });
        try {
          await tab.goto(`${origin}/index.html`);
          await tab.goto(`${origin}${N}`);
          await wired(tab);
          const before = await tab.evaluate(() => history.length);
          await tab.evaluate(() => {
            const row = (h: string) =>
              document.querySelector<HTMLAnchorElement>(`#md a.cp-list-row[href="${h}"]`);
            document
              .getElementById("md")
              ?.addEventListener("detailopen", () => row("#md/mushishi")?.click(), { once: true });
            row("#md/frieren")?.click();
          });
          const pressed = await at(tab, `${N}#md/mushishi`);
          await closeDetail(tab);
          const closed = await leave(tab, `${N}#md/mushishi`);
          const length = await tab.evaluate(() => history.length);
          expect({
            pressed: [pressed.address, pressed.shows],
            closed: [closed.address, closed.shows],
            length,
          }).toEqual({
            pressed: [`${N}#md/mushishi`, "Mushishi"],
            closed: [N, "nothing"],
            length: before + 1,
          });
        } finally {
          await tab.close();
        }
      }, 60_000);

      it("closes with one Back to the list when the app writes the list's draft as a row press leaves it", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1280, height: 800 } });
        try {
          await tab.goto(`${origin}/index.html`);
          await tab.goto(`${origin}${N}`);
          await wired(tab);
          const before = await tab.evaluate(() => {
            navigation.addEventListener(
              "navigate",
              () => navigation.updateCurrentEntry({ state: { draft: 17 } }),
              { once: true },
            );
            return history.length;
          });
          await press(tab, "#md/frieren");
          const pressed = await at(tab, `${N}#md/frieren`);
          await closeDetail(tab);
          const closed = await leave(tab, `${N}#md/frieren`);
          const after = await tab.evaluate(() => ({
            length: history.length,
            draft: navigation.currentEntry?.getState(),
          }));
          expect({
            pressed: pressed.shows,
            closed: [closed.address, closed.shows],
            ...after,
          }).toEqual({
            pressed: "Frieren: Beyond Journey's End",
            closed: [N, "nothing"],
            length: before + 1,
            draft: { draft: 17 },
          });
        } finally {
          await tab.close();
        }
      }, 60_000);

      it("closes with one Back after a reload when another same-origin frame opened a row too", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1280, height: 1700 } });
        try {
          await tab.goto(`${origin}/index.html`);
          await tab.evaluate(async (url) => {
            document.body.replaceChildren();
            await Promise.all(
              ["a", "b"].map(
                (name) =>
                  new Promise((done) => {
                    const f = document.createElement("iframe");
                    f.name = name;
                    f.style.cssText = "display:block;width:1200px;height:800px;border:0";
                    f.addEventListener("load", done, { once: true });
                    f.src = url;
                    document.body.append(f);
                  }),
              ),
            );
          }, N);
          const frame = (name: string) => {
            const f = tab.frames().find((x) => x.name() === name);
            if (f === undefined) {
              throw new Error(`no frame ${name}`);
            }
            return f;
          };
          await wired(frame("a"));
          await wired(frame("b"));
          // b's press comes first, so a's push is the tab's last entry, the one
          // a's Close goes Back over; b's replace then clears only b's own mark.
          await frame("b").locator('#md a.cp-list-row[href="#md/mushishi"]').press("Enter");
          await at(frame("b"), `${N}#md/mushishi`);
          await frame("a").locator('#md a.cp-list-row[href="#md/frieren"]').press("Enter");
          await at(frame("a"), `${N}#md/frieren`);
          await frame("b").evaluate(() => {
            location.replace("#elsewhere");
          });
          await frame("b").waitForFunction(() => location.hash === "#elsewhere");
          const a = frame("a");
          await Promise.all([
            tab.waitForEvent("framenavigated", { predicate: (f) => f === a }),
            a.evaluate(() => {
              location.reload();
            }),
          ]);
          await wired(a);
          await at(frame("a"), `${N}#md/frieren`);
          const before = await frame("a").evaluate(() => history.length);
          await closeDetail(frame("a"));
          const closed = await leave(frame("a"), `${N}#md/frieren`);
          const length = await frame("a").evaluate(() => history.length);
          expect({ closed: [closed.address, closed.shows], length }).toEqual({
            closed: [N, "nothing"],
            length: before,
          });
        } finally {
          await tab.close();
        }
      }, 60_000);

      it("listens once for the disposal of a row's entry however often it is traversed", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1280, height: 800 } });
        try {
          await tab.addInitScript(() => {
            const counts = new Map<string, number>();
            Object.assign(window, { cpDisposeListeners: counts });
            const add = EventTarget.prototype.addEventListener;
            EventTarget.prototype.addEventListener = function (
              this: EventTarget,
              ...args: Parameters<EventTarget["addEventListener"]>
            ) {
              if (args[0] === "dispose" && this instanceof NavigationHistoryEntry) {
                counts.set(this.url ?? "", (counts.get(this.url ?? "") ?? 0) + 1);
              }
              add.apply(this, args);
            };
          });
          await tab.goto(`${origin}/index.html`);
          await tab.goto(`${origin}${N}`);
          await wired(tab);
          await press(tab, "#md/frieren");
          await at(tab, `${N}#md/frieren`);
          for (let i = 0; i < 2; i++) {
            await tab.goBack();
            await at(tab, N);
            await tab.goForward();
            await at(tab, `${N}#md/frieren`);
          }
          const counts = await tab.evaluate(() =>
            Object.fromEntries(
              (window as unknown as { cpDisposeListeners: Map<string, number> }).cpDisposeListeners,
            ),
          );
          expect(counts).toEqual({ [`${origin}${N}#md/frieren`]: 1 });
        } finally {
          await tab.close();
        }
      }, 60_000);

      it("pushes the list's address on Close when the host moved the list's entry to a row before a fragment navigation", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1280, height: 800 } });
        try {
          await tab.goto(`${origin}/index.html`);
          await tab.goto(`${origin}${N}`);
          await wired(tab);
          const before = await tab.evaluate(() => history.length);
          await tab.evaluate(() => {
            history.replaceState(history.state, "", "#md/frieren");
            location.hash = "#md/mushishi";
          });
          const pressed = await at(tab, `${N}#md/mushishi`);
          await closeDetail(tab);
          const closed = await leave(tab, `${N}#md/mushishi`);
          const length = await tab.evaluate(() => history.length);
          expect({
            pressed: pressed.shows,
            closed: [closed.address, closed.shows],
            length,
          }).toEqual({
            pressed: "Mushishi",
            closed: [`${N}#detail`, "nothing"],
            length: before + 2,
          });
        } finally {
          await tab.close();
        }
      }, 60_000);

      it("leaves the string and the Map an app pushed as its entries' state through Back", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1280, height: 800 } });
        try {
          await tab.goto(`${origin}/index.html`);
          await tab.goto(`${origin}${N}`);
          await wired(tab);
          const states = await tab.evaluate(async () => {
            // Registered after the router's, so it reads the state the router left.
            const back = () =>
              new Promise<unknown>((resolve) => {
                addEventListener("popstate", () => resolve(history.state), { once: true });
                history.back();
              });
            const shown = (s: unknown) => (s instanceof Map ? ["Map", [...s]] : s);
            history.pushState("draft-17", "", "?q=1");
            history.pushState(new Map([["draft", 17]]), "", "?q=2");
            history.pushState(null, "", "?q=3");
            const map = shown(await back());
            const text = shown(await back());
            return { map, text };
          });
          expect(states).toEqual({ map: ["Map", [["draft", 17]]], text: "draft-17" });
        } finally {
          await tab.close();
        }
      }, 60_000);

      it("closes with one Back to the list from a row whose state the app replaced with a string, and keeps it", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1280, height: 800 } });
        try {
          await tab.goto(`${origin}/index.html`);
          await tab.goto(`${origin}${N}`);
          await wired(tab);
          const before = await tab.evaluate(() => history.length);
          await press(tab, "#md/frieren");
          await at(tab, `${N}#md/frieren`);
          await tab.evaluate(() => {
            history.replaceState("draft-17", "");
          });
          await closeDetail(tab);
          const closed = await leave(tab, `${N}#md/frieren`);
          const length = await tab.evaluate(() => history.length);
          expect({ closed: [closed.address, closed.shows], length }).toEqual({
            closed: [N, "nothing"],
            length: before + 1,
          });
          const state = await tab.evaluate(
            () =>
              new Promise<unknown>((resolve) => {
                addEventListener("popstate", () => resolve(history.state), { once: true });
                history.forward();
              }),
          );
          expect(state).toBe("draft-17");
        } finally {
          await tab.close();
        }
      }, 60_000);

      it("leaves the state of an entry the page index's link makes as the browser made it", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1280, height: 800 } });
        try {
          await tab.goto(`${origin}/index.html`);
          await tab.goto(`${origin}${N}`);
          await wired(tab);
          const state = await tab.evaluate(async () => {
            // Registered after the router's, so it reads the state the router left.
            const arrived = new Promise<unknown>((resolve) => {
              addEventListener("hashchange", () => resolve(history.state), { once: true });
            });
            document.querySelector<HTMLAnchorElement>('.g-index a[href="#tabs"]')?.click();
            return arrived;
          });
          expect(state).toBeNull();
        } finally {
          await tab.close();
        }
      }, 60_000);

      it("keeps the app's self-referential state through a press on another row, and Close is one Back", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1280, height: 800 } });
        try {
          await tab.goto(`${origin}/index.html`);
          await tab.goto(`${origin}${N}`);
          await wired(tab);
          const before = await tab.evaluate(() => history.length);
          await press(tab, "#md/frieren");
          await at(tab, `${N}#md/frieren`);
          await tab.evaluate(() => {
            const draft: Record<string, unknown> = { draft: 17 };
            draft["self"] = draft;
            history.replaceState(draft, "");
          });
          await press(tab, "#md/mushishi");
          const pressed = await at(tab, `${N}#md/mushishi`);
          const self = await tab.evaluate(() => {
            const s = history.state as Record<string, unknown> | null;
            return s?.["self"] === s && s?.["draft"] === 17;
          });
          await closeDetail(tab);
          const closed = await leave(tab, `${N}#md/mushishi`);
          const length = await tab.evaluate(() => history.length);
          expect({
            pressed: pressed.shows,
            self,
            closed: [closed.address, closed.shows],
            length,
          }).toEqual({
            pressed: "Mushishi",
            self: true,
            closed: [N, "nothing"],
            length: before + 1,
          });
        } finally {
          await tab.close();
        }
      }, 60_000);

      it("closes with one Back to the list after a reload of a row whose state the app replaced with a string", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1280, height: 800 } });
        try {
          await tab.goto(`${origin}/index.html`);
          await tab.goto(`${origin}${N}`);
          await wired(tab);
          const before = await tab.evaluate(() => history.length);
          await press(tab, "#md/frieren");
          await at(tab, `${N}#md/frieren`);
          await tab.evaluate(() => {
            history.replaceState("draft-17", "");
          });
          await tab.reload();
          await wired(tab);
          await at(tab, `${N}#md/frieren`);
          await closeDetail(tab);
          const closed = await leave(tab, `${N}#md/frieren`);
          const length = await tab.evaluate(() => history.length);
          expect({ closed: [closed.address, closed.shows], length }).toEqual({
            closed: [N, "nothing"],
            length: before + 1,
          });
        } finally {
          await tab.close();
        }
      }, 60_000);

      // A preview tab's frame is sandboxed, so its opaque origin has no navigation
      // entries or events (https://html.spec.whatwg.org/multipage/nav-history-apis.html#navigation-has-entries-and-events-disabled).
      it.each([
        ["a press on its row", "press"],
        ["a script setting the fragment", "script"],
      ] as const)(
        "closes with one Back to the list inside a sandboxed frame after %s, and Back then leaves the page",
        async (_, how) => {
          const tab = await (browser as Browser).newPage({
            viewport: { width: 1280, height: 800 },
          });
          try {
            await tab.goto(`${origin}/index.html`);
            await tab.goto(`${origin}/framed/navigation`);
            await tab.locator("iframe").evaluate((f: HTMLIFrameElement) => {
              f.style.width = "1200px";
              f.style.height = "760px";
            });
            const frame = tab.frames()[1];
            if (frame === undefined) {
              throw new Error("no frame");
            }
            await wired(frame);
            const before = await frame.evaluate(() => history.length);
            if (how === "press") {
              await frame.locator('#md a.cp-list-row[href="#md/frieren"]').press("Enter");
            } else {
              await frame.evaluate(() => {
                location.hash = "#md/frieren";
              });
            }
            await at(frame, `${N}#md/frieren`);
            await closeDetail(frame);
            const closed = await leave(frame, `${N}#md/frieren`);
            const length = await frame.evaluate(() => history.length);
            expect({ closed: [closed.address, closed.shows], length }).toEqual({
              closed: [N, "nothing"],
              length: before + 1,
            });
            // The browser's Back: Chromium keeps a sandboxed frame's own
            // history.back() from moving the top-level page.
            await tab.goBack({ waitUntil: "commit", timeout: 5000 });
            expect(tab.url()).toBe(`${origin}/index.html`);
          } finally {
            await tab.close();
          }
        },
        60_000,
      );

      it("ends on the list on Back after a press on another row while one is open", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1280, height: 800 } });
        await tab.goto(`${origin}/index.html`);
        await tab.goto(`${origin}${N}`);
        await wired(tab);
        await press(tab, "#md/frieren");
        await at(tab, `${N}#md/frieren`);
        await press(tab, "#md/mushishi");
        await at(tab, `${N}#md/mushishi`);
        await tab.goBack();
        const back = await at(tab, N).catch(() => read(tab));
        await tab.close();
        expect(back).toEqual({
          address: N,
          shows: "nothing",
          current: [],
          focus: "#md/mushishi",
          app: undefined,
        });
      }, 60_000);

      it("closes onto the list after a deep link and a press on another row, and Back reopens the last", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1280, height: 800 } });
        await tab.goto(`${origin}/index.html`);
        await tab.goto(`${origin}${N}#md/frieren`);
        await wired(tab);
        await press(tab, "#md/mushishi");
        await at(tab, `${N}#md/mushishi`);
        await closeDetail(tab);
        const closed = await at(tab, `${N}#detail`).catch(() => read(tab));
        await tab.goBack();
        const back = await at(tab, `${N}#md/mushishi`).catch(() => read(tab));
        await tab.goBack();
        const left = await at(tab, "/index.html").catch(() => read(tab));
        await tab.close();
        expect({
          closed: [closed.address, closed.shows],
          back: back.shows,
          left: left.address,
        }).toEqual({
          closed: [`${N}#detail`, "nothing"],
          back: "Mushishi",
          left: "/index.html",
        });
      }, 60_000);

      it("closes a loaded entry onto the list, focusing its row, and keeps the app's key on it", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1280, height: 800 } });
        await tab.goto(`${origin}/index.html`);
        await tab.goto(`${origin}${N}#md/mushishi`);
        await wired(tab);
        await tab.evaluate(() => {
          history.replaceState({ ...(history.state as object), app: "loaded" }, "");
        });
        const loaded = await read(tab);
        const loadY = await tab.evaluate(() => scrollY);
        const tabbed = await tabFromStart(tab);
        await closeDetail(tab);
        const closed = await at(tab, `${N}#detail`).catch(() => read(tab));
        await tab.goBack();
        const back = await at(tab, `${N}#md/mushishi`).catch(() => read(tab));
        await tab.goBack();
        const left = await at(tab, "/index.html").catch(() => read(tab));
        await tab.goForward();
        const forward = await at(tab, `${N}#md/mushishi`).catch(() => read(tab));
        await tab.close();
        expect({
          loaded: [loaded.focus, loadY],
          tabbed: [tabbed.first, tabbed.y],
          closed: [closed.address, closed.shows, closed.focus],
          back: [back.address, back.shows, back.app],
          left: left.address,
          forward: [forward.address, forward.shows, forward.app],
        }).toEqual({
          loaded: ["BODY", 0],
          tabbed: [true, 0],
          closed: [`${N}#detail`, "nothing", "#md/mushishi"],
          back: [`${N}#md/mushishi`, "Mushishi", "loaded"],
          left: "/index.html",
          forward: [`${N}#md/mushishi`, "Mushishi", "loaded"],
        });
      }, 60_000);

      it("closes onto the list from a phone's load, focusing the row, and Back reopens it", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 390, height: 800 } });
        await tab.goto(`${origin}/index.html`);
        await tab.goto(`${origin}${N}#md/mushishi`);
        await wired(tab);
        const loaded = await at(tab, `${N}#md/mushishi`, "md-title").catch(() => read(tab));
        await closeDetail(tab);
        const closed = await at(tab, `${N}#detail`, "#md/mushishi").catch(() => read(tab));
        await tab.goBack();
        const back = await at(tab, `${N}#md/mushishi`, "md-title").catch(() => read(tab));
        await tab.goBack();
        const left = await at(tab, "/index.html").catch(() => read(tab));
        await tab.close();
        expect({
          loaded: [loaded.shows, loaded.focus],
          closed: [closed.shows, closed.focus],
          back: [back.shows, back.focus],
          left: left.address,
        }).toEqual({
          loaded: ["Mushishi", "md-title"],
          closed: ["nothing", "#md/mushishi"],
          back: ["Mushishi", "md-title"],
          left: "/index.html",
        });
      }, 60_000);

      it("closes onto the list after a wide load moves into the phone's sheet, focusing the row", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1280, height: 800 } });
        await tab.goto(`${origin}/index.html`);
        await tab.goto(`${origin}${N}#md/mushishi`);
        await wired(tab);
        await tab.setViewportSize({ width: 390, height: 800 });
        await tab.waitForFunction(
          () => document.querySelector<HTMLDialogElement>("#md + dialog")?.open === true,
        );
        const moved = await at(tab, `${N}#md/mushishi`, "md-title").catch(() => read(tab));
        await closeDetail(tab);
        const closed = await at(tab, `${N}#detail`, "#md/mushishi").catch(() => read(tab));
        await tab.goBack();
        const back = await at(tab, `${N}#md/mushishi`).catch(() => read(tab));
        await tab.close();
        expect({
          moved: [moved.shows, moved.focus],
          closed: [closed.shows, closed.focus],
          back: back.shows,
        }).toEqual({
          moved: ["Mushishi", "md-title"],
          closed: ["nothing", "#md/mushishi"],
          back: "Mushishi",
        });
      }, 60_000);

      it("ends on the page index's link target, its top in view, when the detail closes", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1280, height: 800 } });
        await tab.goto(`${origin}/index.html`);
        await tab.goto(`${origin}${N}`);
        await wired(tab);
        await press(tab, "#md/mushishi");
        await at(tab, `${N}#md/mushishi`);
        await tab.locator('nav.g-index a[href="#tabs"]').focus();
        await tab.keyboard.press("Enter");
        const after = await at(tab, `${N}#tabs`, "tabs").catch(() => read(tab));
        const top = await tab.evaluate(() => {
          const r = document.getElementById("tabs")?.getBoundingClientRect();
          return r !== undefined && r.top >= 0 && r.top < innerHeight;
        });
        await tab.close();
        expect({ shows: after.shows, focus: after.focus, top }).toEqual({
          shows: "nothing",
          focus: "tabs",
          top: true,
        });
      }, 60_000);

      /** Loads Mushishi docked, scrolls the page so the heading's bottom sits
       *  `bottom` px below the band the sticky bar's scroll padding keeps clear,
       *  and presses its open row there. */
      const pressShown = async (bottom: number, target?: string) => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1280, height: 800 } });
        await tab.goto(`${origin}/index.html`);
        await tab.goto(`${origin}${N}#md/mushishi`);
        await wired(tab);
        await at(tab, `${N}#md/mushishi`);
        if (target !== undefined) {
          await tab.locator('#md a.cp-list-row[href="#md/mushishi"]').evaluate((a, t) => {
            a.setAttribute("target", t);
          }, target);
        }
        const before = await tab.evaluate((b) => {
          const r = document.getElementById("md-title")?.getBoundingClientRect();
          scrollTo(
            0,
            (r?.bottom ?? 0) +
              scrollY -
              (Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) ||
                0) -
              b,
          );
          return { length: history.length, y: scrollY };
        }, bottom);
        await tab.waitForFunction((y) => Math.abs(scrollY - y) <= 1, before.y);
        const out = await tab.evaluate(() => {
          document
            .querySelector<HTMLElement>('#md a.cp-list-row[href="#md/mushishi"]')
            ?.focus({ preventScroll: true });
          const pad =
            Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
          return pad - (document.getElementById("md-title")?.getBoundingClientRect().top ?? 0);
        });
        await tab.keyboard.press("Enter");
        await tab.waitForFunction(() => document.activeElement?.id === "md-title");
        const after = await tab.evaluate(() => {
          const r = document.getElementById("md-title")?.getBoundingClientRect();
          const vh = document.documentElement.clientHeight;
          return {
            length: history.length,
            y: scrollY,
            seen:
              r !== undefined &&
              r.top >=
                (Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) ||
                  0) -
                  1 &&
              r.bottom <= vh + 1,
          };
        });
        const state = await read(tab);
        await tab.close();
        return { before, out, after, address: state.address, shows: state.shows };
      };

      it.each([
        ["no target", undefined],
        ["target=_self", "_self"],
      ] as const)(
        "keeps history and the page's scroll on a press on the open row, focusing its heading, %s",
        async (_, target) => {
          // 10px of the heading stays in view.
          const { before, after, address, shows } = await pressShown(10, target);
          expect({ length: after.length, y: after.y, address, shows }).toEqual({
            ...before,
            address: `${N}#md/mushishi`,
            shows: "Mushishi",
          });
        },
        60_000,
      );

      it("brings the heading into view on a press on the open row when none of it is in view", async () => {
        const { before, out, after, address, shows } = await pressShown(-200);
        expect({
          length: after.length,
          seen: after.seen,
          within: out > 0 && Math.abs(after.y - before.y) <= out + 1,
          address,
          shows,
        }).toEqual({
          length: before.length,
          seen: true,
          within: true,
          address: `${N}#md/mushishi`,
          shows: "Mushishi",
        });
      }, 60_000);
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

    // A title cell cuts its title to one line, so a mouse reads the whole title in its tip.
    it("gives each table title cell's title its full text as its tip", async () => {
      const titles: { text: string; tip: string | null }[] = [];
      for (const name of ["data", "media"]) {
        const tab = await (browser as Browser).newPage();
        await tab.goto(`${origin}/${name}.html`);
        await drawn(tab);
        titles.push(
          ...(await tab.evaluate(() =>
            [...document.querySelectorAll(".cp-title-cell > .cp-cell-stack > a")].map((a) => ({
              text: a.textContent.trim(),
              tip: a.getAttribute("data-cp-tip"),
            })),
          )),
        );
        await tab.close();
      }
      expect(titles.length).toBeGreaterThan(0);
      expect(titles.filter(({ text, tip }) => tip !== text)).toEqual([]);
    }, 60_000);

    it("shows a cut title's full text and its cut line's under a mouse and on keyboard focus at 390 wide", async () => {
      const title = "Mobile Suit Gundam SEED";
      const tab = await (browser as Browser).newPage({ viewport: { width: 390, height: 844 } });
      await tab.goto(`${origin}/data.html#table`);
      const row = tab.locator("#g-table tbody tr", { hasText: title });
      const link = row.locator(".cp-title-cell a");
      const meta = row.locator(".cp-title-cell .cp-meta");
      const shown = async () => {
        await tab.waitForFunction(
          () => document.querySelector(".cp-tooltip:popover-open") !== null,
        );
        return tab.evaluate(() => document.querySelector(".cp-tooltip")?.textContent);
      };
      const cut = await link.evaluate((a) => a.scrollWidth > a.clientWidth);
      await link.hover();
      const hovered = await shown();
      await tab.mouse.move(0, 0);
      await row.locator("input.cp-checkbox").focus();
      await tab.keyboard.press("Tab");
      const titleFocused = await link.evaluate((a) => a === document.activeElement);
      const focused = await shown();
      await tab.keyboard.press("Tab");
      const lineFocused = await meta.evaluate((m) => m === document.activeElement);
      const line = await shown();
      const lineText = await meta.evaluate((m) => m.textContent);
      await tab.close();
      expect({ cut, hovered, titleFocused, focused, lineFocused, line }).toEqual({
        cut: true,
        hovered: title,
        titleFocused: true,
        focused: title,
        lineFocused: true,
        line: lineText,
      });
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
        ["Blue", "Green", "Terracotta", "Teal", "Violet", "Pink"].map((words) => ({
          words,
          labelNamed: false,
        })),
      );
    }, 60_000);

    it("sets a value elsewhere on the forms page only from a host file or an administrator, never a secret", async () => {
      const tab = await (browser as Browser).newPage();
      await tab.goto(`${origin}/forms.html`);
      const lines = await tab.evaluate(() =>
        [...document.querySelectorAll(".cp-set-elsewhere")].map((line) => ({
          chip: line.querySelector(".cp-chip")?.textContent.trim(),
          state: line.querySelector(".cp-state") !== null,
        })),
      );
      await tab.close();
      expect(lines).toEqual(
        ["from config.yaml", "from config.yaml", "set by your administrator"].map((chip) => ({
          chip,
          state: false,
        })),
      );
    }, 60_000);

    // An empty `required` field matches :invalid at rest, and Firefox and WebKit
    // then expose it as an invalid entry before anything was typed (WCAG 2.2
    // 3.3.1), so the composer marks its fields aria-required and checks on send.
    it("reads no field of the messages composer as invalid before anything is typed", async () => {
      const tab = await (browser as Browser).newPage();
      await tab.goto(`${origin}/messages.html`);
      const fields = await tab.evaluate(() =>
        [...document.querySelectorAll<HTMLInputElement>("#msg-compose .cp-input")].map((field) => ({
          name: field.name,
          invalid: field.matches(":invalid") || field.getAttribute("aria-invalid") === "true",
          required: field.getAttribute("aria-required"),
          help: [...(field.closest(".cp-field")?.querySelectorAll(".cp-help") ?? [])].map((help) =>
            help.textContent.trim(),
          ),
        })),
      );
      await tab.close();
      expect(fields).toEqual(
        ["subject", "body"].map((name) => ({
          name,
          invalid: false,
          required: "true",
          help: ["Required."],
        })),
      );
    }, 60_000);

    it("hides each loading item of the messages page and the parts screen from a screen reader", async () => {
      const tab = await (browser as Browser).newPage();
      const items = (list: string) =>
        Promise.all([
          tab.locator(`${list} > li`).count(),
          tab.locator(list).getByRole("listitem").count(),
        ]);
      await tab.goto(`${origin}/messages.html`);
      const conversations = await items('#states ul[aria-label="Conversations"]');
      const messages = await items('#states ol[aria-label="Messages"]');
      await tab.goto(pathToFileURL(join(SYSTEM_DIR, "parts.html")).href);
      const parts = await items('ul[aria-label="Conversations"]');
      await tab.close();
      expect({ conversations, messages, parts }).toEqual({
        conversations: [6, 0],
        messages: [3, 0],
        parts: [4, 3],
      });
    }, 60_000);

    it("says a read receipt's loading once and lists who read it, then who has not, at a press", async () => {
      const tab = await (browser as Browser).newPage();
      const start = new Date("2026-01-01T00:00:00Z").getTime();
      await tab.clock.install({ time: start });
      await tab.goto(`${origin}/messages.html`);
      await tab.clock.pauseAt(start + 10_000);
      const button = tab.locator('#msg-thread button[data-part="read"][data-read="some"]').first();
      const panel = tab.locator(`#${(await button.getAttribute("popovertarget")) ?? ""}`);
      await button.scrollIntoViewIfNeeded();
      const name = await button.getAttribute("aria-label");
      await button.click();
      // The panel starts its load at its toggle event, a task after the press.
      // On the page's paused clock the skeleton shows 200 ms after that and the
      // names at 600 ms, so the loading read lands between them on any runner.
      await panel.locator('[data-cp-load="loading"]').waitFor({ state: "attached" });
      await tab.clock.runFor(300);
      await panel.locator(".cp-skeleton").first().waitFor({ state: "attached" });
      const loading = {
        items: await panel.getByRole("listitem").count(),
        said: await panel.ariaSnapshot(),
      };
      await tab.clock.runFor(400);
      await panel.locator(".cp-list-row time").first().waitFor();
      const loaded = {
        heading: await panel.locator("h2").textContent(),
        focused: await tab.evaluate(() => document.activeElement?.tagName),
        groups: await panel.locator(".cp-list-heading").allTextContents(),
        rows: await panel.locator(".cp-list-row").count(),
        times: await panel.locator(".cp-list-row time").count(),
      };
      await tab.close();
      expect(loading.items).toBe(0);
      expect(loading.said.split("Loading who read it…")).toHaveLength(2);
      expect(loaded).toEqual({
        heading: name,
        focused: "H2",
        groups: ["Read", "Not read yet"],
        rows: 4,
        times: 1,
      });
    }, 60_000);

    it("opens a read receipt's panel at a mouse's rest, leaving the caret in the composer", async () => {
      const tab = await (browser as Browser).newPage();
      await tab.goto(`${origin}/messages.html`);
      const button = tab.locator('#msg-thread button[data-part="read"][data-read="all"]').first();
      const panel = tab.locator(`#${(await button.getAttribute("popovertarget")) ?? ""}`);
      await tab.locator("#msg-compose textarea").first().focus();
      await button.scrollIntoViewIfNeeded();
      await button.hover();
      await panel.locator(".cp-list-row time").first().waitFor();
      const opened = {
        focused: await tab.evaluate(() => document.activeElement?.tagName),
        groups: await panel.locator(".cp-list-heading").allTextContents(),
        rows: await panel.locator(".cp-list-row").count(),
        mark: await button.locator('[data-part="mark"] > .cp-icon').getAttribute("data-cp-icon"),
      };
      await tab.close();
      expect(opened).toEqual({
        focused: "TEXTAREA",
        groups: ["Read"],
        rows: 4,
        mark: "check-check",
      });
    }, 60_000);

    it("runs the thread cards on the sample data: a follow, a replaced ballot, a choice's ballots, an older page and a comment", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/messages.html`);
      const rootRow = (card: string) => tab.locator(`#${card} ol`).first().locator("li").first();
      const cluster = (card: string) => rootRow(card).locator('[data-part="end"] > .cp-cluster');
      const comments = (card: string) =>
        tab.locator(`#${card} ol[aria-label^="Comments on"] > li:not(.cp-list-foot)`);
      const start = {
        roots: await tab.locator("#thread-roots-list > li h3").allTextContents(),
        link: await cluster("thread-roots").locator("a").getAttribute("href"),
        post: await cluster("thread-post").textContent(),
        events: await tab.locator("#thread-events-list .cp-state").count(),
        replaced: await comments("thread-post").locator('time[data-part="replaced"]').count(),
        cast: await tab.locator("#thread-poll form button[type='submit']").textContent(),
        won: await tab.locator('#thread-closed tr[data-tone="success"] th').allTextContents(),
        tied: await tab.locator('#thread-closed tr[data-tone="warning"]').count(),
      };

      await cluster("thread-roots").getByRole("button", { name: "Follow Feed scroll" }).click();
      await cluster("thread-roots").locator('[data-part="following"]').waitFor();
      const followed = {
        roots: await cluster("thread-roots").textContent(),
        post: await cluster("thread-post").textContent(),
        focused: await tab.evaluate(() => document.activeElement?.textContent),
      };

      await tab.locator("#thread-poll fieldset label", { hasText: "Oldest first" }).click();
      await tab.locator("#thread-poll form button[type='submit']").click();
      await tab
        .locator("#thread-poll li[data-choice] .cp-list-row[data-own] .cp-chip", {
          hasText: "Oldest first",
        })
        .waitFor();
      // The button's words roll back from Casting…, both lines in it until
      // the roll ends.
      await tab.waitForFunction(
        () =>
          document.querySelector("#thread-poll form button[type='submit']")?.textContent ===
          "Replace your ballot",
      );
      const cast = {
        tally: await rootRow("thread-poll").locator("tbody td").allTextContents(),
        chips: await tab.locator("#thread-poll [data-thread-chips] button").allTextContents(),
        button: await tab.locator("#thread-poll form button[type='submit']").textContent(),
      };
      await tab
        .locator("#thread-poll [data-thread-chips] button", { hasText: "Oldest first" })
        .click();
      const oldest = await comments("thread-poll").locator(".cp-chip").allTextContents();
      await tab.locator("#thread-poll [data-thread-chips] button", { hasText: "All" }).click();
      const all = await comments("thread-poll").count();

      const before = await comments("thread-post").count();
      await tab.locator("#thread-post li.cp-list-foot button").click();
      await tab.locator("#thread-post li.cp-list-foot").waitFor({ state: "detached" });
      const older = await comments("thread-post").count();

      await tab.locator("[data-thread-fail]").click();
      await tab.locator("#thread-task textarea").fill("Kept when the send fails.");
      await tab.locator("#thread-task form button[type='submit']").click();
      await tab.locator("#thread-task [data-thread-notice]:not([hidden])").waitFor();
      const failed = {
        notice: await tab.locator("#thread-task [data-thread-notice]").textContent(),
        text: await tab.locator("#thread-task textarea").inputValue(),
        count: await cluster("thread-task").textContent(),
      };
      await tab.locator("#thread-task form button[type='submit']").click();
      await tab.locator("#thread-task [data-thread-notice]").waitFor({ state: "hidden" });
      await comments("thread-task").first().locator("[data-own]").waitFor();
      const sent = {
        first: await comments("thread-task").first().locator(".cp-prose").textContent(),
        text: await tab.locator("#thread-task textarea").inputValue(),
        view: await cluster("thread-task").textContent(),
        roots: await tab
          .locator("#thread-roots-list > li")
          .nth(2)
          .locator(".cp-cluster")
          .textContent(),
      };
      await tab.close();
      expect(start).toEqual({
        roots: [
          "Feed scroll",
          "Which way do a root's comments run?",
          "Move the scroll keeping into the library",
        ],
        link: "#thread-post",
        post: "5 commentsFollow Feed scroll",
        events: 13,
        replaced: 1,
        cast: "Replace your ballot",
        won: ["Above the comments Won"],
        tied: 2,
      });
      expect(followed).toEqual({
        roots: "5 commentsFollowing",
        post: "5 commentsFollowing",
        focused: "Following",
      });
      expect(cast).toEqual({
        tally: ["2", "2", "0"],
        chips: ["All 4", "Newest first 2", "Oldest first 2", "Either way 0"],
        button: "Replace your ballot",
      });
      expect(oldest).toEqual(["Oldest first", "Oldest first"]);
      expect(all).toBe(5);
      expect([before, older]).toEqual([3, 5]);
      expect(failed).toEqual({
        notice: "The server did not answer, so your comment is kept.",
        text: "Kept when the send fails.",
        count: "2 commentsFollowing",
      });
      expect(sent).toEqual({
        first: "Kept when the send fails.",
        text: "",
        view: "3 commentsFollowing",
        roots: "3 commentsFollowing",
      });
    }, 60_000);

    it("finds each required field that shows no Required mark", async () => {
      const tab = await (browser as Browser).newPage();
      await tab.setContent(`<!doctype html>
        <div class="cp-field"><label for="a">A</label><input id="a" aria-required="true"><span class="cp-help">Required.</span></div>
        <div class="cp-field"><label for="b">B <span class="cp-required">(Required)</span></label><input id="b" aria-required="true"><span class="cp-help">From the provider.</span></div>
        <div class="cp-field"><label for="c">C</label><input id="c" aria-required="true"><span class="cp-help">From the provider.</span></div>
        <div class="cp-field"><label for="d">D</label><input id="d" aria-required="true"><span class="cp-help" hidden>Required.</span></div>
        <div class="cp-field"><label for="e">E</label><input id="e" aria-required="true"><span class="cp-help" style="position:absolute;width:1px;height:1px;overflow:hidden">Required.</span></div>
        <label for="f">F</label><input id="f" aria-required="true">
        <div class="cp-field" hidden><label for="g">G</label><input id="g" aria-required="true"><span class="cp-help">Required.</span></div>
        <div class="cp-field"><label for="h">H</label><input id="h" aria-required="false"></div>
        <div class="cp-field"><label for="i">I <span class="cp-required cp-visually-hidden">(Required)</span></label><input id="i" aria-required="true"><span class="cp-help">From the provider.</span></div>
        <div class="cp-field"><label for="j">J</label><input id="j" aria-required="true"><span class="cp-help" style="visibility:hidden">Required.</span></div>
        <div class="cp-field"><label for="k">K</label><input id="k" aria-required="true"><span class="cp-help" style="opacity:0">Required.</span></div>
        <div class="cp-field"><label for="l">L</label><input id="l" aria-required="true"><span class="cp-help" style="position:absolute;left:-9999px">Required.</span></div>
        <div class="cp-field"><label for="n">N</label><input id="n" aria-required="true"><span class="cp-help">Not Required.</span></div>
        <div class="cp-field"><label class="cp-label" for="p">P <span>(Required)</span></label><input id="p" aria-required="true"></div>
        <div class="cp-field"><label for="q">Q</label><input id="q" aria-required="true"><span class="cp-help" style="display:block;content-visibility:hidden">Required.</span></div>
        <div class="cp-field"><label for="r">R <span class="cp-required" style="opacity:0">(Required)</span></label><input id="r" aria-required="true"></div>
        <div class="cp-field"><label for="s">S <span class="cp-required">(Optional)</span></label><input id="s" aria-required="true"></div>
        <div style="overflow:auto;block-size:3em"><div style="block-size:10em"></div><div class="cp-field"><label for="t">T</label><input id="t" aria-required="true"><span class="cp-help">Required.</span></div></div>
        <div style="overflow:hidden"><div class="cp-field"><label for="u">U</label><input id="u" aria-required="true"><span class="cp-help">Required.</span></div></div>
        <div class="cp-field"><label for="v">V</label><input id="v" aria-required="true"><span class="cp-help" style="display:block;contain:paint;height:0">Required.</span></div>
        <div class="cp-field"><label class="cp-label" for="w">W (Required)</label><input id="w" aria-required="true"></div>
        <div class="cp-field"><label for="x">X</label><input id="x" aria-required="true"><span class="cp-help">Required<span>.</span></span></div>
        <div class="cp-field"><label for="y">Y <span class="cp-visually-hidden"><span class="cp-required">(Required)</span></span></label><input id="y" aria-required="true"></div>
        <div class="cp-field"><label for="z" style="display:block;width:9ch;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Name <span class="cp-required">(Required)</span></label><input id="z" aria-required="true"></div>
        <dialog><div class="cp-field"><label for="dialog">Dialog</label><input id="dialog" aria-required="true"><span class="cp-help" style="opacity:0">Required.</span></div></dialog>
        <details><summary>More</summary><div class="cp-field"><label for="details">Details</label><input id="details" aria-required="true"><span class="cp-help" style="opacity:0">Required.</span></div></details>
        <div hidden><div class="cp-field"><label for="hidden">Hidden <span class="cp-visually-hidden"><span class="cp-required">(Required)</span></span></label><input id="hidden" aria-required="true"><span class="cp-help">From the provider.</span></div></div>
        <dialog><div class="cp-field"><label for="in-dialog">In a dialog</label><input id="in-dialog" aria-required="true"><span class="cp-help">Required.</span></div></dialog>
        <details><summary>More</summary><div class="cp-field"><label for="in-details">In details</label><input id="in-details" aria-required="true"><span class="cp-help">Required.</span></div></details>
        <details name="g"><summary>One</summary><div class="cp-field"><label for="in-one">One</label><input id="in-one" aria-required="true"><span class="cp-help">Required.</span></div></details>
        <details name="g"><summary>Two</summary><div class="cp-field"><label for="in-two">Two</label><input id="in-two" aria-required="true"><span class="cp-help">Required.</span></div></details>
        <dialog><details><summary>More</summary><div class="cp-field"><label for="in-both">In both</label><input id="in-both" aria-required="true"><span class="cp-help">Required.</span></div></details></dialog>
        <div popover><div class="cp-field"><label for="in-popover">In a popover</label><input id="in-popover" aria-required="true"><span class="cp-help">Required.</span></div></div>
        <div popover><div class="cp-field"><label for="popover">Popover</label><input id="popover" aria-required="true"><span class="cp-help" style="opacity:0">Required.</span></div></div>`);
      const missing = await tab.evaluate(requiredWithoutMark);
      await tab.close();
      expect(missing).toEqual([..."cdefijklnpqrsvwyz", "dialog", "details", "hidden", "popover"]);
    }, 60_000);

    it.each([...pageNames, ...templateNames])(
      "shows Required on every required field of %s",
      async (page) => {
        const tab = await (browser as Browser).newPage();
        await tab.goto(`${origin}/${page}.html`);
        const missing = await tab.evaluate(requiredWithoutMark);
        await tab.close();
        expect(missing).toEqual([]);
      },
      60_000,
    );

    it("finds a sending form by an image submitter or a control outside it", async () => {
      const tab = await (browser as Browser).newPage();
      await tab.setContent(`<!doctype html>
        <form id="image" method="dialog"><input name="key"><input type="image" formmethod="get" alt="Go"></form>
        <form id="outside" method="get"></form><input type="password" name="pass" form="outside">
        <form id="key" method="dialog"></form><input id="su-key" name="key" form="key">
        <form id="moved" method="dialog"><input name="token" form="away"></form><form id="away" method="post"></form>
        <form id="safe" method="dialog"><input name="key"><button formmethod="dialog">Go</button></form>`);
      const found = await tab.evaluate(
        sendingForms,
        "[name]:not(button, [type='submit'], [type='image'])",
      );
      await tab.close();
      expect({
        sending: found.sending.map((form) => /id="(\w+)"/.exec(form)?.[1]),
        keyHeld: found.keyHeld,
      }).toEqual({ sending: ["image", "outside", "away"], keyHeld: true });
    }, 60_000);

    // A static example has no script to catch Enter before it attaches, or none at all, so a
    // form or submit button of the GET or POST method sends what was typed to the page serving
    // it. The account and setup pages' every form is held to it, since a setup step's API key is
    // a plain text field, and elsewhere a form with a credential field. A template is the app's
    // own form to point at its server, so none is held to it.
    it.each([
      ...[...pageNames, ...frameNames].map((page) => `${page}.html`),
      ...SYSTEM_SCREENS.map((file) => `docs/system/${file}`),
    ])(
      "keeps every credential form of %s off the network with no script",
      async (page) => {
        const context = await (browser as Browser).newContext({ javaScriptEnabled: false });
        const tab = await context.newPage();
        await tab.goto(
          page.startsWith("docs/system/")
            ? pathToFileURL(join(SYSTEM_DIR, page.slice("docs/system/".length))).href
            : `${origin}/${page}`,
        );
        const held =
          page === "account.html" || page === "setup.html"
            ? "[name]:not(button, [type='submit'], [type='image'])"
            : "[type='password'], [autocomplete~='username'], [autocomplete~='one-time-code']";
        const found = await tab.evaluate(sendingForms, held);
        await context.close();
        expect(found.sending).toEqual([]);
        if (page === "setup.html") {
          expect(found.keyHeld).toBe(true);
        }
      },
      60_000,
    );

    it("names the provider on each access settings card whose state has one, and plain HTTP draws only its refusal", async () => {
      const tab = await (browser as Browser).newPage();
      await tab.goto(`${origin}/account.html`);
      await drawn(tab);
      // As a screen reader says it: the small "i" in the legend is none of the name.
      const legend = (card: string) =>
        tab
          .locator(`[data-access-settings-demo='${card}'] fieldset`)
          .first()
          .evaluate((set) => set.ariaLabel ?? set.querySelector("legend")?.textContent);
      const said = {
        owner: await legend("owner"),
        blocked: await legend("blocked"),
        admin: await legend("admin"),
      };
      const plain = await tab
        .locator("[data-access-settings-demo='plain'] .cp-empty p")
        .first()
        .textContent();
      await tab.close();
      expect(plain).toBe("This app needs HTTPS.");
      expect(said).toEqual({
        owner: "How people sign in with Authelia",
        blocked: "How people sign in with single sign-on",
        admin: "How people sign in with Authelia",
      });
    }, 60_000);

    it.each(SYSTEM_SCREENS)(
      "shows Required on every required field of the reference screen %s",
      async (file) => {
        const tab = await (browser as Browser).newPage();
        await tab.goto(pathToFileURL(join(SYSTEM_DIR, file)).href);
        const missing = await tab.evaluate(requiredWithoutMark);
        await tab.close();
        expect(missing).toEqual([]);
      },
      60_000,
    );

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

    // WCAG 4.1.3: a result count that follows a choice is a status message, so it reaches a
    // screen reader without focus moving to the button that shows it.
    it("says a staged filter sheet's result count as each choice changes it", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/overlays.html`);
      await tab.click("[commandfor='d-filters'][command='show-modal']");
      const said = async (choice: string, want: string): Promise<string | undefined> => {
        await tab.check(`#d-filters input[value='${choice}']`);
        return heardIn(tab, "#d-filters [data-cp-politeness='polite']", want);
      };
      // The gallery's counts: 268 on the best and 33 not, of which films are a fifth.
      const heard = [await said("best", "301 results"), await said("film", "60 results")];
      await tab.close();
      expect(heard).toEqual(["301 results", "60 results"]);
    }, 60_000);

    it("says the jump field's count once typing stops, one entry in the singular", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/navigation.html`);
      const said = async (text: string, want: string): Promise<string | undefined> => {
        await tab.fill("#jump-in", "");
        await tab.locator("#jump-in").pressSequentially(text);
        // The page's own region: each dialog has its pair, the shortcut list's too.
        return heardIn(tab, "[data-cp-politeness='polite']:not(dialog *)", want);
      };
      // The card's three entries: Frieren alone holds "fri", Mushishi and the Heron hold "m".
      const heard = [await said("fri", "1 entry"), await said("m", "2 entries")];
      await tab.close();
      expect(heard).toEqual(["1 entry", "2 entries"]);
    }, 60_000);

    it("runs the overlays page's shortcuts from one map, with the list, the rows and the switch", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/overlays.html`);
      await tab.waitForFunction(() => document.querySelector("[data-build]") !== null);
      const card = tab.locator("#keys-sec .card").first();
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
          "Task, Hand on the task",
        ],
        row: "Mushishi",
        boxes: [false, true, false],
        off: ["Anywhere, Command palette"],
        still: "body",
        palette: true,
      });
    }, 60_000);

    it("keeps the overlays page's unavailable Hand on from a click, its keys and its shortcut, and says why", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/overlays.html`);
      await tab.waitForFunction(() => document.querySelector("[data-build]") !== null);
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
      const card = tab.locator(".card", { hasText: "Cannot use now" });
      const hand = card.getByRole("button", { name: "Hand on" });
      const focused = () => tab.evaluate(() => document.activeElement?.textContent ?? "");
      const blur = () =>
        tab.evaluate(() => {
          (document.activeElement as HTMLElement).blur();
        });
      const why = await hand.evaluate((b) => [
        b.getAttribute("aria-disabled"),
        document.getElementById(b.getAttribute("aria-describedby") ?? "")?.textContent,
      ]);
      await hand.click({ force: true });
      await hand.focus();
      await tab.keyboard.press("Enter");
      await tab.keyboard.press("Space");
      await blur();
      await tab.keyboard.press("h");
      const shortcut = await focused();
      await card.getByRole("button", { name: "Delete the task" }).focus();
      const tip = await tab.locator(".cp-tooltip:popover-open").textContent();
      await tab.waitForTimeout(300);
      const before = await tab.evaluate(() => [...(window as unknown as { said: string[] }).said]);
      await card.getByRole("switch", { name: "You own the task" }).click();
      await hand.click();
      await tab.waitForTimeout(300);
      await blur();
      await tab.keyboard.press("h");
      await tab.waitForTimeout(300);
      const after = await tab.evaluate(() => (window as unknown as { said: string[] }).said);
      const owned = await hand.evaluate((b) => [
        b.hasAttribute("aria-disabled"),
        b.hasAttribute("aria-describedby"),
      ]);
      await tab.close();
      expect({ why, shortcut, tip, before, after, owned }).toEqual({
        why: ["true", "Only the task's owner hands it on."],
        shortcut: "Hand on",
        tip: "Sign in again to delete the task",
        before: [],
        after: ["Handed on to Sam", "Handed on to Sam"],
        owned: [false, false],
      });
    }, 60_000);

    it("flips the header card's mark on five presses and turns its cog one tooth", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/navigation.html`);
      const header = tab.locator(".card", { hasText: "Skip to Next status" }).first();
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
      // The gate's one status node stays through replays; its words change.
      await tab.evaluate(() => {
        const status = document.querySelector("#progress .cp-gate [role='status']") as Element;
        const texts: string[] = [];
        // window.status is the browser's own string, so the node goes by another name.
        Object.assign(window, { gate: status, texts });
        new MutationObserver(() => texts.push(status.textContent)).observe(status, {
          childList: true,
          characterData: true,
          subtree: true,
        });
      });
      const status = () =>
        tab.evaluate(() => {
          const w = window as unknown as { gate: Element; texts: string[] };
          return {
            same: document.querySelector("#progress .cp-gate [role='status']") === w.gate,
            texts: w.texts.filter((t, i, all) => t !== all[i - 1]),
          };
        });
      const said = { same: true, texts: ["", "Connecting to Sonarr…"] };
      await tab.locator("#progress [data-full]").click();
      await expect.poll(async () => (await moving())[1]?.[0]).toBeGreaterThan(0);
      await tab.keyboard.press("Escape");
      await expect.poll(status, { timeout: 5_000 }).toEqual(said);
      for (const button of await tab.locator("#progress [data-replay]").all()) {
        await button.click();
      }
      await expect.poll(async () => (await moving()).flat().every((n) => n > 0)).toBe(true);
      const replayed = await moving();
      await expect
        .poll(status, { timeout: 5_000 })
        .toEqual({ same: true, texts: [...said.texts, ...said.texts] });
      await tab.close();

      expect(rested).toEqual([[0, 0, 0], [0]]);
      expect(replayed.map((card) => card.length)).toEqual([3, 1]);
    }, 60_000);

    // The page promises the gate's status line at 1.5 seconds; on the page's
    // own clock, paused, a later line fails here however fast the runner is.
    it("speaks the feedback gate's status line at 1.5 seconds, counted from its last replay", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      const start = new Date("2026-01-01T00:00:00Z").getTime();
      await tab.clock.install({ time: start });
      await tab.goto(`${origin}/feedback.html`);
      await tab.clock.pauseAt(start + 10_000);
      const gate = tab.locator("#progress .card:has(.cp-gate)");
      await gate.locator("[role='status']").evaluate((node) => {
        Object.assign(window, { gate: node });
      });
      const line = () =>
        tab.evaluate(() => {
          const node = document.querySelector("#progress .cp-gate [role='status']");
          return {
            same: node === (window as unknown as { gate: Element }).gate,
            words: node?.textContent ?? null,
          };
        });
      const said = { same: true, words: "Connecting to Sonarr…" };
      const quiet = { same: true, words: "" };
      const replay = gate.locator("[data-replay]");
      const seen = [await line()];
      await replay.click();
      seen.push(await line());
      await tab.clock.runFor(1_499);
      seen.push(await line());
      await tab.clock.runFor(1);
      seen.push(await line());
      // A replay while the line is pending starts its 1.5 seconds again.
      await replay.click();
      await tab.clock.runFor(1_000);
      await replay.click();
      await tab.clock.runFor(1_499);
      seen.push(await line());
      await tab.clock.runFor(1);
      seen.push(await line());
      await tab.close();
      expect(seen).toEqual([said, quiet, quiet, said, quiet, said]);
    }, 60_000);

    it("stops the scripted demos on the Reduced motion switch, and plays them reduced after", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/feedback.html`);
      const scripted = (): Promise<number> =>
        tab.evaluate(
          () =>
            document
              .getAnimations()
              .filter(
                (a) =>
                  !(a instanceof CSSAnimation || a instanceof CSSTransition) &&
                  a.playState === "running",
              ).length,
        );
      await tab.locator("#progress [data-replay]").first().click();
      await expect.poll(scripted).toBeGreaterThan(0);
      await tab.locator('.controls [name="motion"]').check();
      const stopped = await scripted();
      for (const button of await tab.locator("#progress [data-replay]").all()) {
        await button.click();
      }
      const replayed = await scripted();
      const pulses = await tab.evaluate(() =>
        [...document.querySelectorAll("#progress .cp-loader[data-random]")].map(
          (l) => getComputedStyle(l).animationName,
        ),
      );
      await tab.goto(`${origin}/navigation.html`);
      await tab.locator('.controls [name="motion"]').check();
      const wordmark = tab
        .locator(".card", { hasText: "Skip to Next status" })
        .first()
        .locator(".cp-wordmark");
      await wordmark.evaluate((w) => {
        for (let i = 0; i < 5; i++) {
          (w as HTMLElement).click();
        }
      });
      const stars = await tab.evaluate(() => document.querySelectorAll(".cp-sparkle").length);
      const flipped = await scripted();
      await tab.close();
      expect({ stopped, replayed, pulses, stars, flipped }).toEqual({
        stopped: 0,
        replayed: 0,
        pulses: ["cp-busy-pulse", "cp-busy-pulse", "cp-busy-pulse"],
        stars: 0,
        flipped: 0,
      });
    }, 60_000);

    it.each(pageNames)(
      "runs the library's press on %s, a held header link marked",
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
        const pressed = await link.getAttribute("data-cp-pressed");
        await tab.close();
        expect(pressed).toBe("");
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
      // The dialog's close event, which takes the class off, is a task queued after Escape's.
      await expect
        .poll(() => screen.evaluate((s) => s.classList.contains("is-full")), { timeout: 5_000 })
        .toBe(false);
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

    it("runs the settings page's form on the library's settings, guard, errors and confirm", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/settings.html`);
      const form = tab.locator("#st-form");
      const bar = form.locator(".cp-savebar");
      // By its type: its name changes to Saving… and Saved.
      const save = bar.locator('button[type="submit"]');
      const dots = () =>
        tab
          .locator(".cp-settings-nav a")
          .evaluateAll((links: HTMLAnchorElement[]) =>
            links.filter((a) => a.querySelector(".cp-dot") !== null).map((a) => a.hash),
          );
      await tab.locator("#st-night").click();
      await expect.poll(dots).toEqual(["#st-checks"]);
      const counted = await bar.locator('[data-part="count"]').innerText();
      // An empty name, the one error, stops the save at its field.
      await tab.locator("#st-session").fill("");
      await save.click();
      const summary = tab.locator("#st-summary");
      await expect.poll(() => tab.locator("#st-session").getAttribute("aria-invalid")).toBe("true");
      const stopped = {
        focused: await tab.evaluate(() => document.activeElement?.id),
        said: await tab.getByText("Enter how many days a session lasts.").count(),
        summary: await summary.isHidden(),
        busy: await save.getAttribute("data-async-status"),
      };
      await tab.locator("#st-session").fill("30");
      await save.click();
      // The made-up save takes 900 ms, then Saved holds before the bar recounts.
      await expect
        .poll(() => save.getAttribute("data-async-status"), { timeout: 10_000 })
        .toBe("success");
      await expect.poll(() => bar.isHidden(), { timeout: 10_000 }).toBe(true);
      const saved = { summary: await summary.isHidden(), dots: await dots() };
      // A save elsewhere with a change waiting asks first; with none, loads at once.
      await tab.locator("#st-n3").click();
      await tab.getByRole("button", { name: "Simulate a change elsewhere" }).click();
      const notice = tab.locator("#st-elsewhere");
      await notice.waitFor();
      await notice.getByRole("button", { name: "Load the latest and keep my changes" }).click();
      const kept = {
        notice: await notice.isHidden(),
        n3: await tab.locator("#st-n3").isChecked(),
        interval: await tab.locator("#st-interval").inputValue(),
        // The toast itself: the announcer also says its words, a moment later.
        toast: await tab.locator(".cp-toast", { hasText: "Loaded the latest" }).count(),
      };
      await tab.close();
      expect({ counted, stopped, saved, kept }).toEqual({
        counted: "1 unsaved change",
        stopped: { focused: "st-session", said: 1, summary: true, busy: null },
        saved: { summary: true, dots: [] },
        kept: { notice: true, n3: true, interval: "6 hours", toast: 1 },
      });
    }, 60_000);

    describe("the settings page's form, as an app copies it", () => {
      const open = async (options: Parameters<Browser["newPage"]>[0] = {}) => {
        const tab = await (browser as Browser).newPage({
          viewport: { width: 1440, height: 900 },
          ...options,
        });
        await tab.goto(`${origin}/settings.html`);
        const bar = tab.locator("#st-form .cp-savebar");
        return {
          tab,
          bar,
          save: bar.locator('button[type="submit"]'),
          session: tab.locator("#st-session"),
          count: () => tab.evaluate(() => document.querySelectorAll("#st-form .cp-dot").length),
        };
      };
      const invalid = (tab: Page) =>
        tab.evaluate(() => {
          const session = document.getElementById("st-session");
          return {
            invalid: session?.getAttribute("aria-invalid") ?? null,
            error: document.getElementById("st-session-error")?.hidden ?? true,
          };
        });

      it("marks Session length required and clears its error once valid, on blur, input or Discard", async () => {
        const { tab, save, session, bar } = await open();
        const marks = await session.evaluate((el) => ({
          required: el.getAttribute("aria-required"),
          help: el.parentElement?.querySelector(".cp-help")?.textContent,
        }));
        await session.fill("");
        await save.click();
        const stopped = await invalid(tab);
        await session.fill("30");
        const typed = await invalid(tab);
        await session.fill("");
        await tab.locator("#st-night").focus();
        const left = await invalid(tab);
        await bar.getByRole("button", { name: "Discard" }).click();
        await expect.poll(() => invalid(tab)).toEqual({ invalid: null, error: true });
        const discarded = { value: await session.inputValue(), bar: await bar.isHidden() };
        await tab.close();
        expect({ marks, stopped, typed, left, discarded }).toEqual({
          marks: { required: "true", help: "Required." },
          stopped: { invalid: "true", error: false },
          typed: { invalid: null, error: true },
          left: { invalid: "true", error: false },
          discarded: { value: "30", bar: true },
        });
      }, 60_000);

      it("refuses a save over another device's newer copy, keeps the edit, and saves after loading the latest", async () => {
        const { tab, save, session, bar } = await open();
        await tab.locator("#st-n3").click();
        await session.fill("");
        await tab.getByRole("button", { name: "Simulate a change elsewhere" }).click();
        const notice = tab.locator("#st-elsewhere");
        await notice.waitFor();
        await save.click();
        const summary = tab.locator("#st-summary");
        await summary.waitFor();
        const refused = {
          said: await summary.innerText(),
          focused: await tab.evaluate(() => document.activeElement?.id),
          state: await save.getAttribute("data-async-status"),
        };
        await summary.getByRole("link", { name: "Security: Session length" }).click();
        const linked = await tab.evaluate(() => document.activeElement?.id);
        await session.fill("30");
        // By keyboard, so focus was on the button the notice hides.
        await notice.getByRole("button", { name: "Load the latest and keep my changes" }).focus();
        await tab.keyboard.press("Enter");
        await expect.poll(() => notice.isHidden()).toBe(true);
        const loaded = {
          focused: await tab.evaluate(() => document.activeElement?.id),
          interval: await tab.locator("#st-interval").inputValue(),
          n3: await tab.locator("#st-n3").isChecked(),
          summary: await summary.isHidden(),
        };
        await save.click();
        await expect.poll(() => bar.isHidden(), { timeout: 10_000 }).toBe(true);
        const saved = await tab.evaluate(() => ({
          n3: document.querySelector<HTMLInputElement>("#st-n3")?.defaultChecked,
          interval: document.querySelector<HTMLSelectElement>("#st-interval")?.value,
        }));
        await tab.close();
        expect({ refused, linked, loaded, saved }).toEqual({
          refused: {
            said: expect.stringMatching(
              /^2 errors to fix before this saves\n[\s\S]*another device[\s\S]*Security: Session length/,
            ) as unknown,
            focused: "st-summary",
            state: null,
          },
          linked: "st-session",
          loaded: { focused: "st-n3", interval: "6 hours", n3: true, summary: true },
          saved: { n3: true, interval: "6 hours" },
        });
      }, 60_000);

      it("refuses a save that started before another device saved, the change still waiting", async () => {
        const { tab, save, bar } = await open();
        await tab.locator("#st-n3").click();
        await save.click();
        await tab.getByRole("button", { name: "Simulate a change elsewhere" }).click();
        const summary = tab.locator("#st-summary");
        await summary.waitFor({ timeout: 10_000 });
        const after = {
          said: await summary.innerText(),
          bar: await bar.isHidden(),
          saved: await tab.evaluate(
            () => document.querySelector<HTMLInputElement>("#st-n3")?.defaultChecked,
          ),
        };
        await tab.close();
        expect(after).toEqual({
          said: expect.stringContaining("changed on another device") as unknown,
          bar: false,
          saved: false,
        });
      }, 60_000);

      it("loads another device's save at once with nothing waiting", async () => {
        const { tab, bar } = await open();
        await tab.getByRole("button", { name: "Simulate a change elsewhere" }).click();
        await tab.locator(".cp-toast", { hasText: "Loaded the latest" }).waitFor();
        const state = {
          notice: await tab.locator("#st-elsewhere").isHidden(),
          interval: await tab.locator("#st-interval").inputValue(),
          bar: await bar.isHidden(),
        };
        await tab.close();
        expect(state).toEqual({ notice: true, interval: "6 hours", bar: true });
      }, 60_000);

      it("keeps an appearance choice made during a save applied and saved, and only the other edit waiting", async () => {
        const { tab, save, bar } = await open();
        await tab.locator("#st-n3").click();
        await save.click();
        await tab.locator("#st-appearance label", { hasText: "Violet" }).click();
        await tab.locator("#st-n2").click();
        await expect
          .poll(() => save.getAttribute("data-async-status"), { timeout: 10_000 })
          .toBe("success");
        await expect
          .poll(() => bar.locator('[data-part="count"]').innerText(), { timeout: 10_000 })
          .toBe("1 unsaved change");
        const violet = await tab.evaluate(() => {
          const r = document.querySelector<HTMLInputElement>('[name="g-accent"][value="300"]');
          return { checked: r?.checked, saved: r?.defaultChecked };
        });
        await bar.getByRole("button", { name: "Discard" }).click();
        // Saved holds a moment before the bar leaves.
        await expect.poll(() => bar.isHidden(), { timeout: 10_000 }).toBe(true);
        const after = await tab.evaluate(() => ({
          violet: document.querySelector<HTMLInputElement>('[name="g-accent"][value="300"]')
            ?.checked,
          hue: document.documentElement.style.getPropertyValue("--cp-accent-h"),
          n2: document.querySelector<HTMLInputElement>("#st-n2")?.checked,
          n3: document.querySelector<HTMLInputElement>("#st-n3")?.checked,
        }));
        await tab.close();
        expect({ violet, after }).toEqual({
          violet: { checked: true, saved: true },
          after: { violet: true, hue: "300", n2: true, n3: true },
        });
      }, 60_000);

      it("shows Minimum seeders' value again after Discard, from the first and a newly saved value", async () => {
        const { tab, save, bar } = await open();
        const seed = tab.locator("#st-seed");
        const shown = () =>
          tab.evaluate(() => ({
            value: document.querySelector<HTMLInputElement>("#st-seed")?.value,
            output: document.querySelector("#st-seed-out")?.textContent,
            tip: document.querySelector("#st-seed")?.parentElement?.querySelector(".cp-range-tip")
              ?.textContent,
          }));
        await seed.fill("20");
        await bar.getByRole("button", { name: "Discard" }).click();
        await expect.poll(shown).toEqual({ value: "5", output: "5", tip: "5" });
        await seed.fill("20");
        await save.click();
        await expect.poll(() => bar.isHidden(), { timeout: 10_000 }).toBe(true);
        await seed.fill("30");
        await bar.getByRole("button", { name: "Discard" }).click();
        await expect.poll(shown).toEqual({ value: "20", output: "20", tip: "20" });
        await tab.close();
      }, 60_000);

      it("plays Save's busy and done words and icons, under full and reduced motion", async () => {
        for (const reducedMotion of ["no-preference", "reduce"] as const) {
          const { tab, save, bar } = await open({ reducedMotion });
          await tab.locator("#st-n3").click();
          const look = () =>
            save.evaluate((b) => ({
              words: b.querySelector(".cp-roll")?.textContent.trim(),
              busy: b.querySelector<HTMLElement>('[data-part="busy"]')?.checkVisibility(),
              done: b.querySelector<HTMLElement>('[data-part="done"]')?.checkVisibility(),
            }));
          await save.click();
          await expect
            .poll(look, { timeout: 5_000 })
            .toEqual({ words: "Saving…", busy: true, done: false });
          await expect
            .poll(look, { timeout: 10_000 })
            .toEqual({ words: "Saved", busy: false, done: true });
          await expect.poll(() => bar.isHidden(), { timeout: 10_000 }).toBe(true);
          await tab.close();
        }
      }, 60_000);

      it("asks before a header link leaves with a change, staying on Keep editing and going on Discard", async () => {
        const { tab } = await open();
        await tab.locator("#st-n3").click();
        const unload = () =>
          tab.evaluate(() => {
            const e = new Event("beforeunload", { cancelable: true });
            dispatchEvent(e);
            return e.defaultPrevented;
          });
        const dirty = await unload();
        const forms = tab.locator(".g-header a[href='forms.html']");
        await forms.click();
        await tab.getByRole("button", { name: "Keep editing" }).click();
        const kept = { url: tab.url(), n3: await tab.locator("#st-n3").isChecked() };
        await forms.click();
        await tab.getByRole("button", { name: "Discard 1 change" }).click();
        await tab.waitForURL(/forms\.html$/);
        const clean = await (async () => {
          await tab.goto(`${origin}/settings.html`);
          return unload();
        })();
        await tab.close();
        expect({
          dirty,
          kept: { ...kept, url: kept.url.endsWith("settings.html") },
          clean,
        }).toEqual({
          dirty: true,
          kept: { url: true, n3: true },
          clean: false,
        });
      }, 60_000);

      it("moves to a category from the phone's select only on Enter after an arrow key", async () => {
        const { tab } = await open({ viewport: { width: 390, height: 844 } });
        const select = tab.getByRole("combobox", { name: "Category" });
        await select.focus();
        const top = () => tab.evaluate(() => Math.round(scrollY));
        const before = await top();
        await tab.keyboard.press("ArrowDown");
        await tab.waitForTimeout(300);
        const waited = await top();
        await tab.keyboard.press("Enter");
        await expect
          .poll(() =>
            tab.evaluate(() => {
              const r = document.getElementById("st-checks")?.getBoundingClientRect();
              return r !== undefined && r.top >= 0 && r.top < innerHeight / 2;
            }),
          )
          .toBe(true);
        await tab.close();
        expect(waited).toBe(before);
      }, 60_000);

      it("validates and saves in a preview tab's sandboxed frame", async () => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
        await tab.goto(`${origin}/framed/settings`);
        const frame = tab.frames()[1];
        if (frame === undefined) {
          throw new Error("no framed page");
        }
        const save = frame.locator('#st-form button[type="submit"]');
        await frame.locator("#st-n3").click();
        await frame.locator("#st-session").fill("");
        await save.click();
        const invalid = await frame.locator("#st-session").getAttribute("aria-invalid");
        await frame.locator("#st-session").fill("30");
        await save.click();
        await expect
          .poll(() => save.getAttribute("data-async-status"), { timeout: 10_000 })
          .toBe("success");
        await tab.close();
        expect(invalid).toBe("true");
      }, 60_000);

      it("keeps the person's own controls off Security, linking to the account screen", async () => {
        const { tab } = await open();
        const security = tab.locator("#st-account");
        const held = {
          heading: await security.getByRole("heading", { level: 2 }).innerText(),
          labels: await security.locator(".cp-label").allInnerTexts(),
          account: await security
            .getByRole("link", { name: "Account and security" })
            .getAttribute("href"),
        };
        const source = await tab.getByRole("link", { name: "Add a source" }).getAttribute("href");
        const said = await tab.getByText("The next check starts at 14:30").count();
        await tab.close();
        expect({ held, source, said }).toEqual({
          held: {
            heading: "Security",
            labels: ["Require sign-in", "Sign-in by password", "Session length (days)"],
            account: "account.html",
          },
          source: "forms.html#form",
          said: 0,
        });
      }, 60_000);
    });

    it("refuses a save on the forms page's categories over another device's newer copy", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/forms.html`);
      await tab.locator("#sc-rows").fill("20");
      await tab.locator('[data-elsewhere="sc-form"]').click();
      await tab.locator("#sc-notice").waitFor();
      await tab.locator('#sc-form button[type="submit"]').click();
      const refused = tab.locator("#sc-summary");
      await refused.waitFor();
      const said = await refused.innerText();
      await tab.close();
      expect(said).toContain("changed on another device");
    }, 60_000);

    it("styles no heading or footer inside the Messages and Overlays components as a card's caption", async () => {
      const looks: Record<string, string[]> = {};
      for (const page of ["messages", "overlays"]) {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
        await tab.goto(`${origin}/${page}.html`);
        // Each component beside a copy of its markup outside any card.
        looks[page] = await tab.evaluate(() => {
          const read = (el: Element): string => {
            const c = getComputedStyle(el);
            return [c.display, c.gap, c.fontSize, c.fontWeight, c.lineHeight].join(" ");
          };
          const outside = document.createElement("div");
          document.body.append(outside);
          const differs: string[] = [];
          for (const part of document.querySelectorAll(".card > :not(h2, footer, .g-marks)")) {
            const copy = part.cloneNode(true) as Element;
            outside.replaceChildren(copy);
            const mine = [...part.querySelectorAll("h2, footer")];
            const theirs = [...copy.querySelectorAll("h2, footer")];
            for (const [i, el] of mine.entries()) {
              const other = theirs[i];
              if (other !== undefined && read(el) !== read(other)) {
                differs.push(`${el.localName}#${el.id}: ${read(el)}`);
              }
            }
          }
          outside.remove();
          return differs;
        });
        await tab.close();
      }
      expect(looks).toEqual({ messages: [], overlays: [] });
    }, 60_000);

    it("grows the Content and Overlays text areas no wire module owns with their text", async () => {
      const grown: Record<string, boolean> = {};
      for (const [page, id] of [
        ["content", "md-live"],
        ["overlays", "d-message-body"],
      ] as const) {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
        await tab.goto(`${origin}/${page}.html`);
        grown[id] = await tab.evaluate((id) => {
          const area = document.getElementById(id) as HTMLTextAreaElement;
          const host = area.closest("dialog");
          if (host instanceof HTMLDialogElement) {
            host.show();
          }
          const empty = area.offsetHeight;
          area.value = Array.from({ length: 9 }, (_, i) => `Line ${String(i)}`).join("\n");
          area.dispatchEvent(new Event("input", { bubbles: true }));
          return area.offsetHeight > empty;
        }, id);
        await tab.close();
      }
      expect(grown).toEqual({ "md-live": true, "d-message-body": true });
    }, 60_000);

    it.each([320, 390])(
      "keeps the settings page's save bar above the gallery controls at %ipx, Save pressable",
      async (width) => {
        const tab = await (browser as Browser).newPage({ viewport: { width, height: 700 } });
        await tab.goto(`${origin}/settings.html`);
        await tab.locator("#st-night").click();
        const bar = tab.locator("#st-form .cp-savebar");
        await bar.waitFor();
        // At the form's top, so the bar sticks to the window's foot.
        await tab.evaluate(() => {
          document.querySelector("#st-form")?.scrollIntoView();
        });
        const save = bar.locator("button[type='submit']");
        const hit = await save.evaluate((b) => {
          const r = b.getBoundingClientRect();
          const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return at === b || b.contains(at);
        });
        await save.click({ timeout: 5_000 });
        await tab.close();
        expect(hit).toBe(true);
      },
      60_000,
    );

    it.each(pageNames)(
      "moves focus on %s from its first Tab stop, a skip link, to its main, and the next Tab into it",
      async (page) => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
        await tab.goto(`${origin}/${page}.html`);
        // A page that puts focus in its main on load, as the search screen's
        // field does, still has the skip link first in its Tab order.
        if (await tab.evaluate(() => document.activeElement !== document.body)) {
          await tab.locator("body > a.cp-skip").focus();
        } else {
          await tab.keyboard.press("Tab");
        }
        const first = await tab.evaluate(() => {
          const at = document.activeElement;
          const order = [
            ...document.querySelectorAll<HTMLElement>(
              "a[href], button, input, select, textarea, summary, [tabindex]",
            ),
          ].find((el) => el.tabIndex >= 0 && el.checkVisibility({ visibilityProperty: true }));
          return at instanceof HTMLAnchorElement && at.classList.contains("cp-skip") && order === at
            ? at.getAttribute("href")
            : (at?.outerHTML.slice(0, 60) ?? "");
        });
        // The skip link leaves the address alone: a page routed by its
        // fragment, as messages is, keeps its open entry.
        const address = tab.url();
        await tab.keyboard.press("Enter");
        const onMain = await tab.evaluate(
          () => document.activeElement === document.querySelector("body > main"),
        );
        await tab.keyboard.press("Tab");
        const inMain = await tab.evaluate(
          () => document.querySelector("body > main")?.contains(document.activeElement) ?? false,
        );
        const main = await tab.evaluate(
          () => `#${document.querySelector("body > main")?.id ?? ""}`,
        );
        const kept = tab.url() === address;
        await tab.close();
        expect({ first, onMain, inMain, kept }).toEqual({
          first: main,
          onMain: true,
          inMain: true,
          kept: true,
        });
      },
      60_000,
    );

    it("moves focus from the navigation page's demo skip link past its header to Next status", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/navigation.html`);
      const skip = tab.locator(".g-mini-header > .cp-skip");
      await skip.focus();
      await tab.keyboard.press("Enter");
      const focused = await tab.evaluate(() => document.activeElement?.textContent.trim());
      await tab.close();
      expect(focused).toBe("Next status");
    }, 60_000);

    it("reaches the last dark glyph of the scriptless icons by keyboard from the index page on a phone", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 390, height: 844 } });
      await tab.goto(`${origin}/index.html`);
      const link = tab.getByRole("link", {
        name: "Open every glyph with no script, in both themes",
      });
      await link.focus();
      await tab.keyboard.press("Enter");
      await tab.waitForURL(/frame-icons\.html\?/);
      // An End pressed before the new page takes keys, or before its layout
      // settles, scrolls nothing or short of the end, so it waits for both.
      await tab.evaluate(async () => {
        await document.fonts.ready;
        for (let h = -1, quiet = 0; quiet < 3 || !document.hasFocus();) {
          await new Promise(requestAnimationFrame);
          const now = document.documentElement.scrollHeight;
          quiet = now === h ? quiet + 1 : 0;
          h = now;
        }
      });
      await tab.keyboard.press("End");
      const last = tab.locator("[data-theme='dark'] .cp-icon").last();
      await expect
        .poll(
          () =>
            last.evaluate((el) => {
              const r = el.getBoundingClientRect();
              return r.top >= 0 && r.bottom <= innerHeight;
            }),
          { timeout: 10_000 },
        )
        .toBe(true);
      await tab.close();
    }, 60_000);

    it("moves focus to the phone frame's heading as a bottom bar destination shows its screen", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 390, height: 844 } });
      await tab.goto(`${origin}/frame-bottom-nav.html`);
      const item = tab.locator(".cp-nav-item:not([aria-current])").first();
      const label = await item.locator(".cp-nav-label").textContent();
      await item.focus();
      await tab.keyboard.press("Enter");
      const state = await tab.evaluate(() => ({
        heading: document.querySelector("main h1")?.textContent,
        focused: document.activeElement === document.querySelector("main h1"),
      }));
      await tab.close();
      expect(state).toEqual({ heading: label, focused: true });
    }, 60_000);

    it("takes the navigation page's header Search button and Ctrl K to the jump field", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/navigation.html`);
      await tab.getByRole("button", { name: "Search, Ctrl K" }).click();
      const pressed = await tab.evaluate(() => document.activeElement?.id);
      await tab.evaluate(() => {
        (document.activeElement as HTMLElement | null)?.blur();
      });
      await tab.keyboard.press("ControlOrMeta+k");
      const chord = await tab.evaluate(() => document.activeElement?.id);
      await tab.close();
      expect({ pressed, chord }).toEqual({ pressed: "jump-in", chord: "jump-in" });
    }, 60_000);

    it("presses a scripted template's theme toggle into the dark theme and back", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/templates/app.html`);
      const toggle = tab.locator(".cp-toggle[data-kind='theme']");
      const read = () =>
        tab.evaluate(() => [
          document.documentElement.dataset["theme"],
          document.querySelector(".cp-toggle[data-kind='theme']")?.getAttribute("aria-pressed"),
        ]);
      await toggle.click();
      const dark = await read();
      await toggle.click();
      const light = await read();
      await tab.close();
      expect({ dark, light }).toEqual({ dark: ["dark", "true"], light: ["light", "false"] });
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
            const used =
              declared * Math.min(1, b.width / (2 * declared), b.height / (2 * declared));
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
              return inArc && !nests
                ? [`${String(w)} ${name}: ${own} in ${used} at ${v}, ${h}`]
                : [];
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

    // WCAG 2.4.6 and 4.1.2: a card's review badges are drawn content, and an
    // accessible name takes a pseudo-element's content, so each says nothing.
    it("names each data card's heading, and what it labels, by its words alone", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/data.html`);
      const headings = tab.locator(".card[data-build] > h2");
      const named: string[] = [];
      for (const h of await headings.all()) {
        const words = ((await h.textContent()) ?? "").replace(/\s+/g, " ").trim();
        const id = await h.getAttribute("id");
        const labelled = id === null ? [] : await tab.locator(`[aria-labelledby="${id}"]`).all();
        for (const el of [h, ...labelled]) {
          const name = /"(.*)"/.exec((await el.ariaSnapshot()).split("\n")[0] ?? "")?.[1] ?? "";
          named.push(`${words} -> ${name}`);
        }
      }
      await tab.close();
      expect(named.length).toBeGreaterThan(10);
      expect(named.filter((n) => n.split(" -> ")[0] !== n.split(" -> ")[1])).toEqual([]);
    }, 60_000);

    it.each(pageNames)(
      "names no link on %s or in its frames as another leading elsewhere",
      async (page) => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
        await tab.goto(`${origin}/${page}.html`);
        await drawn(tab);
        const docs = await outline(tab);
        await tab.close();
        // WCAG 2.4.9 reads a link's purpose from its words, so one name leads to
        // one document; a fragment is a place in that document.
        const leads = new Map<string, Set<string>>();
        for (const link of docs.flatMap((d) => d.links)) {
          leads.set(link.name, (leads.get(link.name) ?? new Set()).add(link.to));
        }
        expect(
          [...leads].flatMap(([name, to]) =>
            to.size > 1 ? [`${name}: ${[...to].join(" ")}`] : [],
          ),
        ).toEqual([]);
      },
      60_000,
    );

    // A preview tab refuses a page framed in another, so a demo is a link.
    it.each(pageNames)(
      "frames no page on %s, each demo page a link that opens it",
      async (page) => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
        await tab.goto(`${origin}/${page}.html`);
        const frames = tab.frames().length - 1;
        const demos = await tab.evaluate(() =>
          [...document.querySelectorAll<HTMLAnchorElement>("a[data-demo]")].map((a) => {
            const to = new URL(a.href);
            return to.pathname.replace(/^\//, "");
          }),
        );
        const answers = await Promise.all(
          demos.map(async (to) => (await tab.request.get(`${origin}/${to}`)).status()),
        );
        await tab.close();
        expect({ frames, missing: demos.filter((_, i) => answers[i] !== 200) }).toEqual({
          frames: 0,
          missing: [],
        });
      },
      60_000,
    );

    it.each([...frameNames, ...templateNames])(
      "leads %s back to the gallery card that opens it",
      async (page) => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
        await tab.goto(`${origin}/${page}.html`);
        const back = tab.getByRole("navigation", { name: "Gallery" }).getByRole("link", {
          name: "Back to the gallery",
        });
        // An app frame or a gate page fills the window less the strip, no more.
        const excess = await tab.evaluate(() => {
          const shell = document.querySelector(".cp-app, .cp-gate");
          const strip = document.querySelector(".g-back")?.getBoundingClientRect().bottom ?? 0;
          return shell === null
            ? 0
            : Math.round(strip + Number.parseFloat(getComputedStyle(shell).minBlockSize)) -
                innerHeight;
        });
        const href = await back.getAttribute("href");
        await back.click();
        await tab.waitForURL((u) => u.hash !== "");
        const card = await tab.evaluate(() => {
          const at = document.getElementById(location.hash.slice(1));
          return at?.classList.contains("card") === true
            ? [...at.querySelectorAll<HTMLAnchorElement>("a[data-demo]")].map((a) =>
                new URL(a.href).pathname.replace(/^\//, "").replace(/\.html$/, ""),
              )
            : null;
        });
        await tab.close();
        expect({ href: href !== null, card: card?.includes(page) ?? card, excess }).toEqual({
          href: true,
          card: true,
          excess: 0,
        });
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
      const loader = document.querySelector("#empty .cp-loader");
      const running =
        loader?.getAnimations({ subtree: true }).filter((a) => a.playState === "running") ?? [];
      const pulse = running.filter((a) => (a as CSSAnimation).animationName === "cp-busy-pulse");
      return {
        pulse: pulse.map((a) => Number(a.effect?.getTiming().duration)),
        moving: running.length - pulse.length,
        script: matchMedia("(prefers-reduced-motion: reduce)").matches,
        press: getComputedStyle(document.documentElement)
          .getPropertyValue("--cp-press-scale")
          .trim(),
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

    it("opens a demo page in the theme, hue and motion the controls set", async () => {
      const look = (
        tab: Page,
      ): Promise<{
        theme: string | undefined;
        hue: string;
        script: boolean;
        press: string;
      }> =>
        tab.evaluate(() => ({
          theme: document.documentElement.dataset["theme"],
          hue: document.documentElement.style.getPropertyValue("--cp-accent-h"),
          script: matchMedia("(prefers-reduced-motion: reduce)").matches,
          press: getComputedStyle(document.documentElement)
            .getPropertyValue("--cp-press-scale")
            .trim(),
        }));
      const open = async (tab: Page): Promise<void> => {
        await tab.getByRole("link", { name: "Open an app at a phone's width" }).click();
        await tab.waitForURL(/frame-bottom-nav\.html\?/);
      };
      const tab = await (browser as Browser).newPage();
      await tab.goto(`${origin}/navigation.html`);
      await tab.selectOption('.controls [name="theme"]', "dark");
      await tab.locator('.controls [name="hue"]').fill("120");
      await tab.check('.controls [name="motion"]');
      await open(tab);
      const carried = await look(tab);
      await tab.goto(`${origin}/frame-bottom-nav.html`);
      const own = await look(tab);
      await tab.close();
      const reduced = await (browser as Browser).newPage({ reducedMotion: "reduce" });
      await reduced.goto(`${origin}/navigation.html`);
      await reduced.uncheck('.controls [name="motion"]');
      await open(reduced);
      const full = await look(reduced);
      await reduced.close();
      expect({ carried, own, full }).toEqual({
        carried: { theme: "dark", hue: "120", script: true, press: "1" },
        own: { theme: "light", hue: "", script: false, press: "0.97" },
        full: { theme: "light", hue: "", script: false, press: "0.97" },
      });
    }, 60_000);

    it("answers a demo page's motion in a stylesheet that arrives after its script", async () => {
      const tab = await (browser as Browser).newPage({ reducedMotion: "reduce" });
      await tab.route("**/late.css", (route) =>
        route.fulfill({
          contentType: "text/css",
          body: ":root { --late: full } @media (prefers-reduced-motion: reduce) { :root { --late: less } }",
        }),
      );
      await tab.goto(`${origin}/frame-bottom-nav.html?motion=full`);
      const late = await tab.evaluate(async () => {
        const sheet = document.createElement("link");
        sheet.rel = "stylesheet";
        sheet.href = "late.css";
        await new Promise((resolve) => {
          sheet.addEventListener("load", resolve);
          document.head.append(sheet);
        });
        return getComputedStyle(document.documentElement).getPropertyValue("--late").trim();
      });
      await tab.close();
      expect(late).toBe("full");
    }, 60_000);

    it("keeps the library's theme cross-fade under reduced motion, where the theme toggle reveals no circle", async () => {
      const tab = await (browser as Browser).newPage({ reducedMotion: "reduce" });
      await tab.goto(`${origin}/navigation.html`);
      const fades = await tab.evaluate(async () => {
        if (!("startViewTransition" in document)) {
          return true;
        }
        document.querySelector<HTMLButtonElement>("[data-theme-toggle]")?.click();
        // The cross-fade starts once the transition captures the new look,
        // which a loaded renderer can take many frames to reach.
        const fading = (): boolean =>
          document
            .getAnimations()
            .some((a) =>
              ((a.effect as KeyframeEffect | null)?.pseudoElement ?? "").startsWith(
                "::view-transition-old(root)",
              ),
            );
        const deadline = performance.now() + 5_000;
        while (!fading() && performance.now() < deadline) {
          await new Promise((done) => requestAnimationFrame(done));
        }
        return fading();
      });
      await tab.close();
      expect(fades).toBe(true);
    }, 60_000);

    it("paints each of the feedback page's loader shapes in both themes", async () => {
      const tab = await (browser as Browser).newPage();
      await tab.goto(`${origin}/feedback.html`);
      const bare: string[] = [];
      for (const theme of ["light", "dark"]) {
        await tab.evaluate((t) => {
          document.documentElement.dataset["theme"] = t;
        }, theme);
        bare.push(
          ...(await tab.evaluate(
            (t) =>
              [...document.querySelectorAll(".cp-loader > span")].flatMap((shape, n) =>
                getComputedStyle(shape).backgroundColor === "rgba(0, 0, 0, 0)" &&
                getComputedStyle(shape, "::before").backgroundColor === "rgba(0, 0, 0, 0)"
                  ? [`${t} ${String(n)}`]
                  : [],
              ),
            theme,
          )),
        );
      }
      await tab.close();
      expect(bare).toEqual([]);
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
      // The close event that takes the screen home fires a task after the
      // dialog closes: https://html.spec.whatwg.org/multipage/interactive-elements.html#close-the-dialog
      await tab
        .waitForFunction(() => document.querySelector(".screen.is-full") === null, undefined, {
          timeout: 5000,
        })
        .catch(() => undefined);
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

    it("names each skip link on the navigation page and its bottom bar demo for its place", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      const skip = async (page: string): Promise<string[]> => {
        await tab.goto(`${origin}/${page}.html`);
        const [doc] = await outline(tab);
        return doc?.links.filter((l) => l.name.startsWith("skip to")).map((l) => l.name) ?? [];
      };
      const skips = [await skip("navigation"), await skip("frame-bottom-nav")];
      await tab.close();
      expect(skips).toEqual([
        ["skip to the page content", "skip to next status"],
        ["skip to the content"],
      ]);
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
      expect({ low, ladders }).toEqual({
        low: [],
        ladders: ["region", "0", "Ladders: Colour ladders"],
      });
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

    it("says only what the header status module says as the header card steps through its states", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/navigation.html`);
      const card = tab.locator(".card", { hasText: "Skip to Next status" }).first();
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

    it.each([...pageNames, ...frameNames, ...templateNames])(
      "flips each shown section on %s on each of two presses of its summary",
      async (page) => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
        await tab.goto(`${origin}/${page}.html`);
        // Its made-up servers answer within a second and move what stands below,
        // so a press before that lands beside its summary.
        await tab.evaluate(async () => {
          await document.fonts.ready;
          const end = performance.now() + 10_000;
          for (let h = -1, since = 0, now = 0; now < end && now - since < 1000;) {
            await new Promise(requestAnimationFrame);
            now = performance.now();
            if (document.documentElement.scrollHeight !== h) {
              h = document.documentElement.scrollHeight;
              since = now;
            }
          }
        });
        // Handles, not indexes: a virtual list drops a row a press scrolls away.
        const sections = (await tab
          .locator("details:has(> summary)")
          .elementHandles()) as ElementHandle<HTMLDetailsElement>[];
        const wrong: string[] = [];
        for (const [i, section] of sections.entries()) {
          const summary = await section.$(":scope > summary");
          if (
            summary === null ||
            !(await section.evaluate((d) => d.isConnected)) ||
            !(await summary.isVisible())
          ) {
            continue;
          }
          for (let press = 0; press < 2; press++) {
            const before = await section.evaluate((d) => d.open);
            await summary.click();
            if ((await section.evaluate((d) => d.open)) === before) {
              wrong.push(
                `section ${String(i)}, press ${String(press + 1)}: stayed ${before ? "open" : "shut"}`,
              );
            }
          }
        }
        await tab.close();
        expect(wrong).toEqual([]);
      },
      120_000,
    );

    // One owner per control: its page's wiring or the component that makes it.
    // Counted at the enhancer, so a second call a guard ignores still fails.
    it.each([...pageNames, ...frameNames, ...templateNames])(
      "enhances each control on %s once, through load, rows drawn later and a route and Back",
      async (page) => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
        for (const file of ["gallery.js", "frame.js"]) {
          await tab.route(`**/${file}`, (route) =>
            route.fulfill({
              path: join(counted, file),
              contentType: "text/javascript",
              headers: { "access-control-allow-origin": "*" },
            }),
          );
        }
        await tab.goto(`${origin}/${page}.html`);
        await tab.evaluate(() => document.fonts.ready.then(() => undefined));
        // Runs in each frame: each element an enhancer took twice, and each shown
        // control no enhancer took. A popover shows by its opener.
        const check = (): string[] => {
          const calls =
            (globalThis as unknown as { cpCalls?: Map<Element, Record<string, number>> }).cpCalls ??
            new Map<Element, Record<string, number>>();
          const said = (el: Element): string =>
            el.id === "" ? el.outerHTML.slice(0, 90) : `#${el.id}`;
          const wrong = [...calls].flatMap(([el, seen]) =>
            Object.entries(seen)
              .filter(([, n]) => n > 1)
              .map(([name, n]) => `${said(el)}: ${name} ${String(n)} times`),
          );
          const shown = (el: HTMLElement): boolean =>
            el.checkVisibility() ||
            (el.id !== "" &&
              [...document.querySelectorAll(`[popovertarget="${CSS.escape(el.id)}"]`)].some((o) =>
                o.checkVisibility(),
              ));
          // The enhancers of `names` that took `el` or, when `up`, an ancestor.
          const owners = (el: Element, names: readonly string[], up: boolean): string[] => {
            const found: string[] = [];
            for (let at: Element | null = el; at !== null; at = up ? at.parentElement : null) {
              const seen = calls.get(at);
              found.push(...names.filter((name) => (seen?.[name] ?? 0) > 0));
            }
            return found;
          };
          const wanted: readonly (readonly [string, readonly string[], boolean])[] = [
            [".cp-menu[popover]", ["enhanceMenu"], false],
            [".cp-segmented", ["enhancePill"], false],
            [
              ".cp-popover[data-variant='panel']",
              ["enhancePanel", "enhancePopconfirm", "enhanceSelectPanel"],
              false,
            ],
            // A video's seek bar is its player's.
            ["input.cp-range", ["enhanceRange", "enhanceVideo"], true],
          ];
          for (const [selector, names, up] of wanted) {
            for (const el of document.querySelectorAll<HTMLElement>(selector)) {
              const found = owners(el, names, up);
              if (found.length > 1) {
                wrong.push(`${said(el)}: owned by ${found.join(" and ")}`);
              } else if (found.length === 0 && shown(el)) {
                wrong.push(`${said(el)}: no ${names.join(" or ")}`);
              }
            }
          }
          return wrong;
        };
        const frames = async (step: string): Promise<string[]> => {
          const wrong: string[] = [];
          for (const frame of tab.frames()) {
            const name =
              frame === tab.mainFrame() ? "" : ` in ${frame.url().split("/").pop() ?? ""}`;
            wrong.push(...(await frame.evaluate(check)).map((w) => `${step}${name}: ${w}`));
          }
          return wrong;
        };
        const settle = (): Promise<void> => tab.waitForTimeout(400);
        const wrong = await frames("load");
        // Every scroller at its end, so a virtual or held list draws its later rows.
        for (const frame of tab.frames()) {
          await frame.evaluate(() => {
            for (const el of document.querySelectorAll("*")) {
              if (el.scrollHeight > el.clientHeight) {
                el.scrollTop = el.scrollHeight;
              }
            }
            scrollTo(0, document.documentElement.scrollHeight);
          });
        }
        await settle();
        wrong.push(...(await frames("later rows")));
        const row = tab.locator('a.cp-list-row[href^="#"]:visible').first();
        if ((await row.count()) > 0) {
          await row.click();
          await settle();
          await tab.goBack();
          await settle();
          wrong.push(...(await frames("route and Back")));
        }
        await tab.close();
        expect([...new Set(wrong)]).toEqual([]);
      },
      120_000,
    );

    it("opens the navigation page's closed Account menu on ArrowUp at its last item, Sign out", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/navigation.html`);
      await tab.locator('[popovertarget="m-account"]').focus();
      await tab.keyboard.press("ArrowUp");
      // Read once the opening toggle has run and moved focus.
      await tab.waitForFunction(() =>
        document.querySelector("#m-account")?.contains(document.activeElement),
      );
      await tab.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
      const focused = await tab.evaluate(() => document.activeElement?.textContent.trim());
      await tab.close();
      expect(focused).toBe("Sign out");
    }, 60_000);

    it("says the media page's seek bar value as elapsed of total time while its thumb is dragged", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/media.html`);
      const seek = tab.locator("#video-preview input.cp-range");
      await seek.scrollIntoViewIfNeeded();
      await tab.waitForFunction(() => {
        const video = document.querySelector<HTMLVideoElement>("#video-preview video");
        return video !== null && Number.isFinite(video.duration) && video.duration > 0;
      });
      const box = await seek.boundingBox();
      if (box === null) {
        throw new Error("the seek bar has no box");
      }
      const y = box.y + box.height / 2;
      await tab.mouse.move(box.x + 4, y);
      await tab.mouse.down();
      await tab.mouse.move(box.x + box.width * 0.6, y, { steps: 5 });
      const during = await seek.getAttribute("aria-valuetext");
      await tab.mouse.up();
      await tab.close();
      expect(during).toMatch(/^\d+:\d\d of \d+:\d\d$/);
    }, 60_000);

    it("slides one pill in the layouts page's one width picker", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/layouts.html`);
      const pills = await tab.evaluate(() =>
        [...document.querySelectorAll('.cp-segmented[aria-label$=": width"]')].map(
          (g) => g.querySelectorAll(":scope > .cp-pill").length,
        ),
      );
      await tab.close();
      expect(pills).toEqual([1]);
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
              const effect = (n as Element).getAnimations()[0]?.effect as
                KeyframeEffect | undefined;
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

    it("highlights a whole search word on the search page when a shorter word is its start", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/search.html`);
      const input = tab.getByRole("textbox", { name: "Search the library and releases" });
      await input.fill("re");
      await input.press("Enter");
      await input.fill("release");
      await tab.waitForFunction(() => {
        const results = document.getElementById("results");
        return (
          results?.hasAttribute("aria-busy") === false && results.querySelector("mark") !== null
        );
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
          saved: document.querySelector<HTMLInputElement>('[name="g-theme"]:checked')
            ?.defaultChecked,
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
      const teal = {
        checked: await accent.getByRole("radio", { name: "Teal" }).isChecked(),
        chroma: await tab.evaluate(() =>
          document.documentElement.style.getPropertyValue("--cp-accent-c"),
        ),
      };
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
        violet: { hue: "300", control: "300", chroma: "0.13", fill: 84, swatches: 6 },
        teal: { checked: true, chroma: "0.09" },
        off: 0,
      });
    }, 60_000);

    it("shows the forms page's Date and time card under Mockups and hides it under Built", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/forms.html`);
      const card = tab.locator(".card", {
        has: tab.locator(":scope > h2", { hasText: /^Date and time$/ }),
      });
      const shown: Record<string, boolean> = {};
      for (const show of ["built", "mockup"]) {
        await tab.selectOption('.controls [name="show"]', show);
        shown[show] = await card.isVisible();
      }
      await tab.close();
      expect(shown).toEqual({ built: false, mockup: true });
    }, 60_000);

    // WCAG 1.3.1: a card's review status is text a screen reader reads, beside
    // its heading, never in the heading's name.
    it.each([
      ["forms", "Date and time", "Mockup"],
      ["forms", "Text area", "Built"],
      ["layouts", "Settings", "Mockup"],
      ["data", "Active filters and the count", "Built"],
    ])(
      "reads %s's %s card's status, %s, apart from its heading",
      async (page, title, status) => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
        await tab.goto(`${origin}/${page}.html`);
        const card = tab
          .locator(".card", {
            has: tab.locator(":scope > h2", { hasText: new RegExp(`^${title}$`) }),
          })
          .first();
        const heading = await card.locator(":scope > h2").ariaSnapshot();
        const marks = await card.locator(":scope > .g-marks").textContent();
        await tab.close();
        expect({ heading, marks: marks?.replace(/\s+/g, " ").trim() }).toEqual({
          heading: `- heading "${title}" [level=2]`,
          marks: expect.stringContaining(status) as string,
        });
      },
      60_000,
    );

    it("marks both of the media page's proposal cards To review", async () => {
      const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
      await tab.goto(`${origin}/media.html`);
      const marks = await tab.evaluate(() =>
        [...document.querySelectorAll("#proposal .card")].map((c) =>
          (c.querySelector(":scope > .g-marks")?.textContent ?? "").includes("To review"),
        ),
      );
      await tab.close();
      expect(marks).toEqual([true, true]);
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
}
