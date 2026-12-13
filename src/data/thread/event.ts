/**
 * event.ts — `eventRow()` builds a status post's one-line row for a list
 * of messages: the status as a `.cp-state` in its tone, who did it and when,
 * worded from the app's table keyed by status code.
 * @module
 * @internal
 */

import { safely } from "../../core/safely/safely.js";
import { glyph, isTone, toneGlyph } from "../../foundations/icons/glyph.js";
import type { IconName } from "../../foundations/icons/icons.js";
import { enhanceRelativeTime } from "../relative-time/relative-time.js";
import { wordsOf, type ThreadWords } from "./words.js";

/** A status post as the row shows it; an app's events add their own facts. */
export interface ThreadEvent<C extends string = string> {
  /** The status code its words are keyed by. */
  readonly code: C;
  readonly at: Date | number;
  /** The name of who caused it, absent for a status the app posts itself. */
  readonly actor?: string;
}

/** How one status code reads. */
export interface EventWord<E> {
  /** A `data-tone`: one of the library's, or an app's own with its `icon`. */
  readonly tone: string;
  /** The state's glyph. Default: its tone's, which an app's tone lacks. */
  readonly icon?: IconName;
  readonly words: string | ((event: E) => string);
}

/** The app's table: each code its events carry, with how it reads. */
export type EventWords<E extends ThreadEvent> = {
  readonly [K in E["code"]]: EventWord<Extract<E, { readonly code: K }>>;
};

export interface EventRowOptions<E extends ThreadEvent> {
  readonly events: EventWords<E>;
  readonly words?: ThreadWords;
  /** A BCP 47 language tag for the time. Default: the page's. */
  readonly locale?: string;
  /** Stops keeping the time current. */
  readonly signal?: AbortSignal;
}

/**
 * Builds `li > .cp-list-row[data-variant="event"]` for `event`: a
 * `.cp-state` in its code's tone and words, `words.eventBy` with the
 * actor's name, and a `<time>` kept current in the row's end. A code the
 * table lacks reads as `words.otherEvent`, neutral; words that throw read
 * as `words.otherEvent` in the code's own tone.
 * @throws {TypeError} for a time that is not a date, or a tone of the app's
 * own with no icon.
 */
export function eventRow<E extends ThreadEvent>(
  event: E,
  options: EventRowOptions<E>,
): HTMLLIElement {
  const ms = new Date(event.at).getTime();
  if (Number.isNaN(ms)) {
    throw new TypeError("thread: not a valid date");
  }
  const w = wordsOf(options.words);
  // The code comes from the server, so an inherited name such as
  // "constructor" must not find Object.prototype's.
  // Each entry takes the events of its own code, so the one read under
  // event.code takes event.
  const table = options.events as unknown as Readonly<Record<string, EventWord<E>>>;
  const entry: EventWord<E> = (Object.hasOwn(table, event.code)
    ? table[event.code]
    : undefined) ?? {
    tone: "neutral",
    words: w.otherEvent,
  };
  const icon = entry.icon ?? (isTone(entry.tone) ? toneGlyph(entry.tone) : undefined);
  if (icon === undefined) {
    throw new TypeError(`thread: the tone "${entry.tone}" needs an icon`);
  }
  const say = entry.words;
  const state = document.createElement("span");
  state.className = "cp-state";
  state.dataset["tone"] = entry.tone;
  state.append(
    glyph(icon),
    typeof say === "string"
      ? say
      : safely(
          () => say(event),
          () => w.otherEvent,
        ),
  );
  const line = document.createElement("p");
  line.append(state);
  if (event.actor !== undefined) {
    const by = w.eventBy(event.actor);
    // The last match, since the words before a name may hold it, as "by" holds "b".
    const at = by.lastIndexOf(event.actor);
    if (at < 0) {
      line.append(" ", by);
    } else {
      const actor = document.createElement("bdi");
      actor.dataset["part"] = "actor";
      actor.textContent = event.actor;
      line.append(" ", by.slice(0, at), actor, by.slice(at + event.actor.length));
    }
  }
  const stack = document.createElement("div");
  stack.className = "cp-cell-stack";
  stack.append(line);
  const time = document.createElement("time");
  time.dateTime = new Date(ms).toISOString();
  enhanceRelativeTime(time, {
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });
  const end = document.createElement("span");
  end.dataset["part"] = "end";
  end.append(time);
  const row = document.createElement("div");
  row.className = "cp-list-row";
  row.dataset["variant"] = "event";
  row.append(stack, end);
  const li = document.createElement("li");
  li.append(row);
  return li;
}
