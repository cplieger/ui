# video

`@cplieger/ui/video`

A video under the library's controls: play and pause, a seek bar with the current and total time, and one caption track whose times an offset moves, the caption on screen redrawn the moment the offset changes. It suits a preview pane, such as checking a caption file's timing against the picture. The [text guide](../guide/text.md) says when to use it.

```html
<div class="cp-video">
  <video src="/media/intro.mp4" controls playsinline preload="metadata">
    <track kind="subtitles" src="/captions/intro.en.vtt" srclang="en" label="English" default>
  </video>
</div>
```

```ts
import { enhanceVideo } from "@cplieger/ui/video";

const video = enhanceVideo(pane, { signal: page.signal });
video.load(URL.createObjectURL(mediaSource));
offsetField.addEventListener("change", () => {
  // A signed stepper writes a typographic minus, which Number() refuses.
  video.offset = Number(offsetField.value.replace("\u2212", "-"));
});
```

- The markup plays with no script, under the browser's own controls. `enhanceVideo` turns those off and adds its bar: a quiet play and pause button named "Play" or "Pause", a `.cp-range` seek bar named "Seek" that says "0:03 of 0:12", and the times as "0:03 / 0:12", from an hour as "1:02:03". Until the total is known, the bar shows the current time alone and the seek bar is marked unavailable with `aria-disabled`: it stays still and keeps focus, so a person seeking by keys keeps their place while a new source loads.
- The button follows the video's own `play`, `pause` and `ended`, so a call to `video.play()` from the app keeps it right. While the video waits for data, the pane is `aria-busy` and the button's glyph turns. When the source fails, or every `<source>` the video lists does, before `enhanceVideo()` runs or after, the pane takes `data-cp-error` and the button and the seek bar turn off. In Chromium, a `<source>` the page's Content Security Policy or its origin refuses is skipped where no script can see it, so a video whose every source is refused that way and that is enhanced after the refusal is not marked. The app says why beside it, in a `.cp-notice`. The mark goes and the controls come back once a new source starts loading: the handle's `load()`, or `video.load()` after the app changes the `<source>` list. Chromium and WebKit load a `<source>` added after every one failed only once `video.load()` runs.
- Dragging the seek bar moves its fill and time, and the release seeks. Left and right, swapped right to left, and down and up move by `step` seconds, 5 by default. Home and End go to either end.
- The captions use the `subtitles` or `captions` track that is showing, the browser's pick or the app's, else the one whose `<track>` is marked `default`, else the first, else the first text track. The first time a disabled track becomes the caption track, the module shows it. That track stays the caption track until the app or the browser shows another, and the module turns it off again then or when the signal aborts. A track the app turns off stays off, and a track the app shows takes the offset. `offset` adds its seconds to every caption's own times, never below 0, and the caption on screen changes at once, paused or playing. A value that is not a finite number, such as `Number()` of a text it cannot read, leaves the offset and every caption as they were. A track the app replaces takes the current offset once its cues load, and a cue the app adds with `addCue()`, such as a window of captions fed beside a MediaSource, takes it as it is added. A cue's own times are the ones the app last gave it: a cue the app retimes, in its track or out of it, takes the offset from its new times. A track that stops being the caption track, as an earlier `chapters` track does once a `subtitles` track is added, gets its cues' own times back.
- The browser draws the captions itself, so they keep the person's own caption settings. With its own controls off, a browser puts a caption it places on the picture's bottom edge, so the pane lifts each such caption `--cp-space-3` above that edge, at any size and in full screen. In Chromium and Safari the caption area moves up only while every caption on screen is placed by the browser, so a caption the browser places stays on the edge while one the app placed shows beside it. In Firefox each such cue of the caption track gets a `line` that ends that far above the edge, and its own `line`, `snapToLines` and `lineAlign` come back when the cue is removed, when its track stops being the caption track and when the signal aborts. A cue the app gives a line, such as `line = 0` for the top, stays where the app put it.
- The module does not watch the pane. The app that hides it, such as by closing a tab panel, calls the handle's `pause()` as it hides it. The video pauses where it is, and the next `load()` stays paused. Playback that starts while the pane is not shown, from the button, the app's `video.play()` or `autoplay`, stops at once.
- `load(src, at)` loads a new source in place of the video's source or stream and moves to `at` seconds. By default that is where the video is now, and it is 0 when `at` is not a number. An `at` of `Infinity`, such as a live stream's `duration`, goes to the last place a seekable range holds, or stays where the source starts when that range has no end. So a stream the app starts again on reopening carries on from the same place.
- The move waits until the source has a length and a seekable range that holds the place, which a source may not have at first. WebKit on Linux can give a length of 0 at first, and a source's ranges can come in parts. A stream with no end yet waits for a range that holds the place itself.
- The module checks again at each `progress`, `durationchange`, `loadeddata`, `canplay` and `timeupdate`, so a range that grows, such as a MediaSource append at a later offset, is seen at the first of them. WebKit fires none of them for such an append while the video has no data to play at its place. There the move waits for the next one, such as a later append's `progress` or the `canplay` once the video plays.
- Once the video can play, a source whose ranges still leave the place out moves to the nearest place a range holds. A source still without a length or a range starts at 0. A seek the person makes on the bar or by keys before the move takes its place, and a playing video plays on.
- A video that was playing in a shown pane plays on, and any other stays paused. A playing video asks the new source for playback once, as `load()` is called. So a source that waits for that request before it fetches its metadata or its data, as `preload="none"` and `preload="metadata"` allow, still plays on and moves. The browser can refuse that request, as its autoplay policy can without a press, and the video then stays paused.
- A paused video, or one whose pane is not shown as `load()` is called, asks for nothing. It moves while paused once the source has the data the move needs, and a source that holds that data until playback is asked for moves once the person presses play.
- Each `load()` replaces the one before it, so a failed or replaced source moves nothing itself. A `load()` with no `at`, made before an earlier call's move, goes where that call was going. A `load()` after a source failed, as a Retry is, plays on when the last Play or Pause before the failure was Play. After a source fails, the app pauses through the handle's `pause()`. A `video.pause()` then does not change what the Retry resumes.
- When the signal aborts, a play the module asked for that has not started yet is paused. The handle's `pause()` hands playback to the app at once. A `video.play()` the app makes after it is the app's, and an abort leaves it playing.
- Only `load()` keeps the place and playback. A source the app gives the element itself, through `video.src`, `video.srcObject`, the `src` attribute or `video.load()`, is the app's to place and play. A `load()` still waiting to move can move it.
- `words` names the button and the seek bar in the app's words: `{ play, pause, seek }`.
- `signal` removes the bar and the listeners, and gives back the browser's controls and each caption's own times and line. After it aborts, setting `offset` and calling `load()` do nothing, and under a signal that has already aborted the captions are never moved.

