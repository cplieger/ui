/**
 * shortcuts.ts — `enhanceShortcuts()`: the page's keyboard shortcuts from
 * one map, and the `.cp-keys` list that `?` opens, drawn from the same map
 * so the list and the keys cannot disagree.
 * @module
 */

import { until } from "../../core/lifetime/lifetime.js";
import { onApple } from "../../core/platform/platform.js";
import { isElement, isHTML, isTag } from "../../core/realm/realm.js";
import { isImeKey } from "../../core/ime/ime.js";

export interface Shortcut {
  /** One key as `KeyboardEvent.key` names it (`"/"`, `"j"`, `"Escape"`),
   *  or `"Space"`; two plain keys pressed in turn within a second
   *  (`"g o"`); or a key held with `Ctrl`, `Alt`, `Shift`, `Meta` or `Mod`
   *  (Ctrl, or ⌘ on a Mac) joined by `+` (`"Mod+K"`). Shift joins only a
   *  letter or a named key; a letter answers in either case unless the map
   *  also names it with Shift. Tab and Shift+Tab move focus and throw. */
  readonly keys: string;
  /** What the key does, as the list says it. */
  readonly label: string;
  /** The heading the list shows it under, such as "Anywhere". Groups come
   *  in the order the map first names them. */
  readonly group: string;
  /** Runs on the key, whose own action is prevented. */
  readonly run: (event: KeyboardEvent) => void;
  /** The control the key stands for, read at each press. While it has
   *  `aria-disabled="true"` the key runs nothing and focuses it, so its
   *  reason shows. */
  readonly control?: () => HTMLElement | null;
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
  /** No Ctrl, Alt, Meta or Mod: off with the switch and silent while
   *  focus is where a letter types or picks. */
  readonly single: boolean;
}

/** A second key of a sequence counts within this many milliseconds. */
const WITHIN = 1000;
const MODS = ["Ctrl+", "Alt+", "Shift+", "Meta+", "Mod+"] as const;
/** The keys that type nothing a map can bind, as `KeyboardEvent.key` names
 *  them (https://www.w3.org/TR/uievents-key/), and `Space` for " ". */
const NAMED = new Set([
  "Escape",
  "Enter",
  "Tab",
  "Backspace",
  "Delete",
  "Insert",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Space",
  ...Array.from({ length: 24 }, (_, i) => `F${String(i + 1)}`),
]);
/** Where a letter types, beside an `input` that takes text. */
const TEXT = 'textarea, [role="textbox"], [role="searchbox"], [role="combobox"]';
/** Where a letter moves among options (an open menu, a listbox), or a media
 *  player's own controls take Space and the arrows. */
const PICKS =
  'select, [role="menu"], [role="menubar"], [role="listbox"], video[controls], audio[controls]';
/** The focused controls that act on a key themselves, after `keydown`. */
const NATIVE = new Map<string, string>([
  [
    " ",
    'button, summary, input, [role="button"], [role="checkbox"], [role="radio"], [role="switch"], [role="tab"], [role="option"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]',
  ],
  [
    "Enter",
    'a[href], area[href], button, summary, input, [role="button"], [role="link"], [role="tab"], [role="option"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]',
  ],
  ...["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].map(
    (k) => [k, 'input[type="range"], input[type="radio"]'] as const,
  ),
]);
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

/** One code point, which is one character a key can type. */
const char = (k: string): boolean =>
  k !== "" && String.fromCodePoint(k.codePointAt(0) ?? 0).length === k.length;
const caseless = (k: string): boolean => k.toLowerCase() === k.toUpperCase();

