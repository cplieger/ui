import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { page, server, userEvent } from "vitest/browser";
import { attributeWrites } from "../../core/test-helpers/writes.js";

import { enhanceVideo, type Video } from "./video.js";
import { frame } from "../../core/test-helpers/frame.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    /** vitest.config.ts owns it. */
    front: () => Promise<void>;
  }
}

// A 12-second clip the gallery already ships, fetched into a blob so the
// source is an object URL, as a MediaSource-fed pane's is.
const SAMPLE = new URL("../../../gallery/media/sample.webm", import.meta.url).href;
const VTT = [
  "WEBVTT",
  "",
  "00:00:01.000 --> 00:00:02.000",
  "One",
  "",
  "00:00:03.000 --> 00:00:04.000",
  "Two",
  "",
].join("\n");

let life = new AbortController();
const urls: string[] = [];

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
  for (const url of urls.splice(0)) {
    URL.revokeObjectURL(url);
  }
});

function objectUrl(object: Blob | MediaSource): string {
  const url = URL.createObjectURL(object);
  urls.push(url);
  return url;
}

let clip: Blob | undefined;
async function sample(): Promise<string> {
  clip ??= await (await fetch(SAMPLE)).blob();
  return objectUrl(clip);
}

/** The sample with its bytes past 40% overwritten, so it plays, then fails. */
async function failsMidway(): Promise<string> {
  clip ??= await (await fetch(SAMPLE)).blob();
  const bytes = new Uint8Array(await clip.arrayBuffer());
  for (let i = Math.floor(bytes.length * 0.4); i < bytes.length; i += 1) {
    bytes[i] = (i * 151) & 0xff;
  }
  return objectUrl(new Blob([bytes], { type: "video/webm" }));
}

// 640x360 frames of one grey, made with `ffmpeg -f lavfi -i
// color=c=0x808080:s=640x360:r=24:d=4 -c:v libvpx-vp9 -crf 30 -b:v 0 -an`,
// so no frame an engine draws carries a cue plate's colour.
const GREY = new URL("./testdata/grey.webm", import.meta.url).href;
let plain: Blob | undefined;
async function grey(): Promise<string> {
  plain ??= await (await fetch(GREY)).blob();
  return objectUrl(plain);
}

/** The grey clip's MediaSource init segment, its bytes before the first
 *  Cluster (EBML ID 0x1F43B675), and the media segment after it. */
async function segments(): Promise<[Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>]> {
  const bytes = new Uint8Array(await (await fetch(GREY)).arrayBuffer());
  const cluster = [0x1f, 0x43, 0xb6, 0x75];
  const at = bytes.findIndex((_, i) => cluster.every((b, j) => bytes[i + j] === b));
  return [bytes.subarray(0, at), bytes.subarray(at)];
}

function trackElement(): HTMLTrackElement {
  const track = document.createElement("track");
  track.kind = "subtitles";
  track.srclang = "en";
  track.label = "English";
  track.default = true;
  track.src = objectUrl(new Blob([VTT], { type: "text/vtt" }));
  return track;
}

interface Pane {
  root: HTMLElement;
  video: HTMLVideoElement;
  play: HTMLButtonElement;
  seek: HTMLInputElement;
  time: HTMLElement;
  handle: Video;
}

async function pane(options: { step?: number; offset?: number } = {}): Promise<Pane> {
  const root = document.createElement("div");
  root.className = "cp-video";
  const video = document.createElement("video");
  video.controls = true;
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.append(trackElement());
  root.append(video);
  document.body.append(root);
  const handle = enhanceVideo(root, { ...options, signal: life.signal });
  // The module's own loadeddata listener runs first, so the bar is drawn.
  const loaded = new Promise((resolve) => {
    video.addEventListener("loadeddata", resolve, { once: true });
  });
  handle.load(await sample());
  await loaded;
  const part = (name: string): HTMLElement =>
    root.querySelector(`[data-part="${name}"]`) as HTMLElement;
  return {
    root,
    video,
    play: part("play") as HTMLButtonElement,
    seek: root.querySelector("input.cp-range") as HTMLInputElement,
    time: part("time"),
    handle,
  };
}

function cues(video: HTMLVideoElement): TextTrackCue[] {
  return [...(video.textTracks[0]?.cues ?? [])];
}

/** Resolves at the next `type` event. Armed before the call that causes it,
 *  since a media event can fire before an await after that call returns. */
function next(target: EventTarget, type: string): Promise<unknown> {
  return new Promise((resolve) => {
    target.addEventListener(type, resolve, { once: true });
  });
}

/** Resolves once `check` holds, read now and after each listed event, so it
 *  waits for the event that brings a media change: a loaded host can space
 *  that event past a poll's 1 s. Listening after the module, it reads once
 *  the module's own listeners have run. */
function when(
  check: () => boolean,
  ...on: readonly (readonly [EventTarget, string])[]
): Promise<void> {
  return new Promise((resolve) => {
    const read = (): void => {
      if (check()) {
        for (const [target, type] of on) {
          target.removeEventListener(type, read);
        }
        resolve();
      }
    };
    for (const [target, type] of on) {
      target.addEventListener(type, read);
    }
    read();
  });
}

/** Resolves once `check` holds, read now and after each change under `node`,
 *  where the module draws what a media event brought. */
function drawn(node: Node, check: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const changes = new MutationObserver(() => {
      if (check()) {
        changes.disconnect();
        resolve();
      }
    });
    changes.observe(node, {
      subtree: true,
      attributes: true,
      childList: true,
      characterData: true,
    });
    if (check()) {
      changes.disconnect();
      resolve();
    }
  });
}

// Registered after load(), so the module's own loadedmetadata listener has run
// when this resolves; a move it defers to later comes at the next `seeked`.
function metadata(video: HTMLVideoElement): Promise<unknown> {
  return next(video, "loadedmetadata");
}

/** A pane with no source, holding a script-built subtitles track. */
function bare(): { root: HTMLElement; track: TextTrack } {
  const root = document.createElement("div");
  root.className = "cp-video";
  const video = document.createElement("video");
  root.append(video);
  document.body.append(root);
  return { root, track: video.addTextTrack("subtitles", "English", "en") };
}

/** A pane whose video lists one `<source>` that cannot play. */
function failingSources(): {
  root: HTMLElement;
  video: HTMLVideoElement;
  source: HTMLSourceElement;
} {
  const root = document.createElement("div");
  root.className = "cp-video";
  const video = document.createElement("video");
  video.controls = true;
  video.muted = true;
  const source = document.createElement("source");
  source.type = "video/webm";
  source.src = objectUrl(new Blob(["not a video"], { type: "video/webm" }));
  video.append(source);
  root.append(video);
  document.body.append(root);
  return { root, video, source };
}

/** A pane whose video lists one `<source>` of a type no browser plays, which
 *  the selection rejects without fetching or setting `currentSrc`. */
function rejectedSource(): {
  root: HTMLElement;
  video: HTMLVideoElement;
  source: HTMLSourceElement;
} {
  const { root, video, source } = failingSources();
  source.type = "video/x-cp-unknown";
  return { root, video, source };
}

function controls(root: HTMLElement): { play: HTMLButtonElement; seek: HTMLInputElement } {
  return {
    play: root.querySelector('[data-part="play"]') as HTMLButtonElement,
    seek: root.querySelector("input.cp-range") as HTMLInputElement,
  };
}

/** Two subtitle languages from markup, the second marked `default`. */
function twoLanguages(): {
  root: HTMLElement;
  video: HTMLVideoElement;
  en: TextTrack;
  ja: TextTrack;
} {
  const root = document.createElement("div");
  root.className = "cp-video";
  const video = document.createElement("video");
  const en = trackElement();
  en.default = false;
  const ja = trackElement();
  ja.srclang = "ja";
  ja.label = "日本語";
  video.append(en, ja);
  root.append(video);
  document.body.append(root);
  return { root, video, en: en.track, ja: ja.track };
}

/** The events after which a track's shown cues can have moved: a `<track>`'s
 *  load, and the list's pick of a track or change of mode. */
function shown(root: HTMLElement): (readonly [EventTarget, string])[] {
  const video = root.querySelector("video") as HTMLVideoElement;
  return [
    ...[...video.querySelectorAll("track")].map((t) => [t, "load"] as const),
    [video.textTracks, "addtrack"],
    [video.textTracks, "change"],
  ];
}

/** Resolves once `count` addtrack events fired, by when the browser has made
 *  its own pick of a <track> to show. */
function addedTracks(video: HTMLVideoElement, count: number): Promise<void> {
  return new Promise((resolve) => {
    let left = count;
    video.textTracks.addEventListener("addtrack", () => {
      left -= 1;
      if (left === 0) {
        resolve();
      }
    });
  });
}

/** Script-built subtitles tracks, each disabled and holding one cue at `at`. */
function disabledTracks(...at: number[]): { root: HTMLElement; tracks: TextTrack[] } {
  const { root, track } = bare();
  const video = root.querySelector("video") as HTMLVideoElement;
  const tracks = at.map((start, i) => {
    const t = i === 0 ? track : video.addTextTrack("subtitles", `Track ${String(i)}`, "en");
    t.mode = "disabled";
    t.addCue(new VTTCue(start, start + 1, String(start)));
    return t;
  });
  return { root, tracks };
}

const times = (track: TextTrack): number[][] =>
  [...(track.cues ?? [])].map((c) => [c.startTime, c.endTime]);

// Gecko's VTTCue refuses an unbounded end; the spec's unrestricted double allows it.
const unbounded = ((): boolean => {
  try {
    return new VTTCue(1, Infinity, "").endTime === Infinity;
  } catch {
    return false;
  }
})();

async function playingAt(video: HTMLVideoElement, play: HTMLButtonElement, at: number) {
  await seeked(video, at);
  const playing = next(video, "playing");
  await userEvent.click(play);
  await playing;
}

/** Logs each place written to `video.currentTime`, as asked for. */
function seeks(video: HTMLVideoElement): number[] {
  const time = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime");
  const log: number[] = [];
  Object.defineProperty(video, "currentTime", {
    configurable: true,
    get: (): number => time?.get?.call(video) as number,
    set: (at: number) => {
      log.push(at);
      time?.set?.call(video, at);
    },
  });
  return log;
}

/** Resolves once `video` plays on past the place it holds now. */
async function advancing(video: HTMLVideoElement): Promise<void> {
  const from = video.currentTime;
  // Playback fires timeupdate as it moves, which a loaded host can space past a poll's 1 s.
  while (video.currentTime <= from) {
    await next(video, "timeupdate");
  }
  expect(video.paused).toBe(false);
}

/** The place `video` reports after a seek to `asked`. WebKit's GStreamer
 *  backend (27.2) can go on reporting the place before the seek although it
 *  has moved (4 of 8,267 seeks of a paused clip, 1 of 1,086 of a playing one,
 *  measured): a paused one until it plays or seeks again, a playing one for
 *  some 5 ms, neither with an event. So a paused one is sent to the same
 *  place again, past any log of the test's own, and a playing one read again
 *  each frame. */
