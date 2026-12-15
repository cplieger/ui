/**
 * toast.ts — short notices stacked at the window's inline-end corner in a
 * `popover="manual"`, inside the topmost modal dialog while one is open, one
 * per subject. A passing toast leaves after its time (paused by a pointer or
 * focus on the stack); a danger toast, one with an action and a working toast
 * stay until dismissed or updated. Its words are said through `./announce`.
 * @module
 */

import { reducedMotion } from "../../core/lifetime/lifetime.js";
import { timing } from "../../foundations/motion/motion.js";
import { safely } from "../../core/safely/safely.js";
import { announce, installAnnouncer } from "../announce/announce.js";
import { sentences } from "../announce/region.js";
import { topModal } from "../../core/top-modal/top-modal.js";
import { h } from "../../core/tree/tree.js";
import { glyph } from "../../foundations/icons/glyph.js";
import type { IconName } from "../../foundations/icons/icons.js";
import { isElement, isHTML, isSVG, isTag } from "../../core/realm/realm.js";

export type ToastKind = "info" | "success" | "warning" | "danger";

export interface ToastAction {
  readonly label: string;
  readonly run?: () => void;
  /** The toast stays after the action runs. Default false. */
  readonly keep?: boolean;
}

export interface ToastOptions {
  readonly kind?: ToastKind;
  readonly title: string;
  readonly body?: string;
  readonly actions?: readonly ToastAction[];
  /** Stays until dismissed. Default: true for a danger toast or one with
   *  an action, false otherwise. */
  readonly sticky?: boolean;
  /** How long a passing toast stays, in ms. Default 7000. */
  readonly life?: number;
  /** Work in progress: a loader instead of the kind's glyph, and it stays
   *  until `update` gives it an outcome. */
  readonly busy?: boolean;
  /** What the toast is about: a raise with the subject of an open toast
   *  updates that toast in place and returns its handle. */
  readonly subject?: string;
  /** A key this page shows at most once, remembered for its last 256 keys
   *  whatever the raise showed. Checked before `subject`. */
  readonly once?: string;
  /** Where the toast may show. Every value but `"browser-only"` shows it in
   *  the page to a person who is looking; the value names what a person who
   *  is away gets: the page, a browser notification or else the page, a
   *  browser notification or else nothing, or a browser notification alone.
   *  Default `"page"`. */
  readonly surface?: "page" | "browser-or-page" | "browser-or-nothing" | "browser-only";
  /** The person is on this subject's screen: asked only while they are
   *  looking, and true raises nothing. */
  readonly here?: () => boolean;
  /** The click target: a press on the title or the body runs it and closes
   *  the toast. Without it, a press dismisses. */
  readonly open?: () => void;
}

export interface ToastHandle {
  /** Where the toast showed: `"none"` when it was not raised, and then the
   *  handle does nothing. */
  readonly shown: "page" | "browser" | "none";
  /** Takes the toast away. */
  dismiss(): void;
  /** Gives the toast new words, a new kind or an outcome; a busy toast that
   *  is updated without `busy` starts its time and is said, even in words
   *  already said, and one updated with `busy` is not said unless the
   *  update makes it a danger toast. Buttons with the same labels stay in
   *  place, so focus on one survives, and run the new `run`. Does nothing
   *  once the toast is leaving, dismissed or pushed out. */
  update(next: ToastOptions): void;
}

/** How many toasts show at once; the oldest passing one makes room. */
const MAX = 4;
const SWIPE_PX = 80;

let config: {
  readonly looking?: "focused" | "visible" | (() => boolean);
  readonly icon?: string;
} = {};

/** Sets the page's rule for when the person is looking, `"focused"` (the
 *  page focused and visible) by default, `"visible"`, or the host's own
 *  answer, and the browser notification's icon URL. Each call sets the whole
 *  configuration: an option left out takes its default. */
export function configureToasts(options: {
  readonly looking?: "focused" | "visible" | (() => boolean);
  readonly icon?: string;
}): void {
  config = options;
}

