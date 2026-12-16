/**
 * menu.ts — the WAI-ARIA menu button over a native popover
 * (https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/). Every button whose
 * `popovertarget` or `commandfor` names the `role="menu"` popover opens it,
 * and an automatic popover closes on Escape and on a press outside by
 * itself, returning focus to the button. `enhanceMenu()` adds what the
 * platform lacks: one call for every button that opens the menu, the menu
 * placed by the one pressed, focus on the first item as it opens, the arrow
 * keys, Home, End and typeahead among the items, check and radio items that
 * keep it open, closing once an item is chosen, and the Escape and outside
 * press a `popover="manual"` menu lacks. `enhanceContextMenu()` opens one at
 * the pointer instead, and one manual menu can take both.
 * @module
 */

import { showPopoverAt } from "../anchor/anchor.js";
import { holdPopup } from "../popup/popup.js";
import { toggleId } from "../../core/aria-list/aria-list.js";
import { shared, until } from "../../core/lifetime/lifetime.js";
import { ensureId, setAttr } from "../../core/tree/tree.js";
import { isElement, isNode, isPointerEvent, isShadowRoot, isTag } from "../../core/realm/realm.js";

/** What `enhanceMenu` calls back, and the signal that undoes it. */
export interface MenuOptions {
  /** The person chose an item: a `menuitem` after the menu closed, a
   *  `menuitemcheckbox` or `menuitemradio` after its `aria-checked` changed,
   *  with the menu still open. `opener` is the element that opened it: the
   *  button pressed, or for a context menu the element pressed; null when
   *  a script opened it. */
  readonly onSelect?: (item: HTMLElement, opener: Element | null) => void;
  /** Runs with the opener before the menu shows, so the host can fill or
   *  hide items for it; a hidden item stays hidden until a later call
   *  shows it. */
  readonly onOpen?: (opener: Element) => void;
  /** Ends the enhancement: removes its listeners and ARIA, and closes the
   *  menu if this enhancement opened it. */
  readonly signal?: AbortSignal;
}

const ITEM = '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]';
/** Typed characters within this long of each other make one search. */
const TYPEAHEAD_MS = 500;
const disabled = (item: Element): boolean => item.getAttribute("aria-disabled") === "true";

function hide(menu: HTMLElement): void {
  if (menu.matches(":popover-open")) {
    menu.hidePopover();
  }
}

const itemsOf = (menu: HTMLElement): HTMLElement[] =>
  [...menu.querySelectorAll<HTMLElement>(ITEM)].filter((i) => !i.hidden);

/** What a copied split item needs from its caret menu's enhancement. */
interface Enhanced {
  /** Makes `opener` the menu's opener, as a press would, without opening it. */
  readonly take: (opener: HTMLElement) => void;
  readonly onOpen: ((opener: Element) => void) | undefined;
}

const enhanced = new WeakMap<HTMLElement, Enhanced>();

const ROW = ".cp-list-row, tr";
const PRIMARY = '[data-part="primary"]';

/** A copy of a row's primary in a menu, and what choosing it presses. */
interface Copy {
  readonly source: HTMLElement;
  /** For a split's caret item, the row's caret and its menu. */
  readonly caret: { readonly button: HTMLElement; readonly menu: HTMLElement } | null;
}

const copies = new WeakMap<Element, Copy>();
const drawn = new WeakMap<HTMLElement, readonly Element[]>();

function nameOf(el: Element): string {
  const label = el.getAttribute("aria-label");
  if (label !== null) {
    return label;
  }
  const root = el.getRootNode() as Document | ShadowRoot;
  const by = (el.getAttribute("aria-labelledby") ?? "")
    .split(/\s+/)
    .map((id) => (id === "" ? "" : (root.getElementById(id)?.textContent ?? "")))
    .join(" ");
  return (by.trim() === "" ? el.textContent : by).replace(/\s+/g, " ").trim();
}

function menuOf(caret: Element): HTMLElement | null {
  const id = caret.getAttribute("popovertarget") ?? caret.getAttribute("commandfor");
  const root = caret.getRootNode() as Document | ShadowRoot;
  return id === null ? null : root.getElementById(id);
}