## A stream fed by MediaSource

The module never fetches. The app owns the stream: it sets `mediaSource.duration` to the item's length, so the bar spans the whole item, and places each part it appends at its time in the item with `sourceBuffer.timestampOffset`. A seek outside what is buffered fires the video's `seeking`, where the app starts its fetch again from `video.currentTime`.

An iPhone has `ManagedMediaSource` in place of `MediaSource`, and Safari opens one only on a video that is not offered to another screen, or that names a second source for it. The example turns that offer off, there alone. TypeScript's own types leave `ManagedMediaSource` out, so the example names its type. H.264 with AAC in MP4 plays in Chrome, Edge, Firefox and Safari. Some builds of Chromium leave H.264 out, so an app asks with `isTypeSupported` for the type its server sends.

```ts
const type = 'video/mp4; codecs="avc1.64001f,mp4a.40.2"';
const kinds = globalThis as Partial<
  Record<"MediaSource" | "ManagedMediaSource", typeof MediaSource>
>;
const Source = kinds.MediaSource ?? kinds.ManagedMediaSource;
if (Source?.isTypeSupported(type) !== true) {
  throw new Error("This browser cannot play the stream.");
}
if (kinds.MediaSource === undefined) {
  pane.querySelector("video")!.disableRemotePlayback = true;
}
const source = new Source();
video.load(URL.createObjectURL(source), 0);
source.addEventListener("sourceopen", () => {
  source.duration = item.seconds;
  const buffer = source.addSourceBuffer(type);
  stream(buffer, 0);
});
pane.querySelector("video")?.addEventListener("seeking", (e) => {
  restartStreamAt((e.target as HTMLVideoElement).currentTime);
});
```