function parse(keys: string): readonly [Step] | readonly [Step, Step] {
  const parts = keys.split(" ").filter((p) => p !== "");
  const steps = parts.map((p): Step => {
    // A scan, not a regex: a backtracking pattern takes quadratic time on a
    // long run of modifiers that fails to match.
    let at = 0;
    for (;;) {
      const mod = MODS.find((x) => p.startsWith(x, at) && p.length > at + x.length);
      if (mod === undefined) {
        break;
      }
      at += mod.length;
    }
    const mods = p.slice(0, at);
    const key = p.slice(at);
    if (!char(key) && key.includes("+")) {
      throw new TypeError(`enhanceShortcuts: "${keys}" names an unknown modifier`);
    }
    if ((!char(key) && !NAMED.has(key)) || /\p{Cc}/u.test(key)) {
      throw new TypeError(`enhanceShortcuts: "${key}" in "${keys}" is not a key's name`);
    }
    if (key === "Tab" && !/Ctrl|Alt|Meta|Mod/.test(mods)) {
      throw new TypeError(`enhanceShortcuts: "${keys}" binds Tab, which moves focus`);
    }
    // "Shift+/" never runs: the press's key is "?", which carries the Shift.
    if (mods.includes("Shift+") && char(key) && caseless(key)) {
      throw new TypeError(
        `enhanceShortcuts: "${keys}" names Shift on a typed character, which carries its own`,
      );
    }
    return {
      // KeyboardEvent.key names Space " ", which the map cannot hold.
      key: key === "Space" ? " " : key,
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
  if (then === undefined) {
    return [first];
  }
  // A sequence is plain keys, so the silences and the off switch cover it.
  if ([first, then].some((p) => p.ctrl || p.alt || p.meta || p.mod)) {
    throw new TypeError(`enhanceShortcuts: "${keys}" holds Ctrl, Alt, Meta or Mod in a sequence`);
  }
  return [first, then];
}

/** The same keys, written one way, to find two entries that collide. */
const canon = (s: Step): string =>
  `${s.ctrl ? "C" : ""}${s.alt ? "A" : ""}${s.shift ? "S" : ""}${s.meta ? "M" : ""}${s.mod ? "D" : ""}+${char(s.key) ? s.key.toLowerCase() : s.key}`;

/** Each press a step answers, written as `canon` writes it: `Mod` is Ctrl
 *  or Meta, so it collides with either. */
const presses = (s: Step): string[] =>
  s.mod
    ? [canon({ ...s, mod: false, ctrl: true }), canon({ ...s, mod: false, meta: true })]
    : [canon(s)];

function keyHits(s: Step, e: KeyboardEvent, apple: boolean): boolean {
  if (char(s.key) ? e.key.toLowerCase() === s.key.toLowerCase() : e.key === s.key) {
    return true;
  }
  // On a Mac, Option types another character (Option+K is "˚", Option+E a
  // dead key), so outside a field, where that character would type, an Alt
  // letter or digit matches by the place it has on a US keyboard:
  // https://developer.mozilla.org/docs/Web/API/KeyboardEvent/code
  return (
    s.alt &&
    e.altKey &&
    /^[a-z0-9]$/i.test(s.key) &&
    apple &&
    !typing(e) &&
    e.code === (/\d/.test(s.key) ? `Digit${s.key}` : `Key${s.key.toUpperCase()}`)
  );
}

/** The press holds exactly the step's modifiers, `Mod` as ⌘ on a Mac and
 *  as Ctrl elsewhere. */
function hits(s: Step, e: KeyboardEvent, apple: boolean): boolean {
  if (!keyHits(s, e, apple)) {
    return false;
  }
  const ctrl = s.ctrl || (s.mod && !apple);
  const meta = s.meta || (s.mod && apple);
  // A typed mark or digit carries its Shift already, as "?" does; so does a
  // plain letter, which answers in either case. The space bar types " "
  // with Shift or without, so its Shift is the entry's to name.
  const carries =
    s.key !== " " && char(s.key) && (caseless(s.key) || !(ctrl || s.alt || meta || s.shift));
  return (
    e.ctrlKey === ctrl &&
    e.metaKey === meta &&
    e.altKey === s.alt &&
    (carries || e.shiftKey === s.shift)
  );
}

/** Of the entries one press hits, the one whose step names Shift as the
 *  press holds it: "n" also hits Shift+N. */
function exact(
  hit: readonly Entry[],
  step: (e: Entry) => Step | undefined,
  event: KeyboardEvent,
): Entry | undefined {
  return hit.find((e) => step(e)?.shift === event.shiftKey) ?? hit[0];
}

/** `t` takes typed text. */
function editing(t: EventTarget | undefined): boolean {
  if (isTag(t, "input")) {
    return !KEYLESS.has(t.type);
  }
  return isElement(t) && ((isHTML(t) && t.isContentEditable) || t.closest(TEXT) !== null);
}

/** Focus is where a letter types or picks, or on a control that acts on
 *  the key itself. */
function typing(e: KeyboardEvent): boolean {
  const t = e.composedPath()[0];
  if (!isElement(t)) {
    return false;
  }
  const native = NATIVE.get(e.key);
  return (
    (native !== undefined && t.closest(native) !== null) || editing(t) || t.closest(PICKS) !== null
  );
}

/** The press types a character rather than naming a key: an input
 *  method's, or Option or AltGr typing into a field. */
function typesText(e: KeyboardEvent, apple: boolean): boolean {
  if (isImeKey(e)) {
    return true;
  }
  const option = apple && e.altKey && !e.ctrlKey && !e.metaKey;
  return char(e.key) && (option || e.getModifierState("AltGraph")) && editing(e.composedPath()[0]);
}

/** An overlay keeps its keys, Escape among them: a modal dialog makes the
 *  page under it inert, and focus in an open popover belongs to it. The
 *  composed path reaches one inside a shadow root, or holding its host. */
function overlaid(e: KeyboardEvent): boolean {
  return (
    document.querySelector("dialog:modal") !== null ||
    e.composedPath().some((n) => isElement(n) && n.matches("dialog:modal, :popover-open"))
  );
}

function caps(s: Step, apple: boolean): HTMLElement {
  const names = [
    ...(s.mod ? [apple ? "⌘" : "Ctrl"] : []),
    ...(s.ctrl ? ["Ctrl"] : []),
    ...(s.alt ? [apple ? "⌥" : "Alt"] : []),
    ...(s.shift ? ["Shift"] : []),
    ...(s.meta ? [apple ? "⌘" : "Meta"] : []),
    NAMES[s.key] ?? (char(s.key) ? s.key.toUpperCase() : s.key),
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
 * Answers each key in `map` across the page and opens `list` on `?`, as
 * docs/overlays/shortcuts.md "When a key answers" says. Throws a
 * `TypeError` for keys it cannot read, keys given twice, a key that starts a sequence and also stands alone, or a list with
 * no `.cp-keys`.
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
      single: !(steps[0].ctrl || steps[0].alt || steps[0].meta || steps[0].mod),
    };
  });
  const seen = new Set<string>();
  const starts = new Set<string>();
  for (const e of entries) {
    const then = e.then === undefined ? "" : canon(e.then);
    const wholes = presses(e.first).map((f) => `${f} ${then}`);
    if (wholes.some((w) => seen.has(w))) {
      throw new TypeError(`enhanceShortcuts: "${e.keys}" is given twice`);
    }
    for (const w of wholes) {
      seen.add(w);
    }
    if (e.then !== undefined) {
      starts.add(canon(e.first));
    }
  }
  for (const e of entries) {
    if (e.then === undefined && starts.has(canon(e.first))) {
      throw new TypeError(`enhanceShortcuts: "${e.keys}" also starts a sequence`);
    }
  }
  // An aborted map never draws, so the list stays the live map's.
  if (signal?.aborted === true) {
    return { setEnabled: () => undefined, open: () => undefined };
  }
  let enabled = options.enabled ?? true;
  const apple = onApple();

  const draw = (): void => {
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
  document.addEventListener(
    "keydown",
    (event) => {
      // A lone modifier key is half of a chord still being pressed.
      if (["Shift", "Control", "Alt", "Meta"].includes(event.key)) {
        return;
      }
      // A key the layer leaves to another still comes between a sequence's two.
      if (event.defaultPrevented || typesText(event, apple) || overlaid(event)) {
        pending = null;
        return;
      }
      const now = performance.now();
      // A held key's repeat is not a second press.
      const fresh = !event.repeat;
      const before = fresh && pending !== null && now - pending.at <= WITHIN ? pending.from : [];
      pending = null;
      const seconds = before.filter(
        (e) => e.then !== undefined && hits(e.then, event, apple) && answers(e, event),
      );
      const hit = entries.filter((e) => hits(e.first, event, apple) && answers(e, event));
      // A first key named with Shift as the press holds it wins over the
      // same letter named either way, as `exact` does for one key.
      const near = hit.filter((e) => e.first.shift === event.shiftKey);
      const first = near.length > 0 ? near : hit;
      const done =
        exact(seconds, (e) => e.then, event) ??
        exact(
          first.filter((e) => e.then === undefined),
          (e) => e.first,
          event,
        );
      if (done !== undefined) {
        event.preventDefault();
        const control = done.control?.();
        if (control?.getAttribute("aria-disabled") === "true") {
          control.focus();
        } else {
          done.run(event);
        }
      } else if (first.length > 0 && fresh) {
        event.preventDefault();
        pending = { from: first, at: now };
      }
    },
    until(signal),
  );
  return {
    setEnabled: (on) => {
      if (signal?.aborted === true) {
        return;
      }
      enabled = on;
      pending = null;
      draw();
    },
    open: () => {
      if (signal?.aborted !== true) {
        open();
      }
    },
  };
}
