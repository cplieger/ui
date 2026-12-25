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
  type Page,
} from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { frameNames, pageNames } from "../build.js";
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
      const field = control.closest(".cp-field");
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
 *  page's `setInterval` leaves running. */
async function drawn(tab: Page): Promise<void> {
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
function installProbe(): void {
  const ACTION =
    'a[href], button, input:not([type="hidden"]), select, textarea, summary, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="switch"], [role="tab"], [role="slider"], [role="spinbutton"], [role="combobox"], [role="option"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="treeitem"]';
  const CONTROL = `${ACTION}, [data-cp-row-action]`;
  // A popup's option is a list row whose popup marks the reached option
  // and draws its hover; css/system.css's popup option tests hold those.
  const ROWS = '.cp-list-row:not([role="option"], [role^="menuitem"]), .cp-table tbody tr';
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
}

// The page's global, which installProbe sets; only callbacks sent to the
// page call it.
declare const cpProbe: () => Probe;

/** Registers the gallery's checks in engine `name`, one engine per test
 *  file: vitest runs a file's tests in series and files in parallel. */
export function galleryTests(name: string): void {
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

    it.each([...pageNames, ...frameNames])(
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

    it.each([...pageNames, ...frameNames])(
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
      ...[...pageNames, ...frameNames].map((page) => `${page}.html`),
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

    it.each([...pageNames, ...frameNames])(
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

    it.each([...pageNames, ...frameNames])(
      "makes each row on %s of one action that action, whole, and leaves any other row to its controls",
      async (page) => {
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
          for (const [i] of kinds.entries()) {
            wrong.push(...(await sweep(i)));
          }
          if (layer !== null) {
            await tab.evaluate((l) => {
              cpProbe().close(l);
            }, layer);
          }
        }
        await tab.close();
        wrong.push(...(await taps(page)));
        expect(wrong).toEqual([]);
      },
      300_000,
    );

    it("finds every file the pages ask for", () => {
      expect([...(served?.missing ?? [])]).toEqual([]);
    });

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

    it.each([...pageNames])(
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
    // it. The setup page's every form is held to it, since a setup step's API key is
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
          page === "setup.html"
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

    it.each([...pageNames, ...frameNames])(
      "flips each shown section on %s on each of two presses of its summary",
      async (page) => {
        const tab = await (browser as Browser).newPage({ viewport: { width: 1440, height: 900 } });
        await tab.goto(`${origin}/${page}.html`);
        await tab.evaluate(() => document.fonts.ready.then(() => undefined));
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
    it.each([...pageNames, ...frameNames])(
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
  });
}
