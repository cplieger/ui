/**
 * bring.ts — the other way into a new app: a backup, whose data comes back
 * before there is an account, or its settings alone right after it.
 * @module
 * @internal
 */

import type { Send } from "../../core/call/call.js";
import { draw, h, release, type Kid } from "../../core/draw/draw.js";
import { announce } from "../../feedback/announce/announce.js";
import { form, type FormOptions, type SaveAnswer } from "../../forms/draw/form.js";
import type { Values } from "../../forms/draw/model.js";
import { ask as askYes } from "../../overlays/ask/ask.js";
import { calls, type Refusal } from "../backups/calls.js";
import { kept } from "../backups/kept.js";
import { askText, UNREADABLE } from "../backups/question.js";
import type { Run, State } from "../backups/wire.js";
import { wishes, type Ending } from "../backups/wish.js";
import {
  countsText,
  endingText,
  folderChoices,
  folderOf,
  folderValue,
  moment,
  named,
  refusalText,
  whyText,
  type Names,
} from "../backups/words.js";
import type { FirstStartWords } from "./words.js";

/** The calls of storewire's `backupapi` for a new app. */
export interface SetupBackups {
  /** Sends a call below the address of `backups.setup.*`, such as
   *  `/api/backups/setup`, with the code in the header `X-Auth-Setup-Token` and
   *  no other credential. */
  readonly send: (code: string) => Send;
  /** Sends one below that of `backups.*`, for whoever has just made the account.
   *  With it a person can bring back the settings alone. */
  readonly signedIn?: Send;
  /** The app's names for what it counts and what no backup holds. */
  readonly words?: Names;
  /** How a folder is mounted, such as `-v /mnt/nas/backups:/backups/nas`. */
  readonly mount?: string;
}

/** A backup whose settings come back once there is an account. */
export interface Chosen {
  readonly run: string;
  readonly agreed: readonly string[];
  /** Such as "27 December, 02:00". */
  readonly title: string;
  /** The name of the attempt that has begun. */
  readonly attempt?: string;
}
/** How a person begins. `code` is one that the server has taken. */
export type Begun =
  | { readonly how: "fresh"; readonly code: string }
  /** The data of a backup is back, with a code of its own. */
  | { readonly how: "back" }
  | { readonly how: "settings"; readonly code: string; readonly of: Chosen };

interface WayOptions {
  readonly app: string;
  /** Prints the code. */
  readonly command: string | undefined;
  /** What the field of the code starts with. */
  readonly first: string | undefined;
  readonly backups: SetupBackups;
  /** Whether the accounts come from a backup by now. */
  readonly isRestored: () => Promise<boolean>;
  readonly words: FirstStartWords;
  readonly signal: AbortSignal;
  readonly onBegun: (begun: Begun) => void;
}

/** How often it is asked whether something is done, and after how long without
 *  that the page says what a person can do, in ms. */
const SOON_MS = 2000;
const LONG_MS = 120_000;
/** An answer that takes longer than this is waited for on the next page, in ms. */
const PATIENCE_MS = 10_000;
/** What every backup asks for in a new app, whose store is another one. */
const OTHER_STORE = "other_store";

/** Why access does not take the code of the setup. */
const isWrong = ({ code, reason }: Refusal): boolean =>
  code === "auth_setup_refused" &&
  (reason === "setup_token_invalid" || reason === "setup_token_required");
/** Somebody has set the app up meanwhile. */
const isOver = ({ code, reason }: Refusal): boolean =>
  code === "auth_setup_refused" && reason === "setup_complete";