const never = (): boolean => false;

function looking(): boolean {
  const rule = config.looking ?? "focused";
  if (typeof rule === "function") {
    return safely(rule, never);
  }
  return document.visibilityState === "visible" && (rule === "visible" || document.hasFocus());
}

const ONCE_MAX = 256;
/** Insertion-ordered, so the first key is the oldest. */
const onceKeys = new Set<string>();

function seen(key: string): boolean {
  if (onceKeys.has(key)) {
    return true;
  }
  onceKeys.add(key);
  for (const oldest of onceKeys) {
    if (onceKeys.size <= ONCE_MAX) {
      break;
    }
    onceKeys.delete(oldest);
  }
  return false;
}

/** The open toast of each subject, until it starts to leave. */
const bySubject = new Map<string, { readonly slot: HTMLElement; readonly handle: ToastHandle }>();

const NOWHERE: ToastHandle = Object.freeze({
  shown: "none",
  dismiss: () => undefined,
  update: () => undefined,
});

let stack: HTMLElement | null = null;
/** The control focus came from as it entered the stack. */
let before: HTMLElement | SVGElement | null = null;

/** Where the stack lives: inside the topmost modal dialog, since a modal
 *  makes the rest of the page inert, popovers shown after it included, so
 *  a toast outside it could be neither read nor pressed. */
function home(): HTMLElement {
  return topModal() ?? document.body;
}

/** Moves the stack to its home and shows it there, last in the top layer. */
function rehome(s: HTMLElement): void {
  const to = home();
  if (s.parentElement !== to) {
    to.append(s);
  }
  if (s.childElementCount > 0 && !s.matches(":popover-open")) {
    s.showPopover();
  }
}

let following = false;

/** The toaster's one hold on the announcer, from its first toast until its
 *  last has left and its words have been read, so a page that stops its
 *  own announcer still hears toasts, and its regions go once both stop. */
let hold: AbortController | null = null;
let letGo: ReturnType<typeof setTimeout> | undefined;

/** How long the regions stay after the last toast leaves: its words wait
 *  at most two of announce's 100 ms pauses, then a reader takes them. */
const LET_GO_MS = 500;

function keep(): void {
  clearTimeout(letGo);
  if (hold === null) {
    hold = new AbortController();
    installAnnouncer({ signal: hold.signal });
  }
}

function release(): void {
  clearTimeout(letGo);
  letGo = setTimeout(() => {
    if (stack?.querySelector(".cp-toast-slot") == null) {
      hold?.abort();
      hold = null;
    }
  }, LET_GO_MS);
}

/** The glyph a toast of each kind leads with. */
const LEAD: Record<ToastKind, IconName> = {
  info: "info",
  success: "circle-check",
  warning: "triangle-alert",
  danger: "circle-x",
};

function theStack(): HTMLElement {
  if (stack?.isConnected !== true) {
    // Its own .cp scope, since under body it can sit outside the subtree
    // that adopted the language, whose rules draw its glyphs.
    const s = h("section", { class: "cp cp-toaster" });
    s.popover = "manual";
    s.setAttribute("aria-label", "Notifications");
    before = null;
    s.addEventListener("focusin", (e) => {
      const from = e.relatedTarget;
      if ((isHTML(from) || isSVG(from)) && !s.contains(from)) {
        before = from;
      }
    });
    stack = s;
  }
  if (!following) {
    following = true;
    // A dialog opening or closing moves the stack to the new topmost one.
    document.addEventListener(
      "toggle",
      (e) => {
        if (isTag(e.target, "dialog") && stack !== null) {
          rehome(stack);
        }
      },
      { capture: true },
    );
  }
  return stack;
}

/** Moves focus off a leaving toast, so it never falls to the page: to the
 *  nearest toast still showing (the next, else the one before), else to the
 *  control focus came from, else to where the stack lives (the modal dialog
 *  it sits in, else the main region), each tried until one takes focus. */
