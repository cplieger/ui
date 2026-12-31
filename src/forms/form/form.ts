/**
 * form.ts — a form's errors and its unsaved changes, as docs/guide/forms.md "A form"
 * asks: `reportErrors` puts each error by its field, in the summary or in the document's notice,
 * and `guardChanges` asks before a navigation or a close drops what was typed.
 * @module
 */

import {
  type Control,
  MARK,
  clearError as clear,
  idOf,
  isRadio,
  showError as show,
} from "./field-error.js";
import { ensureId, setAttr } from "../../core/tree/tree.js";
import { isTag } from "../../core/realm/realm.js";

export type { Control } from "./field-error.js";
export { answered, tested } from "../draw/answered.js";
export type { AnsweredOptions, TestedOptions } from "../draw/answered.js";
export { form } from "../draw/form.js";
export { section } from "../draw/section.js";
export { valueText } from "../draw/value-text.js";
export type {
  Section,
  SectionBody,
  SectionCalls,
  SectionFindings,
  SectionOptions,
  SectionView,
} from "../draw/section.js";
export type {
  FieldRefusal,
  Findings,
  Form,
  FormOptions,
  FormShown,
  SaveAnswer,
  Saving,
  Step,
  Tested,
} from "../draw/form.js";
export type { Choice, Entry, Field, Group } from "../draw/fields.js";
export type { Fact } from "../../data/facts/facts.js";
export type { ClosedValue } from "../draw/kinds.js";
export type { SecretState, Value, Values } from "../draw/model.js";
export type { FormWords } from "../draw/words.js";
export { leavePage } from "./leaving.js";
export { guardChanges } from "./unsaved.js";
export type { FreshValue, FreshValues, Guard, GuardOptions, UnsavedWords } from "./unsaved.js";

/** Marks `field` valid: its error hides and no longer describes it, whoever
 *  showed it. */
export function clearError(field: Control): void {
  clear(field);
}

/** Shows `message` as `field`'s error, as `reportErrors` does for one field,
 *  without the summary or a move of focus; its form's reset clears it. */
export function showError(field: Control, message: string): void {
  show(field, message);
  if (field.form !== null) {
    clearOnReset(field.form);
  }
}

export interface FieldError {
  readonly field: Control;
  /** The sentence that names the fix, such as "Enter 5 minutes or more". */
  readonly message: string;
}

/** An error of a section with no one control to fix, such as "Two sources
 *  use the same address". */
export interface SectionError {
  readonly section: HTMLElement;
  readonly message: string;
}

/** An error of the whole document, such as "These settings changed on
 *  another device; load them again before saving". */
export interface FormError {
  readonly message: string;
}

export type ReportedError = FieldError | SectionError | FormError;

export interface ReportOptions {
  /** The form's summary, such as a hidden `.cp-notice` with
   *  `data-tone="danger"` at its top. Its `[data-part="body"]`, or the
   *  summary itself, takes the heading and the links. */
  readonly summary: HTMLElement;
  /** The summary's heading for `count` items, such as "2 settings need a
   *  fix before they save". */
  readonly heading: (count: number) => string;
  /** Where a `FormError` shows, such as a hidden `.cp-notice` with
   *  `data-variant="banner"`; its `[data-part="body"]`, or itself, takes the
   *  sentences. Without it, a form error is an item of the summary. */
  readonly notice?: HTMLElement;
}

const HEADING = "h1, h2, h3, h4, h5, h6";
function textOf(el: Element | null | undefined): string {
  return (el?.textContent ?? "").trim();
}

function nameOf(field: Control): string {
  const legend = isRadio(field)
    ? field.closest("fieldset")?.querySelector(":scope > legend")
    : null;
  return (
    legend?.textContent ??
    field.labels?.[0]?.textContent ??
    field.getAttribute("aria-label") ??
    field.name
  ).trim();
}

