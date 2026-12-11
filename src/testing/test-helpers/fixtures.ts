// The two app fixtures every check runs on. An app keeps only its seeds and
// its logo: SEEDS_AND_LOGO must pass, and APP_STYLE, one rule beyond them
// that reads shared tokens only, must fail.

const SEEDS =
  ":root {\n  --cp-accent-h: 200;\n  --cp-accent-c: 0.09;\n  --cp-neutral-c: .012;\n}\n";

/** The stylesheet and the page of an app that draws nothing of its own. */
export const SEEDS_AND_LOGO = {
  css: `@import url("@cplieger/ui/css/system");\n${SEEDS}`,
  html: [
    '<header class="cp-header">',
    '  <a class="cp-wordmark" href="/">',
    '    <span class="cp-mark"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="currentcolor"></circle></svg></span>',
    "    <span>Release tracker</span>",
    "  </a>",
    "</header>",
    '<main class="cp-main"><div class="cp-stack"><p>Ready</p></div></main>',
  ].join("\n"),
} as const;

/** The same app with a layout rule of its own built from shared tokens. */
export const APP_STYLE = {
  css: `${SEEDS_AND_LOGO.css}.app-board {\n  display: grid;\n  gap: var(--cp-space-4);\n}\n`,
  html: SEEDS_AND_LOGO.html.replace('class="cp-stack"', 'class="cp-stack app-board"'),
} as const;
