/**
 * dom.ts — the nodes the account screens build, with DOM calls and
 * `textContent` only and no `style` attribute, so caller text stays text
 * and a strict content security policy accepts them.
 * @module
 */

import type { IconName } from "../../foundations/icons/icons.js";
import { glyph, type Tone } from "../../foundations/icons/glyph.js";
import { date } from "../../core/format/format.js";
import { htmlInstant, instantDate } from "./instant.js";
import { enhanceScrollRegion } from "../../core/scroll-region/scroll-region.js";
import { toggleId } from "../../core/aria-list/aria-list.js";
import { h, uid } from "../../core/tree/tree.js";
import type { AccountWords } from "./words.js";

/** An id unique on the page. */
export function accountId(part: string): string {
  return uid(`account-${part}`);
}

export function heading(level: number, text: string): HTMLHeadingElement {
  const headline = h(`h${String(Math.min(6, Math.max(1, level)))}` as "h1", {}, text);
  headline.id = accountId("title");
  return headline;
}

interface Info {
  readonly name: string;
  readonly text: string;
}

/** What `text` explains about `label`, for the small "i" beside it. */
export const about = (w: AccountWords, label: string, text: string): Info => ({
  name: w["form.about"](label),
  text,
});

/** The small "i" that explains the text it stands beside. */
export function infoGlyph({ name, text }: Info): HTMLButtonElement {
  const button = h("button", { class: "cp-info" });
  button.type = "button";
  button.dataset["cpTip"] = text;
  button.dataset["cpTipToggle"] = "";
  button.append(h("span", { class: "cp-visually-hidden" }, name));
  return button;
}

interface FieldSpec {
  readonly label: string;
  readonly name: string;
  readonly autocomplete: string;
  readonly type?: "text" | "password";
  /** Holds a one-time code. A password field is secret without it. */
  readonly secret?: boolean;
  /** In sight under it: what a person has to know to fill it in. */
  readonly help?: string;
  /** Behind the small "i" beside its label, which is called `name`. */
  readonly info?: Info;
  readonly value?: string;
  /** Marks a field the submit needs, as step 2 of the forms pattern asks:
   *  `aria-required`, never `required`, with `label` in the label when the
   *  field has help, else `help` as its help. */
  readonly required?: { readonly label: string; readonly help: string };
}

export interface Field {
  readonly root: HTMLDivElement;
  readonly input: HTMLInputElement;
}

/** The fields that hold a password, a token or a one-time code. */
const secrets = new WeakSet<HTMLInputElement>();

const secretsIn = (root: ParentNode): HTMLInputElement[] =>
  [...root.querySelectorAll("input")].filter((i) => secrets.has(i) && i.value !== "");

/** Empties the secret fields in `root`. */
export function forget(root: ParentNode): void {
  for (const input of secretsIn(root)) {
    input.value = "";
  }
}

/** Empties the secret fields in `root` as `life` ends, and as the page is
 *  left, since the back/forward cache keeps the page as it stands. */
export function forgetting(root: ParentNode, life: AbortSignal): void {
  addEventListener(
    "pagehide",
    () => {
      for (const input of secretsIn(root)) {
        // Out of the page while it is emptied: Chromium drops a page it is
        // about to keep when a password field in it is emptied by script.
        const place = document.createComment("");
        input.replaceWith(place);
        input.value = "";
        place.replaceWith(input);
      }
    },
    { signal: life },
  );
  life.addEventListener(
    "abort",
    () => {
      forget(root);
    },
    { once: true },
  );
}

/** A `.cp-field`: label, input, and help under them. A text field takes
 *  no capitals, correction or spell check, since it holds names and
 *  codes. */
export function field(spec: FieldSpec): Field {
  const root = h("div", { class: "cp-field" });
  const input = h("input", { class: "cp-input" });
  input.id = accountId(spec.name);
  input.name = spec.name;
  input.type = spec.type ?? "text";
  input.setAttribute("autocomplete", spec.autocomplete);
  if (spec.type === "password" || spec.secret === true) {
    secrets.add(input);
  }
  if (spec.type !== "password") {
    input.setAttribute("autocapitalize", "none");
    input.setAttribute("autocorrect", "off");
    input.spellcheck = false;
  }
  if (spec.value !== undefined) {
    input.value = spec.value;
  }
  const label = h("label", { class: "cp-label" }, spec.label);
  label.htmlFor = input.id;
  if (spec.info === undefined) {
    root.append(label, input);
  } else {
    // A screen reader hears it with the field, without a way to the glyph.
    const info = h("p", {}, spec.info.text);
    info.id = `${input.id}-info`;
    info.hidden = true;
    toggleId(input, "aria-describedby", info.id, true);
    const named = h("div");
    named.append(label, infoGlyph(spec.info));
    root.append(named, input, info);
  }
  if (spec.required !== undefined) {
    input.setAttribute("aria-required", "true");
    if (spec.help !== undefined || spec.info !== undefined) {
      label.append(" ", h("span", { class: "cp-required" }, spec.required.label));
    }
  }
  const helpText = spec.help ?? (spec.info === undefined ? spec.required?.help : undefined);
  if (helpText !== undefined) {
    const help = h("p", { class: "cp-help" }, helpText);
    help.id = `${input.id}-help`;
    toggleId(input, "aria-describedby", help.id, true);
    root.append(help);
  }
  return { root, input };
}

