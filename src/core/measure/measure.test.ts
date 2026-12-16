import { afterEach, describe, expect, it, vi } from "vitest";

import { frame } from "../test-helpers/frame.js";
import { measure, withdraw, type Read, type Write } from "./measure.js";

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
    const reads = ["a", "b"].map((name): Read => () => {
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

  it("queues a read made by a read for the next frame", async () => {
    const log: string[] = [];
    measure(document.body, () => {
      measure(document.body, () => {
        log.push("later");
        return undefined;
      });
      log.push("read");
      return undefined;
    });
    await nextFrame();
    expect(log).toEqual(["read"]);
    await expect.poll(() => log).toEqual(["read", "later"]);
  });

  it("reports a write that throws and still runs the other writes", async () => {
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    const log: string[] = [];
    measure(document.body, () => () => {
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

  it("runs a withdrawn read never, nor a write an earlier write withdraws", async () => {
    const log: string[] = [];
    const later: Read = () => () => {
      log.push("write later");
    };
    const first: Read = () => () => {
      log.push("write first");
      withdraw(later);
    };
    const dropped: Read = () => {
      log.push("read dropped");
      return undefined;
    };
    for (const read of [first, later, dropped]) {
      measure(document.body, read);
    }
    withdraw(dropped);
    await nextFrame();
    expect(log).toEqual(["write first"]);
  });

  it("runs a write's next stage after every write of its stage, even once withdrawn", async () => {
    const log: string[] = [];
    const staged = (name: string): Read => {
      const read = (): Write => () => {
        log.push(`set ${name}`);
        withdraw(read);
        return () => {
          log.push(`then ${name}`);
        };
      };
      return read;
    };
    measure(document.body, staged("a"));
    measure(document.body, staged("b"));
    await nextFrame();
    expect(log).toEqual(["set a", "set b", "then a", "then b"]);
  });

  it("reads a node moved into another document once, in that document's frame", async () => {
    const { doc, win } = frame();
    const node = document.body.appendChild(document.createElement("div"));
    const ran = vi.fn(() => undefined);
    measure(node, ran);
    doc.body.append(node);
    const theirs = vi.spyOn(win, "requestAnimationFrame");
    await nextFrame();
    expect(ran).not.toHaveBeenCalled();
    expect(theirs).toHaveBeenCalledOnce();
    measure(node, ran);
    await nextFrame(win);
    await nextFrame(win);
    expect(ran).toHaveBeenCalledOnce();
  });

  it("measures a navigated frame's new document though the old one's frame never ran", async () => {
    const { win, el } = frame();
    vi.spyOn(win, "requestAnimationFrame").mockReturnValueOnce(1);
    measure(el.contentDocument!.body, () => undefined);
    await new Promise((done) => {
      el.addEventListener("load", done, { once: true });
      el.srcdoc = "<!doctype html><body></body>";
    });
    const ran = vi.fn(() => undefined);
    measure(el.contentDocument!.body, ran);
    await nextFrame(el.contentWindow!);
    expect(ran).toHaveBeenCalledOnce();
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
