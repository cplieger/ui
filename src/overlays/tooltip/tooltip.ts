/**
 * tooltip.ts — a control's short name or hint from its `data-cp-tip`, in one
 * `popover="manual"` placed on the control as its implicit anchor. A mouse waits half a second, focus shows
 * it at once, and any click toggles a `data-cp-tip-toggle` button's, as a
 * tap does an `aria-disabled="true"` control's. A tip that says more than
 * the control's name describes it.
 * @module
 */

import { holdPopup } from "../popup/popup.js";
import { listIds, toggleId } from "../../core/aria-list/aria-list.js";
import { shared } from "../../core/lifetime/lifetime.js";
import { installRadioFocus } from "../../core/radio-focus/radio-focus.js";
import {
  isElement,
  isNode,
  isPointerEvent,
  isShadowRoot,
  isTag,
  windowOf,
} from "../../core/realm/realm.js";

export interface TooltipOptions {
  /** How long a mouse rests on a control before its tip shows, in ms.
   *  Default 500. */
  readonly delay?: number;
  /** Removes the tip and its listeners. */
  readonly signal?: AbortSignal;
}

const TIP = "[data-cp-tip]";
const STRETCH = "[data-cp-stretch]";
const TOGGLE = "[data-cp-tip-toggle]";

/** What a screen reader focuses for `el`: a tipped label's control. */
function described(el: HTMLElement): HTMLElement {
  return isTag(el, "label") ? (el.control ?? el) : el;
}

/** Whether a tap on `el` toggles its tip, read at the tap's click. */
function toggles(el: HTMLElement | null): el is HTMLElement {
  return el?.matches(`${TOGGLE}, [aria-disabled="true"]`) === true;
}

function target(e: Event): HTMLElement | null {
  const t = e.composedPath()[0];
  return isElement(t) ? t.closest<HTMLElement>(TIP) : null;
}

/** The stretched row action (`@cplieger/ui/list-row`) `e` lands on, whose
 *  box covers its row's other parts. */
function stretchOf(e: Event): Element | null {
  const t = e.composedPath()[0];
  return isElement(t) ? t.closest(STRETCH) : null;
}

/** The tipped element a mouse in `stretch` points at: a part of its row
 *  under the action's box, found by place, else the action's own tip. */
function pointed(stretch: Element, e: PointerEvent): HTMLElement | null {
  const row = stretch.closest("[data-cp-row-action]");
  const part = stretch.ownerDocument
    .elementsFromPoint(e.clientX, e.clientY)
    .find((el) => !stretch.contains(el))
    ?.closest<HTMLElement>(TIP);
  return row !== null && part != null && row.contains(part) ? part : target(e);
}

// Words that differ only in punctuation, spacing or case say the same thing.
function gist(text: string): string {
  return text
    .replaceAll(/[\p{P}\s]+/gu, " ")
    .trim()
    .toLowerCase();
}

/** The words `d` is named by: those of the elements its `aria-labelledby`
 *  names in its own tree, else its `aria-label`, else `el`'s, else `el`'s
 *  own words, as a label's visually hidden ones. */
function nameOf(d: HTMLElement, el: HTMLElement): string {
  const root = d.getRootNode() as Document | ShadowRoot;
  const by = (d.getAttribute("aria-labelledby") ?? "")
    .split(/\s+/)
    .map((id) => (id === "" ? null : root.getElementById(id)))
    .filter((n) => n !== null);
  if (by.length > 0) {
    return by.map((n) => n.textContent).join(" ");
  }
  return d.getAttribute("aria-label") ?? el.getAttribute("aria-label") ?? el.textContent;
}

/** The words of the elements `d`'s `aria-describedby` names in its own
 *  tree besides `id`: the description the page gave it. */
function ownDescription(d: HTMLElement, id: string): string {
  const root = d.getRootNode() as Document | ShadowRoot;
  return listIds(d, "aria-describedby")
    .filter((t) => t !== id)
    .map((t) => root.getElementById(t)?.textContent ?? "")
    .join(" ");
}

/** A computed CSS time, which every engine gives in seconds, in ms. */
function ms(time: string): number {
  return Number.parseFloat(time) * 1000;
}

