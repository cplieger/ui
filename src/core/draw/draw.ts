/**
 * draw.ts — keeps what stands in an element equal to a description of it.
 *
 * A new description is compared with the last one and never with the page. So
 * whatever a component, the browser or a person has put on an element stays:
 * a class, an open menu, typed text, a node of somebody else.
 * @module
 */

import { focusedChild, steady } from "@cplieger/reactive/dom";

/** Runs once, as soon as its element stands in the page. `signal` aborts when
 *  the element goes. */
export type Use = (el: Element, signal: AbortSignal) => void;

type Attribute = string | number | boolean | null | undefined;

interface Props {
  /** Tells an element apart from its siblings, so it stays the same one when
   *  they change their order. Without it, the place among the others that have
   *  none decides. */
  readonly key?: string;
  /** Listeners by event. The newest description's is the one that runs. */
  readonly on?: Readonly<Record<string, (event: Event) => void>>;
  readonly use?: Use;
  /** The very same description given again changes nothing and is not looked
   *  into, as for a list of thousands. A tick or a choice in it is then not
   *  put back. */
  readonly still?: boolean;
  /** A tick follows the description at every drawing. */
  readonly checked?: boolean;
  readonly indeterminate?: boolean;
  readonly selected?: boolean;
  /** A choice in a `select` follows the description at every drawing, as a
   *  tick does. A field's text is written only when the description's changes,
   *  so what a person types stays. */
  readonly value?: string;
  /** Attributes. `true` is an empty one; `false`, `null` and `undefined` are none. */
  readonly [attribute: string]: Attribute | Props["on"] | Use;
}

export interface Described {
  readonly tag: string;
  readonly props: Props;
  readonly kids: readonly Kid[];
}

export type Kid = Described | string | number | false | null | undefined | readonly Kid[];

/** Describes an element. Nothing is made until it is drawn. */
export function h(tag: string, props?: Props | null, ...kids: Kid[]): Described {
  return { tag, props: props ?? {}, kids };
}

/** What stands for one described element or text. */
interface Stand {
  readonly node: Element | Text;
  readonly inside: Stand[];
  said: Described | string;
  ends?: AbortController;
}

interface Host {
  readonly stands: Stand[];
  /** Drawn, with a `use` that has not begun. */
  born: Stand[];
}

const SVG = "http://www.w3.org/2000/svg";
const LIVE = ["checked", "indeterminate", "selected"] as const;
const RESERVED = new Set<string>(["key", "on", "still", "use", "value", ...LIVE]);
const hosts = new WeakMap<Element, Host>();
const heard = new WeakMap<Element, Stand>();

/** One listener for each event of an element; it asks what is said now. */
function hear(this: Element, event: Event): void {
  const said = heard.get(this)?.said;
  if (typeof said === "object") {
    said.props.on?.[event.type]?.call(this, event);
  }
}

function flat(kids: readonly Kid[], out: (Described | string)[] = []): (Described | string)[] {
  for (const kid of kids) {
    if (Array.isArray(kid)) {
      flat(kid as readonly Kid[], out);
    } else if (typeof kid === "string" || typeof kid === "number") {
      out.push(String(kid));
    } else if (kid !== null && kid !== undefined && kid !== false) {
      out.push(kid as Described);
    }
  }
  return out;
}

/** The space tells an empty key from none. */
const idOf = (said: Described | string): string => {
  if (typeof said === "string") {
    return "text";
  }
  const { key } = said.props;
  return key === undefined ? said.tag : `${said.tag} ${key}`;
};

const isKeyed = (said: Described | string): said is Described =>
  typeof said === "object" && said.props.key !== undefined;

function attribute(el: Element, name: string, value: Attribute): void {
  if (value === false || value === null || value === undefined) {
    el.removeAttribute(name);
  } else {
    el.setAttribute(name, value === true ? "" : String(value));
  }
}

function write(stand: Stand, next: Described, last: Props): void {
  const el = stand.node as Element & Record<string, unknown>;
  const { props } = next;
  for (const name of new Set([...Object.keys(last), ...Object.keys(props)])) {
    if (!RESERVED.has(name) && last[name] !== props[name]) {
      attribute(el, name, props[name] as Attribute);
    }
  }
  // The same listener again is none, and one whose event is said no more does
  // nothing.
  for (const type of Object.keys(props.on ?? {})) {
    heard.set(el, stand);
    el.addEventListener(type, hear);
  }
}

/** After the children, since a select has its value only with its options. */
function writeLive(el: Element & Record<string, unknown>, props: Props, last: Props): void {
  for (const name of LIVE) {
    if (props[name] !== undefined && el[name] !== props[name]) {
      el[name] = props[name];
    }
  }
  const { value } = props;
  const follows = el.localName === "select" || value !== last.value;
  if (value !== undefined && follows && el["value"] !== value) {
    el["value"] = props.value;
  }
}

