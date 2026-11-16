/**
 * shortcuts.ts — `enhanceShortcuts()`: the page's keyboard shortcuts from
 * one map, and the `.cp-keys` list that `?` opens, drawn from the same map
 * so the list and the keys cannot disagree.
 * @module
 */

import { until } from "../../core/lifetime/lifetime.js";
import { onApple } from "../../core/platform/platform.js";

export interface Shortcut {
  /** One key as `KeyboardEvent.key` names it (`"/"`, `"j"`), two keys
   *  pressed in turn within a second (`"g o"`), or a key held with `Ctrl`,
   *  `Alt`, `Shift`, `Meta` or `Mod` (Ctrl, or ⌘ on a Mac) joined by `+`
   *  (`"Mod+K"`). A letter answers in either case. */
  readonly keys: string;
  /** What the key does, as the list says it. */
  readonly label: string;
  /** The heading the list shows it under, such as "Anywhere". Groups come
   *  in the order the map first names them. */
  readonly group: string;
  /** Runs on the key, whose own action is prevented. */
  readonly run: (event: KeyboardEvent) => void;
}

export interface ShortcutsWords {
  /** The list's own row, for `?`. Default "This list". */
  readonly list?: string;
  /** Between the two keys of a sequence. Default "then". */
  readonly then?: string;
}

export interface ShortcutsOptions {
  /** The `<dialog>` holding the `.cp-keys` element the list is drawn in;
   *  its sections are replaced and any other child, such as a last `<p>`
   *  with the version, is kept after them. */
  readonly list: HTMLDialogElement;
  /** Whether keys with no Ctrl, Alt or Meta answer, `?` among them. The
   *  app keeps the person's choice in its own setting. Default true. */
  readonly enabled?: boolean;
  readonly words?: ShortcutsWords;
  /** Removes the listener. */
  readonly signal?: AbortSignal;
}

export interface Shortcuts {
  /** Turns the keys with no Ctrl, Alt or Meta on or off, and redraws the
   *  list to match (WCAG 2.1.4). */
  setEnabled(on: boolean): void;
  /** Opens the list, as `?` does, such as from a menu's item. */
  open(): void;
}

interface Step {
  readonly key: string;
  readonly ctrl: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
  readonly meta: boolean;
  readonly mod: boolean;
}

interface Entry extends Shortcut {
  readonly first: Step;
  /** The sequence's second key, if any. */
  readonly then: Step | undefined;
  /** No Ctrl, Alt or Meta in any step: off with the switch and silent
   *  while focus is where a letter types or picks. */
  readonly single: boolean;
}

/** A second key of a sequence counts within this many milliseconds. */
const WITHIN = 1000;
const STEP = /^((?:(?:Ctrl|Alt|Shift|Meta|Mod)\+)*)(.+)$/;
/** Where a letter types or moves among options (a field, an open menu, a
 *  listbox), or a media player's own controls take Space and the arrows. */
const TYPES =
  'textarea, select, [role="textbox"], [role="searchbox"], [role="combobox"], [role="menu"], [role="menubar"], [role="listbox"], video[controls], audio[controls]';
/** Inputs a letter does not type in. */
const KEYLESS = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "file",
  "image",
  "color",
  "range",
]);
const NAMES: Readonly<Record<string, string>> = {
  Escape: "Esc",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  " ": "Space",
};

function parse(keys: string): readonly [Step] | readonly [Step, Step] {
  const parts = keys.split(" ").filter((p) => p !== "");
  const steps = parts.map((p): Step => {
    const m = STEP.exec(p);
    const key = m?.[2] ?? "";
    const mods = m?.[1] ?? "";
    if (key.length > 1 && key.includes("+")) {
      throw new TypeError(`enhanceShortcuts: "${keys}" names an unknown modifier`);
    }
    return {
      key,
      ctrl: mods.includes("Ctrl+"),
      alt: mods.includes("Alt+"),
      shift: mods.includes("Shift+"),
      meta: mods.includes("Meta+"),
      mod: mods.includes("Mod+"),
    };
  });
  const [first, then, more] = steps;
  if (first === undefined || more !== undefined) {
    throw new TypeError(`enhanceShortcuts: "${keys}" is not one key or two in turn`);
  }
  return then === undefined ? [first] : [first, then];
}

/** The same keys, written one way, to find two entries that collide. */
const canon = (s: Step): string =>
  `${s.ctrl ? "C" : ""}${s.alt ? "A" : ""}${s.shift ? "S" : ""}${s.meta ? "M" : ""}${s.mod ? "D" : ""}+${s.key.length === 1 ? s.key.toLowerCase() : s.key}`;

function hits(s: Step, e: KeyboardEvent): boolean {
  const one = s.key.length === 1;
  if (one ? e.key.toLowerCase() !== s.key.toLowerCase() : e.key !== s.key) {
    return false;
  }
  const command = s.mod ? e.ctrlKey || e.metaKey : e.ctrlKey === s.ctrl && e.metaKey === s.meta;
  // A typed character carries its Shift already, as "?" does.
  const typed = one && !(s.ctrl || s.alt || s.meta || s.mod);
  return command && e.altKey === s.alt && (typed || e.shiftKey === s.shift);
}

/** Focus is where a letter types or picks, or the key is part of an input
 *  method's composition. */
function typing(e: KeyboardEvent): boolean {
  const t = e.composedPath()[0];
  if (!(t instanceof Element)) {
    return false;
  }
  if (t instanceof HTMLInputElement) {
    return !KEYLESS.has(t.type);
  }
  return (t instanceof HTMLElement && t.isContentEditable) || t.closest(TYPES) !== null;
}