/** A menu item standing for `source`, a button, a link or a menu item. */
function copyOf(source: HTMLElement, caret: Copy["caret"]): HTMLElement {
  const link = isTag(source, "a") && source.hasAttribute("href");
  const item = source.ownerDocument.createElement(link ? "a" : "button");
  item.className = "cp-list-row";
  item.setAttribute("role", "menuitem");
  if (link) {
    for (const a of ["href", "rel", "target"]) {
      const v = source.getAttribute(a);
      if (v !== null) {
        item.setAttribute(a, v);
      }
    }
  } else {
    item.setAttribute("type", "button");
  }
  const icon = source.querySelector(":scope > .cp-icon:not([data-part])");
  if (icon !== null) {
    item.append(icon.cloneNode(true));
  }
  item.append(nameOf(source));
  if (source.matches(":disabled") || disabled(source)) {
    item.setAttribute("aria-disabled", "true");
  }
  copies.set(item, { source, caret });
  return item;
}

function clearCopy(menu: HTMLElement): void {
  for (const n of drawn.get(menu) ?? []) {
    n.remove();
  }
  drawn.delete(menu);
}

/** Draws at the top of `menu` the primary of the row `opener` sits in,
 *  while that row hides it: the primary's item, a split's caret items as
 *  that row's caret would show them, then a rule. */
function drawCopy(menu: HTMLElement, opener: Element): void {
  clearCopy(menu);
  const row = opener.closest(ROW);
  const primary = row?.querySelector<HTMLElement>(PRIMARY);
  if (primary?.closest(ROW) !== row || primary.contains(opener) || primary.checkVisibility()) {
    return;
  }
  const doc = menu.ownerDocument;
  const nodes: Element[] = [];
  if (primary.matches(".cp-split")) {
    const button = primary.querySelector<HTMLElement>("[popovertarget], [commandfor]");
    const main = primary.querySelector<HTMLElement>(":scope > :is(button, a[href])");
    if (main === null || main === button) {
      return;
    }
    nodes.push(copyOf(main, null));
    const caretMenu = button === null ? null : menuOf(button);
    const caret = button === null || caretMenu === null ? null : { button, menu: caretMenu };
    if (caret !== null) {
      enhanced.get(caret.menu)?.onOpen?.(caret.button);
    }
    const items = caret === null || !enhanced.has(caret.menu) ? [] : itemsOf(caret.menu);
    if (caret !== null && items.length > 0) {
      const group = doc.createElement("div");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", nameOf(caret.menu));
      group.append(...items.map((i) => copyOf(i, caret)));
      nodes.push(doc.createElement("hr"), group);
    }
  } else {
    nodes.push(copyOf(primary, null));
  }
  nodes.push(doc.createElement("hr"));
  menu.prepend(...nodes);
  drawn.set(menu, nodes);
}

/** One enhancement of a menu: who hears a choice, and what it gives up
 *  when another enhancement or a script opens the menu. */
interface Owner {
  readonly onSelect: ((item: HTMLElement) => void) | undefined;
  /** Whether a press on `node` belongs to this opening, as its opener does. */
  readonly holds: (node: Node) => boolean;
  /** Whether the opening `e` announces is this enhancement's own. */
  readonly opens: (e: ToggleEvent) => boolean;
  readonly release: () => void;
}

// A row menu that a ⋯ button and a right click both open is enhanced twice
// but has one set of item listeners, so a key moves once and a check
// toggles once; the enhancement that opened it last hears the choice.
const owners = new WeakMap<HTMLElement, Owner>();
const wirings = new WeakMap<HTMLElement, ReturnType<typeof shared>>();

function own(menu: HTMLElement, owner: Owner): void {
  const was = owners.get(menu);
  if (was !== owner) {
    was?.release();
    owners.set(menu, owner);
  }
}