function sectionName(section: HTMLElement): string {
  const ids = (section.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter((t) => t !== "");
  const root = section.getRootNode() as ParentNode;
  const labelled = ids.map((id) => textOf(root.querySelector(`#${CSS.escape(id)}`))).join(" ");
  const names = [
    labelled,
    section.getAttribute("aria-label") ?? "",
    textOf(section.querySelector(HEADING)),
  ];
  return names.map((n) => n.trim()).find((n) => n !== "") ?? "";
}

/** The name of the outermost named `<section>` of `form` holding `field`. */
function sectionOf(form: HTMLFormElement, field: Control): string {
  let name = "";
  for (let el = field.parentElement; el !== null && el !== form; el = el.parentElement) {
    if (el.localName === "section" && form.contains(el)) {
      name = sectionName(el) || name;
    }
  }
  return name;
}

function hides(el: HTMLElement): boolean {
  return el.hidden !== false || getComputedStyle(el).display === "none";
}

/** Opens what hides `target`, outermost first: a hidden element with an id by pressing the
 *  page's `a[href="#<id>"]` (the app's category link, which must show it before the press
 *  returns), a closed `<details>` by `open`. */
function reveal(target: HTMLElement, own: readonly HTMLElement[]): void {
  const around: HTMLElement[] = [];
  for (let el: HTMLElement | null = target; el !== null; el = el.parentElement) {
    around.unshift(el);
  }
  const root = target.getRootNode() as ParentNode;
  for (const el of around) {
    if (isTag(el, "details") && !el.open) {
      el.open = true;
    } else if (el.id !== "" && hides(el)) {
      const link = [
        ...root.querySelectorAll<HTMLAnchorElement>(`a[href="#${CSS.escape(el.id)}"]`),
      ].find((a) => !own.some((o) => o.contains(a)));
      link?.click();
    }
  }
}

function sectionTarget(section: HTMLElement): HTMLElement {
  const id = (section.getAttribute("aria-labelledby") ?? "").split(/\s+/)[0] ?? "";
  const root = section.getRootNode() as ParentNode;
  const labelled = id === "" ? null : root.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
  return labelled ?? section.querySelector<HTMLElement>(HEADING) ?? section;
}

/** Focuses `el`, which need not be focusable: it takes `tabindex="-1"` while
 *  it holds focus. */
function focusOn(el: HTMLElement): void {
  if (el.tabIndex < 0 && !el.hasAttribute("tabindex")) {
    el.tabIndex = -1;
    el.addEventListener(
      "blur",
      () => {
        el.removeAttribute("tabindex");
      },
      { once: true },
    );
  }
  el.focus();
}

function toField(field: Control, own: readonly HTMLElement[]): void {
  reveal(field, own);
  field.focus();
  (field.labels?.[0] ?? field).scrollIntoView({ block: "nearest" });
}

function link(href: string, words: string, go: () => void): HTMLAnchorElement {
  const a = document.createElement("a");
  a.href = href;
  a.textContent = words;
  // Focus the target and bring it into view, which a jump to the fragment
  // alone does not.
  a.addEventListener("click", (e) => {
    e.preventDefault();
    go();
  });
  return a;
}

function fill(host: HTMLElement, ...nodes: (Node | string)[]): void {
  (host.querySelector("[data-part='body']") ?? host).replaceChildren(...nodes);
}

/** Makes `host`, which takes focus with no role of its own, a group named by `name` and
 *  described by `description`, so a screen reader says where focus landed in every engine
 *  (Firefox and WebKit name a bare element by nothing). A role the app gave it stays. */
function nameGroup(host: HTMLElement, name: HTMLElement, description?: HTMLElement): void {
  if (!host.hasAttribute("role")) {
    host.setAttribute("role", "group");
  }
  setAttr(host, "aria-labelledby", ensureId(name, "label"));
  setAttr(
    host,
    "aria-describedby",
    description === undefined ? null : ensureId(description, "list"),
  );
}

/** Each reported form's latest summary and notice, which its reset hides. */
const shown = new WeakMap<HTMLFormElement, { summary?: HTMLElement; notice?: HTMLElement }>();

/** Once per form: a reset puts back the saved values, so once it has run and
 *  no listener cancelled it, what `reportErrors` and `showError` showed goes. */
function clearOnReset(form: HTMLFormElement): void {
  if (shown.has(form)) {
    return;
  }
  shown.set(form, {});
  form.addEventListener("reset", (e) => {
    setTimeout(() => {
      if (e.defaultPrevented) {
        return;
      }
      for (const f of form.querySelectorAll<Control>(`[${MARK}="form"]`)) {
        clear(f);
      }
      const { summary, notice } = shown.get(form) ?? {};
      for (const el of [summary, notice]) {
        if (el !== undefined) {
          setAttr(el, "hidden", "");
        }
      }
    });
  });
}

/**
 * Shows `errors` on `form` and clears what an earlier call or `showError` showed that `errors`
 * no longer names (docs/forms/form.md says which stay). A field's error is the
 * `.cp-field-error` its `aria-describedby` names, else `#<its id>-error`, else one made after
 * it. One field's error alone opens what hides its field and focuses it; any other mix the
 * summary, or for form errors alone the notice. An empty list hides both, as does the form's
 * reset once it has run uncancelled.
 */
export function reportErrors(
  form: HTMLFormElement,
  errors: readonly ReportedError[],
  options: ReportOptions,
): void {
  const { summary, notice } = options;
  clearOnReset(form);
  shown.set(form, notice === undefined ? { summary } : { summary, notice });
  const fields = errors.filter((e): e is FieldError => "field" in e);
  const named = new Set(fields.map((e) => e.field));
  for (const f of form.querySelectorAll<Control>(`[${MARK}="form"]`)) {
    if (!named.has(f)) {
      clear(f);
    }
  }
  for (const e of fields) {
    show(e.field, e.message);
  }
  const own = notice === undefined ? [summary] : [summary, notice];
  const formErrors = errors.filter((e) => !("field" in e) && !("section" in e));
  const noticed = notice !== undefined && formErrors.length > 0;
  if (notice !== undefined) {
    const items = formErrors.map((e) => e.message);
    if (items.length > 1) {
      const list = document.createElement("ul");
      list.append(
        ...items.map((m) => Object.assign(document.createElement("li"), { textContent: m })),
      );
      fill(notice, list);
    } else {
      fill(notice, ...items);
    }
    setAttr(notice, "hidden", noticed ? null : "");
  }
  const listed = errors.filter((e) => !(noticed && formErrors.includes(e)));
  const lone = listed.length === 1 && !noticed ? fields[0] : undefined;
  if (listed.length === 0 || lone !== undefined) {
    setAttr(summary, "hidden", "");
    if (lone !== undefined) {
      toField(lone.field, own);
    } else if (noticed) {
      nameGroup(notice, notice.querySelector<HTMLElement>("[data-part='body']") ?? notice);
      focusOn(notice);
    }
    return;
  }
  const heading = document.createElement("strong");
  heading.textContent = options.heading(listed.length);
  const list = document.createElement("ul");
  for (const e of listed) {
    const item = document.createElement("li");
    if ("field" in e) {
      const { field } = e;
      const section = sectionOf(form, field);
      const words = section === "" ? nameOf(field) : `${section}: ${nameOf(field)}`;
      item.append(
        link(`#${idOf(field)}`, words, () => {
          toField(field, own);
        }),
      );
    } else if ("section" in e) {
      const { section } = e;
      ensureId(section, "section");
      item.append(
        link(`#${section.id}`, sectionName(section), () => {
          reveal(section, own);
          const target = sectionTarget(section);
          focusOn(target);
          target.scrollIntoView({ block: "nearest" });
        }),
        `: ${e.message}`,
      );
    } else {
      item.append(e.message);
    }
    list.append(item);
  }
  fill(summary, heading, list);
  nameGroup(summary, heading, list);
  summary.hidden = false;
  setAttr(summary, "tabindex", "-1");
  summary.focus();
}
