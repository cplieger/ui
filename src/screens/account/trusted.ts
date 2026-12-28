/**
 * trusted.ts — "This is a trusted device": what an app's access client asks
 * before each call that signs somebody in, and the box the screens in front
 * of the app draw for it.
 * @module
 */

import { h } from "../../core/tree/tree.js";
import { accountId } from "./dom.js";
import { duration } from "./screen.js";
import type { AccountWords } from "./words.js";

/** The box's state: `is` goes to `createAuthClient` as its `trustedDevice`,
 *  the whole to each screen that signs somebody in. */
export interface TrustedDevice {
  /** Whether the person called this device trusted. */
  readonly is: () => boolean;
  /** What the screen's box does. A screen starts with it off, except for the
   *  tick of a sign-in that comes back from the provider. */
  readonly set: (on: boolean) => void;
  /** How many seconds a sign-in lasts after its last use. */
  readonly lasts: { readonly trusted: number; readonly other: number };
}

/** `lasts` is the app's own two times. Default: access's, 7 days and 30
 *  minutes. */
export function trustedDevice(
  lasts: TrustedDevice["lasts"] = { trusted: 604_800, other: 1_800 },
): TrustedDevice {
  let ticked = false;
  return {
    is: () => ticked,
    set: (on) => {
      ticked = on;
    },
    lasts,
  };
}

const TICK = "account-trusted-device";

/** Keeps the tick while the person signs in at the provider, whose return
 *  loads the page anew. */
export function keepTick(on: boolean): void {
  try {
    if (on) {
      sessionStorage.setItem(TICK, "1");
    } else {
      sessionStorage.removeItem(TICK);
    }
  } catch {
    // A tab without storage: the box starts off again.
  }
}

/** Takes the tick kept before, once. */
export function takeTick(): boolean {
  try {
    const on = sessionStorage.getItem(TICK) !== null;
    sessionStorage.removeItem(TICK);
    return on;
  } catch {
    return false;
  }
}

/** The box, as `trusted` holds it. */
export function trustBox(trusted: TrustedDevice, w: AccountWords): HTMLLabelElement {
  const root = h("label", { class: "cp-list-row" });
  const box = h("input", { class: "cp-checkbox" });
  box.type = "checkbox";
  box.name = "trusted_device";
  box.checked = trusted.is();
  const name = h("span", {}, w["trusted.label"]);
  name.id = accountId("trusted");
  const { lasts } = trusted;
  const help = h(
    "small",
    {},
    w["trusted.help"](duration(lasts.trusted, w), duration(lasts.other, w)),
  );
  help.id = `${name.id}-help`;
  // Inside the label, the line would be read as part of the box's name.
  box.setAttribute("aria-labelledby", name.id);
  box.setAttribute("aria-describedby", help.id);
  box.addEventListener("change", () => {
    trusted.set(box.checked);
  });
  const words = h("span", { class: "cp-cell-stack" });
  words.append(name, help);
  root.append(box, words);
  return root;
}
