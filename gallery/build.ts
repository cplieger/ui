/**
 * build.ts — assembles the gallery into `gallery/dist/`: each page in
 * `pages/` inside one shared frame, the scripts bundled from `main.ts`, and
 * the library's own stylesheet, fonts and icons beside them, so the folder
 * opens as it is in a browser or a preview tab.
 */

import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { build, type Plugin } from "esbuild";

const HERE = import.meta.dirname;
const ROOT = join(HERE, "..");

/** The pages, in the bar's order. A page with a parent is reached from that
 *  tab's page and lights that tab, so the bar holds one tab per area. */
const PAGES: readonly (readonly [
  page: string,
  label: string,
  icon: string,
  title: string,
  parent?: string,
])[] = [
  ["index", "Foundations", "palette", "Foundations"],
  ["forms", "Forms", "square-pen", "Forms and chosen items"],
  ["buttons", "Buttons", "mouse-pointer-click", "Buttons and toolbars"],
  ["feedback", "Feedback", "bell", "Feedback"],
  ["overlays", "Overlays", "layers", "Overlays"],
  ["navigation", "Navigation", "panel-left", "Navigation"],
  ["data", "Data", "rows-3", "Data"],
  ["charts", "Charts", "chart-column", "Charts"],
  ["media", "Media", "film", "Media"],
  ["content", "Content", "file-text", "Content"],
  ["layouts", "Layouts", "layout-grid", "Layouts and screens"],
  ["sign-in", "Sign-in", "log-in", "Screen: sign-in", "layouts"],
  ["setup", "Setup", "list-checks", "Screen: first-run setup", "layouts"],
  ["settings", "Settings", "settings", "Screen: settings", "layouts"],
  [
    "settings-page",
    "Settings from their sections",
    "settings",
    "Screen: settings from their sections",
    "layouts",
  ],
  ["search", "Search", "search", "Screen: search", "layouts"],
  ["messages", "Messages", "messages-square", "Screen: messages", "layouts"],
  ["not-found", "Not found", "telescope", "Screen: not found", "layouts"],
  ["account", "Account", "user", "Screens: account", "layouts"],
  ["first-start", "First start", "flag", "Screens: first start", "layouts"],
  ["tools", "Tools", "terminal", "Screen: tools", "layouts"],
  ["backups", "Backups", "archive", "Screen: backups", "layouts"],
  ["needs", "What waits for you", "inbox", "Screen: what waits", "layouts"],
  ["scope", "Scope", "list-checks", "Scope against other libraries"],
];

export const pageNames: readonly string[] = PAGES.map(([page]) => page);

/** The demo pages in `frames/`, each opened by a link on its card, the
 *  gallery page and card id it links back to: a piece that exists only
 *  under a media query's width, which a gallery page's window is wider
 *  than, one that must paint with no script, which the gallery's pages run,
 *  or a gate page, which fills its window's height. A phone-width demo asks
 *  a preview tab for a phone's width. Each is built as `frame-<name>.html`. */
const FRAMES: readonly (readonly [
  frame: string,
  title: string,
  script: boolean,
  back: string,
  phone: boolean,
])[] = [
  ["bottom-nav", "Bottom navigation", true, "navigation.html#bottom-nav", true],
  ["icons", "Icons with no script", false, "index.html#icons-no-script", false],
  ["settings", "Settings at a phone's width", true, "forms.html#settings-phone", true],
  ["mark", "A logo in the mark", true, "layouts.html#logo-mark", false],
];

export const frameNames: readonly string[] = FRAMES.map(([frame]) => `frame-${frame}`);

/** The page templates, copied to `templates/` as they ship, each with the
 *  layouts page's card it links back to. All but the scriptless ones gain
 *  the frame script, so they take the look their card's link carries. */
