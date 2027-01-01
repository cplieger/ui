/**
 * rights.ts — what people and API keys may do, in the app's own words from
 * `rights()`: the boxes of a form, and what a row shows.
 * @module
 */

import type { MeResponse, Right, RightView } from "@cplieger/access";

import { h } from "../../core/tree/tree.js";
import { enhanceSelectAll } from "../../forms/checkbox/checkbox.js";
import { clearError, showError } from "../../forms/form/form.js";
import { accountId, cellStack, stateMark } from "./dom.js";
import { may } from "./signed-in.js";
import type { AccountWords } from "./words.js";

/** The app's word for the right `name`; the name itself once the app no
 *  longer has it. */
export const rightLabel =
  (rights: readonly Right[]) =>
  (name: string): string =>
    rights.find((r) => r.name === name)?.label ?? name;

const chip = (text: string): HTMLSpanElement => h("span", { class: "cp-chip" }, text);

/** What a row shows of `held`: a chip for each right that counts, then each
 *  that does not, over why. */
export function rightChips(
  held: readonly RightView[],
  rights: readonly Right[],
  w: AccountWords,
): Node {
  const label = rightLabel(rights);
  const box = h("div", { class: "cp-stack" });
  box.dataset["gap"] = "tight";
  const counting = held.filter((r) => r.counts);
  if (counting.length > 0 || held.length === 0) {
    const chips = h("div", { class: "cp-cluster" });
    chips.append(
      ...(held.length === 0 ? [w["rights.none"]] : counting.map((r) => chip(label(r.name)))),
    );
    box.append(chips);
  }
  for (const r of held) {
    if (!r.counts) {
      const listed = rights.some((x) => x.name === r.name);
      box.append(cellStack(chip(label(r.name)), w[listed ? "rights.noEffect" : "rights.gone"]));
    }
  }
  return box;
}

/** Whether `me` may give one of `rights` to a person, or the app has none to
 *  give. */
export const givesAny = (me: MeResponse, rights: readonly Right[]): boolean =>
  rights.length === 0 || rights.some((r) => me.owner || (r.name !== "users" && may(me, r.name)));

export interface RightsField {
  readonly root: HTMLElement;
  /** The names ticked, in the app's order. */
  value(): string[];
  /** Shows `text` as the field's error, with focus on its first box. */
  refuse(text: string): void;
}

/**
 * The boxes of a form for what a person or a key may do, one for each of the
 * app's `rights`; undefined for an app that has none. `me` gives only what
 * they have themselves, and only an owner gives or takes `users` of a
 * person: any other box says why it does not change. A key has at most what
 * is `within` the one that made it, and loses what it has `idle`, without
 * effect; one box over its others ticks them all, until `signal` aborts.
 */
export function rightsField(
  me: MeResponse,
  rights: readonly Right[],
  held: readonly string[],
  who: "person" | "key",
  w: AccountWords,
  {
    within,
    idle = [],
    signal,
  }: {
    readonly within?: readonly string[];
    readonly idle?: readonly string[];
    readonly signal?: AbortSignal;
  } = {},
): RightsField | undefined {
  const root = h("div", { class: "cp-field" });
  const set = h("fieldset", { class: "cp-choices" });
  const legend = h("legend", { class: "cp-label" }, w[`rights.${who}`]);
  set.append(legend);
  const name = accountId("right");
  const boxes = rights.map((r) => {
    const box = h("input", { class: "cp-checkbox" });
    box.type = "checkbox";
    box.name = name;
    box.value = r.name;
    box.checked = held.includes(r.name);
    const words = h("span", { class: "cp-cell-stack" });
    words.append(h("span", {}, r.label), h("small", {}, r.allows));
    if (r.warning === true) {
      words.append(stateMark("warning", "triangle-alert", w["rights.warning"]));
    }
    const lacks =
      who === "person" && r.name === "users" && !me.owner
        ? w["rights.ownerOnly"]
        : !box.checked && !may(me, r.name)
          ? w["auth_forbidden.right_not_held"]
          : !box.checked && within?.includes(r.name) === false
            ? w["rights.notAbove"]
            : undefined;
    const why = lacks !== undefined && idle.includes(r.name) ? w["rights.idle"] : lacks;
    if (why !== undefined) {
      box.disabled = true;
      words.append(h("small", {}, why));
    }
    const choice = h("label", { class: "cp-list-row" });
    choice.append(box, words);
    set.append(choice);
    return box;
  });
  root.append(set);
  const first = boxes.find((b) => !b.disabled) ?? boxes[0];
  if (first === undefined) {
    return undefined;
  }
  if (who === "key" && boxes.filter((b) => !b.disabled).length > 1) {
    const all = h("input", { class: "cp-checkbox" });
    all.type = "checkbox";
    const row = h("label", { class: "cp-list-row" });
    row.append(all, h("span", {}, w["rights.every"]));
    legend.after(row);
    enhanceSelectAll(all, () => boxes, signal === undefined ? {} : { signal });
  }
  set.addEventListener("change", () => {
    clearError(first);
  });
  return {
    root,
    value: () => boxes.filter((b) => b.checked).map((b) => b.value),
    refuse(text) {
      showError(first, text);
      first.focus();
    },
  };
}
