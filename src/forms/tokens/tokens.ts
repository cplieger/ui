/**
 * tokens.ts — `enhanceTokens()` makes a `.cp-tokens` field hold chosen
 * values as chips (search terms, languages, tags), taken from Enter, a comma,
 * a paste, a drop or a suggestion. Words it refuses stay in the field, each
 * change is said once, and arrows and Backspace reach the chips.
 * `createTokenLimit()` gives several fields one limit of distinct values.
 * @module
 */

import { announce } from "../../feedback/announce/announce.js";
import { toggleId } from "../../core/aria-list/aria-list.js";
import { instances, until } from "../../core/lifetime/lifetime.js";
import { enhanceCombobox } from "../combobox/combobox.js";
import { matchOrder, matches, rankBy } from "../combobox/match.js";
import { registerPiece, touched } from "../form/pieces.js";
import { chipsOf, dressRemove, removeChip, removesChip } from "./chip.js";
import { ensureId, setAttr, setProp } from "../../core/tree/tree.js";
import { isElement, isHTML, isInputEvent, isText } from "../../core/realm/realm.js";
import { isImeKey } from "../../core/ime/ime.js";
import { safely } from "../../core/safely/safely.js";

/** The words the field writes and says, each given the value or number. */
export interface TokensWords {
  /** A chip's remove button. Default "Remove {value}". */
  readonly remove?: (value: string) => string;
  /** Said when a chip is added. Default "{value} added". */
  readonly added?: (value: string) => string;
  /** Said when a chip is removed. Default "{value} removed". */
  readonly removed?: (value: string) => string;
  /** Said when a value already there is added again, given the chip's
   *  value. Default "{value} is already chosen". */
  readonly already?: (value: string) => string;
  /** The option that adds the typed words as a new value. Default
   *  "Add “{text}”". */
  readonly addNew?: (text: string) => string;
  /** Under the field at the limit. Default "{max} chosen, the most allowed." */
  readonly full?: (max: number) => string;
  /** Under a field at a shared limit that can still take a value another
   *  field holds. Default "{max} chosen, the most allowed. You can still add
   *  one chosen in another field." */
  readonly limited?: (max: number) => string;
}

/** One limit of distinct values shared by several token fields, from
 *  `createTokenLimit()`. */
export interface TokenLimit {
  /** The most distinct values the fields hold together. */
  readonly max: number;
  /** How many distinct values they hold now, a value in two fields counted
   *  once. */
  readonly size: number;
}

interface Member {
  readonly values: () => readonly string[];
  readonly refresh: () => void;
}

const members = new WeakMap<TokenLimit, Set<Member>>();

/** The distinct values, in lower case, that `limit`'s fields hold. */
function counted(limit: TokenLimit): Set<string> {
  const all = new Set<string>();
  for (const m of members.get(limit) ?? []) {
    for (const v of m.values()) {
      all.add(v.toLowerCase());
    }
  }
  return all;
}

/**
 * A limit of `max` distinct values that every token field given it as
 * `limit` shares. A value counts once, whichever fields hold it, and a field
 * below its own `max` can always take a value another already holds, since
 * that adds nothing to the count.
 */
export function createTokenLimit(max: number): TokenLimit {
  const limit: TokenLimit = {
    max,
    get size() {
      return counted(limit).size;
    },
  };
  members.set(limit, new Set());
  return limit;
}

