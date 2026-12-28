/**
 * choices.ts — the choices a form reads from somewhere else: asked once a
 * field is shown, and again when what they hang on has another value.
 * @module
 */

import type { Choice, ReadChoices } from "./fields.js";
import { at, type Value, type Values } from "./model.js";

/** What is known of a field's choices now. */
export interface Known {
  readonly choices: readonly Choice[];
  /** Still on its way, or nobody answered. */
  readonly state?: "reading" | "failed";
  /** A person has asked again, so the button they pressed stays in view. */
  readonly again?: true;
}

/** One question. Every field that asks the same shares it. */
interface Read {
  readonly source: ReadChoices;
  readonly asked: string;
  readonly ends: AbortController;
  known: Known;
}

export interface Reads {
  /** What is known for the field at `stand`. Asks what nobody has asked yet. */
  of(stand: string, source: ReadChoices, now: Values, form: Values): Known;
  /** Asks again for one that failed. */
  again(stand: string): void;
  /** Forgets every field but these. */
  only(stands: ReadonlySet<string>): void;
}

/** `changed` is called when an answer has come, with a field where nobody
 *  has answered. Who types into what a question hangs on is given `pause`. */
export function reads(changed: (failed?: string) => void, pause: number, over: AbortSignal): Reads {
  const all = new Map<string, Read>();
  let retried: Read | undefined;
  const leave = (stand: string): void => {
    const one = all.get(stand);
    all.delete(stand);
    if (one !== undefined && ![...all.values()].includes(one)) {
      one.ends.abort();
    }
  };
  const ask = (one: Read, values: Values): void => {
    const isOver = (): boolean => one.ends.signal.aborted || over.aborted;
    if (isOver()) {
      return;
    }
    const take = (known: Known): void => {
      if (!isOver()) {
        one.known = known;
        const [failed] = [...all].find(([, read]) => read === one) ?? [];
        changed(known.state === undefined ? undefined : failed);
      }
    };
    // One that throws has not answered either.
    void new Promise<readonly Choice[]>((done) => {
      done(one.source.read(values, AbortSignal.any([over, one.ends.signal])));
    }).then(
      (choices) => {
        // What comes twice, as between two pages of an answer, is one choice.
        take({ choices: [...new Map(choices.map((choice) => [choice.value, choice])).values()] });
      },
      (error: unknown) => {
        // One that was ended because nobody waits for it is no error.
        if (!isOver()) {
          take({ choices: [], state: "failed" });
          reportError(error);
        }
      },
    );
  };
  return {
    of: (stand, source, now, form) => {
      const values = Object.fromEntries(
        (source.by ?? []).map((name): [string, Value] => [name, at(now, name) ?? at(form, name)]),
      );
      const asked = JSON.stringify(Object.values(values).map((value) => value ?? null));
      const isIt = (read: Read | undefined): boolean =>
        read?.source === source && read.asked === asked;
      const old = all.get(stand);
      if (old !== undefined && isIt(old)) {
        return old.known;
      }
      leave(stand);
      const twin = [...all.values()].find(isIt);
      if (twin !== undefined) {
        all.set(stand, twin);
        return twin.known;
      }
      const isAgain = isIt(retried);
      const one: Read = {
        source,
        asked,
        ends: new AbortController(),
        known: { choices: [], state: "reading", ...(isAgain && { again: true }) },
      };
      retried = undefined;
      all.set(stand, one);
      if (old?.source !== source) {
        ask(one, values);
      } else {
        setTimeout(() => {
          ask(one, values);
        }, pause);
      }
      return one.known;
    },
    again: (stand) => {
      retried = all.get(stand);
      for (const [other, read] of all) {
        if (read === retried) {
          leave(other);
        }
      }
      changed();
    },
    only: (stands) => {
      for (const stand of all.keys()) {
        if (!stands.has(stand)) {
          leave(stand);
        }
      }
    },
  };
}