async function reported(video: HTMLVideoElement, asked: number): Promise<number> {
  const time = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime");
  for (let i = 0; i < 60 && Math.abs(video.currentTime - asked) > 0.25; i += 1) {
    if (video.paused) {
      const done = next(video, "seeked");
      time?.set?.call(video, asked);
      await done;
    } else {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  }
  return video.currentTime;
}

/** Armed before a seek starts, or while one runs: where it lands, once
 *  `video` reports it. `seeking` reads the place asked for. */
function seekEnd(video: HTMLVideoElement): Promise<number> {
  return new Promise((resolve) => {
    let asked = video.currentTime;
    const seeking = (): void => {
      asked = video.currentTime;
    };
    video.addEventListener("seeking", seeking);
    video.addEventListener(
      "seeked",
      () => {
        video.removeEventListener("seeking", seeking);
        resolve(reported(video, asked));
      },
      { once: true },
    );
  });
}

/** Armed before load(): where the first seek on `src` lands, so an earlier
 *  seek or a later one cannot stand in for it. */
function landing(video: HTMLVideoElement, src: string): Promise<number> {
  return new Promise((resolve) => {
    const seeking = (): void => {
      if (video.currentSrc === src) {
        video.removeEventListener("seeking", seeking);
        resolve(seekEnd(video));
      }
    };
    video.addEventListener("seeking", seeking);
  });
}

/** Resolves once `video` has landed at `at` and plays on from there. It can
 *  have played on by when `seeked` is delivered, so the last played range
 *  says where it started. Only that one does: an engine can play a few
 *  milliseconds from 0 before a move made at the first frame's data (measured). */
async function playsFrom(video: HTMLVideoElement, landed: Promise<number>, at: number) {
  expect(await landed, "where the seek landed").toBeGreaterThan(at - 0.05);
  await advancing(video);
  expect(video.currentTime, "on from where it landed").toBeGreaterThan(at);
  const last = video.played.length - 1;
  expect(video.played.start(last), "where playback started").toBeCloseTo(at, 1);
}

/** Holds each `type` event the browser fires at `video` until the returned
 *  call fires it again, as a delivery after a later change would come. */
function late(video: HTMLVideoElement, type: string): () => void {
  let count = 0;
  const hold = (e: Event): void => {
    if (e.isTrusted) {
      e.stopImmediatePropagation();
      count += 1;
    }
  };
  video.addEventListener(type, hold, { capture: true });
  return () => {
    video.removeEventListener(type, hold, { capture: true });
    for (; count > 0; count -= 1) {
      video.dispatchEvent(new Event(type));
    }
  };
}

async function seeked(video: HTMLVideoElement, at: number): Promise<void> {
  const done = seekEnd(video);
  video.currentTime = at;
  await done;
}

describe("enhanceVideo", () => {
  it("swaps the native controls for its bar and shows both times of a blob source", async () => {
    const { video, seek, time, play } = await pane();
    expect(video.controls).toBe(false);
    await drawn(time, () => time.textContent === "0:00 / 0:12");
    expect(seek.getAttribute("aria-label")).toBe("Seek");
    expect(seek.getAttribute("aria-valuetext")).toBe("0:00 of 0:12");
    expect(seek.max).toBe(String(video.duration));
    expect([play.getAttribute("aria-label"), play.dataset["cpTip"]]).toEqual(["Play", "Play"]);
    expect(play.querySelector(".cp-icon")?.getAttribute("data-cp-icon")).toBe("play");
  });

  it("plays and pauses from its button, and follows the host's own calls", async () => {
    const { video, play } = await pane();
    await userEvent.click(play);
    await when(() => !video.paused, [video, "play"]);
    await drawn(play, () => play.getAttribute("aria-label") === "Pause");
    video.pause();
    await drawn(play, () => play.getAttribute("aria-label") === "Play");
    await expect
      .poll(() => play.querySelector(".cp-icon")?.getAttribute("data-cp-icon"))
      .toBe("play");
  });

  it("says Play once the video ends", async () => {
    const { video, play } = await pane();
    await seeked(video, video.duration - 0.3);
    const ended = new Promise((resolve) => {
      video.addEventListener("ended", resolve, { once: true });
    });
    await userEvent.click(play);
    await ended;
    expect(play.getAttribute("aria-label")).toBe("Play");
    expect(play.querySelector(".cp-icon")?.getAttribute("data-cp-icon")).toBe("play");
  });

  it("is busy while a new source loads, and rests once its metadata loads", async () => {
    const { root, video, play, handle } = await pane();
    const glyph = (): string | null | undefined =>
      play.querySelector(".cp-icon")?.getAttribute("data-cp-icon");
    expect(root.hasAttribute("aria-busy")).toBe(false);
    const started = new Promise((resolve) => {
      video.addEventListener(
        "loadstart",
        () => {
          resolve([root.getAttribute("aria-busy"), glyph()]);
        },
        { once: true },
      );
    });
    handle.load(await sample());
    expect(await started).toEqual(["true", "spinner-arc"]);
    await metadata(video);
    expect(root.hasAttribute("aria-busy")).toBe(false);
    expect(glyph()).toBe("play");
  });

  it("seeks on release, never while a pointer drags", async () => {
    const { video, seek, time } = await pane();
    seek.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    seek.value = "6";
    seek.dispatchEvent(new Event("input", { bubbles: true }));
    expect(video.currentTime).toBe(0);
    expect(time.textContent).toBe("0:06 / 0:12");
    await seeked(video, 2);
    expect(seek.valueAsNumber, "a held seek bar keeps the dragged value").toBe(6);
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    seek.dispatchEvent(new Event("change", { bubbles: true }));
    expect(video.currentTime).toBeCloseTo(6, 1);
    await drawn(seek, () => seek.getAttribute("aria-valuetext") === "0:06 of 0:12");
  });

  it("seeks by keys, by its step, to either end, and mirrored right to left", async () => {
    const { root, video, seek } = await pane({ step: 2 });
    seek.focus();
    // Each key's seek lands before the next key reads the time it steps from.
    const press = async (key: string): Promise<number> => {
      const done = seekEnd(video);
      await userEvent.keyboard(`{${key}}`);
      const at = video.currentTime;
      if (video.seeking) {
        await done;
      }
      return at;
    };
    expect(await press("ArrowRight")).toBeCloseTo(2, 1);
    expect(await press("ArrowUp")).toBeCloseTo(4, 1);
    expect(await press("ArrowDown")).toBeCloseTo(2, 1);
    expect(await press("End")).toBeCloseTo(video.duration, 1);
    expect(await press("Home")).toBe(0);
    root.dir = "rtl";
    expect(await press("ArrowLeft")).toBeCloseTo(2, 1);
    await drawn(seek, () => seek.getAttribute("aria-valuetext") === "0:02 of 0:12");
  });

  it("moves every cue by the offset and redraws the showing caption while paused", async () => {
    const { video, handle } = await pane();
    await when(
      () => cues(video).length === 2,
      [video.querySelector("track") as HTMLTrackElement, "load"],
    );
    const track = video.textTracks[0] as TextTrack;
    expect(track.mode).toBe("showing");
    await seeked(video, 2.5);
    await when(() => track.activeCues?.length === 0, [track, "cuechange"]);
    handle.offset = 1;
    expect(handle.offset).toBe(1);
    expect(cues(video).map((c) => [c.startTime, c.endTime])).toEqual([
      [2, 3],
      [4, 5],
    ]);
    await when(
      () => (track.activeCues?.[0] as VTTCue | undefined)?.text === "One",
      [track, "cuechange"],
    );
    handle.offset = -2;
    expect(cues(video).map((c) => c.startTime)).toEqual([0, 1]);
    await when(() => track.activeCues?.length === 0, [track, "cuechange"]);
  });

  it("ignores an offset that is not a finite number, keeping every cue in place", async () => {
    const { video, handle } = await pane();
    await when(
      () => cues(video).length === 2,
      [video.querySelector("track") as HTMLTrackElement, "load"],
    );
    handle.offset = 1;
    // A signed stepper's text for one second earlier, read without its minus.
    expect(() => {
      handle.offset = Number("\u22121.00");
    }).not.toThrow();
    expect(handle.offset).toBe(1);
    expect(cues(video).map((c) => [c.startTime, c.endTime])).toEqual([
      [2, 3],
      [4, 5],
    ]);
    handle.offset = -0.5;
    expect(cues(video).map((c) => [c.startTime, c.endTime])).toEqual([
      [0.5, 1.5],
      [2.5, 3.5],
    ]);
  });

  it("moves a cue the app adds after the offset is set, and leaves later ones once it aborts", () => {
    const { root, track } = bare();
    const handle = enhanceVideo(root, { offset: 1, signal: life.signal });
    track.addCue(new VTTCue(1, 2, "One"));
    expect(times(track)).toEqual([[2, 3]]);
    handle.offset = 2;
    track.addCue(new VTTCue(5, 6, "Two"));
    expect(times(track)).toEqual([
      [3, 4],
      [7, 8],
    ]);
    life.abort();
    expect(times(track)).toEqual([
      [1, 2],
      [5, 6],
    ]);
    track.addCue(new VTTCue(9, 10, "Three"));
    expect(times(track).at(-1)).toEqual([9, 10]);
  });

  it("takes the times the app gives a cue it removes and adds again as its own", () => {
    const { root, track } = bare();
    enhanceVideo(root, { offset: 1, signal: life.signal });
    const cue = new VTTCue(1, 2, "One");
    track.addCue(cue);
    track.removeCue(cue);
    cue.startTime = 5;
    cue.endTime = 6;
    track.addCue(cue);
    expect(times(track)).toEqual([[6, 7]]);
  });

  it("takes the times the app gives a cue in place as its own, and keeps them once it aborts", () => {
    const { root, track } = bare();
    const handle = enhanceVideo(root, { offset: 1, signal: life.signal });
    const cue = new VTTCue(10, 11, "One");
    track.addCue(cue);
    expect(times(track)).toEqual([[11, 12]]);
    cue.startTime = 20;
    cue.endTime = 21;
    handle.offset = 2;
    expect(times(track)).toEqual([[22, 23]]);
    cue.startTime = 30;
    cue.endTime = 31;
    life.abort();
    expect(times(track)).toEqual([[30, 31]]);
  });

  it("leaves the captions alone under a signal that has already aborted", () => {
    const { root, track } = bare();
    track.addCue(new VTTCue(1, 2, "One"));
    const mode = track.mode;
    const handle = enhanceVideo(root, { offset: 1, signal: AbortSignal.abort() });
    expect(root.querySelector('[data-part="bar"]')).toBeNull();
    expect(times(track)).toEqual([[1, 2]]);
    expect(track.mode).toBe(mode);
    expect(Object.hasOwn(track, "addCue")).toBe(false);
    track.addCue(new VTTCue(5, 6, "Two"));
    handle.offset = 3;
    expect(times(track)).toEqual([
      [1, 2],
      [5, 6],
    ]);
  });

  it("moves no caption on an offset set after its signal aborts", () => {
    const { root, track } = bare();
    track.addCue(new VTTCue(1, 2, "One"));
    const handle = enhanceVideo(root, { offset: 1, signal: life.signal });
    expect(times(track)).toEqual([[2, 3]]);
    life.abort();
    handle.offset = 3;
    expect(times(track)).toEqual([[1, 2]]);
  });

  it("loads nothing on a load() after its signal aborts", async () => {
    const { video, handle } = await pane();
    const before = video.currentSrc;
    const next = await sample();
    life.abort();
    handle.load(next, 5);
    await new Promise((r) => setTimeout(r, 100));
    expect(video.currentSrc).toBe(before);
    expect(handle.position).toBe(0);
  });

  it("moves a script-built track created after it starts", async () => {
    const root = document.createElement("div");
    root.className = "cp-video";
    const video = document.createElement("video");
    root.append(video);
    document.body.append(root);
    enhanceVideo(root, { offset: 1, signal: life.signal });
    const added = new Promise((resolve) => {
      video.textTracks.addEventListener("addtrack", resolve, { once: true });
    });
    const track = video.addTextTrack("subtitles", "English", "en");
    track.addCue(new VTTCue(1, 2, "One"));
    await added;
    track.addCue(new VTTCue(3, 4, "Two"));
    expect(times(track)).toEqual([
      [2, 3],
      [4, 5],
    ]);
  });

  it.skipIf(!unbounded)("moves the start of a cue with no end", () => {
    const { root, track } = bare();
    track.addCue(new VTTCue(1, Infinity, "Live"));
    track.addCue(new VTTCue(3, 4, "Two"));
    const handle = enhanceVideo(root, { signal: life.signal });
    handle.offset = 2;
    expect(times(track)).toEqual([
      [3, Infinity],
      [5, 6],
    ]);
  });

  it("gives a replaced track the current offset", async () => {
    const { video, handle } = await pane({ offset: 0.5 });
    await when(
      () => cues(video)[0]?.startTime === 1.5,
      [video.querySelector("track") as HTMLTrackElement, "load"],
    );
    expect(cues(video)[0]?.startTime).toBe(1.5);
    handle.offset = 1;
    video.querySelector("track")?.remove();
    const added = trackElement();
    video.append(added);
    await when(
      () => [...video.textTracks].at(-1)?.cues?.[0]?.startTime === 2,
      [added, "load"],
      [video.textTracks, "addtrack"],
    );
    expect([...video.textTracks].at(-1)?.cues?.[0]?.startTime).toBe(2);
  });

  it("pauses where it is when the app hides its pane through the handle", async () => {
    const { root, video, play, handle } = await pane();
    await userEvent.click(play);
    await when(() => video.currentTime > 0.2, [video, "timeupdate"]);
    root.hidden = true;
    handle.pause();
    expect(video.paused).toBe(true);
    const at = video.currentTime;
    expect(at).toBeGreaterThan(0.2);
    root.hidden = false;
    expect(handle.position).toBe(at);
  });

  it("pauses a video that starts playing while its pane is not shown", async () => {
    const { root, video, play } = await pane();
    const ancestor = root.parentElement as HTMLElement;
    ancestor.style.visibility = "hidden";
    try {
      let played = next(video, "play");
      play.click();
      await played;
      expect(video.paused, "a press of the button").toBe(true);
      played = next(video, "play");
      video.play().catch(() => undefined);
      await played;
      expect(video.paused, "the app's play()").toBe(true);
    } finally {
      ancestor.style.removeProperty("visibility");
    }
  });

  it("leaves the next owner's playback alone on a pause() after its signal aborts", async () => {
    const { root, video, handle } = await pane();
    life.abort();
    const owner = new AbortController();
    try {
      enhanceVideo(root, { signal: owner.signal });
      await video.play();
      handle.pause();
      expect(video.paused).toBe(false);
    } finally {
      owner.abort();
    }
  });

  it("starts a new source from where the old one was", async () => {
    const { video, handle } = await pane();
    await seeked(video, 7.5);
    const first = await sample();
    let log = lengthless(video, "loadedmetadata");
    let moved = seekEnd(video);
    handle.load(first);
    await moved;
    expect(video.currentSrc).toBe(first);
    expect(log.writes, "one seek, at the metadata").toEqual([[7.5, "loadedmetadata"]]);
    expect(video.currentTime).toBeCloseTo(7.5, 1);
    log = lengthless(video, "loadedmetadata");
    moved = seekEnd(video);
    handle.load(await sample(), 3);
    await moved;
    expect(log.writes, "one seek, at the metadata").toEqual([[3, "loadedmetadata"]]);
    expect(video.currentTime).toBeCloseTo(3, 1);
    expect(video.paused, "a paused video stays paused").toBe(true);
  });

  type Phase = "load" | "loadedmetadata" | "loadeddata" | "canplay";
  type Span = readonly [number, number];
  const PHASES: readonly Phase[] = ["load", "loadedmetadata", "loadeddata", "canplay"];

  /** Gives `video` a 0 length until `known`, as WebKit's GStreamer backend
   *  can (video.ts load()), or with `unbounded` an unbounded one seekable to 0.
   *  `withheld` sets preload="metadata" and holds the data until play(): fetch
   *  "idle" by the metadata, "suspend" in a later task, still "loading"; or
   *  "none" sets preload="none" and holds the metadata too. `ranges` gives `seekable` for each
   *  phase after load, the browser's own where it gives none. Logs each seek
   *  and play() with its phase; armed before load(), so each phase turns first. */
  function lengthless(
    video: HTMLVideoElement,
    known: Phase | undefined,
    {
      unbounded = false,
      withheld,
      ranges,
    }: {
      unbounded?: boolean;
      withheld?: "idle" | "suspend" | "loading" | "none";
      ranges?: (phase: Phase) => readonly Span[] | undefined;
    } = {},
  ): { writes: [number, Phase][]; plays: Phase[] } {
    if (withheld !== undefined) {
      video.preload = withheld === "none" ? "none" : "metadata";
    }
    const own = HTMLMediaElement.prototype;
    const duration = Object.getOwnPropertyDescriptor(own, "duration")?.get;
    const seekable = Object.getOwnPropertyDescriptor(own, "seekable")?.get;
    const time = Object.getOwnPropertyDescriptor(own, "currentTime");
    let requested = false;
    const held: string[] = [];
    const release = (): void => {
      if (!requested) {
        requested = true;
        for (const type of held.splice(0)) {
          video.dispatchEvent(new Event(type));
        }
      }
    };
    const log = { writes: [] as [number, Phase][], plays: [] as Phase[] };
    const holds = (type: string): boolean =>
      withheld !== undefined && !requested && (type !== "loadedmetadata" || withheld === "none");
    for (const type of ["suspend", "loadedmetadata", "loadeddata", "canplay", "canplaythrough"]) {
      video.addEventListener(
        type,
        (e) => {
          if (e.isTrusted && (type === "suspend" || holds(type))) {
            e.stopImmediatePropagation();
            if (type !== "suspend") {
              held.push(type);
            }
          }
        },
        { capture: true },
      );
    }
    let idle = false;
    const network = Object.getOwnPropertyDescriptor(own, "networkState")?.get;
    Object.defineProperty(video, "networkState", {
      configurable: true,
      get: (): number => {
        if (network?.call(video) === HTMLMediaElement.NETWORK_EMPTY) {
          return HTMLMediaElement.NETWORK_EMPTY;
        }
        return idle ? HTMLMediaElement.NETWORK_IDLE : HTMLMediaElement.NETWORK_LOADING;
      },
    });
    const suspend = (): void => {
      idle = true;
      video.dispatchEvent(new Event("suspend"));
    };
    if (withheld === "idle") {
      video.addEventListener("loadedmetadata", suspend, { capture: true, once: true });
    } else if (withheld === "suspend") {
      video.addEventListener(
        "loadedmetadata",
        () => {
          const task = new MessageChannel();
          task.port1.onmessage = suspend;
          task.port2.postMessage(undefined);
        },
        { once: true },
      );
    }
    let phase: Phase = "load";
    let length = false;
    for (const type of PHASES.slice(1)) {
      video.addEventListener(type, () => {
        if (PHASES.indexOf(type) > PHASES.indexOf(phase)) {
          phase = type;
        }
        length ||= type === known;
      });
    }
    const zero = (): boolean => phase !== "load" && !length;
    const none = { length: 1, start: () => 0, end: () => 0 } as unknown as TimeRanges;
    const given = (): readonly Span[] | undefined =>
      phase === "load" ? undefined : ranges?.(phase);
    Object.defineProperty(video, "duration", {
      configurable: true,
      get: (): number => (zero() ? (unbounded ? Infinity : 0) : (duration?.call(video) as number)),
    });
    Object.defineProperty(video, "seekable", {
      configurable: true,
      get: (): TimeRanges => {
        const spans = given();
        if (spans !== undefined) {
          return {
            length: spans.length,
            start: (i: number) => spans[i]?.[0] ?? Number.NaN,
            end: (i: number) => spans[i]?.[1] ?? Number.NaN,
          } as TimeRanges;
        }
        return unbounded && zero() ? none : (seekable?.call(video) as TimeRanges);
      },
    });
    Object.defineProperty(video, "currentTime", {
      configurable: true,
      get: (): number => time?.get?.call(video) as number,
      set: (at: number) => {
        log.writes.push([at, phase]);
        const spans = given();
        if (spans === undefined) {
          time?.set?.call(video, zero() ? 0 : at);
          return;
        }
        // A seek outside every range goes to the nearest place one holds, and
        // with none it is abandoned (https://html.spec.whatwg.org/multipage/media.html#dom-media-seek).
        const near = spans.map(([start, end]) => Math.min(end, Math.max(start, at)));
        if (near.length > 0) {
          time?.set?.call(
            video,
            near.reduce((a, b) => (Math.abs(b - at) < Math.abs(a - at) ? b : a)),
          );
        }
      },
    });
    video.play = () => {
      log.plays.push(phase);
      const played = own.play.call(video);
      release();
      return played;
    };
    return log;
  }

  it("starts a new source where it was once a length its metadata gave as 0 loads", async () => {
    const { video, handle } = await pane();
    await seeked(video, 7.5);
    const log = lengthless(video, "loadeddata");
    const done = seekEnd(video);
    handle.load(await sample());
    await done;
    expect(log.writes, "one seek, once the length is known").toEqual([[7.5, "loadeddata"]]);
    expect(log.plays, "a paused video stays paused").toEqual([]);
    expect(handle.position).toBeCloseTo(7.5, 1);
  });

  it("starts a new source where it was once a length its metadata gave as 0 is known at canplay", async () => {
    const { video, handle } = await pane();
    await seeked(video, 7.5);
    const log = lengthless(video, "canplay");
    const done = seekEnd(video);
    handle.load(await sample());
    await done;
    expect(log.writes, "one seek, once the length is known").toEqual([[7.5, "canplay"]]);
    expect(log.plays, "a paused video stays paused").toEqual([]);
    expect(handle.position).toBeCloseTo(7.5, 1);
  });

  it("starts a new source where it was once a seekable end its metadata gave as 0 loads", async () => {
    const { video, handle } = await pane();
    await seeked(video, 7.5);
    const log = lengthless(video, "loadeddata", { unbounded: true });
    const done = seekEnd(video);
    handle.load(await sample());
    await done;
    expect(log.writes, "one seek, once the length is known").toEqual([[7.5, "loadeddata"]]);
    expect(handle.position).toBeCloseTo(7.5, 1);
  });

  it("plays a new source that holds its metadata until playback is asked for, from where the video was", async () => {
    const { video, play, handle } = await pane();
    await playingAt(video, play, 3);
    const log = lengthless(video, "loadedmetadata", { withheld: "none" });
    const source = await sample();
    const landed = landing(video, source);
    const from = video.currentTime;
    handle.load(source);
    await playsFrom(video, landed, from);
    expect(log.plays, "one play(), at load()").toEqual(["load"]);
    expect(log.writes, "one seek, at the metadata").toEqual([[from, "loadedmetadata"]]);
  });

  for (const withheld of ["idle", "suspend", "loading"] as const) {
    it(`asks a 0-length source for playback at load() when it holds its data until asked (${withheld})`, async () => {
      const { video, play, handle } = await pane();
      await playingAt(video, play, 3);
      const log = lengthless(video, "loadeddata", { withheld });
      const source = await sample();
      const landed = landing(video, source);
      // Read in load()'s own task, where the playing clip's position holds still.
      const from = video.currentTime;
      handle.load(source);
      await playsFrom(video, landed, from);
      expect(log.plays, "one play(), at load()").toEqual(["load"]);
      expect(log.writes, "one seek, once the length is known").toEqual([[from, "loadeddata"]]);
    });
  }

  for (const withheld of ["idle", "suspend"] as const) {
    it(`keeps a paused video paused while a 0-length source holds its data (${withheld})`, async () => {
      const { video, handle } = await pane();
      await seeked(video, 7.5);
      const log = lengthless(video, "loadeddata", { withheld });
      handle.load(await sample());
      // Armed after load(), so each wait ends once the module's own listener ran.
      await metadata(video);
      if (video.networkState !== HTMLMediaElement.NETWORK_IDLE) {
        await next(video, "suspend");
      }
      expect(log.writes, "no seek before the data comes").toEqual([]);
      const moved = seekEnd(video);
      await video.play();
      await moved;
      expect(log.plays, "only the app's own play()").toEqual(["loadedmetadata"]);
      expect(log.writes, "the move once the app plays").toEqual([[7.5, "loadeddata"]]);
      expect(handle.position).toBeGreaterThanOrEqual(7.5);
    });
  }

  /** Resolves at the next `type`, armed at the first loadedmetadata; called
   *  after load(), so the module's own listener for `type` runs first. */
  function afterModule(video: HTMLVideoElement, type: string): Promise<unknown> {
    return new Promise((resolve) => {
      video.addEventListener(
        "loadedmetadata",
        () => {
          video.addEventListener(type, resolve, { once: true });
        },
        { once: true },
      );
    });
  }

  it("moves a new source once its seekable range comes after its length", async () => {
    const { video, handle } = await pane();
    await seeked(video, 7.5);
    const log = lengthless(video, "loadeddata", {
      ranges: (phase) => (phase === "canplay" ? undefined : []),
    });
    handle.load(await sample());
    const ready = afterModule(video, "canplay");
    await ready;
    if (video.seeking) {
      await seekEnd(video);
    }
    expect(log.writes, "one seek, once a range is seekable").toEqual([[7.5, "canplay"]]);
    expect(video.currentTime).toBeCloseTo(7.5, 1);
  });

  const full = (phase: Phase): readonly Span[] | undefined =>
    phase === "canplay" ? undefined : [];
  const seekableCases: readonly {
    name: string;
    known: Phase | undefined;
    unbounded?: boolean;
    ranges: (phase: Phase) => readonly Span[] | undefined;
    at: Phase;
    landed: number;
  }[] = [
    {
      name: "a range ending before it at the first frame's data, the whole clip at canplay",
      known: "loadeddata",
      ranges: (phase) => (phase === "canplay" ? undefined : [[0, 1]]),
      at: "canplay",
      landed: 7.5,
    },
    {
      name: "disjoint ranges that leave it out until canplay",
      known: "loadedmetadata",
      ranges: (phase) =>
        phase === "canplay"
          ? undefined
          : [
              [0, 2],
              [9, 12],
            ],
      at: "canplay",
      landed: 7.5,
    },
    {
      name: "disjoint ranges, the middle one holding it, at its metadata",
      known: "loadedmetadata",
      ranges: () => [
        [0, 2],
        [6, 9],
        [10, 12],
      ],
      at: "loadedmetadata",
      landed: 7.5,
    },
    {
      name: "no range until canplay though its metadata gives the length",
      known: "loadedmetadata",
      ranges: full,
      at: "canplay",
      landed: 7.5,
    },
    {
      name: "an unbounded length and no range at its metadata",
      known: "loadeddata",
      unbounded: true,
      ranges: (phase) => (phase === "loadedmetadata" ? [] : undefined),
      at: "loadeddata",
      landed: 7.5,
    },
    {
      name: "an unbounded length whose first range ends before it, the whole clip at canplay",
      known: "canplay",
      unbounded: true,
      ranges: (phase) => (phase === "canplay" ? undefined : [[0, 1]]),
      at: "canplay",
      landed: 7.5,
    },
    {
      name: "a length that stays unbounded, a range holding it from the first frame's data",
      known: undefined,
      unbounded: true,
      ranges: (phase) => (phase === "loadedmetadata" ? [[0, 1]] : [[0, 12]]),
      at: "loadeddata",
      landed: 7.5,
    },
    {
      name: "a range still ending before it at canplay, the nearest place it holds",
      known: "loadedmetadata",
      ranges: () => [[0, 1]],
      at: "canplay",
      landed: 1,
    },
  ];
  for (const { name, known, unbounded, ranges, at, landed } of seekableCases) {
    it(`moves a new source once a seekable range holds its place: ${name}`, async () => {
      const { video, handle } = await pane();
      await seeked(video, 7.5);
      const log = lengthless(video, known, { unbounded: unbounded ?? false, ranges });
      handle.load(await sample());
      await afterModule(video, "canplay");
      if (video.seeking) {
        await seekEnd(video);
      }
      expect(log.writes, "one seek, once a range holds the place").toEqual([[7.5, at]]);
      expect(video.currentTime, "where the browser's seek landed").toBeCloseTo(landed, 1);
      expect(log.plays, "a paused video stays paused").toEqual([]);
      expect(Number.isFinite(video.duration), "whether a length is known").toBe(
        known !== undefined,
      );
    });
  }

  for (const type of ["progress", "durationchange", "timeupdate"]) {
    it(`moves a new source once a seekable range that grows by its ${type} holds its place`, async () => {
      const { video, handle } = await pane();
      await seeked(video, 7.5);
      let grown = false;
      const log = lengthless(video, "loadedmetadata", {
        withheld: "idle",
        ranges: () => (grown ? [[0, 12]] : []),
      });
      handle.load(await sample());
      await metadata(video);
      expect(log.writes, "no seek before a range holds the place").toEqual([]);
      grown = true;
      const moved = seekEnd(video);
      video.dispatchEvent(new Event(type));
      expect(log.writes, `one seek, at the ${type}`).toEqual([[7.5, "loadedmetadata"]]);
      await moved;
      expect(video.currentTime).toBeCloseTo(7.5, 1);
    });
  }

  // WebKit fires no event for an append that leaves the ready state at
  // HAVE_METADATA (measured), so there the move waits, as the docs say.
  it.skipIf(server.browser === "webkit")(
    "moves a stream with no end once an append at a later offset holds its place",
    async () => {
      const { video, handle } = await pane();
      const [init, media] = await segments();
      const stream = new MediaSource();
      const log = seeks(video);
      const open = new Promise((resolve) => {
        stream.addEventListener("sourceopen", resolve, { once: true });
      });
      handle.load(objectUrl(stream), 30);
      await open;
      stream.duration = Infinity;
      const buffer = stream.addSourceBuffer('video/webm; codecs="vp9"');
      const append = (data: Uint8Array<ArrayBuffer>): Promise<unknown> => {
        const done = new Promise((resolve) => {
          buffer.addEventListener("updateend", resolve, { once: true });
        });
        buffer.appendBuffer(data);
        return done;
      };
      const loaded = metadata(video);
      await append(init);
      await loaded;
      expect(log, "no seek while nothing is seekable").toEqual([]);
      buffer.timestampOffset = 30;
      const moved = seekEnd(video);
      await append(media);
      expect(video.duration, "the stream still has no end").toBe(Infinity);
      await moved;
      expect(log).toEqual([30]);
      expect(video.seeking).toBe(false);
      expect(video.currentTime).toBeCloseTo(30, 0);
    },
  );

  it("keeps a failed source's place for the next load(), moving nothing after the failure", async () => {
    const { video, handle } = await pane();
    await seeked(video, 7.5);
    let grown = false;
    const log = lengthless(video, "loadedmetadata", {
      withheld: "idle",
      ranges: () => (grown ? [[0, 12]] : []),
    });
    handle.load(await sample());
    await metadata(video);
    Object.defineProperty(video, "error", {
      configurable: true,
      get: () => ({ code: MediaError.MEDIA_ERR_DECODE }),
    });
    video.dispatchEvent(new Event("error"));
    grown = true;
    video.dispatchEvent(new Event("progress"));
    expect(log.writes, "no seek on the failed source").toEqual([]);
    Reflect.deleteProperty(video, "error");
    const moved = seekEnd(video);
    handle.load(await sample());
    await moved;
    expect(log.writes, "one seek, to the failed source's place").toEqual([[7.5, "loadedmetadata"]]);
  });

  it("moves to its place the source a host loads in a capture listener of the old one's metadata", async () => {
    const { root, video, handle } = await pane();
    const [a, b] = [await sample(), await sample()];
    root.addEventListener(
      "loadedmetadata",
      () => {
        handle.load(b, 7.5);
      },
      { capture: true, once: true },
    );
    const log = seeks(video);
    const release = [late(video, "loadeddata"), late(video, "canplay")];
    const landed = seekEnd(video);
    handle.load(a);
    await landed;
    expect(log).toEqual([7.5]);
    expect(video.currentSrc).toBe(b);
    expect(video.seeking).toBe(false);
    expect(video.currentTime).toBeCloseTo(7.5, 1);
    for (const r of release) {
      r();
    }
  });

  const personSeeks: readonly {
    how: string;
    act: (seek: HTMLInputElement) => Promise<void>;
    to: number;
  }[] = [
    {
      how: "on the bar",
      act: (seek) => {
        seek.value = "2";
        seek.dispatchEvent(new Event("change", { bubbles: true }));
        return Promise.resolve();
      },
      to: 2,
    },
    {
      how: "by keys",
      act: async (seek) => {
        seek.focus();
        await userEvent.keyboard("{Home}");
      },
      to: 0,
    },
  ];
  for (const { how, act, to } of personSeeks) {
    it(`keeps a seek the person makes ${how} before a playing video's new source moves, and plays on`, async () => {
      const { video, play, seek, handle } = await pane();
      await playingAt(video, play, 3);
      const log = lengthless(video, "loadedmetadata", { ranges: () => [[0, 5]] });
      handle.load(await sample(), 9);
      // The browser's canplay is held, so the module sees it only once the
      // person has sought, whichever comes first.
      const ready = new Promise<void>((resolve) => {
        video.addEventListener(
          "canplay",
          (e) => {
            e.stopImmediatePropagation();
            resolve();
          },
          { capture: true, once: true },
        );
      });
      await metadata(video);
      await act(seek);
      await ready;
      video.dispatchEvent(new Event("canplay"));
      expect(
        log.writes.map(([at]) => at),
        "the person's seek alone",
      ).toEqual([to]);
      if (video.seeking) {
        await seekEnd(video);
      }
      expect(video.currentTime, "where the person sought").toBeCloseTo(to, 0);
      expect(log.plays, "one play(), at load()").toEqual(["load"]);
      await advancing(video);
    });
  }

  it("keeps a video paused whose pane the app hid through the handle while its 0-length source loaded", async () => {
    const { root, video, play, handle } = await pane();
    await playingAt(video, play, 3);
    const log = lengthless(video, "loadeddata");
    const ready = afterModule(video, "canplay");
    const hidden = new Promise<void>((resolve) => {
      video.addEventListener(
        "loadedmetadata",
        () => {
          root.hidden = true;
          handle.pause();
          root.hidden = false;
          resolve();
        },
        { once: true },
      );
    });
    handle.load(await sample());
    await hidden;
    await ready;
    expect(log.plays, "only the play() at load()").toEqual(["load"]);
    expect(video.paused).toBe(true);
  });

  it("keeps a video paused whose pane the app hides through the handle in the task its 0-length source's data comes", async () => {
    const { root, video, play, handle } = await pane();
    await playingAt(video, play, 3);
    const log = lengthless(video, "loadeddata");
    const hidden = new Promise<void>((resolve) => {
      video.addEventListener(
        "loadeddata",
        () => {
          root.hidden = true;
          handle.pause();
          root.hidden = false;
          resolve();
        },
        { once: true },
      );
    });
    handle.load(await sample());
    const ready = afterModule(video, "canplay");
    await hidden;
    await ready;
    expect(log.plays, "only the play() at load()").toEqual(["load"]);
    expect(video.paused).toBe(true);
  });

  it("asks nothing of a new source while an ancestor's visibility hides the pane", async () => {
    const { root, video, play, handle } = await pane();
    await playingAt(video, play, 3);
    const log = lengthless(video, "loadedmetadata");
    const source = await sample();
    const ancestor = root.parentElement as HTMLElement;
    const ready = next(video, "canplay");
    ancestor.style.visibility = "hidden";
    try {
      expect(root.getBoundingClientRect().height, "the pane keeps its box").toBeGreaterThan(0);
      handle.load(source);
      await ready;
      expect(log.plays, "no play() for a pane that is not shown").toEqual([]);
      expect(video.paused).toBe(true);
    } finally {
      ancestor.style.removeProperty("visibility");
    }
  });

  it("keeps paused the source after a failed one loaded while the pane was closed", async () => {
    const { root, video, play, handle } = await pane();
    await playingAt(video, play, 3);
    const log = lengthless(video, "loadedmetadata");
    root.hidden = true;
    handle.load(objectUrl(new Blob(["not a video"], { type: "video/webm" })));
    root.hidden = false;
    await drawn(root, () => root.hasAttribute("data-cp-error"));
    const moved = seekEnd(video);
    handle.load(await sample());
    await moved;
    expect(log.plays, "no play() for either source").toEqual([]);
    expect(video.paused).toBe(true);
  });

  it("plays on from the start a playing video whose new source never gives its length", async () => {
    const { video, play, handle } = await pane();
    await playingAt(video, play, 3);
    const log = lengthless(video, undefined);
    const playing = next(video, "playing");
    handle.load(await sample());
    await playing;
    expect(log.writes, "no seek on a source with no length").toEqual([]);
    expect(log.plays, "one play(), at load()").toEqual(["load"]);
    expect(video.paused).toBe(false);
    await when(() => video.played.length > 0, [video, "timeupdate"]);
    expect(video.played.start(0), "playback starts at 0").toBe(0);
    expect(handle.position).toBeCloseTo(video.currentTime, 1);
  });

  it("keeps the duration and place of each source it loads", async () => {
    const { video, handle } = await pane();
    for (const at of [3, 4, 5, 6, 7]) {
      // The bar draws on the progress a source reports before its metadata.
      video.addEventListener(
        "loadstart",
        () => {
          video.dispatchEvent(new Event("progress"));
        },
        { once: true },
      );
      const moved = seekEnd(video);
      handle.load(await sample(), at);
      await moved;
      expect(video.duration, "the clip lasts 12.008 s").toBeCloseTo(12, 0);
      expect(handle.position).toBeCloseTo(at, 1);
    }
  });

  /** Errors thrown by event listeners until the returned stop is called. */
  function listenerErrors(): { errors: unknown[]; stop: () => void } {
    const errors: unknown[] = [];
    const caught = (e: ErrorEvent): void => {
      errors.push(e.error);
    };
    window.addEventListener("error", caught);
    return { errors, stop: () => window.removeEventListener("error", caught) };
  }

  it("starts at 0 a new source given an at that is not a number", async () => {
    const { video, handle } = await pane();
    await seeked(video, 7.5);
    const log = lengthless(video, "loadedmetadata");
    const { errors, stop } = listenerErrors();
    try {
      handle.load(await sample(), Number.NaN);
      await afterModule(video, "canplay");
      expect(errors, "no error from a listener").toEqual([]);
      expect(log.writes, "no seek").toEqual([]);
      expect(handle.position).toBe(0);
    } finally {
      stop();
    }
  });

  it("starts at 0 the load() that replaces one given an at that is not a number", async () => {
    const { video, handle } = await pane();
    await seeked(video, 7.5);
    const log = lengthless(video, "loadedmetadata");
    const [a, b] = [await sample(), await sample()];
    const { errors, stop } = listenerErrors();
    try {
      handle.load(a, Number.NaN);
      handle.load(b);
      await afterModule(video, "canplay");
      expect(errors, "no error from a listener").toEqual([]);
      expect(log.writes, "no seek").toEqual([]);
      expect(handle.position).toBe(0);
    } finally {
      stop();
    }
  });

  it("starts at 0 a load() given 0 for a source whose URL starts it later", async () => {
    const { video, handle } = await pane();
    const log = seeks(video);
    handle.load(`${await sample()}#t=8`, 0);
    await afterModule(video, "canplay");
    await when(() => !video.seeking, [video, "seeked"]);
    expect(log, "one seek, to 0").toEqual([0]);
    expect(await reported(video, 0)).toBe(0);
  });

  it("keeps where it starts a source given Infinity whose seekable range has no end", async () => {
    const { video, handle } = await pane();
    const log = lengthless(video, undefined, { unbounded: true, ranges: () => [[0, Infinity]] });
    const { errors, stop } = listenerErrors();
    try {
      handle.load(await sample(), Infinity);
      await afterModule(video, "canplay");
      expect(errors, "no error from a listener").toEqual([]);
      expect(log.writes, "no seek").toEqual([]);
      expect(handle.position).toBe(0);
    } finally {
      stop();
    }
  });

  it("keeps paused through readiness the new source of a paused autoplay video", async () => {
    const { video, handle } = await pane();
    video.autoplay = true;
    let plays = 0;
    video.addEventListener("play", () => {
      plays += 1;
    });
    const ready = next(video, "canplaythrough");
    handle.load(await sample());
    await ready;
    // Chromium starts an autoplay a frame after canplaythrough (measured).
    for (let i = 0; i < 3; i += 1) {
      await new Promise(requestAnimationFrame);
    }
    expect(plays, "no play event").toBe(0);
    expect(video.paused).toBe(true);
  });

  it("carries on playing a video that was playing when a new source loads", async () => {
    const { video, play, handle } = await pane();
    await userEvent.click(play);
    await when(() => video.currentTime > 0.2, [video, "timeupdate"]);
    const playing = next(video, "playing");
    handle.load(await sample());
    await playing;
    expect(video.paused).toBe(false);
    await drawn(play, () => play.getAttribute("aria-label") === "Pause");
  });

  it("moves a playing stream's video to the place and playback of the source load() gives", async () => {
    const { video, handle } = await pane();
    const canvas = document.createElement("canvas");
    const stream = canvas.captureStream();
    canvas.getContext("2d")?.fillRect(0, 0, 1, 1);
    try {
      video.srcObject = stream;
      await video.play();
      const url = await sample();
      const moved = seekEnd(video);
      handle.load(url, 4);
      await when(() => video.currentSrc === url, [video, "loadedmetadata"]);
      expect(video.srcObject).toBeNull();
      await playsFrom(video, moved, 4);
    } finally {
      for (const track of stream.getTracks()) {
        track.stop();
      }
    }
  });

  it("keeps a replaced load()'s place and playback for the call that replaced it", async () => {
    const { video, play, handle } = await pane();
    await playingAt(video, play, 1);
    const [a, b] = [await sample(), await sample()];
    const log = seeks(video);
    const landed = landing(video, b);
    handle.load(a, 4);
    handle.load(b);
    await playsFrom(video, landed, 4);
    expect(video.currentSrc).toBe(b);
    expect(log, "one seek, to the replaced call's place").toEqual([4]);
  });

  it("keeps paused the next source of a video paused while its 0-length source loaded", async () => {
    const { video, play, handle } = await pane();
    await playingAt(video, play, 3);
    const log = lengthless(video, "canplay");
    const [a, b] = [await sample(), await sample()];
    const from = video.currentTime;
    handle.load(a);
    const replaced = new Promise<void>((resolve) => {
      video.addEventListener(
        "loadedmetadata",
        () => {
          // The person presses Pause, then the app loads the next source.
          play.click();
          handle.load(b);
          resolve();
        },
        { once: true },
      );
    });
    await replaced;
    const moved = seekEnd(video);
    await moved;
    expect(video.currentSrc).toBe(b);
    expect(log.plays, "only the play() at A's load()").toEqual(["load"]);
    expect(video.paused, "the person's Pause holds").toBe(true);
    expect(video.currentTime).toBeCloseTo(from, 1);
  });

  it("resumes the place and playback a failed source had on the next load()", async () => {
    const { root, video, play, handle } = await pane();
    await playingAt(video, play, 3);
    const log = seeks(video);
    const before = video.currentTime;
    handle.load(objectUrl(new Blob(["not a video"], { type: "video/webm" })));
    await drawn(root, () => root.hasAttribute("data-cp-error"));
    expect(handle.position, "the failed source reset the element").toBeLessThan(before);
    const ready = await sample();
    const landed = landing(video, ready);
    handle.load(ready);
    await playsFrom(video, landed, before);
    expect(log, "one seek").toHaveLength(1);
    expect(log[0], "to the place at the failed load()").toBeCloseTo(before, 2);
  });

  it("resumes the playback a source that failed after its move had on the next load()", async () => {
    const { root, video, play, handle } = await pane();
    await playingAt(video, play, 1);
    handle.load(await failsMidway(), 0);
    await drawn(root, () => root.hasAttribute("data-cp-error"));
    const moved = seekEnd(video);
    handle.load(await sample());
    await moved;
    await advancing(video);
  });

  it("keeps paused the next source of a video paused before its failed source's error", async () => {
    const { root, video, play, handle } = await pane();
    await playingAt(video, play, 3);
    handle.load(objectUrl(new Blob(["not a video"], { type: "video/webm" })));
    play.click();
    await drawn(root, () => root.hasAttribute("data-cp-error"));
    const moved = seekEnd(video);
    handle.load(await sample());
    await moved;
    expect(video.paused, "the person's Pause holds").toBe(true);
  });

  it("keeps paused the next source of a failed one whose Pause press is delivered after the failure", async () => {
    const { root, video, play, handle } = await pane();
    await playingAt(video, play, 3);
    const deliver = late(video, "pause");
    handle.load(objectUrl(new Blob(["not a video"], { type: "video/webm" })));
    play.click();
    await drawn(root, () => root.hasAttribute("data-cp-error"));
    deliver();
    const moved = seekEnd(video);
    handle.load(await sample());
    await moved;
    expect(video.paused, "the person's Pause holds").toBe(true);
  });

  it("plays the next source of a failed one whose Play press is delivered after the failure", async () => {
    const { root, video, play, handle } = await pane();
    await seeked(video, 3);
    const deliver = late(video, "play");
    handle.load(objectUrl(new Blob(["not a video"], { type: "video/webm" })));
    play.click();
    await drawn(root, () => root.hasAttribute("data-cp-error"));
    deliver();
    const moved = seekEnd(video);
    handle.load(await sample());
    await moved;
    await advancing(video);
  });

  it("keeps paused the next source of a failed one the app hid through the handle before its play event came", async () => {
    const { root, video, play, handle } = await pane();
    await playingAt(video, play, 3);
    const deliver = late(video, "pause");
    handle.load(objectUrl(new Blob(["not a video"], { type: "video/webm" })));
    root.hidden = true;
    handle.pause();
    root.hidden = false;
    await drawn(root, () => root.hasAttribute("data-cp-error"));
    deliver();
    const moved = seekEnd(video);
    handle.load(await sample());
    await moved;
    expect(video.paused).toBe(true);
  });

  it("keeps paused the next source of a failed one once the app pauses through the handle", async () => {
    const { root, video, play, handle } = await pane();
    await playingAt(video, play, 3);
    handle.load(objectUrl(new Blob(["not a video"], { type: "video/webm" })));
    await drawn(root, () => root.hasAttribute("data-cp-error"));
    handle.pause();
    const moved = seekEnd(video);
    handle.load(await sample());
    await moved;
    expect(video.paused).toBe(true);
  });

  it("moves nothing on a new source once its signal aborts before the metadata", async () => {
    const { video, handle } = await pane();
    await seeked(video, 7.5);
    const log = seeks(video);
    const ready = next(video, "canplay");
    handle.load(await sample());
    life.abort();
    await ready;
    expect(log, "no seek").toEqual([]);
    expect(video.currentTime).toBe(0);
  });

  it("keeps paused a playing video's new source once its signal aborts before the metadata", async () => {
    const { video, play, handle } = await pane();
    await playingAt(video, play, 3);
    const source = await sample();
    const ready = next(video, "canplay");
    handle.load(source);
    life.abort();
    await ready;
    expect(video.paused).toBe(true);
  });

  for (const at of [3, 0]) {
    it(`keeps paused a playing video's new source once its signal aborts after its move to ${String(at)}, before playback starts`, async () => {
      const { video, play, handle } = await pane();
      await playingAt(video, play, 3);
      const source = await sample();
      const ready = next(video, "canplay");
      handle.load(source, at);
      const aborted = new Promise<void>((resolve) => {
        video.addEventListener(
          "loadedmetadata",
          () => {
            life.abort();
            resolve();
          },
          { once: true },
        );
      });
      await aborted;
      await ready;
      expect(video.paused).toBe(true);
    });
  }

  it("leaves playing a new source that started before its signal aborts", async () => {
    const { video, play, handle } = await pane();
    await playingAt(video, play, 3);
    const source = await sample();
    const playing = next(video, "playing");
    handle.load(source);
    await playing;
    await advancing(video);
    life.abort();
    expect(video.paused).toBe(false);
    await advancing(video);
  });

  it("leaves playing the host's play() after a pause, once its signal aborts before the metadata", async () => {
    const kept: PromiseLike<unknown>[] = [];
    const { video, play, handle } = await pane();
    await playingAt(video, play, 3);
    const source = await sample();
    const paused = next(video, "pause");
    handle.load(source);
    video.pause();
    await paused;
    const played = next(video, "play");
    kept.push(video.play());
    await played;
    life.abort();
    await advancing(video);
    await Promise.all(kept);
  });

  it("leaves playing the host's play() after the handle's pause(), once its signal aborts in that task", async () => {
    const kept: PromiseLike<unknown>[] = [];
    const { video, play, handle } = await pane();
    await playingAt(video, play, 3);
    handle.load(await sample());
    handle.pause();
    kept.push(video.play());
    life.abort();
    await advancing(video);
    await Promise.all(kept);
  });

  it("drops the move of a source a later load() replaced before its metadata", async () => {
    const { video, handle } = await pane();
    const [a, b] = [await sample(), await sample()];
    const ready = next(video, "canplay");
    handle.load(a, 8);
    handle.load(b, 0);
    await ready;
    expect(video.currentSrc).toBe(b);
    expect(handle.position).toBe(0);
  });

  it("drops the move of a source that failed, so the next one starts where it asks", async () => {
    const { root, video, handle } = await pane();
    handle.load(objectUrl(new Blob(["not a video"], { type: "video/webm" })), 9);
    await drawn(root, () => root.hasAttribute("data-cp-error"));
    const ready = next(video, "canplay");
    handle.load(await sample(), 0);
    await ready;
    expect(handle.position).toBe(0);
  });

  it("keeps focus on a focused seek bar while a new source loads", async () => {
    const { video, seek, handle } = await pane();
    const source = await sample();
    seek.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(handle.position).toBeCloseTo(5, 1);
    const moved = seekEnd(video);
    handle.load(source, 8);
    await moved;
    expect(document.activeElement).toBe(seek);
    expect(handle.position).toBeCloseTo(8, 1);
    expect(seek.hasAttribute("aria-disabled")).toBe(false);
  });

  it("marks the seek bar unavailable, focusable and still, until the total is known", async () => {
    const root = document.createElement("div");
    root.className = "cp-video";
    root.append(document.createElement("video"));
    document.body.append(root);
    const { position } = enhanceVideo(root, { signal: life.signal });
    expect(position).toBe(0);
    const seek = root.querySelector("input.cp-range") as HTMLInputElement;
    expect([seek.disabled, seek.getAttribute("aria-disabled")]).toEqual([false, "true"]);
    seek.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(seek);
    expect((root.querySelector("video") as HTMLVideoElement).currentTime).toBe(0);
  });

  it("marks a source that fails and turns its controls off", async () => {
    const { root, video, play, seek, handle } = await pane();
    handle.load(objectUrl(new Blob(["not a video"], { type: "video/webm" })));
    await drawn(root, () => root.hasAttribute("data-cp-error"));
    expect(video.error).not.toBeNull();
    expect([play.disabled, seek.disabled]).toEqual([true, true]);
    expect(root.hasAttribute("aria-busy")).toBe(false);
  });

  it("marks a source that failed before it starts, and clears the mark once a source loads", async () => {
    const root = document.createElement("div");
    root.className = "cp-video";
    const video = document.createElement("video");
    video.controls = true;
    root.append(video);
    document.body.append(root);
    const failed = new Promise((resolve) => {
      video.addEventListener("error", resolve, { once: true });
    });
    video.src = objectUrl(new Blob(["not a video"], { type: "video/webm" }));
    await failed;
    const handle = enhanceVideo(root, { signal: life.signal });
    const play = root.querySelector('[data-part="play"]') as HTMLButtonElement;
    const seek = root.querySelector("input.cp-range") as HTMLInputElement;
    expect(root.hasAttribute("data-cp-error")).toBe(true);
    expect(root.hasAttribute("aria-busy")).toBe(false);
    expect(play.querySelector(".cp-icon")?.getAttribute("data-cp-icon")).toBe("play");
    expect([play.disabled, seek.disabled]).toEqual([true, true]);
    handle.load(await sample());
    await metadata(video);
    expect(root.hasAttribute("data-cp-error")).toBe(false);
    expect([play.disabled, seek.disabled]).toEqual([false, false]);
  });

  it("marks a video whose every <source> fails, enhanced before the failure", async () => {
    const { root } = failingSources();
    enhanceVideo(root, { signal: life.signal });
    const { play, seek } = controls(root);
    await drawn(root, () => root.hasAttribute("data-cp-error"));
    expect(root.hasAttribute("aria-busy")).toBe(false);
    expect([play.disabled, seek.disabled]).toEqual([true, true]);
  });

  it("marks a video whose every <source> failed before it starts", async () => {
    const { root, video, source } = failingSources();
    await new Promise((resolve) => {
      source.addEventListener("error", resolve, { once: true });
    });
    await expect.poll(() => video.networkState).toBe(HTMLMediaElement.NETWORK_NO_SOURCE);
    expect(video.error).toBeNull();
    enhanceVideo(root, { signal: life.signal });
    const { play, seek } = controls(root);
    expect(root.hasAttribute("data-cp-error")).toBe(true);
    expect(root.hasAttribute("aria-busy")).toBe(false);
    expect([play.disabled, seek.disabled]).toEqual([true, true]);
  });

  it("marks a video whose one <source> has a type it cannot play, enhanced in the task that inserted it", async () => {
    const { root, source } = rejectedSource();
    const rejected = next(source, "error");
    enhanceVideo(root, { signal: life.signal });
    await rejected;
    const { play, seek } = controls(root);
    expect(root.hasAttribute("data-cp-error")).toBe(true);
    expect([play.disabled, seek.disabled]).toEqual([true, true]);
  });

  it("marks a video whose one <source> has a type it cannot play, enhanced after the rejection", async () => {
    const { root, video, source } = rejectedSource();
    await next(source, "error");
    await expect.poll(() => video.networkState).toBe(HTMLMediaElement.NETWORK_NO_SOURCE);
    enhanceVideo(root, { signal: life.signal });
    const { play, seek } = controls(root);
    expect(root.hasAttribute("data-cp-error")).toBe(true);
    expect([play.disabled, seek.disabled]).toEqual([true, true]);
  });

  it("marks a video whose one <source> has a src that does not parse, enhanced after the rejection", async () => {
    const { root, video, source } = failingSources();
    source.setAttribute("src", "http://[");
    await next(source, "error");
    await expect.poll(() => video.networkState).toBe(HTMLMediaElement.NETWORK_NO_SOURCE);
    enhanceVideo(root, { signal: life.signal });
    const { play, seek } = controls(root);
    expect(root.hasAttribute("data-cp-error")).toBe(true);
    expect([play.disabled, seek.disabled]).toEqual([true, true]);
  });

  it("marks a video at its fetched <source>'s error when the one after it is skipped", async () => {
    const { root, video, source } = failingSources();
    const after = document.createElement("source");
    after.type = "video/x-cp-unknown";
    after.src = source.src;
    video.append(after);
    const failed = next(source, "error");
    enhanceVideo(root, { signal: life.signal });
    await failed;
    const { play, seek } = controls(root);
    expect(root.hasAttribute("data-cp-error")).toBe(true);
    expect([play.disabled, seek.disabled]).toEqual([true, true]);
  });

  it("leaves a video unmarked at its first <source>'s error while a later one loads", async () => {
    const url = await sample();
    const { root, video, source } = failingSources();
    const good = document.createElement("source");
    good.type = "video/webm";
    good.src = url;
    video.append(good);
    const failed = next(source, "error");
    enhanceVideo(root, { signal: life.signal });
    const loaded = metadata(video);
    const { play, seek } = controls(root);
    await failed;
    expect(root.hasAttribute("data-cp-error")).toBe(false);
    await loaded;
    expect(root.hasAttribute("data-cp-error")).toBe(false);
    expect([play.disabled, seek.disabled]).toEqual([false, false]);
  });

  for (const mode of ["srcObject", "src"] as const) {
    it(`leaves a video given a ${mode} unmarked beside <source> children it would skip`, async () => {
      const url = await sample();
      const { root, video } = rejectedSource();
      if (mode === "srcObject") {
        const canvas = document.createElement("canvas");
        canvas.getContext("2d");
        video.srcObject = canvas.captureStream();
      } else {
        video.src = url;
      }
      enhanceVideo(root, { signal: life.signal });
      const { play, seek } = controls(root);
      expect(root.hasAttribute("data-cp-error")).toBe(false);
      expect([play.disabled, seek.disabled]).toEqual([false, false]);
    });
  }

  it("leaves a video with a good <source> unmarked when enhanced in the task that inserted it", async () => {
    const url = await sample();
    const root = document.createElement("div");
    root.className = "cp-video";
    const video = document.createElement("video");
    video.muted = true;
    const source = document.createElement("source");
    source.type = "video/webm";
    source.src = url;
    video.append(source);
    root.append(video);
    document.body.append(root);
    enhanceVideo(root, { signal: life.signal });
    const { play, seek } = controls(root);
    expect(root.hasAttribute("data-cp-error")).toBe(false);
    expect(play.disabled).toBe(false);
    await metadata(video);
    expect(root.hasAttribute("data-cp-error")).toBe(false);
    expect([play.disabled, seek.disabled]).toEqual([false, false]);
  });

  it("clears the mark once the app adds a <source> and calls load()", async () => {
    const { root, video, source } = failingSources();
    enhanceVideo(root, { signal: life.signal });
    await new Promise((resolve) => {
      source.addEventListener("error", resolve, { once: true });
    });
    await expect.poll(() => video.networkState).toBe(HTMLMediaElement.NETWORK_NO_SOURCE);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(video.networkState, "the failure has settled").toBe(HTMLMediaElement.NETWORK_NO_SOURCE);
    expect(root.hasAttribute("data-cp-error")).toBe(true);
    const next = document.createElement("source");
    next.type = "video/webm";
    next.src = await sample();
    video.append(next);
    const loaded = metadata(video);
    video.load();
    await loaded;
    const { play, seek } = controls(root);
    expect(root.hasAttribute("data-cp-error")).toBe(false);
    expect([play.disabled, seek.disabled]).toEqual([false, false]);
  });

  it("turns the controls back on as a new source starts loading", async () => {
    const { root, video, source } = failingSources();
    const handle = enhanceVideo(root, { signal: life.signal });
    await new Promise((resolve) => {
      source.addEventListener("error", resolve, { once: true });
    });
    await drawn(root, () => root.hasAttribute("data-cp-error"));
    const { play, seek } = controls(root);
    const started = new Promise((resolve) => {
      video.addEventListener(
        "loadstart",
        () => {
          resolve([root.hasAttribute("data-cp-error"), play.disabled, seek.disabled]);
        },
        { once: true },
      );
    });
    handle.load(await sample());
    expect(await started).toEqual([false, false, false]);
  });

  it("draws the seek bar from a mark that clears on loadedmetadata", async () => {
    const { root, video } = failingSources();
    enhanceVideo(root, { signal: life.signal });
    await drawn(root, () => root.hasAttribute("data-cp-error"));
    video.dispatchEvent(new Event("loadedmetadata"));
    const { play, seek } = controls(root);
    expect(root.hasAttribute("data-cp-error")).toBe(false);
    expect([play.disabled, seek.disabled]).toEqual([false, false]);
  });

  it("leaves a playing video unmarked when its caption file fails", async () => {
    const { root, video } = await pane();
    const track = trackElement();
    URL.revokeObjectURL(track.src);
    const failed = new Promise((resolve) => {
      track.addEventListener("error", resolve, { once: true });
    });
    video.querySelector("track")?.remove();
    video.append(track);
    await failed;
    expect(root.hasAttribute("data-cp-error")).toBe(false);
    expect(controls(root).play.disabled).toBe(false);
  });

  it("shows one of two caption languages when it starts as their markup goes in", async () => {
    const { root, en, ja } = twoLanguages();
    const handle = enhanceVideo(root, { signal: life.signal });
    handle.load(await sample());
    handle.offset = 2;
    const showing = (): TextTrack[] => [en, ja].filter((t) => t.mode === "showing");
    const starts = (): string =>
      showing()
        .map((t) => t.cues?.[0]?.startTime)
        .join();
    await when(() => starts() === "3", ...shown(root));
    expect(starts()).toBe("3");
  });

  it("moves the default of two languages alone, and gives every mode back once it aborts", async () => {
    const { root, video, en, ja } = twoLanguages();
    await addedTracks(video, 2);
    const before = [en.mode, ja.mode];
    const handle = enhanceVideo(root, { signal: life.signal });
    handle.load(await sample());
    handle.offset = 2;
    await when(() => ja.cues?.[0]?.startTime === 3, ...shown(root));
    const cue = ja.cues?.[0] as TextTrackCue;
    expect([en.mode, ja.mode]).toEqual(["disabled", "showing"]);
    life.abort();
    expect([en.mode, ja.mode]).toEqual(before);
    expect([cue.startTime, cue.endTime]).toEqual([1, 2]);
  });

  it("follows the track the app shows, and turns off the one it showed", async () => {
    const {
      root,
      tracks: [a, b],
    } = disabledTracks(1, 5);
    enhanceVideo(root, { offset: 1, signal: life.signal });
    expect([a?.mode, b?.mode]).toEqual(["showing", "disabled"]);
    expect(times(a as TextTrack)).toEqual([[2, 3]]);
    const cue = a?.cues?.[0] as TextTrackCue;
    (b as TextTrack).mode = "showing";
    await when(() => times(b as TextTrack)[0]?.[0] === 6, ...shown(root));
    expect(times(b as TextTrack)).toEqual([[6, 7]]);
    expect(a?.mode).toBe("disabled");
    expect([cue.startTime, cue.endTime]).toEqual([1, 2]);
  });

  it("leaves off a track the app turns off, and gives back its own times while it is off", async () => {
    const {
      root,
      tracks: [a],
    } = disabledTracks(1);
    const track = a as TextTrack;
    const list = (root.querySelector("video") as HTMLVideoElement).textTracks;
    const changed = (): Promise<unknown> =>
      new Promise((resolve) => {
        list.addEventListener("change", resolve, { once: true });
      });
    const handle = enhanceVideo(root, { offset: 1, signal: life.signal });
    expect(track.mode).toBe("showing");
    const cue = track.cues?.[0] as TextTrackCue;
    let change = changed();
    track.mode = "disabled";
    await change;
    handle.offset = 2;
    expect(track.mode).toBe("disabled");
    change = changed();
    track.mode = "showing";
    await change;
    expect([cue.startTime, cue.endTime]).toEqual([3, 4]);
    change = changed();
    track.mode = "disabled";
    await change;
    life.abort();
    expect(track.mode).toBe("disabled");
    expect([cue.startTime, cue.endTime]).toEqual([1, 2]);
  });

  it("gives back a track's own times once another becomes the caption track", async () => {
    const root = document.createElement("div");
    root.className = "cp-video";
    const video = document.createElement("video");
    root.append(video);
    document.body.append(root);
    const chapters = video.addTextTrack("chapters", "Chapters", "en");
    chapters.addCue(new VTTCue(1, 2, "Opening"));
    enhanceVideo(root, { offset: 1, signal: life.signal });
    expect(times(chapters)).toEqual([[2, 3]]);
    const added = new Promise((resolve) => {
      video.textTracks.addEventListener("addtrack", resolve, { once: true });
    });
    const subtitles = video.addTextTrack("subtitles", "English", "en");
    subtitles.addCue(new VTTCue(5, 6, "One"));
    await added;
    expect(times(chapters)).toEqual([[1, 2]]);
    expect(times(subtitles)).toEqual([[6, 7]]);
    chapters.addCue(new VTTCue(3, 4, "Middle"));
    expect(times(chapters).at(-1)).toEqual([3, 4]);
    life.abort();
    expect(times(chapters)).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(times(subtitles)).toEqual([[5, 6]]);
  });

  it("gives back the native controls and the cues' own times once its signal aborts", async () => {
    const { root, video, handle } = await pane();
    await when(
      () => cues(video).length === 2,
      [video.querySelector("track") as HTMLTrackElement, "load"],
    );
    const own = cues(video);
    handle.offset = 2;
    life.abort();
    expect(video.controls).toBe(true);
    expect(root.querySelector('[data-part="bar"]')).toBeNull();
    // The cues themselves: a track the module showed is disabled again and lists none.
    expect(own.map((c) => [c.startTime, c.endTime])).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });
});

describe("enhanceVideo captions", () => {
  const sheet = document.createElement("link");
  // Plate colours no picture, frame or control shares; paint only, so every
  // box keeps the place the shipped stylesheet gives it. Firefox drops
  // ::cue() with an argument (https://developer.mozilla.org/docs/Web/CSS/::cue#browser_compatibility),
  // so a `ja` cue is magenta there and cyan elsewhere.
  const plate = document.createElement("style");
  plate.textContent = [
    ".cp-video > video::cue { background: rgb(255 0 255); }",
    ".cp-video > video::cue(.ja) { background: rgb(0 255 255); }",
  ].join("\n");
  beforeAll(async () => {
    sheet.rel = "stylesheet";
    sheet.href = new URL("../../../css/system.css", import.meta.url).href;
    const loaded = new Promise((resolve) => {
      sheet.addEventListener("load", resolve, { once: true });
    });
    document.head.append(sheet, plate);
    await loaded;
    // Gecko keeps a cue box laid out in the fallback font after the web font
    // swaps in, so the cues are drawn on a page already set in it (measured:
    // without this load, Firefox leaves a one-line caption 10px off the edge).
    await document.fonts.load(
      `1rem ${getComputedStyle(document.documentElement).getPropertyValue("--cp-font-body")}`,
    );
  });
  afterAll(() => {
    sheet.remove();
    plate.remove();
  });

  /** `length`, --cp-space-3 by default, in CSS pixels. */
  function margin(length = "var(--cp-space-3)"): number {
    const probe = document.createElement("div");
    probe.style.paddingBlockEnd = length;
    document.body.append(probe);
    const px = Number.parseFloat(getComputedStyle(probe).paddingBlockEnd);
    probe.remove();
    return px;
  }

  async function pixels(el: HTMLElement): Promise<ImageData> {
    const shot = await page.screenshot({ element: el, base64: true, save: false });
    const blob = await (await fetch(`data:image/png;base64,${shot}`)).blob();
    const img = await createImageBitmap(blob);
    const ctx = new OffscreenCanvas(img.width, img.height).getContext("2d");
    if (ctx === null) {
      throw new Error("no 2d context");
    }
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, img.width, img.height);
  }

  /** Armed before a change: awaits `cues` all active in `track`, now or at
   *  a later cuechange, which the engine fires once it has shown them. */
  function shownCues(track: TextTrack, cues: readonly TextTrackCue[]): () => Promise<void> {
    const holds = (): boolean => cues.every((c) => [...(track.activeCues ?? [])].includes(c));
    const fired = new Promise<void>((resolve) => {
      const check = (): void => {
        if (holds()) {
          track.removeEventListener("cuechange", check);
          resolve();
        }
      };
      track.addEventListener("cuechange", check);
    });
    return () => (holds() ? Promise.resolve() : fired);
  }

  /** Armed before a change: the first resize delivery after `el` leaves the
   *  box it has now. Made and observing after the pane's own observer, which
   *  every engine then delivers first (https://github.com/w3c/csswg-drafts/issues/4518),
   *  so the pane has re-seated its cues by then. */
  function resized(el: Element): Promise<void> {
    const { width, height } = el.getBoundingClientRect();
    return new Promise((resolve) => {
      const seen = new ResizeObserver(() => {
        const box = el.getBoundingClientRect();
        if (box.width !== width || box.height !== height) {
          seen.disconnect();
          resolve();
        }
      });
      seen.observe(el);
    });
  }

  /** Armed before a mode change: the track list's next `change`, whose
   *  listeners run after the pane's own. */
  const changed = (video: HTMLVideoElement): Promise<unknown> =>
    new Promise((resolve) => {
      video.textTracks.addEventListener("change", resolve, { once: true });
    });

  const liftsArea = CSS.supports("selector(::-webkit-media-text-track-container)");

  type Hue = (r: number, g: number, b: number) => boolean;
  const magenta: Hue = (r, g, b) => Math.min(r, b) - g > 60;
  const cyan: Hue = (r, g, b) => Math.min(g, b) - r > 60;
  const plates: Hue = (r, g, b) => magenta(r, g, b) || cyan(r, g, b);

  interface Painted {
    above: number;
    below: number;
    first: number;
    /** The CSS pixels from the leftmost to the rightmost painted column. */
    wide: number;
  }

  /** The CSS pixels between the video's edges and the boxes the showing
   *  captions paint in `hue`, and the height of the topmost painted box, read
   *  off one shot. */
  async function caption(video: HTMLVideoElement, hue = plates): Promise<Painted> {
    return measured(video, await pixels(video), hue);
  }

  /** The rows and the outermost columns holding a pixel of a cue plate in
   *  `hue`, alone or blended at an edge. Nothing else in the shot carries
   *  those hues: the grey picture, a black frame, the white text, or the grey
   *  gradient Chromium draws over a full-screen video's foot. */
  function scan(shot: ImageData, hue: Hue): { rows: number[]; left: number; right: number } {
    const rows: number[] = [];
    let left = shot.width;
    let right = -1;
    for (let y = 0; y < shot.height; y++) {
      let hit = false;
      for (let x = 0; x < shot.width; x++) {
        const i = (y * shot.width + x) * 4;
        if (hue(shot.data[i] ?? 0, shot.data[i + 1] ?? 0, shot.data[i + 2] ?? 0)) {
          hit = true;
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
      }
      if (hit) {
        rows.push(y);
      }
    }
    return { rows, left, right };
  }

  function measured(video: HTMLVideoElement, shot: ImageData, hue: Hue): Painted {
    const { rows, left, right } = scan(shot, hue);
    const top = rows[0];
    const bottom = rows.at(-1);
    if (top === undefined || bottom === undefined) {
      throw new Error("no caption painted");
    }
    const scale = video.getBoundingClientRect().height / shot.height;
    const run = rows.findIndex((y, i) => y !== top + i);
    const first = run === -1 ? rows.length : run;
    return {
      above: top * scale,
      below: (shot.height - 1 - bottom) * scale,
      first: first * scale,
      wide: (right - left + 1) * scale,
    };
  }

  /** A cue's own line settings; Chromium's VTTCue has no `lineAlign`. */
  const lineOf = (cue: VTTCue): unknown[] => [cue.snapToLines, cue.line, cue.lineAlign];

  const cue = (text: string, line?: number): VTTCue => {
    const c = new VTTCue(0, 100, text);
    if (line !== undefined) {
      c.line = line;
    }
    return c;
  };

  /** An enhanced pane, its native controls off so the bar the abort gives back
   *  lifts no cue of its own, paused on a frame with each cue active. */
  async function captioned(
    cues: readonly VTTCue[],
    signal = life.signal,
  ): Promise<{ root: HTMLElement; video: HTMLVideoElement; track: TextTrack }> {
    const root = document.createElement("div");
    root.className = "cp-video";
    const video = document.createElement("video");
    video.controls = false;
    video.muted = true;
    video.preload = "auto";
    root.append(video);
    document.body.append(root);
    const track = video.addTextTrack("subtitles", "English", "en");
    track.mode = "showing";
    for (const c of cues) {
      track.addCue(c);
    }
    const handle = enhanceVideo(root, { signal });
    const loaded = new Promise((resolve) => {
      video.addEventListener("loadeddata", resolve, { once: true });
    });
    const active = shownCues(track, cues);
    handle.load(await grey());
    await loaded;
    await seeked(video, 1);
    await active();
    return { root, video, track };
  }

  /** Puts `video` in full screen from a press, as a person does. Firefox
   *  refuses a request from a page that is not the browser's focused tab
   *  (FullscreenDeniedNotFocusedTab, https://searchfox.org/firefox-main/source/dom/locales/en-US/chrome/dom/dom.properties),
   *  and another test file's page in the same browser can hold that focus for
   *  a moment, so a refused press is pressed again. */
  async function fullScreen(video: HTMLVideoElement): Promise<void> {
    const full = document.createElement("button");
    full.type = "button";
    full.textContent = "Full screen";
    let refusal: Promise<unknown> = Promise.resolve(undefined);
    full.addEventListener("click", () => {
      // Handled here, since the press's round trip outlasts the refusal and
      // a rejection unhandled until then fails the run.
      refusal = video.requestFullscreen().then(
        () => undefined,
        (refused: unknown) => refused,
      );
    });
    document.body.append(full);
    const entered = new Promise((resolve) => {
      document.addEventListener("fullscreenchange", resolve, { once: true });
    });
    // Chromium refuses a page without its window's focus, which another test
    // file's window can hold.
    await server.commands.front();
    for (let presses = 1; ; presses++) {
      await userEvent.click(full);
      const refused = await refusal;
      if (refused === undefined) {
        break;
      }
      if (presses === 3) {
        throw refused;
      }
    }
    await entered;
  }

  async function leaveFullScreen(): Promise<void> {
    const left = new Promise((resolve) => {
      document.addEventListener("fullscreenchange", resolve, { once: true });
    });
    await document.exitFullscreen();
    await left;
  }

  afterEach(async () => {
    if (document.fullscreenElement !== null) {
      await leaveFullScreen();
    }
  });

  // One test per situation: on a loaded host one screenshot can take seconds,
  // and eight of them outlast one test's time limit. The third field says
  // whether the video is the full-screen element through the read, the last
  // the margin the pane is given.
  const situations: readonly (readonly [
    string,
    (root: HTMLElement, video: HTMLVideoElement, cue: VTTCue) => Promise<void>,
    boolean,
    string,
  ])[] = [
    ["at rest", () => Promise.resolve(), false, "var(--cp-space-3)"],
    [
      "resized",
      async (root, video, c) => {
        const before = lineOf(c);
        const delivered = resized(video);
        root.style.maxInlineSize = "24rem";
        await delivered;
        // Firefox seats the cue by its line, so the line follows the height.
        expect(String(lineOf(c)) !== String(before)).toBe(!liftsArea);
      },
      false,
      "var(--cp-space-3)",
    ],
    [
      "in full screen, above the browser's own lift",
      // Chromium's full-screen controls lift the caption area on their own
      // (72px measured), so only a margin past that is the pane's.
      async (root, video) => {
        root.style.setProperty("--cp-video-caption-margin", "10rem");
        const delivered = resized(video);
        await fullScreen(video);
        await delivered;
      },
      true,
      "10rem",
    ],
    [
      "back from full screen",
      async (_, video) => {
        const entered = resized(video);
        await fullScreen(video);
        await entered;
        const left = resized(video);
        await leaveFullScreen();
        await left;
      },
      false,
      "var(--cp-space-3)",
    ],
  ];

  for (const [lines, text] of [
    ["one-line", "A caption line"],
    ["two-line", "A caption line\nand the line under it"],
  ] as const) {
    for (const [situation, arrange, full, inset] of situations) {
      it(`keeps a ${lines} caption its margin, ${inset}, off the bottom edge ${situation}`, async () => {
        const c = cue(text);
        const { root, video } = await captioned([c]);
        await arrange(root, video, c);
        const m = margin(inset);
        expect(m).toBeGreaterThan(0);
        expect((await caption(video)).below).toBeGreaterThanOrEqual(m);
        expect(document.fullscreenElement).toBe(full ? video : null);
      });
    }
  }

  it("leaves a caption the app placed on the top line where it is, uncut", async () => {
    const auto = await captioned([cue("A caption line")]);
    const lifted = await caption(auto.video);
    const height = auto.video.getBoundingClientRect().height - lifted.above - lifted.below;
    const top = cue("A caption line", 0);
    const { video } = await captioned([top]);
    const placed = await caption(video);
    expect(placed.above).toBeLessThan(1);
    // A box pushed past the top edge is clipped there, so it paints fewer rows.
    expect(video.getBoundingClientRect().height - placed.above - placed.below).toBeCloseTo(
      height,
      0,
    );
    expect([top.snapToLines, top.line]).toEqual([true, 0]);
  });

  it("leaves a placed caption uncut beside an auto one, which only a cue line lifts", async () => {
    const lone = await captioned([cue("A caption line")]);
    const height = (await caption(lone.video)).first;
    const top = cue("A caption line", 0);
    const { video } = await captioned([cue("A caption line"), top]);
    const both = await caption(video);
    expect(both.above).toBeLessThan(1);
    expect(both.first).toBeCloseTo(height, 0);
    // The caption area moves only while every caption on screen is auto-placed.
    expect(both.below >= margin()).toBe(!liftsArea);
    expect([top.snapToLines, top.line]).toEqual([true, 0]);
  });

  it("gives every caption its own line back once its signal aborts", async () => {
    const stop = new AbortController();
    const cues = [cue("A caption line"), cue("And another one")];
    const own = cues.map(lineOf);
    const { video } = await captioned(cues, stop.signal);
    expect((await caption(video)).below).toBeGreaterThanOrEqual(margin());
    stop.abort();
    expect(cues.map(lineOf)).toEqual(own);
    expect((await caption(video)).below).toBeLessThan(1);
  });

  it("lifts a seated caption the app sets back to auto, and gives its first line back on abort", async () => {
    const stop = new AbortController();
    const auto = cue("A caption line");
    const first = lineOf(auto);
    const { root, video } = await captioned([auto], stop.signal);
    expect((await caption(video)).below).toBeGreaterThanOrEqual(margin());
    // The app places the cue, then hands it back to the browser.
    auto.line = 0;
    auto.line = "auto";
    const delivered = resized(video);
    root.style.maxInlineSize = "24rem";
    await delivered;
    expect((await caption(video)).below).toBeGreaterThanOrEqual(margin());
    stop.abort();
    expect(lineOf(auto)).toEqual(first);
  });

  it("gives a removed caption its own line back and lifts the one that replaces it", async () => {
    const old = cue("A caption line");
    const own = lineOf(old);
    const { video, track } = await captioned([old]);
    track.removeCue(old);
    expect(lineOf(old)).toEqual(own);
    const next = cue("A caption line\nand the line under it");
    const active = shownCues(track, [next]);
    track.addCue(next);
    await active();
    expect((await caption(video)).below).toBeGreaterThanOrEqual(margin());
  });

  it("gives a track's captions their own line back once another track shows", async () => {
    const reference = await captioned([cue("<c.ja>Next</c>")]);
    const alone = await pixels(reference.video);
    const hue = scan(alone, cyan).rows.length > 0 ? cyan : magenta;
    const other = hue === cyan ? magenta : cyan;
    const japaneseAlone = measured(reference.video, alone, hue);
    const first = cue("A caption line that runs wide across the picture");
    const own = lineOf(first);
    const { video, track } = await captioned([first]);
    const english = await caption(video);
    expect(english.below).toBeGreaterThanOrEqual(margin());
    const next = video.addTextTrack("subtitles", "日本語", "ja");
    const ja = cue("<c.ja>Next</c>");
    next.addCue(ja);
    const switched = changed(video);
    const active = shownCues(next, [ja]);
    track.mode = "disabled";
    next.mode = "showing";
    await switched;
    await active();
    expect(lineOf(first)).toEqual(own);
    expect(track.activeCues?.length ?? 0).toBe(0);
    const shot = await pixels(video);
    const japanese = measured(video, shot, hue);
    expect(japanese.below).toBeGreaterThanOrEqual(margin());
    // Painted as the Japanese caption alone is, so no English plate is left.
    expect(Math.abs(japanese.above - japaneseAlone.above), "above").toBeLessThanOrEqual(1);
    expect(Math.abs(japanese.below - japaneseAlone.below), "below").toBeLessThanOrEqual(1);
    expect(Math.abs(japanese.wide - japaneseAlone.wide), "wide").toBeLessThanOrEqual(1);
    expect(scan(shot, other).rows.length, "no plate in the other hue").toBe(0);
  });
});

describe("enhanceVideo in a second document", () => {
  it("marks the video once the <source> the app adds fails", async () => {
    const { doc } = frame();
    const root = doc.createElement("div");
    root.className = "cp-video";
    const video = doc.createElement("video");
    video.muted = true;
    root.append(video);
    doc.body.append(root);
    enhanceVideo(root, { signal: life.signal });
    expect(root.hasAttribute("data-cp-error")).toBe(false);
    const source = doc.createElement("source");
    source.type = "video/webm";
    source.src = objectUrl(new Blob(["not a video"], { type: "video/webm" }));
    video.append(source);
    await expect.poll(() => root.hasAttribute("data-cp-error")).toBe(true);
  });
});

describe("enhanceVideo writes only what changed", () => {
  it("rewrites no bar's max or disabled state to the value it held on a timeupdate or a second error", async () => {
    const { root, video } = await pane();
    const ticks = await attributeWrites(root, () => {
      video.dispatchEvent(new Event("timeupdate"));
      video.dispatchEvent(new Event("timeupdate"));
    }, ["disabled", "max"]);
    expect(ticks).toEqual([]);
    video.dispatchEvent(new Event("error"));
    const again = await attributeWrites(root, () => {
      video.dispatchEvent(new Event("error"));
    }, ["disabled", "max"]);
    expect(again).toEqual([]);
  });
});
