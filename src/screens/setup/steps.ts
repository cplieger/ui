/**
 * steps.ts — the first start of an app: its first account, then the sections of
 * its settings that it needs, one after another, each saved for good when it
 * is done.
 * @module
 */

import { takeFragmentToken } from "@cplieger/access";
import type { ClientResult } from "@cplieger/reactive/fetch";

import { draw, h, release, type Kid } from "../../core/draw/draw.js";
import { instances } from "../../core/lifetime/lifetime.js";
import { uid } from "../../core/tree/tree.js";
import { announce } from "../../feedback/announce/announce.js";
import { sentence } from "../../forms/draw/answered.js";
import { section } from "../../forms/draw/section.js";
import { guardLeaving, type Leaving } from "../../forms/form/leaving.js";
import type { FormSection, OwnSection } from "../../layout/settings/page.js";
import { mountSetup, type SetupOptions } from "../account/setup.js";
import { kept } from "../backups/kept.js";
import { askWay, bringSettings, type Begun, type Chosen, type SetupBackups } from "./bring.js";
import { canSkip, isMissing, stepsOf, type Standing } from "./plan.js";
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
  readonly read: (signal: AbortSignal) => Promise<ClientResult<Standing, string>>;
  /** Makes the first account before the steps, with the options of
   *  `mountSetup`. Then everything that is not set yet is asked for. Left out
   *  for somebody who is signed in: only what the app cannot do without. */
  readonly account?: Omit<SetupOptions, "app" | "signal" | "onDone" | "heading">;
  /** Offers to bring back a backup in place of a fresh start, where the app asks
   *  for a code: it does so once it has found one. It needs `account`. */
  readonly backups?: SetupBackups;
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

/** How long an answer is waited for, and after how long the page says so. */
const WAIT_MS = 30_000;
const SLOW_MS = 300;

const starts = instances();

