/**
 * combobox.ts — the WAI-ARIA combobox with a list popup
 * (https://www.w3.org/WAI/ARIA/apg/patterns/combobox/) over a text field and
 * a `role="listbox"` the host fills: the one filtered-list engine, which the
 * select panel and the palette run on. Enter or a press accepts the option
 * `aria-activedescendant` names, or checks it in a list of several.
 * @module
 */

import { announce } from "../../feedback/announce/announce.js";
import { holdPopup } from "../../overlays/popup/popup.js";
import { toggleId } from "../../core/aria-list/aria-list.js";
import { instances, until } from "../../core/lifetime/lifetime.js";
import { ensureId, setAttr } from "../../core/tree/tree.js";
import { isElement, isNode } from "../../core/realm/realm.js";
import { isImeKey } from "../../core/ime/ime.js";
import { matchOrder, matches, rankBy } from "./match.js";

export interface ComboboxOptions {
  /** Hides each option whose words do not hold the field's text, matched
   *  without case, and puts those that do in the forms guide's match order
   *  inside their group, before `onQuery` runs: its text, or the words this
   *  function reads from it. Default: the host filters in `onQuery`. */
  readonly filter?: boolean | ((option: HTMLElement) => string);
  /** Runs on each edit with the field's text, before the options are read:
   *  the host shows and hides the listbox's options for it. */
  readonly onQuery?: (text: string) => void;
  /** An option was accepted, by Enter or a press. The popup has closed;
   *  call `refresh()` to show the options again. With `multiple`, the
   *  option was checked or unchecked and the popup stays. */
  readonly onAccept: (option: HTMLElement) => void;
  /** A choice of several: each option's `aria-selected` says whether it is
   *  checked, Enter or a press flips the active one, and Enter with none
   *  active does nothing, so it never submits the field's form. Default
   *  false. */
  readonly multiple?: boolean;
  /** Enter with no active option, with the field's text. Without it, Enter
   *  does what the field does alone, such as submitting its form. */
  readonly onText?: (text: string) => void;
  /** Runs once typing has paused for `settle` ms, with the field's text,
   *  for work too costly for each keystroke, such as a filter in the URL. */
  readonly onSettle?: (text: string) => void;
  /** The pause `onSettle` waits for, in ms. Default 250. */
  readonly settle?: number;
  /** Makes the first option active as typed text changes the options, so
   *  Enter takes the best match. A function decides it from the field's
   *  text, as for a field whose last part alone is matched. Default false:
   *  Enter with nothing active goes to `onText`. */
  readonly autoActivate?: boolean | ((text: string) => boolean);
  /** Shows the options when the field takes focus, and when it is pressed
   *  again. Default false: typing, ArrowDown or Alt+ArrowDown shows them. */
  readonly openOnFocus?: boolean;
  /** Escape in a field whose popup is closed empties it. Default true. */
  readonly clearOnEscape?: boolean;
  /** What the popup sits under, as its implicit anchor. Default: the
   *  field. */
  readonly anchor?: HTMLElement;
  /** Keeps the listbox in place and shown, as in a command palette: it is
   *  no popover, the field stays expanded, `autoActivate` makes the first
   *  option active with no text too, and Escape is left to what holds the
   *  field, such as its dialog. Default false. */
  readonly inline?: boolean;
  /** The element shown as the popup, holding the listbox and `empty`.
   *  Default: the listbox itself. */
  readonly popup?: HTMLElement;
  /** The no-match line, a `p.cp-empty` beside the listbox, shown and said
   *  to a screen reader while typed text matches no option. Without it,
   *  the popup closes when no option is left. */
  readonly empty?: HTMLElement;
  /** Removes the listeners and the field's combobox attributes, and closes
   *  the popup, as a second call on the same field does. */
  readonly signal?: AbortSignal;
}

/** The handle of one call. Once a second call on the same field replaces
 *  it, or its signal aborts, both do nothing. */
export interface Combobox {
  /** Runs `onQuery` with the field's text and reads the options again, as
   *  after the host changed them. Until then, Enter takes nothing for an
   *  active option the host removed or hid. */
  refresh(): void;
  /** Closes the popup, keeping the text. */
  close(): void;
}

const ACTIVE = "data-cp-active";

const record = instances();

