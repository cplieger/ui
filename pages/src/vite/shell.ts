/**
 * shell.ts — writes the page every address answers with. Nothing in it is
 * inline, which the server's content policy forbids.
 * @module
 */

import type { Brand } from "./brand.ts";

export interface Shell {
  readonly title: string;
  readonly brand?: Brand;
  /** Scripts that run before the first paint. */
  readonly scripts: readonly string[];
  readonly style?: string;
  readonly entry: string;
}

type Attributes = Readonly<Record<string, string>>;

const SIGNS: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", '"': "&quot;" };
const safe = (text: string): string => text.replaceAll(/[&<"]/gu, (sign) => SIGNS[sign] ?? sign);

const tag = (name: string, attributes: Attributes): string =>
  `<${name}${Object.entries(attributes)
    .map(([key, value]) => ` ${key}="${safe(value)}"`)
    .join("")}>`;
const script = (attributes: Attributes): string => `${tag("script", attributes)}</script>`;

export function shellOf({ title, brand, scripts, style, entry }: Shell): string {
  const colour = (theme: "light" | "dark", content: string): string =>
    tag("meta", { name: "theme-color", media: `(prefers-color-scheme: ${theme})`, content });
  const head = [
    tag("meta", { charset: "utf-8" }),
    tag("meta", {
      name: "viewport",
      content: "width=device-width, initial-scale=1, viewport-fit=cover",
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
    ...(style === undefined ? [] : [tag("link", { rel: "stylesheet", href: style })]),
    script({ type: "module", src: entry }),
  ];
  return `<!doctype html>
<html lang="en" class="cp">
  <head>
${head.map((line) => `    ${line}\n`).join("")}  </head>
  <body>
    <div id="app"></div>
  </body>
</html>
`;
}
