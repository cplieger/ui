import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhancePollCast, type ThreadPoll } from "./thread.js";

interface Cast {
  readonly form: HTMLFormElement;
}

const poll: ThreadPoll = {
  state: "open",
  options: [
    { option: "newest", count: 3 },
    { option: "oldest", count: 1 },
  ],
};

lifecycle<Cast>({
  module: "thread",
  contract: "replace",
  setup: () => {
    const form = document.createElement("form");
    form.className = "cp-form";
    // The page's own guard, so a send after the module ends never navigates the test.
    form.addEventListener("submit", (e) => {
      e.preventDefault();
    });
    document.body.append(form);
    return { form };
  },
  // Each re-read still lacks the ballot, so the form stays to send again.
  enhance: ({ form }, signal, hit) => {
    enhancePollCast(form, poll, {
      cast: () => {
        hit();
        return Promise.resolve(poll);
      },
      signal,
    });
  },
  act: async ({ form }) => {
    form.querySelector<HTMLInputElement>('input[type="radio"]')?.click();
    form.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
    await new Promise((resolve) => setTimeout(resolve, 50));
  },
  start: ({ form }) => {
    form.querySelector<HTMLInputElement>('input[type="radio"]')?.click();
    form.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
  },
  broken: () => {
    const form = document.createElement("div") as unknown as HTMLFormElement;
    document.body.append(form);
    return { form };
  },
});
