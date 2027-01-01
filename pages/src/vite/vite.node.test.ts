import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { build, createServer, type InlineConfig, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { pages } from "./vite.ts";

const REPOSITORY = join(import.meta.dirname, "..", "..", "..");
const SAMPLE = join(import.meta.dirname, "testdata", "reel");
const PACKAGES = {
  ui: ".",
  pages: "pages",
  reactive: "node_modules/@cplieger/reactive",
  httpwire: "node_modules/@cplieger/httpwire",
  access: "node_modules/@cplieger/access",
};

const made: string[] = [];
afterAll(() => {
  for (const folder of made) {
    rmSync(folder, { recursive: true });
  }
});

/** The sample in a folder of its own, with the packages an app installs. */
function reel(): string {
  const root = mkdtempSync(join(tmpdir(), "pages-vite-"));
  made.push(root);
  cpSync(SAMPLE, root, { recursive: true });
  mkdirSync(join(root, "node_modules", "@cplieger"), { recursive: true });
  for (const [name, folder] of Object.entries(PACKAGES)) {
    symlinkSync(join(REPOSITORY, folder), join(root, "node_modules", "@cplieger", name));
  }
  return root;
}

const write = (root: string, path: string, body: string | Uint8Array): void => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), body);
};
const read = (root: string, path: string): string => readFileSync(join(root, path), "utf8");
/** Puts `to` where `from` stands in a file of the app. */
const change = (root: string, path: string, from: string, to: string): void => {
  const text = read(root, path);
  if (!text.includes(from)) {
    throw new Error(`${path} has no ${from}`);
  }
  write(root, path, text.replace(from, to));
};
/** People sign in to the app. */
const withAccounts = (root: string): void => {
  change(
    root,
    "openapi.json",
    '"paths": {',
    '"paths": { "/api/auth/state": { "get": { "operationId": "auth.state" } },',
  );
};
const packageIn = (root: string, name: string, files: Record<string, string>): void => {
  const all = {
    "package.json": JSON.stringify({ name, version: "2.1.0", main: "index.js" }),
    "index.js": `export const word = "from ${name}";`,
    ...files,
  };
  for (const [path, body] of Object.entries(all)) {
    write(root, `node_modules/${name}/${path}`, body);
  }
};

const configOf = (root: string): InlineConfig => ({
  root,
  configFile: false,
  logLevel: "silent",
  // The packages are links here, and stand where an app has them.
  resolve: { preserveSymlinks: true },
  plugins: [pages()],
});
const built = async (root: string, more: InlineConfig = {}): Promise<string> => {
  await build({ ...configOf(root), ...more });
  return join(root, "dist");
};
const filesIn = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile())
    .map((one) => join(one.parentPath, one.name).slice(folder.length + 1))
    .sort();

interface List {
  readonly files: Readonly<Record<string, string>>;
  readonly entries: readonly {
    readonly name: string;
    readonly kind: string;
    readonly path: string;
  }[];
  readonly pages: unknown;
}
const listIn = (folder: string): List => JSON.parse(read(folder, "bundle.json")) as List;
const pathOf = ({ entries }: List, kind: string): string =>
  entries.find((entry) => entry.kind === kind)?.path ?? "";
const named = ({ entries }: List, name: string): string =>
  entries.find((entry) => entry.name === name)?.path ?? "";

/** The start of a PNG of `side` by `side`. */
function png(side: number): Buffer {
  const head = Buffer.alloc(33);
  head.write("\x89PNG\r\n\x1a\n\0\0\0\rIHDR", "latin1");
  head.writeUInt32BE(side, 16);
  head.writeUInt32BE(side, 20);
  return head;
}