/** The field for the name a person signs in with, their mail address. A
 *  name from before signs in too, and access takes addresses that
 *  `type="email"` refuses, so the browser checks no shape. */
export function addressField(w: AccountWords, spec: Partial<FieldSpec> = {}): Field {
  const f = field({
    label: w["address.label"],
    name: "username",
    autocomplete: "username",
    ...spec,
  });
  f.input.inputMode = "email";
  return f;
}

interface PasswordField extends Field {
  readonly reveal: HTMLButtonElement;
}

/** A password field with its quiet Show button inside its end, in a
 *  `.cp-input-wrap`, for `enhanceReveal`. */
export function passwordField(spec: Omit<FieldSpec, "type">, show: string): PasswordField {
  const { root, input } = field({ ...spec, type: "password" });
  const wrap = h("div", { class: "cp-input-wrap" });
  const reveal = h("button", { class: "cp-button" });
  reveal.type = "button";
  reveal.dataset["variant"] = "quiet";
  reveal.setAttribute("aria-label", show);
  reveal.dataset["cpTip"] = show;
  reveal.setAttribute("aria-pressed", "false");
  reveal.append(glyph("eye"), glyph("eye-off", "on"));
  input.replaceWith(wrap);
  wrap.append(input, reveal);
  return { root, input, reveal };
}

interface ButtonSpec {
  readonly icon?: IconName;
  readonly primary?: boolean;
  readonly type?: "submit" | "button";
}

/** A `.cp-button` with the busy and done glyphs and the `.cp-roll`
 *  `enhanceConfirm` needs. */
export function actionButton(text: string, spec: ButtonSpec = {}): HTMLButtonElement {
  const button = h("button", { class: "cp-button" });
  button.type = spec.type ?? "button";
  if (spec.primary === true) {
    button.dataset["variant"] = "primary";
  }
  if (spec.icon !== undefined) {
    button.append(glyph(spec.icon));
  }
  button.append(
    glyph("spinner-arc", "busy"),
    glyph("check", "done"),
    h("span", { class: "cp-roll" }, text),
  );
  return button;
}

/** A `.cp-button` of `icon` and `text`, for a press with no busy state of
 *  its own, such as one opening a dialog. */
export function plainButton(text: string, icon?: IconName): HTMLButtonElement {
  const button = h("button", { class: "cp-button" });
  button.type = "button";
  if (icon !== undefined) {
    button.append(glyph(icon));
  }
  button.append(text);
  return button;
}

/** A `<p>` of `className` holding `content`, a host's words or node. */
export function line(className: string, content: string | Node): HTMLParagraphElement {
  const p = h("p", { class: className });
  p.append(content);
  return p;
}

/** A form's shape while its state loads. */
export function sketch(): HTMLElement {
  const box = h("div", { class: "cp-stack" });
  box.setAttribute("aria-hidden", "true");
  for (const variant of ["heading", "", "heading", "", "last"]) {
    const bar = h("span", { class: "cp-skeleton" });
    if (variant !== "") {
      bar.dataset["variant"] = variant;
    }
    box.append(bar);
  }
  return box;
}

/** A `.cp-state`: the state of a thing in its row, its tone's glyph then
 *  its word. */
export function stateMark(tone: Tone, icon: IconName, text: string): HTMLSpanElement {
  const span = h("span", { class: "cp-state" });
  span.dataset["tone"] = tone;
  span.append(glyph(icon), text);
  return span;
}

/** A small `.cp-button` for a table row's actions. */
export function rowButton(
  text: string,
  spec: ButtonSpec & { readonly label?: string } = {},
): HTMLButtonElement {
  const button = actionButton(text, spec);
  button.dataset["size"] = "sm";
  if (spec.label !== undefined) {
    button.setAttribute("aria-label", spec.label);
  }
  return button;
}

interface Column {
  readonly text: string;
  /** `"actions"` for the last column of row buttons, `"expand"` for the
   *  first, of the buttons that open a row's detail. */
  readonly col?: "actions" | "expand";
  readonly priority?: "low" | "mid";
}

