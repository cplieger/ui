import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createGunzip } from "node:zlib";

/** The package's stroke on the 24-unit grid: 2.25 units is 1.7px at the 18px
 *  `ui` size, which a 1x screen still draws solid, where 2 thins to grey. */
export const STROKE = "2.25";

/** What one sync reads, in bytes, and the most shapes one drawing may have. */
interface Limits {
  readonly tarball: number;
  readonly unpacked: number;
  readonly file: number;
  readonly shapes: number;
  readonly attributes: number;
}

/** lucide-static 1.88.0 is an 8.2 MB tarball of 60 MB, its largest drawing
 *  1.1 KB with at most 20 shapes of 10 attributes: each limit is several times that. */
export const LIMITS: Limits = {
  tarball: 64 * 1024 * 1024,
  unpacked: 400 * 1024 * 1024,
  file: 64 * 1024,
  shapes: 256,
  attributes: 32,
};

const LICENCE = "<!-- @license lucide-static - ISC -->";
const LICENSED = /^<!-- @license lucide-static(?: v[0-9A-Za-z.+-]+)? - ISC -->$/;
const NUMBER = /^[-+\d.eE]+$/;
/** The only attributes a shape keeps, each with the values it may take. */
const GEOMETRY: Readonly<Record<string, RegExp>> = {
  d: /^[\d\s.,+\-eEMmLlHhVvCcSsQqTtAaZz]*$/,
  points: /^[\d\s.,+\-eE]*$/,
  fill: /^(?:none|currentColor)$/,
  ...Object.fromEntries(
    ["cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "width", "height"].map(
      (name) => [name, NUMBER],
    ),
  ),
};
const SHAPES = new Set(["path", "circle", "ellipse", "line", "polyline", "polygon", "rect"]);
const TAG = /<([a-z][A-Za-z]*)/y;
const ATTRIBUTE = /\s+([A-Za-z_:][-\w:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
const TAG_END = /\s*(\/?)>/y;
const SPACE = /\s*/y;

/** The attributes of the tag whose name ends at `at`, and the index past it. */
function tag(
  svg: string,
  at: number,
  limits: Limits,
): { attrs: [string, string][]; end: number; empty: boolean } {
  const attrs: [string, string][] = [];
  for (;;) {
    TAG_END.lastIndex = at;
    const end = TAG_END.exec(svg);
    if (end !== null) {
      return { attrs, end: TAG_END.lastIndex, empty: end[1] === "/" };
    }
    if (attrs.length === limits.attributes) {
      throw new Error(`a tag with over ${String(limits.attributes)} attributes`);
    }
    ATTRIBUTE.lastIndex = at;
    const attr = ATTRIBUTE.exec(svg);
    if (attr === null) {
      throw new Error(`an unreadable tag at character ${String(at)}`);
    }
    attrs.push([attr[1] ?? "", attr[2] ?? attr[3] ?? ""]);
    at = ATTRIBUTE.lastIndex;
  }
}

/**
 * A Lucide drawing in the package's style: its shapes with only their
 * geometry, its own stroke and one fixed root element, under Lucide's licence
 * line without the release version, so a bump changes only the files whose
 * lines moved. Throws on anything else in the drawing, or one over `limits`.
 */
export function restyle(lucide: string, limits: Limits = LIMITS): string {
  if (lucide.length > limits.file) {
    throw new Error(`the drawing is over ${String(limits.file)} characters`);
  }
  const shapes: string[] = [];
  let licensed = false;
  let open = false;
  let closed = false;
  for (let at = 0; ;) {
    SPACE.lastIndex = at;
    SPACE.exec(lucide);
    at = SPACE.lastIndex;
    if (at === lucide.length) {
      break;
    }
    if (lucide.startsWith("<!--", at)) {
      const end = lucide.indexOf("-->", at + 4) + 3;
      if (end === 2) {
        throw new Error("the drawing has an unclosed comment");
      }
      licensed ||= LICENSED.test(lucide.slice(at, end));
      at = end;
      continue;
    }
    if (open && !closed && lucide.startsWith("</svg>", at)) {
      closed = true;
      at += 6;
      continue;
    }
    TAG.lastIndex = at;
    const name = TAG.exec(lucide)?.[1];
    if (name === undefined || closed || (open ? !SHAPES.has(name) : name !== "svg")) {
      throw new Error(
        `the drawing has ${JSON.stringify(lucide.slice(at, at + 12))}, which the restyle does not draw`,
      );
    }
    const { attrs, end, empty } = tag(lucide, TAG.lastIndex, limits);
    at = end;
    if (!open) {
      open = !empty;
      continue;
    }
    if (!empty || shapes.length === limits.shapes) {
      throw new Error(
        `the drawing's <${name}> is not one of at most ${String(limits.shapes)} empty shapes`,
      );
    }
    const kept = attrs.map(([attr, value]) => {
      if (GEOMETRY[attr]?.test(value) !== true) {
        throw new Error(
          `the drawing's <${name}> has ${attr}="${value.slice(0, 40)}", which is not geometry`,
        );
      }
      return ` ${attr}="${value.replace(/\s+/g, " ")}"`;
    });
    shapes.push(`  <${name}${kept.join("")} />`);
  }
  if (!closed || !licensed) {
    throw new Error("the drawing is not one <svg> under Lucide's ISC licence line");
  }
  return [
    LICENCE,
    "<!-- Restyled by @cplieger/ui: the same lines with its own stroke. -->",
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round">`,
    ...shapes,
    "</svg>",
    "",
  ].join("\n");
}

/** A file of a lucide-static release by its path in the package, such as
 *  `icons/folder.svg`, or null when the release lacks it. */
export type Release = (path: string) => Promise<Buffer | null>;

/** The Lucide drawings the package ships, and its own. */
interface Names {
  readonly lucide: readonly string[];
  readonly own: readonly string[];
}

/** The regular file at `path`, or null when nothing is there. Throws on a
 *  link or anything else, which a sync could write through. */
async function regular(path: string): Promise<Buffer | null> {
  const refused = new Error(`${path} is not a regular file, so the sync writes nothing`);
  // One open that follows no link and never blocks on a pipe, then its own
  // stat and read, so nothing can swap the file between the check and the read.
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ).catch((error: unknown) => {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      return null;
    }
    throw code === "ELOOP" ? refused : error;
  });
  if (file === null) {
    return null;
  }
  try {
    if (!(await file.stat()).isFile()) {
      throw refused;
    }
    return await file.readFile();
  } finally {
    await file.close();
  }
}