/** `el` and each of its ancestors in the flat tree, through each shadow
 *  host and each slot an open shadow root exposes: `assignedSlot` is null
 *  for a slot in a closed root, so the walk goes to the light-DOM parent. */
function* lineage(el: Element): Generator<Element> {
  for (let n: Element | null = el; n !== null;) {
    yield n;
    const up: Node | null = n.assignedSlot ?? n.parentNode;
    n = isShadowRoot(up) ? up.host : isElement(up) ? up : null;
  }
}

/** Whether `el` is in the page and seen: rendered, visible, and neither
 *  it nor a flat-tree ancestor at opacity 0. Either check saying unseen
 *  wins. checkVisibility walks the flat tree, closed shadow roots
 *  included; the computed-opacity walk catches WebKit's check reporting
 *  seen, a few times in a hundred, an element an ended `forwards` CSS
 *  animation holds at opacity 0. */
function present(el: HTMLElement): boolean {
  if (!el.isConnected || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) {
    return false;
  }
  for (const n of lineage(el)) {
    if (Number(getComputedStyle(n).opacity) === 0) {
      return false;
    }
  }
  return true;
}

/** The trees `el` is drawn through that the page can observe: the root
 *  of each element of its lineage(). */
function trees(el: HTMLElement): Set<Node> {
  return new Set(Array.from(lineage(el), (n) => n.getRootNode()));
}

/** How long a mouse rests before a tip or a hover panel opens, for each
 *  document whose tips are installed. */
const restDelays = new WeakMap<Document, number>();
// The page's one rest timer, so a mouse rests on one control at a time.
let restingOn: Element | null = null;
let restTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * @internal Calls `rested` once a mouse has rested on `el` for the tips'
 * delay, the one installTooltips was given for `el`'s document, else 500ms,
 * unless endRest or a rest on another control, a tipped one included, ends
 * it first. A rest already waiting on `el` keeps its start. The caller hears
 * the mouse.
 */
export function restOn(el: Element, rested: () => void): void {
  if (el === restingOn) {
    return;
  }
  clearTimeout(restTimer);
  restingOn = el;
  restTimer = setTimeout(
    () => {
      restingOn = null;
      rested();
    },
    restDelays.get(el.ownerDocument) ?? 500,
  );
}

/** @internal Ends the rest waiting on `el`, or on any control without one. */
export function endRest(el?: Element): void {
  if (el === undefined || el === restingOn) {
    clearTimeout(restTimer);
    restingOn = null;
  }
}

/** @internal The grace token's wait in ms: how long a mouse may be off a
 *  control and the overlay it rested open before the overlay closes. A
 *  probe's transition-duration resolves the token, a calc() or var() in it
 *  included, which the custom property's own text does not. It is
 *  important so a page's reduced-motion reset that zeroes every transition
 *  leaves the wait. */
export function graceMs(doc: Document): number {
  const probe = doc.createElement("div");
  probe.hidden = true;
  probe.style.setProperty("transition-duration", "var(--cp-dur-grace)", "important");
  doc.body.append(probe);
  const wait = ms(getComputedStyle(probe).transitionDuration);
  probe.remove();
  return wait;
}

/** How a tip opened, which decides what closes it besides Escape: the
 *  mouse leaving the control and the tip, the focus leaving the control,
 *  a second press on the control or a press elsewhere, or its caller
 *  (anchorTip). */
type Opened = "mouse" | "keys" | "press" | "caller";

const anchored = new WeakMap<Document, (anchor: HTMLElement, words: string) => void>();

