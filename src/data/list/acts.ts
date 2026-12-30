/**
 * acts.ts — what can be done with a row: one button to press at once, the
 * rest in one menu that every row of a list shares.
 * @module
 */

import { withAsyncFeedback } from "@cplieger/reactive/dom";
import { draw, h, type Described, type Kid } from "../../core/draw/draw.js";
import { enhanceMenu } from "../../overlays/menu/menu.js";
import type { AllWords } from "./words.js";

export interface Act {
  /** Tells it apart from the row's others. */
  readonly name: string;
  readonly label: string;
  /** What it does. The button reads busy until it has settled. `false` says
   *  that nothing was done, such as after a question that was declined. */
  readonly run: () => Promise<unknown> | undefined;
  /** The one to press at once. The first of a row that is open. */
  readonly first?: boolean;
  readonly danger?: boolean;
  /** For one that stays on until it is pressed again, such as a pin: whether
   *  it is on now. Its label is the same in both. */
  readonly on?: boolean;
  /** Why it cannot be done now. It stands in the menu with the reason. */
  readonly closed?: string;
}

/** Runs `work` through a button's busy cycle, where a second press is none.
 *  `work` gives `false` where nothing was done. */
export type Busy = (button: HTMLButtonElement, work: () => Promise<unknown>) => void;

const NOTHING = new Error("list: nothing was done");

export const busyOf =
  (signal: AbortSignal | undefined): Busy =>
  (button, work) => {
    const done = async (): Promise<void> => {
      if ((await work()) === false) {
        // Whatever ends without an error turns the button green.
        throw NOTHING;
      }
    };
    withAsyncFeedback(button, done, signal === undefined ? {} : { signal }).catch(
      (error: unknown) => {
        if (error !== NOTHING) {
          reportError(error);
        }
      },
    );
  };

const run = (act: Act, button: HTMLButtonElement, busy: Busy): void => {
  busy(button, async () => act.run());
};

/** The one to press at once: a lone one, else the first of those that are open. */
const firstOf = (acts: readonly Act[]): Act | undefined => {
  const open = acts.filter((act) => act.closed === undefined);
  return acts.length === 1 ? open[0] : open.find((act) => act.first === true);
};

const pressed = (event: Event): HTMLButtonElement => event.currentTarget as HTMLButtonElement;

/** The buttons of a row named `name`, whose menu is `menu`. */
export function buttonsOf(
  acts: readonly Act[],
  name: string,
  menu: string,
  words: Pick<AllWords, "act" | "others">,
  busy: Busy,
): Described[] {
  const first = firstOf(acts);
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
          "data-part": acts.length === 1 ? undefined : "primary",
          "aria-label": words.act(first.label, name),
          "aria-pressed": first.on === undefined ? undefined : String(first.on),
          on: {
            click: (event) => {
              run(first, pressed(event), busy);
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
          "aria-label": words.others(name),
        },
        h("span", { class: "cp-icon", "data-cp-icon": "ellipsis", "aria-hidden": "true" }),
      ),
    );
  }
  return buttons;
}

/** The menu that every row's ⋯ opens. `actsOf` gives the acts of the row its
 *  opener stands in. */
export function menuOf(
  id: string,
  name: string,
  actsOf: (opener: Element) => readonly Act[],
  busy: Busy,
): Described {
  return h("div", {
    key: "menu",
    class: "cp-popover cp-menu",
    id,
    popover: "auto",
    role: "menu",
    "aria-label": name,
    use: (menu, signal) => {
      let shown: readonly Act[] = [];
      enhanceMenu(menu as HTMLElement, {
        signal,
        onOpen: (opener) => {
          shown = actsOf(opener);
          const first = firstOf(shown);
          draw(menu, ...shown.filter((act) => act !== first).map(item));
        },
        onSelect: (chosen, opener) => {
          // The row may have changed while its menu was open. What is done is
          // what a person saw, as long as the row offers it.
          const open = (acts: readonly Act[]): Act | undefined =>
            acts.find(({ name, closed }) => name === chosen.dataset["act"] && closed === undefined);
          const act = open(shown);
          if (act !== undefined && opener !== null && open(actsOf(opener)) !== undefined) {
            run(act, opener as HTMLButtonElement, busy);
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
      role: act.on === undefined ? "menuitem" : "menuitemcheckbox",
      "aria-checked": act.on === undefined ? undefined : String(act.on),
      "data-act": act.name,
      "data-tone": act.danger === true ? "danger" : undefined,
      "aria-disabled": act.closed === undefined ? undefined : "true",
    },
    act.on !== undefined && h("span", { class: "cp-checkbox", "aria-hidden": "true" }),
    h(
      "span",
      { class: "cp-cell-stack" },
      h("span", null, act.label),
      act.closed !== undefined && h("small", null, act.closed),
    ),
  );