function refocus(slot: HTMLElement): void {
  const showing = [
    ...(stack?.querySelectorAll(":scope > .cp-toast-slot:not([data-cp-leaving])") ?? []),
  ];
  const near =
    showing.find((s) => slot.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING) ??
    showing.at(-1);
  const host = stack?.parentElement;
  const last = isTag(host, "dialog") ? host : document.querySelector("main");
  for (const to of [near?.querySelector("button"), before]) {
    to?.focus();
    if (!slot.contains(document.activeElement)) {
      return;
    }
  }
  last?.focus();
  if (last !== null && slot.contains(document.activeElement) && !last.hasAttribute("tabindex")) {
    last.tabIndex = -1;
    last.focus();
  }
}

/** Leaves in two beats: slides out toward its edge and fades, then its row
 *  closes so the toasts above settle. Reduced motion only fades. A leaving
 *  toast is inert, so focus and presses pass it by. */
function leave(slot: HTMLElement): void {
  if (slot.hasAttribute("data-cp-leaving")) {
    return;
  }
  slot.setAttribute("data-cp-leaving", "");
  for (const [subject, open] of bySubject) {
    if (open.slot === slot) {
      bySubject.delete(subject);
    }
  }
  if (slot.contains(document.activeElement)) {
    refocus(slot);
  }
  slot.inert = true;
  const reduce = reducedMotion();
  const toast = slot.firstElementChild?.firstElementChild;
  const finish = (): void => {
    slot.setAttribute("data-cp-closing", "");
    const done = (): void => {
      slot.remove();
      if (stack !== null && stack.childElementCount === 0 && stack.matches(":popover-open")) {
        stack.hidePopover();
      }
      release();
    };
    // The row closes by toast.css's transition, none under reduced motion.
    void Promise.allSettled(slot.getAnimations().map((a) => a.finished)).then(done);
  };
  if (isHTML(toast)) {
    void toast
      .animate(
        [
          {},
          {
            opacity: 0,
            ...(reduce
              ? {}
              : {
                  translate: toast.matches(":dir(rtl)")
                    ? "calc(-100% - 1rem) 0"
                    : "calc(100% + 1rem) 0",
                }),
          },
        ],
        { ...timing(reduce ? "exit" : "medium", "in"), fill: "forwards" },
      )
      .finished.then(finish, finish);
  } else {
    finish();
  }
}

function swipeAway(toast: HTMLElement, dismiss: () => void): void {
  let start: { x: number; id: number } | null = null;
  toast.addEventListener("pointerdown", (e) => {
    if (
      e.pointerType === "mouse" ||
      (isElement(e.target) && e.target.closest("button, a") !== null)
    ) {
      return;
    }
    start = { x: e.clientX, id: e.pointerId };
    toast.setPointerCapture(e.pointerId);
  });
  toast.addEventListener("pointermove", (e) => {
    if (start?.id !== e.pointerId) {
      return;
    }
    const dx = e.clientX - start.x;
    toast.style.translate = `${String(dx)}px 0`;
    toast.style.opacity = String(1 - Math.min(Math.abs(dx) / 200, 0.7));
  });
  const end = (e: PointerEvent): void => {
    if (start?.id !== e.pointerId) {
      return;
    }
    const dx = e.clientX - start.x;
    start = null;
    if (Math.abs(dx) > SWIPE_PX) {
      dismiss();
    } else {
      toast.style.translate = "";
      toast.style.opacity = "";
    }
  };
  toast.addEventListener("pointerup", end);
  toast.addEventListener("pointercancel", end);
}

/** What a reader hears: the title, then the body. */
function spoken(o: ToastOptions): string {
  return o.body === undefined || o.body === "" ? o.title : sentences(o.title, o.body);
}

function inPage(o: ToastOptions): boolean {
  const surface = o.surface ?? "page";
  if (surface === "page" && o.here === undefined) {
    return true;
  }
  if (looking()) {
    return surface !== "browser-only" && !safely(() => o.here?.() === true, never);
  }
  return surface === "page" || surface === "browser-or-page";
}

