/**
 * draw.ts: parts that draw themselves: data and words in, an element out.
 * They write the markup the stylesheet draws, so no screen does.
 * @module
 */

import { h, uid, type Child } from "../../src/core/tree/tree.js";
import { glyph as anyGlyph } from "../../src/foundations/icons/glyph.js";
import type { Place } from "./address.js";
import type { Drawn } from "./icons.js";
import type { Tone } from "./screens.js";
import type { Part } from "./words.js";

export { h, uid, type Child };

/** An icon the stylesheets draw. */
export const glyph = (name: Drawn): HTMLSpanElement => anyGlyph(name);

/** A sentence's text and named places as nodes; `places` makes the element
 *  of each place, and one nobody makes stays text. */
export function sentence(
  parts: readonly Part[],
  places: Readonly<Record<string, (kids: Node[]) => Node>> = {},
): Node[] {
  return parts.map((p) => {
    if (typeof p === "string") {
      return document.createTextNode(p);
    }
    const kids = sentence(p.parts, places);
    const make = Object.hasOwn(places, p.place) ? places[p.place] : undefined;
    return make?.(kids) ?? h("span", {}, ...kids);
  });
}

/** A link inside the app. */
export function link(
  to: Place,
  attrs: Readonly<Record<string, string | undefined>>,
  ...kids: readonly Child[]
): HTMLAnchorElement {
  const a = h("a", attrs, ...kids);
  a.setAttribute("href", to);
  return a;
}

export interface ButtonLook {
  readonly icon?: Drawn | undefined;
  readonly primary?: boolean;
  readonly quiet?: boolean;
  readonly small?: boolean;
  readonly type?: "submit" | "reset";
  /** What a screen reader hears, when the words alone say too little. */
  readonly name?: string;
  readonly attrs?: Readonly<Record<string, string | undefined>>;
}
export function button(words: string, look: ButtonLook = {}): HTMLButtonElement {
  return h(
    "button",
    {
      class: "cp-button",
      type: look.type ?? "button",
      "data-variant": look.primary === true ? "primary" : look.quiet === true ? "quiet" : undefined,
      "data-size": look.small === true ? "sm" : undefined,
      "aria-label": look.name,
      ...look.attrs,
    },
    look.icon !== undefined && glyph(look.icon),
    words,
  );
}
/** A button of one icon, named and tipped by its words. */
export const iconButton = (
  words: string,
  icon: Drawn,
  attrs: Readonly<Record<string, string | undefined>> = {},
): HTMLButtonElement =>
  h(
    "button",
    {
      class: "cp-button",
      type: "button",
      "data-variant": "quiet",
      "aria-label": words,
      "data-cp-tip": words,
      ...attrs,
    },
    glyph(icon),
  );

const LOOKS: Readonly<Record<Tone, Drawn>> = {
  neutral: "circle-minus",
  success: "circle-check",
  warning: "triangle-alert",
  danger: "circle-x",
};
/** How far a thing is: an icon and a word, so colour is never the only sign. */
export const mark = (look: Tone | "waiting", words: string): HTMLSpanElement =>
  look === "waiting"
    ? h("span", { class: "cp-state", "data-cp-state": "busy" }, words)
    : h("span", { class: "cp-state", "data-tone": look }, glyph(LOOKS[look]), words);

/** A place in a list or page with nothing in it, and the way on. */
export const empty = (icon: Drawn, words: string, ...actions: readonly Child[]): HTMLDivElement =>
  h("div", { class: "cp-empty" }, glyph(icon), h("p", {}, words), ...actions);
/** What stands in the place of a list or a form that did not load. */
export const failure = (
  words: string,
  more: string,
  ...actions: readonly Child[]
): HTMLDivElement => {
  const lead = glyph("circle-x");
  lead.dataset["tone"] = "danger";
  return h("div", { class: "cp-empty" }, lead, h("h2", {}, words), h("p", {}, more), ...actions);
};
/** A whole page that says one thing, and the way on. */
export const wholePage = (
  icon: Drawn,
  words: string,
  more: string | undefined,
  ...actions: readonly Child[]
): HTMLDivElement =>
  h(
    "div",
    { class: "cp-empty", "data-variant": "page" },
    glyph(icon),
    h("h1", { tabindex: "-1" }, words),
    more !== undefined && h("p", {}, more),
    ...actions,
  );