export interface TokensOptions {
  /** The most chips the field holds. Default: no limit. */
  readonly max?: number;
  /** A limit this field shares with others, from `createTokenLimit()`. At
   *  it the field takes only a value another field holds, and turns
   *  read-only once it holds every value counted. */
  readonly limit?: TokenLimit;
  /** Each chip carries a hidden input of this name, so a form sends the
   *  values. */
  readonly name?: string;
  /** The `role="listbox"` of suggestions, as @cplieger/ui/combobox drives. */
  readonly suggestions?: HTMLElement;
  /** What a value is called on its chip and in what is said, where that is
   *  not the value itself, such as a name for an id. */
  readonly textOf?: (value: string) => string;
  /** Whether typed words become a value of their own. Default: true without
   *  suggestions, false with them. */
  readonly allowNew?: boolean;
  /** Where the limit's words show. Default: a `.cp-help` made after the
   *  field. */
  readonly note?: HTMLElement;
  readonly words?: TokensWords;
  /** Runs after each add and removal, with the values in order. */
  readonly onChange?: (values: readonly string[]) => void;
  /** Removes the listeners and a note this call made, and gives the
   *  input back the read-only state, `aria-disabled` and placeholder it
   *  was served with. */
  readonly signal?: AbortSignal;
}

export interface Tokens {
  /** The values, in order. */
  readonly values: readonly string[];
  /** Adds `value` as a press would. False when it is empty, already there
   *  or past a limit. */
  add(value: string): boolean;
  /** Removes the chip of `value`, if there is one. */
  remove(value: string): void;
}

const AGAIN = "data-cp-again";
const record = instances();
const NEW = "data-cp-new";
const commas = (text: string): number => text.split(",").length - 1;
const LINES = /\r\n?|\n/g;
const fullWords = (n: number): string => `${String(n)} chosen, the most allowed.`;
const limitedWords = (n: number): string =>
  `${String(n)} chosen, the most allowed. You can still add one chosen in another field.`;

/** An option's value: its `data-value`, else its text before any element. */
function valueOf(option: HTMLElement): string {
  const own = option.dataset["value"];
  if (own !== undefined) {
    return own;
  }
  const first = option.firstChild;
  return (isText(first) ? first.data : option.textContent).trim();
}

/**
 * `box` holds its chips, each a `.cp-token` with `data-value`, its words and
 * a remove `<button>`, then the text `<input>`. Chips in the markup are
 * taken as they are. Throws a TypeError, before any write, without the
 * input. A second call on the same box replaces the first.
 */
