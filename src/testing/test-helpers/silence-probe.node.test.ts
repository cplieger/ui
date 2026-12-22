import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type { ReportedHookContext, TestCase, TestModule, Vitest } from "vitest/node";

import { SilenceProbe } from "./silence-probe.js";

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

/** What the probe writes when the Chromium module at `path` is the only one in flight. */
function alone(path: string, since: string, after: string): string {
  const rest = `${path} in elements (chromium): nothing since ${since}, after ${after}\n`;
  return `PROBE-SILENT ${rest}PROBE-INFLIGHT ${rest}`;
}

describe("SilenceProbe", () => {
  let exitCode: typeof process.exitCode;
  let written: string[];
  let stderr: MockInstance<typeof process.stderr.write>;
  let exit: ReturnType<typeof vi.fn<Vitest["exit"]>>;
  let probe: SilenceProbe;

  beforeEach(() => {
    vi.useFakeTimers({
      now: START,
      toFake: ["setInterval", "clearInterval", "Date", "performance"],
    });
    exitCode = process.exitCode;
    written = [];
    stderr = vi.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array) => {
      written.push(String(chunk));
      return true;
    });
    exit = vi.fn<Vitest["exit"]>(() => Promise.resolve());
    probe = new SilenceProbe();
    probe.onInit({ config: { root: "/repo" }, exit } as unknown as Vitest);
  });

  afterEach(() => {
    stderr.mockRestore();
    probe.onTestRunEnd();
    process.exitCode = exitCode;
    vi.useRealTimers();
  });

  it("ends the run failed once a module in flight reports nothing for three minutes", () => {
    const ime = moduleAt("src/core/ime/ime.test.ts");
    const form = moduleAt("src/forms/form/form.test.ts", "elements (firefox)");
    probe.onTestModuleStart(ime);
    probe.onTestCaseReady(testIn(ime, "ime > composes"));
    probe.onTestModuleStart(form);
    vi.advanceTimersByTime(160_000);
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
    vi.advanceTimersByTime(180_000);
    expect(exit).toHaveBeenCalledOnce();
  });

  it("watches a module from the start of its import", () => {
    probe.onTestModuleQueued(moduleAt("src/core/ime/ime.test.ts"));
    vi.advanceTimersByTime(180_000);
    expect(written.join("")).toBe(
      alone("src/core/ime/ime.test.ts", "2026-12-22T03:44:27.000Z", "its import started"),
    );
    expect(exit).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("counts a hook that never ends as silence", () => {
    const panel = moduleAt("src/overlays/panel/panel.test.ts");
    probe.onTestModuleStart(panel);
    probe.onHookStart({ name: "beforeAll", entity: panel } as ReportedHookContext);
    vi.advanceTimersByTime(180_000);
    expect(written.join("")).toMatch(
      /^PROBE-SILENT src\/overlays\/panel\/panel\.test\.ts in elements \(chromium\): nothing since \S+, after beforeAll started\n/,
    );
  });

  it("counts three minutes from the last event and ends the run at the next check", () => {
    const list = moduleAt("src/data/list/list.test.ts");
    vi.advanceTimersByTime(5_000);
    probe.onTestModuleStart(list);
    vi.advanceTimersByTime(179_000);
    probe.onTestCaseResult(testIn(list, "list > keeps its rows"));
    vi.advanceTimersByTime(185_999);
    expect(written).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(written.join("")).toBe(
      alone(
        "src/data/list/list.test.ts",
        "2026-12-22T03:47:31.000Z",
        '"list > keeps its rows" ended',
      ),
    );
    expect(exit).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("measures the silence on the monotonic clock, not the wall clock", () => {
    probe.onTestModuleStart(moduleAt("src/core/press/press.test.ts"));
    vi.advanceTimersByTime(10_000);
    vi.setSystemTime(START + 3_600_000);
    vi.advanceTimersByTime(169_999);
    expect(written).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(written.join("")).toBe(
      alone("src/core/press/press.test.ts", "2026-12-22T03:44:27.000Z", "its tests started"),
    );
  });

  it("keeps a run whose modules report within three minutes", () => {
    const list = moduleAt("src/data/list/list.test.ts");
    probe.onTestModuleStart(list);
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(170_000);
      probe.onTestCaseResult(testIn(list, `list > case ${String(i)}`));
    }
    expect(written).toEqual([]);
    expect(exit).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(exitCode);
  });

  it("follows a file by its path and project, not by the object vitest hands over", () => {
    probe.onTestModuleQueued(moduleAt("src/core/press/press.test.ts"));
    probe.onTestModuleQueued(moduleAt("src/core/press/press.test.ts", "elements (firefox)"));
    const started = moduleAt("src/core/press/press.test.ts");
    probe.onTestModuleStart(started);
    probe.onTestModuleEnd(started);
    vi.advanceTimersByTime(180_000);
    expect(written.join("")).toBe(
      "PROBE-SILENT src/core/press/press.test.ts in elements (firefox): nothing since 2026-12-22T03:44:27.000Z, after its import started\n" +
        "PROBE-INFLIGHT src/core/press/press.test.ts in elements (firefox): nothing since 2026-12-22T03:44:27.000Z, after its import started\n",
    );
  });

  it("forgets a module once it ends", () => {
    const press = moduleAt("src/core/press/press.test.ts");
    probe.onTestModuleStart(press);
    probe.onTestModuleEnd(press);
    vi.advanceTimersByTime(360_000);
    expect(written).toEqual([]);
    expect(exit).not.toHaveBeenCalled();
  });

  it("forgets every module when a run ends and watches the next run", () => {
    probe.onTestModuleStart(moduleAt("src/core/realm/realm.test.ts"));
    probe.onTestRunEnd();
    vi.advanceTimersByTime(360_000);
    expect(written).toEqual([]);
    probe.onTestModuleQueued(moduleAt("src/core/scroll/scroll.test.ts"));
    vi.advanceTimersByTime(180_000);
    expect(written.join("")).toBe(
      alone("src/core/scroll/scroll.test.ts", "2026-12-22T03:50:27.000Z", "its import started"),
    );
    expect(exit).toHaveBeenCalledExactlyOnceWith(true);
  });
});