/** Ends what runs on an element and in it. Its listeners hear no more. */
function end(stand: Stand): void {
  heard.delete(stand.node as Element);
  stand.ends?.abort();
  stand.inside.forEach(end);
}

/** Pairs each thing said with what stands for it: the same tag and key, or,
 *  without a key, the next of its tag. */
function pair(stands: readonly Stand[], said: readonly (Described | string)[]): (Stand | null)[] {
  const free = new Map<string, Stand[]>();
  for (const stand of stands) {
    const id = idOf(stand.said);
    free.set(id, [...(free.get(id) ?? []), stand]);
  }
  return said.map((s) => free.get(idOf(s))?.shift() ?? null);
}

function make(said: Described | string, parent: Element): Stand {
  if (typeof said === "string") {
    return { node: document.createTextNode(said), inside: [], said };
  }
  const space =
    said.tag === "svg" || (parent.namespaceURI === SVG && parent.localName !== "foreignObject")
      ? SVG
      : null;
  const node =
    space === null ? document.createElement(said.tag) : document.createElementNS(space, said.tag);
  return { node, inside: [], said: h(said.tag) };
}

function check(said: readonly (Described | string)[]): void {
  const keys = said.filter(isKeyed).map(idOf);
  const seen = new Set<string>();
  const twice = keys.find((key) => seen.size === seen.add(key).size);
  if (twice !== undefined) {
    throw new TypeError(`draw: two siblings are "${twice}"`);
  }
  for (const s of said) {
    if (typeof s === "object") {
      check(flat(s.kids));
    }
  }
}

function sync(host: Element, stands: Stand[], kids: readonly Kid[], born: Stand[]): void {
  const said = flat(kids);
  const paired = pair(stands, said);
  const kept = new Set(paired);
  for (const gone of stands.filter((s) => !kept.has(s))) {
    end(gone);
    gone.node.remove();
  }
  const place = new Map(
    paired.flatMap((stand, i) => (stand === null ? [] : [[stand, i] as const])),
  );
  const order = stands.flatMap((stand) => place.get(stand) ?? []);
  const held = focusedChild(host);
  const focused = stands.find((stand) => kept.has(stand) && stand.node === held);
  const still = steady(order, new Set(focused === undefined ? [] : [place.get(focused) ?? 0]));
  // From the last to the first, each before the one after it. Nodes of
  // somebody else stay where they are.
  const now = said.map((s, i) => ({ s, i, stand: paired[i] ?? make(s, host) }));
  let before: Node | null = stands.findLast((s) => kept.has(s))?.node.nextSibling ?? null;
  for (const { i, stand } of now.toReversed()) {
    if (paired[i] === null || !still.has(i)) {
      host.insertBefore(stand.node, before);
    }
    before = stand.node;
  }
  for (const { s, stand } of now) {
    update(stand, s, born);
  }
  stands.splice(0, stands.length, ...now.map(({ stand }) => stand));
}

function update(stand: Stand, next: Described | string, born: Stand[]): void {
  const last = stand.said;
  if (next === last && typeof next === "object" && next.props.still === true) {
    return;
  }
  stand.said = next;
  if (typeof next === "string" || typeof last === "string") {
    if (next !== last) {
      stand.node.textContent = next as string;
    }
    return;
  }
  const el = stand.node as Element & Record<string, unknown>;
  write(stand, next, last.props);
  sync(el, stand.inside, next.kids, born);
  writeLive(el, next.props, last.props);
  if (next.props.use !== undefined && stand.ends === undefined) {
    stand.ends = new AbortController();
    born.push(stand);
  }
}

/**
 * Makes what `draw` has put into `host` equal to `kids`. An element stays the
 * same one while its tag and key do, and the one with the focus is never
 * moved, so a press, a selection and an open menu live through it. Two
 * siblings with one key throw a `TypeError` before anything is changed.
 *
 * A host that does not stand in the page yet is drawn, and each `use` waits
 * for `begin`. Drawing nothing into a host ends all that runs in it.
 */
export function draw(host: Element, ...kids: Kid[]): void {
  check(flat(kids));
  const at = hosts.get(host) ?? { stands: [], born: [] };
  hosts.set(host, at);
  sync(host, at.stands, kids, at.born);
  begin(host);
}

/** Ends all that runs in `host`, its listeners too, and forgets it. What it
 *  shows stays. */
export function release(host: Element): void {
  hosts.get(host)?.stands.forEach(end);
  hosts.delete(host);
}

/** Runs each `use` that waited for `host` to stand in the page. */
export function begin(host: Element): void {
  const at = hosts.get(host);
  if (at === undefined || !host.isConnected) {
    return;
  }
  const { born } = at;
  at.born = [];
  for (const { node, said, ends } of born) {
    // One before it may have drawn this one away.
    if (typeof said === "object" && ends?.signal.aborted === false) {
      said.props.use?.(node as Element, ends.signal);
    }
  }
}
