import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { gzipSync } from "node:zlib";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { download, LIMITS, pinned, restyle, syncIcons, unpack } from "./test-helpers/lucide.js";

/** One ustar entry of `type`: its header, and `body` padded to 512. */
function entry(name: string, body: string, type = "0", prefix = ""): Buffer {
  const bytes = Buffer.from(body);
  const header = Buffer.alloc(512);
  header.write(name, 0);
  header.write(`${bytes.length.toString(8).padStart(11, "0")}\0`, 124);
  header.write(type, 156);
  header.write("ustar\u000000", 257, "latin1");
  header.write(prefix, 345);
  return Buffer.concat([header, bytes, Buffer.alloc((512 - (bytes.length % 512)) % 512)]);
}

const tarball = (...entries: Buffer[]): Buffer =>
  gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]));
const sri = (bytes: Uint8Array): string =>
  `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
const drawing = (shapes: string): string =>
  `<!-- @license lucide-static v1.0.0 - ISC -->\n<svg class="lucide" viewBox="0 0 24 24" stroke-width="2">\n  ${shapes}\n</svg>\n`;

const RELEASE = tarball(
  entry("package/LICENSE", "ISC License"),
  entry("package/icons/folder.svg", "<svg>folder</svg>"),
  entry("package/icons/zap.svg", "<svg>zap</svg>"),
  entry("package/font/folder.svg", "<svg>font</svg>"),
  entry("package/icons/folder.json", "{}"),
);
const LUCIDE = pathToFileURL(join(import.meta.dirname, "test-helpers", "lucide.ts")).href;

/** `call(lucide, data)` in a worker ended after 10 s, so code that stops
 *  advancing fails the test instead of hanging it. */
function inWorker(call: string, data: unknown): Promise<unknown> {
  const worker = new Worker(
    `const { parentPort, workerData } = require("node:worker_threads");
     import(${JSON.stringify(LUCIDE)})
       .then((lucide) => (${call})(lucide, workerData))
       .then((value) => parentPort.postMessage({ value }), (error) => parentPort.postMessage({ error: error.message }));`,
    { eval: true, workerData: data },
  );
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      worker.terminate().then(() => {
        reject(new Error("still running after 10 s"));
      }, reject);
    }, 10_000);
    worker.once("message", (message: { value?: unknown; error?: string }) => {
      clearTimeout(timer);
      worker.terminate().then(() => {
        if (message.error === undefined) {
          resolve(message.value);
        } else {
          reject(new Error(message.error));
        }
      }, reject);
    });
  });
}

describe("unpack", () => {
  it("keeps only the licence and the named drawings", async () => {
    const files = await inWorker(
      `async (l, d) => Object.fromEntries([...(await l.unpack(d.tgz, d.sri, ["folder", "missing"]))].map(([p, b]) => [p, Buffer.from(b).toString()]))`,
      { tgz: RELEASE, sri: sri(RELEASE) },
    );
    expect(files).toEqual({ LICENSE: "ISC License", "icons/folder.svg": "<svg>folder</svg>" });
  });

  it("joins a ustar prefix to the name", async () => {
    const split = tarball(entry("icons/folder.svg", "<svg/>", "0", "package"));
    expect([...(await unpack(split, sri(split), ["folder"])).keys()]).toEqual(["icons/folder.svg"]);
  });

  it("refuses a tarball whose sha512 is not the lockfile's", async () => {
    const tampered = Buffer.from(RELEASE);
    tampered[tampered.length - 9] = (tampered[tampered.length - 9] ?? 0) ^ 1;
    await expect(unpack(tampered, sri(RELEASE), ["folder"])).rejects.toThrow(/not the lockfile's/);
    const other = tarball(entry("package/LICENSE", "MIT"));
    await expect(unpack(RELEASE, sri(other), ["folder"])).rejects.toThrow(/not the lockfile's/);
  });

  it("refuses an integrity that is not one sha512 hash", async () => {
    const sha1 = `sha1-${createHash("sha1").update(RELEASE).digest("base64")}`;
    for (const integrity of [sha1, `${sri(RELEASE)} ${sha1}`, ""]) {
      await expect(unpack(RELEASE, integrity, ["folder"]), integrity).rejects.toThrow(
        /not one sha512/,
      );
    }
  });

  it("refuses a tarball cut short or a member with no octal size", async () => {
    const whole = entry("package/LICENSE", "ISC License");
    for (const cut of [whole.subarray(0, 520), whole]) {
      const short = gzipSync(cut);
      await expect(unpack(short, sri(short), [])).rejects.toThrow(/cut short/);
    }
    const sizeless = Buffer.from(whole);
    sizeless.write("9", 124);
    const bad = tarball(sizeless);
    await expect(unpack(bad, sri(bad), [])).rejects.toThrow(/no octal size/);
  });

  it("refuses a member that is not a plain ustar file in package/", async () => {
    const odd = [
      ...["\0", "1", "2", "5", "x", "g", "L", "K"].map((type) =>
        entry("package/icons/folder.svg", "", type),
      ),
      entry("package/icons/folder.svg", "<svg/>").fill(0x20, 257, 263),
    ];
    for (const member of odd) {
      const tgz = tarball(member);
      await expect(unpack(tgz, sri(tgz), ["folder"])).rejects.toThrow(/not a plain ustar file/);
    }
    const outside = tarball(entry("pkg/icons/folder.svg", "<svg/>"));
    await expect(unpack(outside, sri(outside), ["folder"])).rejects.toThrow(/outside package/);
  });

  it("refuses a kept name twice, a kept file over the limit and a tarball unpacking over it", async () => {
    const twice = tarball(entry("package/LICENSE", "a"), entry("package/LICENSE", "b"));
    await expect(unpack(twice, sri(twice), [])).rejects.toThrow(/LICENSE twice/);
    const limits = { ...LIMITS, file: 4, unpacked: 4096 };
    const big = tarball(entry("package/LICENSE", "12345"));
    await expect(unpack(big, sri(big), [], limits)).rejects.toThrow(/LICENSE is over 4 bytes/);
    const fits = tarball(entry("package/LICENSE", "1234"));
    expect((await unpack(fits, sri(fits), [], limits)).get("LICENSE")?.toString()).toBe("1234");
    const long = tarball(entry("package/font/a.woff", "x".repeat(4096)));
    await expect(unpack(long, sri(long), [], limits)).rejects.toThrow(/over 4096 bytes/);
  });
});

describe("restyle", () => {
  it("keeps only the shapes' geometry, under a fixed licence line", () => {
    expect(
      restyle(
        drawing('<circle cx="1" cy=".5" r="2" fill="currentColor" />\n  <path d="M1 1h2z" />'),
      ).split("\n"),
    ).toEqual([
      "<!-- @license lucide-static - ISC -->",
      "<!-- Restyled by @cplieger/ui: the same lines with its own stroke. -->",
      expect.stringMatching(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="24"/),
      '  <circle cx="1" cy=".5" r="2" fill="currentColor" />',
      '  <path d="M1 1h2z" />',
      "</svg>",
      "",
    ]);
  });

  it("refuses a drawing with anything that is not a shape's geometry", () => {
    for (const shapes of [
      '<path d="M1 1" onload="alert(1)" />',
      '<path d="M1 1" style="fill:red" />',
      '<path fill="url(#x)" d="M1 1" />',
      '<path d="M1&#x20;1" />',
      '<use href="https://example.com/a.svg#x" />',
      '<image xlink:href="data:x" />',
      "<script>alert(1)</script>",
      '<path d="M1 1"></path>',
      "<g>",
      "text",
      "<!-- unclosed",
    ]) {
      expect(() => restyle(drawing(shapes)), shapes).toThrow(/./);
    }
    expect(() => restyle(`<!DOCTYPE svg>${drawing("")}`)).toThrow(/does not draw/);
    expect(() => restyle(drawing("").replace("ISC", "MIT"))).toThrow(/licence line/);
    expect(() => restyle(drawing("").replace("</svg>", ""))).toThrow(/licence line/);
  });

  it("refuses a drawing over the size, shape or attribute limit", () => {
    const shapes = (n: number) => Array.from({ length: n }, () => '<path d="M1 1" />').join("");
    expect(() => restyle(drawing(shapes(LIMITS.shapes)))).not.toThrow();
    expect(() => restyle(drawing(shapes(LIMITS.shapes + 1)))).toThrow(/at most 256/);
    expect(() => restyle(drawing(" ".repeat(LIMITS.file)))).toThrow(/over 65536 characters/);
    const attributes = (n: number) => `<path${' d="M1 1"'.repeat(n)} />`;
    expect(() => restyle(drawing(attributes(LIMITS.attributes)))).not.toThrow();
    expect(() => restyle(drawing(attributes(LIMITS.attributes + 1)))).toThrow(/over 32 attributes/);
  });

  it("refuses an unclosed shape in time linear in its length", async () => {
    const body = drawing("<path ".repeat(10_000));
    await expect(inWorker("(l, d) => l.restyle(d)", body)).rejects.toThrow(/unreadable tag/);
  });
});

describe("download", () => {
  it("refuses a redirect", async () => {
    const server = createServer((req, res) => {
      res.writeHead(req.url === "/to" ? 200 : 302, { location: "/to" }).end("body");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const { port } = server.address() as AddressInfo;
      expect((await download(`http://127.0.0.1:${String(port)}/to`, fetch, 4)).toString()).toBe(
        "body",
      );
      await expect(download(`http://127.0.0.1:${String(port)}/`, fetch, 4)).rejects.toThrow();
    } finally {
      server.close();
    }
  });

  it("refuses a body over the limit and an answer that is not ok", async () => {
    const get =
      (body: string, status = 200) =>
      () =>
        Promise.resolve(new Response(body, { status }));
    expect((await download("u", get("1234"), 4)).toString()).toBe("1234");
    await expect(download("u", get("12345"), 4)).rejects.toThrow(/u is over 4 bytes/);
    await expect(download("u", get("", 404), 4)).rejects.toThrow(/u answered 404/);
  });
});