/** Fills `host`, the panel of a gate page, with the steps. */
export function firstStart(host: HTMLElement, options: FirstStartOptions): void {
  const { app, end, why = {}, may = true } = options;
  const sections = new Map(options.sections.map((one) => [one.name, one]));
  const unknown = options.steps.find((name) => !sections.has(name));
  if (may && unknown !== undefined) {
    throw new TypeError(`firstStart: no section is named "${unknown}"`);
  }
  const signal = starts.replace(host, options.signal);
  if (signal === null) {
    return;
  }
  // What was drawn goes with it, so another call begins with an empty host.
  signal.addEventListener("abort", () => {
    release(host);
  });
  const words = { ...WORDS, ...options.words };
  const title = uid("first-start");
  let standing: Standing | undefined;
  /** Those that are shown. They stay the same until the end. */
  let names: readonly string[] = [];
  /** The place in `names`, and past them the end. */
  let at = 0;
  const done = new Set<string>();
  const skipped = new Set<string>();
  /** What a person has to know before the first step. */
  let news: string | undefined;
  /** What has failed, with what to do again. */
  let failed: { readonly text: string; readonly run?: () => void } | undefined;
  /** Whether a step of the app's own is there, once it has loaded. */
  let opened: "waits" | "yes" | "failed" = "waits";
  let isSaving = false;
  let isReading = false;
  let isSlow = false;
  /** Counts the readings, so an older answer never counts. */
  let asked = 0;
  /** Counts the openings of a step, so each time it is drawn anew. */
  let turn = 0;
  /** Asks before what was typed in the step is lost. */
  let made: Pick<Leaving, "leave"> | undefined;

  const labelOf = (name: string): string => sections.get(name)?.label ?? name;
  const later = (): readonly string[] => names.slice(at + 1);
  /** Whether a save or a reading decides right now where the page goes. */
  const isHeld = (): boolean => isSaving || isReading;

  const answer = async (): Promise<ClientResult<Standing, string> | undefined> => {
    const until = AbortSignal.any([signal, AbortSignal.timeout(WAIT_MS)]);
    const ended = new Promise<undefined>((resolve) => {
      until.addEventListener("abort", () => {
        resolve(undefined);
      });
    });
    try {
      return await Promise.race([options.read(until), ended]);
    } catch {
      return undefined;
    }
  };
  /** Reads what is stored. What has failed stays in sight until the answer
   *  comes. */
  const read = async (then: (now: Standing) => void | Promise<void>): Promise<void> => {
    asked += 1;
    const mine = asked;
    isReading = true;
    const slow = setTimeout(() => {
      isSlow = true;
      render();
    }, SLOW_MS);
    render();
    const came = await answer();
    clearTimeout(slow);
    if (signal.aborted || mine !== asked) {
      return;
    }
    isReading = false;
    isSlow = false;
    if (came?.ok === true) {
      standing = came.data;
      failed = undefined;
      await then(came.data);
    } else {
      failed = {
        text: came !== undefined && "envelope" in came ? sentence(came.envelope) : words.unread,
        run: () => {
          read(then).catch(reportError);
        },
      };
    }
    render();
  };
  const show = (to: number): void => {
    at = to;
    turn += 1;
    asked += 1;
    isReading = false;
    isSlow = false;
    opened = "waits";
    failed = undefined;
    made = undefined;
    render();
  };
  /** Shows another step after something a person has done. */
  const open = (to: number): void => {
    show(to);
    host.querySelector<HTMLElement>("h1")?.focus();
  };
  /** The end, unless the app has come to lack something that a step sets. */
  const finish = (now: Standing): void => {
    names = options.steps.filter((name) => names.includes(name) || isMissing(name, now));
    const first = names.findIndex((name) => isMissing(name, now));
    open(first < 0 ? names.length : first);
  };
  /** Another step, once a person has let go what they typed in this one. */
  const leave = async (then: () => void): Promise<void> => {
    const mine = turn;
    if ((await made?.leave()) !== false && mine === turn && !signal.aborted) {
      then();
    }
  };
  /** Goes on once the server says that the app can. Something may have been
   *  typed since it was saved. */
  const goOn = (): Promise<void> =>
    read(async (now) => {
      const name = names[at] ?? "";
      if (!canSkip(name, later(), now)) {
        failed = { text: words.needed(app) };
        return;
      }
      await leave(() => {
        skipped.delete(name);
        (isMissing(name, now) ? skipped : done).add(name);
        if (at + 1 < names.length) {
          open(at + 1);
        } else {
          finish(now);
        }
      });
    });
  const skip = (): void => {
    const name = names[at] ?? "";
    done.delete(name);
    skipped.add(name);
    if (at + 1 < names.length) {
      open(at + 1);
    } else {
      read((now) =>
        leave(() => {
          finish(now);
        }),
      ).catch(reportError);
    }
  };
  /** Another window or an older page may show what is no longer so. */
  const look = async (): Promise<void> => {
    if (standing === undefined || isHeld()) {
      return;
    }
    asked += 1;
    const mine = asked;
    const came = await answer();
    if (came?.ok === true && mine === asked && !isHeld() && !signal.aborted) {
      standing = came.data;
      if (at === names.length && came.data.missing.length > 0) {
        finish(came.data);
      } else {
        render();
      }
    }
  };

  const button = (key: string, label: string, run: () => void, more: object = {}): Kid =>
    h("button", { key, class: "cp-button", type: "button", on: { click: run }, ...more }, label);
  /** A press that leaves the step, held while a save or a reading decides. */
  const away = (then: () => void) => ({
    "aria-disabled": isHeld() ? "true" : undefined,
    on: {
      click: () => {
        if (!isHeld()) {
          leave(then).catch(reportError);
        }
      },
    },
  });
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
                    ...away(() => {
                      open(i);
                    }),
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
  const fill =
    (one: FormSection | OwnSection) =>
    (box: Element, until: AbortSignal): void => {
      const life = AbortSignal.any([signal, until]);
      if (!("open" in one)) {
        made = section(box as HTMLElement, {
          ...one,
          name: one.label,
          calls: {
            ...one.calls,
            save: async (...what) => {
              isSaving = true;
              render();
              try {
                return await one.calls.save(...what);
              } finally {
                isSaving = false;
                render();
              }
            },
          },
          submit: words.save,
          onSaved: goOn,
          signal: life,
        });
        return;
      }
      let waiting = 0;
      const leaving = guardLeaving(box, {
        waiting: () => waiting,
        drop: () => {
          waiting = 0;
        },
        signal: life,
      });
      made = leaving;
      const start = async (): Promise<void> => {
        await one.open(box as HTMLElement, {
          signal: life,
          waits: (changes) => {
            waiting = changes;
            leaving.changed();
          },
          within: () => false,
        });
        if (!life.aborted) {
          opened = "yes";
          render();
        }
      };
      start().catch((error: unknown) => {
        if (!life.aborted) {
          made = undefined;
          opened = "failed";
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
  const step = (name: string, now: Standing): Kid => {
    const one = sections.get(name);
    const isOwn = one !== undefined && "open" in one;
    return [
      isMissing(name, now) && why[name] !== undefined && h("p", { key: "why" }, why[name]),
      one !== undefined &&
        opened !== "failed" &&
        h("div", { key: `${name} ${String(turn)}`, use: fill(one) }),
      isOwn &&
        opened === "yes" &&
        h(
          "div",
          { key: "go" },
          button(
            "go",
            words.goOn,
            () => {
              if (!isHeld()) {
                goOn().catch(reportError);
              }
            },
            { "data-variant": "primary", "aria-busy": isReading ? "true" : undefined },
          ),
        ),
      h(
        "div",
        { key: "ways", class: "cp-cluster" },
        at > 0 &&
          h(
            "button",
            {
              key: "back",
              class: "cp-button",
              type: "button",
              "data-variant": "quiet",
              ...away(() => {
                open(at - 1);
              }),
            },
            words.back,
          ),
        // "Go on" of a step of the app's own asks nothing of it.
        (!isOwn || opened !== "yes") &&
          canSkip(name, later(), now) &&
          h(
            "button",
            {
              key: "skip",
              class: "cp-button",
              type: "button",
              "data-variant": "quiet",
              ...away(skip),
            },
            words.skip,
          ),
      ),
    ];
  };
  const over = (now: Standing): Kid =>
    now.missing.length > 0
      ? [
          h(
            "p",
            null,
            words.lacks(
              app,
              now.missing.map((group) => group.map(labelOf)),
            ),
          ),
          // With a notice above, its own button does the same.
          failed === undefined &&
            h(
              "div",
              null,
              button(
                "again",
                words.again,
                () => {
                  if (!isHeld()) {
                    read(finish).catch(reportError);
                  }
                },
                { "aria-busy": isReading ? "true" : undefined },
              ),
            ),
        ]
      : [
          h("p", null, typeof end.text === "string" ? end.text : end.text(now)),
          h(
            "div",
            null,
            button(
              "open",
              words.open(app),
              () => {
                // Another window may have taken away what was there.
                if (!isHeld()) {
                  read((then) => {
                    if (then.missing.length > 0) {
                      finish(then);
                    } else {
                      end.run();
                    }
                  }).catch(reportError);
                }
              },
              { "data-variant": "primary", "aria-busy": isReading ? "true" : undefined },
            ),
          ),
        ];
  const heading = (): Kid => {
    const name = names[at];
    if (standing === undefined || (name === undefined && standing.missing.length > 0)) {
      return words.title(app);
    }
    return name === undefined
      ? words.ready(app)
      : [
          h("span", { class: "cp-visually-hidden" }, `${words.step(at + 1, names.length)}: `),
          labelOf(name),
        ];
  };
  const problem = ({ text, run }: NonNullable<typeof failed>): Kid =>
    h(
      "div",
      { key: "failed", class: "cp-notice", "data-tone": "danger", role: "alert" },
      h("span", { class: "cp-icon", "data-cp-icon": "triangle-alert", "aria-hidden": "true" }),
      h("div", { "data-part": "body" }, h("p", null, text)),
      run !== undefined &&
        button(
          "again",
          words.again,
          () => {
            if (!isHeld()) {
              run();
            }
          },
          { "data-size": "sm", "aria-busy": isReading ? "true" : undefined },
        ),
    );
  const render = (): void => {
    if (signal.aborted) {
      return;
    }
    const name = names[at];
    draw(
      host,
      h(
        "div",
        { class: "cp-stack" },
        standing !== undefined && name !== undefined && track(),
        h("h1", { key: "title", id: title, tabindex: "-1" }, heading()),
        !may && h("p", { key: "not-yours" }, words.notYours),
        news !== undefined && at === 0 && h("p", { key: "news", role: "status" }, news),
        failed !== undefined && problem(failed),
        standing !== undefined && (name === undefined ? over(standing) : step(name, standing)),
        h("p", { key: "slow", class: "cp-help", role: "status" }, isSlow && words.loading),
      ),
    );
  };

  /** `isNew`: the account was made a moment ago. */
  const begin = (isNew: boolean): void => {
    host.replaceChildren();
    host.setAttribute("aria-labelledby", title);
    signal.addEventListener("abort", () => {
      host.removeAttribute("aria-labelledby");
    });
    render();
    if (!may) {
      return;
    }
    const again = (): void => {
      look().catch(reportError);
    };
    addEventListener("focus", again, { signal });
    addEventListener(
      "pageshow",
      ({ persisted }) => {
        if (persisted) {
          again();
        }
      },
      { signal },
    );
    if (isNew) {
      host.querySelector<HTMLElement>("h1")?.focus();
    }
    read((now) => {
      names = stepsOf(options.steps, now, isNew);
      // A page that has only just loaded leaves the focus where it is.
      (host.contains(document.activeElement) ? open : show)(0);
    }).catch(reportError);
  };
  const { account, backups } = options;
  /** The backup whose settings are to come back, over a reload. */
  const chosen = kept(() => sessionStorage, "cp-setup-settings");
  const clear = (): void => {
    release(host);
    host.replaceChildren();
  };
  /** Shows `body` under the app's name, and says it. */
  const say = (text: string | undefined, ...body: readonly Kid[]): void => {
    clear();
    draw(
      host,
      h(
        "div",
        { class: "cp-stack" },
        h("h1", { tabindex: "-1" }, words.title(app)),
        text !== undefined && h("p", null, text),
        ...body,
      ),
    );
    host.querySelector<HTMLElement>("h1")?.focus();
    if (text !== undefined) {
      announce(text);
    }
  };
  /** The settings of a backup come back before the steps ask for what is left. */
  const after = async (begun: Begun | undefined): Promise<void> => {
    const send = backups?.signedIn;
    let of = begun?.how === "settings" ? begun.of : undefined;
    while (of !== undefined && send !== undefined && !signal.aborted) {
      const mine: Chosen = of;
      say(words.settingsWait(mine.title));
      const began = (attempt: string): void => {
        chosen.set(JSON.stringify({ ...mine, attempt }));
      };
      const came = await bringSettings(send, mine, words, began, signal);
      const isAgain = came.isRefused === true && (await askAgain(came.text));
      news = came.isRefused === true ? undefined : came.text;
      of = isAgain ? { run: mine.run, agreed: mine.agreed, title: mine.title } : undefined;
    }
    if (!signal.aborted) {
      chosen.set(undefined);
    }
    if (!signal.aborted) {
      clear();
      begin(true);
    }
  };
  /** Whether a person wants to try it once more. */
  const askAgain = (text: string): Promise<boolean> =>
    new Promise((over) => {
      const way = (label: string, is: boolean, more: object = {}): Kid =>
        button(
          label,
          label,
          () => {
            over(is);
          },
          more,
        );
      say(
        text,
        h(
          "div",
          { class: "cp-cluster" },
          way(words.again, true, { "data-variant": "primary" }),
          way(words.without, false),
        ),
      );
    });
  if (account === undefined || !may) {
    // A page that was loaded again goes on with what it was at.
    const left = may ? chosenIn(chosen.get()) : undefined;
    if (left === undefined) {
      begin(false);
    } else {
      after({ how: "settings", code: "", of: left }).catch(reportError);
    }
    return;
  }
  // A code in the link leaves the address before anything is asked.
  const linked = backups === undefined ? undefined : takeFragmentToken("token");
  const make = (begun?: Begun): void => {
    if (begun?.how === "settings") {
      chosen.set(JSON.stringify(begun.of));
    }
    // Coming back to the page begins the account anew, until there is one.
    const making = new AbortController();
    let box = host;
    if (begun === undefined) {
      clear();
    } else {
      box = document.createElement("div");
      const fill = (own: Element): void => {
        own.append(box);
      };
      const text =
        begun.how === "back"
          ? words.isBack
          : begun.how === "settings"
            ? words.settingsNext(begun.of.title)
            : undefined;
      say(text, h("div", { use: fill }));
    }
    mountSetup(box, {
      ...account,
      app,
      ...(begun !== undefined && { heading: false }),
      // The data of a backup has a code of its own.
      token:
        begun?.how === "back"
          ? { ...account.token, value: "" }
          : {
              ...(linked !== undefined && { value: linked }),
              ...account.token,
              ...(begun !== undefined && { known: begun.code }),
            },
      signal: AbortSignal.any([signal, making.signal]),
      onDone: () => {
        making.abort();
        after(begun).catch(reportError);
      },
    });
  };
  const enter = async (from: SetupBackups): Promise<void> => {
    const state = await account.client.state();
    if (signal.aborted) {
      return;
    }
    if (!state.ok) {
      failed = {
        text: words.silent,
        run: () => {
          enter(from).catch(reportError);
        },
      };
      render();
      return;
    }
    failed = undefined;
    const { secure, setup_token_required: isAsked } = state.data;
    if (!secure || !isAsked) {
      make();
    } else if (isRestored(state)) {
      make({ how: "back" });
    } else {
      clear();
      askWay(host, {
        app,
        command: account.token?.command,
        first: account.token?.value ?? linked,
        backups: from,
        isRestored: async () => isRestored(await account.client.state()),
        words,
        signal,
        onBegun: make,
      });
    }
  };
  if (backups === undefined) {
    make();
  } else {
    enter(backups).catch(reportError);
  }
}

const chosenIn = (text = "null"): Chosen | undefined => {
  try {
    const one = JSON.parse(text) as Chosen | null;
    return typeof one?.run === "string" ? one : undefined;
  } catch {
    return undefined;
  }
};

/** Whether the accounts come from a backup, and nobody has set the app up
 *  since. */
const isRestored = (
  state: Awaited<ReturnType<NonNullable<FirstStartOptions["account"]>["client"]["state"]>>,
): boolean => state.ok && (state.data as { readonly restored?: boolean }).restored === true;
