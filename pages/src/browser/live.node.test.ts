import { expect, test, vi } from "vitest";

import type { Answer } from "./calls.ts";
import { still } from "./live.ts";

const done = (data: unknown): Answer => ({
  ok: true,
  status: 200,
  data,
  headers: new Headers(),
});
const turn = (): Promise<void> => new Promise((over) => setTimeout(over));

test("two who ask at once do not stop each other, and both get what was read after they asked", async () => {
  const waiting: ((answer: Answer) => void)[] = [];
  const draw = vi.fn();
  const shown = still.show({
    call: "films.list",
    read: () => new Promise((give) => waiting.push(give)),
    draw,
    clear: () => undefined,
    onState: () => undefined,
  });
  await turn();
  const both = [shown.now(), shown.now()];
  await turn();
  // The first reading had begun before they asked, so theirs comes behind it.
  expect(waiting).toHaveLength(1);
  waiting[0]?.(done("old"));
  await turn();
  expect(waiting).toHaveLength(2);
  waiting[1]?.(done("new"));
  expect(await Promise.all(both)).toEqual([{ ok: true }, { ok: true }]);
  expect(draw.mock.calls).toEqual([["old"], ["new"]]);
});
