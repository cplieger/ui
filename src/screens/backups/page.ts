/**
 * page.ts — draws the backups of an app. What is known and can be done stands
 * in `state.ts`; here is where it stands, and what is asked before.
 * @module
 * @internal
 */

import { draw, h, type Kid } from "../../core/draw/draw.js";
import { instances } from "../../core/lifetime/lifetime.js";
import { number } from "../../core/format/format.js";
import { installPress } from "../../core/press/press.js";
import { uid } from "../../core/tree/tree.js";
import { list, type Act, type List } from "../../data/list/list.js";
import { form, type Form } from "../../forms/form/form.js";
import { ask } from "../../overlays/ask/ask.js";
import { closeDialog, holdDialog, installDialogs } from "../../overlays/dialog/dialog.js";
import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import {
  agreedTo,
  askText,
  followUp,
  mainLines,
  OTHER,
  questionTitle,
  restLines,
  UNREADABLE,
  type AppFacts,
  type Question,
} from "./question.js";
import { kept as keptText } from "./kept.js";
import { backups, type BackupsOptions } from "./state.js";
import type { Past, Run } from "./wire.js";
import {
  changeText,
  countsText,
  folderChoices,
  folderOf,
  folderValue,
  moment,
  named,
  noteText,
  refusalText,
  refusedState,
  refusedText,
  replacedText,
  standing,
  whyText,
  type Line,
  type Names,
} from "./words.js";

export interface BackupsPageOptions extends Omit<BackupsOptions, "signal"> {
  /** The app's names for what it counts and what no backup holds, such as
   *  `{ notes: "notes", sessions: "sign-ins" }`. */
  readonly words?: Names;
  /** The address of the settings with the hour and how many are kept. */
  readonly settings?: string;
  /** The file of the store that holds the accounts of access's `accessdb`, such
   *  as `"accounts"`. The question then says what becomes of them. */
  readonly accounts?: string;
  /** What a person has to type in again after one came back, such as passwords
   *  for connections, each with a way to it. It is asked for once then. */
  readonly again?: () => Promise<readonly Again[]>;
  /** The level of its own headings, below the one that stands over the page.
   *  Default 2. */
  readonly level?: 2 | 3;
  readonly signal?: AbortSignal;
}

/** One thing to type in again. */
export interface Again {
  readonly label: string;
  readonly href: string;
}
const pages = instances();

/**
 * Draws the backups of an app into `host`, which holds nothing else from then
 * on. A second call on the same host replaces the first, and `signal` ends it.
 */
