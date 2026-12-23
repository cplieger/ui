import { realpathSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";

import type { Connect, ViteDevServer } from "vite";
import { describe, expect, it } from "vitest";

import { fl6Server } from "./fl6-server.js";

const SSE = realpathSync(new URL("..", import.meta.resolve("@cplieger/sse/feed")));
/** The directory whose node_modules holds the package. */
const ROOT = SSE.slice(0, SSE.indexOf("/node_modules/"));

/** The worker script the fl6 app serves from a dev server rooted at `root`. */
async function workerScript(root: string): Promise<string> {
  let app: Connect.NextHandleFunction | undefined;
  const server = {
    config: { root },
    middlewares: {
      use: (_path: string, handle: Connect.NextHandleFunction) => {
        app = handle;
      },
    },
  } as unknown as ViteDevServer;
  const hook = fl6Server().configureServer;
  await (typeof hook === "function" ? hook : hook?.handler)?.call(undefined as never, server);
  let body = "";
  const res = {
    writeHead: () => res,
    end: (chunk: string) => {
      body = chunk;
    },
  } as unknown as ServerResponse;
  app?.({ url: "/worker.js", method: "GET", headers: {} } as IncomingMessage, res, () => undefined);
  return body;
}

describe("fl6Server", () => {
  it("lets the dev server serve the package's source wherever it sits", () => {
    const hook = fl6Server().config;
    const config = (typeof hook === "function" ? hook : hook?.handler)?.call(
      undefined as never,
      { root: `${ROOT}/.stryker-tmp/sandbox` },
      { command: "serve", mode: "test" },
    ) as { server?: { fs?: { allow?: string[] } } } | undefined;
    expect(config?.server?.fs?.allow).toEqual([`${ROOT}/.stryker-tmp/sandbox`, `${SSE}/`]);
  });

  it("imports the feed's worker from under the dev server's root", async () => {
    expect(await workerScript(ROOT)).toContain(
      `import "${SSE.slice(ROOT.length)}/feed/worker.ts";`,
    );
  });

  it("imports the feed's worker through /@fs/ when the package sits outside the root", async () => {
    // As in a mutation run's sandbox, whose node_modules links to the repo's.
    expect(await workerScript(`${ROOT}/.stryker-tmp/sandbox`)).toContain(
      `import "/@fs${SSE}/feed/worker.ts";`,
    );
  });
});