export function enhanceTokens(box: HTMLElement, options: TokensOptions = {}): Tokens {
  const { max = Infinity, name, suggestions, textOf = (v: string) => v } = options;
  const shared = options.limit;
  const allowNew = options.allowNew ?? suggestions === undefined;
  /** What is typed twice in another case is one value. Of what is listed,
   *  each is one of its own. */
  const fold = (v: string): string => (allowNew ? v.toLowerCase() : v);
  const words = {
    remove: options.words?.remove ?? ((v: string) => `Remove ${v}`),
    added: options.words?.added ?? ((v: string) => `${v} added`),
    removed: options.words?.removed ?? ((v: string) => `${v} removed`),
    already: options.words?.already ?? ((v: string) => `${v} is already chosen`),
    addNew: options.words?.addNew ?? ((t: string) => `Add “${t}”`),
    full: options.words?.full ?? fullWords,
    limited: options.words?.limited ?? limitedWords,
  };
  const input = box.querySelector<HTMLInputElement>(":scope > input");
  if (input === null) {
    throw new TypeError("enhanceTokens: the field has no <input>");
  }
  const signal = record.replace(box, options.signal);
  if (signal === null) {
    return { values: [], add: () => false, remove: () => undefined };
  }
  const chips = (): HTMLElement[] => chipsOf(box);
  const values = (): string[] => chips().map((c) => c.dataset["value"] ?? "");
  const has = (v: string): HTMLElement | undefined =>
    chips().find((c) => fold(c.dataset["value"] ?? "") === fold(v));
  const together = (): Set<string> => (shared === undefined ? new Set() : counted(shared));
  /** At the shared limit: true once its fields hold `limit.max` values. */
  const atShared = (): boolean => shared !== undefined && together().size >= shared.max;
  /** Whether the field's own limit and the shared one leave room for `v`. A
   *  chip of `v` already here is the caller's check. */
  const room = (v: string): boolean =>
    chips().length < max && (!atShared() || together().has(v.toLowerCase()));
  /** The field can take nothing more: its own limit, or the shared one
   *  with every counted value already here. */
  const full = (): boolean => {
    if (chips().length >= max) {
      return true;
    }
    if (!atShared()) {
      return false;
    }
    const mine = new Set(values().map((v) => v.toLowerCase()));
    return [...together()].every((v) => mine.has(v));
  };
  const tell = (): void => {
    touched(box);
    options.onChange?.(values());
  };
  let heard: { parts: string[]; limits: string[] } | undefined;
  /** Says `message` now, or with the rest of the change `once` runs, a
   *  limit's words after the parts'. */
  const say = (message: string, limit = false): void => {
    if (heard === undefined) {
      announce(message);
      return;
    }
    const list = limit ? heard.limits : heard.parts;
    if (!list.includes(message)) {
      list.push(message);
    }
  };
  /** Runs `change` and says its words in one message, since `announce`
   *  replaces a message said within its pause: a batch would be heard as
   *  its last part only. */
  const once = <T>(change: () => T): T => {
    if (heard !== undefined) {
      return change();
    }
    heard = { parts: [], limits: [] };
    try {
      return change();
    } finally {
      const all = [...heard.parts, ...heard.limits];
      heard = undefined;
      if (all.length > 0) {
        announce(all.join("; "));
      }
    }
  };

  let note = options.note;
  const made = note === undefined;
  if (note === undefined && (Number.isFinite(max) || shared !== undefined)) {
    note = document.createElement("span");
    note.className = "cp-help";
    note.hidden = true;
    box.after(note);
  }
  if (note !== undefined) {
    ensureId(note, "tokens-note");
    toggleId(input, "aria-describedby", note.id, true);
  }
  const placeholder = input.placeholder;
  const served = { readOnly: input.readOnly, disabled: input.getAttribute("aria-disabled") };
  let wasFull = false;
  let wasLimited = false;
  /** Writes the limit's state. `quiet` says nothing, for the opening state
   *  or a change another field made. */
  const limit = (quiet = false): void => {
    const f = full();
    const ownFull = chips().length >= max;
    const limited = !f && atShared();
    setProp(input, "readOnly", f);
    setAttr(input, "aria-disabled", String(f));
    setProp(input, "placeholder", f ? "" : placeholder);
    const most = ownFull || shared === undefined ? max : shared.max;
    // Another field's change runs this for every field on the limit, so one
    // field's words that throw must not stop the others.
    const said = f
      ? safely(
          () => words.full(most),
          () => fullWords(most),
        )
      : limited
        ? safely(
            () => words.limited(most),
            () => limitedWords(most),
          )
        : "";
    if (note !== undefined) {
      note.textContent = said;
      setAttr(note, "hidden", said === "" ? "" : null);
    }
    if (!quiet && ((f && !wasFull) || (limited && !wasLimited))) {
      say(said, true);
    }
    wasFull = f;
    wasLimited = limited;
  };
  /** After this field's change: every field sharing its limit rewrites. */
  const changed = (): void => {
    limit();
    if (shared !== undefined) {
      for (const m of members.get(shared) ?? []) {
        if (m !== self) {
          m.refresh();
        }
      }
    }
  };

  // A disabled field's Remove reads as unavailable, since its press does nothing.
  const unavailable = (button: HTMLButtonElement): void => {
    if (input.disabled) {
      setAttr(button, "aria-disabled", "true");
    } else {
      button.removeAttribute("aria-disabled");
    }
  };
  const dress = (chip: HTMLElement): void => {
    if (name !== undefined && chip.querySelector("input") === null) {
      const hidden = document.createElement("input");
      hidden.type = "hidden";
      hidden.name = name;
      hidden.value = chip.dataset["value"] ?? "";
      chip.append(hidden);
    }
    const button = dressRemove(chip, words.remove(textOf(chip.dataset["value"] ?? "")));
    if (button !== null) {
      setAttr(button, "tabindex", "-1");
      unavailable(button);
    }
  };
  for (const c of chips()) {
    dress(c);
  }

  const make = (v: string): HTMLElement => {
    const chip = document.createElement("span");
    chip.className = "cp-token";
    chip.dataset["value"] = v;
    const text = document.createElement("span");
    text.textContent = textOf(v);
    const button = document.createElement("button");
    chip.append(text, button);
    dress(chip);
    return chip;
  };
  const attempt = (raw: string): boolean => {
    const v = allowNew ? raw.trim() : raw;
    if (v === "") {
      return false;
    }
    const same = has(v);
    if (same !== undefined) {
      same.removeAttribute(AGAIN);
      // Read layout so the shake restarts.
      same.getBoundingClientRect();
      same.setAttribute(AGAIN, "");
      say(words.already(textOf(same.dataset["value"] ?? v)));
      return false;
    }
    if (!room(v)) {
      if (note !== undefined && note.textContent !== "") {
        say(note.textContent, true);
      }
      return false;
    }
    input.before(make(v));
    say(words.added(textOf(v)));
    changed();
    tell();
    return true;
  };
  const add = (raw: string): boolean => once(() => attempt(raw));
  /** Every way typed, pasted or dropped text becomes chips ends here. Adds
   *  each comma-separated part of `text`, the last only when `whole`, and
   *  gives back what the field keeps: the parts refused, each followed by a
   *  comma so the next word starts a part of its own, then the last part. */
  const commit = (text: string, whole: boolean): string =>
    once(() => {
      const parts = text.split(",");
      const tail = whole ? "" : (parts.pop() ?? "").trimStart();
      const kept = parts.map((p) => p.trim()).filter((p) => p !== "" && !attempt(p));
      return [...kept, tail].join(", ");
    });
  const drop = (chip: HTMLElement, next: HTMLElement): void => {
    const v = chip.dataset["value"] ?? "";
    removeChip(chip);
    next.focus();
    once(() => {
      say(words.removed(textOf(v)));
      changed();
    });
    tell();
  };
  const buttonOf = (chip: HTMLElement | undefined): HTMLElement | undefined =>
    chip?.querySelector("button") ?? undefined;

  const listen = until(signal);
  let combo: { refresh(): void } | undefined;
  const self: Member = {
    values,
    refresh: () => {
      limit(true);
      combo?.refresh();
    },
  };
  if (shared !== undefined) {
    members.get(shared)?.add(self);
  }
  // A form's reset and the unsaved-changes guard put the chips back by
  // these, silently, as a reset puts a native field back.
  const key = name ?? "";
  registerPiece(
    {
      element: box,
      value: () => ({ [key]: values() }),
      set: (next) => {
        const chip = box.ownerDocument.activeElement?.closest(".cp-token");
        const focused = chip !== null && chip !== undefined && box.contains(chip);
        for (const c of box.querySelectorAll(":scope > .cp-token")) {
          c.remove();
        }
        for (const v of next[key] ?? []) {
          input.before(make(v));
        }
        if (focused) {
          input.focus();
        }
        limit(true);
        combo?.refresh();
        for (const m of shared === undefined ? [] : (members.get(shared) ?? [])) {
          if (m !== self) {
            m.refresh();
          }
        }
        tell();
      },
      fits: (next) => {
        const vs = next[key] ?? [];
        if (vs.length > max) {
          return `${key} needs at most ${String(max)} values`;
        }
        return new Set(vs.map((v) => v.toLowerCase())).size === vs.length
          ? null
          : `${key} needs each value once`;
      },
    },
    signal,
  );

  const disabling = new MutationObserver(() => {
    for (const c of chips()) {
      const b = c.querySelector("button");
      if (b !== null) {
        unavailable(b);
      }
    }
  });
  disabling.observe(input, { attributeFilter: ["disabled"] });
  box.addEventListener(
    "click",
    (e) => {
      if (input.disabled) {
        return;
      }
      const t = isElement(e.target) ? e.target : null;
      const x = t?.closest(".cp-token > button");
      const chip = x?.parentElement;
      if (isHTML(chip) && chips().includes(chip)) {
        drop(chip, input);
      } else if (t?.closest(".cp-token") === null) {
        input.focus();
      }
    },
    listen,
  );
  box.addEventListener(
    "keydown",
    (e) => {
      const t = isElement(e.target) ? e.target : null;
      const chip = t?.closest<HTMLElement>(".cp-token");
      if (chip === null || chip === undefined || input.disabled) {
        return;
      }
      const all = chips();
      const i = all.indexOf(chip);
      if (e.key === "ArrowLeft") {
        buttonOf(all[Math.max(0, i - 1)])?.focus();
      } else if (e.key === "ArrowRight") {
        (buttonOf(all[i + 1]) ?? input).focus();
      } else if (removesChip(e)) {
        drop(chip, buttonOf(all[i + 1]) ?? buttonOf(all[i - 1]) ?? input);
      } else {
        return;
      }
      e.preventDefault();
    },
    listen,
  );
  input.addEventListener(
    "keydown",
    (e) => {
      if (isImeKey(e)) {
        return;
      }
      const atStart = input.selectionStart === 0 && input.selectionEnd === 0;
      const stuck = input.value === "" || input.readOnly;
      if ((e.key === "Backspace" && stuck) || (e.key === "ArrowLeft" && atStart)) {
        const last = buttonOf(chips().at(-1));
        if (last !== undefined) {
          e.preventDefault();
          last.focus();
        }
      } else if (e.key === "Enter" && suggestions === undefined) {
        // Enter adds; it never submits the form around the field.
        e.preventDefault();
        if (allowNew) {
          input.value = commit(input.value, true);
        }
      }
    },
    listen,
  );
  if (allowNew) {
    // Engines turn the line breaks of text pasted or dropped into a text
    // input into spaces, so lines go in with each break a comma instead.
    const lines = (
      e: Event,
      text: string,
      at: readonly [number, number],
      inputType: "insertFromPaste" | "insertFromDrop",
    ): void => {
      if (e.defaultPrevented || !/[\r\n]/.test(text) || input.readOnly) {
        return;
      }
      e.preventDefault();
      input.focus();
      input.setRangeText(text.replace(LINES, ","), ...at, "end");
      input.dispatchEvent(new InputEvent("input", { inputType, data: text, bubbles: true }));
    };
    input.addEventListener(
      "paste",
      (e) => {
        const end = input.value.length;
        const at = [input.selectionStart ?? end, input.selectionEnd ?? end] as const;
        lines(e, e.clipboardData?.getData("text/plain") ?? "", at, "insertFromPaste");
      },
      listen,
    );
    input.addEventListener(
      "drop",
      (e) => {
        const p = box.ownerDocument.caretPositionFromPoint(e.clientX, e.clientY);
        const n = p?.offsetNode === input ? p.offset : input.value.length;
        lines(e, e.dataTransfer?.getData("text/plain") ?? "", [n, n], "insertFromDrop");
      },
      listen,
    );
    // Pasted or dropped text splits whatever its comma count; a caret edit
    // splits only on a comma it brings in, so editing a kept part never
    // adds that part half typed.
    let before = 0;
    input.addEventListener(
      "beforeinput",
      () => {
        before = commas(input.value);
      },
      listen,
    );
    input.addEventListener(
      "input",
      (e) => {
        const pasted = isInputEvent(e) && e.inputType.startsWith("insertFrom");
        if (pasted || commas(input.value) > before) {
          input.value = commit(input.value, false);
        }
      },
      { ...listen, capture: true },
    );
  }

  if (suggestions !== undefined) {
    const fresh = allowNew ? document.createElement("li") : null;
    if (fresh !== null) {
      fresh.className = "cp-list-row";
      fresh.setAttribute("role", "option");
      fresh.setAttribute(NEW, "");
      fresh.hidden = true;
      // Last, so Enter takes a match before it makes a new value.
      suggestions.append(fresh);
    }
    // With new values allowed, a comma ends a part, so the options match
    // the part being typed, and the parts before it stay in the field.
    const cut = (text: string): readonly [string, string] => {
      const i = allowNew ? text.lastIndexOf(",") : -1;
      return [text.slice(0, i + 1), text.slice(i + 1).trim()];
    };
    const order = matchOrder(suggestions);
    combo = enhanceCombobox(input, suggestions, {
      anchor: box,
      openOnFocus: true,
      // Only a part being typed takes the best match, so Enter after a
      // refused part tries the field again rather than an option.
      autoActivate: (whole) => cut(whole)[1] !== "",
      onQuery: (whole) => {
        const text = cut(whole)[1];
        const q = text.toLowerCase();
        const taken = new Set(values().map(fold));
        const rank = rankBy(text);
        // The offer to add takes no rank, so it sorts after every match.
        const ranks = new Map<HTMLElement, number>();
        let exact = false;
        for (const o of suggestions.querySelectorAll<HTMLElement>(
          `[role="option"]:not([${NEW}])`,
        )) {
          const v = valueOf(o).toLowerCase();
          const r = rank(o.textContent);
          exact ||= v === q;
          ranks.set(o, r);
          setAttr(o, "hidden", taken.has(fold(valueOf(o))) || !room(v) || !matches(r) ? "" : null);
        }
        order.sort((o) => ranks.get(o) ?? Number.POSITIVE_INFINITY);
        if (fresh !== null) {
          setAttr(fresh, "hidden", q === "" || exact || taken.has(q) || !room(q) ? "" : null);
          fresh.dataset["value"] = text;
          fresh.textContent = words.addNew(text);
        }
      },
      onAccept: (option) => {
        if (add(valueOf(option))) {
          const kept = cut(input.value)[0]
            .split(",")
            .map((p) => p.trim())
            .filter((p) => p !== "");
          input.value = kept.length === 0 ? "" : `${kept.join(", ")}, `;
        }
        combo?.refresh();
      },
      // Free text goes the way Enter takes it with no suggestions.
      onText: (text) => {
        if (allowNew) {
          input.value = commit(text, true);
          combo?.refresh();
        }
      },
      signal,
    });
    signal.addEventListener(
      "abort",
      () => {
        order.restore();
        fresh?.remove();
      },
      { once: true },
    );
  }
  signal.addEventListener(
    "abort",
    () => {
      disabling.disconnect();
      input.readOnly = served.readOnly;
      input.placeholder = placeholder;
      if (served.disabled === null) {
        input.removeAttribute("aria-disabled");
      } else {
        input.setAttribute("aria-disabled", served.disabled);
      }
      if (note !== undefined) {
        toggleId(input, "aria-describedby", note.id, false);
      }
      if (made) {
        note?.remove();
      }
      if (shared !== undefined) {
        members.get(shared)?.delete(self);
        for (const m of members.get(shared) ?? []) {
          m.refresh();
        }
      }
    },
    { once: true },
  );
  // The opening state is no change, so it says nothing, and a field joining
  // a shared limit rewrites the others it may have filled.
  limit(true);
  if (shared !== undefined) {
    for (const m of members.get(shared) ?? []) {
      if (m !== self) {
        m.refresh();
      }
    }
  }

  return {
    get values() {
      return values();
    },
    add,
    remove(value) {
      const chip = has(value);
      if (chip !== undefined) {
        drop(chip, input);
      }
    },
  };
}