const TEMPLATES: readonly (readonly [template: string, script: boolean, card: string])[] = [
  ["app", true, "app-frame"],
  ["list-detail", true, "list-detail"],
  ["settings", true, "settings-frame"],
  ["not-found", true, "not-found"],
  ["gate", true, "gate"],
  ["gate-steps", true, "gate"],
  ["gate-message", false, "gate-message"],
  ["accounts-unavailable", false, "accounts-unavailable"],
];

/** The strip a demo page opens with: one link back to the card that opened
 *  it, `href` relative to the demo page. It comes after a skip link, which
 *  stays the page's first Tab stop. */
export function backStrip(href: string): string {
  return `<nav class="g-back" aria-label="Gallery"><a href="${href}">Back to the gallery</a></nav>`;
}

/** `page` with `strip` placed first in its body, or after its skip link. */
export function withBackStrip(page: string, strip: string): string {
  const body = page.indexOf("<body>");
  if (body === -1) {
    throw new TypeError("a demo page needs a <body>");
  }
  // Step over the whitespace and comments before the body's first element
  // by index, not one regular expression, whose nested repeats backtrack.
  const space = /\s*/y;
  let at = body + "<body>".length;
  for (;;) {
    space.lastIndex = at;
    space.test(page);
    at = space.lastIndex;
    const end = page.startsWith("<!--", at) ? page.indexOf("-->", at + 4) : -1;
    if (end === -1) {
      break;
    }
    at = end + 3;
  }
  const skip = /<a\s+class="cp-skip"[^>]*>[^<]*<\/a\s*>/y;
  skip.lastIndex = at;
  const after = skip.test(page) ? skip.lastIndex : body + "<body>".length;
  return `${page.slice(0, after)}\n    ${strip}${page.slice(after)}`;
}

export const templateNames: readonly string[] = TEMPLATES.map(([t]) => `templates/${t}`);

function nav(current: string): string {
  const parent = PAGES.find(([page]) => page === current)?.[4] ?? current;
  return PAGES.filter((p) => p[4] === undefined)
    .map(([page, label, icon]) => {
      const here = page === parent ? ' aria-current="page"' : "";
      return `    <a class="cp-nav-item" href="${page}.html"${here}><span class="cp-icon" data-cp-icon="${icon}" aria-hidden="true"></span><span class="cp-nav-label">${label}</span></a>`;
    })
    .join("\n");
}

async function iconGrid(): Promise<string> {
  const names = (await readdir(join(ROOT, "icons", "svg")))
    .filter((f) => f.endsWith(".svg"))
    .map((f) => f.slice(0, -4))
    .sort();
  const cells = names
    .map(
      (n) =>
        `<span class="g-icon"><span class="cp-icon" data-cp-icon="${n}" aria-hidden="true"></span><small>${n}</small></span>`,
    )
    .join("");
  return `<div class="g-icons">${cells}</div>`;
}

/** The glyphs the system stylesheet draws by name, each beside its name. */
async function drawnIcons(): Promise<string> {
  const css = await readFile(join(ROOT, "css", "system.css"), "utf8");
  const cells = [...css.matchAll(/\.cp-icon:where\(\[data-cp-icon="([a-z0-9-]+)"\]\)/g)]
    .map(
      ([, n = ""]) =>
        `<span class="cp-cluster" data-gap="tight"><span class="cp-icon" data-cp-icon="${n}" aria-hidden="true"></span><small>${n}</small></span>`,
    )
    .join("");
  return `<div class="cp-cluster">${cells}</div>`;
}

/** Every class a selector in `css` names, the library's own `cp-` classes
 *  aside, sorted. Comments, strings and attribute selectors name none. */
export function drawnClasses(css: string): string[] {
  const names = new Set<string>();
  const code = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, prelude = ""] of code.matchAll(/([^{};]*)\{/g)) {
    const selector = prelude.replace(/\[[^\]]*\]|"[^"]*"|'[^']*'/g, "");
    for (const [, name = ""] of selector.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) {
      if (!name.startsWith("cp-")) {
        names.add(name);
      }
    }
  }
  return [...names].sort();
}

