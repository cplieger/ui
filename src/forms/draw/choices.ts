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

/** `changed` is called when an answer has come, with the field where nobody
 *  has answered. */
export function reads(changed: (failed?: string) => void, over: AbortSignal): Reads {
  const all = new Map<string, Read>();
  /** The fields a person has asked again for. */
  const retried = new Set<string>();
  const forget = (stand: string): void => {
    all.get(stand)?.ends.abort();
    all.delete(stand);
  };
  const listen = (stand: string, one: Read, answer: Promise<readonly Choice[]>): Promise<void> => {
    const take = (known: Known): void => {
      if (all.get(stand) === one && !over.aborted) {
        one.known = known;
        changed(known.state === undefined ? undefined : stand);
      }
    };
    return answer.then(
      (choices) => {
        take({ choices });
      },
      (error: unknown) => {
        take({ choices: [], state: "failed" });
        // One that was ended because nobody waits for it is no error.
        if (!one.ends.signal.aborted && !over.aborted) {
          reportError(error);
        }
      },
    );
  };
  return {
    of: (stand, source, now, form) => {
      const { read, by = [] } = source;
      const asked = JSON.stringify(
        by.map((name): Value => at(now, name) ?? at(form, name) ?? null),
      );
      const old = all.get(stand);
      if (old?.source === source && old.asked === asked) {
        return old.known;
      }
      forget(stand);
      const ends = new AbortController();
      const one: Read = {
        source,
        asked,
        ends,
        known: {
          choices: [],
          state: "reading",
          ...(retried.delete(stand) && { again: true as const }),
        },
      };
      all.set(stand, one);
      // One that throws has not answered either.
      const answer = new Promise<readonly Choice[]>((done) => {
        done(read(now, form, AbortSignal.any([over, ends.signal])));
      });
      void listen(stand, one, answer);
      return one.known;
    },
    again: (stand) => {
      forget(stand);
      retried.add(stand);
      changed();
    },
    only: (stands) => {
      for (const stand of all.keys()) {
        if (!stands.has(stand)) {
          forget(stand);
        }
      }
    },
  };
}