/** Keys, typeahead, choosing, and the dismissal a manual popover lacks. */
function listenItems(menu: HTMLElement, signal: AbortSignal): void {
  const listen = { signal };
  const capture = { capture: true, signal };
  let typed = "";
  let typedAt = -Infinity;

  menu.addEventListener(
    "keydown",
    (e) => {
      const list = itemsOf(menu);
      const active = e.composedPath()[0];
      const at = list.findIndex((i) => i === active);
      const go = (i: number): void => {
        list[(i + list.length) % list.length]?.focus();
      };
      if (e.key === "ArrowDown") {
        go(at + 1);
      } else if (e.key === "ArrowUp") {
        go(at < 0 ? -1 : at - 1);
      } else if (e.key === "Home") {
        go(0);
      } else if (e.key === "End") {
        go(-1);
      } else if (e.key === "Tab") {
        hide(menu);
        return;
      } else if (e.key === "Escape" && menu.popover === "auto") {
        hide(menu);
      } else if (e.key.length === 1 && /\S/.test(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const k = e.key.toLowerCase();
        typed = e.timeStamp - typedAt < TYPEAHEAD_MS ? typed + k : k;
        typedAt = e.timeStamp;
        // One letter, or the same letter again, steps to the next item it
        // starts; a longer word keeps the current item while it still matches.
        const cycling = typed === k.repeat(typed.length / k.length);
        const word = cycling ? k : typed;
        const from = cycling ? at + 1 : Math.max(at, 0);
        const next = [...list.slice(from), ...list.slice(0, from)].find((i) =>
          i.textContent.trim().toLowerCase().startsWith(word),
        );
        next?.focus();
      } else {
        return;
      }
      e.preventDefault();
    },
    listen,
  );

  menu.addEventListener(
    "click",
    (e) => {
      const t = e.target;
      const item = isElement(t) ? t.closest<HTMLElement>(ITEM) : null;
      if (item === null || !menu.contains(item)) {
        return;
      }
      if (disabled(item)) {
        e.preventDefault();
        return;
      }
      const onSelect = owners.get(menu)?.onSelect;
      const role = item.getAttribute("role");
      if (role === "menuitemcheckbox") {
        item.setAttribute("aria-checked", String(item.getAttribute("aria-checked") !== "true"));
        onSelect?.(item);
        return;
      }
      if (role === "menuitemradio") {
        const group = item.closest('[role="group"]') ?? menu;
        for (const r of group.querySelectorAll('[role="menuitemradio"]')) {
          setAttr(r, "aria-checked", String(r === item));
        }
        onSelect?.(item);
        return;
      }
      // A click gives a button no focus in Safari, so the chosen item takes
      // it for the close to give back (https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/button#clicking_and_focus).
      item.focus({ preventScroll: true });
      hide(menu);
      const copy = copies.get(item);
      if (copy !== undefined && !isTag(item, "a")) {
        if (copy.caret !== null) {
          enhanced.get(copy.caret.menu)?.take(copy.caret.button);
        }
        copy.source.click();
      }
      onSelect?.(item);
    },
    listen,
  );

  menu.addEventListener(
    "beforetoggle",
    (e) => {
      const o = owners.get(menu);
      if (e.newState === "open" && o?.opens(e) === false) {
        o.release();
      }
    },
    listen,
  );
  menu.addEventListener(
    "toggle",
    (e) => {
      if (e.newState === "closed" && !menu.matches(":popover-open")) {
        clearCopy(menu);
      } else if (e.newState === "open" && !menu.matches(":focus-within")) {
        itemsOf(menu)[0]?.focus();
      }
    },
    listen,
  );
  // An auto popover closes itself on Escape and on a press outside; a
  // manual one, as a context menu must be, gets both here. Armed now, never
  // on a timer: a busy page starves timers, and a menu whose dismissal waits
  // behind them ignores Escape.
  const manualOpen = (): boolean => menu.popover === "manual" && menu.matches(":popover-open");
  const doc = menu.ownerDocument;
  doc.addEventListener(
    "pointerdown",
    (e) => {
      const t = e.composedPath()[0];
      if (manualOpen() && isNode(t) && !menu.contains(t) && owners.get(menu)?.holds(t) !== true) {
        hide(menu);
      }
    },
    capture,
  );
  doc.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && manualOpen()) {
        e.preventDefault();
        hide(menu);
      }
    },
    capture,
  );
}

/** Starts `menu`'s one set of item listeners, held until every
 *  enhancement's signal has aborted; `owner` answers for it until another
 *  enhancement opens it, unless one already does. */
function wireItems(menu: HTMLElement, owner: Owner, signal: AbortSignal | undefined): void {
  let wiring = wirings.get(menu);
  if (wiring === undefined) {
    wiring = shared((s) => {
      listenItems(menu, s);
    });
    wirings.set(menu, wiring);
  }
  wiring.install(signal === undefined ? {} : { signal });
  if (!owners.has(menu)) {
    owners.set(menu, owner);
  }
}