export interface Option {
  readonly value: string;
  readonly words: string;
}
/** A field: label, control and help, joined for a screen reader. */
export interface Field {
  readonly root: HTMLElement;
  readonly control: HTMLElement;
}
const row = (
  label: HTMLElement,
  help: string | undefined,
  control: HTMLElement,
  id: string,
): HTMLElement =>
  h(
    "div",
    {
      class: "cp-setting",
      "data-lines": control instanceof HTMLTextAreaElement ? "long" : undefined,
    },
    h(
      "div",
      {},
      label,
      help !== undefined && h("span", { class: "cp-help", id: `${id}-help` }, help),
    ),
    control,
  );

export function textField(
  name: string,
  words: string,
  help: string | undefined,
  value: string,
  kind: "text" | "number" | "long",
): Field {
  const id = uid("field");
  const attrs = {
    class: "cp-input",
    id,
    name,
    "aria-describedby": help === undefined ? undefined : `${id}-help`,
  };
  const control =
    kind === "long"
      ? h("textarea", { ...attrs, rows: "3" })
      : h("input", {
          ...attrs,
          type: "text",
          inputmode: kind === "number" ? "numeric" : undefined,
          autocomplete: "off",
        });
  control.defaultValue = value;
  return {
    root: row(h("label", { class: "cp-label", for: id }, words), help, control, id),
    control,
  };
}
export function choiceField(
  name: string,
  words: string,
  help: string | undefined,
  value: string,
  options: readonly Option[],
): Field {
  const id = uid("field");
  const control = select(options, value, {
    id,
    name,
    "aria-describedby": help === undefined ? undefined : `${id}-help`,
  });
  return {
    root: row(h("label", { class: "cp-label", for: id }, words), help, control, id),
    control: control.querySelector("select") ?? control,
  };
}
export function select(
  options: readonly Option[],
  value: string,
  attrs: Readonly<Record<string, string | undefined>>,
): HTMLSpanElement {
  const list = h("select", { class: "cp-input", ...attrs });
  for (const o of options) {
    const item = h("option", { value: o.value }, o.words);
    item.defaultSelected = o.value === value;
    list.append(item);
  }
  return h("span", { class: "cp-select" }, list);
}
export function yesField(
  name: string,
  words: string,
  help: string | undefined,
  value: boolean,
): Field {
  const id = uid("field");
  const control = h("input", {
    class: "cp-checkbox",
    type: "checkbox",
    id,
    name,
    "aria-describedby": help === undefined ? undefined : `${id}-help`,
  });
  control.defaultChecked = value;
  return {
    root: row(h("label", { class: "cp-label", for: id }, words), help, control, id),
    control,
  };
}
export interface Tick extends Option {
  readonly on: boolean;
  readonly count?: string | undefined;
}
/** Adds a value a newer app sent to a choice or a group that does not offer
 *  it, so that saving the form cannot lose it. */
export function offer(field: Field, name: string, option: Option): void {
  const { control } = field;
  if (control instanceof HTMLSelectElement) {
    if (![...control.options].some((o) => o.value === option.value)) {
      control.append(h("option", { value: option.value }, option.words));
    }
  } else if (![...control.querySelectorAll("input")].some((i) => i.value === option.value)) {
    control.querySelector("ul")?.append(...ticks(name, [{ ...option, on: false }]).children);
  }
}
/** Several of a fixed set, as rows of one plain list. */
export const ticks = (name: string, options: readonly Tick[]): HTMLUListElement =>
  h(
    "ul",
    {
      class: "cp-list",
      role: "list",
      "data-surface": "plain",
      "data-divider": "none",
      "data-density": "control",
    },
    ...options.map((o) => {
      const box = h("input", { class: "cp-checkbox", type: "checkbox", name, value: o.value });
      box.defaultChecked = o.on;
      return h(
        "li",
        {},
        h(
          "label",
          { class: "cp-list-row" },
          box,
          h("span", { class: "cp-cell-stack" }, o.words),
          o.count !== undefined &&
            h(
              "span",
              { "data-part": "end" },
              h("span", { class: "cp-badge", "data-variant": "quiet" }, o.count),
            ),
        ),
      );
    }),
  );
