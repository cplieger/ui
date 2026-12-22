import * as fc from "fast-check";

/**
 * `fc.assert` of an async property cut off after `timeLimitMs`, returning
 * only once its last run has ended. fast-check stops awaiting the run its
 * time limit cuts off, but the run goes on and its outcome is dropped
 * (https://fast-check.dev/api-reference/functions/interruptAfterTimeLimit.html),
 * so it would share the page with the next test. That run's failure is
 * thrown here, naming its inputs.
 */
export async function assertToLastRun<Ts extends [unknown, ...unknown[]]>(
  arbitraries: { [K in keyof Ts]: fc.Arbitrary<Ts[K]> },
  predicate: NoInfer<(...args: Ts) => Promise<void>>,
  timeLimitMs: number,
  params: NoInfer<Omit<fc.Parameters<Ts>, "plugins" | "interruptAfterTimeLimit">> = {},
): Promise<void> {
  let last: { readonly going: Promise<void>; readonly args: Ts } | undefined;
  const tracked = (...run: [...Ts, fc.PredicateExecutionContext]): Promise<void> => {
    const args = run.slice(0, -1) as Ts;
    const going = predicate(...args);
    last = { going, args };
    return going;
  };
  try {
    await fc.assert(fc.property<Ts>(...arbitraries, tracked), {
      ...params,
      // fast-check types its plugins for any property.
      plugins: [fc.interruptAfterTimeLimit(timeLimitMs) as fc.Plugin<Ts>],
    });
  } catch (err) {
    await last?.going.catch(() => undefined);
    throw err;
  }
  const cut = last;
  await cut?.going.catch((err: unknown) => {
    throw new Error(`a run past the time limit failed: ${fc.stringify(cut.args)}`, {
      cause: err,
    });
  });
}
