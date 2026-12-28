import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, normalize, posix, resolve, sep, win32 } from "node:path";

import { chromium } from "playwright";
import * as prettier from "prettier";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const PAGES = join(ROOT, "docs", "system");
const IMAGES = join(ROOT, "docs", "images");
const MANIFEST = join(IMAGES, "system-screens.json");

interface Shot {
  readonly image: string;
  readonly page: "library" | "item" | "parts" | "sign-in" | "security" | "settings";
  readonly theme: "light" | "dark";
  readonly pointer: "fine" | "coarse";
  readonly size: readonly [number, number];
  readonly scale?: number;
  /** Captured whole rather than at the viewport's height. */
  readonly full?: boolean;
}

const SHOTS: readonly Shot[] = [
  {
    image: "system-library-dark",
    page: "library",
    theme: "dark",
    pointer: "fine",
    size: [1600, 1000],
  },
  { image: "system-item-light", page: "item", theme: "light", pointer: "fine", size: [1600, 1000] },
  {
    image: "system-parts-light",
    page: "parts",
    theme: "light",
    pointer: "fine",
    size: [1280, 900],
    full: true,
  },
  {
    image: "system-parts-dark",
    page: "parts",
    theme: "dark",
    pointer: "fine",
    size: [1280, 900],
    full: true,
  },
  {
    image: "system-library-phone",
    page: "library",
    theme: "dark",
    pointer: "coarse",
    size: [390, 844],
    scale: 2,
  },
  {
    image: "system-item-tablet",
    page: "item",
    theme: "light",
    pointer: "coarse",
    size: [820, 1180],
  },
  {
    image: "system-sign-in-light",
    page: "sign-in",
    theme: "light",
    pointer: "fine",
    size: [1280, 800],
    full: true,
  },
  {
    image: "system-sign-in-phone",
    page: "sign-in",
    theme: "dark",
    pointer: "coarse",
    size: [390, 844],
    scale: 2,
    full: true,
  },
  {
    image: "system-settings-light",
    page: "settings",
    theme: "light",
    pointer: "fine",
    size: [1440, 900],
  },
  {
    image: "system-security-dark",
    page: "security",
    theme: "dark",
    pointer: "fine",
    size: [1440, 900],
    full: true,
  },
];

const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

// Serves the package root over HTTP, which the fonts need: Chromium refuses a
// font from a file:// page.
async function serve(): Promise<{ origin: string; close: () => void }> {
  const server = createServer((req, res) => {
    // normalize() of a rooted path cannot climb above it, so the join stays under ROOT.
    const file = join(
      ROOT,
      normalize(decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname)),
    );
    readFile(file).then(
      (body) => {
        res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
        res.end(body);
      },
      () => res.writeHead(404).end(),
    );
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const { port } = server.address() as AddressInfo;
  return { origin: `http://127.0.0.1:${String(port)}`, close: () => server.close() };
}

async function capture(): Promise<void> {
  const { origin, close } = await serve();
  const browser = await chromium.launch();
  try {
    for (const shot of SHOTS) {
      const [width, height] = shot.size;
      // A touchscreen makes `(pointer: coarse)` match, as on a phone.
      const page = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: shot.scale ?? 1,
        hasTouch: shot.pointer === "coarse",
      });
      await page.goto(`${origin}/docs/system/${shot.page}.html`);
      // What an app's prepaint script writes.
      await page.evaluate((theme) => {
        document.documentElement.dataset["theme"] = theme;
        for (const t of document.querySelectorAll('[data-kind="theme"]')) {
          t.setAttribute("aria-pressed", String(theme === "dark"));
        }
        // A static page cannot declare a mixed checkbox; the app's code sets it.
        for (const box of document.querySelectorAll<HTMLInputElement>("[data-mixed]")) {
          box.indeterminate = true;
        }
        return document.fonts.ready.then(() => undefined);
      }, shot.theme);
      // The tier the page resolved, so an image is never drawn at the other one.
      const tier = await page.evaluate(() => {
        const button = document.createElement("button");
        button.className = "cp-button";
        button.textContent = "Go";
        document.body.append(button);
        const height = button.getBoundingClientRect().height;
        button.remove();
        return [
          getComputedStyle(document.documentElement).getPropertyValue("--cp-pointer").trim(),
          height,
        ];
      });
      expect(tier, shot.image).toEqual([shot.pointer, shot.pointer === "coarse" ? 44 : 32]);
      await page.screenshot({
        path: join(IMAGES, `${shot.image}.png`),
        animations: "disabled",
        fullPage: shot.full === true,
      });
      await page.close();
    }
  } finally {
    await browser.close();
    close();
  }
}

