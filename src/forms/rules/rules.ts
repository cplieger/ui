/**
 * rules.ts — `enhanceRules()` runs a `.cp-rules` list of sentences: each
 * rule's + adds a target up to `max`, each target's remove shows while its
 * rule holds more than one, a rule's own remove takes it away, and "Add a
 * rule" appends one. Focus always lands on a button, never on a picker,
 * since a focused `<select>` opens its picker at once on iOS. The rules are
 * one field of a guarded form, as `./pairs`' rows are.
 * @module
 */

import { announce } from "../../feedback/announce/announce.js";
import { until } from "../../core/lifetime/lifetime.js";
import { dressGlyph, glyph } from "../../foundations/icons/glyph.js";
import { type Values, registerPiece, touched } from "../form/pieces.js";
import {
  addRow,
  asList,
  fieldsOf,
  readField,
  removeRow,
  rowsOf,
  settle,
  writeField,
} from "../rows/rows.js";

/** The words the rules write and say. `when` is a rule's `data-when`, such
 *  as "when the audio is Japanese", and `name` a target's chosen text. */
export interface RulesWords {
  /** A rule's + button. Default "Add another {when}", or at `max` "Add
   *  another {when}. {max} is the most." */
  readonly add?: (when: string, full: boolean, max: number) => string;
  /** A target's remove. Default "Remove {name} {when}". */
  readonly removeTarget?: (name: string, when: string) => string;
  /** A rule's own remove. Default "Remove the rule {when}". */
  readonly removeRule?: (when: string) => string;
  /** Said when a target goes. Default "{name} removed". */
  readonly removed?: (name: string) => string;
  /** Said when a rule goes. Default "Rule {when} removed". */
  readonly ruleRemoved?: (when: string) => string;
  /** Said when a rule reaches `max`. Default "{max} is the most". */
  readonly full?: (max: number) => string;
}

export interface RulesOptions {
  /** The most targets a rule holds. Default: no limit. */
  readonly max?: number;
  /** A new target's control for `rule`, such as a `.cp-select`. The rules
   *  wrap it with its remove button. */
  readonly target: (rule: HTMLElement) => HTMLElement;
  /** A new rule, for the `data-add-rule` button: an `<li>` with
   *  `data-when` and its `data-part="when"`, `"verb"` and `"targets"`. The
   *  rules add its buttons. */
  readonly rule?: () => HTMLLIElement;
  readonly words?: RulesWords;
  /** After each add and removal. */
  readonly onChange?: () => void;
  /** Removes the listeners. */
  readonly signal?: AbortSignal;
}

/** One rule as the guard holds it. */
interface Held {
  readonly when: string;
  readonly fixed: boolean;
  /** Its condition's pickers, such as the audio language. */
  readonly parts: readonly string[];
  readonly targets: readonly string[];
}

/** Names an icon-only button, and gives it the same words as its tip. */
function name(b: Element, words: string): void {
  b.setAttribute("aria-label", words);
  b.setAttribute("data-cp-tip", words);
}

/** A quiet button holding only its glyph, + to add a target, × to remove. */
function button(part: string): HTMLButtonElement {
  const b = document.createElement("button");
  b.className = "cp-button";
  b.type = "button";
  b.dataset["variant"] = "quiet";
  b.dataset["size"] = "sm";
  b.setAttribute(part, "");
  b.append(glyph(part === "data-add-target" ? "plus" : "x"));
  return b;
}

/** The text a target's control shows: a select's chosen option, else its
 *  value or its words. */
function nameOf(target: Element): string {
  const control = target.querySelector("select, input, [role='combobox']");
  if (control instanceof HTMLSelectElement) {
    return control.selectedOptions[0]?.text ?? control.value;
  }
  if (control instanceof HTMLInputElement) {
    return control.value;
  }
  return (control?.textContent ?? target.textContent).trim();
}

/**
 * `rules` is a `.cp-rules` holding an `<ol>` of rules, each an `<li>` with
 * `data-when` and a `data-part="targets"` of `.cp-rule-target`s, and a
 * `data-add-rule` button after the list. Rules in the markup are taken as
 * they are; a rule with `data-fixed`, such as the default one, gets no
 * remove of its own.
 */
