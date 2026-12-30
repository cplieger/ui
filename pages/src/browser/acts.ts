/**
 * acts.ts — the one run behind every button of every page: read again, ask,
 * send, wait until the page shows it, say it.
 * @module
 */

import { accountHintOf } from "@cplieger/reactive/fetch";
import type { Field, FieldRefusal, FormShown } from "@cplieger/ui/form";
import { number } from "@cplieger/ui/format";
import { textOf } from "@cplieger/ui/list";

import type { Act, Arg, Asked, Plan } from "../plan.ts";
import { refusalsOf, whyOf, type Answer, type Failure } from "./calls.ts";
import type { ReadChoices } from "./choices.ts";
import type { Asking, Once, Question } from "./question.ts";
import { thingOf, type App } from "./shown.ts";
import { argsOf, at, holds, plain, valueOf, type Here } from "./values.ts";

export interface Message {
  readonly kind: "info" | "success" | "warning" | "danger";
  readonly title: string;
  readonly undo?: () => Promise<unknown>;
}

/** The page that is open. */
interface Open {
  /** Reads what it shows once more. Whether the server has answered to all of
   *  it, and that stands there. */
  readonly fresh: () => Promise<boolean>;
  readonly isLeft: () => boolean;
}

/** What an act needs of the app around it. */
export interface Around {
  readonly app: App;
  readonly again: Plan["again"];
  /** Sends a call for the account that was shown what it acts on. It asks for
   *  a fresh sign-in where the server wants one, and answers `undefined` where
   *  a person gave none. */
  readonly send: (
    call: string,
    args: Readonly<Record<string, unknown>>,
    account: string | undefined,
  ) => Promise<Answer | undefined>;
  readonly choices: ReadChoices;
  readonly page: () => Open;
  readonly ask: (question: Question) => Promise<boolean>;
  /** Asks until what was filled in is taken. Whether it was. */
  readonly fillIn: (asking: Asking) => Promise<boolean>;
  readonly showOnce: (once: Once) => Promise<void>;
  readonly say: (message: Message) => void;
  /** Says that the server is waited for, until what it answers is called. */
  readonly wait: () => () => void;
  readonly go: (href: string) => void;
  readonly copy: (text: string) => Promise<void>;
  readonly signal: AbortSignal;
}

interface RunOptions {
  /** The acts beside it, among them the one that takes it back. */
  readonly others?: readonly Act[];
  /** The rows it acts on by their titles, where a person chose several. */
  readonly titles?: readonly string[];
  /** Shows why it was not done, in place of a message. */
  readonly own?: {
    /** Whether it can show it at this field. */
    readonly has: (path: string) => boolean;
    readonly refuse: (why: readonly FieldRefusal[]) => void;
  };
}
/** Runs `act` on what is `here`. Whether it was done, once the page shows it. */
export type Run = (act: Act, here: Here, options?: RunOptions) => Promise<boolean>;
type Sends = Extract<Act["does"], { readonly call: string }>;
/** What a field of a question holds. */
type Fixed = string | number | boolean;

/** How long it waits for the server before it asks again, in ms. */
const PAUSE_MS = 3000;
const WORDS = {
  shownNow: (label: string): string =>
    `No answer came to "${label}". The page shows what the server has now.`,
  chosen: (n: number): string => `${number(n)} selected`,
  apart: "What you have selected has no choice in common. Select fewer.",
};

