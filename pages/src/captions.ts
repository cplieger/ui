/**
 * captions.ts: a video with its captions, and by how much they are moved: the
 * captions on the picture move at once, and nothing is saved before the
 * person says so. Loaded only by pages that have one.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { notice } from "../../src/feedback/notice/notice.js";
import { enhanceStepper } from "../../src/forms/stepper/stepper.js";
import { enhanceVideo } from "../../src/media/video/video.js";
import { picture } from "./address.js";
import { button, h, uid } from "./draw.js";
import { inputOf, type Row } from "./entry.js";
import type { Page } from "./run.js";
import { savingForm } from "./saving.js";

export interface CaptionsPart {
  readonly kind: "captions";
  readonly heading: string;
  readonly video: string;
  readonly captions: string;
  readonly lang: string;
  readonly shift: string;
  readonly none: string;
  readonly save: {
    readonly call: string;
    readonly with: Readonly<Record<string, string>>;
    readonly shift: string;
  };
}
/** What is not saved yet, and the question before it is lost. */
export interface Unsaved {
  readonly unsaved: () => boolean;
  readonly leave: () => Promise<boolean>;
  /** Throws it away, once the person said so for the whole page. */
  readonly drop: () => void;
}
/** How far captions may be moved, in seconds. */
const MOST = 600;

/** A number as the field shows it, with its sign, and back. */
const signed = (n: number): string =>
  n === 0 ? "0.00" : `${n < 0 ? "\u2212" : "+"}${Math.abs(n).toFixed(2)}`;
const textOf = (v: unknown): string => (typeof v === "string" ? v : "");
const read = (text: string): number =>
  Number(text.trim().replaceAll("\u2212", "-").replace(",", ".").replace(/^\+/, ""));

export function captions(
  page: Page,
  part: CaptionsPart,
  room: HTMLElement,
  again: () => Promise<void>,
  signal: AbortSignal,
): { readonly draw: (row: Row) => void } & Unsaved {
  const { say } = page.said;
  const video = h("video", { controls: "", playsinline: "", preload: "metadata" });
  const pane = h("div", { class: "cp-video" }, video);
  const id = uid("shift");
  const field = h("input", {
    id,
    type: "text",
    name: "shift",
    inputmode: "decimal",
    "data-min": String(-MOST),
    "data-max": String(MOST),
    "data-step": "0.1",
    "aria-describedby": `${id}-help`,
  });
  field.defaultValue = signed(0);
  const step = (steps: number, words: string, tip: string): HTMLButtonElement =>
    button(words, {
      quiet: true,
      attrs: { "data-step": String(steps), "data-cp-tip": tip },
    });
  const stepper = h(
    "div",
    { class: "cp-stepper", role: "group", "aria-labelledby": `${id}-name` },
    step(-10, say("video.second_less"), say("video.second_earlier")),
    step(-1, say("video.tenth_less"), say("video.tenth_earlier")),
    field,
    step(1, say("video.tenth_more"), say("video.tenth_later")),
    step(10, say("video.second_more"), say("video.second_later")),
  );
  const trouble = h("div", {});
  let row: Row = {};
  const player = enhanceVideo(pane, {
    signal,
    words: { play: say("video.play"), pause: say("video.pause"), seek: say("video.seek") },
  });
  const move = (): void => {
    const now = read(field.value);
    if (Number.isFinite(now)) {
      player.offset = now; // the app sends them as they were before anybody moved them
    }
  };
  field.addEventListener("input", move);
  field.addEventListener("change", move);
  page.here(() => !video.paused, signal); // who watches presses nothing

  const save = async (): Promise<void> => {
    const text = field.value;
    trouble.replaceChildren();
    const a = await page.send(
      part.save.call,
      inputOf(page, part.save, row, { [part.save.shift]: read(text) }),
    );
    if (signal.aborted) {
      return;
    }
    if (a.ok) {
      if (field.value === text) {
        guard.saved();
      } else {
        guard.saved({ shift: text }); // it was moved on meanwhile: that is still to be saved
      }
      announce(say("form.saved"));
    } else {
      trouble.replaceChildren(notice("danger", page.why(a)));
      announce(page.why(a), "assertive");
    }
    await again();
  };
  const { form, guard } = savingForm(
    page.said,
    signal,
    [
      h(
        "div",
        { class: "cp-field" },
        h("label", { class: "cp-label", for: id, id: `${id}-name` }, say("video.shift")),
        stepper,
        h("span", { class: "cp-help", id: `${id}-help` }, say("video.shift_help")),
      ),
      trouble,
    ],
    save,
    page.may(part.save.call),
  );
  // The video stands outside the form: its place is nothing to save.
  const whole = h("div", { class: "cp-panel" }, h("div", { class: "cp-stack" }, pane, form));
  form.addEventListener("reset", () => {
    setTimeout(move); // the field has its old value only after this
  });
  if (page.may(part.save.call)) {
    enhanceStepper(stepper, { signal });
  } else {
    stepper.parentElement?.remove();
  }
  const none = h("p", { class: "cp-meta" }, page.say(part.none));

  let shown = "";
  let told = "";
  return {
    unsaved: () => guard.count > 0,
    leave: () => guard.leave(),
    drop: () => {
      form.reset();
    },
    draw: (next) => {
      row = next;
      const source = picture(textOf(row[part.video]));
      const text = picture(textOf(row[part.captions]));
      if (source === undefined) {
        room.replaceChildren(none);
        return;
      }
      if (whole.parentElement !== room) {
        room.replaceChildren(whole);
      }
      if (text !== undefined && text !== told) {
        told = text;
        const lang = textOf(row[part.lang]);
        const track = h("track", { kind: "subtitles", srclang: lang, label: lang, default: "" });
        track.setAttribute("src", text);
        video.querySelector("track")?.remove();
        video.append(track);
      }
      if (source !== shown) {
        shown = source;
        player.load(source, video.currentTime);
      }
      const shift = row[part.shift];
      guard.rebase({ shift: signed(typeof shift === "number" ? shift : 0) });
      move();
    },
  };
}