export function enhanceRules(rules: HTMLElement, options: RulesOptions): void {
  const { max = Infinity, signal, onChange } = options;
  const words = {
    add:
      options.words?.add ??
      ((when: string, full: boolean, n: number) =>
        full ? `Add another ${when}. ${String(n)} is the most.` : `Add another ${when}`),
    removeTarget:
      options.words?.removeTarget ?? ((name: string, when: string) => `Remove ${name} ${when}`),
    removeRule: options.words?.removeRule ?? ((w: string) => `Remove the rule ${w}`),
    removed: options.words?.removed ?? ((name: string) => `${name} removed`),
    ruleRemoved: options.words?.ruleRemoved ?? ((w: string) => `Rule ${w} removed`),
    full: options.words?.full ?? ((n: number) => `${String(n)} is the most`),
  };
  const list = rules.querySelector<HTMLOListElement>(":scope > ol");
  if (list === null || signal?.aborted === true) {
    return;
  }
  asList(list);
  const listen = until(signal);
  const when = (row: HTMLElement): string => row.dataset["when"] ?? "";
  const boxOf = (row: HTMLElement): HTMLElement | null =>
    row.querySelector<HTMLElement>('[data-part="targets"]');
  const targetsOf = (row: HTMLElement): HTMLElement[] => {
    const box = boxOf(row);
    return box === null ? [] : rowsOf(box, ".cp-rule-target");
  };
  const rulesOf = (): HTMLElement[] => rowsOf(list, "li");

  const sync = (row: HTMLElement): void => {
    const all = targetsOf(row);
    for (const t of all) {
      const x = t.querySelector<HTMLButtonElement>("[data-remove-target]");
      if (x !== null) {
        x.hidden = all.length < 2;
        name(x, words.removeTarget(nameOf(t), when(row)));
      }
    }
    const add = row.querySelector<HTMLButtonElement>("[data-add-target]");
    if (add !== null) {
      const full = all.length >= max;
      add.toggleAttribute("aria-disabled", full);
      if (full) {
        add.setAttribute("aria-disabled", "true");
      }
      name(add, words.add(when(row), full, max));
    }
  };

  /** Gives `target` its remove button once, and a page's own its ×. */
  const dress = (target: HTMLElement): HTMLElement => {
    const x = target.querySelector("[data-remove-target]");
    if (x === null) {
      target.append(button("data-remove-target"));
    } else {
      dressGlyph(x, "x");
    }
    return target;
  };

  /** Gives `row` its + and, unless it is fixed, its own remove. */
  const fit = (row: HTMLElement): void => {
    for (const t of targetsOf(row)) {
      dress(t);
    }
    let acts = row.querySelector<HTMLElement>(':scope > [data-part="actions"]');
    if (acts === null) {
      acts = document.createElement("span");
      acts.dataset["part"] = "actions";
      row.append(acts);
    }
    if (acts.querySelector("[data-add-target]") === null) {
      acts.append(button("data-add-target"));
    }
    if (!row.hasAttribute("data-fixed") && acts.querySelector("[data-remove-rule]") === null) {
      acts.append(button("data-remove-rule"));
    }
    const add = acts.querySelector("[data-add-target]");
    if (add !== null) {
      dressGlyph(add, "plus");
    }
    const remove = acts.querySelector<HTMLButtonElement>("[data-remove-rule]");
    if (remove !== null) {
      dressGlyph(remove, "x");
      name(remove, words.removeRule(when(row)));
    }
    sync(row);
  };

  const newTarget = (row: HTMLElement): HTMLElement => {
    const target = document.createElement("span");
    target.className = "cp-rule-target";
    target.append(options.target(row));
    return dress(target);
  };

  const changed = (): void => {
    touched(rules);
    onChange?.();
  };

  const controls = (el: Element | null): string[] =>
    el === null ? [] : fieldsOf(el).map(([, c]) => readField(c));
  const hold = (row: HTMLElement): Held => ({
    when: when(row),
    fixed: row.hasAttribute("data-fixed"),
    parts: controls(row.querySelector('[data-part="when"]')),
    targets: targetsOf(row).map((t) => controls(t)[0] ?? ""),
  });
  const write = (el: Element | null, values: readonly string[]): void => {
    for (const [i, [, c]] of (el === null ? [] : fieldsOf(el)).entries()) {
      const v = values[i];
      if (v !== undefined) {
        writeField(c, v);
      }
    }
  };

  // A removed rule comes back as the page drew it, else from `rule()`.
  const drawn = new Map<string, HTMLElement>();
  for (const row of rulesOf()) {
    fit(row);
    if (!row.hasAttribute("data-fixed") && !drawn.has(when(row))) {
      drawn.set(when(row), row.cloneNode(true) as HTMLElement);
    }
  }

  /** Puts the rules back as `held` with no announcement and no motion. A
   *  fixed rule is never dropped, and a rule nothing can make again is
   *  left out. */
  const put = (held: readonly Held[]): void => {
    const focused = document.activeElement;
    settle(list);
    const fixed = rulesOf().filter((r) => r.hasAttribute("data-fixed"));
    for (const r of rulesOf()) {
      if (!r.hasAttribute("data-fixed")) {
        r.remove();
      }
    }
    // A fixed rule already in its place stays put: moving a node blurs it.
    let at = list.firstElementChild;
    for (const h of held) {
      const row = h.fixed
        ? fixed.shift()
        : ((drawn.get(h.when)?.cloneNode(true) as HTMLElement | undefined) ?? options.rule?.());
      if (row === undefined) {
        continue;
      }
      if (row === at) {
        at = row.nextElementSibling;
      } else {
        list.insertBefore(row, at);
      }
      fit(row);
      const box = boxOf(row);
      if (box !== null) {
        settle(box);
        for (const t of targetsOf(row).slice(Math.max(1, h.targets.length))) {
          t.remove();
        }
        while (targetsOf(row).length < h.targets.length) {
          box.append(newTarget(row));
        }
      }
      write(row.querySelector('[data-part="when"]'), h.parts);
      for (const [i, t] of targetsOf(row).entries()) {
        write(t, [h.targets[i] ?? ""]);
      }
      sync(row);
    }
    if (focused !== null && !focused.isConnected) {
      (
        list.querySelector<HTMLButtonElement>("[data-add-target]") ??
        rules.querySelector<HTMLButtonElement>("[data-add-rule]")
      )?.focus();
    }
  };

  rules.addEventListener(
    "click",
    (e) => {
      const t = e.target instanceof Element ? e.target : null;
      const b = t?.closest<HTMLButtonElement>("button");
      if (b === null || b === undefined || !rules.contains(b)) {
        return;
      }
      const row = b.closest<HTMLElement>("ol > li");
      if (b.hasAttribute("data-add-target") && row !== null) {
        if (b.getAttribute("aria-disabled") === "true") {
          return;
        }
        const box = boxOf(row);
        if (box === null) {
          return;
        }
        addRow(box, newTarget(row));
        sync(row);
        if (targetsOf(row).length >= max) {
          announce(words.full(max));
        }
        changed();
      } else if (b.hasAttribute("data-remove-target") && row !== null) {
        const target = b.closest<HTMLElement>(".cp-rule-target");
        if (target === null) {
          return;
        }
        const gone = nameOf(target);
        removeRow(target, ".cp-rule-target");
        sync(row);
        row.querySelector<HTMLButtonElement>("[data-add-target]")?.focus();
        announce(words.removed(gone));
        changed();
      } else if (b.hasAttribute("data-remove-rule") && row !== null) {
        const gone = when(row);
        const next = removeRow(row, "li");
        (
          next?.querySelector<HTMLButtonElement>("[data-add-target]") ??
          rules.querySelector<HTMLButtonElement>("[data-add-rule]")
        )?.focus();
        announce(words.ruleRemoved(gone));
        changed();
      } else if (b.hasAttribute("data-add-rule") && options.rule !== undefined) {
        const r = options.rule();
        fit(r);
        addRow(list, r);
        r.querySelector<HTMLButtonElement>("[data-add-target]")?.focus();
        changed();
      }
    },
    listen,
  );
  // A target's chosen text names its remove.
  rules.addEventListener(
    "change",
    (e) => {
      const row = e.target instanceof Element ? e.target.closest<HTMLElement>("ol > li") : null;
      if (row !== null) {
        sync(row);
      }
    },
    listen,
  );
  registerPiece(
    {
      element: rules,
      value: () => ({ "": rulesOf().map((r) => JSON.stringify(hold(r))) }),
      set: (next: Values) => {
        put((next[""] ?? []).map((v) => JSON.parse(v) as Held));
        touched(rules);
        onChange?.();
      },
    },
    signal,
  );
}
