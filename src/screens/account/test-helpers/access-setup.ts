// Puts `@cplieger/access`'s functions of the running test's fake, where it has
// one (`Fake` in fake.ts), before the package's own. No import of either here:
// a setup file that imports a module keeps vitest from mocking it.

import { vi } from "vitest";

vi.mock("@cplieger/access", async (original) => {
  const real = await original<Record<string, unknown>>();
  const made = (): Readonly<Record<string, unknown>> =>
    (globalThis as { readonly cpAccessFake?: Record<string, unknown> }).cpAccessFake ?? {};
  const seam = (name: string, value: unknown): unknown => {
    if (typeof value === "function") {
      return (...args: readonly unknown[]): unknown =>
        ((made()[name] ?? value) as (...a: readonly unknown[]) => unknown)(...args);
    }
    return name === "continuation"
      ? new Proxy(value as object, { get: (own, k) => Reflect.get(made()[name] ?? own, k) })
      : value;
  };
  return Object.fromEntries(Object.entries(real).map(([name, value]) => [name, seam(name, value)]));
});
