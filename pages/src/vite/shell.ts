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
  /** The stylesheets, in the order they count. */
  readonly styles: readonly string[];
  readonly entry: string;
  /** The scripts that `entry` imports. */
  readonly imports: readonly string[];
  /** Of a home, which brings a look of its own: the fonts it asks for ahead. */
  readonly home?: { readonly fonts: readonly string[] };
}

type Attributes = Readonly<Record<string, string>>;

const SIGNS: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", '"': "&quot;" };
const safe = (text: string): string => text.replaceAll(/[&<"]/gu, (sign) => SIGNS[sign] ?? sign);

const tag = (name: string, attributes: Attributes): string =>
  `<${name}${Object.entries(attributes)
    .map(([key, value]) => ` ${key}="${safe(value)}"`)
    .join("")}>`;
const script = (attributes: Attributes): string => `${tag("script", attributes)}</script>`;

export function shellOf({ title, brand, scripts, styles, entry, imports, home }: Shell): string {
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
    ...styles.map((href) => tag("link", { rel: "stylesheet", href })),
    ...imports.map((href) => tag("link", { rel: "modulepreload", href })),
    script({ type: "module", src: entry }),
  ];
  return `<!doctype html>
<html lang="en"${home === undefined ? ' class="cp"' : ""}>
  <head>
${head.map((line) => `    ${line}\n`).join("")}  </head>
  <body>
    <div id="app"></div>
  </body>
</html>
`;
}