/** The classes the gallery's own stylesheet draws, for review.ts. */
async function galleryClasses(): Promise<string> {
  return drawnClasses(await readFile(join(HERE, "gallery.css"), "utf8")).join(" ");
}

/** `body` with its `<main>` named by its first `<h1>`, given an id when it
 *  has none: a screen reader lists a frame's landmarks with the page's, so
 *  an unnamed main would read as the framed page's own. A main with no
 *  `<h1>` is a screen a module heads, named by `wire/chrome.ts` once drawn. */
export function nameMain(body: string): string {
  if (!/<main\b/.test(body)) {
    throw new TypeError("a gallery page needs a <main>");
  }
  const heading = /<h1\b([^>]*)>/.exec(body);
  if (heading === null) {
    return body;
  }
  const own = /(?:^|\s)id="([^"]+)"/.exec(heading[1] ?? "")?.[1];
  const id = own ?? "g-title";
  const named =
    own === undefined ? body.replace(heading[0], `<h1 id="${id}"${heading[1] ?? ""}>`) : body;
  return named.replace(/<main\b/, `<main aria-labelledby="${id}"`);
}

/** `body` with its `<main>` given an id, `g-main` when it has none, and
 *  `tabindex="-1"`, so a skip link moves focus to it; and that id. */
export function focusMain(body: string): { body: string; id: string } {
  const main = /<main\b([^>]*)>/.exec(body);
  if (main === null) {
    throw new TypeError("a gallery page needs a <main>");
  }
  const attrs = main[1] ?? "";
  const own = /(?:^|\s)id="([^"]+)"/.exec(attrs)?.[1];
  const id = own ?? "g-main";
  const added = `${own === undefined ? ` id="${id}"` : ""}${/\stabindex=/.test(attrs) ? "" : ' tabindex="-1"'}`;
  return { body: body.replace(main[0], `<main${added}${attrs}>`), id };
}

function frame(title: string, page: string, body: string, classes: string): string {
  const main = focusMain(nameMain(body));
  return `<!DOCTYPE html>
<html lang="en" class="cp" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="marotte-preview" content="desktop">
<title>${title}: cplieger gallery</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="css/system.css" crossorigin>
<link rel="stylesheet" href="gallery.css" crossorigin>
<meta name="gallery-classes" content="${classes}">
</head>
<body data-page="${page}">
<a class="cp-skip" href="#${main.id}">Skip to the page content</a>
<header class="cp-header g-header" aria-label="Gallery">
  <a class="cp-wordmark" href="index.html"><span class="cp-mark" aria-hidden="true">C</span><span class="cp-hidden-narrow">Gallery</span></a>
  <nav class="cp-nav g-nav" aria-label="Gallery">
${nav(page)}
  </nav>
</header>
${main.body}
<aside class="controls" aria-label="Gallery controls">
  <label>Theme <span class="cp-select"><select class="cp-input" name="theme"><option value="light">Light</option><option value="dark">Dark</option></select></span></label>
  <label>Hue <input class="cp-range" data-wire="range" name="hue" type="range" min="0" max="359" value="255"></label>
  <label><input class="cp-switch" name="motion" type="checkbox" role="switch"> Reduced motion</label>
  <label>Show <span class="cp-select"><select class="cp-input" name="show"><option value="all">Every card</option><option value="review">To review</option><option value="mockup">Mockups</option><option value="built">Built</option></select></span></label>
</aside>
<script type="module" src="gallery.js"></script>
</body>
</html>
`;
}

/** A demo page: the library alone, no gallery header or controls, under
 *  the strip back to its card. */
