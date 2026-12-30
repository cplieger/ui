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
import type { Target } from "./calls.js";
import { backups, type BackupsOptions } from "./state.js";
import type { Past, Run } from "./wire.js";
import {
  changeText,
  countsText,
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
  readonly signal?: AbortSignal;
}

/** What a person is asked before something comes back. */
interface Question {
  readonly target: Target;
  /** What comes back, such as "27 December, 02:00". */
  readonly title: string;
  readonly counts?: Run["counts"];
  readonly missing: readonly string[];
  /** What was agreed to in a question before this one. */
  readonly agreed: readonly string[];
  /** Today's file that cannot be read. */
  readonly file?: string;
  /** What has to be agreed to here. */
  readonly asks: readonly string[];
}

const SEEN = "cp-backups-seen";
const STAYS =
  "Stays as it is today: people and their rights, passwords, passkeys, API keys, sign-ins, the security log, and the passwords for connections that are stored now.";
const OTHER =
  "This backup is of another server that uses the same folder, or of data that is gone.";
const ASKS: Readonly<Record<string, string>> = { other_store: OTHER };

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
  };
  const askBack = async ({ target, agreed, file, asks, title: what }: Question): Promise<void> => {
    isAsking = true;
    paint();
    const all = [
      ...new Set([...agreed, ...asks, ...(file === undefined ? [] : [`today_unreadable:${file}`])]),
    ];
    const refused = await kept.bring(target, all, what);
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
    const { file, counts, missing, asks } = asked;
    const note = kept.known().state?.restart_note ?? "";
    if (file !== undefined) {
      return [
        h("p", null, `Today's file "${file}" cannot be read. What only it holds is lost.`),
        h("p", null, "Everything else stays as you were asked before."),
      ];
    }
    return [
      h("p", null, h("strong", null, "It erases and replaces everything the app has stored.")),
      h("p", null, "Everything made, changed or deleted since then is undone."),
      counts !== undefined && table(counts),
      h("p", null, STAYS),
      missing.length > 0 &&
        h("p", null, `Not in this backup, so it stays as it is: ${named(words, missing)}.`),
      note !== "" && h("p", null, note),
      h(
        "p",
        null,
        "The app starts again. What is there now is kept for a time, if it can be read, and you can go back to it.",
      ),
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
          h("span", null, `${ASKS[one] ?? one} Bring it back all the same.`),
        ),
      ),
    ];
  };
  const questionDialog = (): Kid => {
    const asked = question;
    const isHeld = asked?.asks.some((one) => !ticked.has(one)) === true;
    const what =
      asked === undefined
        ? ""
        : "run" in asked.target
          ? `Bring back the backup of ${asked.title}?`
          : `Go back to the state of ${asked.title}?`;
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
        h("header", null, h("h2", { id: title }, what)),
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
            "Erase and bring back",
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
  const shared = (): readonly string[] | undefined => {
    const [first, ...others] = (kept.known().runs?.runs ?? []).map(({ without = [] }) => without);
    return others.every((one) => one.join() === first?.join()) ? first : undefined;
  };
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
            shared() === undefined &&
            (run.without ?? []).length > 0 &&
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
            run.asks?.includes("other_store") === true && { state: "Of another server" },
          ],
        },
      ],
      acts: (run): readonly Act[] =>
        !may.restore
          ? []
          : [
              {
                name: "bring",
                label: "Bring back",
                ...(run.refused !== undefined && { closed: refusedText(run.refused) }),
                run: () => {
                  openQuestion({
                    target: { run: run.run },
                    title: moment(run.made),
                    counts: run.counts,
                    missing: run.missing ?? [],
                    agreed: [],
                    asks: run.asks ?? [],
                  });
                  return undefined;
                },
              },
              { name: "delete", label: "Delete", danger: true, run: () => erase(run) },
            ],
      empty: "No backups yet. One is made every night.",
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
              missing: [],
              agreed: [],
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

  /** A choice is never an empty text, and the app's own folder is one. */
  const valueOf = (folder: string): string => `/${folder}`;
  const folderText = (folder: string): string =>
    folder === "" ? "The app's own folder" : folder === "." ? "The shared folder itself" : folder;
  let folder: Form | undefined;
  let offered = "";
  const drawFolder = (box: Element, until: AbortSignal): void => {
    const all = kept.known().folders?.folders ?? [];
    folder = form(box as HTMLElement, {
      name: "Folder",
      each: true,
      fields: [
        {
          name: "folder",
          label: "Folder of the backups",
          kind: "choice",
          help: "It holds for the backups from now on. Those there are stay where they are.",
          choices: all.map((one) => ({
            value: valueOf(one.folder),
            text: folderText(one.folder),
            ...(one.same_disk && { help: "On the same disk as the data" }),
          })),
        },
      ],
      save: async ({ values }) => {
        const { folder: to } = values;
        await kept.move(typeof to === "string" ? to.slice(1) : "");
        const { chosen } = kept.known().folders ?? {};
        return { saved: { data: chosen === undefined ? {} : { folder: valueOf(chosen) } } };
      },
      signal: AbortSignal.any([signal, until]),
    });
  };

  // ---- together

  const seen = (asked: string): void => {
    localStorage.setItem(SEEN, asked);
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
  /** What went as it should not, or is over, with what one can do. */
  const said = (): Kid => {
    const { note, state, runs: all } = kept.known();
    const change = state?.change;
    const isNew =
      change?.ended !== undefined &&
      note?.of !== "ending" &&
      localStorage.getItem(SEEN) !== change.asked;
    const ending = note?.of === "ending" ? note.ending : undefined;
    const file = ending?.how === "refused" ? ending.file : undefined;
    return [
      note !== undefined &&
        lineOf(
          noteText(note),
          file !== undefined &&
            ending !== undefined &&
            plain("decide", "Give it up", () => {
              const { target, title: what, agreed } = ending.wish;
              openQuestion({ target, title: what, agreed, file, missing: [], asks: [] });
            }),
          plain("close", "Close", () => {
            if (change?.ended !== undefined) {
              localStorage.setItem(SEEN, change.asked);
            }
            kept.dismiss();
          }),
        ),
      isNew &&
        lineOf(
          changeText(change, all?.runs),
          plain("close", "Close", () => {
            seen(change.asked);
          }),
        ),
    ];
  };
  /** In place of the page while a backup comes back. */
  const waiting = (): Kid => {
    const { wish, state, isSilent } = kept.known();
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
        `${what} The app starts again.`,
      ),
      isSilent &&
        h(
          "p",
          null,
          "The app has not answered for two minutes. Look on the server whether it runs.",
        ),
      change !== undefined &&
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
    const isMaking = making || state?.running !== undefined;
    const states = replaced?.states ?? [];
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
                (state?.running === undefined
                  ? "Making a backup…"
                  : `Making a backup since ${moment(state.running)}…`),
            ),
            settings !== undefined &&
              h("a", { key: "settings", href: settings }, "The hour, and how many are kept"),
          ),
          h("div", { key: "runs", use: drawRuns }),
          (shared() ?? []).length > 0 &&
            h(
              "p",
              { key: "without", class: "cp-meta" },
              `No backup holds: ${named(words, shared())}.`,
            ),
          (states.length > 0 || replaced?.unread === true) &&
            h(
              "section",
              { key: "past", class: "cp-stack" },
              h("h2", null, "What was replaced"),
              h("div", { use: drawPast }),
              replaced?.unread === true &&
                h("p", { class: "cp-meta" }, "There is one more that cannot be read."),
            ),
          folders !== undefined &&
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
      ...(known.isFailed && { failed: "The backups cannot be read right now." }),
    });
    past?.show({ items: states });
    const chosen = folders?.chosen;
    const now = JSON.stringify([choices, chosen]);
    if (folder !== undefined && now !== offered) {
      offered = now;
      folder.show({
        of: "folder",
        data: chosen === undefined ? {} : { folder: valueOf(chosen) },
      });
    }
  };
  kept.watch(paint, signal);
  paint();
}
