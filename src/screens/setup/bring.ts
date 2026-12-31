/**
 * bring.ts — the other way into a new app: a backup, whose data comes back
 * before there is an account, or its settings alone right after it.
 * @module
 * @internal
 */

import type { Send } from "../../core/call/call.js";
import { draw, h, release, type Kid } from "../../core/draw/draw.js";
import { form, type FormOptions, type SaveAnswer } from "../../forms/draw/form.js";
import type { Values } from "../../forms/draw/model.js";
import { calls, type Refusal } from "../backups/calls.js";
import { kept } from "../backups/kept.js";
import type { Run, Runs, State } from "../backups/wire.js";
import { wishes } from "../backups/wish.js";
import {
  countsText,
  endingText,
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
}
/** How a person begins, with the code that the server has taken. */
export type Begun =
  | { readonly how: "fresh"; readonly code: string }
  | { readonly how: "back"; readonly code: string }
  | { readonly how: "settings"; readonly code: string; readonly of: Chosen };

interface WayOptions {
  readonly app: string;
  /** Prints the code. */
  readonly command: string | undefined;
  readonly backups: SetupBackups;
  readonly words: FirstStartWords;
  readonly signal: AbortSignal;
  readonly onBegun: (begun: Begun) => void;
}

/** How often it is asked whether something is done, in ms. */
const SOON_MS = 2000;
/** The app's own folder, which has no name. A folder that can be chosen never
 *  begins with a dot. */
const OWN = ".own";
/** Why access does not take the code of the setup. */
const isWrong = ({ code, reason }: Refusal): boolean =>
  code === "auth_setup_refused" &&
  (reason === "setup_token_invalid" || reason === "setup_token_required");
/** Somebody has set the app up meanwhile. */
const isOver = ({ code, reason }: Refusal): boolean =>
  code === "auth_setup_refused" && reason === "setup_complete";

