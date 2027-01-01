/**
 * parts.ts — the small parts of a page: its head, facts about one thing,
 * numbers, a text, and the filters of a list. Each is given what it shows and draws itself,
 * also while that is read and when it fails. See docs/layout/parts.md.
 * @module
 */

import { h, type Kid } from "../../core/draw/draw.js";
import { number } from "../../core/format/format.js";
import { safeHref } from "../../core/href/href.js";
import { isShown, shown, type Thing } from "../../core/shown/shown.js";
import { uid } from "../../core/tree/tree.js";
import { renderMarkdown } from "../../content/markdown/render.js";
import { factsOf, type Fact } from "../../data/facts/facts.js";
import { buttonsOf, busyOf, menuOf, type Act } from "../../data/list/acts.js";
import { alone, coming, type Part, type PartOptions } from "./coming.js";

export type { Come, Part, PartOptions, PartWords } from "./coming.js";
export { filters } from "./filters.js";
export type { Filter, FilterChoice, FiltersOptions } from "./filters.js";
export type { Fact } from "../../data/facts/facts.js";
export type { Act } from "../../data/list/acts.js";
export type { Thing, Tone } from "../../core/shown/shown.js";

const bone = (variant?: "heading" | "last"): Kid =>
  h("span", { class: "cp-skeleton", "data-variant": variant });

/** Facts about one thing, each a label and what it says. One that says
 *  nothing is left out. */
export const facts = (host: HTMLElement, options: PartOptions = {}): Part<readonly Fact[]> =>
  coming(
    host,
    alone(host, options),
    h("div", { key: "bones", class: "cp-stack" }, bone(), bone(), bone("last")),
    factsOf,
  );

/** A number now. */
export interface Figure {
  readonly label: string;
  /** A number is written in the page's language. Left out while nobody knows it. */
  readonly value: number | string | undefined;
  readonly unit?: string;
  /** What it means that the number is as it is. `note` says it in words. */
  readonly tone?: "success" | "warning" | "danger";
  readonly note?: Thing;
  /** Where what it counts is listed. */
  readonly href?: string;
  /** Shows what it counts on this page, such as by a filter, and whether it
   *  does now. */
  readonly press?: () => void;
  readonly on?: boolean;
}

export interface FiguresOptions extends PartOptions {
  /** What the numbers are about, as a screen reader says it. */
  readonly name: string;
}

export const figures = (host: HTMLElement, options: FiguresOptions): Part<readonly Figure[]> =>
  coming(
    host,
    alone(host, options),
    h(
      "div",
      { key: "bones", class: "cp-grid" },
      [1, 2, 3].map(() => h("div", { class: "cp-figure" }, bone("last"), bone("heading"))),
    ),
    (all, kept) =>
      h(
        "div",
        { key: "figures", class: "cp-grid", role: "group", "aria-label": options.name },
        all.filter(({ value }) => value !== undefined && value !== "").map(figure(kept)),
      ),
  );

const figure =
  (kept: boolean) =>
  ({ label, value, unit, tone, note, href: to, press, on }: Figure): Kid => {
    const href = safeHref(to);
    return h(
      href !== undefined ? "a" : press !== undefined ? "button" : "div",
      {
        class: "cp-figure",
        href,
        type: href === undefined && press !== undefined ? "button" : undefined,
        "aria-pressed": on === undefined ? undefined : String(on),
        "data-tone": tone,
        "data-kept": kept,
        ...(press !== undefined && { on: { click: press } }),
      },
      h("span", { "data-part": "label" }, label),
      h(
        "span",
        { "data-part": "value" },
        h("data", { value: String(value) }, typeof value === "number" ? number(value) : value),
        unit !== undefined && h("span", { "data-part": "unit" }, unit),
      ),
      isShown(note) && h("span", { class: "cp-cluster cp-meta" }, shown(note, " ")),
    );
  };

/** A text as it is, with its line breaks, or in Markdown. */
export type Words = string | { readonly markdown: string };

export const text = (host: HTMLElement, options: PartOptions = {}): Part<Words> =>
  coming(
    host,
    alone(host, options),
    h("div", { key: "bones", class: "cp-stack" }, bone(), bone(), bone("last")),
    (words) =>
      typeof words === "object"
        ? h("div", {
            // Another text is another element, which draws itself.
            key: `text ${words.markdown}`,
            class: "cp-prose",
            use: (el) => {
              renderMarkdown(el, words.markdown);
            },
          })
        : h(
            "div",
            { key: "text", class: "cp-prose" },
            words.split(/\n{2,}/u).map((part) =>
              h(
                "p",
                null,
                part.split("\n").flatMap((line, i) => [i > 0 && h("br"), line]),
              ),
            ),
          ),
  );

/** The head of a page. */
export interface Head {
  readonly title: string;
  readonly state?: Thing;
  /** Facts in one line under the title. */
  readonly line?: Thing;
  /** The page above this one. */
  readonly back?: { readonly text: string; readonly href: string };
  /** What can be done with it. The one marked `first` is a button, the others
   *  stand in a menu. */
  readonly acts?: readonly Act[];
}

export interface HeadOptions extends PartOptions {
  /** The name of the menu's button. */
  readonly menu?: string;
}

export function head(host: HTMLElement, options: HeadOptions = {}): Part<Head> {
  const own = alone(host, options);
  const menu = uid("head-menu");
  let acts: readonly Act[] = [];
  const busy = busyOf(own.signal);
  const words = { act: (label: string) => label, others: () => options.menu ?? "More" };
  return coming(
    host,
    own,
    h("div", { key: "bones", class: "cp-stack" }, bone("heading"), bone("last")),
    (now) => {
      const { title, state, line, back } = now;
      acts = now.acts ?? [];
      return h(
        "header",
        { key: "head", class: "cp-heading-row" },
        h(
          "div",
          null,
          back !== undefined && h("a", { class: "cp-meta", href: safeHref(back.href) }, back.text),
          h("h1", { tabindex: "-1" }, title),
          (isShown(state) || isShown(line)) &&
            h(
              "p",
              { class: "cp-cluster cp-meta" },
              isShown(state) && h("span", { key: "state" }, shown(state, " ")),
              isShown(line) && h("span", { key: "line" }, shown(line, ", ")),
            ),
        ),
        acts.length > 0 &&
          h("div", { class: "cp-toolbar" }, buttonsOf(acts, title, menu, words, busy)),
        acts.length > 0 && menuOf(menu, words.others(), () => acts, busy),
      );
    },
  );
}
