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

export function play(set: string, scenes: Readonly<Record<string, () => Promise<Seen>>>): void {
  for (const engine of ENGINES) {
    describe(`${set} in ${engine}`, () => {
      beforeAll(() => open(engine), 60_000);
      afterAll(close);
      describe.concurrent("scenes", () => {
        it.for(Object.entries(scenes))("%s", { timeout: 60_000 }, async ([, scene], { expect }) => {
          await expect(alone(scene)).resolves.toBeUndefined();
        });
      });
    });
  }
}