/** A flush `.cp-panel` holding a `.cp-table` named by `title`, and its
 *  body. While the table is wider than the panel, the panel is a region
 *  named `scrolls(title's text)` that takes focus for the arrow keys; a
 *  table that fits adds no stop and no landmark beside its section, once
 *  focus is off the panel. The panel's `data-cp-action` is
 *  `table-<title's id>`, so a redraw puts focus back on it only when the
 *  caller passes a title with the same id on every draw. */
export function table(
  title: HTMLElement,
  columns: readonly Column[],
  scrolls: (title: string) => string,
): { readonly root: HTMLElement; readonly body: HTMLTableSectionElement } {
  const root = h("div", { class: "cp-panel" });
  root.dataset["flush"] = "";
  root.dataset["cpAction"] = `table-${title.id}`;
  const t = h("table", { class: "cp-table" });
  t.setAttribute("aria-labelledby", title.id);
  const row = h("tr");
  for (const c of columns) {
    const th = h("th");
    th.scope = "col";
    if (c.col === "actions") {
      th.dataset["col"] = "actions";
      th.append(h("span", { class: "cp-hidden-narrow" }, c.text));
    } else if (c.col === "expand") {
      th.dataset["col"] = "expand";
      th.append(h("span", { class: "cp-visually-hidden" }, c.text));
    } else {
      th.textContent = c.text;
    }
    if (c.priority !== undefined) {
      th.dataset["priority"] = c.priority;
    }
    row.append(th);
  }
  const head = h("thead");
  head.append(row);
  const body = h("tbody");
  t.append(head, body);
  root.append(t);
  enhanceScrollRegion(root, { label: scrolls(title.textContent.trim()) });
  return { root, body };
}

/** A table cell holding `content`. */
export function cell(...content: (string | Node)[]): HTMLTableCellElement {
  const td = h("td");
  td.append(...content);
  return td;
}

/** A `.cp-cell-stack` of `top` over a muted `<small>` line for each of
 *  `lines`. */
export function cellStack(top: string | Node, ...lines: (string | Node)[]): HTMLDivElement {
  const box = h("div", { class: "cp-cell-stack" });
  box.append(top);
  for (const l of lines) {
    const small = h("small");
    small.append(l);
    box.append(small);
  }
  return box;
}

/** A form the browser never submits itself, for its whole life: every
 *  submission is its screen's. */
export function accountForm(className?: string): HTMLFormElement {
  const form = h("form", { class: className });
  form.noValidate = true;
  // form.submit() fires no submit event; a dialog-method form has no
  // native submission to make.
  form.method = "dialog";
  // Never bound to a signal: a submission must never close the dialog the
  // form sits in, even after its screen ends.
  form.addEventListener("submit", (e) => {
    e.preventDefault();
  });
  return form;
}

/** A date or a time is one unit, so a narrow column never splits it. */
const unbroken = (text: string): string => text.replace(/\s/g, "\u00a0");

/** A `<time>` of the wire instant `iso`, worded by `format`, its
 *  `datetime` spelled by `htmlInstant`; plain text when HTML has no
 *  spelling for it. */
export function time(iso: string, format: Intl.DateTimeFormatOptions): HTMLTimeElement | Text {
  const words = unbroken(instantDate(iso).toLocaleString(undefined, format));
  const spelled = htmlInstant(iso);
  if (spelled === undefined) {
    return document.createTextNode(words);
  }
  const t = h("time", {}, words);
  t.dateTime = spelled;
  return t;
}

/** The wire instant `iso` as format's `date(at, "near")` writes it. */
export const clockAt = (iso: string): string => date(instantDate(iso), "near");

/** A `.cp-field` holding `select` in its `.cp-select`, labelled `text`. */
export function selectBox(text: string, select: HTMLSelectElement): HTMLElement {
  const root = h("div", { class: "cp-field" });
  const label = h("label", { class: "cp-label" }, text);
  label.htmlFor = select.id;
  const wrap = h("div", { class: "cp-select" });
  wrap.append(select);
  root.append(label, wrap);
  return root;
}

/** A `selectBox` choosing one of `choices`, each a value and its words. */
export function selectField(
  text: string,
  name: string,
  choices: readonly (readonly [string, string])[],
  chosen: string,
): [HTMLElement, HTMLSelectElement] {
  const select = h("select", { class: "cp-input" });
  select.id = accountId(name);
  select.name = name;
  for (const [value, words] of choices) {
    select.append(new Option(words, value, false, value === chosen));
  }
  return [selectBox(text, select), select];
}
