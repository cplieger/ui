/**
 * addresses.ts — the addresses of the pages as Go's `http.ServeMux` writes
 * them, so that a reload on one of them is answered.
 * @module
 */

import { OWN, PLACES, type Plan } from "../plan.ts";

/** One pattern of a page, in the form of `httpserver.Page`. */
export interface Address {
  /** The page's name. The server takes each once, so a further pattern of the
   *  same page has a `$` behind it, and what is no page has one in front: no
   *  page's name can hold one. */
  readonly name: string;
  readonly pattern: string;
  readonly shell: string;
}

/** What the server answers before any page. */
const TREE = ["assets", "licenses", "index.html", "home.html", "bundle.json", "favicon.ico"];
/** The address `/` alone. */
const START = "{$}";
const NAME = /^[A-Za-z_]\w*$/u;
const PLAIN = /^(?!\.{1,2}$)[\w.~-]+$/u;

/** The patterns of the pages, and `/` for the home, or else for the first page
 *  of the menu, which the browser opens there where no page has it. Tells `say`
 *  where the server would refuse one, or answers something else there: a file, or
 *  a call in `calls`. */
export function addressesOf(
  {
    pages,
    menu,
    accounts,
    home,
    own = [],
  }: Pick<Plan, "pages" | "menu" | "accounts" | "home"> & Partial<Pick<Plan, "own">>,
  calls: readonly string[],
  say: (page: string, why: string) => void,
): readonly Address[] {
  const taken = new Set([...TREE, ...calls.map((path) => path.split("/")[1])]);
  const all: { readonly page: string; readonly parts: readonly string[] }[] = own.flatMap((name) =>
    OWN[name].flatMap((path: string) => {
      const found = partsOf(path);
      return typeof found === "string" ? [] : found.map((parts) => ({ page: `$${name}`, parts }));
    }),
  );
  /** What is wrong with it, or `undefined`. */
  const faultOf = (page: string, parts: readonly string[]): string | undefined => {
    if (home === true && parts[0] === START) {
      return "/ is the home that app.json names";
    }
    if (taken.has(parts[0])) {
      return `the server answers /${parts[0] ?? ""} itself`;
    }
    const mine = own.find((name) => name === parts[0]);
    if (mine !== undefined) {
      return `/${mine} is a page that ui draws in every app`;
    }
    const place = accounts && PLACES.find((one) => one === `/${parts.join("/")}`);
    if (place !== undefined) {
      return `${place} is where people sign in`;
    }
    const other = all.find((one) => one.page !== page && isClash(one.parts, parts));
    if (other === undefined) {
      return undefined;
    }
    const whose = other.page.startsWith("$")
      ? `/${other.parts.join("/")}, a page that ui draws in every app,`
      : `"${other.page}"`;
    return `${whose} answers some of the same addresses, and neither is the narrower one`;
  };
  for (const { page, at } of pages) {
    if (at?.startsWith("/") !== true) {
      continue;
    }
    if (!NAME.test(page)) {
      say(page, `the server takes a page's name only with letters, digits and _, not "${page}"`);
      continue;
    }
    const found = partsOf(at);
    const why =
      typeof found === "string" ? found : found.flatMap((parts) => faultOf(page, parts) ?? [])[0];
    if (why !== undefined) {
      say(page, why);
    } else if (typeof found !== "string") {
      all.push(...found.map((parts) => ({ page, parts })));
    }
  }
  const [first] = menu;
  if (home !== true && first !== undefined && !all.some(({ parts }) => parts[0] === START)) {
    all.push({ page: first.page, parts: [START] });
  }
  const places = accounts === undefined ? [] : PLACES;
  return [
    ...all.map(({ page, parts }, i) => ({
      name: page + "$".repeat(all.slice(0, i).filter((one) => one.page === page).length),
      pattern: `/${parts.join("/")}`,
    })),
    ...places.map((path) => ({ name: `$${path.slice(1).replace("-", "_")}`, pattern: path })),
  ]
    .map((one) => ({ ...one, shell: "index.html" }))
    .concat(home === true ? [{ name: "$home", pattern: `/${START}`, shell: "home.html" }] : []);
}

/** The parts of an address as patterns, two where its last part may be missing,
 *  or what is wrong with it. */
function partsOf(at: string): readonly (readonly string[])[] | string {
  if (at === "/") {
    return [[START]];
  }
  const parts: string[] = [];
  const names = new Set<string>();
  const all = at.slice(1).split("/");
  for (const [i, part] of all.entries()) {
    const [, name = "", more = ""] = /^:(.*?)([?*]?)$/u.exec(part) ?? [];
    if (name === "" ? !PLAIN.test(part) : !NAME.test(name)) {
      return name === ""
        ? `"${part}" cannot stand in an address`
        : `"${name}" is no name for a part of an address`;
    }
    if (more !== "" && i < all.length - 1) {
      return `only the last part can be ":${name}${more}"`;
    }
    if (names.has(name)) {
      return "two parts of an address have the same name";
    }
    if (name !== "") {
      names.add(name);
    }
    parts.push(name === "" ? part : more === "*" ? `{${name}...}` : `{${name}}`);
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