/** `file`'s path under `root` with "/" between its parts, so every OS hashes the same name. */
function sourceName(file: string, root = ROOT, separator = sep): string {
  return file.slice(root.length).split(separator).join("/");
}

// What the screenshots are drawn from: the stylesheets, the pages, the fonts
// and the icons.
async function sourcesHash(): Promise<string> {
  const under = async (...dir: string[]) =>
    (await readdir(join(ROOT, ...dir))).sort().map((f) => join(ROOT, ...dir, f));
  const hash = createHash("sha256");
  for (const file of [
    join(ROOT, "css", "system.css"),
    ...(await under("docs", "system")),
    ...(await under("fonts")),
    ...(await under("icons", "svg")),
    ...(await under("icons", "marks")),
  ]) {
    hash.update(sourceName(file)).update(await readFile(file));
  }
  return hash.digest("hex");
}

/** What the manifest records for each image: the shot's settings and the
 *  digest of the PNG they drew. */
async function images(): Promise<Record<string, object>> {
  return Object.fromEntries(
    await Promise.all(
      SHOTS.map(async ({ image, ...settings }) => [
        image,
        {
          ...settings,
          sha256: createHash("sha256")
            .update(await readFile(join(IMAGES, `${image}.png`)))
            .digest("hex"),
        },
      ]),
    ),
  );
}

describe("the reference screens", () => {
  it("has a page for every shot that links the shipped stylesheet", async () => {
    for (const page of new Set(SHOTS.map((s) => s.page))) {
      const html = await readFile(join(PAGES, `${page}.html`), "utf8");
      expect(html, page).toContain('href="../../css/system.css"');
      expect(html, page).toMatch(/<html[^>]*class="cp"/);
    }
  });

  it("shows every captured image in the design pages, and every image they show exists", async () => {
    if (process.env["npm_lifecycle_event"] === "system:screens") {
      await capture();
      const manifest = { sources: await sourcesHash(), images: await images() };
      const options = (await prettier.resolveConfig(MANIFEST)) ?? {};
      await writeFile(
        MANIFEST,
        await prettier.format(JSON.stringify(manifest), { ...options, filepath: MANIFEST }),
      );
    }
    const docs = await Promise.all(
      [
        "design.md",
        "guide/forms.md",
        "guide/inventory.md",
        "guide/layouts.md",
        "guide/screens.md",
      ].map((f) => readFile(join(ROOT, "docs", f), "utf8")),
    );
    const shown = new Set(
      docs.flatMap((doc) =>
        [...doc.matchAll(/\]\((?:\.\.\/)?images\/(system-[a-z-]+)\.png\)/g)].map((m) => m[1]),
      ),
    );
    expect([...shown].toSorted()).toEqual(SHOTS.map((s) => s.image).toSorted());
    for (const image of shown) {
      await expect(readFile(join(IMAGES, `${image ?? ""}.png`))).resolves.toBeInstanceOf(Buffer);
    }
  }, 120_000);

  it("hashes a source by the same name on Windows and POSIX", () => {
    const parts = ["docs", "system", "library.html"];
    const windows = sourceName(win32.join("C:\\ui", ...parts), "C:\\ui", win32.sep);
    expect(windows).toBe(sourceName(posix.join("/srv/ui", ...parts), "/srv/ui", posix.sep));
    expect(windows).toBe("/docs/system/library.html");
  });

  it("were captured from the current stylesheet and pages, as each shot sets", async () => {
    const manifest = JSON.parse(await readFile(MANIFEST, "utf8")) as {
      sources?: unknown;
      images?: unknown;
    };
    expect(manifest.sources, "run npm run system:screens").toBe(await sourcesHash());
    expect(manifest.images, "run npm run system:screens").toEqual(await images());
  });
});