/** Asks for the code and how to begin, and brings a backup back. */
export function askWay(host: HTMLElement, options: WayOptions): void {
  const { app, command, first, backups, isRestored, words, signal: until, onBegun } = options;
  const { words: names = {} } = backups;
  const life = new AbortController();
  const signal = AbortSignal.any([until, life.signal]);
  let code = "";
  let ask = calls(backups.send(code), signal);
  let state: State | undefined;
  let note: string | undefined;
  /** Counts what was shown, so that each begins anew. */
  let turn = 0;
  /** How the restore that this tab has asked for ended. */
  let ending: Ending | undefined;
  /** Files of today that cannot be read. */
  let lost: readonly string[] = [];
  const store = kept(() => sessionStorage, "cp-setup-wish");
  const mine = wishes({ bring: (...what) => ask.bring(...what) }, store, (how) => {
    ending = how;
  });

  const end = (begun: Begun): void => {
    store.set(undefined);
    life.abort();
    release(host);
    host.replaceChildren();
    onBegun(begun);
  };
  const show = (title: string, ...body: readonly Kid[]): void => {
    turn += 1;
    const isHere = host.contains(document.activeElement);
    draw(
      host,
      h(
        "div",
        { class: "cp-stack" },
        h("h1", { key: "title", tabindex: "-1" }, title),
        note !== undefined &&
          h(
            "div",
            {
              key: `note ${String(turn)}`,
              class: "cp-notice",
              "data-tone": "warning",
              role: "alert",
            },
            h("div", { "data-part": "body" }, h("p", null, note)),
          ),
        ...body,
      ),
    );
    note = undefined;
    if (isHere) {
      host.querySelector<HTMLElement>("h1")?.focus();
    }
  };
  const drawForm = (more: Omit<FormOptions, "signal">, data: Values): Kid =>
    h("div", {
      key: `form ${String(turn)}`,
      use: (box, own) => {
        form(box as HTMLElement, { ...more, signal: AbortSignal.any([signal, own]) }).show({
          data,
        });
      },
    });

  /** Reads how the backups stand. Gives why that was refused, or that no answer
   *  came. */
  const hear = async (): Promise<Refusal | "silent" | undefined> => {
    const reading = mine.begin();
    const came = await ask.state();
    if (came.kind === "done") {
      state = came.value;
      mine.hear(state, reading);
      return undefined;
    }
    return came.kind === "refused" ? came.refusal : "silent";
  };
  const isUnderWay = (): boolean =>
    mine.now() !== undefined || (state?.change !== undefined && state.change.ended === undefined);
  /** Goes on with a restore that was asked for before. Whether there is one. */
  const goOn = (): boolean => {
    const last = ending;
    ending = undefined;
    if (last?.how === "done") {
      end({ how: "back" });
    } else if (last !== undefined && !(last.how === "unclear" && isUnderWay())) {
      note = endingText(last).text;
      if (last.how === "refused" && last.why === "today_unreadable" && last.file !== undefined) {
        lost = [...lost, last.file];
      }
      choose().catch(reportError);
    } else if (isUnderWay()) {
      wait();
    } else {
      return false;
    }
    return true;
  };

  const whyNot = ({ code: why, reason, ...more }: Refusal): string =>
    why !== "auth_setup_refused"
      ? refusalText({ code: why, reason, ...more })
      : reason === "https_required"
        ? words.needsHttps
        : words.tooMany;
  const begin = (): void => {
    const save = async ({ values }: { readonly values: Values }): Promise<SaveAnswer> => {
      const now = turn;
      code = typeof values["code"] === "string" ? values["code"].trim() : "";
      ask = calls(backups.send(code), signal);
      const why = await hear();
      if (why === "silent") {
        return { refused: [{ text: words.silent }] };
      }
      if (why !== undefined && !isOver(why)) {
        const text = isWrong(why) ? words.wrongCode : whyNot(why);
        return { refused: [{ text, ...(isWrong(why) && { field: "code" }) }] };
      }
      if (signal.aborted || now !== turn) {
        return { saved: { data: values } };
      }
      if (why !== undefined) {
        // What makes the account finds that out too, and leads to the sign-in.
        end({ how: "fresh", code });
      } else if (await isRestored()) {
        end({ how: "back" });
      } else if (!goOn()) {
        if (values["way"] === "backup") {
          await choose();
        } else {
          end({ how: "fresh", code });
        }
      }
      return { saved: { data: values } };
    };
    show(
      words.title(app),
      drawForm(
        {
          name: words.title(app),
          fields: [
            {
              name: "code",
              label: words.code,
              kind: "text",
              format: "code",
              needed: true,
              ...(command !== undefined && { note: `${words.codeFrom} ${command}` }),
            },
            {
              name: "way",
              label: words.way,
              kind: "choice",
              needed: true,
              choices: [
                { value: "fresh", text: words.fresh },
                { value: "backup", text: words.backup },
              ],
            },
          ],
          submit: words.goOn,
          save,
        },
        { way: "fresh", ...(first !== undefined && code === "" && { code: first }) },
      ),
    );
  };

  /** What a person reads before it comes back. */
  const factsOf = (run: Run, isWhole: boolean): readonly { label: string; value: string }[] => {
    const { without = [], missing = [], asks = [] } = run;
    const now = Object.entries(state?.counts ?? {}).filter(([, n]) => n > 0);
    return [
      { label: words.made, value: [moment(run.made), whyText(run)].filter(Boolean).join(", ") },
      { label: words.version, value: run.version },
      ...(asks.includes(OTHER_STORE) ? [{ label: words.from, value: words.other }] : []),
      ...(isWhole
        ? [
            { label: words.holds, value: countsText(run.counts, names) },
            {
              label: words.replaces,
              value: [
                missing.length > 0 ? words.allBut : words.all,
                countsText(Object.fromEntries(now), names),
              ]
                .filter(Boolean)
                .join(" "),
            },
            ...(missing.length > 0 ? [{ label: words.stays, value: named(names, missing) }] : []),
            ...(without.length > 0
              ? [{ label: words.lacksThen, value: named(names, without) }]
              : []),
            {
              label: words.afterwards,
              value: [words.newCode, command].filter(Boolean).join(" "),
            },
          ]
        : [{ label: words.afterwards, value: words.accountFirst }]),
    ];
  };
  const agree = (one: string): Promise<boolean> =>
    askYes(
      one.startsWith(UNREADABLE) ? words.unreadable(one.slice(UNREADABLE.length)) : askText(one),
      { title: words.sure, confirmLabel: words.bring, tone: "danger", signal },
    );
  /** Whether a person agrees to all of `asks` that they were not asked for yet. */
  const agreeTo = async (asks: readonly string[], agreed: Set<string>): Promise<boolean> => {
    for (const one of asks.filter((other) => !agreed.has(other))) {
      if (one !== OTHER_STORE && !(await agree(one))) {
        return false;
      }
      agreed.add(one);
    }
    return true;
  };
  /** Asks for everything in `run`. Gives why nothing comes back. */
  const bring = async (run: Run): Promise<string | undefined> => {
    const agreed = new Set<string>();
    const asks = [...(run.asks ?? []), ...lost.map((file) => UNREADABLE + file)];
    for (;;) {
      if (!(await agreeTo(asks, agreed))) {
        return words.unchanged;
      }
      const target = { run: run.run, files: run.files };
      // Its answer can get lost while the state already has it.
      const beat = setInterval(() => {
        hear().catch(reportError);
      }, SOON_MS);
      const asking = mine.ask(target, [...agreed], moment(run.made), state?.change?.asked);
      const late = new Promise<"late">((over) => {
        setTimeout(() => {
          over("late");
        }, PATIENCE_MS);
      });
      const refused = await Promise.race([asking, late]);
      clearInterval(beat);
      if (refused === "late") {
        asking
          .then((why) => {
            note = why && refusalText(why);
          })
          .catch(reportError);
        return undefined;
      }
      if (refused === undefined) {
        return undefined;
      }
      if (refused.code !== "backup_not_agreed" || asks.includes(refused.reason)) {
        return refusalText(refused);
      }
      asks.push(refused.reason);
    }
  };

  /** Lets a person choose a backup, out of those in a folder. */
  const choose = async (): Promise<void> => {
    const known = new Map<string, Run>();
    /** Why there is none to choose. */
    let none: string | undefined;
    const look = async (): Promise<void> => {
      known.clear();
      const came = await ask.runs();
      if (came.kind !== "done") {
        none = came.kind === "refused" ? refusalText(came.refusal) : words.silent;
        return;
      }
      const { runs } = came.value;
      for (const run of runs.filter(({ refused }) => refused === undefined)) {
        known.set(run.run, run);
      }
      const mount = backups.mount === undefined ? "" : ` ${words.mount} ${backups.mount}`;
      none =
        known.size > 0
          ? undefined
          : runs.length > 0
            ? words.noneFits(app)
            : `${words.none}${mount}`;
    };
    const now = turn;
    let looking = look();
    const [folders] = await Promise.all([ask.folders(), looking]);
    if (signal.aborted || now !== turn) {
      return;
    }
    const all = folders.kind === "done" ? folders.value : { folders: [], chosen: "" };
    const places = folderChoices(all.folders);
    let chosen = all.chosen ?? "";
    /** Goes to another folder, for the backups to come as well. */
    const move = async (folder: string): Promise<void> => {
      const moved = await ask.move(folder);
      if (moved.kind === "done") {
        chosen = folder;
        await look();
      } else {
        known.clear();
        none = moved.kind === "refused" ? refusalText(moved.refusal) : words.silent;
      }
    };
    const read = async (by: Values): Promise<{ value: string; text: string }[]> => {
      const folder = by["folder"] === undefined ? chosen : folderOf(by["folder"]);
      // One after the other, so that the list is that of the folder that is chosen.
      looking = looking.then(() => (folder === chosen ? undefined : move(folder)));
      await looking;
      return [...known.values()].map((run) => ({
        value: run.run,
        text: [moment(run.made), countsText(run.counts, names)].filter(Boolean).join(": "),
      }));
    };
    const runIn = ({ run }: Values): Run | undefined =>
      typeof run === "string" ? known.get(run) : undefined;
    const gone = { refused: [{ field: "run", text: words.gone }] };
    const [newest] = known.keys();
    show(
      words.backup,
      drawForm(
        {
          name: words.backup,
          fields: [
            {
              step: "which",
              title: words.which,
              fields: [
                ...(places.length > 1
                  ? [
                      {
                        name: "folder",
                        label: words.folder,
                        kind: "choice",
                        needed: true,
                        note: words.folderNote,
                        choices: places,
                      } as const,
                    ]
                  : []),
                {
                  name: "run",
                  label: words.backupOf,
                  kind: "choice",
                  needed: true,
                  choices: { read, ...(places.length > 1 && { by: ["folder"] }) },
                },
                ...(backups.signedIn === undefined
                  ? []
                  : [
                      {
                        name: "what",
                        label: words.what,
                        kind: "choice",
                        needed: true,
                        choices: [
                          { value: "all", text: words.everything },
                          { value: "settings", text: words.settingsOnly },
                        ],
                      } as const,
                    ]),
              ],
              test: ({ values }) =>
                Promise.resolve(
                  runIn(values) === undefined
                    ? gone
                    : { answer: { run: values["run"], what: values["what"] ?? "all" } },
                ),
            },
            {
              step: "sure",
              title: words.sure,
              facts: ({ which }) => {
                const { run, what } = which as { readonly run: string; readonly what: string };
                const found = known.get(run);
                return found === undefined ? [] : factsOf(found, what === "all");
              },
            },
          ],
          check: async () => {
            await looking;
            return none === undefined ? {} : { warnings: [{ text: none }] };
          },
          submit: words.bring,
          save: async ({ values }) => {
            const run = runIn(values);
            if (run === undefined) {
              return gone;
            }
            if (values["what"] === "settings") {
              const agreed = new Set<string>();
              if (!(await agreeTo(run.asks ?? [], agreed))) {
                return { refused: [{ text: words.unchanged }] };
              }
              const of = { run: run.run, agreed: [...agreed], title: moment(run.made) };
              end({ how: "settings", code, of });
              return { saved: { data: values } };
            }
            const why = await bring(run);
            if (why !== undefined) {
              return { refused: [{ text: why }] };
            }
            if (!signal.aborted) {
              goOn();
            }
            return { saved: { data: values } };
          },
        },
        {
          ...(places.length > 1 && { folder: folderValue(chosen) }),
          ...(backups.signedIn !== undefined && { what: "all" }),
          // Another folder has other ones.
          ...(places.length < 2 && newest !== undefined && { run: newest }),
        },
      ),
      h(
        "div",
        { key: "back" },
        h(
          "button",
          { class: "cp-button", type: "button", "data-variant": "quiet", on: { click: begin } },
          words.back,
        ),
      ),
    );
  };

  /** Until the app has started again with the data of the backup. */
  const wait = (): void => {
    let says: Element | undefined;
    const say = (text: string): void => {
      if (says !== undefined && says.textContent !== text) {
        says.textContent = text;
        announce(text);
      }
    };
    show(
      words.backup,
      h("p", {
        key: `wait ${String(turn)}`,
        use: (el) => {
          says = el;
        },
      }),
    );
    say(words.waits);
    const now = turn;
    const since = Date.now();
    const again = async (): Promise<void> => {
      const why = await hear();
      if (signal.aborted || now !== turn) {
        return;
      }
      if (why === undefined && !isUnderWay()) {
        if (!goOn()) {
          // One that another window has asked for has ended.
          await choose();
        }
        return;
      }
      if (typeof why === "object" && isOver(why)) {
        end({ how: "fresh", code });
        return;
      }
      if (typeof why === "object" && isWrong(why)) {
        // The data is another by now, and so is the code, or it was too old.
        if (await isRestored()) {
          end({ how: "back" });
        } else {
          note = words.wrongCode;
          begin();
        }
        return;
      }
      if (Date.now() - since >= LONG_MS) {
        say(words.waitsLong);
      }
      setTimeout(() => {
        if (!signal.aborted && now === turn) {
          again().catch(reportError);
        }
      }, SOON_MS);
    };
    again().catch(reportError);
  };
  begin();
}

