/**
 * acts.ts — the one run behind every button of every page: read again, ask,
 * send, wait until the page shows it, say it.
 * @module
 */

import { accountHintOf } from "@cplieger/reactive/fetch";
import { textOf } from "@cplieger/ui/list";

import type { Act, Call, Plan } from "../plan.ts";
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
  readonly kind: "success" | "warning" | "danger";
  readonly title: string;
  readonly undo?: () => Promise<void>;
}

/** What an act needs of the page around it. */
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
  /** Reads what the page shows once more, and ends when it stands there. */
  readonly fresh: () => Promise<void>;
  readonly ask: (question: Question) => Promise<boolean>;
  readonly say: (message: Message) => void;
  readonly go: (href: string) => void;
  readonly copy: (text: string) => Promise<void>;
}

/** Runs `act` on what is `here`. `others` are the acts beside it, among them
 *  the one that takes it back. */
export type Run = (act: Act, here: Here, others?: readonly Act[]) => Promise<void>;

export function runnerOf(around: Around): Run {
  const { app } = around;
  /** What is on its way. The same act on the same thing is not sent twice,
   *  wherever its buttons stand. */
  const running = new Set<string>();

  const failed = async (failure: Failure): Promise<void> => {
    const isLate = "code" in failure && around.again.includes(failure.code);
    const why = whyOf(failure, app);
    if (failure.mayHaveRun || isLate) {
      await around.fresh();
    }
    if (why !== undefined) {
      around.say({ kind: failure.mayHaveRun || isLate ? "warning" : "danger", title: why });
    }
  };

  /** The data of an answer in `ok`, or nothing once it is said why not. */
  const answered = async (
    { call, args }: Call,
    here: Here,
  ): Promise<Extract<Answer, { readonly ok: true }> | undefined> => {
    const sent = argsOf(args, here);
    const id = `${call} ${JSON.stringify(sent)}`;
    if (running.has(id)) {
      return undefined;
    }
    running.add(id);
    try {
      const answer = await around.send(call, sent, here.account);
      if (answer?.ok === false) {
        await failed(answer);
        return undefined;
      }
      return answer;
    } finally {
      running.delete(id);
    }
  };

  const after = (act: Act, here: Here, others: readonly Act[]): void => {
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
    if (href !== undefined) {
      around.go(href);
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
    let now = here;
    if (act.read !== undefined) {
      const read = await answered(act.read, here);
      if (read === undefined) {
        return;
      }
      now = { ...here, read: read.data, account: accountHintOf(read.headers) };
    }
    if (act.ask !== undefined && !(await around.ask(questionOf(act, act.ask, now, app)))) {
      return;
    }
    const answer = await answered(does, now);
    if (answer === undefined) {
      return;
    }
    await around.fresh();
    after(act, { ...now, answer: answer.data }, others);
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
