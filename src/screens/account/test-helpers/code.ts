/**
 * code.ts — presses the recovery code dialog's controls, for the tests that
 * save a code as the person does.
 */

import { page, userEvent, type Locator } from "vitest/browser";

/** The Continue button of `shown`, found inside it. A locator made from a
 *  bare element is a role and name that was unique when it was made, and
 *  the screen behind can take it again, as its own Continue button does
 *  when its busy words end, before the press lands. */
export const continueIn = (shown: HTMLDialogElement): Locator =>
  page.elementLocator(shown).getByRole("button", { name: "Continue" });

/** Checks "I saved my recovery code" in `shown`, then presses Continue. */
export async function keepCode(shown: HTMLDialogElement): Promise<void> {
  await userEvent.click(page.elementLocator(shown).getByRole("checkbox"));
  await userEvent.click(continueIn(shown));
}
