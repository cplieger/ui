/**
 * video.ts — `enhanceVideo()` puts the library's controls under a native
 * `<video>`: play and pause, a seek bar with the current and total time, and
 * one caption track whose cues an offset moves, the showing caption redrawn
 * at once.
 * @module
 */

import { until, whenAborted } from "../../core/lifetime/lifetime.js";
import { isTag, isVTTCue, windowOf } from "../../core/realm/realm.js";

export interface VideoWords {
  /** The play button's name. Default "Play". */
  readonly play?: string;
  /** The play button's name while the video plays. Default "Pause". */
  readonly pause?: string;
  /** The seek bar's name. Default "Seek". */
  readonly seek?: string;
}

export interface VideoOptions {
  /** Removes the bar and the listeners, and gives back the native controls
   *  and each caption's own times and line; after it aborts, setting `offset` and
   *  `load()` do nothing. */
  readonly signal?: AbortSignal;
  /** Seconds added to every caption's times. Default 0. */
  readonly offset?: number;
  /** Seconds an arrow key moves the seek bar. Default 5. */
  readonly step?: number;
  readonly words?: VideoWords;
}

export interface Video {
  /** Seconds added to every caption's times; setting it moves every cue and
   *  redraws the showing caption. A value that is not finite is ignored. */
  offset: number;
  /** The video's current time, in seconds. */
  readonly position: number;
  /** Loads `src` in place of the video's source or stream and moves to `at`
   *  seconds once a seekable range holds it, or at canplay to the nearest held
   *  place, paused or playing. A video playing in a shown pane asks to play on,
   *  which the browser can refuse; any other stays paused. Default `at`: where
   *  the video is now, or where a call still waiting to move was going; not a
   *  number is 0. After a source failed, it plays if its last Play or Pause
   *  before the failure was Play. A source the app gives the element itself is
   *  the app's to place and play, though a move still waiting can land on it. */
  load(src: string, at?: number): void;
  /** Pauses the video, and the next `load()` with it, and hands playback to
   *  the app at once: a `video.play()` after it is the app's, which an abort
   *  leaves alone. The module does not watch the pane, so the app calls it as
   *  it hides the pane, and for any pause it makes after a source failed,
   *  which `video.pause()` does not carry to the next `load()`. */
  pause(): void;
}

const ERROR = "data-cp-error";
/** On `root` while every showing cue is auto-placed; video.css lifts the
 *  caption area only under it, so a cue the app placed is never moved. */
const AUTO_CUES = "data-cp-auto-cues";

/** m:ss, or h:mm:ss from an hour. */
function clock(seconds: number): string {
  const t = Math.max(0, Math.floor(seconds));
  const s = String(t % 60).padStart(2, "0");
  const m = Math.floor(t / 60) % 60;
  const h = Math.floor(t / 3600);
  return h > 0 ? `${String(h)}:${String(m).padStart(2, "0")}:${s}` : `${String(m)}:${s}`;
}

const isCaption = (t: TextTrack): boolean => t.kind === "subtitles" || t.kind === "captions";

/** The times a cue takes for `start` and `end`, never below 0, or undefined
 *  for a start that is not finite, which throws, or a NaN end. An unbounded
 *  end is a cue's own (`endTime` is an unrestricted double). */
function cueTimes(start: number, end: number): readonly [number, number] | undefined {
  const from = Math.max(0, start);
  const to = Math.max(0, end);
  return Number.isFinite(from) && !Number.isNaN(to) ? [from, to] : undefined;
}

/** Moves `cue`, which is in `track`, and returns the times it now has. A cue
 *  moved in place keeps its old slot in Gecko's active list, so it goes out
 *  and back in, which also reruns the engine's choice of the showing cue
 *  while the video is paused (pinned by the test "moves every cue by the
 *  offset and redraws the showing caption while paused", red in Firefox
 *  without it). */
function place(
  track: TextTrack,
  cue: TextTrackCue,
  start: number,
  end: number,
): readonly [number, number] | undefined {
  const times = cueTimes(start, end);
  if (times === undefined) {
    return undefined;
  }
  TextTrack.prototype.removeCue.call(track, cue);
  [cue.startTime, cue.endTime] = times;
  TextTrack.prototype.addCue.call(track, cue);
  return times;
}

type Times = readonly [number, number];