function listen(doc: Document, signal: AbortSignal, delay: number): void {
  restDelays.set(doc, delay);
  const tip = doc.createElement("div");
  tip.className = "cp cp-tooltip";
  tip.id = "cp-tooltip";
  // Not a hint: a hint closes on any press outside it, the control's own
  // included, and a press keeps a keyboard tip and toggles a toggle's.
  tip.popover = "manual";
  tip.setAttribute("role", "tooltip");
  doc.body.append(tip);
  holdPopup(tip, signal);
  let shownFor: HTMLElement | null = null;
  let opened: Opened = "mouse";
  let leaveTimer: ReturnType<typeof setTimeout> | undefined;
  /** Opens a tip the browser refused, unless `close` comes first. */
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  // Where the mouse last was in the window, null once it left the window.
  let mouseAt: { readonly x: number; readonly y: number } | null = null;
  // An ID reference does not cross a shadow root, so a control in one is
  // described by a hidden copy of the tip's words in its own tree.
  const copy = doc.createElement("span");
  copy.id = tip.id;
  copy.hidden = true;

  /** Writes `el`'s words into the tip, and describes the control by them
   *  only while they say more than its name (nameOf). False when it has
   *  none. */
  const write = (el: HTMLElement): boolean => {
    const words = el.dataset["cpTip"] ?? "";
    if (words === "" || !el.isConnected) {
      return false;
    }
    tip.textContent = words;
    const d = described(el);
    // Words the control's name or the page's own description already say
    // would be read twice.
    const more =
      gist(nameOf(d, el)) !== gist(words) && gist(ownDescription(d, tip.id)) !== gist(words);
    const root = d.getRootNode();
    if (isShadowRoot(root) && more) {
      if (copy.textContent !== words) {
        copy.textContent = words;
      }
      if (copy.parentNode !== root) {
        root.append(copy);
      }
    } else {
      copy.remove();
    }
    toggleId(d, "aria-describedby", tip.id, more);
    return true;
  };
  // A control that changes face while its tip shows, Send to Cancel, takes
  // the tip with it.
  const watch = new MutationObserver(() => {
    if (shownFor !== null && !write(shownFor)) {
      hide();
    }
  });

  // The MutationObserver reports, wherever the control is, any change to
  // the nodes, attributes, classes or inline styles of the trees it is
  // drawn through, and `ends` the end of a CSS transition or CSS
  // animation there, a fade to opacity 0 among them. The
  // IntersectionObserver reports a control in the window that layout hides
  // with no such change, as by a stylesheet rule or a pseudo-class. Any
  // other change, a script animation's end among them, waits for the next
  // listener, each of which asks gone().
  const seen = new IntersectionObserver(() => {
    gone();
  });
  const tree = new MutationObserver(() => {
    gone();
  });
  let ends: AbortController | null = null;

  /** Hides the tip, and leaves a control the mouse rests on to show its own. */
  const close = (): void => {
    clearTimeout(leaveTimer);
    clearTimeout(openTimer);
    watch.disconnect();
    seen.disconnect();
    tree.disconnect();
    ends?.abort();
    ends = null;
    if (shownFor !== null) {
      toggleId(described(shownFor), "aria-describedby", tip.id, false);
    }
    copy.remove();
    shownFor = null;
    if (tip.matches(":popover-open")) {
      tip.hidePopover();
    }
  };
  const unrest = (): void => {
    endRest();
  };
  const hide = (): void => {
    unrest();
    close();
  };
  const show = (el: HTMLElement, how: Opened): void => {
    unrest();
    if (shownFor !== el) {
      close();
    }
    clearTimeout(leaveTimer);
    clearTimeout(openTimer);
    // A control not yet seen, as one focused in the task that opens its
    // popover at opacity 0, shows no tip.
    if (!present(el)) {
      return;
    }
    if (!write(el)) {
      return;
    }
    shownFor = el;
    opened = how;
    tip.toggleAttribute("data-passive", how === "caller");
    seen.observe(el);
    // A MutationObserver does not enter a shadow tree, an end event does
    // not leave one, and a shadow root's own observer misses its host's
    // removal, so every tree the control is drawn through, an open root's
    // slot included, is observed and heard. gone() writes nothing while the
    // control stays, and close() disconnects it first, so no write loops.
    ends?.abort();
    ends = new AbortController();
    for (const root of trees(el)) {
      tree.observe(root, { childList: true, subtree: true, attributes: true });
      for (const type of ["transitionend", "transitioncancel", "animationend", "animationcancel"]) {
        root.addEventListener(type, gone, { capture: true, signal: ends.signal });
      }
    }
    watch.observe(el, {
      attributes: true,
      attributeFilter: ["data-cp-tip", "aria-label", "aria-labelledby"],
      childList: true,
      characterData: true,
      subtree: true,
    });
    const d = described(el);
    if (d !== el) {
      watch.observe(d, { attributes: true, attributeFilter: ["aria-label", "aria-labelledby"] });
    }
    if (tip.matches(":popover-open")) {
      // Shown again, so it stays above a modal that opened after it.
      tip.hidePopover();
    }
    // The tips outlive a page replacing its body's children, which takes
    // the tip with them; showPopover throws on a disconnected popover.
    if (!tip.isConnected) {
      doc.body.append(tip);
    }
    const open = (): void => {
      tip.showPopover({ source: el });
    };
    try {
      open();
    } catch (e) {
      // A menu that closes gives its opener the focus while the browser still
      // closes it, and the browser opens no other popover in that moment.
      if (!(e instanceof windowOf(tip).DOMException && e.name === "InvalidStateError")) {
        throw e;
      }
      openTimer = setTimeout(open);
    }
  };
  // A rest of the pointer is a length of time, so a timer measures it. A
  // tip the keys or a press showed stays until blur, a press or Escape, so
  // no rest replaces it.
  const rest = (el: HTMLElement): void => {
    if (el === restingOn || (shownFor !== null && opened !== "mouse")) {
      return;
    }
    hear(el);
    restOn(el, () => {
      show(el, "mouse");
    });
  };
  /** The mouse is over the shown control or the tip: the tip stays, and no
   *  control the mouse crossed on the way takes it over. */
  const over = (): void => {
    clearTimeout(leaveTimer);
    unrest();
  };
  /** Whether the mouse is in the gap between the shown control and the
   *  tip, above or flipped below it, on its way from one to the other. */
  const between = (el: HTMLElement): boolean => {
    if (mouseAt === null) {
      return false;
    }
    const c = el.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const { x, y } = mouseAt;
    const top = t.bottom <= c.top ? t.bottom : c.bottom;
    const bottom = t.bottom <= c.top ? c.top : t.top;
    return (
      x >= Math.min(c.left, t.left) && x <= Math.max(c.right, t.right) && y > top && y < bottom
    );
  };
  /** The mouse left the shown control or the tip. Only a tip the mouse
   *  showed hides for it, once the mouse has been over neither, nor in
   *  the gap between them, for the grace token's wait (WCAG 1.4.13). */
  const left = (): void => {
    if (shownFor !== null && opened === "mouse") {
      clearTimeout(leaveTimer);
      leaveTimer = setTimeout(() => {
        if (shownFor !== null && between(shownFor)) {
          left();
        } else {
          close();
        }
      }, graceMs(doc));
    }
  };
  const gone = (): void => {
    if (shownFor !== null && !present(shownFor)) {
      hide();
    }
  };
  anchored.set(doc, (anchor, words) => {
    if (words === "") {
      if (shownFor === anchor) {
        hide();
      }
      return;
    }
    // While it shows, the watch rewrites its words with no fade.
    anchor.dataset["cpTip"] = words;
    if (shownFor !== anchor || !tip.matches(":popover-open")) {
      show(anchor, "caller");
    }
  });

  // Inside a stretched row action no boundary event tells its row's parts
  // apart, so the mouse's moves there aim at the part under it.
  let aimed: HTMLElement | null = null;
  const aim = (el: HTMLElement | null): void => {
    if (el === aimed) {
      return;
    }
    if (aimed !== null && aimed === shownFor) {
      left();
    } else if (aimed !== null && aimed === restingOn) {
      unrest();
    }
    aimed = el;
    if (el !== null && el === shownFor) {
      over();
    } else if (el !== null) {
      rest(el);
    }
  };

  const on = { capture: true, signal };
  const at = (e: Event): EventTarget | undefined => e.composedPath()[0];
  doc.addEventListener(
    "pointermove",
    (e) => {
      gone();
      if (e.pointerType === "mouse") {
        mouseAt = { x: e.clientX, y: e.clientY };
      }
      const stretch = stretchOf(e);
      if (e.pointerType === "mouse" && stretch !== null) {
        aim(pointed(stretch, e));
      }
    },
    { ...on, passive: true },
  );
  doc.addEventListener(
    "pointerover",
    (e) => {
      gone();
      if (e.pointerType !== "mouse") {
        return;
      }
      mouseAt = { x: e.clientX, y: e.clientY };
      const t = at(e);
      if (isNode(t) && tip.contains(t)) {
        over();
        return;
      }
      const stretch = stretchOf(e);
      if (stretch !== null) {
        aim(pointed(stretch, e));
        return;
      }
      const el = target(e);
      if (el !== null && el === shownFor) {
        over();
      } else if (el !== null) {
        rest(el);
      }
    },
    on,
  );
  // pointerleave fires for each element the mouse leaves, by the engine's
  // own hit test, and does not bubble, so this capture listener hears it
  // for the control and the tip. It does not leave a shadow tree either,
  // so rest() has each shadow root on a control's host chain hear it too.
  const onLeave = (e: Event): void => {
    gone();
    if (!isPointerEvent(e) || e.pointerType !== "mouse") {
      return;
    }
    const t = at(e);
    mouseAt = t === doc.documentElement ? null : { x: e.clientX, y: e.clientY };
    if (t === restingOn) {
      unrest();
    }
    if (shownFor !== null && (t === shownFor || t === tip)) {
      left();
    }
    if (isElement(t) && t.matches(STRETCH)) {
      aim(null);
    }
  };
  doc.addEventListener("pointerleave", onLeave, on);
  const heard = new WeakSet<ShadowRoot>();
  const hear = (el: HTMLElement): void => {
    for (let r = el.getRootNode(); isShadowRoot(r); r = r.host.getRootNode()) {
      if (!heard.has(r)) {
        heard.add(r);
        r.addEventListener("pointerleave", onLeave, on);
      }
    }
  };
  doc.addEventListener(
    "focusin",
    (e) => {
      gone();
      // The focused control may sit inside the tipped one, as a radio in
      // its label. Safari's arrow move between radios misses :focus-visible;
      // radio-focus marks it, and its capture listener runs before this one
      // because installTooltips installs it first.
      const el = target(e);
      const focused = at(e);
      if (
        el !== null &&
        isElement(focused) &&
        focused.matches(":focus-visible, [data-cp-focus-ring]")
      ) {
        spoil();
        show(el, "keys");
      }
    },
    on,
  );
  doc.addEventListener(
    "focusout",
    (e) => {
      gone();
      // A tap on the tip moves the focus off its toggle in Chromium and
      // Firefox and not in WebKit, so only a tip focus showed hides on blur.
      if (opened === "keys" && target(e) === shownFor) {
        hide();
      }
    },
    on,
  );
  doc.addEventListener(
    "keydown",
    (e) => {
      gone();
      spoil();
      // Escape also cancels a tip still waiting on the mouse's rest. The tip of
      // a toggle takes the key for itself, so the dialog round it stays.
      if (e.key === "Escape") {
        if (shownFor?.dataset["cpTipToggle"] !== undefined) {
          e.preventDefault();
        }
        hide();
      }
    },
    on,
  );
  // A press toggles at the click the engine makes for it, so the engine's
  // own rules (slop, long press, capture, a lift off the control) decide
  // what a press is (WCAG 2.5.2). Chromium sends a tap's click a task or a
  // frame after the lift, so the press waits until the next press or its
  // pointercancel. WebKit's touch click says "mouse", id 1. Another contact,
  // a pen's barrel or eraser, a long press's contextmenu, a key or a
  // keyboard focus move spoils it. `from` is the tip, the tipped control it
  // began on, or null: a click on another control is not this press's.
  let press: {
    readonly id: number;
    readonly type: string;
    readonly from: "tip" | HTMLElement | null;
    ok: boolean;
  } | null = null;
  const contacts = new Set<number>();
  const spoil = (): void => {
    if (press !== null) {
      press.ok = false;
    }
  };
  doc.addEventListener(
    "pointerdown",
    (e) => {
      gone();
      const t = at(e);
      const el = target(e);
      const onTip = isNode(t) && tip.contains(t);
      if (e.pointerType === "mouse") {
        press = { id: e.pointerId, type: "mouse", from: onTip ? "tip" : el, ok: e.button === 0 };
        contacts.clear();
        const kept = shownFor !== null && (opened === "keys" || opened === "caller");
        if (!onTip && el?.matches(TOGGLE) !== true && !kept) {
          hide();
        }
        return;
      }
      if (e.pointerType === "") {
        return;
      }
      if (contacts.size > 0) {
        spoil();
      } else {
        press = {
          id: e.pointerId,
          type: e.pointerType,
          from: onTip ? "tip" : toggles(el) ? el : null,
          ok: e.button === 0,
        };
      }
      contacts.add(e.pointerId);
    },
    on,
  );
  doc.addEventListener(
    "pointerup",
    (e) => {
      gone();
      contacts.delete(e.pointerId);
      const p = press;
      if (p?.id !== e.pointerId) {
        return;
      }
      // A mouse lifted off where it pressed clicks nothing there.
      if (p.type === "mouse") {
        if (target(e) !== p.from) {
          press = null;
        }
        return;
      }
      // A finger's or pen's press that begins off the tip and every toggle
      // hides the tip at its lift: WebKit clicks no plain element for a tap.
      if (p.ok && p.from === null) {
        hide();
      }
    },
    on,
  );
  doc.addEventListener(
    "pointercancel",
    (e) => {
      contacts.delete(e.pointerId);
      if (press?.id === e.pointerId) {
        press = null;
      }
    },
    on,
  );
  doc.addEventListener("contextmenu", spoil, on);
  doc.addEventListener(
    "click",
    (e) => {
      gone();
      const el = target(e);
      const p = press;
      if (
        p !== null &&
        e.isTrusted &&
        (e.pointerType === "mouse" || (e.pointerType === p.type && e.pointerId === p.id))
      ) {
        press = null;
        if (!p.ok || p.from !== el || contacts.size > 0 || el === null) {
          return;
        }
        if (p.type !== "mouse") {
          if (toggles(el)) {
            if (el === shownFor) {
              hide();
            } else {
              show(el, "press");
            }
          }
        } else if (el.matches(TOGGLE)) {
          // A mouse click keeps a tip its rest showed and leaves one focus showed.
          if (el !== shownFor || opened === "mouse") {
            show(el, "press");
          } else if (opened === "press") {
            hide();
          }
        }
        return;
      }
      // Another finger's or pen's click is no press's of its own.
      if (e.isTrusted && (e.pointerType === "touch" || e.pointerType === "pen")) {
        return;
      }
      // Enter and Space click a toggle with no press, as does a screen
      // reader that clicks without pointer events.
      if (el?.matches(TOGGLE) !== true) {
        return;
      }
      if (el === shownFor) {
        hide();
      } else {
        show(el, "keys");
      }
    },
    on,
  );
  signal.addEventListener(
    "abort",
    () => {
      hide();
      tip.remove();
      anchored.delete(doc);
      restDelays.delete(doc);
    },
    { once: true },
  );
}

