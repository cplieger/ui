import { afterEach, describe, expect, it, vi } from "vitest";

import { frame } from "../test-helpers/frame.js";
import { measure } from "./measure.js";

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const nextFrame = (win: Window = window): Promise<void> =>
  new Promise((r) => {
    win.requestAnimationFrame(() => {
      r();
    });
  });

describe("measure", () => {
  it("runs every queued read, then every write they return, once each", async () => {
    const log: string[] = [];
    const reads = ["a", "b"].map((name) => () => {
      log.push(`read ${name}`);
      return () => {
        log.push(`write ${name}`);
      };
    });
    for (const read of [...reads, reads[0]!]) {
      measure(document.body, read);
    }
    await nextFrame();
    expect(log).toEqual(["read a", "read b", "write a", "write b"]);
  });

  it("queues a read made while its frame runs for the next frame", async () => {
    const log: string[] = [];
    measure(document.body, () => () => {
      measure(document.body, () => {
        log.push("later");
        return undefined;
      });
      log.push("write");
    });
    await nextFrame();
    expect(log).toEqual(["write"]);
    await expect.poll(() => log).toEqual(["write", "later"]);
  });

  it("reports a read that throws and still runs the others and their writes", async () => {
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    const log: string[] = [];
    measure(document.body, () => {
      throw new Error("boom");
    });
    measure(document.body, () => () => {
      log.push("write");
    });
    await nextFrame();
    vi.unstubAllGlobals();
    expect(reported).toHaveBeenCalledWith(new Error("boom"));
    expect(log).toEqual(["write"]);
  });

  it("reads a frame's node in that frame's animation frame", async () => {
    const { doc, win } = frame();
    const own = vi.spyOn(window, "requestAnimationFrame");
    const theirs = vi.spyOn(win, "requestAnimationFrame");
    const ran = vi.fn(() => undefined);
    measure(doc.body, ran);
    expect(own).not.toHaveBeenCalled();
    expect(theirs).toHaveBeenCalledOnce();
    await nextFrame(win);
    expect(ran).toHaveBeenCalledOnce();
  });
});