const carries = (cue: TextTrackCue, [start, end]: Times): boolean =>
  cue.startTime === start && cue.endTime === end;

type Line = readonly [snap: boolean, line: LineAndPositionSetting, align: LineAlignSetting];

const lineOf = (cue: VTTCue): Line => [cue.snapToLines, cue.line, cue.lineAlign];

const sameLine = (a: Line, b: Line): boolean => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

const setLine = (cue: VTTCue, [snap, line, align]: Line): void => {
  cue.snapToLines = snap;
  cue.line = line;
  cue.lineAlign = align;
};

/** A horizontal cue the browser places, as against one the app gave a line. */
const autoPlaced = (cue: TextTrackCue): cue is VTTCue =>
  isVTTCue(cue) && cue.line === "auto" && cue.vertical === "";

/** `root` is a `.cp-video` holding the `<video>`, which carries `controls`
 *  so a page with no script still plays it. */
export function enhanceVideo(root: HTMLElement, options: VideoOptions = {}): Video {
  const video = root.querySelector("video");
  if (video === null) {
    throw new Error("enhanceVideo: the root holds no <video>");
  }
  const { signal } = options;
  const listen = until(signal);
  const words = { play: "Play", pause: "Pause", seek: "Seek", ...options.words };
  const step = options.step ?? 5;
  let offset = Number.isFinite(options.offset) ? (options.offset ?? 0) : 0;
  const hadControls = video.controls;
  video.controls = false;

  const bar = document.createElement("div");
  bar.dataset["part"] = "bar";
  const play = document.createElement("button");
  play.type = "button";
  play.className = "cp-button";
  play.dataset["variant"] = "quiet";
  play.dataset["part"] = "play";
  const glyph = document.createElement("span");
  glyph.className = "cp-icon";
  glyph.setAttribute("aria-hidden", "true");
  play.append(glyph);
  const seek = document.createElement("input");
  seek.type = "range";
  seek.className = "cp-range";
  seek.min = "0";
  seek.step = "any";
  seek.value = "0";
  seek.setAttribute("aria-label", words.seek);
  const time = document.createElement("span");
  time.dataset["part"] = "time";
  bar.append(play, seek, time);
  root.append(bar);

  /** Each moved cue's own times and the times the module gave it. */
  const moved = new WeakMap<TextTrackCue, { readonly own: Times; readonly wrote: Times }>();
  /** A cue's own times: the kept ones while it carries what the module
   *  wrote, else the ones the app last gave it, since cue times are
   *  writable (https://html.spec.whatwg.org/multipage/media.html#texttrackcue). */
  const ownTimes = (cue: TextTrackCue): Times => {
    const m = moved.get(cue);
    return m !== undefined && carries(cue, m.wrote) ? m.own : [cue.startTime, cue.endTime];
  };
  /** Chromium and WebKit draw every cue in this one box, which video.css
   *  lifts; elsewhere each auto-placed cue is seated by its line. */
  const liftsArea = CSS.supports("selector(::-webkit-media-text-track-container)");
  /** Each seated cue's own line settings and the ones the module gave it. */
  const seated = new Map<VTTCue, { readonly own: Line; readonly wrote: Line }>();
  let held = false;
  let busy = video.readyState < HTMLMediaElement.HAVE_METADATA && video.currentSrc !== "";

  const total = (): number => {
    if (Number.isFinite(video.duration)) {
      return video.duration;
    }
    // A source has no seekable range before its metadata, and WebKit's
    // GStreamer backend (Linux) loses the duration of a source whose
    // `seekable` is read then: it reports 0 and refuses seeks (measured; the
    // test "keeps the duration and place of each source it loads" pins it).
    if (video.readyState < HTMLMediaElement.HAVE_METADATA) {
      return Number.NaN;
    }
    const n = video.seekable.length;
    return n > 0 ? video.seekable.end(n - 1) : Number.NaN;
  };

  const drawButton = (): void => {
    const playing = !video.paused && !video.ended;
    const name = playing ? words.pause : words.play;
    play.setAttribute("aria-label", name);
    play.dataset["cpTip"] = name;
    glyph.dataset["cpIcon"] = busy ? "spinner-arc" : playing ? "pause" : "play";
    if (busy) {
      root.setAttribute("aria-busy", "true");
    } else {
      root.removeAttribute("aria-busy");
    }
  };

  /** Until the total is known the seek bar is marked unavailable, not
   *  disabled, so a focused bar keeps focus across `load()`. */
  const unknown = (): boolean => seek.getAttribute("aria-disabled") === "true";

  const drawTime = (at: number): void => {
    const end = total();
    const known = Number.isFinite(end) && end > 0;
    seek.disabled = root.hasAttribute(ERROR);
    if (known) {
      seek.removeAttribute("aria-disabled");
    } else {
      seek.setAttribute("aria-disabled", "true");
    }
    seek.max = known ? String(end) : "0";
    if (!held) {
      seek.value = String(at);
    }
    const share = known ? Math.min(1, Math.max(0, seek.valueAsNumber / end)) : 0;
    seek.style.setProperty("--cp-range-fill", `${String(share * 100)}%`);
    const now = clock(held ? seek.valueAsNumber : at);
    time.textContent = known ? `${now} / ${clock(end)}` : now;
    seek.setAttribute("aria-valuetext", known ? `${now} of ${clock(end)}` : now);
  };

  const draw = (): void => {
    drawButton();
    drawTime(video.currentTime);
  };

  const setBusy = (on: boolean): void => {
    busy = on;
    drawButton();
  };

  /** Marks a failed source and turns its controls off until `clearError`. */
  const showError = (): void => {
    root.setAttribute(ERROR, "");
    play.disabled = true;
    busy = false;
  };

  const clearError = (): void => {
    if (!root.hasAttribute(ERROR)) {
      return;
    }
    root.removeAttribute(ERROR);
    play.disabled = false;
    seek.disabled = false;
  };

  /** The selection skips a `<source>` with no `src`, a `media` that does not
   *  match, a `src` that does not parse or a `type` the browser cannot play,
   *  before it sets `currentSrc`
   *  (https://html.spec.whatwg.org/multipage/media.html#concept-media-load-algorithm,
   *  "Process candidate"). */
  const skipped = (s: HTMLSourceElement): boolean =>
    (s.getAttribute("src") ?? "") === "" ||
    (s.media !== "" && !windowOf(s).matchMedia(s.media).matches) ||
    !URL.canParse(s.getAttribute("src") ?? "", s.baseURI) ||
    (s.type !== "" && video.canPlayType(s.type) === "");
  const sources = (): HTMLSourceElement[] => [
    ...video.querySelectorAll<HTMLSourceElement>(":scope > source"),
  ];
  /** A `<source>`'s `error` leaves `video.error` null and is queued before
   *  NETWORK_NO_SOURCE is set (https://html.spec.whatwg.org/multipage/media.html#concept-media-load-algorithm,
   *  "Failed with elements"), so it marks once no later source can be tried. */
  const failedAt = (s: HTMLSourceElement): boolean => {
    const all = sources();
    return all.includes(s) && all.slice(all.indexOf(s) + 1).every(skipped);
  };
  /** After a failed selection the video has no source. The task that
   *  inserted the video reads NETWORK_NO_SOURCE too, before a source is
   *  tried; a fetch that failed set `currentSrc`, and a selection that skips
   *  every `<source>` never sets it. A `srcObject` or `src` attribute takes
   *  the selection off the children
   *  (https://html.spec.whatwg.org/multipage/media.html#location-of-the-media-resource). */
  const sourcesFailed = (): boolean => {
    const all = sources();
    return (
      video.srcObject === null &&
      !video.hasAttribute("src") &&
      video.networkState === HTMLMediaElement.NETWORK_NO_SOURCE &&
      all.length > 0 &&
      (video.currentSrc !== "" || all.every(skipped))
    );
  };

  const seekTo = (at: number): void => {
    const end = total();
    const to = Math.max(0, Number.isFinite(end) ? Math.min(at, end) : at);
    // A non-finite currentTime throws (https://webidl.spec.whatwg.org/#es-double).
    if (Number.isFinite(to)) {
      video.currentTime = to;
    }
    drawTime(video.currentTime);
  };

  /** Tracks whose own `addCue` places a new cue at the offset. */
  const placing = new Set<TextTrack>();
  /** Tracks the module turned from disabled to showing, turned off again
   *  when they stop being the caption track. */
  const turnedOn = new Set<TextTrack>();
  /** Tracks that have been the caption track. A track is shown only the
   *  first time, so a track the app turns off stays off. */
  const seen = new WeakSet<TextTrack>();
  /** The cues the module moved in each track; a disabled track lists none. */
  const movedIn = new Map<TextTrack, Set<TextTrackCue>>();
  const record = (t: TextTrack, cue: TextTrackCue, own: Times, wrote: Times): void => {
    moved.set(cue, { own, wrote });
    const cues = movedIn.get(t) ?? new Set();
    movedIn.set(t, cues.add(cue));
  };
  /** Set by the teardown, or at once for a signal that has already aborted,
   *  so the captions are never moved after their times were given back. */
  let dead = signal?.aborted === true;

  /** The subtitles or captions track whose `<track>` is marked `default`. */
  const marked = (): TextTrack | undefined =>
    [...video.querySelectorAll<HTMLTrackElement>(":scope > track")].find(
      (e) => e.default && isCaption(e.track),
    )?.track;

  /** The track the captions use: a subtitles or captions track the app or
   *  the browser shows, else the one the module showed, else the marked one,
   *  else the first, else the first text track. */
  const captionTrack = (): TextTrack | undefined => {
    const tracks = [...video.textTracks];
    const captions = tracks.filter(isCaption);
    return (
      captions.find((t) => t.mode === "showing" && !turnedOn.has(t)) ??
      captions.find((t) => turnedOn.has(t)) ??
      marked() ??
      captions[0] ??
      tracks[0]
    );
  };

  /** Gives `cue` back its own line, unless the app has set one since. */
  const unseat = (cue: VTTCue): void => {
    const s = seated.get(cue);
    seated.delete(cue);
    if (s !== undefined && sameLine(lineOf(cue), s.wrote)) {
      setLine(cue, s.own);
    }
  };

  /** Seats an auto-placed `cue` with its box's bottom the caption margin
   *  above the video's bottom edge. Gecko moves a `center` cue up by its whole
   *  height, where the spec moves it by half (adjustBoxPosition in
   *  https://searchfox.org/mozilla-central/source/dom/media/webvtt/vtt.sys.mjs),
   *  so the line is where the box ends; the caption tests catch a change. */
  const seat = (cue: TextTrackCue): void => {
    if (!isVTTCue(cue)) {
      return;
    }
    const s = seated.get(cue);
    // A cue the app has given a line since keeps it; one set back to "auto" is
    // the browser's to place again, and keeps the line it had before the seat.
    if (!(s !== undefined && sameLine(lineOf(cue), s.wrote)) && !autoPlaced(cue)) {
      seated.delete(cue);
      return;
    }
    const h = video.clientHeight;
    const m = Number.parseFloat(
      getComputedStyle(root).getPropertyValue("--cp-video-caption-margin"),
    );
    if (!(m > 0) || h <= m) {
      unseat(cue);
      return;
    }
    const wrote: Line = [false, 100 * (1 - m / h), "center"];
    seated.set(cue, { own: s?.own ?? lineOf(cue), wrote });
    setLine(cue, wrote);
  };

  /** Seats the caption track's cues and gives back the line of every other. */
  const seatAll = (): void => {
    if (liftsArea) {
      return;
    }
    const track = captionTrack();
    for (const cue of [...seated.keys()]) {
      if (cue.track !== track) {
        unseat(cue);
      }
    }
    for (const cue of track?.cues ?? []) {
      seat(cue);
    }
  };

  const drawMark = (): void => {
    if (!liftsArea) {
      return;
    }
    const placed = [...video.textTracks].some(
      (t) =>
        isCaption(t) &&
        t.mode === "showing" &&
        [...(t.activeCues ?? [])].some((c) => !autoPlaced(c)),
    );
    root.toggleAttribute(AUTO_CUES, !placed);
  };

  /** Gives `t` back its cues' own times, its own `addCue` and its mode. */
  const release = (t: TextTrack): void => {
    for (const cue of movedIn.get(t) ?? []) {
      const m = moved.get(cue);
      // A cue the app retimed since the last move keeps the app's times.
      if (m === undefined || !carries(cue, m.wrote)) {
        continue;
      }
      if (cue.track === t && t.mode !== "disabled") {
        place(t, cue, ...m.own);
      } else {
        [cue.startTime, cue.endTime] = m.own;
      }
    }
    movedIn.delete(t);
    Reflect.deleteProperty(t, "addCue");
    Reflect.deleteProperty(t, "removeCue");
    placing.delete(t);
    if (turnedOn.delete(t)) {
      t.mode = "disabled";
    }
  };

  const applyOffset = (): void => {
    if (dead) {
      return;
    }
    if (liftsArea) {
      for (const t of video.textTracks) {
        t.addEventListener("cuechange", drawMark, listen);
      }
    }
    // A track the app turned off since keeps the mode the app gave it.
    for (const t of [...turnedOn]) {
      if (t.mode !== "showing") {
        turnedOn.delete(t);
      }
    }
    const track = captionTrack();
    for (const t of [...placing]) {
      if (t !== track) {
        release(t);
      }
    }
    if (track === undefined) {
      seatAll();
      drawMark();
      return;
    }
    if (!seen.has(track)) {
      seen.add(track);
      if (track.mode === "disabled") {
        track.mode = "showing";
        turnedOn.add(track);
      }
    }
    if (!placing.has(track)) {
      placing.add(track);
      // A cue the app adds later, such as a MediaSource window's captions,
      // fires no event.
      track.addCue = (cue: TextTrackCue): void => {
        const own = ownTimes(cue);
        const times = cueTimes(own[0] + offset, own[1] + offset);
        if (times !== undefined) {
          [cue.startTime, cue.endTime] = times;
          record(track, cue, own, times);
        }
        TextTrack.prototype.addCue.call(track, cue);
        if (!liftsArea) {
          seat(cue);
        }
      };
      track.removeCue = (cue: TextTrackCue): void => {
        if (isVTTCue(cue)) {
          unseat(cue);
        }
        TextTrack.prototype.removeCue.call(track, cue);
      };
    }
    for (const cue of [...(track.cues ?? [])]) {
      const own = ownTimes(cue);
      const wrote = place(track, cue, own[0] + offset, own[1] + offset);
      if (wrote !== undefined) {
        record(track, cue, own, wrote);
      }
    }
    seatAll();
    drawMark();
  };

  play.addEventListener(
    "click",
    () => {
      if (video.paused || video.ended) {
        // A refused play() leaves the video paused, and the button says so.
        video.play().catch(() => undefined);
        noteWant();
      } else {
        halt();
      }
    },
    listen,
  );
  // `loadedmetadata` too: a <source> added after every one failed resumes the
  // selection with no `loadstart`, which Firefox does without `video.load()`
  // (https://html.spec.whatwg.org/multipage/media.html#concept-media-load-algorithm, "Waiting").
  for (const type of ["loadstart", "loadedmetadata"]) {
    video.addEventListener(type, clearError, listen);
  }
  for (const type of ["play", "pause", "ended", "emptied"]) {
    video.addEventListener(type, drawButton, listen);
  }
  for (const type of ["timeupdate", "durationchange", "loadedmetadata", "progress", "seeked"]) {
    video.addEventListener(
      type,
      () => {
        drawTime(video.currentTime);
      },
      listen,
    );
  }
  video.addEventListener(
    "loadstart",
    () => {
      setBusy(true);
    },
    listen,
  );
  video.addEventListener(
    "waiting",
    () => {
      setBusy(true);
    },
    listen,
  );
  for (const type of ["loadedmetadata", "loadeddata", "canplay", "playing", "seeked"]) {
    video.addEventListener(
      type,
      () => {
        setBusy(false);
      },
      listen,
    );
  }
  // A <source>'s error does not bubble, and a <track>'s is no failure of the video.
  video.addEventListener(
    "error",
    (e) => {
      if (e.target === video || (isTag(e.target, "source") && failedAt(e.target))) {
        showError();
        draw();
      }
    },
    until(signal, true),
  );

  seek.addEventListener(
    "pointerdown",
    () => {
      held = true;
    },
    listen,
  );
  for (const type of ["pointerup", "pointercancel"]) {
    root.ownerDocument.addEventListener(
      type,
      () => {
        held = false;
      },
      listen,
    );
  }
  // A drag moves the fill and the time; the release seeks.
  seek.addEventListener(
    "input",
    () => {
      drawTime(unknown() ? video.currentTime : seek.valueAsNumber);
    },
    listen,
  );
  seek.addEventListener(
    "change",
    () => {
      if (unknown()) {
        drawTime(video.currentTime);
      } else {
        scrub(seek.valueAsNumber);
      }
    },
    listen,
  );
  seek.addEventListener(
    "keydown",
    (e) => {
      if (unknown()) {
        return;
      }
      const back = seek.matches(":dir(rtl)") ? "ArrowRight" : "ArrowLeft";
      const forward = back === "ArrowLeft" ? "ArrowRight" : "ArrowLeft";
      const by: Record<string, number> = {
        [back]: -step,
        [forward]: step,
        ArrowDown: -step,
        ArrowUp: step,
      };
      let to: number | undefined;
      if (e.key in by) {
        to = video.currentTime + (by[e.key] ?? 0);
      } else if (e.key === "Home") {
        to = 0;
      } else if (e.key === "End") {
        to = total();
      }
      if (to !== undefined && Number.isFinite(to)) {
        e.preventDefault();
        scrub(to);
      }
    },
    listen,
  );

  // A <track> element's cues arrive with its load, which does not bubble.
  root.addEventListener(
    "load",
    (e) => {
      if (isTag(e.target, "track")) {
        applyOffset();
      }
    },
    until(signal, true),
  );
  // The browser picks which <track> shows in a task queued before the
  // track's `addtrack` (https://html.spec.whatwg.org/multipage/media.html#honor-user-preferences-for-automatic-text-track-selection),
  // so whether to show such a track is decided again after that pick.
  video.textTracks.addEventListener(
    "addtrack",
    (e) => {
      const fromMarkup = [...video.querySelectorAll<HTMLTrackElement>(":scope > track")].some(
        (el) => el.track === e.track,
      );
      if (fromMarkup && e.track !== null) {
        seen.delete(e.track);
      }
      applyOffset();
    },
    listen,
  );
  // `change` follows a mode the app or the browser sets.
  for (const type of ["removetrack", "change"]) {
    video.textTracks.addEventListener(type, applyOffset, listen);
  }

  /** The latest load() still waiting to move. */
  let pending: { readonly stop: AbortController; readonly from: number } | undefined;
  /** A seek the person makes, which drops the move of a load() still
   *  waiting; the play it asked for stays. */
  const scrub = (at: number): void => {
    pending?.stop.abort();
    pending = undefined;
    seekTo(at);
  };
  /** The load() whose own play() is unsettled, which an abort pauses. */
  let asking: object | undefined;
  // The last Play or Pause made while no source had failed, which a load()
  // after a failure resumes: an engine can pause a failed source itself, as
  // Chromium does. It reads the live state, since a play or pause event can
  // be delivered after a later pause or the failure.
  let wants = !video.paused && !video.ended;
  const noteWant = (): void => {
    if (video.error === null) {
      wants = !video.paused && !video.ended;
    }
  };
  for (const type of ["play", "pause"]) {
    video.addEventListener(type, noteWant, listen);
  }
  // Playback has started, so the request is done; Chromium can leave its
  // promise unsettled well past `playing` (measured).
  video.addEventListener(
    "playing",
    () => {
      asking = undefined;
    },
    listen,
  );

  // An ancestor's `visibility: hidden` keeps the pane's box, and the default
  // check passes it (https://drafts.csswg.org/cssom-view/#dom-element-checkvisibility).
  const onScreen = (): boolean => root.checkVisibility({ visibilityProperty: true });
  // `wants` ignores a pause once the source has failed, so a hide or the
  // app's pause clears it here.
  const halt = (): void => {
    video.pause();
    wants = false;
    asking = undefined;
  };
  // The app's hide calls pause(); nothing watches the pane, so playback that
  // starts while it is not shown, from the button, the app or autoplay, stops.
  video.addEventListener(
    "play",
    () => {
      if (!onScreen()) {
        halt();
      }
    },
    listen,
  );
  // The seated line is a share of the video's height, which a resize or full
  // screen changes.
  const resized = liftsArea ? undefined : new ResizeObserver(seatAll);
  resized?.observe(video);

  // A source that failed before this call has already fired its error.
  if (video.error !== null || sourcesFailed()) {
    showError();
  }
  applyOffset();
  draw();

  // After the setup, so a signal that has already aborted undoes it.
  whenAborted(signal, () => {
    dead = true;
    pending?.stop.abort();
    if (asking !== undefined) {
      video.pause();
    }
    resized?.disconnect();
    bar.remove();
    root.removeAttribute(ERROR);
    root.removeAttribute(AUTO_CUES);
    root.removeAttribute("aria-busy");
    video.controls = hadControls;
    for (const t of [...placing]) {
      release(t);
    }
    for (const cue of [...seated.keys()]) {
      unseat(cue);
    }
  });

  return {
    get offset() {
      return offset;
    },
    set offset(value: number) {
      if (!dead && Number.isFinite(value)) {
        offset = value;
        applyOffset();
      }
    },
    get position() {
      return video.currentTime;
    },
    pause() {
      if (!dead) {
        halt();
      }
    },
    load(src: string, at?: number) {
      if (dead) {
        return;
      }
      const resume = video.error === null ? !video.paused && !video.ended : wants;
      // NaN, which a currentTime write refuses, starts at 0.
      const asked = at ?? pending?.from ?? video.currentTime;
      const from = asked > 0 ? asked : 0;
      // A source that failed or was replaced never fires loadedmetadata, so
      // its move would otherwise land on the next source.
      pending?.stop.abort();
      const stop = new AbortController();
      const job = { stop, from };
      pending = job;
      asking = undefined;
      const settle = (move: boolean): void => {
        pending = undefined;
        stop.abort();
        if (move) {
          seekTo(from);
        }
      };
      // A seek goes to the nearest place a seekable range holds, and none
      // makes it abandoned (https://html.spec.whatwg.org/multipage/media.html#dom-media-seek),
      // so the move waits for a length and a range holding its place.
      const holds = (): boolean => {
        const end = total();
        // An unbounded stream's last range end is no length to clamp to.
        const to = Number.isFinite(video.duration) ? Math.min(from, end) : from;
        const { seekable } = video;
        for (let i = 0; end > 0 && i < seekable.length; i += 1) {
          if (seekable.start(i) <= to && to <= seekable.end(i)) {
            return true;
          }
        }
        return false;
      };
      // WebKit's GStreamer backend reports a 0 length until the first
      // frame's data, with no durationchange (durationChanged() in
      // https://github.com/WebKit/WebKit/blob/b4c31d67eb47/Source/WebCore/platform/graphics/gstreamer/MediaPlayerPrivateGStreamer.cpp),
      // and a MediaSource append at an offset grows the range with no
      // readiness event, so each event that can grow one checks again, and
      // canplay takes the nearest place.
      let metadata = false;
      const check = (e: Event): void => {
        // A failed source keeps `pending` for the next load().
        if (video.error !== null) {
          stop.abort();
          return;
        }
        // The source this one replaced can still be dispatching its metadata,
        // as to a host that calls load() in a capture listener of it, and
        // durationchange comes before this source's loadedmetadata.
        metadata ||=
          e.type === "loadedmetadata" && video.readyState >= HTMLMediaElement.HAVE_METADATA;
        if (!metadata) {
          return;
        }
        // A seek to 0 on a fresh source would fire a needless `seeking`, but
        // a URL's fragment (#t=8) can have started it elsewhere.
        const there = from === 0 && video.currentTime === 0 && !video.seeking;
        if (there || holds()) {
          settle(!there);
        } else if (e.type === "canplay") {
          settle(total() > 0 && video.seekable.length > 0);
        }
      };
      for (const type of [
        "error",
        "loadedmetadata",
        "durationchange",
        "progress",
        "loadeddata",
        "canplay",
        "timeupdate",
      ]) {
        video.addEventListener(type, check, { signal: stop.signal });
      }
      // An assigned srcObject wins over src
      // (https://html.spec.whatwg.org/multipage/media.html#location-of-the-media-resource).
      if (video.srcObject !== null) {
        video.srcObject = null;
      }
      video.src = src;
      // Under preload="none" or "metadata" a browser can wait for playback to
      // be asked for before it fetches the metadata or the data the move
      // waits for (https://html.spec.whatwg.org/multipage/media.html#attr-media-preload).
      if (resume && onScreen()) {
        asking = job;
        const settled = (): void => {
          if (asking === job) {
            asking = undefined;
          }
        };
        video.play().then(settled, settled);
      } else {
        // A new resource can autoplay; pausing after src clears that
        // (https://html.spec.whatwg.org/multipage/media.html#internal-pause-steps).
        video.pause();
        wants = false;
      }
    },
  };
}
