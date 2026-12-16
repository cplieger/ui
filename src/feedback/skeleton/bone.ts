import { measure, type Read, type Write } from "../../core/measure/measure.js";
import { isElement, isHTML } from "../../core/realm/realm.js";

/** One `.cp-skeleton` bar, in `variant` when given. */
export function bone(variant?: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "cp-skeleton";
  if (variant !== undefined) {
    span.dataset["variant"] = variant;
  }
  return span;
}

interface Lines {
  /** The children that each draw a line. */
  shown: number;
  /** The runs of bare text between them. */
  bare: number;
  /** The children the stack's two-line layout counts, those not hidden. */
  counted: number;
  inText: boolean;
}

/** How `el` takes part in its parent's lines: its own line, its children's
 *  (display: contents), none and no break in the text either side of it
 *  (no box), or none but a break (out of flow). A model out of the document
 *  has no style, so there only the hidden attribute is read. */
export function boxOf(el: Element): "line" | "contents" | "none" | "out" {
  if (!el.isConnected) {
    return isHTML(el) && el.hidden ? "none" : "line";
  }
  const style = getComputedStyle(el);
  if (style.display === "none") {
    return "none";
  }
  if (style.display === "contents") {
    return "contents";
  }
  return style.position === "absolute" || style.position === "fixed" ? "out" : "line";
}

function countLines(from: Element, into: Lines): void {
  for (const n of from.childNodes) {
    if (isElement(n)) {
      const box = boxOf(n);
      if (box === "contents") {
        countLines(n, into);
      } else if (box !== "none") {
        // A child with no box leaves the text either side of it one run,
        // which a grid or flex container wraps as one item; any other
        // child, out of flow too, ends the run.
        into.shown += box === "line" ? 1 : 0;
        into.inText = false;
      }
    } else if (n.nodeType === Node.TEXT_NODE && n.nodeValue?.trim() !== "" && !into.inText) {
      into.bare += 1;
      into.inText = true;
    }
  }
}

/** The lines `from` draws: one per child that makes an in-flow box, and
 *  one per run of bare text between them; none when `from` makes no box. */
function lineCounts(from: Element): Lines {
  const into: Lines = { shown: 0, bare: 0, counted: 0, inText: false };
  if (boxOf(from) === "none") {
    return into;
  }
  countLines(from, into);
  into.counted = from.querySelectorAll(":scope > :not([hidden])").length;
  return into;
}

/** The lines `from` draws, one per child that makes an in-flow box and one
 *  per run of bare text between them; `fallback` with no `from`. A loading
 *  row draws a bar per line. */
export function shownLines(from: Element | null | undefined, fallback: number): number {
  if (from == null) {
    return fallback;
  }
  const { shown, bare } = lineCounts(from);
  return shown + bare;
}

/** `el`'s border-box size along `axis` in CSS px while it is laid out, else
 *  undefined: a loaded row's wrapped lines and parts give it a height its
 *  shape alone does not. The size is the layout one, which a style takes,
 *  never one a transform or zoom above `el` scales. */
export function drawnSize(
  el: Element | null | undefined,
  axis: "height" | "width" = "height",
): number | undefined {
  if (el?.isConnected !== true) {
    return undefined;
  }
  const drawn = el.getBoundingClientRect()[axis];
  const style = getComputedStyle(el);
  const sides = axis === "height" ? (["top", "bottom"] as const) : (["left", "right"] as const);
  let laid = Number.parseFloat(style[axis]);
  if (style.boxSizing !== "border-box") {
    for (const side of sides) {
      laid +=
        Number.parseFloat(style.getPropertyValue(`padding-${side}`)) +
        Number.parseFloat(style.getPropertyValue(`border-${side}-width`));
    }
  }
  if (!(laid > 0)) {
    return undefined;
  }
  // The computed size keeps six digits, which a style can land a 64th of a
  // pixel short of: the drawn one is exact wherever nothing scales it.
  return Math.abs(drawn - laid) < 1e-3 * laid ? drawn : laid;
}

const holders = new WeakMap<Element, string>();
let held = 0;
let resizes: ResizeObserver | undefined;
let inserts: MutationObserver | undefined;
const watched = new WeakSet<Node>();
const observed = new WeakSet<Element>();

// The width and holder ride on the skeleton as attributes, so every clone of
// it carries them too.
const widthOf = (el: Element): string => String(Number.parseFloat(getComputedStyle(el).width));

function drop(stand: HTMLElement): void {
  delete stand.dataset["cpSizedAt"];
  delete stand.dataset["cpSizedIn"];
  delete stand.dataset["cpSizedUp"];
  stand.style.removeProperty("block-size");
  for (const part of stand.children) {
    if (isHTML(part)) {
      part.style.removeProperty("min-inline-size");
    }
  }
}

/** Whether `stand`'s sizes go: unless it sits its recorded number of levels
 *  under the holder they were taken in, at that holder's width then.
 *  `widths` keeps each holder's width for one pass. */
