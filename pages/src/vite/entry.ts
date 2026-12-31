/**
 * entry.ts — writes the module an app starts with: its plan, and only the
 * calls, pieces and icons the plan names.
 * @module
 */

import type { PiecePlan, Plan } from "../plan.ts";
import type { App, Places } from "./app.ts";
import { LOADING } from "./shell.ts";

/** The modules nobody writes. */
export const ENTRY = "virtual:cplieger-pages";
export const HOME = "virtual:cplieger-pages-home";
export const ICONS = "virtual:cplieger-pages-icons.css";

/** The door each piece is behind. */
const DOORS: Readonly<Record<PiecePlan["piece"], string>> = {
  facts: "parts",
  figures: "parts",
  filters: "parts",
  head: "parts",
  list: "list",
  text: "parts",
};

const text = (value: unknown): string => JSON.stringify(value);
// `first.ts` marks what it takes away itself, once there is something to see.
const ARRIVED = `document.querySelector("#${LOADING}:not([data-watched])")?.remove();`;

/** Starts the program at `/`. */
export function homeEntryOf({ plan, home }: App): string {
  // As text, for the reason that `entryOf` has.
  const options = text(JSON.stringify({ ...home?.with, name: plan.name }));
  return `import { start } from ${text(home?.module)};
start(document.getElementById("app"), JSON.parse(${options}));
${ARRIVED}
`;
}

/** `worker` is the address of the script the live lists share. */
export function entryOf({ plan, seeds }: App, { client }: Places, worker: string): string {
  const calls = Object.entries(plan.calls);
  const endpoints = [...new Set(calls.map(([, { run }]) => `${run}Endpoint`))].sort();
  const pieces = [
    ...new Set(plan.pages.flatMap((page) => Object.values(page.pieces).map(({ piece }) => piece))),
  ].sort();
  // The number of what waits comes with it, also where the app shows the list.
  const own = new Set([
    ...plan.own,
    ...(plan.needs === undefined ? [] : ["needs"]),
    ...(plan.data === undefined ? [] : ["data"]),
    ...(plan.first === undefined ? [] : ["first"]),
  ]);
  // As text, since a key "__proto__" in an object written out sets its prototype.
  const lines = [
    `import "@cplieger/ui/css/system";`,
    ...(seeds === undefined ? [] : [`import ${text(seeds)};`]),
    `import ${text(ICONS)};`,
    `import { start } from "@cplieger/pages";`,
    ...pieces.map((piece) => `import { ${piece} } from "@cplieger/pages/pieces/${DOORS[piece]}";`),
    ...(plan.accounts === undefined ? [] : [`import { doorOf } from "@cplieger/pages/door";`]),
    ...(plan.lists === undefined ? [] : [`import { listsOf } from "@cplieger/pages/lists";`]),
    ...(endpoints.length === 0 ? [] : [`import { ${endpoints.join(", ")} } from ${text(client)};`]),
    `const plan = JSON.parse(${text(JSON.stringify(plan))});`,
    `const endpoints = {${calls.map(([call, { run }]) => `${text(call)}: ${run}Endpoint`).join(", ")}};`,
    `const makers = { ${pieces.join(", ")} };`,
    // Each is loaded when somebody opens it.
    `const own = { ${[...own].map((name) => `${name}: () => import("@cplieger/pages/own/${name}")`).join(", ")} };`,
    `const door = ${plan.accounts === undefined ? "undefined" : `doorOf(${text(plan.accounts)})`};`,
    `const live = ${plan.lists === undefined ? "undefined" : `listsOf(${text({ ...plan.lists, worker })})`};`,
    `start(document.getElementById("app"), { plan, endpoints, makers, own, door, live }, new AbortController().signal);`,
    ARRIVED,
  ];
  return `${lines.join("\n")}\n`;
}

/** The drawings of the menu, of the looks and of the settings. ui's own
 *  stylesheet has only those its parts use. */
export function iconsOf({ menu, looks }: Plan): string {
  const named = [...menu, ...Object.values(looks).flatMap((list) => Object.values(list))];
  const icons = [...new Set(["monitor", ...named.flatMap(({ icon }) => icon ?? [])])].sort();
  return icons
    .map(
      (icon) =>
        `:where(.cp) .cp-icon:where([data-cp-icon="${icon}"]) { --cp-icon-image: url("@cplieger/ui/icons/svg/${icon}.svg"); }\n`,
    )
    .join("");
}
