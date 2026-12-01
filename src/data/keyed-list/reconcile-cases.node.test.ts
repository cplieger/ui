import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const CASES = join(import.meta.dirname, "reconcile-cases.json");
const REPO = "cplieger/reactive";
const UPSTREAM = "test/reconcile-cases.json";
const SYNC = process.env["CASES_SYNC"] === "1";
const SHA = /^[0-9a-f]{40}$/;

/** The copy's first property, which names the tag and the git blob it was synced from. */
const HEADER =
  /^\{\n {2}"\/\/": "Synced from cplieger\/reactive\/test\/reconcile-cases\.json at (v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?), blob ([0-9a-f]{40})\. Change it there\.",\n/;

function header(tag: string, blob: string): string {
  return `{\n  "//": "Synced from ${REPO}/${UPSTREAM} at ${tag}, blob ${blob}. Change it there.",\n`;
}

function blobSha(bytes: Buffer): string {
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

/** The tag and blob the header names, and reactive's file as the copy holds it. */
function split(text: string): { tag: string; blob: string; body: Buffer } {
  const m = HEADER.exec(text);
  if (m?.[1] === undefined || m[2] === undefined) {
    throw new TypeError("reconcile-cases.json: its first property is not the sync header");
  }
  return { tag: m[1], blob: m[2], body: Buffer.from(`{\n${text.slice(m[0].length)}`) };
}

/** What keeps `text` from being reactive's file at the blob its header names. */
function drift(text: string): string[] {
  let parts: ReturnType<typeof split>;
  try {
    parts = split(text);
  } catch (e) {
    return [e instanceof Error ? e.message : String(e)];
  }
  return blobSha(parts.body) === parts.blob
    ? []
    : [`reconcile-cases.json: differs from ${REPO} ${parts.tag}`];
}

/** Rewrites the copy at `path` to reactive's file at the tag its header names. */
async function sync(path: string): Promise<void> {
  const { tag } = split(await readFile(path, "utf8"));
  const url = `https://api.github.com/repos/${REPO}/contents/${UPSTREAM}?ref=${tag}`;
  const res = await fetch(url, { headers: { accept: "application/vnd.github+json" } });
  if (!res.ok) {
    throw new Error(`${url}: ${String(res.status)} ${res.statusText}`);
  }
  const file = (await res.json()) as Record<string, unknown>;
  const sha = file["sha"];
  if (file["encoding"] !== "base64" || typeof file["content"] !== "string") {
    throw new TypeError(`${url}: not a base64 file`);
  }
  const bytes = Buffer.from(file["content"], "base64");
  if (typeof sha !== "string" || !SHA.test(sha) || blobSha(bytes) !== sha) {
    throw new TypeError(`${url}: the content is not the blob it names`);
  }
  if (!bytes.subarray(0, 2).equals(Buffer.from("{\n"))) {
    throw new TypeError(`${url}: does not open with "{" on a line of its own`);
  }
  await writeFile(path, Buffer.concat([Buffer.from(header(tag, sha)), bytes.subarray(2)]));
}

describe("the synced reconcile cases", () => {
  it(
    "are reactive's file at the tag and blob the header names",
    async () => {
      if (SYNC) {
        await sync(CASES);
      }
      expect(drift(await readFile(CASES, "utf8"))).toEqual([]);
    },
    SYNC ? 60_000 : undefined,
  );

  it("reports an edited case and a missing header", async () => {
    const text = await readFile(CASES, "utf8");
    const { tag } = split(text);
    expect(drift(text.replace('"moves": 0', '"moves": 1'))).toEqual([
      `reconcile-cases.json: differs from ${REPO} ${tag}`,
    ]);
    expect(drift(text.replace("Synced from", "Copied from"))).toEqual([
      "reconcile-cases.json: its first property is not the sync header",
    ]);
  });
});
