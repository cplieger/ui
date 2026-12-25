// The element folders, the design language's computed-style checks, and the
// Node tests. A root-level `expect.requireAssertions` would reach every
// project, `extends` or not, so the strict options are spread into each.
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

import { playwright } from "@vitest/browser-playwright";
import { configDefaults, defineConfig, type Plugin } from "vitest/config";
import { BaseSequencer, type BrowserCommand, type TestSpecification } from "vitest/node";

import { fl6Server } from "./src/testing/test-helpers/fl6-server.js";
import { SilenceProbe } from "./src/testing/test-helpers/silence-probe.js";

/** `at`, in the test frame's coordinates, in the page's. */
async function inPage(
  ctx: Parameters<BrowserCommand>[0],
  at: { x: number; y: number },
): Promise<{ x: number; y: number }> {
  const box = await (await (await ctx.frame()).frameElement()).boundingBox();
  if (box === null) {
    throw new Error("the test frame has no box");
  }
  return { x: box.x + at.x, y: box.y + at.y };
}

/** Moves the mouse to `at`, in the test frame's coordinates. A command of
 *  its own, because vitest ticks a test's fake clock 50ms every 50ms while
 *  a `userEvent` pointer action runs (advanceFakeTimersWhilePending,
 *  https://github.com/vitest-dev/vitest/blob/main/packages/browser/src/client/tester/action.ts),
 *  and a test on that clock decides how much time each move takes. */
const move: BrowserCommand<[at: { x: number; y: number }]> = async (ctx, at) => {
  const p = await inPage(ctx, at);
  await ctx.page.mouse.move(p.x, p.y);
};

/** Presses or releases a mouse button at `at`, in the test frame's
 *  coordinates, the main one unless `button` names another, so the engine
 *  makes the click, or the middle button's auxclick, a release on the
 *  pressed element gives. */
const press: BrowserCommand<
  [at: { x: number; y: number }, state: "down" | "up", button?: "left" | "middle"]
> = async (ctx, at, state, button = "left") => {
  const p = await inPage(ctx, at);
  await ctx.page.mouse.move(p.x, p.y);
  await (state === "down" ? ctx.page.mouse.down({ button }) : ctx.page.mouse.up({ button }));
};

/** A finger's tap at `at`, in the test frame's coordinates, which the engine
 *  turns into the pointer, touch and click events of a real tap. Only the
 *  touch project's context has a touchscreen. */
const tap: BrowserCommand<[at: { x: number; y: number }]> = async (ctx, at) => {
  const p = await inPage(ctx, at);
  await ctx.page.touchscreen.tap(p.x, p.y);
};

/** Gives the test page its browser window's focus, which Chromium 159 asks
 *  of a full-screen request and headless Playwright 1.65 takes from it
 *  while another window is open
 *  (https://github.com/microsoft/playwright/issues/44288). */
const front: BrowserCommand<[]> = async (ctx) => {
  await ctx.page.bringToFront();
};

/** Asks the engine for a collection. Allocating does not bring one in
 *  Firefox or WebKit: a dropped element outlived 200 rounds of 200,000
 *  objects there. */
const gc: BrowserCommand<[]> = async (ctx) => {
  await ctx.page.requestGC();
};

const CHROMIUM = {
  channel: "chromium",
  // Chromium caps animation frames at ~60Hz, about 16.7ms per awaited frame.
  args: ["--disable-frame-rate-limit"],
};

function chromium() {
  return {
    enabled: true,
    headless: true,
    provider: playwright({ launchOptions: CHROMIUM }),
    instances: [{ browser: "chromium" as const }],
    viewport: { width: 1280, height: 720 },
    screenshotFailures: false,
    commands: { move, press, front, gc },
  };
}

// The browsers the element tests run in, which CI sets from package.json's
// cplieger.browsers. Chromium alone runs when it is unset, as locally.
const ENGINES = (process.env["CPLIEGER_BROWSERS"] ?? "chromium").split(",") as (
  "chromium" | "firefox" | "webkit"
)[];

function engines() {
  return {
    ...chromium(),
    instances: ENGINES.map((browser) =>
      browser === "chromium"
        ? { browser }
        : { browser, provider: playwright({ launchOptions: {} }) },
    ),
  };
}

