/**
 * panel.ts — `enhancePanel()` gives a popover panel of controls, such as a
 * header status's panel or a read receipt's, a non-modal panel's focus: a
 * press opens it onto its first heading or control, and Escape from inside
 * or Tab past its end closes it back to its button. With `hover`, a mouse's
 * rest on the button opens it too, moving no focus.
 * @module
 */

import { holdPopup } from "../popup/popup.js";
import { until } from "../../core/lifetime/lifetime.js";
import { endRest, graceMs, restOn } from "../tooltip/tooltip.js";
import { ensureId } from "../../core/tree/tree.js";
import { isElement, isNode, isPointerEvent, isTag } from "../../core/realm/realm.js";

export interface PanelOptions {
  /** Also opens the panel when a mouse rests on its button for the tips'
   *  delay, without moving focus, while no other popover is open. Default
   *  false. */
  readonly hover?: boolean;
  /** Removes the listeners. */
  readonly signal?: AbortSignal;
}

const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** `panel` is a `.cp-popover[data-variant="panel"]` opened by a button's
 *  `popovertarget` or `commandfor`. */
export function enhancePanel(panel: HTMLElement, options: PanelOptions = {}): void {
  const { hover = false, signal } = options;
  if (signal?.aborted === true) {
    return;
  }
  const listen = until(signal);
  const capture = until(signal, true);
  holdPopup(panel, signal);
  // A question asked from the panel opens inside it (`@cplieger/ui/ask`),
  // and its parts are the question's, not the panel's.
  const own = (el: Element): boolean => {
    const d = el.closest("dialog");
    return d === null || !panel.contains(d);
  };
  const heading = (): HTMLElement | undefined =>
    [...panel.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")].find(own);
  const named = panel.hasAttribute("aria-label") || panel.hasAttribute("aria-labelledby");
  const title = heading();
  if (!panel.hasAttribute("role")) {
    panel.setAttribute("role", "dialog");
  }
  if (!named && title !== undefined) {
    ensureId(title, "panel-heading");
    panel.setAttribute("aria-labelledby", title.id);
  }
  const tabbable = (): HTMLElement[] =>
    [...panel.querySelectorAll<HTMLElement>(TABBABLE)].filter(
      (el) => own(el) && el.checkVisibility(),
    );
  const last = (): HTMLElement | undefined => tabbable().at(-1) ?? heading();
  const first = (): HTMLElement | undefined => tabbable()[0];
  const isOpen = (): boolean => panel.matches(":popover-open");

  const opens = (el: Element): el is HTMLElement =>
    ((isTag(el, "button") || isTag(el, "input")) && el.popoverTargetElement === panel) ||
    (panel.id !== "" &&
      el.getAttribute("commandfor") === panel.id &&
      (el.getAttribute("command") ?? "").endsWith("popover"));
  const openerAt = (t: EventTarget | undefined): HTMLElement | null => {
    for (let n = isElement(t) ? t : null; n !== null; n = n.parentElement) {
      if (opens(n)) {
        return n;
      }
    }
    return null;
  };
  const root = panel.getRootNode() as Document | ShadowRoot;
  // The button that opened the panel; a script's showPopover() names none,
  // so the first button that opens it stands in.
  let from: HTMLElement | null = null;
  const opener = (): HTMLElement | undefined =>
    from ?? [...root.querySelectorAll("[popovertarget], [commandfor]")].find(opens);
  // How the open panel opened: a mouse's rest leaves focus where it was,
  // and the mouse leaving the button and the panel closes it.
  let rested = false;
  let leaveTimer: ReturnType<typeof setTimeout> | undefined;

  const focusIn = (): void => {
    const h = heading();
    if (h !== undefined) {
      if (!h.hasAttribute("tabindex")) {
        h.tabIndex = -1;
      }
      h.focus();
    } else {
      first()?.focus();
    }
  };
  /** A panel the mouse rested open becomes one a press opened. */
  const keep = (): void => {
    rested = false;
    clearTimeout(leaveTimer);
  };

  panel.addEventListener(
    "beforetoggle",
    (e) => {
      if (e.newState !== "open") {
        keep();
        from = null;
      }
    },
    listen,
  );
  panel.addEventListener(
    "toggle",
    (e) => {
      if (e.newState === "open" && !rested) {
        focusIn();
      }
    },
    listen,
  );
  root.addEventListener(
    "click",
    (e) => {
      const o = openerAt(e.composedPath()[0]);
      if (o === null) {
        return;
      }
      endRest(o);
      if (rested && isOpen()) {
        // The button's own activation would toggle the shown panel shut.
        e.preventDefault();
        keep();
        from = o;
        focusIn();
      } else if (!isOpen()) {
        from = o;
      }
    },
    capture,
  );
  panel.addEventListener(
    "focusin",
    () => {
      if (rested) {
        keep();
      }
    },
    listen,
  );
  panel.addEventListener(
    "keydown",
    (e) => {
      if (!isOpen() || !isElement(e.target) || !own(e.target)) {
        return;
      }
      if (e.key === "Tab" && !e.shiftKey && e.target === last()) {
        // The key's own move goes on from the button.
        opener()?.focus();
        panel.hidePopover();
      }
    },
    listen,
  );

  if (!hover) {
    return;
  }
  const otherOpen = (): boolean =>
    [...document.querySelectorAll(":popover-open")].some(
      (p) => p !== panel && !p.classList.contains("cp-tooltip"),
    );
  const within = (n: EventTarget | null): boolean =>
    isNode(n) && (panel.contains(n) || from?.contains(n) === true);
  root.addEventListener(
    "pointerover",
    (e) => {
      if (!isPointerEvent(e) || e.pointerType !== "mouse") {
        return;
      }
      const t = e.composedPath()[0];
      if (rested && within(t ?? null)) {
        clearTimeout(leaveTimer);
        return;
      }
      const o = isNode(t) && panel.contains(t) ? null : openerAt(t);
      if (o === null || isOpen()) {
        return;
      }
      restOn(o, () => {
        if (!o.isConnected || isOpen() || otherOpen()) {
          return;
        }
        rested = true;
        from = o;
        panel.showPopover({ source: o });
      });
    },
    capture,
  );
  root.addEventListener(
    "pointerout",
    (e) => {
      if (!isPointerEvent(e) || e.pointerType !== "mouse") {
        return;
      }
      const t = e.composedPath()[0];
      const to = e.relatedTarget;
      const o = openerAt(t);
      if (o !== null && !(isNode(to) && o.contains(to))) {
        endRest(o);
      }
      if (rested && within(t ?? null) && !within(to)) {
        clearTimeout(leaveTimer);
        leaveTimer = setTimeout(() => {
          if (rested && isOpen()) {
            panel.hidePopover();
          }
        }, graceMs(panel.ownerDocument));
      }
    },
    capture,
  );
}
