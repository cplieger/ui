/**
 * attention.ts — the gallery's wiring for the Outside the page card: a count
 * in the tab's title and the app's badge, and a variant tab icon.
 */

import { createAttention } from "@cplieger/ui/attention";

const add = document.querySelector<HTMLButtonElement>("button[data-attention-add]");
const clear = document.querySelector<HTMLButtonElement>("button[data-attention-clear]");
const switched = document.querySelector<HTMLInputElement>("input[data-attention-variant]");
if (add !== null && clear !== null && switched !== null) {
  // The gallery's pages link the empty `data:,` icon, so the variant is a
  // drawn dot rather than a served file.
  const dot = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="#d33a2c"/></svg>',
  )}`;
  const attention = createAttention({ icon: (variant) => (variant === "dot" ? dot : null) });
  let count = 0;
  const report = () => {
    attention.report({ count, icon: switched.checked ? "dot" : null });
  };
  add.addEventListener("click", () => {
    count += 1;
    report();
  });
  clear.addEventListener("click", () => {
    count = 0;
    report();
  });
  switched.addEventListener("change", report);
}