/** Shows a toast where its options and the person's attention say, or
 *  updates its subject's open toast. Returns its handle. */
export function toast(options: ToastOptions): ToastHandle {
  if ((options.once !== undefined && seen(options.once)) || !inPage(options)) {
    return NOWHERE;
  }
  const open = options.subject === undefined ? undefined : bySubject.get(options.subject);
  if (open?.slot.isConnected === true) {
    open.handle.update(options);
    return open.handle;
  }
  const handle = raise(options);
  if (options.subject !== undefined) {
    bySubject.set(options.subject, { slot: handle.slot, handle: handle.handle });
  }
  return handle.handle;
}

function raise(options: ToastOptions): { slot: HTMLElement; handle: ToastHandle } {
  // A live region inserted already holding its words is missed by some
  // browser and reader pairs, so the words go to the announcer's regions,
  // which are in the page before they arrive. A toast is heard on a page
  // that installed no announcer too.
  keep();
  const s = theStack();
  // The theme of the subtree the toast was raised from, which the stack
  // leaves when it sits under body, else the page's own, as when focus is
  // on body after a timer or a removed button.
  const theme = (
    document.activeElement?.closest(".cp[data-theme]") ??
    document.querySelector(".cp[data-theme]:not(.cp-toaster)")
  )?.getAttribute("data-theme");
  if (theme == null) {
    s.removeAttribute("data-theme");
  } else {
    s.dataset["theme"] = theme;
  }
  const el = h("div", { class: "cp-toast" });
  const lead = h("span", { class: "cp-toast-lead" });
  lead.setAttribute("aria-hidden", "true");
  const text = h("div", { class: "cp-toast-text" });
  const close = h("button", { class: "cp-button cp-toast-close" });
  close.type = "button";
  close.dataset["variant"] = "quiet";
  close.setAttribute("aria-label", "Dismiss");
  close.append(glyph("x"));
  el.append(lead, text, close);
  const wrap = h("div", { class: "cp-toast-wrap" });
  wrap.append(el);
  const slot = h("div", { class: "cp-toast-slot" });
  slot.append(wrap);

  const dismiss = (): void => {
    leave(slot);
  };

  const title = h("strong");
  // With open, the title is a button, so a keyboard reaches the click target.
  const press = h("button", { class: "cp-toast-open" });
  press.type = "button";
  const body = h("p");
  text.append(title);
  let actions: readonly ToastAction[] = [];
  let row: HTMLElement | null = null;
  let said = "";
  let current = options;

  // An update keeps the loader, the body and the buttons whose labels did
  // not change, and leaves unchanged words alone, so a working toast that
  // counts keeps its loader turning, focus on its buttons and a selection in
  // its body. The draining line starts again with each update.
  const render = (o: ToastOptions): void => {
    const kind = o.kind ?? "info";
    el.dataset["kind"] = kind;
    if (lead.classList.contains("cp-loader") !== (o.busy === true)) {
      lead.classList.toggle("cp-loader", o.busy === true);
      lead.replaceChildren(...(o.busy === true ? [document.createElement("span")] : []));
    }
    lead.classList.toggle("cp-icon", o.busy !== true);
    if (o.busy === true) {
      delete lead.dataset["cpIcon"];
      lead.dataset["size"] = "ui";
    } else {
      lead.dataset["cpIcon"] = LEAD[kind];
      delete lead.dataset["size"];
    }
    if (o.open === undefined) {
      press.remove();
    } else if (press.parentNode !== title) {
      title.replaceChildren(press);
    }
    const named = o.open === undefined ? title : press;
    if (named.textContent !== o.title) {
      named.textContent = o.title;
    }
    if (o.body !== undefined && o.body !== "") {
      if (body.textContent !== o.body) {
        body.textContent = o.body;
      }
      if (body.parentNode !== text) {
        title.after(body);
      }
    } else {
      body.remove();
    }
    const labels = (list: readonly ToastAction[]): string =>
      JSON.stringify(list.map((a) => a.label));
    const next = o.actions ?? [];
    if (row === null || labels(next) !== labels(actions)) {
      // Focus stays on the button with the same label and occurrence; on one
      // that goes it moves to the button in its place, else to Dismiss,
      // never to the page.
      const focused =
        row === null ? -1 : [...row.children].findIndex((b) => b === document.activeElement);
      const label = actions[focused]?.label;
      const occurrence = actions.slice(0, focused).filter((a) => a.label === label).length;
      row?.remove();
      row = null;
      if (next.length > 0) {
        const buttons = next.map((a, i) => {
          const b = h("button", { class: "cp-button" }, a.label);
          b.type = "button";
          b.dataset["size"] = "sm";
          b.addEventListener("click", () => {
            const now = actions[i];
            now?.run?.();
            if (now?.keep !== true) {
              dismiss();
            }
          });
          return b;
        });
        row = h("div", { class: "cp-toast-actions" });
        row.append(...buttons);
        text.append(row);
      }
      if (focused >= 0) {
        const same = next.findIndex(
          (a, i) =>
            a.label === label &&
            next.slice(0, i).filter((b) => b.label === label).length === occurrence,
        );
        const to = row?.children[same >= 0 ? same : focused];
        (isHTML(to) ? to : close).focus();
      }
    }
    actions = next;
    el.querySelector(".cp-toast-time")?.remove();
    const sticky = o.sticky ?? (kind === "danger" || actions.length > 0);
    if (!sticky && o.busy !== true) {
      // The draining line is the timer: CSS pauses it under a pointer or
      // focus, and its end takes the toast away.
      const line = h("span", { class: "cp-toast-time" });
      line.style.setProperty("--cp-toast-life", `${String(o.life ?? 7000)}ms`);
      line.addEventListener("animationend", dismiss);
      el.append(line);
    }
  };

  // Words in the politeness last said are not said again, so an update
  // that leaves them unchanged stays quiet.
  const say = (o: ToastOptions): void => {
    const politeness = o.kind === "danger" ? "assertive" : "polite";
    const next = `${politeness}\n${spoken(o)}`;
    if (next !== said) {
      said = next;
      announce(spoken(o), politeness, { from: el });
    }
  };

  render(options);
  close.addEventListener("click", dismiss);
  el.addEventListener("click", (e) => {
    const t = e.target;
    const control = isElement(t) ? t.closest("button, a") : null;
    if (
      slot.hasAttribute("data-cp-leaving") ||
      (control !== null && control !== press) ||
      (control === null && String(getSelection() ?? "").length > 0)
    ) {
      return;
    }
    const go = current.open;
    if (go !== undefined) {
      safely(go, () => undefined);
    }
    dismiss();
  });
  swipeAway(el, dismiss);
  s.append(slot);
  rehome(s);
  const showing = [...s.querySelectorAll<HTMLElement>(".cp-toast-slot:not([data-cp-leaving])")];
  if (showing.length > MAX) {
    const passing = showing.find((x) => x.querySelector(".cp-toast-time") !== null) ?? showing[0];
    if (passing !== undefined) {
      leave(passing);
    }
  }
  say(options);
  const handle: ToastHandle = {
    shown: "page",
    dismiss,
    update: (next) => {
      if (slot.hasAttribute("data-cp-leaving") || !slot.isConnected) {
        return;
      }
      // A working toast's progress is on screen to read on request: a count
      // said at each update talks over the page.
      const working = current.busy === true;
      const progress =
        working && next.busy === true && (next.kind !== "danger" || current.kind === "danger");
      current = next;
      render(next);
      if (progress) {
        return;
      }
      // An outcome or a turn to danger is said even in words already heard:
      // hearing it is what tells the person the work ended or failed.
      if (working) {
        said = "";
      }
      say(next);
    },
  };
  return { slot, handle };
}
