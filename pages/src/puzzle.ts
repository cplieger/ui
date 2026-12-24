/**
 * puzzle.ts: a browser the app does not know yet does a little work before
 * its password is looked at, so that guessing passwords costs a machine a
 * lot and a person nothing. The rules are those of cplieger/access,
 * package puzzle. The browser does the work beside the page, not in it.
 * @module
 */

/** How many counters are tried at the same time. */
const LANES = 4;

/** Finds the answer to a task, or nothing when it cannot be read or `signal`
 *  ends. */
export async function solvePuzzle(task: string, signal: AbortSignal): Promise<string | undefined> {
  const bytes = bytesOf(task);
  if (bytes?.length !== 57 || bytes[0] !== 1) {
    return undefined;
  }
  const ticket = bytes.slice(0, 41);
  const target = bytes.slice(41);
  const numbers = new DataView(bytes.buffer);
  const iterations = numbers.getUint32(1);
  const span = numbers.getUint32(5);
  if (iterations === 0 || iterations > 20_000 || span > 16_384) {
    return undefined;
  }
  const key = await crypto.subtle.importKey("raw", ticket, "PBKDF2", false, ["deriveBits"]);
  let found: string | undefined;
  const lane = async (start: number): Promise<void> => {
    const salt = new Uint8Array(16);
    for (let n = start; n < span && found === undefined && !signal.aborted; n += LANES) {
      new DataView(salt.buffer).setUint32(0, n);
      const how = { name: "PBKDF2", hash: "SHA-256", salt, iterations };
      const got = new Uint8Array(await crypto.subtle.deriveBits(how, key, 128));
      if (got.every((b, i) => b === target[i])) {
        found = textOf(new Uint8Array([...ticket, ...salt.subarray(0, 4)]));
      }
    }
  };
  await Promise.all(Array.from({ length: LANES }, (_, i) => lane(i)));
  return found;
}

function bytesOf(text: string): Uint8Array<ArrayBuffer> | undefined {
  try {
    return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
      c.charCodeAt(0),
    );
  } catch {
    return undefined;
  }
}
const textOf = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
