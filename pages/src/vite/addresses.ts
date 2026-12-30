/**
 * addresses.ts — the addresses of the pages as Go's `http.ServeMux` writes
 * them, so that a reload on one of them is answered.
 * @module
 */

import type { Plan } from "../plan.ts";

/** One pattern of a page, in the form of `httpserver.Page`. */
export interface Address {
  /** The page's name. The server takes each once, so a further pattern of the
   *  same page has a `$` behind it, which no page's name can hold. */
  readonly name: string;
  readonly pattern: string;
  readonly shell: string;
}

/** The folders of the tree, which the server answers before any page. */
const TREE = ["assets", "licenses"];
/** The address `/` alone. */
const START = "{$}";
const NAME = /^[A-Za-z_]\w*$/u;
const PLAIN = /^(?!\.{1,2}$)[\w.~-]+$/u;

/** The patterns of the pages, and `/` for the first one of the menu, which the
 *  browser opens there where no page has it. Throws where the server would
 *  refuse one, or answers something else there: a file, or a call in `calls`. */
export function addressesOf(
  { pages, menu }: Pick<Plan, "pages" | "menu">,
  calls: readonly string[],
): readonly Address[] {
  const taken = new Set([...TREE, ...calls.map((path) => path.split("/")[1])]);
  const all: { readonly page: string; readonly parts: readonly string[] }[] = [];
  for (const { page, at } of pages) {
    if (at === undefined) {
      continue;
    }
    const say = (why: string): never => {
      throw new Error(`pages/${page}.json /at: ${why}`);
    };
    if (!NAME.test(page)) {
      say(`the server takes a page's name only with letters, digits and _, not "${page}"`);
    }
    for (const parts of partsOf(at, say)) {
      if (taken.has(parts[0])) {
        say(`the server answers /${parts[0] ?? ""} itself`);
      }
      const other = all.find((one) => isClash(one.parts, parts));
      if (other !== undefined) {
        say(`"${other.page}" answers some of the same addresses, and neither is the narrower one`);
      }
      all.push({ page, parts });
    }
  }
  const [first] = menu;
  if (first !== undefined && !all.some(({ parts }) => parts[0] === START)) {
    all.push({ page: first.page, parts: [START] });
  }
  return all.map(({ page, parts }, i) => ({
    name: page + "$".repeat(all.slice(0, i).filter((one) => one.page === page).length),
    pattern: `/${parts.join("/")}`,
    shell: "index.html",
  }));
}

function partsOf(at: string, say: (why: string) => never): readonly (readonly string[])[] {
  if (at === "/") {
    return [[START]];
  }
  const all = at.slice(1).split("/");
  const parts = all.map((part, i) => {
    const [, name = "", more = ""] = /^:(.*?)([?*]?)$/u.exec(part) ?? [];
    if (name === "") {
      return PLAIN.test(part) ? part : say(`"${part}" cannot stand in an address`);
    }
    if (!NAME.test(name)) {
      say(`"${name}" is no name for a part of an address`);
    }
    if (more !== "" && i < all.length - 1) {
      say(`only the last part can be ":${name}${more}"`);
    }
    return more === "*" ? `{${name}...}` : `{${name}}`;
  });
  const open = parts.filter(isAny);
  if (new Set(open.map((part) => part.replace("...", ""))).size < open.length) {
    say("two parts of an address have the same name");
  }
  if (!at.endsWith("?")) {
    return [parts];
  }
  return [parts, parts.length === 1 ? [START] : parts.slice(0, -1)];
}

const isRest = (part: string): boolean => part.endsWith("...}");
const isAny = (part: string): boolean => part.startsWith("{") && part !== START;

/** Whether both answer the same address and neither is a part of the other,
 *  which `ServeMux` refuses. */
function isClash(one: readonly string[], two: readonly string[]): boolean {
  let isOneWider = false;
  let isTwoWider = false;
  for (let i = 0; i < Math.max(one.length, two.length); i++) {
    const [a, b] = [one[i], two[i]];
    if (a === undefined || b === undefined) {
      return false;
    }
    if (isRest(a) || isRest(b)) {
      isOneWider ||= !isRest(b);
      isTwoWider ||= !isRest(a);
      break;
    }
    if (!isAny(a) && !isAny(b) && a !== b) {
      return false;
    }
    isOneWider ||= isAny(a) && !isAny(b);
    isTwoWider ||= isAny(b) && !isAny(a);
  }
  return isOneWider === isTwoWider;
}