/**
 * @internal Shows `words` at once in the page's tip, placed on `anchor`, for
 * a caller that draws its own pointing, as a chart's selection does. The
 * pointer passes through the tip. The caller says the words itself, so its
 * anchor is `aria-hidden`. The tip stays until this is called with empty
 * words, another tip shows, Escape, or a tap. Needs installTipsFor(anchor).
 */
export function anchorTip(anchor: HTMLElement, words: string): void {
  anchored.get(anchor.ownerDocument)?.(anchor, words);
}

type Tips = ReturnType<typeof shared<{ readonly delay?: number }>>;
const pages = new WeakMap<Document, Tips>();

function tipsIn(doc: Document): Tips {
  let page = pages.get(doc);
  if (page === undefined) {
    page = shared<{ readonly delay?: number }>((signal, o) => {
      listen(doc, signal, o.delay ?? 500);
    });
    pages.set(doc, page);
  }
  return page;
}

/** @internal installTooltips for the document `node` is in, for an element
 *  module whose element may be in a same-origin frame's document. A frame's
 *  tips run without radio-focus, which serves this module's document. */
export function installTipsFor(node: Node, options: TooltipOptions = {}): void {
  const doc = node.ownerDocument ?? document;
  if (doc === document) {
    installTooltips(options);
  } else {
    tipsIn(doc).install(options);
  }
}

/**
 * Starts the tips, once for the page however many parts of it call this.
 * They stay until every caller's signal has aborted; a caller with no
 * signal holds them for the page's life. The first call's `delay` holds.
 * It installs `@cplieger/ui/radio-focus` under the same signal.
 */
export function installTooltips(options: TooltipOptions = {}): void {
  installRadioFocus(options.signal === undefined ? {} : { signal: options.signal });
  tipsIn(document).install(options);
}
