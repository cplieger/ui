/**
 * steps.ts — the first start of an app: its first account, then the sections of
 * its settings that it needs, one after another, each saved for good when it
 * is done.
 * @module
 */

import type { ClientResult } from "@cplieger/reactive/fetch";

import { draw, h, release, type Kid } from "../../core/draw/draw.js";
import { instances } from "../../core/lifetime/lifetime.js";
import { uid } from "../../core/tree/tree.js";
import { section, type Section } from "../../forms/draw/section.js";
import type { FormSection, OwnSection } from "../../layout/settings/page.js";
import { mountSetup, type SetupOptions } from "../account/setup.js";
import { canSkip, stepsOf, type Standing } from "./plan.js";
import { WORDS, type FirstStartWords } from "./words.js";

export interface FirstStartOptions {
  /** The app's name. */
  readonly app: string;
  /** Those of the settings page. */
  readonly sections: readonly (FormSection | OwnSection)[];
  /** The names of those that are asked for, in their order. */
  readonly steps: readonly string[];
  /** For a step, why the app cannot do without it. */
  readonly why?: Readonly<Record<string, string>>;
  /** Reads what is stored: `settings.sections` of the app's client. */
  readonly read: () => Promise<ClientResult<Standing, string>>;
  /** Makes the first account before the steps, with the options of
   *  `mountSetup`. Then everything that is not set yet is asked for. Left out
   *  for somebody who is signed in: only what the app cannot do without. */
  readonly account?: Omit<SetupOptions, "app" | "signal" | "onDone" | "heading">;
  /** Whether this person may change the settings. Default: yes. */
  readonly may?: boolean;
  /** What happens now, and the way into the app. */
  readonly end: {
    readonly text: string | ((standing: Standing) => string);
    readonly run: () => void;
  };
  readonly words?: Partial<FirstStartWords>;
  readonly signal?: AbortSignal;
}

const starts = instances();

