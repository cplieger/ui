import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReportedHookContext, TestCase, TestModule, Vitest } from "vitest/node";

import { SILENCE_MS, SilenceProbe } from "./silence-probe.js";

const START = Date.parse("2026-12-22T03:44:27Z");

function moduleAt(path: string, project = "elements (chromium)"): TestModule {
  return {
    type: "module",
    moduleId: `/repo/${path}`,
    project: { name: project },
  } as unknown as TestModule;
}

function testIn(module: TestModule, fullName: string): TestCase {
  return { type: "test", module, fullName } as unknown as TestCase;
}

describe("SilenceProbe", () => {
  let exitCode: typeof process.exitCode;
  let written: string[];
  let exit: ReturnType<typeof vi.fn<Vitest["exit"]>>;
  let probe: SilenceProbe;

  beforeEach(() => {
    vi.useFakeTimers({ now: START });
    exitCode = process.exitCode;
    written = [];
    vi.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array) => {
      written.push(String(chunk));
      return true;
    });
    exit = vi.fn<Vitest["exit"]>(() => Promise.resolve());
    probe = new SilenceProbe();
    probe.onInit({ config: { root: "/repo" }, exit } as unknown as Vitest);
  });

  afterEach(() => {
    probe.onTestRunEnd();
    process.exitCode = exitCode;
    vi.useRealTimers();
  });

  it("ends the run failed once a module in flight reports nothing for SILENCE_MS", () => {
    const ime = moduleAt("src/core/ime/ime.test.ts");
    const form = moduleAt("src/forms/form/form.test.ts", "elements (firefox)");
    probe.onTestModuleStart(ime);
    probe.onTestCaseReady(testIn(ime, "ime > composes"));
    probe.onTestModuleStart(form);
    vi.advanceTimersByTime(SILENCE_MS - 20_000);
    const hook = { name: "afterEach", entity: testIn(form, "form > sends") };
    probe.onHookEnd(hook as ReportedHookContext);
    vi.advanceTimersByTime(20_000);
    expect(written.join("")).toBe(
      'PROBE-SILENT src/core/ime/ime.test.ts in elements (chromium): nothing since 2026-12-22T03:44:27.000Z, after "ime > composes" started\n' +
        'PROBE-INFLIGHT src/core/ime/ime.test.ts in elements (chromium): nothing since 2026-12-22T03:44:27.000Z, after "ime > composes" started\n' +
        "PROBE-INFLIGHT src/forms/form/form.test.ts in elements (firefox): nothing since 2026-12-22T03:47:07.000Z, after afterEach ended\n",
    );
    expect(process.exitCode).toBe(1);
    expect(exit).toHaveBeenCalledExactlyOnceWith(true);
    vi.advanceTimersByTime(SILENCE_MS);
    expect(exit).toHaveBeenCalledOnce();
  });

  it("counts a hook that never ends as silence", () => {
    const panel = moduleAt("src/overlays/panel/panel.test.ts");
    probe.onTestModuleStart(panel);
    probe.onHookStart({ name: "beforeAll", entity: panel } as ReportedHookContext);
    vi.advanceTimersByTime(SILENCE_MS);
    expect(written.join("")).toMatch(
      /^PROBE-SILENT src\/overlays\/panel\/panel\.test\.ts in elements \(chromium\): nothing since \S+, after beforeAll started\n/,
    );
  });

  it("keeps a run whose modules report within SILENCE_MS", () => {
    const list = moduleAt("src/data/list/list.test.ts");
    probe.onTestModuleStart(list);
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(SILENCE_MS - 10_000);
      probe.onTestCaseResult(testIn(list, `list > case ${String(i)}`));
    }
    expect(written).toEqual([]);
    expect(exit).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(exitCode);
  });

  it("forgets a module once it ends", () => {
    const press = moduleAt("src/core/press/press.test.ts");
    probe.onTestModuleStart(press);
    probe.onTestModuleEnd(press);
    vi.advanceTimersByTime(2 * SILENCE_MS);
    expect(written).toEqual([]);
    expect(exit).not.toHaveBeenCalled();
  });

  it("stops watching once the run ends", () => {
    probe.onTestModuleStart(moduleAt("src/core/realm/realm.test.ts"));
    probe.onTestRunEnd();
    vi.advanceTimersByTime(2 * SILENCE_MS);
    expect(written).toEqual([]);
    expect(exit).not.toHaveBeenCalled();
  });
});