/** An overlay keeps its keys, Escape among them: a modal dialog makes the
 *  page under it inert, and focus in an open popover belongs to it. */
function overlaid(e: KeyboardEvent): boolean {
  const t = e.composedPath()[0];
  return (
    document.querySelector("dialog:modal") !== null ||
    (t instanceof Element && t.closest(":popover-open") !== null)
  );
}

function caps(s: Step, apple: boolean): HTMLElement {
  const names = [
    ...(s.mod ? [apple ? "⌘" : "Ctrl"] : []),
    ...(s.ctrl ? ["Ctrl"] : []),
    ...(s.alt ? [apple ? "⌥" : "Alt"] : []),
    ...(s.shift ? ["Shift"] : []),
    ...(s.meta ? [apple ? "⌘" : "Meta"] : []),
    s.key.length === 1 ? s.key.toUpperCase() : (NAMES[s.key] ?? s.key),
  ];
  const outer = document.createElement("kbd");
  if (names.length === 1) {
    outer.textContent = names[0] ?? "";
    return outer;
  }
  names.forEach((n, i) => {
    const k = document.createElement("kbd");
    k.textContent = n;
    outer.append(...(i === 0 ? [] : [" "]), k);
  });
  return outer;
}

/**
 * Answers each key in `map` across the page, while no modal dialog is open
 * and focus is in no open popover. A key with no Ctrl, Alt or Meta stays
 * silent while focus is in a field, a combobox, a menu, a listbox or a
 * media player with controls, and
 * answers only while enabled; the first key of a sequence does nothing
 * alone. `?` opens `list`. A key a focused element already handled, its
 * event's default prevented, is left to it. Throws a `TypeError` for keys
 * it cannot read, keys given twice, a key that starts a sequence and also
 * stands alone, or a list with no `.cp-keys`.
 */
export function enhanceShortcuts(map: readonly Shortcut[], options: ShortcutsOptions): Shortcuts {
  const { list, signal } = options;
  const keys = list.querySelector<HTMLElement>(".cp-keys");
  if (keys === null) {
    throw new TypeError("enhanceShortcuts: the list's dialog holds no .cp-keys");
  }
  const words = options.words ?? {};
  const open = (): void => {
    if (!list.open) {
      list.showModal();
    }
  };
  const help: Shortcut = {
    keys: "?",
    label: words.list ?? "This list",
    group: map[0]?.group ?? "",
    run: open,
  };
  const entries: Entry[] = [...map, help].map((s) => {
    const steps = parse(s.keys);
    return {
      ...s,
      first: steps[0],
      then: steps[1],
      single: steps.every((p) => !(p.ctrl || p.alt || p.meta || p.mod)),
    };
  });
  const seen = new Set<string>();
  const starts = new Set<string>();
  for (const e of entries) {
    const whole = `${canon(e.first)} ${e.then === undefined ? "" : canon(e.then)}`;
    if (seen.has(whole)) {
      throw new TypeError(`enhanceShortcuts: "${e.keys}" is given twice`);
    }
    seen.add(whole);
    if (e.then !== undefined) {
      starts.add(canon(e.first));
    }
  }
  for (const e of entries) {
    if (e.then === undefined && starts.has(canon(e.first))) {
      throw new TypeError(`enhanceShortcuts: "${e.keys}" also starts a sequence`);
    }
  }
  let enabled = options.enabled ?? true;

  const draw = (): void => {
    const apple = onApple();
    const groups = new Map<string, HTMLDListElement>();
    for (const e of entries) {
      if (e.single && !enabled) {
        continue;
      }
      let dl = groups.get(e.group);
      if (dl === undefined) {
        dl = document.createElement("dl");
        groups.set(e.group, dl);
      }
      const dt = document.createElement("dt");
      dt.textContent = e.label;
      const dd = document.createElement("dd");
      dd.append(caps(e.first, apple));
      if (e.then !== undefined) {
        dd.append(` ${words.then ?? "then"} `, caps(e.then, apple));
      }
      dl.append(dt, dd);
    }
    const sections = [...groups].map(([name, dl]) => {
      const section = document.createElement("section");
      const h = document.createElement("h3");
      h.className = "cp-label";
      h.textContent = name;
      section.append(h, dl);
      return section;
    });
    for (const s of keys.querySelectorAll(":scope > section")) {
      s.remove();
    }
    keys.prepend(...sections);
  };
  draw();

  let pending: { readonly from: readonly Entry[]; readonly at: number } | null = null;
  const answers = (e: Entry, event: KeyboardEvent): boolean =>
    !e.single || (enabled && !typing(event));
  if (signal?.aborted !== true) {
    document.addEventListener(
      "keydown",
      (event) => {
        // A lone modifier key is half of a chord still being pressed.
        if (
          event.defaultPrevented ||
          event.isComposing ||
          ["Shift", "Control", "Alt", "Meta"].includes(event.key) ||
          overlaid(event)
        ) {
          return;
        }
        const now = performance.now();
        const before = pending !== null && now - pending.at <= WITHIN ? pending.from : [];
        pending = null;
        const second = before.find(
          (e) => e.then !== undefined && hits(e.then, event) && answers(e, event),
        );
        const first = entries.filter((e) => hits(e.first, event) && answers(e, event));
        const done = second ?? first.find((e) => e.then === undefined);
        if (done !== undefined) {
          event.preventDefault();
          done.run(event);
        } else if (first.length > 0) {
          event.preventDefault();
          pending = { from: first, at: now };
        }
      },
      until(signal),
    );
  }
  return {
    setEnabled: (on) => {
      enabled = on;
      pending = null;
      draw();
    },
    open,
  };
}
