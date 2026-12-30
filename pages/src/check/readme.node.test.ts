// The app the guide begins with, as somebody would copy it.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { expect, it, onTestFinished } from "vitest";

import { check, lineOf } from "./check.ts";
import { readApp } from "./read-app.ts";

it("has no fault", () => {
  const guide = readFileSync(join(import.meta.dirname, "..", "..", "README.md"), "utf8");
  const root = mkdtempSync(join(tmpdir(), "pages-readme-"));
  onTestFinished(() => {
    rmSync(root, { recursive: true });
  });
  const files = [...guide.matchAll(/^`([^`\n]+)`\n\n```\w+\n([\s\S]*?)\n```$/gmu)];
  for (const [, name = "", content = ""] of files) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  const { faults, plan } = check(
    readApp(join(root, "web"), join(root, "openapi.json"), join(root, "web/api/client.gen.ts")),
  );
  expect(faults.map(lineOf)).toEqual([]);
  expect(plan?.pages.map(({ page }) => page)).toEqual(["book", "books"]);
});
