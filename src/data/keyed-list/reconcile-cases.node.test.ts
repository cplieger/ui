import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

const CASES = join(import.meta.dirname, "reconcile-cases.json");
const REPO = "cplieger/reactive";
const API = `https://api.github.com/repos/${REPO}`;
const UPSTREAM = "test/reconcile-cases.json";
const SYNC = process.env["npm_lifecycle_event"] === "cases:sync";
const SHA = /^[0-9a-f]{40}$/;
const BRACE = Buffer.from("{");

/** The copy's opening brace and first property, which names the tag and the git blob it was synced from. */
const HEADER =
  /^\{\n {2}"\/\/": "Synced from cplieger\/reactive\/test\/reconcile-cases\.json at (v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?), blob ([0-9a-f]{40})\. Change it there\.",/;

/** `body`, reactive's file at `tag`, with the header property put right after its opening brace. */
function withHeader(tag: string, blob: string, body: Buffer): Buffer {
  const property = `\n  "//": "Synced from ${REPO}/${UPSTREAM} at ${tag}, blob ${blob}. Change it there.",`;
  return Buffer.concat([BRACE, Buffer.from(property), body.subarray(1)]);
}

function blobSha(bytes: Buffer): string {
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

/** The tag and blob the header names, and reactive's file as the copy holds it. */
function split(bytes: Buffer): { tag: string; blob: string; body: Buffer } {
  // latin1 maps each byte to one character, so the ASCII header's length is its byte count.
  const m = HEADER.exec(bytes.toString("latin1"));
  if (m?.[1] === undefined || m[2] === undefined) {
    throw new TypeError("reconcile-cases.json: its first property is not the sync header");
  }
  return { tag: m[1], blob: m[2], body: Buffer.concat([BRACE, bytes.subarray(m[0].length)]) };
}

/** What keeps `bytes` from being reactive's file at the blob its header names. */
function drift(bytes: Buffer): string[] {
  let parts: ReturnType<typeof split>;
  try {
    parts = split(bytes);
  } catch (e) {
    return [e instanceof Error ? e.message : String(e)];
  }
  return blobSha(parts.body) === parts.blob
    ? []
    : [`reconcile-cases.json: differs from ${REPO} ${parts.tag}`];
}

async function json(url: string): Promise<Record<string, unknown>> {
  const res = await fetch(url, { headers: { accept: "application/vnd.github+json" } });
  if (!res.ok) {
    throw new Error(`${url}: ${String(res.status)} ${res.statusText}`);
  }
  const body: unknown = await res.json();
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new TypeError(`${url}: not an object`);
  }
  return body as Record<string, unknown>;
}

/** The type and sha of the git object `body["object"]` names. */
function target(url: string, body: Record<string, unknown>): { type: unknown; sha: string } {
  const object = body["object"];
  const { type, sha } = (typeof object === "object" && object !== null ? object : {}) as Record<
    string,
    unknown
  >;
  if (typeof sha !== "string" || !SHA.test(sha)) {
    throw new TypeError(`${url}: names no object`);
  }
  return { type, sha };
}

/** The commit reactive's tag `tag` names, through any annotated tags; a branch is refused. */
async function commitOf(tag: string): Promise<string> {
  const url = `${API}/git/ref/tags/${tag}`;
  const ref = await json(url);
  let at = target(url, ref);
  const seen = new Set<string>();
  while (at.type === "tag") {
    if (seen.has(at.sha)) {
      throw new TypeError(`${url}: its annotated tags form a loop`);
    }
    seen.add(at.sha);
    const next = `${API}/git/tags/${at.sha}`;
    at = target(next, await json(next));
  }
  if (at.type !== "commit") {
    throw new TypeError(`${url}: does not name a commit`);
  }
  return at.sha;
}

/** Rewrites the copy at `path` to reactive's file at the tag its header names. */
async function sync(path: string): Promise<void> {
  const start = await readFile(path);
  const { tag } = split(start);
  const url = `${API}/contents/${UPSTREAM}?ref=${await commitOf(tag)}`;
  const file = await json(url);
  const sha = file["sha"];
  if (file["encoding"] !== "base64" || typeof file["content"] !== "string") {
    throw new TypeError(`${url}: not a base64 file`);
  }
  const bytes = Buffer.from(file["content"], "base64");
  if (typeof sha !== "string" || !SHA.test(sha) || blobSha(bytes) !== sha) {
    throw new TypeError(`${url}: the content is not the blob it names`);
  }
  if (!bytes.subarray(0, 1).equals(BRACE)) {
    throw new TypeError(`${url}: does not open with "{"`);
  }
  // A failed write leaves the copy, and the tag it names, as they were.
  const temp = `${path}.${randomUUID()}.tmp`;
  const lock = `${path}.lock`;
  let locked = false;
  try {
    await writeFile(temp, withHeader(tag, sha, bytes), { flag: "wx" });
    // One sync at a time compares and renames, so a slower one never replaces a newer pin.
    await writeFile(lock, "", { flag: "wx" }).catch((e: unknown) => {
      throw new Error(`${lock}: another sync is writing the copy`, { cause: e });
    });
    locked = true;
    if (!(await readFile(path)).equals(start)) {
      throw new Error(`${path}: changed while it synced; run cases:sync again`);
    }
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
    if (locked) {
      await rm(lock, { force: true });
    }
  }
}

const temps: string[] = [];

/** A copy of the cases in a temporary folder, its header naming `tag`. */
async function copyAt(tag: string): Promise<{ path: string; body: Buffer }> {
  const { body } = split(await readFile(CASES));
  const dir = await mkdtemp(join(tmpdir(), "reconcile-cases-"));
  temps.push(dir);
  const path = join(dir, "reconcile-cases.json");
  await writeFile(path, withHeader(tag, blobSha(body), body));
  return { path, body };
}

/** Answers GitHub API GETs from `routes`, by path and query, and 404 otherwise, each
 *  once `wait` settles. Resolves at the first request. */
function serve(
  routes: Record<string, unknown>,
  wait: Promise<unknown> = Promise.resolve(),
): Promise<unknown> {
  const { promise: asked, resolve: ask } = Promise.withResolvers<unknown>();
  vi.stubGlobal("fetch", async (input: string) => {
    ask(undefined);
    await wait;
    const url = new URL(input);
    const key = `${url.pathname.slice(`/repos/${REPO}`.length)}${url.search}`;
    return Object.hasOwn(routes, key)
      ? Response.json(routes[key])
      : new Response("", { status: 404, statusText: "Not Found" });
  });
  return asked;
}

const fileOf = (body: Buffer): Record<string, string> => ({
  sha: blobSha(body),
  encoding: "base64",
  content: body.toString("base64"),
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("the synced reconcile cases", () => {
  it(
    "are reactive's file at the blob their header names",
    async () => {
      if (SYNC) {
        await sync(CASES);
      }
      expect(drift(await readFile(CASES))).toEqual([]);
    },
    SYNC ? 60_000 : undefined,
  );

  it("reports an edited file and a missing header", async () => {
    const bytes = await readFile(CASES);
    const { tag } = split(bytes);
    expect(drift(Buffer.concat([bytes, Buffer.from("\n")]))).toEqual([
      `reconcile-cases.json: differs from ${REPO} ${tag}`,
    ]);
    expect(drift(Buffer.from(bytes.toString().replace("Synced from", "Copied from")))).toEqual([
      "reconcile-cases.json: its first property is not the sync header",
    ]);
  });

  it("reports a byte that decodes to the character it replaced", () => {
    const body = Buffer.from('{\n  "cases": [{ "name": "\uFFFD" }]\n}\n');
    const bytes = withHeader("v1.0.0", blobSha(body), body);
    expect(drift(bytes)).toEqual([]);
    const at = bytes.indexOf(Buffer.from("\uFFFD"));
    const bad = Buffer.concat([bytes.subarray(0, at), Buffer.from([0xff]), bytes.subarray(at + 3)]);
    expect(drift(bad)).toEqual([`reconcile-cases.json: differs from ${REPO} v1.0.0`]);
  });

  it("syncs the file at the commit an annotated tag names", async () => {
    const { path, body } = await copyAt("v9.9.9");
    const tagObject = "1".repeat(40);
    const commit = "2".repeat(40);
    const next = Buffer.concat([body, Buffer.from("\n")]);
    serve({
      "/git/ref/tags/v9.9.9": { ref: "refs/tags/v9.9.9", object: { type: "tag", sha: tagObject } },
      [`/git/tags/${tagObject}`]: { object: { type: "commit", sha: commit } },
      [`/contents/${UPSTREAM}?ref=${commit}`]: fileOf(next),
    });
    await sync(path);
    const now = await readFile(path);
    expect(split(now)).toEqual({ tag: "v9.9.9", blob: blobSha(next), body: next });
  });

  it("refuses a ref that is a branch, not a tag, and keeps the copy", async () => {
    const { path } = await copyAt("v9.9.9");
    const was = await readFile(path);
    serve({
      "/git/ref/heads/v9.9.9": {
        ref: "refs/heads/v9.9.9",
        object: { type: "commit", sha: "3".repeat(40) },
      },
      [`/contents/${UPSTREAM}?ref=v9.9.9`]: fileOf(
        Buffer.concat([split(was).body, Buffer.from("\n")]),
      ),
    });
    await expect(sync(path)).rejects.toThrow(`${API}/git/ref/tags/v9.9.9: 404 Not Found`);
    expect(await readFile(path)).toEqual(was);
  });

  it("syncs a body that opens with no newline and gives it back byte for byte", async () => {
    const { path } = await copyAt("v9.9.9");
    const compact = Buffer.from('{"cases":[{"name":"a","from":[],"to":[]}]}');
    const commit = "4".repeat(40);
    void serve({
      "/git/ref/tags/v9.9.9": { ref: "refs/tags/v9.9.9", object: { type: "commit", sha: commit } },
      [`/contents/${UPSTREAM}?ref=${commit}`]: fileOf(compact),
    });
    await sync(path);
    const now = await readFile(path);
    expect(split(now).body).toEqual(compact);
    expect(drift(now)).toEqual([]);
    expect(JSON.parse(now.toString())).toHaveProperty("cases");
  });

  it("follows nine annotated tags to their commit, and refuses a loop of them", async () => {
    const { path, body } = await copyAt("v9.9.9");
    const tags = Array.from({ length: 9 }, (_, i) => String(i + 1).repeat(40));
    const commit = "a".repeat(40);
    const next = Buffer.concat([body, Buffer.from("\n")]);
    const routes: Record<string, unknown> = {
      "/git/ref/tags/v9.9.9": { ref: "refs/tags/v9.9.9", object: { type: "tag", sha: tags[0] } },
      [`/contents/${UPSTREAM}?ref=${commit}`]: fileOf(next),
    };
    tags.forEach((sha, i) => {
      const to = tags[i + 1];
      routes[`/git/tags/${sha}`] = {
        object: to === undefined ? { type: "commit", sha: commit } : { type: "tag", sha: to },
      };
    });
    void serve(routes);
    await sync(path);
    expect(split(await readFile(path)).body).toEqual(next);

    routes[`/git/tags/${tags[8] ?? ""}`] = { object: { type: "tag", sha: tags[0] } };
    const was = await readFile(path);
    await expect(sync(path)).rejects.toThrow(
      `${API}/git/ref/tags/v9.9.9: its annotated tags form a loop`,
    );
    expect(await readFile(path)).toEqual(was);
  });

  it("leaves a copy that changed while it synced, and reports it", async () => {
    const { path, body } = await copyAt("v9.9.9");
    const commit = "5".repeat(40);
    const { promise: wait, resolve: release } = Promise.withResolvers<unknown>();
    const asked = serve(
      {
        "/git/ref/tags/v9.9.9": {
          ref: "refs/tags/v9.9.9",
          object: { type: "commit", sha: commit },
        },
        [`/contents/${UPSTREAM}?ref=${commit}`]: fileOf(Buffer.concat([body, Buffer.from("\n")])),
      },
      wait,
    );
    const first = sync(path);
    await asked;
    const newer = withHeader("v9.9.10", blobSha(body), body);
    await writeFile(path, newer);
    release(undefined);
    await expect(first).rejects.toThrow(`${path}: changed while it synced; run cases:sync again`);
    expect(await readFile(path)).toEqual(newer);
  });
});