/** Ends `owner`'s hold on `menu`, closing it if `owner` opened it. */
function disown(menu: HTMLElement, owner: Owner): void {
  if (owners.get(menu) === owner) {
    owners.delete(menu);
    hide(menu);
    clearCopy(menu);
  }
}

/**
 * Enhances the `role="menu"` popover `menu` once for every element whose
 * `popovertarget` or `commandfor` names it, rows added later included, so
 * one menu serves every row; it sits by the opener pressed. An item with
 * `aria-disabled="true"` takes focus but cannot be chosen. Opened from a
 * row that hides its `[data-part="primary"]`, it draws that primary first
 * until it closes, and choosing the copy presses the row's own control.
 */
export function enhanceMenu(menu: HTMLElement, options: MenuOptions = {}): void {
  const { onOpen, onSelect, signal } = options;
  if (signal?.aborted === true) {
    return;
  }
  const listen = until(signal);
  const capture = until(signal, true);
  const id = ensureId(menu, "menu");
  holdPopup(menu, signal);
  // A menu built before it joins the document listens on its document.
  const tree = menu.getRootNode();
  const root = isShadowRoot(tree) ? tree : menu.ownerDocument;
  const OPENER = `[popovertarget="${CSS.escape(id)}"], [commandfor="${CSS.escape(id)}"]`;
  const openerOf = (t: EventTarget | null): HTMLElement | null => {
    const b = isElement(t) ? t.closest<HTMLElement>(OPENER) : null;
    return b === null || menu.contains(b) ? null : b;
  };
  const mark = (b: Element): void => {
    setAttr(b, "aria-haspopup", "menu");
    toggleId(b, "aria-controls", id, true);
    if (!b.hasAttribute("aria-expanded")) {
      b.setAttribute("aria-expanded", "false");
    }
  };
  for (const b of root.querySelectorAll(OPENER)) {
    mark(b);
  }
  let opener: HTMLElement | null = null;
  let focusLast = false;
  const me: Owner = {
    onSelect:
      onSelect === undefined
        ? undefined
        : (item) => {
            onSelect(item, opener);
          },
    holds: (node) => isElement(node) && openerOf(node) !== null,
    opens: (e) => opener !== null && e.source === opener,
    release: () => {
      if (opener !== null) {
        setAttr(opener, "aria-expanded", "false");
      }
      opener = null;
    },
  };
  // The opener pressed last owns the menu: only it reads as expanded, and
  // the menu sits by it.
  const take = (b: HTMLElement): void => {
    if (opener !== null && opener !== b) {
      setAttr(opener, "aria-expanded", "false");
    }
    mark(b);
    opener = b;
    own(menu, me);
    onOpen?.(b);
    drawCopy(menu, b);
  };
  enhanced.set(menu, { take, onOpen });

  // An opener added later is named one as focus or a press reaches it.
  root.addEventListener(
    "focusin",
    (e) => {
      const b = openerOf(e.target);
      if (b !== null) {
        mark(b);
      }
    },
    capture,
  );
  // A click runs before the opener's default action opens the popover.
  root.addEventListener(
    "click",
    (e) => {
      const b = openerOf(e.target);
      if (b !== null) {
        take(b);
      }
    },
    capture,
  );
  // Enter and Space open by the button's own click; the arrows open it too,
  // ArrowUp with focus on the last item.
  root.addEventListener(
    "keydown",
    (e) => {
      const ke = e as KeyboardEvent;
      const b = openerOf(ke.target);
      if (b === null || (ke.key !== "ArrowDown" && ke.key !== "ArrowUp")) {
        return;
      }
      ke.preventDefault();
      take(b);
      focusLast = ke.key === "ArrowUp";
      if (menu.matches(":popover-open")) {
        (focusLast ? itemsOf(menu).at(-1) : itemsOf(menu)[0])?.focus();
        focusLast = false;
      } else {
        menu.showPopover({ source: b });
      }
    },
    capture,
  );
  // A script opening has no press to take its opener on: its source names it.
  menu.addEventListener(
    "beforetoggle",
    (e) => {
      const b = e.newState === "open" ? openerOf(e.source) : null;
      if (b !== null && b !== opener) {
        take(b);
      }
    },
    listen,
  );
  menu.addEventListener(
    "toggle",
    (e) => {
      if (owners.get(menu) === me) {
        const open = e.newState === "open";
        if (opener !== null) {
          setAttr(opener, "aria-expanded", String(open));
        }
        if (open && focusLast) {
          itemsOf(menu).at(-1)?.focus();
        }
      }
      focusLast = false;
    },
    listen,
  );
  wireItems(menu, me, signal);

  signal?.addEventListener(
    "abort",
    () => {
      disown(menu, me);
      if (enhanced.get(menu)?.take === take) {
        enhanced.delete(menu);
      }
      for (const b of root.querySelectorAll(OPENER)) {
        toggleId(b, "aria-controls", id, false);
        for (const a of ["aria-haspopup", "aria-expanded"]) {
          b.removeAttribute(a);
        }
      }
    },
    { once: true },
  );
}

