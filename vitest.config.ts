// The element folders, the design language's computed-style checks, and the
// Node tests. A root-level `expect.requireAssertions` would reach every
// project, `extends` or not, so the strict options are spread into each.
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

import { playwright } from "@vitest/browser-playwright";
import { defineConfig, type Plugin } from "vitest/config";
import type { BrowserCommand } from "vitest/node";

/** Moves the mouse through `points`, in the test frame's coordinates, one
 *  every `interval` ms from the first. Each move is sent on its own clock
 *  and not after the last one's answer, because each answer takes a loaded
 *  driver longer than a real mouse's frame. */
const glide: BrowserCommand<
  [points: readonly { x: number; y: number }[], interval: number]
> = async (ctx, points, interval) => {
  const box = await (await (await ctx.frame()).frameElement()).boundingBox();
  if (box === null) {
    throw new Error("glide: the test frame has no box");
  }
  const { mouse } = ctx.page;
  await Promise.all(
    points.map(
      (p, i) =>
        new Promise<void>((ok, fail) => {
          setTimeout(() => {
            mouse.move(box.x + p.x, box.y + p.y).then(ok, fail);
          }, i * interval);
        }),
    ),
  );
};

function chromium() {
  return {
    enabled: true,
    headless: true,
    provider: playwright({
      launchOptions: {
        channel: "chromium",
        // Chromium caps animation frames at ~60Hz, about 16.7ms per awaited frame.
        args: ["--disable-frame-rate-limit"],
      },
    }),
    instances: [{ browser: "chromium" as const }],
    viewport: { width: 1280, height: 720 },
    screenshotFailures: false,
    commands: { glide },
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

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          ...strict,
          name: "elements",
          isolate: true,
          exclude: [...EXCLUDE, "src/**/*.node.test.ts"],
          include: CATEGORIES.map((c) => `src/${c}/**/*.test.ts`),
          setupFiles: ["./src/fc-strict-setup.ts"],
          browser: engines(),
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
        test: {
          ...strict,
          name: "node",
          environment: "node",
          isolate: true,
          exclude: EXCLUDE,
          include: ["src/**/*.node.test.ts", "gallery/*.node.test.ts"],
          setupFiles: ["./src/fc-strict-setup.ts"],
        },
      },
    ],
    bail: process.env["CI"] ? 1 : 0,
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
