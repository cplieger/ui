/**
 * setup.ts: builds what the scenes are played on, once before all of them:
 * the trial program, unless SSE_FIXTURE names one, the page code of its two
 * apps, and their pages. A page that does not fit its app does not compile.
 * @module
 */

import { execFile } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

import { build } from "esbuild";

const run = promisify(execFile);
const ROOT = resolve(import.meta.dirname, "../..");
const TRIAL = join(ROOT, "pages/trial");
const WEB = join(TRIAL, "web");
const OUT = join(ROOT, "node_modules/.cache/scenes");

/** The page's html file with what an app's build writes into it. */
async function shell(to: string): Promise<void> {
  const html = await readFile(join(ROOT, "pages/index.html"), "utf8");
  const size = "width=device-width, initial-scale=1, viewport-fit=cover";
  const more = `<meta name="viewport" content="${size}">\n    <link rel="manifest" href="/app.webmanifest">`;
  await writeFile(to, html.replace("<title>", `${more}\n    <title>`));
}
/** What a browser needs to install the app, as an app's build writes it. */
const MANIFEST = {
  id: "/",
  name: "Trial library",
  start_url: "/",
  scope: "/",
  display: "standalone",
  launch_handler: { client_mode: "focus-existing" },
  icons: [{ src: "/app-icon.svg", sizes: "any", type: "image/svg+xml" }],
  shortcuts: [{ name: "Acrobats", url: "/titles/12/about" }],
};
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8H0z"/></svg>`;

async function page(name: string, entry: string): Promise<void> {
  const to = join(OUT, name);
  await build({
    entryPoints: [
      { in: join(WEB, entry), out: "app" },
      { in: join(WEB, "app.css"), out: "app" },
    ],
    loader: { ".svg": "file", ".woff2": "file" },
    assetNames: "assets/[name]-[hash]",
    publicPath: "/",
    outdir: to,
    bundle: true,
    splitting: true,
    minify: true,
    format: "esm",
    target: ["chrome150", "firefox153", "safari27.3"],
    chunkNames: "assets/[name]-[hash]",
    logLevel: "warning",
  });
  await build({
    entryPoints: [join(ROOT, "pages/src/worker.ts")],
    outfile: join(to, "messages-worker.js"),
    bundle: true,
    minify: true,
    format: "esm",
    target: ["chrome150", "firefox153", "safari27.3"],
    logLevel: "warning",
  });
  await Promise.all([
    shell(join(to, "index.html")),
    writeFile(join(to, "app.webmanifest"), JSON.stringify(MANIFEST)),
    writeFile(join(to, "app-icon.svg"), ICON),
    cp(join(ROOT, "gallery/media/sample.webm"), join(to, "media/sample.webm")),
  ]);
}

/** The page reads one-time codes and solves the puzzle of the sign-in by
 *  itself. Its examples are those of the access module the trial app uses. */
async function sameExamples(): Promise<void> {
  const access = "github.com/cplieger/access";
  // It downloads the module when only the built program is there.
  const { stdout } = await run("go", ["mod", "download", "-json", access], { cwd: TRIAL });
  const { Dir: dir } = JSON.parse(stdout) as { readonly Dir: string };
  for (const [ours, theirs] of [
    ["one-time", "onetime"],
    ["puzzle", "puzzle"],
  ] as const) {
    const [mine, now] = await Promise.all(
      [
        join(ROOT, `pages/src/testdata/${ours}.json`),
        join(dir, theirs, "testdata/examples.json"),
      ].map(async (file) => JSON.stringify(JSON.parse(await readFile(file, "utf8")))),
    );
    if (mine !== now) {
      throw new Error(
        `pages/src/testdata/${ours}.json: ${access}/${theirs} has other examples now`,
      );
    }
  }
}

export default async function setup(): Promise<void> {
  await sameExamples();
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  let program = process.env["SSE_FIXTURE"];
  if (program === undefined) {
    program = join(OUT, "trial");
    await run("go", ["build", "-o", program, "."], { cwd: TRIAL });
  }
  const description = join(OUT, "openapi.json");
  // Their page code tells what the comments of their Go sources say.
  await run(program, ["own", "-page", join(WEB, "own/api.gen.ts")], { cwd: TRIAL });
  await run(program, ["whole", "-code", join(WEB, "whole/api.gen.ts"), "-describe", description], {
    cwd: TRIAL,
  });
  await run(join(ROOT, "node_modules/.bin/tsc"), ["-p", join(WEB, "tsconfig.json")]).catch(
    (e: unknown) => {
      throw new Error(`The trial's pages do not fit it:\n${(e as { stdout: string }).stdout}`);
    },
  );
  await Promise.all([
    page("own", "own/main.ts"),
    page("whole", "whole/main.ts"),
    page("first", "whole/first.ts"),
    page("beside", "whole/beside.ts"),
  ]);
  process.env["SSE_FIXTURE"] = program;
  process.env["SCENE_PAGES"] = OUT;
}