// The same engines with a touchscreen, which also makes `(pointer: coarse)`
// and `(hover: none)` match. The `*.touch.test.ts` files run only there and
// the `*.tier.test.ts` files run there and under a mouse.
function touchscreens() {
  const base = chromium();
  return {
    ...base,
    commands: { ...base.commands, tap },
    instances: ENGINES.map((browser) => ({
      browser,
      provider: playwright({
        launchOptions: browser === "chromium" ? CHROMIUM : {},
        contextOptions: { hasTouch: true },
      }),
    })),
  };
}

// The design language's element folders, one per purpose.
const CATEGORIES = [
  "core",
  "foundations",
  "layout",
  "forms",
  "buttons",
  "feedback",
  "overlays",
  "navigation",
  "data",
  "content",
  "media",
  "screens",
  "testing",
];

const EXCLUDE = ["**/node_modules/**", "**/.stryker-tmp/**"];

// A pull request runs the tests its change can touch, found by what each test
// imports; the scenes import every page, so they run whenever a page or a part
// of one changes. A push runs everything. What tests read as files, and no
// import tells, runs everything too: styles, icons, docs and the trial app.
const BASE = process.env["GITHUB_EVENT_NAME"] === "pull_request" && process.env["GITHUB_BASE_REF"];
const touched = BASE
  ? {
      changed: `origin/${BASE}`,
      passWithNoTests: true,
      forceRerunTriggers: [
        ...configDefaults.forceRerunTriggers,
        "**/{css,docs,fonts,icons}/**",
        "**/*.{css,html,md,json}",
        "**/pages/trial/**",
        "**/scripts/**",
      ],
    }
  : {};

const strict = {
  passWithNoTests: false,
  allowOnly: false,
  globals: false,
  expect: {
    requireAssertions: true,
  },
  clearMocks: true,
  mockReset: true,
  restoreMocks: true,
  unstubEnvs: true,
  unstubGlobals: true,
  // No testTimeout or hookTimeout: vitest's own defaults are 15 s and 30 s in
  // a browser project, where every userEvent is a driver round trip of up to
  // 2.5 s on a loaded host, and 5 s and 10 s in node.
  sequence: {
    shuffle: { files: false, tests: false },
    concurrent: false,
    hooks: "stack",
  },
  printConsoleTrace: true,
  expandSnapshotDiff: true,
  chaiConfig: {
    truncateThreshold: 0,
    showDiff: true,
    includeStack: true,
  },
} as const;

const SHIPPED_TYPES = new Map([
  [".css", "text/css"],
  [".svg", "image/svg+xml"],
  [".woff2", "font/woff2"],
]);

// The package's css/, icons/ and fonts/ under /shipped/, byte for byte: the
// dev server rewrites a stylesheet's url()s and inlines its SVG glyphs as
// data URLs, so a page on it never loads a glyph the way an app's page does.
function shippedFiles(): Plugin {
  return {
    name: "shipped-files",
    configureServer(server) {
      server.middlewares.use("/shipped", (req, res, next) => {
        const path = normalize(decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname));
        const type = SHIPPED_TYPES.get(extname(path));
        if (type === undefined || !/^\/(css|icons|fonts)\//.test(path)) {
          next();
          return;
        }
        readFile(join(import.meta.dirname, path)).then(
          (body) => {
            res.writeHead(200, { "content-type": type }).end(body);
          },
          () => {
            next();
          },
        );
      });
    },
  };
}

// Counts the requests made to /__submit-hit/<id>, which GET
// /__submit-log/<id> answers, so a test sees whether a form submission
// reached the network rather than which events fired before one.
function submitProbe(): Plugin {
  const hits = new Map<string, number>();
  const idOf = (url: string | undefined): string =>
    new URL(url ?? "/", "http://x").pathname.slice(1);
  return {
    name: "submit-probe",
    configureServer(server) {
      server.middlewares.use("/__submit-hit", (req, res) => {
        const id = idOf(req.url);
        hits.set(id, (hits.get(id) ?? 0) + 1);
        res
          .writeHead(200, { "content-type": "text/html" })
          .end("<!doctype html><title>sent</title>");
      });
      server.middlewares.use("/__submit-redirect", (req, res) => {
        res.writeHead(307, { location: `/__submit-hit/${idOf(req.url)}` }).end();
      });
      server.middlewares.use("/__submit-log", (req, res) => {
        res
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify(hits.get(idOf(req.url)) ?? 0));
      });
    },
  };
}

