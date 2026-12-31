// A page of a sample app over a server made up of one function, drawn from the
// plan the checker makes of it.
import { check, type AppFiles, type Plan } from "../../check/check.ts";
import { runnerOf, type Message } from "../acts.ts";
import { addressesOf } from "../address.ts";
import type { Answer } from "../calls.ts";
import { choicesBy } from "../choices.ts";
import { still } from "../live.ts";
import { pageOf, type Makers } from "../page.ts";
import { fillIn, showOnce, type Question } from "../question.ts";
import { readsOf } from "../reads.ts";
import type { App } from "../shown.ts";

export function planOf(files: AppFiles): Plan {
  const { faults, plan } = check(files);
  if (plan === undefined) {
    throw new Error(faults.map(({ file, at, why }) => `${file} ${at}: ${why}`).join("\n"));
  }
  return plan;
}

export const done = (data: unknown): Answer => ({
  ok: true,
  status: 200,
  data,
  headers: new Headers({ "Account-Hint": '"ada"' }),
});

export const refused = (
  code: string,
  fields: readonly { readonly path: string; readonly code: string }[] = [],
): Answer => ({
  ok: false,
  failure: "refused",
  status: 409,
  code,
  envelope: {
    code,
    message: "for a developer",
    remediation: "",
    request_id: "1",
    fields: fields.map((one) => ({ ...one, message: "for a developer" })),
  },
  headers: new Headers(),
  mayHaveRun: false,
});

export type Args = Readonly<Record<string, unknown>>;
export interface Sample {
  readonly calls: { readonly call: string; readonly args: Args }[];
  readonly messages: Message[];
  readonly questions: Question[];
  /** The addresses the page has asked for, with "to" for a step for Back. */
  readonly steps: string[];
  readonly go: (address: string) => void;
}

/** Opens the page `name` of `plan` in `host`, over what `answer` gives. */
export function opened(
  host: HTMLElement,
  {
    plan,
    page: name,
    makers,
    answer,
    signal,
  }: {
    readonly plan: Plan;
    readonly page: string;
    readonly makers: Makers;
    readonly answer: (call: string, args: Args) => Answer | Promise<Answer>;
    readonly signal: AbortSignal;
  },
): Sample {
  const calls: Sample["calls"] = [];
  const messages: Message[] = [];
  const questions: Question[] = [];
  const steps: string[] = [];
  const send = async (call: string, args: Args): Promise<Answer> => {
    calls.push({ call, args });
    return answer(call, args);
  };
  const { routes, routeOf, placeOf, href } = addressesOf(plan.pages);
  const app: App = { words: plan.words, looks: plan.looks, href };
  const page = plan.pages.find((one) => one.page === name)!;
  let fresh: () => Promise<boolean> = () => Promise.resolve(true);
  const choices = choicesBy(send);
  const run = runnerOf({
    app,
    again: plan.again,
    send,
    choices,
    page: () => ({ fresh: () => fresh(), isLeft: () => false }),
    wait: () => () => undefined,
    signal,
    ask: (question) => {
      questions.push(question);
      return Promise.resolve(true);
    },
    fillIn: (asking) => fillIn(asking, signal),
    showOnce: (once) => showOnce(once, signal),
    say: (message) => messages.push(message),
    go: () => undefined,
    copy: () => Promise.resolve(),
  });
  const shown = pageOf(host, page, {
    app,
    makers,
    run,
    choices,
    reads: (changed) => {
      const reads = readsOf(page, { app, live: still, send, changed, signal });
      fresh = () => reads.now();
      return reads;
    },
    address: (terms, isNewStep) => {
      go(routes.href(routeOf({ page: name, path: {}, terms })), isNewStep);
      return Promise.resolve(true);
    },
    titled: (title) => (document.title = title),
    signal,
  });
  const go = (address: string, isNewStep = true): void => {
    steps.push(`${isNewStep ? "to" : "as"} ${address}`);
    const [path = "", search = ""] = address.split("?");
    const place = placeOf(routes.parse(path, search).route);
    shown.go(place?.path ?? {}, place?.terms ?? {});
  };
  return { calls, messages, questions, steps, go };
}
