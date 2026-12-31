// What html-validate asks of the page templates and the reference screens: the
// shared config, but for three rules with a cause it cannot know.
import { readFileSync } from "node:fs";

const shared = JSON.parse(readFileSync(new URL(".htmlvalidate.json", import.meta.url), "utf8"));

/** @type {import("html-validate").RuleConfig} */
export const uiRules = {
  // WebKit reads a list that draws no marker as a group unless it says
  // role="list": https://bugs.webkit.org/show_bug.cgi?id=134187
  "no-redundant-role": ["error", { exclude: ["list"] }],
  // A checkbox group posts one name many times, as Go's url.Values reads it.
  "form-dup-name": ["error", { shared: ["radio", "checkbox", "button", "reset", "submit"] }],
  // A filtered listbox and a drawn loader have no native element, and a
  // flush .cp-panel is a region only while it holds nothing that takes focus.
  "prefer-native-element": ["error", { exclude: ["listbox", "progressbar", "region"] }],
};

export default { ...shared, root: true, rules: { ...shared.rules, ...uiRules } };
