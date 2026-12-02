import { expect } from "vitest";
import { userEvent } from "vitest/browser";

const FIELD =
  "input:not([type=hidden]):not([type=radio]):not([type=checkbox]):not([type=button]):not([type=submit])";

/** Presses Enter in `form`'s password field, else its first field, or calls
 *  `requestSubmit` when it has none, and answers whether the browser would
 *  have submitted it natively, putting the fields in the address. Fails when
 *  no submit event fired on `form` itself. The navigation itself is held, so
 *  the test page stays. */
export async function submitsNatively(form: HTMLFormElement): Promise<boolean> {
  const before = location.href;
  let native: boolean | undefined;
  // A window listener runs after every listener on the form, so it reads
  // whether the screen prevented the submission.
  const hold = (e: Event): void => {
    if (e.target === form) {
      native = !e.defaultPrevented;
    }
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

/** Calls `form.submit()`, which fires no submit event, and answers whether
 *  the browser built a network submission of its fields. The submission
 *  targets a frame removed as it starts, so the test page stays. */
export async function sendsOnSubmitCall(form: HTMLFormElement): Promise<boolean> {
  const before = location.href;
  const frame = document.createElement("iframe");
  frame.name = `cp-submit-${crypto.randomUUID()}`;
  document.body.append(frame);
  let sent = false;
  // formdata fires only on a network submission: a dialog-method form
  // returns before building its entry list.
  const built = (): void => {
    sent = true;
    frame.remove();
  };
  const target = form.target;
  form.target = frame.name;
  form.addEventListener("formdata", built);
  try {
    // Firefox throws NS_ERROR_FAILURE for a dialog-method form outside a
    // dialog, where the spec returns without submitting
    // (https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#form-submission-algorithm).
    try {
      form.submit();
    } catch {
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  } finally {
    form.removeEventListener("formdata", built);
    form.target = target;
    frame.remove();
  }
  expect(location.href).toBe(before);
  return sent;
}

/** Every form under `root`, for a test that ends the screen before
 *  submitting each. */
export const formsOf = (root: ParentNode): HTMLFormElement[] => {
  const found = [...root.querySelectorAll("form")];
  expect(found.length).toBeGreaterThan(0);
  return found;
};