/** Replaces `path` by a new file, never writing through a link at `path`. */
async function replace(path: string, bytes: Buffer): Promise<void> {
  const temp = join(dirname(path), ".sync-icons.tmp");
  await rm(temp, { force: true });
  try {
    await writeFile(temp, bytes, { flag: "wx" });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

/**
 * What keeps `dir`, and the LICENSE-lucide beside it, from being `release`'s
 * drawings of exactly `names.lucide` restyled. With `sync` it rewrites them to
 * match instead, unless anything else is wrong, which it reports and writes
 * nothing. Throws when `dir`, its parent or a file it would write is a link.
 */
export async function drift(
  dir: string,
  release: Release,
  names: Names,
  sync = false,
): Promise<string[]> {
  for (const path of [dirname(dir), dir]) {
    if (!(await lstat(path)).isDirectory()) {
      throw new Error(`${path} is not a directory, so the sync writes nothing`);
    }
  }
  const problems: string[] = [];
  const writes = new Map<string, Buffer>();
  for (const name of names.lucide) {
    const lucide = await release(`icons/${name}.svg`);
    if (lucide === null) {
      problems.push(`${name}: not in the pinned lucide-static`);
      continue;
    }
    let want: Buffer;
    try {
      want = Buffer.from(restyle(lucide.toString("utf8")));
    } catch (error) {
      problems.push(`${name}.svg: ${(error as Error).message}`);
      continue;
    }
    const path = join(dir, `${name}.svg`);
    const have = await regular(path);
    if (have?.equals(want) === true) {
      continue;
    }
    if (sync) {
      writes.set(path, want);
    } else {
      problems.push(
        `${name}.svg: ${have === null ? "missing" : "differs from the restyled pinned lucide-static"}`,
      );
    }
  }
  for (const name of names.own) {
    if ((await regular(join(dir, `${name}.svg`))) === null) {
      problems.push(`${name}.svg: missing`);
    }
  }
  const license = await release("LICENSE");
  const shippedLicense = join(dirname(dir), "LICENSE-lucide");
  const haveLicense = await regular(shippedLicense);
  if (license === null) {
    problems.push("LICENSE: not in the pinned lucide-static");
  } else if (haveLicense?.equals(license) !== true) {
    if (sync) {
      writes.set(shippedLicense, license);
    } else {
      problems.push("LICENSE-lucide: differs from the pinned lucide-static LICENSE");
    }
  }
  const shipped = new Set([...names.lucide, ...names.own]);
  const stale: string[] = [];
  for (const file of await readdir(dir)) {
    if (file.endsWith(".svg") && !shipped.has(file.slice(0, -4))) {
      if (sync) {
        stale.push(join(dir, file));
      } else {
        problems.push(`${file}: no name in iconNames or ownIconNames`);
      }
    }
  }
  if (problems.length === 0) {
    for (const [path, bytes] of writes) {
      await replace(path, bytes);
    }
    for (const path of stale) {
      await rm(path);
    }
  }
  return problems;
}

/** The NUL-terminated text field of `length` bytes at `start`. */
function field(header: Buffer, start: number, length: number): string {
  const bytes = header.subarray(start, start + length);
  const end = bytes.indexOf(0);
  return bytes.subarray(0, end === -1 ? bytes.length : end).toString("utf8");
}

/** The path in the package and the size of the file a ustar header names.
 *  Throws on any other header, such as a pax or GNU one, which could rename it. */
function member(header: Buffer): { path: string; size: number } {
  const prefix = field(header, 345, 155);
  const name = field(header, 0, 100);
  const path = prefix === "" ? name : `${prefix}/${name}`;
  const type = header.toString("latin1", 156, 157);
  if (header.toString("latin1", 257, 263) !== "ustar\0" || type !== "0") {
    throw new Error(`lucide-static: the tar member ${path} is not a plain ustar file`);
  }
  if (!path.startsWith("package/")) {
    throw new Error(`lucide-static: the tar member ${path} is outside package/`);
  }
  const size = field(header, 124, 12).trim();
  if (!/^[0-7]{1,11}$/.test(size)) {
    throw new Error(`lucide-static: the tar member ${path} has no octal size`);
  }
  return { path: path.slice("package/".length), size: Number.parseInt(size, 8) };
}

/**
 * The LICENSE and the `icons/<name>.svg` of each of `names` in an npm tarball,
 * keyed by their paths in the package. Throws before reading the tarball unless
 * its sha512 is the one the lockfile's `integrity` names, and on a tarball
 * over `limits`, a member that is not a plain file, or a name kept twice.
 */
export async function unpack(
  tgz: Uint8Array,
  integrity: string,
  names: readonly string[],
  limits: Limits = LIMITS,
): Promise<Map<string, Buffer>> {
  const want = /^sha512-([A-Za-z0-9+/]{86}==)$/.exec(integrity)?.[1];
  if (want === undefined) {
    throw new Error(`lucide-static: the lockfile's integrity is not one sha512 hash: ${integrity}`);
  }
  const got = createHash("sha512").update(tgz).digest("base64");
  if (got !== want) {
    throw new Error(`lucide-static: the tarball's sha512 is ${got}, not the lockfile's ${want}`);
  }
  const keep = new Set(["LICENSE", ...names.map((name) => `icons/${name}.svg`)]);
  const files = new Map<string, Buffer>();
  let body: { path: string; left: number; parts: Buffer[] } | null = null;
  let skip = 0;
  let pending = Buffer.alloc(0);
  let unpacked = 0;
  let ended = false;
  const gunzip = createGunzip();
  gunzip.end(tgz);
  for await (const chunk of gunzip as AsyncIterable<Buffer>) {
    unpacked += chunk.length;
    if (unpacked > limits.unpacked) {
      throw new Error(
        `lucide-static: the tarball unpacks to over ${String(limits.unpacked)} bytes`,
      );
    }
    pending = Buffer.concat([pending, chunk]);
    while (!ended) {
      if (body !== null) {
        const part = pending.subarray(0, body.left);
        body.parts.push(Buffer.from(part));
        body.left -= part.length;
        pending = pending.subarray(part.length);
        if (body.left > 0) {
          break;
        }
        files.set(body.path, Buffer.concat(body.parts));
        body = null;
      }
      if (skip > 0) {
        const gone = Math.min(skip, pending.length);
        skip -= gone;
        pending = pending.subarray(gone);
        if (skip > 0) {
          break;
        }
      }
      if (pending.length < 512) {
        break;
      }
      const header = pending.subarray(0, 512);
      pending = pending.subarray(512);
      if (header.every((b) => b === 0)) {
        ended = true;
        break;
      }
      const { path, size } = member(header);
      skip = (512 - (size % 512)) % 512;
      if (!keep.has(path)) {
        skip += size;
      } else if (files.has(path)) {
        throw new Error(`lucide-static: the tarball has ${path} twice`);
      } else if (size > limits.file) {
        throw new Error(`lucide-static: ${path} is over ${String(limits.file)} bytes`);
      } else {
        body = { path, left: size, parts: [] };
        if (size === 0) {
          files.set(path, Buffer.alloc(0));
          body = null;
        }
      }
    }
  }
  if (!ended) {
    throw new Error("lucide-static: the tarball is cut short");
  }
  return files;
}

/** A fetch of `url` with `init`, which a test fakes. */
type Get = (url: string, init: RequestInit) => Promise<Response>;

/** The body of `url`, refusing a redirect and a body over `max` bytes. */
export async function download(url: string, get: Get, max: number): Promise<Buffer> {
  const res = await get(url, { redirect: "error", signal: AbortSignal.timeout(120_000) });
  if (!res.ok || res.body === null) {
    throw new Error(`sync-icons: ${url} answered ${String(res.status)}`);
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (const reader = res.body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) {
      return Buffer.concat(chunks);
    }
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new Error(`sync-icons: ${url} is over ${String(max)} bytes`);
    }
    chunks.push(value);
  }
}

/** SemVer 2.0's own pattern, https://semver.org/#is-there-a-suggested-regular-expression-regex-to-check-a-semver-string */
const SEMVER =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*)?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;