export function runnerOf(around: Around): Run {
  const { app, signal } = around;
  /** What is at work, from its question until the page shows what came of it.
   *  The same act on the same thing is not begun twice, wherever its buttons
   *  stand. */
  const running = new Set<string>();

  /** Reads until the page shows what the server has, and says that it waits
   *  from the start where `isLost`, else once a reading has failed. */
  const untilShown = async (isLost: boolean): Promise<void> => {
    let end = isLost ? around.wait() : undefined;
    while (!signal.aborted && !(await around.page().fresh())) {
      end ??= around.wait();
      await new Promise((over) => setTimeout(over, PAUSE_MS));
    }
    end?.();
  };

  const isLate = (failure: Failure): boolean =>
    "code" in failure && around.again.includes(failure.code);

  const failed = async (act: Act, failure: Failure, own: RunOptions["own"]): Promise<void> => {
    const say = (kind: Message["kind"], title: string): void => {
      if (own === undefined) {
        around.say({ kind, title });
      } else {
        own.refuse([{ text: title }]);
      }
    };
    if (failure.mayHaveRun) {
      // Nobody knows whether it was done, until the page shows what is so.
      await untilShown(true);
      if (!signal.aborted) {
        say("info", WORDS.shownNow(app.words[act.label] ?? ""));
      }
      return;
    }
    if (isLate(failure)) {
      await around.page().fresh();
    } else if (own !== undefined) {
      own.refuse(await refusalsOf(failure, app, own.has));
      return;
    }
    const title = whyOf(failure, app);
    if (title !== undefined) {
      say(isLate(failure) ? "warning" : "danger", title);
    }
  };

  /** Shows what came of it, and waits until the page does too. */
  const after = async (act: Act, here: Here, others: readonly Act[], page: Open): Promise<void> => {
    const { words, fill = {}, go } = act.then ?? {};
    const undo = others.find(({ name }) => name === act.undo);
    const title = words && textOf(thingOf({ words, fill }, here, app));
    const facts = factsOf(act, here, app);
    // The page may wait for long, and nobody else has a new key.
    await Promise.all([
      facts.length > 0 && around.showOnce({ title: title ?? app.words[act.label] ?? "", facts }),
      untilShown(false),
    ]);
    if (signal.aborted) {
      return;
    }
    if (facts.length === 0 && title !== undefined) {
      around.say({
        kind: "success",
        title,
        ...(undo && { undo: () => run(undo, here) }),
      });
    }
    const href = go && app.href(go, here);
    if (href !== undefined && !page.isLeft()) {
      around.go(href);
    }
  };

  /** Asks what stands before the act, and sends it. `undefined` where a person
   *  has said no. */
  const sent = async (
    act: Act,
    { call, args }: Sends,
    here: Here,
    titles: readonly string[],
  ): Promise<Answer | undefined> => {
    const { ask } = act;
    if (ask === undefined) {
      return around.send(call, argsOf(args, here), here.account);
    }
    const question = questionOf(act, ask, here, app, titles);
    if (ask.fields.length === 0) {
      return (await around.ask(question))
        ? around.send(call, argsOf(args, here), here.account)
        : undefined;
    }
    if (ask.fields.some((asked) => isLeftWithout(asked, here, app))) {
      around.say({ kind: "info", title: WORDS.apart });
      return undefined;
    }
    let answer: Answer | undefined;
    const names = ask.fields.map(({ name }) => name);
    const isTaken = await around.fillIn({
      ...question,
      fields: ask.fields.map((asked) => fieldOf(asked, here, around)),
      start: startOf(ask.fields, here, app),
      send: async (filled) => {
        const own = ask.fields.flatMap(({ name, to, number: isNumber }): readonly Arg[] => {
          const is = filledIn(filled, name);
          const value = isNumber === true && is !== undefined ? Number(is) : is;
          return value === undefined ? [] : [{ to, value: { from: "is", value } }];
        });
        answer = await around.send(call, argsOf([...args, ...own], here), here.account);
        if (answer === undefined) {
          return [];
        }
        return answer.ok || answer.mayHaveRun || isLate(answer)
          ? undefined
          : refusalsOf(answer, app, (path) => names.includes(path));
      },
    });
    return isTaken ? answer : undefined;
  };

  const perform = async (
    act: Act,
    does: Sends,
    here: Here,
    { others = [], titles = [], own }: RunOptions,
  ): Promise<boolean> => {
    const page = around.page();
    let now = here;
    if (act.read !== undefined) {
      const { account } = here;
      const read = await around.send(act.read.call, argsOf(act.read.args, here), account);
      if (read === undefined) {
        return false;
      }
      if (!read.ok) {
        await failed(act, read, own);
        return false;
      }
      if (accountHintOf(read.headers) !== account) {
        around.say({ kind: "danger", title: app.words["errors.account_mismatch"] ?? "" });
        return false;
      }
      now = { ...here, read: read.data };
    }
    const answer = await sent(act, does, now, titles);
    if (answer === undefined) {
      return false;
    }
    if (!answer.ok) {
      await failed(act, answer, own);
      return false;
    }
    await after(act, { ...now, answer: answer.data }, others, page);
    return true;
  };

  const run: Run = async (act, here, options = {}) => {
    const { does } = act;
    if ("copy" in does) {
      await around.copy(plain(at(here.row, does.copy)));
      return true;
    }
    if ("go" in does) {
      const href = app.href(does.go, here);
      if (href !== undefined) {
        around.go(href);
      }
      return true;
    }
    const id = `${act.name} ${JSON.stringify(argsOf(does.args, here))}`;
    if (running.has(id)) {
      return false;
    }
    running.add(id);
    try {
      return await perform(act, does, here, options);
    } finally {
      running.delete(id);
    }
  };
  return run;
}