/** Fills `host`, the panel of a gate page, with the steps. */
export function firstStart(host: HTMLElement, options: FirstStartOptions): void {
  const signal = starts.replace(host, options.signal);
  if (signal === null) {
    return;
  }
  const { app, sections, end, why = {} } = options;
  const words = { ...WORDS, ...options.words };
  const title = uid("first-start");
  let standing: Standing | undefined;
  /** Those that are shown. They stay the same until the end. */
  let names: readonly string[] = [];
  /** The place in `names`, and past them the end. */
  let at = 0;
  const done = new Set<string>();
  const skipped = new Set<string>();
  /** What has failed, with what to do again. */
  let failed: { readonly text: string; readonly run?: () => void } | undefined;
  let isReading = false;
  /** Counts the openings of a step, so each time it is drawn anew. */
  let turn = 0;
  let made: Section | undefined;

  const labelOf = (name: string): string =>
    sections.find((one) => one.name === name)?.label ?? name;
  const later = (): readonly string[] => names.slice(at + 1);

  const read = async (then: (now: Standing) => void): Promise<void> => {
    failed = undefined;
    isReading = true;
    render();
    const came = await options.read();
    if (signal.aborted) {
      return;
    }
    isReading = false;
    if (came.ok) {
      standing = came.data;
      then(came.data);
    } else {
      failed = {
        text: words.unread,
        run: () => {
          read(then).catch(reportError);
        },
      };
      render();
    }
  };
  const show = (to: number): void => {
    at = to;
    failed = undefined;
    made = undefined;
    turn += 1;
    render();
  };
  /** Shows another step after something a person has done. */
  const open = (to: number): void => {
    show(to);
    host.querySelector<HTMLElement>("h1")?.focus();
  };
  const next = (): void => {
    const missing = names.findIndex((name) => !canSkip(name, [], standing ?? { sections: [] }));
    open(at + 1 < names.length || missing < 0 ? at + 1 : missing);
  };
  /** Goes on once the server says that the app can. */
  const goOn = (): Promise<void> =>
    read((now) => {
      const name = names[at] ?? "";
      if (canSkip(name, later(), now)) {
        skipped.delete(name);
        done.add(name);
        next();
      } else {
        failed = { text: words.needed(app) };
        render();
      }
    });
  const skip = (): void => {
    skipped.add(names[at] ?? "");
    next();
  };
  /** Another step, once a person has let go what they typed in this one. */
  const leave = async (then: () => void): Promise<void> => {
    if ((await made?.leave()) !== false && !signal.aborted) {
      then();
    }
  };

  const button = (key: string, label: string, run: () => void, more: object = {}): Kid =>
    h("button", { key, class: "cp-button", type: "button", on: { click: run }, ...more }, label);
  /** What stands before the button that goes on. */
  const beside = (): Kid => [
    at > 0 &&
      button(
        "back",
        words.back,
        () => {
          leave(() => {
            open(at - 1);
          }).catch(reportError);
        },
        { "data-variant": "quiet" },
      ),
    standing !== undefined &&
      canSkip(names[at] ?? "", later(), standing) &&
      button("skip", words.skip, () => {
        leave(skip).catch(reportError);
      }),
  ];
  const track = (): Kid => {
    const stateOf = (name: string, i: number): "current" | "done" | "todo" =>
      i === at ? "current" : done.has(name) ? "done" : "todo";
    const saidOf = (name: string, i: number): string =>
      ({
        current: words.current,
        done: words.done,
        todo: skipped.has(name) ? words.skipped : words.toCome,
      })[stateOf(name, i)];
    const hidden = (text: string): Kid => h("span", { class: "cp-visually-hidden" }, text);
    return [
      h(
        "ol",
        { class: "cp-steps", role: "list", "aria-label": words.steps },
        names.map((name, i) =>
          h(
            "li",
            {
              key: name,
              "data-state": stateOf(name, i),
              "aria-current": i === at ? "step" : undefined,
            },
            i !== at && (done.has(name) || skipped.has(name))
              ? h(
                  "button",
                  {
                    type: "button",
                    on: {
                      click: () => {
                        leave(() => {
                          open(i);
                        }).catch(reportError);
                      },
                    },
                  },
                  labelOf(name),
                  hidden(saidOf(name, i)),
                )
              : [labelOf(name), i !== at && hidden(saidOf(name, i))],
          ),
        ),
      ),
      h(
        "p",
        { class: "cp-steps-compact" },
        words.step(at + 1, names.length),
        hidden(`: ${names.map((name, i) => labelOf(name) + saidOf(name, i)).join("; ")}`),
      ),
    ];
  };
  const fill = (name: string) => (box: Element, until: AbortSignal) => {
    const one = sections.find((had) => had.name === name);
    const life = AbortSignal.any([signal, until]);
    if (one === undefined) {
      return;
    }
    if (!("open" in one)) {
      made = section(box as HTMLElement, {
        ...one,
        name: one.label,
        submit: words.save,
        beside,
        onSaved: goOn,
        signal: life,
      });
      return;
    }
    const start = async (): Promise<void> => {
      await one.open(box as HTMLElement, {
        signal: life,
        waits: () => undefined,
        within: () => false,
      });
    };
    start().catch((error: unknown) => {
      if (!life.aborted) {
        failed = {
          text: words.unopened(one.label),
          run: () => {
            open(at);
          },
        };
        render();
        reportError(error);
      }
    });
  };
  const step = (name: string): Kid => {
    const isOwn = "open" in (sections.find((one) => one.name === name) ?? {});
    const isMissing = standing?.missing?.some((group) => group.includes(name)) === true;
    return [
      isMissing && why[name] !== undefined && h("p", { key: "why" }, why[name]),
      h("div", { key: `${name} ${String(turn)}`, use: fill(name) }),
      isOwn &&
        h(
          "div",
          { key: "actions", "data-part": "actions" },
          beside(),
          button(
            "go",
            words.goOn,
            () => {
              if (!isReading) {
                goOn().catch(reportError);
              }
            },
            { "data-variant": "primary", "aria-busy": isReading ? "true" : undefined },
          ),
        ),
    ];
  };
  const over = (now: Standing): Kid => [
    h("p", null, typeof end.text === "string" ? end.text : end.text(now)),
    h(
      "div",
      { "data-part": "actions" },
      button("open", words.open(app), end.run, { "data-variant": "primary" }),
    ),
  ];
  const render = (): void => {
    const name = names[at];
    draw(
      host,
      h(
        "div",
        { class: "cp-stack" },
        standing !== undefined && name !== undefined && track(),
        h(
          "h1",
          { key: "title", id: title, tabindex: "-1" },
          standing === undefined
            ? words.title(app)
            : name === undefined
              ? words.ready(app)
              : labelOf(name),
        ),
        options.may === false
          ? h("p", null, words.notYours)
          : [
              failed !== undefined &&
                h(
                  "div",
                  { key: "failed", class: "cp-notice", "data-tone": "danger", role: "alert" },
                  h("span", {
                    class: "cp-icon",
                    "data-cp-icon": "triangle-alert",
                    "aria-hidden": "true",
                  }),
                  h("div", { "data-part": "body" }, h("p", null, failed.text)),
                  failed.run !== undefined &&
                    button("again", words.again, failed.run, { "data-size": "sm" }),
                ),
              standing === undefined
                ? failed === undefined && h("p", { class: "cp-help" }, words.loading)
                : name === undefined
                  ? over(standing)
                  : step(name),
            ],
      ),
    );
  };

  const begin = (isNew: boolean): void => {
    host.replaceChildren();
    host.setAttribute("aria-labelledby", title);
    signal.addEventListener("abort", () => {
      host.removeAttribute("aria-labelledby");
      release(host);
    });
    if (options.may === false) {
      render();
      return;
    }
    read((now) => {
      names = stepsOf(options.steps, now, isNew);
      // A page that has only just loaded leaves the focus where it is.
      (isNew ? open : show)(0);
    }).catch(reportError);
  };
  if (options.account === undefined) {
    begin(false);
    return;
  }
  // Coming back to the page begins the account anew, until there is one.
  const making = new AbortController();
  mountSetup(host, {
    ...options.account,
    app,
    signal: AbortSignal.any([signal, making.signal]),
    onDone: () => {
      making.abort();
      begin(true);
    },
  });
}
