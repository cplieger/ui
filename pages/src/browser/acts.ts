/**
 * acts.ts — the one run behind every button of every page: read again, ask,
 * send, wait until the page shows it, say it.
 * @module
 */

import { accountHintOf } from "@cplieger/reactive/fetch";
import { textOf } from "@cplieger/ui/list";

import type { Act, Plan } from "../plan.ts";
import { whyOf, type Answer, type Failure } from "./calls.ts";
import { thingOf, type App } from "./shown.ts";
import { argsOf, at, plain, type Here } from "./values.ts";

export interface Question {
  readonly title: string;
  readonly text?: string;
  /** The words of the button that says yes. */
  readonly press: string;
  readonly danger: boolean;
  readonly facts: readonly { readonly label: string; readonly value: string }[];
}
export interface Message {
  readonly kind: "info" | "success" | "warning" | "danger";
  readonly title: string;
  readonly undo?: () => Promise<void>;
}

/** The page that is open. */
export interface Open {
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
  readonly page: () => Open;
  readonly ask: (question: Question) => Promise<boolean>;
  readonly say: (message: Message) => void;
  /** Says that the server is waited for, until what it answers is called. */
  readonly wait: () => () => void;
  readonly go: (href: string) => void;
  readonly copy: (text: string) => Promise<void>;
  readonly signal: AbortSignal;
}

/** Runs `act` on what is `here`. `others` are the acts beside it, among them
 *  the one that takes it back. */
export type Run = (act: Act, here: Here, others?: readonly Act[]) => Promise<void>;
type Sends = Extract<Act["does"], { readonly call: string }>;

/** How long it waits for the server before it asks again, in ms. */
const PAUSE_MS = 3000;
const shownNow = (label: string): string =>
  `No answer came to "${label}". The page shows what the server has now.`;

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

  const failed = async (act: Act, failure: Failure): Promise<void> => {
    if (failure.mayHaveRun) {
      // Nobody knows whether it was done, until the page shows what is so.
      await untilShown(true);
      if (!signal.aborted) {
        around.say({ kind: "info", title: shownNow(app.words[act.label] ?? "") });
      }
      return;
    }
    const isLate = "code" in failure && around.again.includes(failure.code);
    if (isLate) {
      await around.page().fresh();
    }
    const title = whyOf(failure, app);
    if (title !== undefined) {
      around.say({ kind: isLate ? "warning" : "danger", title });
    }
  };

  const after = (act: Act, here: Here, others: readonly Act[], page: Open): void => {
    const { words, fill = {}, go } = act.then ?? {};
    const undo = others.find(({ name }) => name === act.undo);
    if (words !== undefined) {
      around.say({
        kind: "success",
        title: textOf(thingOf({ words, fill }, here, app)),
        ...(undo && { undo: () => run(undo, here) }),
      });
    }
    const href = go && app.href(go, here);
    if (href !== undefined && !page.isLeft()) {
      around.go(href);
    }
  };

  const perform = async (
    act: Act,
    { call, args }: Sends,
    here: Here,
    others: readonly Act[],
  ): Promise<void> => {
    const page = around.page();
    let now = here;
    if (act.read !== undefined) {
      const { account } = here;
      const read = await around.send(act.read.call, argsOf(act.read.args, here), account);
      if (read === undefined) {
        return;
      }
      if (!read.ok) {
        await failed(act, read);
        return;
      }
      if (accountHintOf(read.headers) !== account) {
        around.say({ kind: "danger", title: app.words["errors.account_mismatch"] ?? "" });
        return;
      }
      now = { ...here, read: read.data };
    }
    if (act.ask !== undefined && !(await around.ask(questionOf(act, act.ask, now, app)))) {
      return;
    }
    const answer = await around.send(call, argsOf(args, now), now.account);
    if (answer === undefined) {
      return;
    }
    if (!answer.ok) {
      await failed(act, answer);
      return;
    }
    await untilShown(false);
    if (!signal.aborted) {
      after(act, { ...now, answer: answer.data }, others, page);
    }
  };

  const run: Run = async (act, here, others = []) => {
    const { does } = act;
    if ("copy" in does) {
      await around.copy(plain(at(here.row, does.copy)));
      return;
    }
    if ("go" in does) {
      const href = app.href(does.go, here);
      if (href !== undefined) {
        around.go(href);
      }
      return;
    }
    const id = `${act.name} ${JSON.stringify(argsOf(does.args, here))}`;
    if (running.has(id)) {
      return;
    }
    running.add(id);
    try {
      await perform(act, does, here, others);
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
): Question {
  const written = (words: string): string => textOf(thingOf({ words, fill }, here, app));
  return {
    title: written(title),
    ...(text !== undefined && { text: written(text) }),
    press: written(press),
    danger: danger === true,
    facts: facts
      .map((fact) => ({
        label: app.words[fact.label ?? ""] ?? "",
        value: textOf(thingOf(fact, here, app)),
      }))
      .filter(({ value }) => value !== ""),
  };
}
