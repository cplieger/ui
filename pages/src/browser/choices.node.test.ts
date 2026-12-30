import { expect, test } from "vitest";

import { choicesBy } from "./choices.ts";

test("choices are read to the last page, and what has no value is none", async () => {
  const pages = [
    {
      items: [
        { id: 1, name: "One" },
        { id: null, name: "Gone" },
      ],
      next_cursor: "b",
    },
    { items: [{ id: 2 }] },
  ];
  const read = choicesBy(() =>
    Promise.resolve({ ok: true, status: 200, data: pages.shift(), headers: new Headers() }),
  );
  const call = { call: "shelves.list", args: [], value: "/id", text: "/name" };
  expect(await read(call, {}, new AbortController().signal)).toEqual([
    { value: "1", text: "One" },
    { value: "2", text: "2" },
  ]);
});
