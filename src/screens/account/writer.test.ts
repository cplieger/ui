import { expect, it } from "vitest";

import type { Runner } from "./run.js";
import { writer } from "./screen.js";

it("sends nothing for a write its runner calls after the screen ended", async () => {
  const life = new AbortController();
  let sent = 0;
  const late: Runner = async (_name, work) => {
    life.abort();
    return work();
  };
  const answer = await writer(late, life.signal)("auth.sign_in", () => {
    sent += 1;
    return Promise.resolve("signed in");
  });
  expect([answer, sent]).toEqual([null, 0]);
});

it("answers null for a write the runner rejects, and the work's own answer else", async () => {
  const { signal } = new AbortController();
  const refusing: Runner = () => Promise.reject(new Error("the queue is full"));
  await expect(
    writer(refusing, signal)("auth.setup", () => Promise.resolve(1)),
  ).resolves.toBeNull();
  const plain: Runner = (_name, work) => work();
  await expect(writer(plain, signal)("auth.setup", () => Promise.resolve(1))).resolves.toBe(1);
});
