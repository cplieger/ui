import { onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";

/** The page's `Notification` at the platform boundary: its permission as it
 *  stands, and the answer the person gives the browser's prompt. A `hold`
 *  answer keeps every prompt open until `answer()` answers them all, or
 *  until the test ends, so a failed test leaves no prompt open for the next. */
export function permits(permission: string, given: unknown = "granted") {
  const held: ((value: unknown) => void)[] = [];
  class Asked {
    static permission = permission;
    static requestPermission = vi.fn((): Promise<unknown> => {
      if (given === "hold") {
        return new Promise((resolve) => {
          held.push(resolve);
        });
      }
      Asked.permission = typeof given === "string" ? given : "default";
      return Promise.resolve(given);
    });
  }
  const answer = (value: unknown): void => {
    if (held.length > 0) {
      Asked.permission = typeof value === "string" ? value : "default";
    }
    for (const resolve of held.splice(0)) {
      resolve(value);
    }
  };
  vi.stubGlobal("Notification", Asked);
  onTestFinished(() => {
    answer("default");
  });
  return Object.assign(Asked.requestPermission, { answer });
}

export const served = (origin: string, secure = true): void => {
  vi.stubGlobal("isSecureContext", secure);
  vi.stubGlobal("origin", origin);
};

export const permission = (p: string): void => {
  (globalThis.Notification as unknown as { permission: string }).permission = p;
};

export const activation = (isActive: boolean): void => {
  Object.defineProperty(navigator, "userActivation", { configurable: true, value: { isActive } });
};

/** A person's press on a button that `listen` handles, for the events it
 *  names; resolves once the click is done. */
export async function pressWith(
  listen: (button: HTMLButtonElement) => void = () => undefined,
): Promise<void> {
  const b = document.body.appendChild(document.createElement("button"));
  b.textContent = "Press";
  listen(b);
  await userEvent.click(b);
  b.remove();
}