function stale(stand: HTMLElement, widths: Map<Element, string>): boolean {
  let holder: Element | null = stand;
  for (let up = Number(stand.dataset["cpSizedUp"]); up > 0 && holder !== null; up -= 1) {
    holder = holder.parentElement;
  }
  if (holder === null || holder === stand || holders.get(holder) !== stand.dataset["cpSizedIn"]) {
    return true;
  }
  let width = widths.get(holder);
  if (width === undefined) {
    width = widthOf(holder);
    widths.set(holder, width);
  }
  return stand.dataset["cpSizedAt"] !== width;
}

/** Adds to `out` every stand at or under `from` whose sizes go. */
function staleUnder(from: Element, widths: Map<Element, string>, out: HTMLElement[]): void {
  const stands = [...from.querySelectorAll<HTMLElement>("[data-cp-sized-at]")];
  if (isHTML(from) && from.dataset["cpSizedAt"] !== undefined) {
    stands.unshift(from);
  }
  for (const stand of stands) {
    if (stale(stand, widths)) {
      out.push(stand);
    }
  }
}

interface Due {
  readonly resized: Set<Element>;
  readonly added: Set<Element>;
  readonly read: Read;
}

// Each document's holders resized and nodes put in since its last check,
// which reads every width in the page's shared pass, before any drops.
const dues = new WeakMap<Document, Due>();

function queue(node: Element, resized: boolean): void {
  const doc = node.ownerDocument;
  let due = dues.get(doc);
  if (due === undefined) {
    const made: Due = { resized: new Set(), added: new Set(), read: () => check(doc, made) };
    due = made;
    dues.set(doc, due);
  }
  (resized ? due.resized : due.added).add(node);
  measure(doc, due.read);
}

/** The stand's sizes as one string, to see whether they were taken again. */
const stamp = (stand: HTMLElement): string =>
  [stand.dataset["cpSizedAt"], stand.dataset["cpSizedIn"], stand.dataset["cpSizedUp"]].join(" ");

function check(doc: Document, due: Due): Write {
  const widths = new Map<Element, string>();
  const out: HTMLElement[] = [];
  const resized: Element[] = [];
  for (const holder of due.resized) {
    if (holder.ownerDocument === doc) {
      resized.push(holder);
      staleUnder(holder, widths, out);
    } else {
      queue(holder, true);
    }
  }
  due.resized.clear();
  for (const node of due.added) {
    // A node moved on since is checked where it went.
    if (node.ownerDocument !== doc) {
      queue(node, false);
    } else if (node.isConnected) {
      staleUnder(node, widths, out);
    }
  }
  due.added.clear();
  const read = out.map((stand) => [stand, stamp(stand)] as const);
  return () => {
    for (const [stand, was] of read) {
      // Sizes taken again since the read are the new holder's to keep.
      if (stamp(stand) === was) {
        drop(stand);
      }
    }
    for (const holder of resized) {
      if (!holder.isConnected) {
        resizes?.unobserve(holder);
        observed.delete(holder);
      }
    }
  };
}

function inserted(records: MutationRecord[]): void {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (isElement(node)) {
        queue(node, false);
      }
    }
  }
}

function watch(root: Node): void {
  if (!watched.has(root)) {
    watched.add(root);
    inserts ??= new MutationObserver(inserted);
    inserts.observe(root, { childList: true, subtree: true });
  }
}

/** Marks `stand`'s measured sizes, and its clones', as `holder`'s at its
 *  width now, `up` levels above `stand` once it is in place. A copy holds
 *  them only there at that width: once that holder's width changes, or as
 *  a copy goes in anywhere else or after it changed, each drops its block
 *  size and its parts' least inline sizes, which the loaded row would no
 *  longer take, and keeps its shape. */
export function sizedAt(stand: HTMLElement, holder: Element | null | undefined, up: number): void {
  if (holder == null) {
    return;
  }
  let id = holders.get(holder);
  if (id === undefined) {
    held += 1;
    id = String(held);
    holders.set(holder, id);
  }
  stand.dataset["cpSizedAt"] = widthOf(holder);
  stand.dataset["cpSizedIn"] = id;
  stand.dataset["cpSizedUp"] = String(up);
  if (!observed.has(holder)) {
    observed.add(holder);
    resizes ??= new ResizeObserver((entries) => {
      for (const { target } of entries) {
        queue(target, true);
      }
    });
    resizes.observe(holder);
  }
  watch(holder.getRootNode());
  watch(document);
}

/** Fills `stack` with a bar per line `from` draws. A stack's two-line
 *  layout counts its children not hidden, so a line of bare text, a child
 *  its style hides or one whose children are its lines leaves the loaded
 *  stack in the plain one: `stack` then takes `data-cp-untrimmed`, which
 *  keeps its bars out of the two-line layout too. */
export function stackBones(
  stack: HTMLElement,
  from: Element | null | undefined,
  fallback: number,
): void {
  const counts = from == null ? null : lineCounts(from);
  const lines = counts == null ? fallback : counts.shown + counts.bare;
  stack.append(...Array.from({ length: lines }, () => bone()));
  if (counts != null && (counts.bare > 0 || counts.counted !== counts.shown)) {
    stack.dataset["cpUntrimmed"] = "";
  }
}
