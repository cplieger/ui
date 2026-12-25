/**
 * play.ts: plays a set of scenes in one browser after the other, a few at a
 * time, each with a server and windows of its own.
 * @module
 */

import { afterAll, beforeAll, describe, it } from "vitest";

import { alone, close, open, type EngineName, type Seen } from "./tools.js";

/** The browsers of this run: all of them, or those CPLIEGER_BROWSERS names. */
const ENGINES = (process.env["CPLIEGER_BROWSERS"]?.split(",") ?? [
  "chromium",
  "firefox",
  "webkit",
]) as readonly EngineName[];

/** Never called: it tells the test runner what the scenes stand on, since the
 *  pages reach them built, so that a change to any part of a page plays them.
 *  @public */
export const played = (): Promise<unknown> =>
  Promise.all([
    import("../src/run.js"),
    import("../src/overview.js"),
    import("../src/screens.js"),
    import("../src/beside.js"),
  ]);

/** WebKit on Linux misses the end of a stream at times; the page then finds out
 *  after 45 seconds of silence, and the scene goes on. */
const LONGEST = 120_000;
/** On GitHub a scene that fails is played once more, so that a rare miss of a
 *  loaded machine stops nobody. What was seen the first time stands in the log
 *  (alone, in tools.ts): it is a fault until somebody knows better. */
const AGAIN = process.env["CI"] === undefined ? 0 : 1;

export function play(set: string, scenes: Readonly<Record<string, () => Promise<Seen>>>): void {
  for (const engine of ENGINES) {
    describe(`${set} in ${engine}`, () => {
      beforeAll(() => open(engine), 60_000);
      afterAll(close);
      describe.concurrent("scenes", () => {
        it.for(Object.entries(scenes))(
          "%s",
          { timeout: LONGEST, retry: AGAIN },
          async ([, scene], { expect }) => {
            await expect(alone(scene)).resolves.toBeUndefined();
          },
        );
      });
    });
  }
}