/** Asks for the code and how to begin, and brings a backup back. */
export function askWay(host: HTMLElement, options: WayOptions): void {
  const { app, command, backups, words, signal: until, onBegun } = options;
  const { words: names = {} } = backups;
  const life = new AbortController();
  const signal = AbortSignal.any([until, life.signal]);
  let code = "";
  let ask = calls(backups.send(""), signal);
  let state: State | undefined;
  let note: string | undefined;
  /** Counts what was shown, so that each begins anew. */
  let turn = 0;

  const withCode = (next: string): void => {
    code = next;
    ask = calls(backups.send(code), signal);
  };
  const end = (begun: Begun): void => {
    life.abort();
    release(host);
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
  const drawForm = (more: Omit<FormOptions, "signal">, data: Values = {}): Kid =>
    h("div", {
      key: `form ${String(turn)}`,
      use: (box, own) => {
        form(box as HTMLElement, { ...more, signal: AbortSignal.any([signal, own]) }).show({
          data,
        });
      },
    });

  const mine = wishes(
    { bring: (...what) => ask.bring(...what) },
    kept(() => sessionStorage, "cp-setup-wish"),
    (ending) => {
      if (ending.how === "done") {
        end({ how: "back", code });
      } else {
        note = endingText(ending).text;
        choose().catch(reportError);
      }
    },
  );

  /** Whether the server takes `typed`, and what it says of the backups then. */
  const enter = async (typed: unknown): Promise<SaveAnswer | undefined> => {
    withCode(String(typed).trim());
    const reading = mine.begin();
    const came = await ask.state();
    if (came.kind === "unknown") {
      return { refused: [{ text: words.silent }] };
    }
    if (came.kind === "refused") {
      const { refusal } = came;
      if (isOver(refusal)) {
        // What makes the account finds that out too, and leads to the sign-in.
        end({ how: "fresh", code });
        return undefined;
      }
      return {
        refused: [
          isWrong(refusal) ? { field: "code", text: words.wrongCode } : { text: whyNot(refusal) },
        ],
      };
    }
    state = came.value;
    if (mine.now() !== undefined) {
      mine.hear(state, reading);
      if (mine.now() !== undefined) {
        wait();
      }
    } else if (state.change?.ended !== undefined && state.change.refused === undefined) {
      // Another window has brought one back, and nobody has an account yet.
      end({ how: "back", code });
    }
    return undefined;
  };
  const whyNot = (refusal: Refusal): string =>
    refusal.code !== "auth_setup_refused"
      ? refusalText(refusal)
      : refusal.reason === "https_required"
        ? words.needsHttps
        : words.tooMany;
  const codeField = {
    name: "code",
    label: words.code,
    kind: "text",
    format: "code",
    needed: true,
    ...(command !== undefined && { note: `${words.codeFrom} ${command}` }),
  } as const;

  const begin = (): void => {
    show(
      words.title(app),
      drawForm(
        {
          name: words.title(app),
          fields: [
            codeField,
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
          save: async ({ values }) => {
            const refused = await enter(values["code"]);
            if (refused !== undefined || signal.aborted || mine.now() !== undefined) {
              return refused ?? { saved: { data: values } };
            }
            if (values["way"] === "backup") {
              await choose();
            } else {
              end({ how: "fresh", code });
            }
            return { saved: { data: values } };
          },
        },
        { way: "fresh" },
      ),
    );
  };

  const factsOf = (run: Run, isWhole: boolean): readonly { label: string; value: string }[] => [
    { label: words.made, value: [moment(run.made), whyText(run)].filter(Boolean).join(", ") },
    { label: words.version, value: run.version },
    ...(isWhole
      ? [
          { label: words.holds, value: countsText(run.counts, names) },
          ...((run.without ?? []).length > 0
            ? [{ label: words.lacksThen, value: named(names, run.without) }]
            : []),
          {
            label: words.afterwards,
            value: `${words.newCode}${command === undefined ? "" : ` ${command}`}`,
          },
        ]
      : [{ label: words.afterwards, value: words.accountFirst }]),
  ];

  /** Lets a person choose a backup, out of those in the folder. */
  const choose = async (): Promise<void> => {
    const [folders, first] = await Promise.all([ask.folders(), ask.runs()]);
    if (signal.aborted) {
      return;
    }
    const places = folders.kind === "done" ? folders.value.folders : [];
    let chosen = folders.kind === "done" ? (folders.value.chosen ?? "") : "";
    const known = new Map<string, Run>();
    const runIn = ({ run }: Values): Run | undefined =>
      typeof run === "string" ? known.get(run) : undefined;
    const take = ({ runs }: Runs): { value: string; text: string }[] => {
      known.clear();
      const good = runs.filter(({ refused }) => refused === undefined);
      return good.map((run) => {
        known.set(run.run, run);
        const text = [moment(run.made), countsText(run.counts, names)].filter(Boolean).join(": ");
        return { value: run.run, text };
      });
    };
    let choices = first.kind === "done" ? take(first.value) : [];
    if (choices.length === 0 && places.length < 2) {
      const none =
        first.kind === "refused"
          ? refusalText(first.refusal)
          : first.kind === "unknown"
            ? words.silent
            : first.value.runs.length > 0
              ? words.noneFits(app)
              : words.none;
      show(
        words.backup,
        h("p", null, none),
        backups.mount !== undefined &&
          h("p", null, `${words.mount} `, h("code", { class: "cp-mono" }, backups.mount)),
        h(
          "div",
          { class: "cp-cluster" },
          h(
            "button",
            {
              class: "cp-button",
              type: "button",
              "data-variant": "primary",
              on: { click: () => void choose().catch(reportError) },
            },
            words.again,
          ),
          back(),
        ),
      );
      return;
    }
    /** Those of another folder, which the backups go to from then on. */
    const read = async (by: Values): Promise<{ value: string; text: string }[]> => {
      const folder = by["folder"] === OWN ? "" : by["folder"];
      if (typeof folder === "string" && folder !== chosen) {
        const moved = await ask.move(folder);
        if (moved.kind !== "done") {
          throw new Error(moved.kind === "refused" ? refusalText(moved.refusal) : words.silent);
        }
        chosen = folder;
        const came = await ask.runs();
        choices = came.kind === "done" ? take(came.value) : [];
      }
      return choices;
    };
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
                        choices: places.map(({ folder }) => ({
                          value: folder === "" ? OWN : folder,
                          text: folder === "" ? words.ownFolder : folder,
                        })),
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
                  runIn(values) !== undefined
                    ? { answer: { run: values["run"], what: values["what"] ?? "all" } }
                    : { refused: [{ field: "run", text: words.gone }] },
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
          submit: words.bring,
          save: async ({ values }) => {
            const run = runIn(values);
            if (run === undefined) {
              return { refused: [{ field: "run", text: words.gone }] };
            }
            const agreed = run.asks ?? [];
            const title = moment(run.made);
            if (values["what"] === "settings") {
              end({ how: "settings", code, of: { run: run.run, agreed, title } });
              return { saved: { data: values } };
            }
            const { run: name, files } = run;
            const refused = await mine.ask(
              { run: name, files },
              agreed,
              title,
              state?.change?.asked,
            );
            if (refused !== undefined) {
              return { refused: [{ text: refusalText(refused) }] };
            }
            if (mine.now() !== undefined) {
              wait();
            }
            return { saved: { data: values } };
          },
        },
        {
          ...(places.length > 1 && { folder: chosen === "" ? OWN : chosen }),
          ...(backups.signedIn !== undefined && { what: "all" }),
          // Another folder has other ones.
          ...(places.length < 2 && choices[0] !== undefined && { run: choices[0].value }),
        },
      ),
      h("div", { key: "back" }, back()),
    );
  };
  const back = (): Kid =>
    h(
      "button",
      { class: "cp-button", type: "button", "data-variant": "quiet", on: { click: begin } },
      words.back,
    );

  /** Until the app has started again with the data of the backup. */
  const wait = (): void => {
    show(words.backup, h("p", { role: "status" }, words.waits(mine.now()?.title ?? "")));
    const now = turn;
    const again = async (): Promise<void> => {
      const reading = mine.begin();
      const came = await ask.state();
      if (signal.aborted || now !== turn) {
        return;
      }
      if (came.kind === "done") {
        state = came.value;
        mine.hear(state, reading);
      } else if (came.kind === "refused" && isWrong(came.refusal)) {
        // The data is another by now, and so is the code.
        askAgain();
        return;
      }
      if (now === turn) {
        setTimeout(() => {
          if (!signal.aborted && now === turn) {
            again().catch(reportError);
          }
        }, SOON_MS);
      }
    };
    again().catch(reportError);
  };
  const askAgain = (): void => {
    show(
      words.backup,
      h("p", null, words.started(app)),
      drawForm({
        name: words.backup,
        fields: [codeField],
        submit: words.goOn,
        save: async ({ values }) => (await enter(values["code"])) ?? { saved: { data: values } },
      }),
    );
  };
  begin();
}

/** Brings the settings of a backup back for whoever has just made the account.
 *  Gives what a person has to know of it. */
export async function bringSettings(
  send: Send,
  { run, agreed, title }: Chosen,
  words: FirstStartWords,
  signal: AbortSignal,
): Promise<string> {
  const ask = calls(send, signal);
  const begun = await ask.settings(run, agreed);
  if (begun.kind !== "done") {
    return `${words.settingsNot(title)} ${begun.kind === "refused" ? refusalText(begun.refusal) : words.silent}`;
  }
  while (!signal.aborted) {
    const came = await ask.attempt(begun.value);
    if (came.kind === "refused") {
      return words.settingsUnsure(title);
    }
    if (came.kind === "done" && came.value.ended !== undefined) {
      const { failed, isSaved } = came.value;
      return failed === undefined || isSaved
        ? words.settingsBack(title)
        : failed === "unknown"
          ? words.settingsUnsure(title)
          : words.settingsNot(title);
    }
    await new Promise((resolve) => setTimeout(resolve, SOON_MS));
  }
  return "";
}
