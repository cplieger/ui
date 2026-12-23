import { posix } from "node:path";

import type { ReportedHookContext, Reporter, TestCase, TestModule, Vitest } from "vitest/node";

/** Past the 30 s browser hook timeout, which a page that still answers reports on its own. */
const SILENCE_MS = 180_000;

interface Seen {
  readonly module: TestModule;
  readonly at: number;
  readonly wall: number;
  readonly last: string;
}

/**
 * A CI reporter for a page that stops answering, which vitest's in-page timeouts cannot end:
 * once a module in flight has reported nothing for three minutes, it writes `PROBE-SILENT` and
 * `PROBE-INFLIGHT` lines to stderr and ends the run failed.
 */
export class SilenceProbe implements Reporter {
  readonly #inFlight = new Map<string, Seen>();
  /** vitest 5.1.2 sends task updates in packs it does not await in turn, so a test's events can
   *  reach a reporter after its file's end: an ended file stays ended for the run. */
  readonly #ended = new Set<string>();

  onInit(vitest: Vitest): void {
    const timer = setInterval(() => {
      if (this.#endIfSilent(vitest)) {
        clearInterval(timer);
      }
    }, 10_000);
    timer.unref();
    vitest.onClose(() => {
      clearInterval(timer);
    });
  }

  onTestModuleQueued(module: TestModule): void {
    this.#seen(module, "its import started");
  }

  onTestModuleCollected(module: TestModule): void {
    this.#seen(module, "its tests were collected");
  }

  onTestModuleStart(module: TestModule): void {
    this.#seen(module, "its tests started");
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
    const key = keyOf(module);
    this.#ended.add(key);
    this.#inFlight.delete(key);
  }

  onTestRunEnd(): void {
    this.#inFlight.clear();
    this.#ended.clear();
  }

  #seen(module: TestModule, last: string): void {
    const key = keyOf(module);
    if (!this.#ended.has(key)) {
      this.#inFlight.set(key, { module, at: performance.now(), wall: Date.now(), last });
    }
  }

  #endIfSilent(vitest: Vitest): boolean {
    const now = performance.now();
    const silent = [...this.#inFlight.values()].filter((seen) => now - seen.at >= SILENCE_MS);
    if (silent.length === 0) {
      return false;
    }
    const line = (tag: string, { module, wall, last }: Seen): string =>
      `${tag} ${posix.relative(vitest.config.root, module.moduleId)} in ${module.project.name}: ` +
      `nothing since ${new Date(wall).toISOString()}, after ${last}\n`;
    process.stderr.write(
      [
        ...silent.map((entry) => line("PROBE-SILENT", entry)),
        ...[...this.#inFlight.values()].map((entry) => line("PROBE-INFLIGHT", entry)),
      ].join(""),
    );
    process.exitCode = 1;
    void vitest.exit(true);
    return true;
  }
}

/** vitest hands one file over as one object when it is queued and another once it is collected. */
function keyOf(module: TestModule): string {
  return `${module.project.name}\n${module.moduleId}`;
}

function moduleOf(hook: ReportedHookContext): TestModule {
  return hook.entity.type === "module" ? hook.entity : hook.entity.module;
}
