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
import { shared, until } from "../../core/lifetime/lifetime.js";
import { ensureId, setAttr } from "../../core/tree/tree.js";
import { isElement, isNode, isShadowRoot, isTag } from "../../core/realm/realm.js";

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
    setAttr(b, "aria-controls", id);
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
        for (const a of ["aria-haspopup", "aria-controls", "aria-expanded"]) {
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

export interface ContextMenuOptions extends MenuOptions {
  /** How long a finger held still opens the menu, in ms. Default 500. */
  readonly hold?: number;
}

/**
 * Opens the `role="menu"` popover `menu`, marked `popover="manual"`, at the
 * pointer on a right click or a finger held still inside `zone`, and calls
 * `onOpen` with the element pressed so the host can fill the menu for it;
 * the menu draws that row's hidden primary first, as `enhanceMenu` does.
 * A press outside or Escape closes it; the hold selects no text, opens no
 * browser menu, and the lift that ends it clicks nothing.
 */
export function enhanceContextMenu(
  zone: HTMLElement,
  menu: HTMLElement,
  options: ContextMenuOptions = {},
): void {
  const { onOpen, onSelect, signal } = options;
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

  let held = false;
  let start: { x: number; y: number; at: Element } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const drop = (): void => {
    clearTimeout(timer);
    start = null;
  };
  zone.addEventListener(
    "contextmenu",
    (e) => {
      e.preventDefault();
      if (!held && isElement(e.target)) {
        open(e.clientX, e.clientY, e.target);
      }
    },
    listen,
  );
  zone.addEventListener(
    "pointerdown",
    (e) => {
      if (
        e.pointerType === "mouse" ||
        !isElement(e.target) ||
        e.target.closest("button, a, input, select, textarea") !== null
      ) {
        return;
      }
      held = false;
      start = { x: e.clientX, y: e.clientY, at: e.target };
      const from = start;
      // A hold is a length of time, so it is the one thing here a timer measures.
      timer = setTimeout(() => {
        held = true;
        open(from.x, from.y, from.at);
      }, holdMs);
    },
    listen,
  );
  zone.addEventListener(
    "pointermove",
    (e) => {
      if (start !== null && !isStill(e.clientX - start.x, e.clientY - start.y)) {
        drop();
      }
    },
    listen,
  );
  for (const type of ["pointerup", "pointercancel"]) {
    zone.addEventListener(type, drop, listen);
  }
  zone.addEventListener(
    "click",
    (e) => {
      if (held) {
        held = false;
        e.preventDefault();
        e.stopPropagation();
      }
    },
    capture,
  );
  zone.addEventListener(
    "selectstart",
    (e) => {
      if (start !== null) {
        e.preventDefault();
      }
    },
    listen,
  );
  // menu.css stops a hold here raising iOS's link callout, which no event
  // cancels (https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/-webkit-touch-callout).
  zone.toggleAttribute("data-cp-context", true);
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