export function mountBackups(host: HTMLElement, options: BackupsPageOptions): void {
  const signal = pages.replace(host, options.signal);
  if (signal === null) {
    return;
  }
  const { may, words = {}, settings } = options;
  const facts = (): AppFacts => ({
    words,
    accounts: options.accounts,
    hasSecrets: options.again !== undefined,
    restartNote: kept.known().state?.restart_note ?? "",
  });
  const kept = backups({ ...options, signal });
  const title = uid("backups-question");
  installPress({ signal });
  installDialogs({ signal });
  installTooltips({ signal });

  // ---- the question before something comes back

  let question: Question | undefined;
  let ticked = new Set<string>();
  let refusal: string | undefined;
  let isAsking = false;
  let dialog: HTMLDialogElement | undefined;
  const openQuestion = (next: Question): void => {
    question = next;
    ticked = new Set();
    refusal = undefined;
    paint();
    dialog?.showModal();
    // What it says of now is as old as the last reading.
    void kept.refresh();
  };
  const askBack = async (asked: Question): Promise<void> => {
    const { target, asks, title: what } = asked;
    isAsking = true;
    paint();
    const refused = await (asked.isAlone === true && "run" in target
      ? kept.bringSettings(target.run, agreedTo(asked), what)
      : kept.bring(target, agreedTo(asked), what));
    isAsking = false;
    if (refused?.code === "backup_not_agreed" && question !== undefined) {
      // The list was older than what the app knows now.
      question = { ...question, asks: [...new Set([...asks, refused.reason])] };
      ticked.delete(refused.reason);
    } else if (refused !== undefined) {
      refusal = `${refusalText(refused)} Nothing has changed.`;
    } else if (dialog !== undefined) {
      closeDialog(dialog);
    }
    paint();
  };
  const table = (then: Run["counts"]): Kid => {
    const now = kept.known().state?.counts ?? {};
    const names = [...new Set([...Object.keys(now), ...Object.keys(then)])];
    const cell = (n: number | undefined): Kid =>
      h("td", { "data-col": "num" }, n === undefined ? "" : number(n));
    return (
      names.length > 0 &&
      h(
        "table",
        { class: "cp-table" },
        h(
          "thead",
          null,
          h(
            "tr",
            null,
            h("td"),
            h("th", { scope: "col", "data-col": "num" }, "Now"),
            h("th", { scope: "col", "data-col": "num" }, "In this backup"),
          ),
        ),
        h(
          "tbody",
          null,
          names.map((name) =>
            h(
              "tr",
              { key: name },
              h("th", { scope: "row" }, words[name] ?? name),
              cell(now[name]),
              cell(then[name]),
            ),
          ),
        ),
      )
    );
  };
  const body = (asked: Question): Kid => {
    const { counts, asks } = asked;
    const [first, ...others] = mainLines(asked, facts());
    return [
      h("p", null, h("strong", null, first)),
      others.map((line) => h("p", { key: line }, line)),
      asked.isAlone !== true && counts !== undefined && table(counts),
      restLines(asked, facts()).map((line) => h("p", { key: line }, line)),
      asks.map((one) =>
        h(
          "label",
          { key: one, class: "cp-list-row" },
          h("input", {
            class: "cp-checkbox",
            type: "checkbox",
            checked: ticked.has(one),
            on: {
              change: () => {
                if (!ticked.delete(one)) {
                  ticked.add(one);
                }
                paint();
              },
            },
          }),
          h("span", null, askText(one)),
        ),
      ),
    ];
  };
  const questionDialog = (): Kid => {
    const asked = question;
    const isHeld = asked?.asks.some((one) => !ticked.has(one)) === true;
    return h(
      "dialog",
      {
        key: "question",
        class: "cp-dialog",
        "aria-labelledby": title,
        on: {
          close: () => {
            question = undefined;
            paint();
          },
        },
        use: (el, until) => {
          dialog = el as HTMLDialogElement;
          holdDialog(dialog, () => isAsking, { signal: until });
        },
      },
      h(
        "div",
        { "data-part": "frame" },
        h("header", null, h("h2", { id: title }, asked && questionTitle(asked))),
        h(
          "div",
          { class: "cp-dialog-body" },
          h(
            "div",
            { class: "cp-stack" },
            asked !== undefined && body(asked),
            h(
              "p",
              { role: "alert", class: "cp-field-error", hidden: refusal === undefined },
              refusal,
            ),
          ),
        ),
        h(
          "footer",
          null,
          h(
            "button",
            {
              class: "cp-button",
              type: "button",
              on: {
                click: () => {
                  if (!isAsking && dialog !== undefined) {
                    closeDialog(dialog);
                  }
                },
              },
            },
            "Cancel",
          ),
          h(
            "button",
            {
              class: "cp-button",
              type: "button",
              "data-variant": "primary",
              "data-tone": "danger",
              "aria-disabled": isHeld ? "true" : undefined,
              "data-cp-tip": isHeld ? "Tick what you agree to first." : undefined,
              "aria-busy": isAsking ? "true" : undefined,
              on: {
                click: () => {
                  if (asked !== undefined && !isHeld && !isAsking) {
                    askBack(asked).catch(reportError);
                  }
                },
              },
            },
            asked?.isAlone === true ? "Bring the settings back" : "Erase and bring back",
          ),
        ),
      ),
    );
  };

  // ---- the lists

  const erase = async (run: Run): Promise<void> => {
    const isOther = run.asks?.includes("other_store") === true;
    const yes = await ask("It can't be brought back after that.", {
      title: `Delete the backup of ${moment(run.made)}?`,
      confirmLabel: "Delete it",
      tone: "danger",
      signal,
      ...(isOther && { details: [{ label: "Careful", value: OTHER }] }),
    });
    if (yes) {
      await kept.remove(run.run);
    }
  };
  /** What no backup in the list holds, where that is the same for all. */
  let shared: readonly string[] | undefined;
  const sharedOf = (all: readonly Run[]): readonly string[] | undefined => {
    const [first, ...others] = all.map(({ without = [] }) => without);
    return others.every((one) => one.join() === first?.join()) ? first : undefined;
  };
  const bringing = (run: Run, name: string, label: string, isAlone = false): Act => ({
    name,
    label,
    ...(run.refused !== undefined
      ? { closed: refusedText(run.refused) }
      : kept.known().alone !== undefined && { closed: "Wait until the settings are back." }),
    run: () => {
      openQuestion({
        target: { run: run.run, files: run.files },
        title: moment(run.made),
        counts: run.counts,
        missing: run.missing ?? [],
        without: run.without ?? [],
        // The settings alone take the place of no file of today.
        asks: (run.asks ?? []).filter((one) => !isAlone || !one.startsWith(UNREADABLE)),
        isAlone,
      });
      return undefined;
    },
  });
  let runs: List<Run> | undefined;
  const drawRuns = (box: Element, until: AbortSignal): void => {
    runs = list<Run>(box as HTMLElement, {
      name: "Backups",
      key: ({ run }) => run,
      columns: [
        {
          head: "Made",
          kind: "title",
          value: (run) => moment(run.made),
          line: (run) =>
            [
              whyText(run),
              run.unchanged_since !== run.made &&
                `Nothing changed since ${moment(run.unchanged_since)}`,
            ].filter((one) => one !== "" && one !== false),
        },
        {
          head: "In it",
          value: (run) => countsText(run.counts, words),
          line: (run) =>
            shared === undefined &&
            named(words, run.without) !== "" &&
            `Without: ${named(words, run.without)}`,
        },
        { head: "Version", value: ({ version }) => version },
        {
          head: "State",
          kind: "state",
          value: (run) => [
            run.refused !== undefined && { state: refusedState(run.refused), tone: "warning" },
            (run.missing ?? []).length > 0 && {
              state: `Missing: ${named(words, run.missing)}`,
              tone: "warning",
            },
            run.asks?.includes("other_store") === true && { state: "Of other data" },
          ],
        },
      ],
      acts: (run): readonly Act[] =>
        !may.restore
          ? []
          : [
              bringing(run, "bring", "Bring back"),
              ...(may.settings === true
                ? [bringing(run, "settings", "Bring back the settings only", true)]
                : []),
              { name: "delete", label: "Delete", danger: true, run: () => erase(run) },
            ],
      empty: "No backups yet.",
      retry: () => void kept.refresh(),
      signal: AbortSignal.any([signal, until]),
    });
  };
  let past: List<Past> | undefined;
  const drawPast = (box: Element, until: AbortSignal): void => {
    past = list<Past>(box as HTMLElement, {
      name: "What was replaced",
      key: ({ state }) => state,
      row: {
        title: ({ at }) => moment(at),
        line: (one) => replacedText(one),
        facts: (one) => [
          (one.files ?? []).length > 0 && named(words, one.files),
          `Kept until ${moment(one.until)}`,
        ],
        state: ({ refused }) =>
          refused !== undefined && { state: refusedState(refused), tone: "warning" },
      },
      acts: (one) => [
        {
          name: "back",
          label: "Go back",
          ...(one.refused !== undefined && { closed: refusedText(one.refused) }),
          run: () => {
            openQuestion({
              target: { state: one.state },
              title: moment(one.at),
              files: one.files ?? [],
              missing: [],
              asks: [],
            });
            return undefined;
          },
        },
      ],
      empty: "",
      signal: AbortSignal.any([signal, until]),
    });
  };

  // ---- the folder

  let folder: Form | undefined;
  /** What lies in another folder is another list, and no news in this one. */
  let moves = 0;
  let offered = "";
  const drawFolder = (box: Element, until: AbortSignal): void => {
    offered = "";
    folder = form(box as HTMLElement, {
      name: "Folder",
      each: true,
      fields: [
        {
          name: "folder",
          label: "Folder of the backups",
          kind: "choice",
          note: "It holds for the backups from now on. Those there are stay where they are.",
          choices: folderChoices(kept.known().folders?.folders ?? []),
        },
      ],
      save: async ({ values }) => {
        await kept.move(folderOf(values["folder"]));
        moves += 1;
        paint();
        const { chosen } = kept.known().folders ?? {};
        return { saved: { data: chosen === undefined ? {} : { folder: folderValue(chosen) } } };
      },
      signal: AbortSignal.any([signal, until]),
    });
  };

  // ---- together

  /** The last change that a person has read about. */
  const seenLast = keptText(() => localStorage, "cp-backups-seen");
  const seen = (asked: string): void => {
    seenLast.set(asked);
    paint();
  };
  const lineOf = ({ key, text, tone }: Line, ...more: Kid[]): Kid =>
    h(
      "div",
      { key, class: "cp-notice", "data-tone": tone, role: key === "note" ? "status" : undefined },
      tone !== undefined &&
        h("span", {
          class: "cp-icon",
          "data-cp-icon": {
            success: "circle-check",
            warning: "triangle-alert",
            danger: "circle-x",
          }[tone],
          "aria-hidden": "true",
        }),
      h("div", { "data-part": "body" }, h("p", null, text), more),
    );
  const plain = (key: string, label: string, run: () => void): Kid =>
    h(
      "button",
      { key, class: "cp-button", type: "button", "data-size": "sm", on: { click: run } },
      label,
    );
  let again: readonly Again[] = [];
  /** The change whose things to type in again were asked for. */
  let askedAgain: string | undefined;
  const loadAgain = async (asked: string): Promise<void> => {
    if (askedAgain === asked) {
      return;
    }
    askedAgain = asked;
    again = [];
    try {
      const all = (await options.again?.()) ?? [];
      if (askedAgain === asked) {
        again = all;
        paint();
      }
    } catch (error) {
      // The next reading asks once more.
      askedAgain = undefined;
      throw error;
    }
  };
  const againList = (): Kid =>
    again.length > 0 && [
      h("p", null, "Type these in again:"),
      h(
        "ul",
        null,
        again.map(({ label, href }) => h("li", { key: href }, h("a", { href }, label))),
      ),
    ];
  /** What went as it should not, or is over, with what one can do. */
  const said = (): Kid => {
    const { note, state, runs: all, isGone, isFailed } = kept.known();
    const change = state?.change;
    const isUnseen = change?.ended !== undefined && seenLast.get() !== change.asked;
    const isNew = isUnseen && note?.of !== "ending";
    const isBack = isUnseen && change.refused === undefined;
    const ending = note?.of === "ending" ? note.ending : undefined;
    const isAlone = note?.of === "alone" && note.ending.how !== "not";
    // One of the two is asked for, or each would take the place of the other.
    const asked = isAlone ? `alone ${note.asked}` : isBack ? change.asked : undefined;
    if (asked !== undefined) {
      loadAgain(asked).catch(reportError);
    }
    const file = ending?.how === "refused" ? ending.file : undefined;
    return [
      note !== undefined &&
        lineOf(
          noteText(note, isGone || isFailed),
          file !== undefined &&
            ending !== undefined &&
            may.restore &&
            plain("decide", "Give it up", () => {
              openQuestion(followUp(ending.wish, file));
            }),
          (isBack || isAlone) && againList(),
          plain("close", "Close", () => {
            if (change?.ended !== undefined) {
              seenLast.set(change.asked);
            }
            kept.dismiss();
          }),
        ),
      isNew &&
        lineOf(
          changeText(change, all?.runs),
          isBack && !isAlone && againList(),
          plain("close", "Close", () => {
            seen(change.asked);
          }),
        ),
    ];
  };
  /** In place of the page while a backup comes back. */
  const waiting = (): Kid => {
    const { wish, state, isSilent, closed } = kept.known();
    const change = state?.change?.ended === undefined ? state?.change : undefined;
    const isMine = wish !== undefined;
    if (!isMine && change === undefined) {
      return undefined;
    }
    const what = isMine
      ? `Bringing back ${"run" in wish.target ? "the backup" : "the state"} of ${wish.title}.`
      : `${change?.by === "" || change === undefined ? "Somebody" : change.by} is bringing a backup back.`;
    return h(
      "section",
      { key: "waiting", class: "cp-stack", "aria-busy": "true" },
      h(
        "p",
        { class: "cp-inline-load", role: "status" },
        h("span", { class: "cp-loader", "aria-hidden": "true" }, h("span")),
        // Until the server has it, a person may still be signing in for it.
        wish !== undefined && wish.isKnown !== true ? what : `${what} The app starts again.`,
      ),
      closed !== undefined && h("p", null, refusalText(closed)),
      isSilent &&
        h(
          "p",
          null,
          "The app has not answered for two minutes. Look on the server whether it runs.",
        ),
      change !== undefined &&
        // What is named here is mine, and only that is taken back.
        (wish === undefined || change.wish === wish.wish) &&
        may.restore &&
        plain("withdraw", "Take it back", () => {
          kept.withdraw(change.asked).catch(reportError);
        }),
    );
  };
  const paint = (): void => {
    if (signal.aborted) {
      return;
    }
    const known = kept.known();
    const { state, replaced, folders, isGone, making } = known;
    const wait = waiting();
    const isMaking = making || known.alone !== undefined || state?.running !== undefined;
    const states = replaced?.states ?? [];
    shared = sharedOf(known.runs?.runs ?? []);
    const choices = JSON.stringify(folders?.folders);
    draw(
      host,
      h(
        "div",
        { key: title, class: "cp-stack" },
        said(),
        wait ?? [
          standing(known).map((line) => lineOf(line)),
          h(
            "div",
            { key: "bar", class: "cp-toolbar" },
            may.make &&
              h(
                "button",
                {
                  key: "make",
                  class: "cp-button",
                  type: "button",
                  "data-variant": "primary",
                  "aria-busy": isMaking ? "true" : undefined,
                  "aria-disabled": isMaking ? "true" : undefined,
                  on: {
                    click: () => {
                      if (!isMaking) {
                        kept.make().catch(reportError);
                      }
                    },
                  },
                },
                "Make a backup now",
              ),
            h(
              "span",
              { key: "making", role: "status" },
              isMaking &&
                (known.alone !== undefined
                  ? `Bringing back the settings of ${known.alone}…`
                  : making || state?.running === undefined
                    ? "Making a backup…"
                    : `A backup is being made, or settings are coming back, since ${moment(state.running)}…`),
            ),
            settings !== undefined &&
              h("a", { key: "settings", href: settings }, "The hour, and how many are kept"),
            settings !== undefined &&
              state?.time_zone !== undefined &&
              h("span", { key: "zone", class: "cp-meta" }, `Time zone: ${state.time_zone}`),
          ),
          h("div", { key: `runs ${String(moves)}`, use: drawRuns }),
          named(words, shared) !== "" &&
            h(
              "p",
              { key: "without", class: "cp-meta" },
              `No backup holds: ${named(words, shared)}.`,
            ),
          (states.length > 0 || replaced?.unread === true) &&
            h(
              "section",
              { key: "past", class: "cp-stack" },
              h(options.level === 3 ? "h3" : "h2", null, "What was replaced"),
              h("div", { use: drawPast }),
              replaced?.unread === true &&
                h("p", { class: "cp-meta" }, "There is one more that cannot be read."),
            ),
          folders !== undefined &&
            (folders.gone || folders.folders.length > 0) &&
            // Other folders to choose from are another form.
            h("div", { key: `folder ${choices}`, use: drawFolder }),
        ],
        questionDialog(),
      ),
    );
    runs?.show({
      ...(known.runs !== undefined && { items: known.runs.runs }),
      ...(isGone && {
        failed: "The folder of the backups does not answer. What you see is from before.",
      }),
      ...(known.isFailed && {
        failed: `The backups cannot be read right now.${known.runs === undefined ? "" : " What you see is from before."}`,
      }),
    });
    past?.show({ items: states });
    const chosen = folders?.chosen;
    const now = JSON.stringify([choices, chosen]);
    if (folder !== undefined && now !== offered) {
      offered = now;
      folder.show({
        of: "folder",
        data: chosen === undefined ? {} : { folder: folderValue(chosen) },
      });
    }
  };
  kept.watch(paint, signal);
  paint();
}