export function severalField(
  name: string,
  words: string,
  help: string | undefined,
  options: readonly Tick[],
): Field {
  const id = uid("field");
  const control = h(
    "div",
    {
      role: "group",
      "aria-labelledby": `${id}-name`,
      "aria-describedby": help === undefined ? undefined : `${id}-help`,
    },
    ticks(name, options),
  );
  return {
    root: row(h("span", { class: "cp-label", id: `${id}-name` }, words), help, control, id),
    control,
  };
}

/** The chips of a field, as they stand before its code is there. */
export const chipsOf = (values: readonly string[]): HTMLElement[] =>
  values.map((v) =>
    h(
      "span",
      { class: "cp-token", "data-value": v },
      h("span", {}, v),
      h("button", { type: "button" }),
    ),
  );
/** Several short texts as chips, with a list that suggests more. The code that
 *  makes it live comes after it. */
export function chipsField(
  words: string,
  help: string | undefined,
  values: readonly string[],
): Field & { readonly box: HTMLElement; readonly list: HTMLElement } {
  const id = uid("field");
  const control = h("input", {
    id,
    type: "text",
    autocomplete: "off",
    readonly: "", // until its code is there: what is typed before would be lost
    "aria-describedby": help === undefined ? undefined : `${id}-help`,
  });
  const box = h("div", { class: "cp-tokens" }, ...chipsOf(values), control);
  const list = h("ul", { class: "cp-popover cp-listbox", id: `${id}-list`, "aria-label": words });
  const root = row(h("label", { class: "cp-label", for: id }, words), help, box, id);
  root.append(list);
  return { root, control, box, list };
}

/** Makes `old` look like `fresh` with the fewest changes, so a row that is
 *  read again keeps its focus, its place and the press under a finger. */
export function become(old: Element, fresh: Element): Element {
  if (old.getAttribute("data-press") !== fresh.getAttribute("data-press")) {
    old.replaceWith(fresh); // another action: a press that began on the old one must not start it
    return fresh;
  }
  if (old.nodeName !== fresh.nodeName) {
    const held = old.contains(document.activeElement);
    old.replaceWith(fresh);
    if (held) {
      fresh.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: true });
    }
    return fresh;
  }
  for (const { name } of [...old.attributes]) {
    if (!fresh.hasAttribute(name) && !name.startsWith("data-cp-") && name !== "id") {
      old.removeAttribute(name);
    }
  }
  for (const { name, value } of fresh.attributes) {
    if (old.getAttribute(name) !== value && name !== "id") {
      old.setAttribute(name, value);
    }
  }
  const was = [...old.childNodes];
  const now = [...fresh.childNodes];
  const lost =
    document.activeElement !== null && old.contains(document.activeElement)
      ? document.activeElement
      : null;
  now.forEach((n, i) => {
    const o = was[i];
    if (o === undefined) {
      old.append(n);
    } else if (o instanceof Element && n instanceof Element) {
      become(o, n);
    } else if (o.nodeType === n.nodeType) {
      if (o.nodeValue !== n.nodeValue) {
        o.nodeValue = n.nodeValue;
      }
    } else {
      o.replaceWith(n);
    }
  });
  for (const o of was.slice(now.length)) {
    o.remove();
  }
  // The pressed button went with its state: the entry itself takes the focus.
  if (lost !== null && !lost.isConnected) {
    old.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: true });
  }
  return old;
}