describe("a built app", () => {
  let folder: string;
  let list: List;
  beforeAll(async () => {
    const root = reel();
    write(root, "dist/.gitignore", "*\n");
    write(root, "dist/assets/old.js", "old");
    folder = await built(root);
    list = listIn(folder);
  });

  it("has a shell with nothing inline, and the theme's script behind the colours", () => {
    const shell = read(folder, "index.html");
    expect(shell).toContain('<html lang="en" class="cp">');
    expect(shell).toContain("viewport-fit=cover");
    expect(shell).toContain("<title>Reel &amp; Co</title>");
    expect(shell).toContain('<div id="app"></div>');
    const tags = shell.split("<").slice(1);
    expect(tags.filter((one) => one.startsWith("style"))).toEqual([]);
    expect(tags.filter((one) => /\s(?:style|on\w+)=/u.test(one))).toEqual([]);
    const scripts = tags.filter((one) => one.startsWith("script"));
    expect(scripts.filter((one) => !/^script [^>]*src="[^"]+"[^>]*>$/u.test(one))).toEqual([]);
    const order = [
      "<meta charset",
      'media="(prefers-color-scheme: light)"',
      'media="(prefers-color-scheme: dark)"',
      `<script src="/${named(list, "first")}"></script>`,
      `<script src="/${named(list, "prepaint")}"></script>`,
      `<link rel="stylesheet" href="/${pathOf(list, "style")}">`,
      `<script type="module" src="/${pathOf(list, "module")}"></script>`,
    ].map((part) => shell.indexOf(part));
    expect(order).not.toContain(-1);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
  });

  it("has the words for a start that fails, and the script that shows them", () => {
    const shell = read(folder, "index.html");
    expect(shell).toContain('<h1 id="app-failed-title">Reel &amp; Co could not be loaded</h1>');
    expect([...shell.matchAll(/data-why="(\w+)"/gu)].map(([, why]) => why)).toEqual([
      "script",
      "style",
      "error",
    ]);
    const without = shell.indexOf("<noscript><p>Reel &amp; Co needs JavaScript.</p></noscript>");
    expect(without).toBeGreaterThan(shell.indexOf('id="app"'));
    expect(without).toBeLessThan(shell.indexOf("Loading…"));
    const script = read(folder, named(list, "first"));
    expect(script).toContain("app-failed");
    expect(script).not.toMatch(/\b(?:import|export)\b/u);
  });

  it("takes the colours of the bars from the app's seeds", () => {
    const shell = read(folder, "index.html");
    // What `cp-shell-colours` gives for ui's own seeds.
    expect(shell).toMatch(/content="#[\da-f]{6}"/u);
    expect(shell).not.toContain("#3672bb");
    expect(read(folder, pathOf(list, "style"))).toMatch(/--cp-accent-h:\s*29/u);
  });

  it("lists every file with its sum, and leaves nothing of the last build", () => {
    const files = filesIn(folder).filter((path) => path !== "bundle.json" && path !== ".gitignore");
    expect(Object.keys(list.files)).toEqual(files);
    expect(files).not.toContain("assets/old.js");
    expect(read(folder, ".gitignore")).toBe("*\n");
    for (const path of files) {
      const sum = createHash("sha256").update(readFileSync(join(folder, path)));
      expect(list.files[path]).toBe(sum.digest("hex"));
      expect(path).toMatch(/^(?:assets\/.+-[\w-]{8,}\.\w+|index\.html|licenses\/.+)$/u);
    }
  });

  it("names its entries and the addresses of its pages", () => {
    expect(list.entries.map(({ name, kind }) => [name, kind])).toEqual([
      ["first", "classic"],
      ["prepaint", "classic"],
      ["app", "module"],
      ["app", "style"],
    ]);
    expect(list.pages).toEqual([
      { name: "$settings", pattern: "/settings/{section}", shell: "index.html" },
      { name: "$settings$", pattern: "/settings", shell: "index.html" },
      { name: "film", pattern: "/films/{id}", shell: "index.html" },
      { name: "films", pattern: "/films", shell: "index.html" },
      { name: "films$", pattern: "/{$}", shell: "index.html" },
    ]);
  });

  it("holds only the calls and pieces its pages name", () => {
    const script = read(folder, pathOf(list, "module"));
    expect(script).toContain("films.list");
    expect(script).not.toContain("films.hide");
    // The classes of the facts, which a page has, and of the figures, which none has.
    expect(script).toContain("cp-facts");
    expect(script).not.toMatch(/["'`]cp-figure["'`]/u);
  });

  it("leaves the settings, and the account an app does not have, out of its script", () => {
    const script = read(folder, pathOf(list, "module"));
    expect(script).not.toContain("THIRD_PARTY_NOTICES");
    const all = Object.keys(list.files)
      .filter((path) => path.endsWith(".js"))
      .map((path) => read(folder, path));
    expect(all.filter((one) => one.includes("THIRD_PARTY_NOTICES"))).toHaveLength(1);
    expect(all.filter((one) => one.includes("Sign out everywhere else"))).toEqual([]);
  });

  it("has ui's stylesheet whole, with its files beside it", () => {
    const style = read(folder, pathOf(list, "style"));
    expect(style).toContain("-webkit-text-size-adjust");
    expect(style).not.toContain("url(data:");
  });

  it.each(["film", "monitor"])("has the drawing %s, of its menu or of the settings", (icon) => {
    const style = read(folder, pathOf(list, "style"));
    const [, file] =
      new RegExp(
        `data-cp-icon="?${icon}"?\\]\\)\\s*\\{\\s*--cp-icon-image:\\s*url\\("?/([^")]+)`,
        "u",
      ).exec(style) ?? [];
    expect(Object.keys(list.files)).toContain(file);
  });

  it("applies the theme in a script that stands alone", () => {
    const script = read(folder, named(list, "prepaint"));
    expect(script).toContain("cp-theme");
    expect(script).not.toMatch(/\b(?:import|export)\b/u);
  });

  it("has a manifest with the logo, as long as there are no icons", () => {
    const path = Object.keys(list.files).find((one) => one.endsWith(".webmanifest")) ?? "";
    expect(JSON.parse(read(folder, path))).toMatchObject({
      id: "/",
      name: "Reel & Co",
      start_url: "/",
      display: "standalone",
      icons: [{ src: expect.stringMatching(/^\/assets\/logo-/u), sizes: "any" }],
    });
    expect(read(folder, "index.html")).toContain(`<link rel="manifest" href="/${path}">`);
  });

  it("has the notices of its packages, and those that stand beside a font or an icon", () => {
    const notices = read(folder, "licenses/THIRD_PARTY_NOTICES.txt");
    const { version } = JSON.parse(
      readFileSync(join(REPOSITORY, PACKAGES.reactive, "package.json"), "utf8"),
    ) as { version: string };
    for (const title of [
      "@cplieger/pages 0.0.0: LICENSE",
      "@cplieger/ui 0.0.0: fonts/LICENSE-atkinson-hyperlegible-next",
      "@cplieger/ui 0.0.0: icons/LICENSE-lucide",
      `@cplieger/reactive ${version}: NOTICE`,
    ]) {
      expect(notices).toContain(`${title}\n=====`);
    }
  });

  it("has the sign-in in front of it only where the app has accounts", async () => {
    expect(read(folder, pathOf(list, "module"))).not.toContain("/api/auth");
    const root = reel();
    withAccounts(root);
    const own = await built(root);
    expect(listIn(own).pages).toEqual(
      expect.arrayContaining([{ name: "$invite", pattern: "/invite", shell: "index.html" }]),
    );
    expect(read(own, pathOf(listIn(own), "module"))).toContain("/api/auth");
  });

  it("has the script its tabs share only where the server speaks of lists", async () => {
    expect(list.entries.map(({ name }) => name)).not.toContain("lists");
    const root = reel();
    change(
      root,
      "openapi.json",
      '"paths": {',
      `"paths": { "/api/lists/live": { "get": { "operationId": "lists.live" } },
        "/api/lists/now": { "get": { "operationId": "lists.now" } },`,
    );
    change(
      root,
      "openapi.json",
      '"operationId": "films.list",',
      '"operationId": "films.list", "x-changes": ["films"],',
    );
    const own = await built(root);
    const { entries } = listIn(own);
    const worker = entries.find(({ name }) => name === "lists")?.path ?? "";
    expect(read(own, worker)).toContain("onconnect");
    expect(read(own, worker)).not.toMatch(/\b(?:import|export)\b/u);
    const script = read(own, pathOf(listIn(own), "module"));
    expect(script).toContain(`/${worker}`);
    expect(script).toContain("/api/lists/live");
    expect(read(own, "index.html")).not.toContain(worker);
  });

  it("is the same from the same files in another folder", async () => {
    expect(listIn(await built(reel()))).toEqual(list);
  });
});

describe("icons", () => {
  it("are taken from web/icons and named where each is used", async () => {
    const root = reel();
    for (const [name, side] of [
      ["any-32", 32],
      ["any-180", 180],
      ["any-192", 192],
      ["maskable-512", 512],
    ] as const) {
      write(root, `web/icons/${name}.png`, png(side));
    }
    const folder = await built(root);
    const shell = read(folder, "index.html");
    expect(shell).toMatch(/<link rel="icon" href="\/assets\/icon-any-32-\w+\.png" sizes="32x32"/u);
    expect(shell).toMatch(/<link rel="apple-touch-icon" href="\/assets\/icon-any-180-\w+\.png"/u);
    const manifest = Object.keys(listIn(folder).files).find((path) => path.endsWith("manifest"));
    const { icons } = JSON.parse(read(folder, manifest ?? "")) as { icons: unknown };
    expect(icons).toEqual([
      { src: expect.stringContaining("any-192"), sizes: "192x192", type: "image/png" },
      {
        src: expect.stringContaining("maskable-512"),
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ]);
  });
});

/** Gives the app a home that is a program, from a package it installs. */
function withHome(root: string, home: string, files: Record<string, string> = {}): void {
  packageIn(root, "@cplieger/moon", {
    LICENSE: "free",
    "page.js": `import "./page.css";
      import { hashChanged } from "./more.js";
      export function start(root, options) { root.append(options.name, JSON.stringify(options), "the moon"); hashChanged(); }`,
    "more.js": `export const hashChanged = () => import("./later.js");`,
    "later.js": `export const later = "much later";`,
    "page.css": `@font-face { font-family: Moon; src: url("./fonts/Moon-Regular.woff2"); } body { font-family: Moon; color: gray }`,
    "fonts/Moon-Regular.woff2": "moon",
    "fonts/LICENSE-moon": "free as the moon",
    ...files,
  });
  change(root, "web/app.json", '"menu": [', `"home": ${home}, "menu": [`);
}

describe("a home that is a program", () => {
  const HOME = `{ "module": "@cplieger/moon/page.js", "ahead": ["Moon-Regular.woff2"], "theme": "dark", "with": { "full": true, "__proto__": 1 } }`;
  let folder: string;
  let list: List;
  let shell: string;
  beforeAll(async () => {
    const root = reel();
    withHome(root, HOME);
    folder = await built(root);
    list = listIn(folder);
    shell = read(folder, "home.html");
  });
  const entryOf = (kind: string): string =>
    list.entries.find((one) => one.name === "home" && one.kind === kind)?.path ?? "";

  it("stands at /, and the pages stay at theirs", () => {
    expect(list.pages).toEqual([
      { name: "$settings", pattern: "/settings/{section}", shell: "index.html" },
      { name: "$settings$", pattern: "/settings", shell: "index.html" },
      { name: "film", pattern: "/films/{id}", shell: "index.html" },
      { name: "films", pattern: "/films", shell: "index.html" },
      { name: "$home", pattern: "/{$}", shell: "home.html" },
    ]);
  });

  it("has a page with its own script and style and the font it asked for", () => {
    const font = Object.keys(list.files).find(
      (path) => path.endsWith(".woff2") && /moon/iu.test(path),
    );
    expect(shell).toContain(
      `<link rel="preload" href="/${font ?? "none"}" as="font" type="font/woff2" crossorigin="">`,
    );
    expect(shell).toContain(`<link rel="stylesheet" href="/${entryOf("style")}">`);
    expect(shell).toContain(`<script type="module" src="/${entryOf("module")}"></script>`);
    expect(shell).toContain("<title>Reel &amp; Co</title>");
    expect(shell).toContain("interactive-widget=resizes-content");
    expect([...shell.matchAll(/<script src="\/([^"]+)"/gu)].map(([, src]) => src)).toEqual([
      named(list, "first"),
    ]);
    expect(shell).toContain('<html lang="en" data-theme="dark">');
    expect(shell).toContain('id="app-failed"');
  });

  it("is started with its options and the name of the app", () => {
    const script = read(folder, entryOf("module"));
    const [, options = ""] = /JSON\.parse\((?:`|'|")(\{.*?\})(?:`|'|")\)/u.exec(script) ?? [];
    expect(options.replaceAll("\\", "")).toBe('{"full":true,"__proto__":1,"name":"Reel & Co"}');
  });

  it("leaves the pages with the head they have without it", async () => {
    const alone = await built(reel());
    const headOf = (of: string): string =>
      read(of, "index.html")
        .replace(pathOf(listIn(of), "module"), "the pages' own script")
        // Vite's own few lines for a part that is loaded later, which stand in
        // the script itself while no other one needs them.
        .replace(/\n[^\n]*"\/assets\/preload-helper-[^\n]*/u, "");
    expect(headOf(folder)).toBe(headOf(alone));
    const [style, without] = [folder, alone].map((of) => read(of, pathOf(listIn(of), "style")));
    expect(style).toBe(without);
    expect(read(folder, pathOf(list, "module"))).not.toContain("the moon");
  });

  it("brings its notices", () => {
    const notices = read(folder, "licenses/THIRD_PARTY_NOTICES.txt");
    expect(notices).toContain("@cplieger/moon 2.1.0: LICENSE\n=====");
    expect(notices).toContain("@cplieger/moon 2.1.0: fonts/LICENSE-moon\n=====");
  });

  it("gets the calls it names, and the sign-in only when somebody needs it", async () => {
    const root = reel();
    withHome(root, `{ "module": "@cplieger/moon/page.js", "calls": ["films"] }`, {
      "page.js": `import "./page.css"; export const start = (root, options, server) => root.append(Object.keys(server.client).join(), server.account.ended);`,
    });
    withAccounts(root);
    change(
      root,
      "openapi.json",
      '"paths": {',
      '"paths": { "/api/films/watch": { "get": { "operationId": "films.watch" } },',
    );
    write(
      root,
      "web/api/client.gen.ts",
      `${read(root, "web/api/client.gen.ts")}
export function filmsList(opts?: object) { return ["all films", opts]; }
export function filmsGet(args: object, opts?: object) { return [args, opts]; }
export function filmsWatchAddress(args: object, account: string | undefined) { return [args, account]; }
export function tidesList(opts?: object) { return ["all tides", opts]; }
`,
    );
    const own = await built(root);
    const all = listIn(own);
    const script = read(
      own,
      all.entries.find((one) => one.name === "home" && one.kind === "module")?.path ?? "",
    );
    expect(script).toMatch(/filmsList:(\w+)=>\w+\(\w+\.opts\(\1\)\)/u);
    expect(script).toMatch(/filmsWatchAddress:(\w+)=>\w+\(\1,\w+\.account\(\)\)/u);
    const scripts = Object.keys(all.files).filter((path) => path.endsWith(".js"));
    expect(scripts.map((path) => read(own, path)).join("")).not.toContain("all tides");
    expect(script).not.toContain("cp-wordmark");
    expect(script).toMatch(/import\([`"']\.\/door-/u);
  });

  it("gets the live lists, also where it names no calls", async () => {
    const root = reel();
    withHome(root, `"@cplieger/moon/page.js"`, {
      "page.js": `import "./page.css"; export const start = (root, options, server) => server.lists.show(root);`,
    });
    change(
      root,
      "openapi.json",
      '"paths": {',
      `"paths": { "/api/lists/live": { "get": { "operationId": "lists.live" } },
        "/api/lists/now": { "get": { "operationId": "lists.now" } },`,
    );
    const own = await built(root);
    const { path = "" } =
      listIn(own).entries.find((one) => one.name === "home" && one.kind === "module") ?? {};
    expect(read(own, path)).toContain("/api/lists/live");
  });

  it("can be all there is, in an app without described pages", async () => {
    const root = reel();
    for (const folder of ["pages", "words"]) {
      rmSync(join(root, "web", folder), { recursive: true });
    }
    withHome(root, `"@cplieger/moon/page.js"`);
    const app = JSON.parse(read(root, "web/app.json")) as Record<string, unknown>;
    delete app["looks"];
    delete app["errors"];
    write(root, "web/app.json", JSON.stringify({ ...app, menu: [] }));
    const pages = listIn(await built(root)).pages as readonly { readonly name: string }[];
    expect(pages).toContainEqual({ name: "$home", pattern: "/{$}", shell: "home.html" });
    expect(pages.filter(({ name }) => !name.startsWith("$"))).toEqual([]);
  });

  it("loads ahead what it imports from a script that the pages have too", async () => {
    const root = reel();
    withHome(root, `"@cplieger/moon/page.js"`, {
      "page.js": `import "./page.css"; import { toast } from "@cplieger/ui/toast"; export const start = (root) => toast({ title: root.id });`,
    });
    const own = await built(root);
    const ahead = [...read(own, "home.html").matchAll(/rel="modulepreload" href="\/([^"]+)"/gu)];
    expect(ahead.length).toBeGreaterThan(0);
    for (const [, path = ""] of ahead) {
      expect(listIn(own).files[path]).toBeDefined();
    }
  });
});

describe("a build is stopped by", () => {
  it.each<[what: string, says: RegExp, wrong: (root: string) => void]>([
    [
      "a fault of the pages, and all of them are named",
      /pages\/film\.json .*\/titel[^]*pages\/films\.json .*films\.nothing/u,
      (root) => {
        change(root, "web/pages/film.json", '"items": ["/title"]', '"items": ["/titel"]');
        change(root, "web/pages/films.json", "films.empty", "films.nothing");
      },
    ],
    [
      "a package of somebody else",
      /client\.gen\.ts imports the package "left"/u,
      (root) => {
        packageIn(root, "left", { LICENSE: "free" });
        change(
          root,
          "web/api/client.gen.ts",
          'WIRE_VERSION = "1.0";',
          'WIRE_VERSION = "1.0";\nimport { word } from "left"; console.log(word);',
        );
      },
    ],
    [
      "an address outside",
      /imports "https:\/\/example\.com\/a\.js"/u,
      (root) => {
        change(root, "web/api/client.gen.ts", "// A", 'import "https://example.com/a.js";\n// A');
      },
    ],
    [
      "a package of ours without a licence",
      /"@cplieger\/bare" has no licence file/u,
      (root) => {
        packageIn(root, "@cplieger/bare", { "license.js": "" });
        change(
          root,
          "web/api/client.gen.ts",
          'WIRE_VERSION = "1.0";',
          'WIRE_VERSION = "1.0";\nimport { word } from "@cplieger/bare"; console.log(word);',
        );
      },
    ],
    [
      "a call the client does not have",
      /filmsGetEndpoint/u,
      (root) => {
        change(root, "web/api/client.gen.ts", "filmsGetEndpoint", "filmsGotEndpoint");
      },
    ],
    [
      "an address the server answers itself",
      /pages\/films\.json \/at: the server answers \/api itself/u,
      (root) => {
        change(root, "web/pages/films.json", '"/films"', '"/api/films"');
      },
    ],
    [
      "a logo that is no picture",
      /\/logo: .*logo\.svg is no SVG/u,
      (root) => {
        write(root, "web/logo.svg", "none");
      },
    ],
    [
      "an icon of another size",
      /any-192\.png: is no PNG of 192/u,
      (root) => {
        write(root, "web/icons/any-192.png", png(32));
      },
    ],
    [
      "seeds that ui refuses",
      /seeds\.css:2: --cp-accent-h: red/u,
      (root) => {
        change(root, "web/seeds.css", "29", "red");
      },
    ],
    [
      "seeds that fetch something",
      /seeds\.css: only the colour seeds belong there/u,
      (root) => {
        change(root, "web/seeds.css", ":root", '@import "x.css";\n:root');
      },
    ],
    [
      "a look of the app's own beside the seeds",
      /seeds\.css: only the colour seeds belong there/u,
      (root) => {
        change(root, "web/seeds.css", ":root", ".cp-button { color: red }\n:root");
      },
    ],
    [
      "a logo that nobody watches",
      /\/logo: \.\.\/logo\.svg is outside of the web folder/u,
      (root) => {
        change(root, "web/app.json", '"logo.svg"', '"../logo.svg"');
      },
    ],
    [
      "a page of ui in the menu",
      /\/menu\/0: "settings" stands at the end of the header by itself/u,
      (root) => {
        change(
          root,
          "web/app.json",
          '"menu": [',
          '"menu": [{ "page": "settings", "icon": "settings" }, ',
        );
      },
    ],
    [
      "a package with a notice and no licence",
      /"@cplieger\/bare" has no licence file/u,
      (root) => {
        packageIn(root, "@cplieger/bare", { NOTICE: "bare" });
        change(
          root,
          "web/api/client.gen.ts",
          'WIRE_VERSION = "1.0";',
          'WIRE_VERSION = "1.0";\nimport { word } from "@cplieger/bare"; console.log(word);',
        );
      },
    ],
    [
      "a folder with somebody's pictures in it",
      /dist is emptied by each build, and it holds holiday/u,
      (root) => {
        write(root, "dist/holiday/sea.jpg", "");
      },
    ],
    [
      "a folder with somebody's program in it",
      /dist is emptied by each build, and it holds web\.go/u,
      (root) => {
        write(root, "dist/web.go", "package dist");
      },
    ],
    [
      "a home that is not installed",
      /@cplieger\/moon\/page/u,
      (root) => {
        change(root, "web/app.json", '"menu": [', '"home": "@cplieger/moon/page", "menu": [');
      },
    ],
    [
      "a home that cannot be started",
      /start/u,
      (root) => {
        withHome(root, `"@cplieger/moon/page.js"`, { "page.js": "export const begin = 1;" });
      },
    ],
    [
      "a home that shares a stylesheet with the pages",
      /\/home: @cplieger\/moon\/page\.js needs one stylesheet of its own, and has 2/u,
      (root) => {
        withHome(root, `"@cplieger/moon/page.js"`, {
          "page.js": `import "@cplieger/ui/css/system"; import "./page.css"; export const start = () => {};`,
        });
      },
    ],
    [
      "a home without a stylesheet",
      /\/home: @cplieger\/moon\/page\.js needs one stylesheet of its own, and has 0/u,
      (root) => {
        withHome(root, `"@cplieger/moon/page.js"`, { "page.js": "export const start = () => {};" });
      },
    ],
    [
      "a home whose font is not there",
      /\/home\/ahead: the home has no file with the name Sun\.woff2/u,
      (root) => {
        withHome(root, `{ "module": "@cplieger/moon/page.js", "ahead": ["Sun.woff2"] }`);
      },
    ],
    [
      "a home that asks for a font of the pages",
      /\/home\/ahead: the home has no file with the name atkinson-hyperlegible-next-latin\.woff2/u,
      (root) => {
        withHome(
          root,
          `{ "module": "@cplieger/moon/page.js", "ahead": ["atkinson-hyperlegible-next-latin.woff2"] }`,
        );
      },
    ],
    [
      "a home with two fonts of one name",
      /\/home\/ahead: the home has 2 files with the name Moon-Regular\.woff2/u,
      (root) => {
        withHome(root, `{ "module": "@cplieger/moon/page.js", "ahead": ["Moon-Regular.woff2"] }`, {
          "old/Moon-Regular.woff2": "old moon",
          "page.css": `@font-face { font-family: A; src: url("./fonts/Moon-Regular.woff2"); } @font-face { font-family: B; src: url("./old/Moon-Regular.woff2"); }`,
        });
      },
    ],
  ])("%s", async (_what, says, wrong) => {
    const root = reel();
    write(root, "dist/bundle.json", "the last build");
    wrong(root);
    await expect(built(root)).rejects.toThrow(says);
    expect(read(root, "dist/bundle.json")).toBe("the last build");
  });

  it("a folder that holds the app", async () => {
    const root = reel();
    await expect(built(root, { build: { outDir: "." } })).rejects.toThrow(/emptied by each build/u);
    expect(existsSync(join(root, "web", "app.json"))).toBe(true);
  });
});

it("writes to a folder that is named from the top, and touches no other", async () => {
  const root = reel();
  write(root, "dist/assets/mine.js", "mine");
  const outDir = join(reel(), "out");
  await built(root, { build: { outDir } });
  expect(listIn(outDir).files["index.html"]).toBeDefined();
  expect(read(root, "dist/assets/mine.js")).toBe("mine");
});

describe("while one works on it", () => {
  let server: ViteDevServer;
  let root: string;
  let origin: string;
  beforeAll(async () => {
    root = reel();
    server = await createServer({
      ...configOf(root),
      plugins: [pages({ web: "web/" })],
      server: { host: "127.0.0.1", port: 0, watch: { usePolling: true, interval: 20 } },
    });
    await server.listen();
    origin = server.resolvedUrls?.local[0]?.replace(/\/$/u, "") ?? "";
  });
  afterAll(async () => {
    await server.close();
  });
  const get = (path: string, accept = "*/*"): Promise<Response> =>
    fetch(`${origin}${path}`, { headers: { accept } });

  it("answers every page with the shell, and what the shell names", async () => {
    const shell = await (await get("/films/7", "text/html")).text();
    expect(shell).toContain('<div id="app">');
    const sources = [...shell.matchAll(/src="([^"]+)"/gu)].map(([, src = ""]) => src);
    expect(sources).toHaveLength(4);
    for (const src of sources) {
      const answer = await get(src);
      expect([src, answer.status]).toEqual([src, 200]);
      expect(answer.headers.get("content-type")).toContain("javascript");
    }
    const links = [...shell.matchAll(/<link [^>]*href="([^"]+)"/gu)].map(([, href = ""]) => href);
    expect(links).toHaveLength(2);
    for (const href of links) {
      const answer = await get(href);
      expect([href, answer.status]).toEqual([href, 200]);
      expect(answer.headers.get("content-type")).toMatch(/svg|manifest/u);
    }
  });

  it("answers / with the home once the app has one", async () => {
    const send = vi.spyOn(server.environments.client.hot, "send");
    const before = read(root, "web/app.json");
    withHome(root, `"@cplieger/moon/page.js"`);
    await vi.waitFor(() => {
      expect(send).toHaveBeenLastCalledWith({ type: "full-reload" });
    }, 5000);
    const shell = await (await get("/?from=mail", "text/html")).text();
    expect(shell).toContain('src="/@id/virtual:cplieger-pages-home"');
    expect(shell).not.toContain('class="cp"');
    const script = await get("/@id/virtual:cplieger-pages-home");
    expect(await script.text()).toContain("moon/page.js");
    expect(await (await get("/films", "text/html")).text()).toContain(
      'src="/@id/virtual:cplieger-pages"',
    );
    // Vite's watcher drops a second change of a file within 50 ms.
    await new Promise((over) => setTimeout(over, 100));
    write(root, "web/app.json", before);
    await vi.waitFor(async () => {
      expect(await (await get("/", "text/html")).text()).toContain('class="cp"');
    }, 5000);
  });

  it("shows the newest state, however long an older one took", async () => {
    const send = vi.spyOn(server.environments.client.hot, "send");
    const right = '"title": { "words": "films.title" }';
    write(root, "web/seeds.css", ":root { --cp-accent-h: 30; }\n");
    change(root, "web/pages/films.json", right, right.replace('title" }', 'titel" }'));
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: "error" }));
    }, 5000);
    await new Promise((over) => setTimeout(over, 1000));
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ type: "error" }));
    change(root, "web/pages/films.json", right.replace('title" }', 'titel" }'), right);
    await vi.waitFor(() => {
      expect(send).toHaveBeenLastCalledWith({ type: "full-reload" });
    }, 5000);
  });

  it("shows a fault, and loads the page anew once it is repaired", async () => {
    const send = vi.spyOn(server.environments.client.hot, "send");
    const wrong = '"title": { "words": "films.titel" }';
    const right = '"title": { "words": "films.title" }';
    change(root, "web/pages/films.json", right, wrong);
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledWith({
        type: "error",
        err: { message: expect.stringContaining("pages/films.json /title"), stack: "" },
      });
    }, 5000);
    expect((await get("/@id/virtual:cplieger-pages")).status).toBe(500);
    // Vite's watcher drops a second change of a file within 50 ms.
    await new Promise((over) => setTimeout(over, 100));
    change(root, "web/pages/films.json", wrong, right);
    await vi.waitFor(() => {
      expect(send).toHaveBeenLastCalledWith({ type: "full-reload" });
    }, 5000);
    expect((await get("/@id/virtual:cplieger-pages")).status).toBe(200);
  });
});
