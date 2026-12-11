import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhanceConnectionTest } from "./connection-test.js";

interface Form {
  readonly button: HTMLButtonElement;
  readonly status: HTMLElement;
}

lifecycle<Form>({
  module: "connection-test",
  contract: "replace",
  setup: () => {
    const form = document.createElement("form");
    const button = document.createElement("button");
    // As served: under an aborted signal nothing sets it, and a press would submit.
    button.type = "button";
    button.textContent = "Test connection";
    const status = document.createElement("p");
    form.append(button, status);
    document.body.append(form);
    return { button, status };
  },
  enhance: ({ button, status }, signal, hit) => {
    enhanceConnectionTest(button, status, {
      run: () => {
        hit();
        return Promise.resolve({ ok: true, message: "Connected." });
      },
      signal,
    });
  },
  act: async ({ button }) => {
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  },
});
