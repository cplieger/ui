/**
 * dom.ts — the nodes the account screens build, with DOM calls and
 * `textContent` only and no `style` attribute, so caller text stays text
 * and a strict content security policy accepts them.
 * @module
 */

import type { IconName } from "../../foundations/icons/icons.js";
import { glyph, toneGlyph, type Tone } from "../../foundations/icons/glyph.js";
import { htmlInstant, instantDate, readInstant } from "./instant.js";

let seq = 0;

/** An id unique on the page. */
export function uid(part: string): string {
  seq += 1;
  return `cp-account-${part}-${String(seq)}`;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

/** A `.cp-notice` in `tone`, with `action` at its end. */
export function notice(tone: Tone, body: string | Node, action?: HTMLElement): HTMLDivElement {
  const box = el("div", "cp-notice");
  box.dataset["tone"] = tone;
  const text = el("div");
  text.dataset["part"] = "body";
  text.append(body);
  box.append(glyph(toneGlyph(tone)), text);
  if (action !== undefined) {
    box.append(action);
  }
  return box;
}

export function heading(level: number, text: string): HTMLHeadingElement {
  const h = el(`h${String(Math.min(6, Math.max(1, level)))}` as "h1", undefined, text);
  h.id = uid("title");
  return h;
}

interface FieldSpec {
  readonly label: string;
  readonly name: string;
  readonly autocomplete: string;
  readonly type?: "text" | "password";
  readonly help?: string;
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

/** A `.cp-field`: label, input, and help under them. A text field takes
 *  no capitals, correction or spell check, since it holds names and
 *  codes. */
export function field(spec: FieldSpec): Field {
  const root = el("div", "cp-field");
  const input = el("input", "cp-input");
  input.id = uid(spec.name);
  input.name = spec.name;
  input.type = spec.type ?? "text";
  input.setAttribute("autocomplete", spec.autocomplete);
  if (spec.type !== "password") {
    input.setAttribute("autocapitalize", "none");
    input.setAttribute("autocorrect", "off");
    input.spellcheck = false;
  }
  if (spec.value !== undefined) {
    input.value = spec.value;
  }
  const label = el("label", "cp-label", spec.label);
  label.htmlFor = input.id;
  root.append(label, input);
  if (spec.required !== undefined) {
    input.setAttribute("aria-required", "true");
    if (spec.help !== undefined) {
      label.append(" ", el("span", "cp-required", spec.required.label));
    }
  }
  const helpText = spec.help ?? spec.required?.help;
  if (helpText !== undefined) {
    const help = el("p", "cp-help", helpText);
    help.id = `${input.id}-help`;
    input.setAttribute("aria-describedby", help.id);
    root.append(help);
  }
  return { root, input };
}

interface PasswordField extends Field {
  readonly reveal: HTMLButtonElement;
}

/** A password field with its quiet Show button inside its end, in a
 *  `.cp-input-wrap`, for `enhanceReveal`. */
export function passwordField(spec: Omit<FieldSpec, "type">, show: string): PasswordField {
  const { root, input } = field({ ...spec, type: "password" });
  const wrap = el("div", "cp-input-wrap");
  const reveal = el("button", "cp-button");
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
  const button = el("button", "cp-button");
  button.type = spec.type ?? "button";
  if (spec.primary === true) {
    button.dataset["variant"] = "primary";
  }
  if (spec.icon !== undefined) {
    button.append(glyph(spec.icon));
  }
  button.append(glyph("spinner-arc", "busy"), glyph("check", "done"), el("span", "cp-roll", text));
  return button;
}

/** A `.cp-button` of `icon` and `text`, for a press with no busy state of
 *  its own, such as one opening a dialog. */
export function plainButton(text: string, icon?: IconName): HTMLButtonElement {
  const button = el("button", "cp-button");
  button.type = "button";
  if (icon !== undefined) {
    button.append(glyph(icon));
  }
  button.append(text);
  return button;
}

/** A `<p>` of `className` holding `content`, a host's words or node. */
export function line(className: string, content: string | Node): HTMLParagraphElement {
  const p = el("p", className);
  p.append(content);
  return p;
}

/** A form's shape while its state loads. */
export function sketch(): HTMLElement {
  const box = el("div", "cp-stack");
  box.setAttribute("aria-hidden", "true");
  for (const variant of ["heading", "", "heading", "", "last"]) {
    const bar = el("span", "cp-skeleton");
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
  const span = el("span", "cp-state");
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
  const root = el("div", "cp-panel");
  root.dataset["flush"] = "";
  root.dataset["cpAction"] = `table-${title.id}`;
  const t = el("table", "cp-table");
  t.setAttribute("aria-labelledby", title.id);
  const row = el("tr");
  for (const c of columns) {
    const th = el("th");
    th.scope = "col";
    if (c.col === "actions") {
      th.dataset["col"] = "actions";
      th.append(el("span", "cp-hidden-narrow", c.text));
    } else if (c.col === "expand") {
      th.dataset["col"] = "expand";
      th.append(el("span", "cp-visually-hidden", c.text));
    } else {
      th.textContent = c.text;
    }
    if (c.priority !== undefined) {
      th.dataset["priority"] = c.priority;
    }
    row.append(th);
  }
  const head = el("thead");
  head.append(row);
  const body = el("tbody");
  t.append(head, body);
  root.append(t);
  scrollRegion(root, t, title, scrolls);
  return { root, body };
}

/** Keeps `root`'s region role, name and tab stop on while `table`
 *  overflows it, and while `root` holds focus, so a fitting table never
 *  drops focus to the page; they go once focus leaves. They start on, so
 *  a redraw can focus the new panel before the observer's first report.
 *  The name reads `title` itself, which a first draw has not yet put in
 *  the document. The observer reports a removed panel as a size change,
 *  so it ends with the panel. */
function scrollRegion(
  root: HTMLElement,
  table: HTMLTableElement,
  title: HTMLElement,
  scrolls: (title: string) => string,
): void {
  const stop = (): void => {
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", scrolls(title.textContent.trim()));
    root.tabIndex = 0;
  };
  let held = false;
  const sync = (): void => {
    if (root.scrollWidth > root.clientWidth) {
      stop();
    } else if (root === root.ownerDocument.activeElement) {
      // A window losing focus fires focusout with the panel still active,
      // so sync runs again and holds on until focus really moves.
      if (!held) {
        held = true;
        root.addEventListener(
          "focusout",
          () => {
            held = false;
            sync();
          },
          { once: true },
        );
      }
    } else {
      root.removeAttribute("role");
      root.removeAttribute("aria-label");
      root.removeAttribute("tabindex");
    }
  };
  stop();
  const observer = new ResizeObserver(() => {
    if (!root.isConnected) {
      observer.disconnect();
      return;
    }
    sync();
  });
  observer.observe(root);
  observer.observe(table);
}

/** A table cell holding `content`. */
export function cell(...content: (string | Node)[]): HTMLTableCellElement {
  const td = el("td");
  td.append(...content);
  return td;
}

/** A `.cp-cell-stack` of `top` over a muted `<small>` line for each of
 *  `lines`. */
export function cellStack(top: string | Node, ...lines: (string | Node)[]): HTMLDivElement {
  const box = el("div", "cp-cell-stack");
  box.append(top);
  for (const l of lines) {
    const small = el("small");
    small.append(l);
    box.append(small);
  }
  return box;
}

/** A form the browser never submits itself, for its whole life: every
 *  submission is its screen's. */
export function accountForm(className?: string): HTMLFormElement {
  const form = el("form", className);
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
 *  spelling for it, and `iso` itself when it is no wire instant. */
export function time(iso: string, format: Intl.DateTimeFormatOptions): HTMLTimeElement | Text {
  if (readInstant(iso) === undefined) {
    return document.createTextNode(iso);
  }
  const words = unbroken(instantDate(iso).toLocaleString(undefined, format));
  const spelled = htmlInstant(iso);
  if (spelled === undefined) {
    return document.createTextNode(words);
  }
  const t = el("time", undefined, words);
  t.dateTime = spelled;
  return t;
}

/** The wire instant `iso` as "18:40" today, else "14 Nov, 18:40";
 *  `iso` itself when it is no wire instant. */
export function clockAt(iso: string): string {
  if (readInstant(iso) === undefined) {
    return iso;
  }
  const at = instantDate(iso);
  const now = new Date();
  const today =
    at.getFullYear() === now.getFullYear() &&
    at.getMonth() === now.getMonth() &&
    at.getDate() === now.getDate();
  return unbroken(
    at.toLocaleString(
      undefined,
      today
        ? { hour: "2-digit", minute: "2-digit" }
        : { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" },
    ),
  );
}

/** `clockAt(iso)`, or `undefined` when `iso` is no wire instant, for a
 *  sentence that must still show beside an issued secret. */
export const clockIf = (iso: string): string | undefined =>
  readInstant(iso) === undefined ? undefined : clockAt(iso);
