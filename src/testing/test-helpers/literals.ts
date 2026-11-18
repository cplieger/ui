import { readFileSync } from "node:fs";

import ts from "typescript";

/** The value of every string and every template with no `${` in the
 *  TypeScript file at `path`, in source order. */
export function literals(path: string): string[] {
  const file = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest);
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      out.push(node.text);
    }
    node.forEachChild(visit);
  };
  visit(file);
  return out;
}
