import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..", "..");
const READERS = ["screens/account", "data/frame", "feedback/outcome"];

// answer.ts reads Retry-After, an HTTP-date (RFC 9110 section 10.2.3), not a wire instant.
const HTTP_DATE = "screens/account/answer.ts";

/** Each `Date.parse(text)` and `new Date(text)` in `files` whose argument may be a string. */
function textReads(files: string[]): string[] {
  const program = ts.createProgram(files, {
    strict: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ["lib.esnext.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    noEmit: true,
    skipLibCheck: true,
  });
  const checker = program.getTypeChecker();
  const textual = (e: ts.Expression): boolean =>
    (checker.getTypeAtLocation(e).flags &
      (ts.TypeFlags.StringLike | ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !==
    0;
  const found: string[] = [];
  for (const file of files) {
    const source = program.getSourceFile(file);
    if (source === undefined) {
      throw new Error(`${file} is not in the program`);
    }
    const visit = (node: ts.Node): void => {
      const parse =
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.getText() === "Date.parse";
      const construct = ts.isNewExpression(node) && node.expression.getText() === "Date";
      const arg = parse || construct ? node.arguments?.[0] : undefined;
      if (arg !== undefined && (parse || textual(arg))) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart());
        found.push(`${relative(SRC, file)}:${String(line + 1)}: ${node.getText()}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

describe("the wire instants of the account screens, the frame reader and the outcome cell", () => {
  it("are read through httpwire's parseInstant, never through Date.parse or new Date(text)", async () => {
    const files: string[] = [];
    for (const dir of READERS) {
      for (const f of await readdir(join(SRC, dir))) {
        const path = join(SRC, dir, f);
        if (f.endsWith(".ts") && !f.endsWith(".test.ts") && relative(SRC, path) !== HTTP_DATE) {
          files.push(path);
        }
      }
    }
    expect(files.length).toBeGreaterThan(READERS.length);
    expect(textReads(files)).toEqual([]);
  }, 60_000);
});
