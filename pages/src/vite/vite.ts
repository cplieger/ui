/**
 * vite.ts — the Vite plug-in that builds an app of described pages: it checks
 * them, writes the entry and the shell nobody writes, and leaves the tree
 * that `httpserver.SPA` serves.
 * @module
 */

import { extname, resolve } from "node:path";

import { type HotUpdateOptions, normalizePath, type Plugin, type ResolvedConfig } from "vite";

import { appOf, type App, type Places } from "./app.ts";
import { ENTRY, entryOf, HOME, homeEntryOf, ICONS, iconsOf } from "./entry.ts";
import { fontOf, loadedBy } from "./loaded.ts";
import { writeNotices } from "./notices.ts";
import { ownOnly, shippedIn } from "./packages.ts";
import { classicScripts, type Script, WORKER } from "./scripts.ts";
import { shellOf } from "./shell.ts";
import { clear, holdTypes, writeBundle } from "./tree.ts";

export interface PagesOptions {
  /** The folder of `app.json`, `pages/` and `words/`. Default `web`. */
  readonly web?: string;
  /** The API document. Default `openapi.json`. */
  readonly api?: string;
  /** The generated client. Default `api/client.gen.ts` in the web folder. */
  readonly client?: string;
}

/** The syntax the browsers of `docs/principles.md` read, which are those of
 *  webbundle's `Engines`. */
const TARGET = ["chrome150", "firefox153", "safari27.3"];

/** Of the files the plug-in makes, while one works on the app. */
const TYPES: Readonly<Record<string, string>> = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};