function questionOf(
  { danger }: Act,
  { title, text, press, fill = {}, facts }: NonNullable<Act["ask"]>,
  here: Here,
  app: App,
  titles: readonly string[],
): Question {
  const written = (words: string): string => textOf(thingOf({ words, fill }, here, app));
  const shown = facts.map((fact) => ({
    label: app.words[fact.label ?? ""] ?? "",
    value: textOf(thingOf(fact, here, app)),
  }));
  // Several rows are named one by one: some of them may be out of view.
  const chosen =
    titles.length === 0 ? [] : [{ label: WORDS.chosen(titles.length), value: titles.join(", ") }];
  return {
    title: written(title),
    ...(text !== undefined && { text: written(text) }),
    press: written(press),
    danger: danger === true,
    facts: [...chosen, ...shown.filter(({ value }) => value !== "")],
  };
}

/** What was filled in under `name`. An empty field sends nothing. */
const filledIn = (filled: FormShown["data"], name: string): Fixed | undefined => {
  const value = filled[name];
  return ["string", "number", "boolean"].includes(typeof value) && value !== ""
    ? (value as Fixed)
    : undefined;
};

/** What `asked` can be, where it stands in the plan or in the row's offer. */
const choicesIn = ({ choices, offer }: Asked, here: Here, { words }: App) => {
  const offered = offer === undefined ? undefined : at(here.offer, offer);
  const all = choices?.map((one) => ({ value: one.value, text: words[one.words] ?? one.value }));
  if (offer === undefined) {
    return all ?? [];
  }
  return (Array.isArray(offered) ? offered : []).map((one: unknown) => {
    const value = plain(one);
    return all?.find((choice) => choice.value === value) ?? { value, text: value };
  });
};

/** Whether it needs a choice, and the offer has none. */
const isLeftWithout = (asked: Asked, here: Here, app: App): boolean =>
  asked.needed && asked.offer !== undefined && choicesIn(asked, here, app).length === 0;

/** What `act` shows once of its answer. */
const factsOf = ({ then }: Act, here: Here, app: App): Once["facts"] =>
  (then?.facts ?? [])
    .map((fact) => {
      const secret = "show" in fact && fact.show === "secret";
      const value = !secret
        ? textOf(thingOf(fact, here, app))
        : holds(fact.when, here)
          ? (valueOf(fact.value, here) ?? "")
          : "";
      return { label: app.words[fact.label ?? ""] ?? "", value: plain(value), secret };
    })
    .filter(({ value }) => value !== "");

function fieldOf(
  asked: Asked,
  here: Here,
  { app, choices }: Pick<Around, "app" | "choices">,
): Field {
  const { name, kind, needed, read } = asked;
  const own = { name, label: app.words[asked.label] ?? "" };
  switch (kind) {
    case "yes":
      return { ...own, kind };
    case "text":
    case "number":
      return { ...own, kind, needed };
    case "choice":
      return {
        ...own,
        kind,
        needed,
        choices:
          read === undefined
            ? choicesIn(asked, here, app)
            : { read: (_, signal) => choices(read, here, signal) },
      };
  }
}

/** A yes or no begins as no, and a choice that leaves none is made already. */
const startOf = (fields: readonly Asked[], here: Here, app: App): FormShown["data"] =>
  Object.fromEntries(
    fields.flatMap((asked): readonly (readonly [string, string | boolean])[] => {
      const { name, kind, needed, read } = asked;
      if (kind === "yes") {
        return [[name, false]];
      }
      const [first, second] =
        kind === "choice" && needed && read === undefined ? choicesIn(asked, here, app) : [];
      return first === undefined || second !== undefined ? [] : [[name, first.value]];
    }),
  );