/** How far a press may travel on each axis, in CSS pixels, and still count
 *  as held still. */
export const PRESS_SLOP_PX = 10;

/** Whether a press that travelled `dx` and `dy` CSS pixels from where it
 *  started is still: at most `PRESS_SLOP_PX` on each axis. A host that tells
 *  a tap from a press in the same zone asks this, so the two agree. */
export const isStill = (dx: number, dy: number): boolean =>
  Math.abs(dx) <= PRESS_SLOP_PX && Math.abs(dy) <= PRESS_SLOP_PX;

/** One press that would open a context menu, as `decline` is asked about it. */
export interface ContextPress {
  /** The element pressed, inside an open shadow root too; for a keyboard,
   *  the focused element. */
  readonly target: Element;
  /** Where the menu would open, in viewport pixels. */
  readonly x: number;
  readonly y: number;
  /** "mouse", "pen" or "touch", or "" for a keyboard or assistive technology;
   *  a pointer of another type reads "mouse", and a `contextmenu` that is no
   *  `PointerEvent` (iOS Safari) reads as the touch held in the zone, if any,
   *  else "mouse". */
  readonly pointerType: "mouse" | "pen" | "touch" | "";
  /** The pointer's id, -1 for a keyboard. */
  readonly pointerId: number;
}

/** How `enhanceContextMenu` takes a press: `touch` is required. */
export interface ContextMenuOptions extends MenuOptions {
  /** When a touch press opens the menu. Required: a zone of selectable
   *  text that fell through to "hold" would lose native selection. */
  readonly touch: "hold" | "release";
  /** How long a still finger counts as a hold, in ms; under "release" the
   *  menu opens only for a press strictly longer. Default 500. */
  readonly hold?: number;
  /** Asked as the menu is about to open; true leaves the press to the
   *  platform: no menu, and the browser's own default goes ahead. */
  readonly decline?: (press: ContextPress) => boolean;
}

/** A press here keeps the platform's menu: a link's, or an editable field's. */
const PLATFORM = ":any-link, :read-write";

/** The element `e` pressed, inside any open shadow tree, which `e.target`
 *  names only by its host; null for a press on or in a `PLATFORM` element. */
function pressedBy(e: Event): Element | null {
  const path = e.composedPath();
  const t = path[0];
  return isElement(t) && !path.some((n) => isElement(n) && n.matches(PLATFORM)) ? t : null;
}

/** The press `e` makes on `target`, at the point `menu` would open, while the
 *  touch `held` is down in the zone, if any. */
function pressOf(
  e: MouseEvent,
  target: Element,
  menu: HTMLElement,
  held: number | null,
): ContextPress {
  const p = isPointerEvent(e) ? e : null;
  // A keyboard's contextmenu has pointerType "" and pointerId -1
  // (https://www.w3.org/TR/pointerevents/#click-auxclick-and-contextmenu);
  // Blink sends it as a mouse with no button, at the focused element's centre
  // (https://raw.githubusercontent.com/chromium/chromium/main/third_party/blink/renderer/core/input/event_handler.cc,
  // EventHandler::ShowNonLocatedContextMenu).
  if (p !== null && (p.pointerType === "" || (p.pointerType === "mouse" && p.button === -1))) {
    const box = target.getBoundingClientRect();
    const x = menu.matches(":dir(rtl)") ? box.right : box.left;
    return { target, x, y: box.bottom, pointerType: "", pointerId: -1 };
  }
  // iOS Safari's contextmenu is no PointerEvent
  // (https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/Element.json,
  // contextmenu_event.type_pointerevent), so one during a held touch is that touch's.
  const type = p === null ? (held === null ? "mouse" : "touch") : p.pointerType;
  return {
    target,
    x: e.clientX,
    y: e.clientY,
    pointerType: type === "pen" || type === "touch" ? type : "mouse",
    pointerId: p?.pointerId ?? held ?? 1,
  };
}