/** Builds the app in `web`. Paths are relative to Vite's root. */
export function pages(options: PagesOptions = {}): Plugin {
  const { web = "web", api = "openapi.json", client = `${web}/api/client.gen.ts` } = options;
  let config: ResolvedConfig;
  let places: Places;
  /** The app, or why there is none. */
  let app: App | Error = new Error("nothing was read yet");
  let scripts: readonly Script[] = [];
  let looks = 0;

  /** Reads the app anew. Whether no later look has begun meanwhile. */
  const look = async (): Promise<boolean> => {
    looks += 1;
    const nth = looks;
    const found = await appOf(places, (note) => {
      config.logger.warn(note);
    }).catch((err: unknown) => (err instanceof Error ? err : new Error(String(err))));
    if (nth !== looks) {
      return false;
    }
    app = found;
    return true;
  };
  const right = (): App => {
    if (app instanceof Error) {
      throw app;
    }
    return app;
  };
  const worker = (): string =>
    scripts.flatMap(({ name, path }) => (name === WORKER ? [`/${path}`] : [])).join("");
  /** The addresses of those that a shell loads. */
  const inHead = (isHome: boolean): readonly string[] =>
    scripts.flatMap(({ inHead: at, path }) =>
      at === "all" || (at === "pages" && !isHome) ? [`/${path}`] : [],
    );
  /** Those the app needs. */
  const own = (): readonly Script[] =>
    scripts.filter(({ name }) => name !== WORKER || right().plan.lists !== undefined);
  const isRead = (file: string): boolean =>
    file.startsWith(`${places.web}/`) || file === places.api || file === places.client;

  return {
    name: "cplieger-pages",
    enforce: "post",

    config: () => ({
      // The addresses are the plug-in's to answer, and the server's later.
      appType: "custom",
      base: "/",
      publicDir: false,
      // All that is imported is TypeScript of our own, so nothing is packed ahead.
      optimizeDeps: { noDiscovery: true },
      build: {
        target: TARGET,
        // Without the phone by its own name, `-webkit-text-size-adjust` goes.
        cssTarget: [...TARGET, "ios27.3"],
        assetsDir: "assets",
        // The server's content policy lets no font come from a data address.
        assetsInlineLimit: 0,
        // Vite would take the folder's .gitignore too. `clear` leaves it.
        emptyOutDir: false,
        manifest: false,
        modulePreload: { polyfill: false },
        // The server answers every file of the tree, so a map would publish the sources.
        sourcemap: false,
        rolldownOptions: { input: { app: ENTRY } },
      },
    }),

    configResolved(resolved) {
      config = resolved;
      const at = (path: string): string => normalizePath(resolve(config.root, path));
      places = { root: config.root, web: at(web), api: at(api), client: at(client) };
    },

    async buildStart() {
      if (config.command === "build") {
        await look();
        if (app instanceof Error) {
          // The lines say it all, and where the plug-in was says nothing.
          this.error({ message: app.message, stack: "" });
        }
        scripts = await classicScripts(config);
        if (app.home !== undefined) {
          this.emitFile({ type: "chunk", id: HOME, name: "home" });
        }
      }
    },

    resolveId: (id) => ([ENTRY, HOME, ICONS].includes(id) ? id : undefined),
    load(id) {
      switch (id) {
        case ENTRY:
          return entryOf(right(), places, worker());
        case HOME:
          return homeEntryOf(right(), places, worker());
        case ICONS:
          return iconsOf(right().plan);
        default:
          return undefined;
      }
    },

    generateBundle: {
      order: "post",
      handler(_options, bundle, isWrite) {
        const { plan, brand, home } = right();
        const shipped = [
          ...shippedIn(bundle, config.root),
          ...own().flatMap(({ files }) => files),
          ...brand.files.map(({ from }) => from),
        ];
        const wantedBy = (id: string): string | undefined => this.getModuleInfo(id)?.importers[0];
        ownOnly([...this.getModuleIds(), ...shipped], bundle, wantedBy, config.root);

        const start = home && loadedBy(HOME, `app.json /home: ${home.module}`, bundle);
        const pages = loadedBy(ENTRY, "the described pages", bundle);
        const named = { title: plan.name, brand };
        const files = [
          ...brand.files,
          ...own(),
          writeNotices(shipped, places.web),
          {
            path: "index.html",
            body: shellOf({
              ...named,
              ...pages,
              scripts: inHead(false),
            }),
          },
          ...(home === undefined || start === undefined
            ? []
            : [
                {
                  path: "home.html",
                  body: shellOf({
                    ...named,
                    ...start,
                    scripts: inHead(true),
                    home: {
                      ...(home.theme !== undefined && { theme: home.theme }),
                      fonts: home.ahead.map((name) => fontOf(name, start, bundle)),
                      ...(plan.accounts !== undefined && { door: pages.style }),
                    },
                  }),
                },
              ]),
        ];
        for (const { path, body } of files) {
          this.emitFile({ type: "asset", fileName: path, source: body });
        }
        holdTypes([...Object.keys(bundle), ...files.map(({ path }) => path)]);
        if (isWrite) {
          clear(resolve(config.root, config.build.outDir));
        }
      },
    },

    writeBundle: {
      order: "post",
      handler(_options, bundle) {
        const { addresses } = right();
        writeBundle(resolve(config.root, config.build.outDir), bundle, own(), addresses);
      },
    },

    async configureServer(server) {
      await look();
      scripts = await classicScripts(config);
      server.watcher.add([places.api, places.client]);
      server.middlewares.use((req, res, next) => {
        const made = [...scripts, ...(app instanceof Error ? [] : app.brand.files)];
        const file = made.find(({ path }) => req.url === `/${path}`);
        if (file === undefined) {
          next();
          return;
        }
        res.setHeader("Content-Type", TYPES[extname(file.path)] ?? "text/javascript");
        res.end(file.body);
      });
      // Behind Vite's own files and the app's proxy, every page is a shell.
      return () => {
        server.middlewares.use((req, res, next) => {
          if (req.headers.accept?.includes("text/html") !== true) {
            next();
            return;
          }
          const home = app instanceof Error ? undefined : app.home;
          const isHome = home !== undefined && req.originalUrl?.split("?")[0] === "/";
          const shell = shellOf({
            ...(app instanceof Error ? { title: web } : { title: app.plan.name, brand: app.brand }),
            scripts: inHead(isHome),
            entry: `/@id/${isHome ? HOME : ENTRY}`,
            imports: [],
            ...(isHome && {
              home: { ...(home.theme !== undefined && { theme: home.theme }), fonts: [] },
            }),
          });
          server.transformIndexHtml(req.originalUrl ?? "/", shell).then((html) => {
            res.setHeader("Content-Type", "text/html").end(html);
          }, next);
        });
      };
    },

    async hotUpdate({ file }: HotUpdateOptions) {
      if (this.environment.name !== "client" || !isRead(file)) {
        return undefined;
      }
      if (!(await look())) {
        return [];
      }
      const { moduleGraph } = this.environment;
      for (const id of [ENTRY, HOME, ICONS]) {
        const module = moduleGraph.getModuleById(id);
        if (module !== undefined) {
          moduleGraph.invalidateModule(module);
        }
      }
      if (app instanceof Error) {
        config.logger.error(app.message);
        this.environment.hot.send({ type: "error", err: { message: app.message, stack: "" } });
        return [];
      }
      this.environment.hot.send({ type: "full-reload" });
      return [];
    },
  };
}