/** The exact lucide-static version and integrity a package-lock.json pins. */
export function pinned(lockfile: string): { version: string; integrity: string } {
  const { version, integrity } =
    (
      JSON.parse(lockfile) as {
        packages?: Record<string, { version?: unknown; integrity?: unknown }>;
      }
    ).packages?.["node_modules/lucide-static"] ?? {};
  if (typeof version !== "string" || !SEMVER.test(version) || typeof integrity !== "string") {
    throw new Error(
      "sync-icons: package-lock.json pins no exact lucide-static version and integrity",
    );
  }
  return { version, integrity };
}

/**
 * Writes `root`'s icons/svg/ and icons/LICENSE-lucide from the lucide-static
 * release its package-lock.json pins, fetched from the npm registry with
 * `get`. Rejects, having written nothing, on anything the sync cannot do.
 */
export async function syncIcons(
  root: string,
  names: Names,
  get: Get,
  limits: Limits = LIMITS,
): Promise<void> {
  const { version, integrity } = pinned(await readFile(join(root, "package-lock.json"), "utf8"));
  const tgz = await download(
    `https://registry.npmjs.org/lucide-static/-/lucide-static-${version}.tgz`,
    get,
    limits.tarball,
  );
  const files = await unpack(tgz, integrity, names.lucide, limits);
  const problems = await drift(
    join(root, "icons", "svg"),
    (path) => Promise.resolve(files.get(path) ?? null),
    names,
    true,
  );
  if (problems.length > 0) {
    throw new Error(`sync-icons: wrote nothing, since\n${problems.join("\n")}`);
  }
}
