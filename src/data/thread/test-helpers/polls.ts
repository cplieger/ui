/**
 * The gallery's polls, from its copy of the server's wire shapes, mapped
 * onto the thread parts' poll as an app maps them, their times moved as
 * the gallery moves them, so the fixture's anchor is now.
 * @module
 */

import type { ThreadPoll } from "../thread.js";

interface WirePoll {
  readonly options: readonly { readonly option: string; readonly count: number }[];
  readonly state: "open" | "closed";
  readonly result?: { readonly outcome: "won" | "tied" | "none"; readonly options: string[] };
  readonly mine?: { readonly choice: string; readonly replace_by?: string };
}

interface WireRoot {
  readonly subject: string;
  readonly poll: WirePoll;
}

export interface Polls {
  /** The open poll's question. */
  readonly question: string;
  /** Open, with the reader's ballot inside its replace window. */
  readonly open: ThreadPoll;
  /** The reader's ballot on the open poll as its comment carries it. */
  readonly body: string;
  readonly won: ThreadPoll;
  readonly tied: ThreadPoll;
}

const toPoll = (p: WirePoll, shift: number): ThreadPoll => ({
  options: p.options,
  state: p.state,
  ...(p.result === undefined ? {} : { result: p.result }),
  ...(p.mine === undefined
    ? {}
    : {
        mine: {
          choice: p.mine.choice,
          ...(p.mine.replace_by === undefined
            ? {}
            : { replaceBy: Date.parse(p.mine.replace_by) + shift }),
        },
      }),
});

export async function loadPolls(): Promise<Polls> {
  const data = (await (
    await fetch(new URL("../../../../gallery/data/thread.json", import.meta.url))
  ).json()) as {
    anchor: string;
    poll: {
      root: { message: WireRoot & { poll: { mine: { ref: { id: number } } } } };
      items: { ref: { id: number }; body?: string }[];
    };
    closedPolls: WireRoot[];
  };
  const shift = Date.now() - Date.parse(data.anchor);
  const root = data.poll.root.message;
  const [first, second] = data.closedPolls;
  const mine = data.poll.items.find((i) => i.ref.id === root.poll.mine.ref.id);
  if (first === undefined || second === undefined || mine?.body === undefined) {
    throw new Error("the fixture has two closed polls and the reader's ballot");
  }
  return {
    question: root.subject,
    open: toPoll(root.poll, shift),
    body: mine.body,
    won: toPoll(first.poll, shift),
    tied: toPoll(second.poll, shift),
  };
}
