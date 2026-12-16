import { afterEach, describe, expect, it, vi } from "vitest";

import { frame } from "../test-helpers/frame.js";
import { frameRead, type FrameRead, type Read, type Write } from "./measure.js";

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

const queued = (read: Read, node: Node = document.body): FrameRead => {
  const job = frameRead(node, read);
  job.queue();
  return job;
};

describe("frameRead", () => {
  it("runs every queued read, then every write they return, once each", async () => {
    const log: string[] = [];
    const [a, b] = ["a", "b"].map((name) =>
      frameRead(document.body, () => {
        log.push(`read ${name}`);
        return () => {
          log.push(`write ${name}`);
        };
      }),
    );
    for (const job of [a!, b!, a!]) {
      job.queue();
    }
    await nextFrame();
    expect(log).toEqual(["read a", "read b", "write a", "write b"]);
  });

  it("queues a read made while its frame runs for the next frame", async () => {
    const log: string[] = [];
    const later = frameRead(document.body, () => {
      log.push("later");
      return undefined;
    });
    queued(() => () => {
      later.queue();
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
    queued(() => {
      throw new Error("boom");
    });
    queued(() => () => {
      log.push("write");
    });
    await nextFrame();
    vi.unstubAllGlobals();
    expect(reported).toHaveBeenCalledWith(new Error("boom"));
    expect(log).toEqual(["write"]);
  });

  it("queues a read made by a read for the next frame", async () => {
    const log: string[] = [];
    const later = frameRead(document.body, () => {
      log.push("later");
      return undefined;
    });
    queued(() => {
      later.queue();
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
    queued(() => () => {
      throw new Error("boom");
    });
    queued(() => () => {
      log.push("write");
    });
    await nextFrame();
    vi.unstubAllGlobals();
    expect(reported).toHaveBeenCalledWith(new Error("boom"));
    expect(log).toEqual(["write"]);
  });

  it("runs a cancelled read never, nor a write an earlier write cancels", async () => {
    const log: string[] = [];
    const later = frameRead(document.body, () => () => {
      log.push("write later");
    });
    const dropped = frameRead(document.body, () => {
      log.push("read dropped");
      return undefined;
    });
    queued(() => () => {
      log.push("write first");
      later.cancel();
    });
    later.queue();
    dropped.queue();
    dropped.cancel();
    await nextFrame();
    expect(log).toEqual(["write first"]);
  });

  it("drops the write of a read that cancels and queues itself, and reads it again a frame later", async () => {
    const log: string[] = [];
    let reads = 0;
    const job: FrameRead = frameRead(document.body, () => {
      reads += 1;
      if (reads === 1) {
        job.cancel();
        job.queue();
      }
      return () => {
        log.push(`write ${String(reads)}`);
      };
    });
    job.queue();
    await nextFrame();
    expect(log).toEqual([]);
    await expect.poll(() => log).toEqual(["write 2"]);
  });

  it("drops a write an earlier write cancels and queues again, and reads it a frame later", async () => {
    const log: string[] = [];
    let reads = 0;
    const job = frameRead(document.body, () => {
      reads += 1;
      return () => {
        log.push(`write ${String(reads)}`);
      };
    });
    queued(() => () => {
      if (reads === 1) {
        job.cancel();
        job.queue();
      }
    });
    job.queue();
    await nextFrame();
    expect(log).toEqual([]);
    await expect.poll(() => log).toEqual(["write 2"]);
  });

  it("runs a write's next stage after every write of its stage, even once cancelled", async () => {
    const log: string[] = [];
    const staged = (name: string): void => {
      const job: FrameRead = frameRead(document.body, () => () => {
        log.push(`set ${name}`);
        job.cancel();
        return () => {
          log.push(`then ${name}`);
        };
      });
      job.queue();
    };
    staged("a");
    staged("b");
    await nextFrame();
    expect(log).toEqual(["set a", "set b", "then a", "then b"]);
  });

  it("reads a node moved into another document once, in that document's frame", async () => {
    const { doc, win } = frame();
    const node = document.body.appendChild(document.createElement("div"));
    const ran = vi.fn(() => undefined);
    const job = queued(ran, node);
    doc.body.append(node);
    const theirs = vi.spyOn(win, "requestAnimationFrame");
    await nextFrame();
    expect(ran).not.toHaveBeenCalled();
    expect(theirs).toHaveBeenCalledOnce();
    job.queue();
    await nextFrame(win);
    await nextFrame(win);
    expect(ran).toHaveBeenCalledOnce();
  });

  it("reads once, in its new document, a node an earlier write moved and queued there", async () => {
    const { doc, win } = frame();
    const node = document.body.appendChild(document.createElement("div"));
    const log: string[] = [];
    const job = frameRead(node, () => {
      log.push(`read in ${node.ownerDocument === doc ? "frame" : "page"}`);
      return () => {
        log.push(`write in ${node.ownerDocument === doc ? "frame" : "page"}`);
      };
    });
    queued(() => () => {
      if (node.ownerDocument !== doc) {
        doc.body.append(node);
        job.queue();
      }
    });
    job.queue();
    await nextFrame();
    expect(log).toEqual(["read in page"]);
    await nextFrame(win);
    await nextFrame(win);
    expect(log).toEqual(["read in page", "read in frame", "write in frame"]);
  });

  it("measures a navigated frame's new document though the old one's frame never ran", async () => {
    const { win, el } = frame();
    vi.spyOn(win, "requestAnimationFrame").mockReturnValueOnce(1);
    queued(() => undefined, el.contentDocument!.body);
    await new Promise((done) => {
      el.addEventListener("load", done, { once: true });
      el.srcdoc = "<!doctype html><body></body>";
    });
    const ran = vi.fn((): Write | undefined => undefined);
    queued(ran, el.contentDocument!.body);
    await nextFrame(el.contentWindow!);
    expect(ran).toHaveBeenCalledOnce();
  });

  it("reads a frame's node in that frame's animation frame", async () => {
    const { doc, win } = frame();
    const own = vi.spyOn(window, "requestAnimationFrame");
    const theirs = vi.spyOn(win, "requestAnimationFrame");
    const ran = vi.fn(() => undefined);
    queued(ran, doc.body);
    expect(own).not.toHaveBeenCalled();
    expect(theirs).toHaveBeenCalledOnce();
    await nextFrame(win);
    expect(ran).toHaveBeenCalledOnce();
  });
});
