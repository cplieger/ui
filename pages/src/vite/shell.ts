/**
 * shell.ts — writes the page every address answers with, and the one of a home
 * that is a program. Nothing in them is inline, which the server's content
 * policy forbids.
 * @module
 */

import type { Brand } from "./brand.ts";

interface Shell {
  readonly title: string;
  readonly brand?: Brand;
  /** Scripts that run before the first paint. */
  readonly scripts: readonly string[];
  readonly style?: string;
  readonly entry: string;
  /** The scripts that `entry` imports. */
  readonly imports: readonly string[];
  /** Of a home, which brings a look of its own. */
  readonly home?: {
    /** The fonts it asks for ahead. */
    readonly fonts: readonly string[];
    readonly theme?: "light" | "dark";
    /** The stylesheet of the other pages, which its door needs. */
    readonly door?: string;
  };
}

type Attributes = Readonly<Record<string, string>>;

const SIGNS: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", '"': "&quot;" };
const safe = (text: string): string => text.replaceAll(/[&<"]/gu, (sign) => SIGNS[sign] ?? sign);

const tag = (name: string, attributes: Attributes): string =>
  `<${name}${Object.entries(attributes)
    .map(([key, value]) => ` ${key}="${safe(value)}"`)
    .join("")}>`;
const script = (attributes: Attributes): string => `${tag("script", attributes)}</script>`;

/** What the page shows until the app is there. The entry of the app takes it
 *  away where `first.ts` is the script that is missing. */
export const LOADING = "app-loading";

/** What is wrong when the app does not come. `first.ts` shows the one that fits. */
const WHY = {
  script: "Its program did not arrive. Check the connection to the server, then try again.",
  style: "Its stylesheet did not arrive. Check the connection to the server, then try again.",
  error: "Its program stopped with an error before the page was there.",
} as const;

/** The page before the app is there. Neither a script nor a stylesheet may be
 *  there, so it is made of what a browser draws and does by itself. */
const firstOf = (name: string): readonly string[] => [
  // First, since the words below it say then what is not so.
  `<noscript><p>${name} needs JavaScript.</p></noscript>`,
  // A screen reader hears what comes into a status that is there already.
  `<div role="status">`,
  `  <div id="${LOADING}">`,
  `    <progress aria-hidden="true"></progress>`,
  `    <p>Loading…</p>`,
  `    <a href="">Try again</a>`,
  `  </div>`,
  `</div>`,
  `<dialog id="app-failed" role="alertdialog" closedby="none" aria-labelledby="app-failed-title" aria-describedby="app-failed-why">`,
  `  <h1 id="app-failed-title">${name} could not be loaded</h1>`,
  `  <div id="app-failed-why">`,
  ...Object.entries(WHY).map(([why, words]) => `    <p data-why="${why}">${words}</p>`),
  `  </div>`,
  `  <a href="">Try again</a>`,
  `</dialog>`,
];

export function shellOf({ title, brand, scripts, style, entry, imports, home }: Shell): string {
  const colour = (theme: "light" | "dark", content: string): string =>
    tag("meta", { name: "theme-color", media: `(prefers-color-scheme: ${theme})`, content });
  const head = [
    tag("meta", { charset: "utf-8" }),
    tag("meta", {
      name: "viewport",
      // A program over the whole window has its last line above the keyboard.
      content: `width=device-width, initial-scale=1, viewport-fit=cover${home === undefined ? "" : ", interactive-widget=resizes-content"}`,
    }),
    ...(brand === undefined
      ? []
      : [
          colour("light", brand.colours.light.shell),
          colour("dark", brand.colours.dark.shell),
          tag("meta", { name: "apple-mobile-web-app-status-bar-style", content: "default" }),
          ...brand.links.map((link) => tag("link", link)),
        ]),
    `<title>${safe(title)}</title>`,
    // Behind the colours, which the script that applies the theme changes.
    ...scripts.map((src) => script({ src })),
    ...(home?.fonts ?? []).map((href) =>
      // Without `crossorigin` the browser fetches it a second time for the stylesheet.
      tag("link", { rel: "preload", href, as: "font", type: "font/woff2", crossorigin: "" }),
    ),
    ...(home?.door === undefined
      ? []
      : [tag("meta", { name: "app-door-style", content: home.door })]),
    ...(style === undefined ? [] : [tag("link", { rel: "stylesheet", href: style })]),
    ...imports.map((href) => tag("link", { rel: "modulepreload", href })),
    script({ type: "module", src: entry }),
  ];
  const root = {
    lang: "en",
    ...(home === undefined && { class: "cp" }),
    ...(home?.theme !== undefined && { "data-theme": home.theme }),
  };
  return `<!doctype html>
${tag("html", root)}
  <head>
${head.map((line) => `    ${line}\n`).join("")}  </head>
  <body>
    <div id="app"></div>
${firstOf(safe(title))
  .map((line) => `    ${line}\n`)
  .join("")}  </body>
</html>
`;
}