/**
 * `input` is a text `<input>`. `listbox` is the `role="listbox"` that holds
 * its `role="option"` rows; it, or `popup` when given, becomes a manual
 * popover placed under `anchor`. An option that is hidden, or inside a
 * hidden part of the listbox, is out of the list; one `aria-disabled="true"`
 * shows but the keys and a press skip it. The option the keys reach has
 * `data-cp-active`. A second call on the same field replaces the first.
 */
export function enhanceCombobox(
  input: HTMLInputElement,
  listbox: HTMLElement,
  options: ComboboxOptions,
): Combobox {
  const { filter, onQuery, onAccept, onText, onSettle, empty } = options;
  const multiple = options.multiple === true;
  const settleMs = options.settle ?? 250;
  const anchor = options.anchor ?? input;
  const inline = options.inline === true;
  const popup = options.popup ?? listbox;
  let active: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const all = (): HTMLElement[] => [...listbox.querySelectorAll<HTMLElement>('[role="option"]')];
  const shown = (o: HTMLElement): boolean => {
    const hidden = o.closest<HTMLElement>("[hidden]");
    return hidden === null || hidden === listbox || !listbox.contains(hidden);
  };
  const visible = (): HTMLElement[] =>
    all().filter((o) => o.getAttribute("aria-disabled") !== "true" && shown(o));
  const wordsOf = typeof filter === "function" ? filter : (o: HTMLElement): string => o.textContent;
  const isOpen = (): boolean => inline || popup.matches(":popover-open");
  const mark = (option: HTMLElement | null): void => {
    active?.removeAttribute(ACTIVE);
    active = option;
    option?.setAttribute(ACTIVE, "");
    // In a choice of several, aria-selected says what is checked.
    if (!multiple) {
      for (const o of all()) {
        setAttr(o, "aria-selected", String(o === option));
      }
    }
    if (option === null) {
      input.removeAttribute("aria-activedescendant");
      return;
    }
    setAttr(input, "aria-activedescendant", ensureId(option, "option"));
    option.scrollIntoView({ block: "nearest" });
  };
  const close = (): void => {
    mark(null);
    if (inline) {
      return;
    }
    setAttr(input, "aria-expanded", "false");
    if (isOpen()) {
      popup.hidePopover();
    }
  };
  const focused = (): boolean =>
    (input.getRootNode() as Document | ShadowRoot).activeElement === input;
  /** Shows or hides the popup and the no-match line for the options now
   *  shown. */
  const update = (activate: "keep" | "first" | "last" | "none"): void => {
    const list = visible();
    // A disabled option that matches still shows, so the list is not empty.
    const any = all().some(shown);
    const none = !any && input.value.trim() !== "";
    // Focus stays in the field, so the line showing says nothing by itself.
    if (empty?.hidden === none) {
      empty.hidden = !none;
      if (none) {
        announce(empty.textContent.trim());
      }
    }
    if (!inline) {
      if (!focused() || !(any || (none && empty !== undefined))) {
        close();
        return;
      }
      if (!isOpen()) {
        popup.showPopover({ source: anchor });
      }
      setAttr(input, "aria-expanded", "true");
    }
    if (activate === "first") {
      mark(list[0] ?? null);
    } else if (activate === "last") {
      mark(list.at(-1) ?? null);
    } else if (activate === "none" || active === null || !list.includes(active)) {
      mark(null);
    }
  };
  const best = (): "first" | "keep" => {
    const auto = options.autoActivate;
    const on =
      typeof auto === "function"
        ? auto(input.value)
        : auto === true && (inline || input.value.trim() !== "");
    return on ? "first" : "keep";
  };
  const filtering = filter !== undefined && filter !== false;
  const order = matchOrder(listbox);
  const query = (): void => {
    if (filtering) {
      const rank = rankBy(input.value);
      const ranks = new Map(all().map((o) => [o, rank(wordsOf(o))]));
      for (const [o, r] of ranks) {
        setAttr(o, "hidden", matches(r) ? null : "");
      }
      order.sort((o) => ranks.get(o) ?? Number.POSITIVE_INFINITY);
    }
    onQuery?.(input.value);
  };
  const accept = (option: HTMLElement): void => {
    if (multiple) {
      option.setAttribute("aria-selected", String(option.getAttribute("aria-selected") !== "true"));
      mark(option);
    } else {
      close();
    }
    onAccept(option);
  };

  const signal = record.replace(input, options.signal);
  if (signal === null) {
    return { refresh: () => undefined, close: () => undefined };
  }
  const listen = until(signal);
  ensureId(listbox, "listbox");
  listbox.setAttribute("role", "listbox");
  if (multiple) {
    listbox.setAttribute("aria-multiselectable", "true");
  }
  // A long list scrolls, and a scroller with nothing focusable in it is a
  // Tab stop in Chromium and Firefox; focus belongs in the field.
  // (https://chromestatus.com/feature/5231964663578624)
  const ownTab = listbox.hasAttribute("tabindex");
  if (!ownTab) {
    listbox.tabIndex = -1;
  }
  if (!inline) {
    if (!popup.hasAttribute("popover")) {
      popup.popover = "manual";
    }
    holdPopup(popup, signal);
  }
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  toggleId(input, "aria-controls", listbox.id, true);
  input.setAttribute("aria-expanded", String(inline));

  input.addEventListener(
    "input",
    () => {
      query();
      update(best());
      if (onSettle !== undefined) {
        clearTimeout(timer);
        timer = setTimeout(() => {
          onSettle(input.value);
        }, settleMs);
      }
    },
    listen,
  );
  for (const event of ["focus", "click"]) {
    input.addEventListener(
      event,
      () => {
        if (options.openOnFocus === true && (event === "focus" || !isOpen())) {
          query();
          update("none");
        }
      },
      listen,
    );
  }
  input.addEventListener(
    "keydown",
    (e) => {
      if (isImeKey(e)) {
        return;
      }
      const list = visible();
      const at = active === null ? -1 : list.indexOf(active);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (!isOpen()) {
          query();
          update(e.altKey ? "none" : "first");
        } else if (!e.altKey) {
          mark(list[(at + 1) % list.length] ?? null);
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (e.altKey) {
          close();
        } else if (!isOpen()) {
          query();
          update("last");
        } else {
          mark(list.at(at <= 0 ? -1 : at - 1) ?? null);
        }
      } else if (e.key === "Enter") {
        if (active !== null && !list.includes(active)) {
          // The host replaced or hid the row the keys reached: the Enter was
          // aimed at it, so it takes nothing, as a press on it would, rather
          // than reaching onText or the form.
          e.preventDefault();
          mark(null);
        } else if (multiple) {
          // A filter that matched nothing would apply a choice nobody
          // looked at.
          e.preventDefault();
          if (active !== null) {
            accept(active);
          }
        } else if (isOpen() && active !== null) {
          e.preventDefault();
          accept(active);
        } else if (onText !== undefined) {
          e.preventDefault();
          close();
          onText(input.value);
        }
      } else if (e.key === "Escape" && !inline) {
        // Handled here, so a dialog holding the field stays open.
        if (isOpen()) {
          e.preventDefault();
          close();
        } else if (input.value !== "" && options.clearOnEscape !== false) {
          e.preventDefault();
          input.value = "";
          input.dispatchEvent(new Event("input", { bubbles: true }));
          // The edit shows every option again; the Escape that made it does not.
          close();
        }
      } else if (e.key === "Tab") {
        close();
      }
    },
    listen,
  );
  // A press on the popup keeps focus in the field, so the field never blurs
  // and the click lands.
  popup.addEventListener(
    "pointerdown",
    (e) => {
      e.preventDefault();
    },
    listen,
  );
  listbox.addEventListener(
    "click",
    (e) => {
      const o = isElement(e.target) ? e.target.closest<HTMLElement>('[role="option"]') : null;
      if (o !== null && visible().includes(o)) {
        accept(o);
      }
    },
    listen,
  );
  input.addEventListener(
    "focusout",
    (e) => {
      if (!(isNode(e.relatedTarget) && popup.contains(e.relatedTarget))) {
        close();
      }
    },
    listen,
  );
  signal.addEventListener(
    "abort",
    () => {
      clearTimeout(timer);
      close();
      order.restore();
      if (!ownTab) {
        listbox.removeAttribute("tabindex");
      }
      toggleId(input, "aria-controls", listbox.id, false);
      for (const a of ["role", "aria-autocomplete", "aria-expanded", "aria-activedescendant"]) {
        input.removeAttribute(a);
      }
    },
    { once: true },
  );

  return {
    refresh() {
      if (!signal.aborted) {
        query();
        update(best());
      }
    },
    close() {
      if (!signal.aborted) {
        close();
      }
    },
  };
}
