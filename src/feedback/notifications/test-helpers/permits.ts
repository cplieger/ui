import { vi } from "vitest";
import { userEvent } from "vitest/browser";

/** The page's `Notification` at the platform boundary: its permission as it
 *  stands, and the answer the person gives the browser's prompt. A `hold`
 *  answer keeps the prompt open until `answer()` is called. */
export function permits(permission: string, given: unknown = "granted") {
  let answer: (value: unknown) => void = () => undefined;
  class Asked {
    static permission = permission;
    static requestPermission = vi.fn((): Promise<unknown> => {
      if (given === "hold") {
        return new Promise((resolve) => {
          answer = (value) => {
            Asked.permission = typeof value === "string" ? value : "default";
            resolve(value);
          };
        });
      }
      Asked.permission = typeof given === "string" ? given : "default";
      return Promise.resolve(given);
    });
  }
  vi.stubGlobal("Notification", Asked);
  return Object.assign(Asked.requestPermission, {
    answer: (value: unknown) => {
      answer(value);
    },
  });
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