function bare(title: string, body: string, script: boolean, back: string, phone: boolean): string {
  return withBackStrip(
    `<!DOCTYPE html>
<html lang="en" class="cp" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${phone ? '<meta name="marotte-preview" content="phone">\n' : ""}<title>${title}: cplieger gallery</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="css/system.css" crossorigin>
<link rel="stylesheet" href="demo.css" crossorigin>
</head>
<body>
${body}
${script ? '<script type="module" src="frame.js"></script>\n' : ""}</body>
</html>
`,
    backStrip(back),
  );
}

/** Puts wire/access.ts in the place of the access package, whose own
 *  import of it stays. */
const madeUpAccess: Plugin = {
  name: "made-up-access",
  setup(b) {
    const path = join(HERE, "wire", "access.ts");
    b.onResolve({ filter: /^@cplieger\/access$/ }, ({ importer }) =>
      importer === path ? undefined : { path },
    );
  },
};

/** Builds the gallery into `out`, emptied first. */
export async function buildGallery(out = join(HERE, "dist")): Promise<void> {
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const grid = await iconGrid();
  const classes = await galleryClasses();
  for (const [page, , , title] of PAGES) {
    const body = (await readFile(join(HERE, "pages", `${page}.html`), "utf8"))
      .trimEnd()
      .replace('<div class="g-icons" data-icon-grid></div>', grid);
    await writeFile(join(out, `${page}.html`), frame(title, page, body, classes));
  }
  const drawn = await drawnIcons();
  for (const [name, title, script, back, phone] of FRAMES) {
    const body = (await readFile(join(HERE, "frames", `${name}.html`), "utf8"))
      .trimEnd()
      .replaceAll("<div data-drawn-icons></div>", drawn);
    await writeFile(join(out, `frame-${name}.html`), bare(title, body, script, back, phone));
  }
  await mkdir(join(out, "templates"));
  for (const [name, script, card] of TEMPLATES) {
    // A template links no icon, the app's to choose; with none a browser
    // asks the server for /favicon.ico, which the gallery has not. Its
    // stylesheet is linked crossorigin, as the gallery's are (motion.ts).
    const page = withBackStrip(
      (await readFile(join(ROOT, "templates", `${name}.html`), "utf8"))
        .replace(
          "  </head>",
          '    <link rel="icon" href="data:,">\n    <link rel="stylesheet" href="../demo.css" crossorigin>\n  </head>',
        )
        .replaceAll(
          '<link rel="stylesheet" href="../css/system.css">',
          '<link rel="stylesheet" href="../css/system.css" crossorigin>',
        ),
      backStrip(`../layouts.html#${card}`),
    );
    const tag = '    <script type="module" src="../frame.js"></script>\n  </body>';
    await writeFile(
      join(out, "templates", `${name}.html`),
      script ? page.replace("  </body>", tag) : page,
    );
  }
  await build({
    // Against the repo root, where npm runs the script, and literals, so a
    // tool that traces bundler entries reaches main.ts and frame.ts.
    entryPoints: [
      { in: "gallery/main.ts", out: "gallery" },
      { in: "gallery/frame.ts", out: "frame" },
    ],
    bundle: true,
    format: "esm",
    platform: "browser",
    outdir: out,
    // The package marks its scripts free of side effects, which would drop
    // the gallery's own, imported for its effects alone.
    ignoreAnnotations: true,
    logLevel: "warning",
    plugins: [madeUpAccess],
  });
  await cp(join(HERE, "gallery.css"), join(out, "gallery.css"));
  await cp(join(HERE, "demo.css"), join(out, "demo.css"));
  await cp(join(HERE, "media"), join(out, "media"), { recursive: true });
  await cp(join(ROOT, "css", "system.css"), join(out, "css", "system.css"));
  await cp(join(ROOT, "fonts"), join(out, "fonts"), { recursive: true });
  for (const dir of ["svg", "marks"]) {
    await cp(join(ROOT, "icons", dir), join(out, "icons", dir), { recursive: true });
  }
}

if (process.argv[1] === import.meta.filename) {
  await buildGallery();
  process.stdout.write(`built ${String(PAGES.length)} pages into gallery/dist\n`);
}
