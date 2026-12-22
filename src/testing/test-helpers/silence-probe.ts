import { relative } from "node:path";

import type { ReportedHookContext, Reporter, TestCase, TestModule, Vitest } from "vitest/node";

/** How long a module in flight may report nothing before the run ends: past the 30 s browser
 *  hook timeout, which a page that still answers reports on its own. */
export const SILENCE_MS = 180_000;

/** What a module in flight last reported, and when. */
interface Seen {
  readonly at: number;
  readonly last: string;
}

/**
 * A reporter for CI that ends a run whose page stopped answering. Vitest's test and hook timeouts
 * run inside the page, so such a page holds its job to the job's own time limit and leaves no
 * trace. Once a module in flight has reported nothing for {@link SILENCE_MS}, it writes a
 * `PROBE-SILENT` line for that module and a `PROBE-INFLIGHT` line for every module in flight to
 * stderr, then ends the run failed.
 */
export class SilenceProbe implements Reporter {
  readonly #inFlight = new Map<TestModule, Seen>();
  #vitest: Vitest | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;

  onInit(vitest: Vitest): void {
    this.#vitest = vitest;
    this.#timer = setInterval(() => {
      this.#check();
    }, 10_000);
    this.#timer.unref();
  }

  onTestModuleStart(module: TestModule): void {
    this.#seen(module, "the module started");
  }

  onTestCaseReady(test: TestCase): void {
    this.#seen(test.module, `"${test.fullName}" started`);
  }

  onTestCaseResult(test: TestCase): void {
    this.#seen(test.module, `"${test.fullName}" ended`);
  }

  onHookStart(hook: ReportedHookContext): void {
    this.#seen(moduleOf(hook), `${hook.name} started`);
  }

  onHookEnd(hook: ReportedHookContext): void {
    this.#seen(moduleOf(hook), `${hook.name} ended`);
  }

  onTestModuleEnd(module: TestModule): void {
    this.#inFlight.delete(module);
  }

  onTestRunEnd(): void {
    clearInterval(this.#timer);
  }

  #seen(module: TestModule, last: string): void {
    this.#inFlight.set(module, { at: Date.now(), last });
  }

  #check(): void {
    const now = Date.now();
    const silent = [...this.#inFlight].filter(([, seen]) => now - seen.at >= SILENCE_MS);
    if (silent.length === 0) {
      return;
    }
    clearInterval(this.#timer);
    const lines = [
      ...silent.map(([module, seen]) => this.#line("PROBE-SILENT", module, seen)),
      ...[...this.#inFlight].map(([module, seen]) => this.#line("PROBE-INFLIGHT", module, seen)),
    ];
    process.stderr.write(lines.join(""));
    process.exitCode = 1;
    void this.#vitest?.exit(true);
  }

  #line(tag: string, module: TestModule, seen: Seen): string {
    const path = relative(this.#vitest?.config.root ?? "", module.moduleId);
    const since = new Date(seen.at).toISOString();
    return `${tag} ${path} in ${module.project.name}: nothing since ${since}, after ${seen.last}\n`;
  }
}

function moduleOf(hook: ReportedHookContext): TestModule {
  return hook.entity.type === "module" ? hook.entity : hook.entity.module;
}
