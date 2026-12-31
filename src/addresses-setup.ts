/**
 * addresses-setup.ts — WebKit refuses the 101st change of the address in ten
 * seconds, those of all files of a run together. A test waits for the next ten
 * seconds where what is left might not be enough for it. See
 * https://github.com/WebKit/WebKit/blob/main/Source/WebCore/page/History.cpp
 */
import { beforeEach } from "vitest";

const SPAN_MS = 10_000;
/** So many are left for every test. */
const SPARE = 50;

/** What the page has used, which holds the frames of all files. */
interface Used {
  since: number;
  made: number;
}
// A test can put a clock of its own in place of these.
const { now } = Date;
const later = globalThis.setTimeout.bind(globalThis);

if (navigator.vendor.startsWith("Apple")) {
  const page = top as unknown as { cpAddresses?: Used };
  const used = (page.cpAddresses ??= { since: 0, made: 0 });
  for (const name of ["pushState", "replaceState"] as const) {
    const change = history[name].bind(history);
    history[name] = (...args) => {
      if (now() - used.since > SPAN_MS) {
        used.since = now();
        used.made = 0;
      }
      used.made += 1;
      change(...args);
    };
  }
  beforeEach(async () => {
    const left = used.since + SPAN_MS - now();
    if (left > 0 && used.made > 100 - SPARE) {
      await new Promise((over) => later(over, left + 100));
    }
  });
}