describe("pinned", () => {
  const lock = (version: string) =>
    JSON.stringify({
      packages: { "node_modules/lucide-static": { version, integrity: "sha512-x" } },
    });

  it("reads an exact SemVer 2.0 version", () => {
    for (const version of ["1.88.0", "1.0.0-rc-1.2", "1.0.0-0.3.7", "1.0.0+build-5.x"]) {
      expect(pinned(lock(version)), version).toEqual({ version, integrity: "sha512-x" });
    }
  });

  it("refuses any other version or a missing integrity", () => {
    for (const version of ["01.0.0", "1.0", "1.0.0-", "1.0.0-01", "^1.0.0", "1.0.0/../x"]) {
      expect(() => pinned(lock(version)), version).toThrow(/no exact lucide-static/);
    }
    expect(() => pinned("{}")).toThrow(/no exact lucide-static/);
  });
});

describe("syncIcons", () => {
  let root = "";
  const svg = () => join(root, "icons", "svg");
  const names = { lucide: ["folder", "zap"], own: ["mine"] };
  const release = (...entries: Buffer[]) => {
    const tgz = tarball(entry("package/LICENSE", "ISC License"), ...entries);
    return {
      tgz,
      lockfile: JSON.stringify({
        packages: { "node_modules/lucide-static": { version: "1.0.0", integrity: sri(tgz) } },
      }),
    };
  };
  const GOOD = release(
    entry("package/icons/folder.svg", drawing('<path d="M1 1" />')),
    entry("package/icons/zap.svg", drawing('<path d="M2 2" />')),
  );
  const urls: string[] = [];
  const sync = async ({ tgz, lockfile }: { tgz: Buffer; lockfile: string }) => {
    await writeFile(join(root, "package-lock.json"), lockfile);
    await syncIcons(root, names, (url) => {
      urls.push(url);
      return Promise.resolve(new Response(new Uint8Array(tgz)));
    });
  };
  const listing = async () =>
    Object.fromEntries(
      await Promise.all(
        (await readdir(svg())).map(async (f) => [f, await readFile(join(svg(), f), "utf8")]),
      ),
    );

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "ui-sync-"));
    await mkdir(svg(), { recursive: true });
    await writeFile(join(svg(), "mine.svg"), "own");
    await writeFile(join(svg(), "old.svg"), "stale");
    await writeFile(join(svg(), "zap.svg"), "changed");
    urls.length = 0;
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("writes the restyled drawings and the licence, keeps its own and deletes a stale one", async () => {
    await sync(GOOD);
    expect(urls).toEqual(["https://registry.npmjs.org/lucide-static/-/lucide-static-1.0.0.tgz"]);
    expect(await listing()).toEqual({
      "folder.svg": restyle(drawing('<path d="M1 1" />')),
      "mine.svg": "own",
      "zap.svg": restyle(drawing('<path d="M2 2" />')),
    });
    expect(await readFile(join(root, "icons", "LICENSE-lucide"), "utf8")).toBe("ISC License");
  });

  it("writes nothing when a drawing is unsafe or missing, or its own drawing is", async () => {
    const before = await listing();
    const unsafe = release(
      entry("package/icons/folder.svg", drawing('<path d="M1 1" />')),
      entry("package/icons/zap.svg", drawing('<path d="M2 2" onclick="x()" />')),
    );
    await expect(sync(unsafe)).rejects.toThrow(/zap\.svg: .*onclick/);
    await expect(sync(release(entry("package/icons/zap.svg", drawing(""))))).rejects.toThrow(
      /folder: not in the pinned lucide-static/,
    );
    await rm(join(svg(), "mine.svg"));
    delete before["mine.svg"];
    await expect(sync(GOOD)).rejects.toThrow(/mine\.svg: missing/);
    expect(await listing()).toEqual(before);
    await expect(readFile(join(root, "icons", "LICENSE-lucide"))).rejects.toThrow(/ENOENT/);
  });

  it("refuses a linked drawing, licence or folder, writing nothing through it", async () => {
    const outside = await mkdtemp(join(tmpdir(), "ui-outside-"));
    try {
      await writeFile(join(outside, "target"), "outside");
      await symlink(join(outside, "target"), join(svg(), "folder.svg"));
      await expect(sync(GOOD)).rejects.toThrow(/folder\.svg is not a regular file/);
      await rm(join(svg(), "folder.svg"));
      await symlink(join(outside, "target"), join(root, "icons", "LICENSE-lucide"));
      await expect(sync(GOOD)).rejects.toThrow(/LICENSE-lucide is not a regular file/);
      await rm(join(root, "icons", "LICENSE-lucide"));
      await rm(svg(), { recursive: true });
      await symlink(outside, svg());
      await expect(sync(GOOD)).rejects.toThrow(/svg is not a directory/);
      expect(await readdir(outside)).toEqual(["target"]);
      expect(await readFile(join(outside, "target"), "utf8")).toBe("outside");
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });
});

describe("the modules scripts/sync-icons.mjs loads", () => {
  it("import under plain Node, which strips types but resolves no .js to a .ts", () => {
    const urls = ["icons.ts", "test-helpers/lucide.ts"].map((file) =>
      pathToFileURL(`${import.meta.dirname}/${file}`),
    );
    const code = urls.map((url) => `await import(${JSON.stringify(url.href)});`).join("");
    expect(() =>
      execFileSync(process.execPath, ["--input-type=module", "-e", code], {
        stdio: "pipe",
        timeout: 30_000,
      }),
    ).not.toThrow();
  });
});