/** Brings the settings of a backup back for whoever has just made the account.
 *  Gives what a person has to know of it, and whether it was refused, so that
 *  they may ask once more. `began` is told the name of the attempt. */
export async function bringSettings(
  send: Send,
  { run, agreed, title, attempt }: Chosen,
  words: FirstStartWords,
  began: (attempt: string) => void,
  signal: AbortSignal,
): Promise<{ readonly text: string; readonly isRefused?: true }> {
  const ask = calls(send, signal);
  const unsure = { text: words.settingsUnsure(title) };
  const refused = (why: string): { readonly text: string; readonly isRefused: true } => ({
    text: `${words.settingsNot(title)} ${why}`.trim(),
    isRefused: true,
  });
  const begun =
    attempt === undefined
      ? await ask.settings(run, agreed)
      : ({ kind: "done", value: attempt } as const);
  if (begun.kind === "refused") {
    return refused(refusalText(begun.refusal));
  }
  if (begun.kind === "done") {
    began(begun.value);
  }
  let heardAt = Date.now();
  while (!signal.aborted && Date.now() - heardAt < LONG_MS) {
    if (begun.kind === "unknown") {
      // It may go on all the same, and nothing is typed over it meanwhile.
      const came = await ask.state();
      if (came.kind === "done") {
        heardAt = Date.now();
        if (came.value.running === undefined) {
          return unsure;
        }
      }
    } else {
      const came = await ask.attempt(begun.value);
      if (came.kind === "refused") {
        return unsure;
      }
      if (came.kind === "done") {
        heardAt = Date.now();
        const { ended, failed, isSaved } = came.value;
        if (ended !== undefined) {
          return failed === undefined
            ? { text: words.settingsBack(title) }
            : isSaved
              ? { text: words.settingsLate(title) }
              : failed === "unknown"
                ? unsure
                : refused(
                    failed === "damaged" ? words.damaged : failed === "refused" ? words.tooNew : "",
                  );
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, SOON_MS));
  }
  return unsure;
}