/**
 * Opens the `role="menu"` popover `menu` (`popover="manual"`) once per press in `zone`: at the
 * pointer on a right click, a pen's barrel button or a Control-click, at the focused element's
 * box on the menu key, on a touch as `touch` decides, and on a pen's long press under "hold".
 * It calls `onOpen` with the element pressed, draws its row's hidden primary first, and
 * swallows the click that ends the press. A link, an editable field or a press `decline`
 * refuses keeps the platform's menu. Without a valid `touch` it throws a `TypeError`.
 */
export function enhanceContextMenu(
  zone: HTMLElement,
  menu: HTMLElement,
  options: ContextMenuOptions,
): void {
  // A JavaScript caller can omit options or pass any touch.
  const touch: unknown = (options as Partial<ContextMenuOptions> | undefined)?.touch;
  if (touch !== "hold" && touch !== "release") {
    throw new TypeError('enhanceContextMenu: touch must be "hold" or "release"');
  }
  const { onOpen, onSelect, signal, decline } = options;
  if (signal?.aborted === true) {
    return;
  }
  const holdMs = options.hold ?? 500;
  const listen = until(signal);
  const capture = until(signal, true);
  let pressed: Element | null = null;
  let opening = false;
  const me: Owner = {
    onSelect:
      onSelect === undefined
        ? undefined
        : (item) => {
            onSelect(item, pressed);
          },
    holds: () => false,
    opens: () => opening,
    release: () => {
      pressed = null;
    },
  };
  const open = (x: number, y: number, at: Element): void => {
    onOpen?.(at);
    drawCopy(menu, at);
    pressed = at;
    own(menu, me);
    // beforetoggle fires inside showPopover, so the flag spans it exactly.
    opening = true;
    try {
      showPopoverAt(menu, x, y);
    } finally {
      opening = false;
    }
    menu.querySelector<HTMLElement>(ITEM)?.focus();
  };

  interface Press {
    settled: "opened" | "declined" | null;
  }
  // The zone's latest pointer press, from its pointerdown to the next one in
  // its document, so a contextmenu or click that comes after its lift still finds it.
  let press: Press | null = null;
  /**
   * A touch held still, from its pointerdown until it lifts, moves off, is
   * cancelled, or another press starts in the zone.
   */
  let held: {
    readonly p: ContextPress;
    readonly mine: Press;
    readonly at: number;
    readonly roots: ShadowRoot[];
    readonly selection: readonly unknown[];
    alone: boolean;
  } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const drop = (): void => {
    clearTimeout(timer);
    held = null;
  };
  const doc = zone.ownerDocument;
  /** The selection's ends, inside `roots` too: anchorNode and focusNode stop at
   *  the document tree (https://w3c.github.io/selection-api/#dom-selection-anchornode). */
  const selection = (roots: ShadowRoot[]): unknown[] => {
    const r = doc.getSelection()?.getComposedRanges({ shadowRoots: roots })[0];
    return [r?.startContainer, r?.startOffset, r?.endContainer, r?.endOffset];
  };
  /** Whether the menu opens for `p`, settling `mine`, the press it ends. */
  const decide = (p: ContextPress, mine: Press | null): boolean => {
    clearTimeout(timer);
    const opens = decline?.(p) !== true;
    if (mine !== null) {
      mine.settled = opens ? "opened" : "declined";
    }
    return opens;
  };
  zone.addEventListener(
    "contextmenu",
    (e) => {
      const t = pressedBy(e);
      if (t === null) {
        return;
      }
      const p = pressOf(e, t, menu, held?.p.pointerId ?? null);
      const mine = p.pointerType === "" ? null : press;
      // A pen's long press comes with no button, its barrel button's with 2
      // (https://raw.githubusercontent.com/chromium/chromium/main/third_party/blink/renderer/core/input/gesture_manager.cc,
      // GestureManager::SendContextMenuEventForGesture).
      const long = p.pointerType === "touch" || (p.pointerType === "pen" && e.button === -1);
      if (mine?.settled === "opened") {
        e.preventDefault();
      } else if (
        mine?.settled !== "declined" &&
        // Under "release" a long press's contextmenu stays the platform's:
        // Gecko selects the word only once it goes uncancelled
        // (https://raw.githubusercontent.com/mozilla-firefox/firefox/main/gfx/layers/apz/util/APZEventState.cpp,
        // APZEventState::FireContextmenuEvents).
        (!long || options.touch === "hold") &&
        decide(p, mine)
      ) {
        e.preventDefault();
        open(p.x, p.y, t);
      }
    },
    listen,
  );
  zone.addEventListener(
    "pointerdown",
    (e) => {
      drop();
      const mine: Press = { settled: null };
      press = mine;
      const t = pressedBy(e);
      if (e.pointerType !== "touch" || t === null) {
        return;
      }
      const { clientX: x, clientY: y, pointerId } = e;
      const p: ContextPress = { target: t, x, y, pointerType: "touch", pointerId };
      const roots = e.composedPath().filter(isShadowRoot);
      held = { p, mine, at: e.timeStamp, roots, selection: selection(roots), alone: e.isPrimary };
      if (options.touch === "hold") {
        // A hold is a length of time, so it is the one thing here a timer measures.
        timer = setTimeout(() => {
          if (decide(p, mine)) {
            open(x, y, t);
          }
        }, holdMs);
      }
    },
    listen,
  );
  // A press outside the zone ends its last one, unless a finger is held in
  // it, whose lift click is still to swallow; a second finger outside makes
  // a held one no lone press either.
  doc.addEventListener(
    "pointerdown",
    (e) => {
      if (held === null && !e.composedPath().includes(zone)) {
        press = null;
      }
      if (held !== null && e.pointerType === "touch" && e.pointerId !== held.p.pointerId) {
        held.alone = false;
      }
    },
    capture,
  );
  zone.addEventListener(
    "pointermove",
    (e) => {
      if (
        held?.p.pointerId === e.pointerId &&
        !isStill(e.clientX - held.p.x, e.clientY - held.p.y)
      ) {
        drop();
      }
    },
    listen,
  );
  zone.addEventListener(
    "pointerup",
    (e) => {
      const h = held;
      if (h?.p.pointerId !== e.pointerId) {
        return;
      }
      drop();
      // Timed by the events' own clock, the one a host telling a tap from a
      // press in this zone reads, so the two agree at `hold`.
      if (
        options.touch === "release" &&
        h.alone &&
        h.mine.settled === null &&
        e.timeStamp - h.at > holdMs &&
        isStill(e.clientX - h.p.x, e.clientY - h.p.y) &&
        selection(h.roots).every((v, i) => v === h.selection[i])
      ) {
        const p = { ...h.p, x: e.clientX, y: e.clientY };
        if (decide(p, h.mine)) {
          open(p.x, p.y, p.target);
        }
      }
    },
    listen,
  );
  zone.addEventListener(
    "pointercancel",
    (e) => {
      if (held?.p.pointerId === e.pointerId) {
        drop();
      }
    },
    listen,
  );
  // A keyboard's or a script's click has a detail of 0 and ends no press
  // (https://w3c.github.io/uievents/#event-type-click).
  zone.addEventListener(
    "click",
    (e) => {
      if (press?.settled === "opened" && e.detail > 0) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    capture,
  );
  if (options.touch === "hold") {
    zone.addEventListener(
      "selectstart",
      (e) => {
        if (held !== null) {
          e.preventDefault();
        }
      },
      listen,
    );
    // menu.css stops a hold here raising iOS's callout, which no event
    // cancels (https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/-webkit-touch-callout).
    zone.toggleAttribute("data-cp-context", true);
  }
  wireItems(menu, me, signal);
  signal?.addEventListener(
    "abort",
    () => {
      drop();
      zone.removeAttribute("data-cp-context");
      disown(menu, me);
    },
    { once: true },
  );
}
