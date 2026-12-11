import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhanceSecret } from "./secret.js";

interface Field {
  readonly secret: HTMLElement;
  readonly wipe: HTMLButtonElement | null;
  ticks: number;
}

function served(keep: boolean): Field {
  const form = document.createElement("form");
  form.className = "cp";
  // Static test markup, never caller text.
  form.setHTMLUnsafe(
    '<div class="cp-field cp-secret" data-cp-state="set"><span class="cp-label" id="l">API key</span>' +
      '<div data-part="saved"><span class="cp-icon" data-cp-icon="lock" aria-hidden="true"></span><span data-part="state">Saved</span>' +
      '<button class="cp-button" type="button" aria-describedby="l">Replace</button>' +
      '<button class="cp-button" type="button" data-part="clear" aria-describedby="l">Clear</button>' +
      '<input type="checkbox" name="clear" value="service.key" hidden></div>' +
      '<div data-part="edit"><div class="cp-input-wrap"><input class="cp-input" name="key" type="password" aria-labelledby="l"></div>' +
      (keep
        ? '<div><button class="cp-button" type="button" data-part="keep">Keep saved value</button></div>'
        : "") +
      "</div></div>",
  );
  document.body.append(form);
  const secret = form.querySelector<HTMLElement>(".cp-secret") as HTMLElement;
  const field: Field = { secret, wipe: secret.querySelector("[data-part='clear']"), ticks: 0 };
  secret.querySelector("input[name='clear']")?.addEventListener("input", () => {
    field.ticks += 1;
  });
  return field;
}

lifecycle<Field>({
  module: "secret",
  contract: "replace",
  setup: () => served(true),
  enhance: ({ secret }, signal) => {
    enhanceSecret(secret, { signal });
  },
  act: async ({ wipe }) => {
    wipe?.click();
    await Promise.resolve();
  },
  // A reset, whose controls go back a task later.
  start: ({ secret }) => {
    secret.closest("form")?.reset();
  },
  // A press on Clear that ticked or unticked the clear checkbox. A call or
  // an abort that shows the server's state again is no press.
  effects: (f) => {
    const ticks = f.ticks;
    f.ticks = 0;
    return ticks;
  },
  broken: () => served(false),
});
