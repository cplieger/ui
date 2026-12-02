import { expect } from "vitest";
import { userEvent } from "vitest/browser";

const FIELD =
  "input:not([type=hidden]):not([type=radio]):not([type=checkbox]):not([type=button]):not([type=submit])";

/** Presses Enter in `form`'s password field, else its first field, or calls
 *  `requestSubmit` when it has none, and answers whether the browser would
 *  have submitted it natively, putting the fields in the address. Fails when
 *  no submit event fired. The navigation itself is held, so the test page
 *  stays. */
export async function submitsNatively(form: HTMLFormElement): Promise<boolean> {
  const before = location.href;
  let native: boolean | undefined;
  // A window listener runs after every listener on the form, so it reads
  // whether the screen prevented the submission.
  const hold = (e: Event): void => {
    native = !e.defaultPrevented;
    e.preventDefault();
  };
  window.addEventListener("submit", hold);
  try {
    const field =
      form.querySelector<HTMLInputElement>("input[type=password]") ??
      form.querySelector<HTMLInputElement>(FIELD);
    if (field === null) {
      form.requestSubmit();
    } else {
      field.focus();
      await userEvent.keyboard("{Enter}");
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  } finally {
    window.removeEventListener("submit", hold);
  }
  expect(location.href).toBe(before);
  expect(native, "no submit event fired").toBeDefined();
  return native === true;
}

/** Every form under `root`, for a test that ends the screen before
 *  submitting each. */
export const formsOf = (root: ParentNode): HTMLFormElement[] => {
  const found = [...root.querySelectorAll("form")];
  expect(found.length).toBeGreaterThan(0);
  return found;
};
