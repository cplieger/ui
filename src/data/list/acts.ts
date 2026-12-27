/**
 * acts.ts — what can be done with a row: one button to press at once, the
 * rest in one menu that every row of a list shares.
 * @module
 */

import { withAsyncFeedback } from "@cplieger/reactive/dom";

import { draw, h, type Described, type Kid } from "../../core/draw/draw.js";
import { enhanceMenu } from "../../overlays/menu/menu.js";

export interface Act {
  /** Tells it apart from the row's others. */
  readonly name: string;
  readonly label: string;
  /** What it does. The button reads busy until it has settled. */
  readonly run: () => Promise<void> | undefined;
  /** The one to press at once. The first of a row that is open. */
  readonly first?: boolean;
  readonly danger?: boolean;
  /** Why it cannot be done now. It stands in the menu with the reason. */
  readonly closed?: string;
}

/** Runs `act` through `button`'s busy cycle, where a second press is none. */
function run(act: Act, button: HTMLButtonElement): void {
  withAsyncFeedback(button, async () => {
    await act.run();
  }).catch(reportError);
}

const pressed = (event: Event): HTMLButtonElement => event.currentTarget as HTMLButtonElement;

/** The buttons of a row named `name`, whose menu is `menu`. */
export function buttonsOf(acts: readonly Act[], name: string, menu: string): Described[] {
  const open = acts.filter((act) => act.closed === undefined);
  const lone = acts.length === 1 && open.length === 1;
  const first = lone ? open[0] : open.find((act) => act.first === true);
  const buttons: Described[] = [];
  if (first !== undefined) {
    buttons.push(
      h(
        "button",
        {
          key: `act ${first.name}`,
          class: "cp-button",
          type: "button",
          "data-size": "sm",
          "data-variant": first.first === true ? "primary" : undefined,
          "data-part": lone ? undefined : "primary",
          "aria-label": `${first.label}: ${name}`,
          on: {
            click: (event) => {
              run(first, pressed(event));
            },
          },
        },
        first.label,
      ),
    );
  }
  if (acts.length > buttons.length) {
    buttons.push(
      h(
        "button",
        {
          key: "menu",
          class: "cp-button",
          type: "button",
          "data-variant": "quiet",
          "data-size": "sm",
          popovertarget: menu,
          "aria-label": `More for ${name}`,
        },
        h("span", { class: "cp-icon", "data-cp-icon": "ellipsis", "aria-hidden": "true" }),
      ),
    );
  }
  return buttons;
}

/** The menu that every row's ⋯ opens. `actsOf` gives the acts of the row its
 *  opener stands in. */
export function menuOf(id: string, actsOf: (opener: Element) => readonly Act[]): Described {
  return h("div", {
    key: "menu",
    class: "cp-popover cp-menu",
    id,
    popover: "auto",
    role: "menu",
    "aria-label": "More",
    use: (menu, signal) => {
      enhanceMenu(menu as HTMLElement, {
        signal,
        onOpen: (opener) => {
          const shown = actsOf(opener);
          const primary = shown.find((act) => act.first === true && act.closed === undefined);
          draw(menu, ...shown.filter((act) => act !== primary).map(item));
        },
        onSelect: (chosen, opener) => {
          // The row may have changed while its menu was open.
          const act =
            opener === null
              ? undefined
              : actsOf(opener).find(({ name }) => name === chosen.dataset["act"]);
          if (act !== undefined && act.closed === undefined && opener !== null) {
            run(act, opener as HTMLButtonElement);
          }
        },
      });
    },
  });
}

const item = (act: Act): Kid =>
  h(
    "button",
    {
      key: act.name,
      class: "cp-list-row",
      type: "button",
      role: "menuitem",
      "data-act": act.name,
      "data-tone": act.danger === true ? "danger" : undefined,
      "aria-disabled": act.closed === undefined ? undefined : "true",
    },
    h(
      "span",
      { class: "cp-cell-stack" },
      h("span", null, act.label),
      act.closed !== undefined && h("small", null, act.closed),
    ),
  );