const GALLERY = /\/gallery\/gallery\.\w+\.node\.test\.ts$/;

/** Gives each engine's gallery file, the longest file of its engine, a CI
 *  shard of its own, and shards the other files as vitest does. */
class EngineSequencer extends BaseSequencer {
  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard ?? { index: 1, count: 1 };
    const galleries = files
      .filter((file) => GALLERY.test(file.moduleId))
      .toSorted((a, b) => (a.moduleId < b.moduleId ? -1 : 1));
    if (galleries.length > count) {
      throw new Error(
        `${String(galleries.length)} gallery files need cplieger.vitestShards of at least ${String(galleries.length)}, not ${String(count)}`,
      );
    }
    const own = galleries[index - 1];
    const rest = await super.shard(files.filter((file) => !galleries.includes(file)));
    return own === undefined ? rest : [own, ...rest];
  }
}

export default defineConfig({
  test: {
    sequence: { sequencer: EngineSequencer },
    projects: [
      {
        plugins: [fl6Server(), submitProbe()],
        // openTabs registers its service worker on the whole origin.
        server: { headers: { "Service-Worker-Allowed": "/" } },
        test: {
          ...strict,
          name: "elements",
          isolate: true,
          exclude: [...EXCLUDE, "src/**/*.node.test.ts", "src/**/*.touch.test.ts"],
          include: CATEGORIES.map((c) => `src/${c}/**/*.test.ts`),
          setupFiles: ["./src/fc-strict-setup.ts"],
          browser: engines(),
        },
      },
      {
        test: {
          ...strict,
          name: "touch",
          isolate: true,
          exclude: EXCLUDE,
          include: CATEGORIES.flatMap((c) => [
            `src/${c}/**/*.touch.test.ts`,
            `src/${c}/**/*.tier.test.ts`,
          ]),
          browser: touchscreens(),
        },
      },
      {
        plugins: [shippedFiles()],
        test: {
          ...strict,
          name: "system",
          include: ["src/system/**/*.test.ts"],
          isolate: true,
          exclude: [...EXCLUDE, "src/**/*.node.test.ts"],
          browser: engines(),
        },
      },
      {
        plugins: [shippedFiles()],
        test: {
          ...strict,
          name: "system-touch",
          include: ["src/system/**/*.tier.test.ts"],
          isolate: true,
          exclude: EXCLUDE,
          browser: touchscreens(),
        },
      },
      {
        test: {
          ...strict,
          name: "node",
          environment: "node",
          isolate: true,
          // A test built at the size its bound is about runs past node's 5 s
          // default on a loaded host. One limit here, never a test's own, so
          // the Stryker config's longer limit reaches every test.
          testTimeout: 30_000,
          exclude: [
            ...EXCLUDE,
            ...(["chromium", "firefox", "webkit"] as const)
              .filter((engine) => !ENGINES.includes(engine))
              .map((engine) => `gallery/gallery.${engine}.node.test.ts`),
          ],
          include: ["src/**/*.node.test.ts", "gallery/*.node.test.ts", "pages/src/*.test.ts"],
        },
      },
      {
        test: {
          ...strict,
          name: "scenes",
          environment: "node",
          include: ["pages/scenes/*.test.ts"],
          globalSetup: ["pages/scenes/setup.ts"],
          maxConcurrency: 4,
          // After all others: they open browsers and servers of their own, and
          // would take the time from tests that move a pointer for seconds.
          sequence: { ...strict.sequence, groupOrder: 1 },
        },
      },
    ],
    bail: process.env["CI"] ? 1 : 0,
    ...touched,
    reporters: [...configDefaults.reporters, ...(process.env["CI"] ? [new SilenceProbe()] : [])],
    slowTestThreshold: 300,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/**/*.d.ts", "src/**/*-setup.ts", "src/**/test-helpers/**"],
      reportOnFailure: true,
      reporter: ["text", "text-summary", "lcov"],
    },
  },
});
