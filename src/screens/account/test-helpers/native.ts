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

/** A frame of its own for one submission, kept for its whole life, so the
 *  test page stays and the request completes. */
function frameFor(): HTMLIFrameElement {
  const frame = document.createElement("iframe");
  frame.name = `cp-submit-${crypto.randomUUID()}`;
  document.body.append(frame);
  return frame;
}

/** Resolves once `frame` loads /__submit-hit/`id`, which the server counts before it answers. */
const landed = (frame: HTMLIFrameElement, id: string): Promise<void> =>
  new Promise((resolve) => {
    frame.addEventListener("load", () => {
      if (frame.contentWindow?.location.pathname === `/__submit-hit/${id}`) {
        resolve();
      }
    });
  });

const hits = async (id: string): Promise<number> =>
  (await (await fetch(`/__submit-log/${id}`)).json()) as number;

const LATE_MS = 1000;

async function sentWithin(id: string, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while ((await hits(id)) === 0) {
    if (Date.now() >= deadline) {
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return true;
}

/** Calls `form.submit()` on `form`, swallowing only the exception Firefox
 *  throws for a dialog-method form outside a dialog, where the spec returns
 *  without submitting
 *  (https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#form-submission-algorithm). */
function submitCall(form: HTMLFormElement): void {
  try {
    form.submit();
  } catch (e) {
    const firefoxDialog =
      form.method === "dialog" &&
      form.closest("dialog") === null &&
      (e as { name?: unknown }).name === "NS_ERROR_FAILURE";
    if (!firefoxDialog) {
      throw e;
    }
  }
}

/** Calls `form.submit()`, which fires no submit event, and answers whether
 *  the browser's native submission reached the form's action. A request the
 *  page's own script sends elsewhere is not counted. A GET form submitted
 *  next is the control. The spec does not order two frames' requests, so once the
 *  control's lands this still waits `LATE_MS` for `form`'s. */
export async function sendsOnSubmitCall(form: HTMLFormElement): Promise<boolean> {
  const before = location.href;
  const id = crypto.randomUUID();
  const frame = frameFor();
  const sent = { action: form.getAttribute("action"), target: form.getAttribute("target") };
  form.action = `/__submit-hit/${id}`;
  form.target = frame.name;
  const control = document.createElement("form");
  const controlFrame = frameFor();
  try {
    submitCall(form);
    control.method = "get";
    control.action = `/__submit-hit/${id}-control`;
    control.target = controlFrame.name;
    control.append(Object.assign(document.createElement("input"), { name: "dummy", value: "x" }));
    document.body.append(control);
    const controlLanded = landed(controlFrame, `${id}-control`);
    control.submit();
    await controlLanded;
    expect(await hits(`${id}-control`)).toBe(1);
    expect(location.href).toBe(before);
    return await sentWithin(id, LATE_MS);
  } finally {
    for (const [name, value] of Object.entries(sent)) {
      if (value === null) {
        form.removeAttribute(name);
      } else {
        form.setAttribute(name, value);
      }
    }
    control.remove();
    frame.remove();
    controlFrame.remove();
  }
}

/** Every form under `root`, for a test that ends the screen before
 *  submitting each. */
export const formsOf = (root: ParentNode): HTMLFormElement[] => {
  const found = [...root.querySelectorAll("form")];
  expect(found.length).toBeGreaterThan(0);
  return found;
};
