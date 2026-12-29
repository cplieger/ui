/**
 * realm.ts — what a node is, and the window that shows it, for a node of
 * any document. `instanceof Element` asks whether this module's window made
 * a node, so a same-origin frame's element fails it, and a node moved into
 * another document keeps its first window's prototype; these read the node.
 * @module
 * @internal
 */

const XHTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const MATHML = "http://www.w3.org/1998/Math/MathML";

function typeOf(x: unknown): number | undefined {
  return typeof x === "object" && x !== null && "nodeType" in x && typeof x.nodeType === "number"
    ? x.nodeType
    : undefined;
}

export const isNode = (x: unknown): x is Node => typeOf(x) !== undefined;
export const isElement = (x: unknown): x is Element => typeOf(x) === 1;
export const isText = (x: unknown): x is Text => typeOf(x) === 3 || typeOf(x) === 4;
export const isDocument = (x: unknown): x is Document => typeOf(x) === 9;
/** A text, CDATA, processing instruction or comment node. */
export const isCharacterData = (x: unknown): x is CharacterData =>
  [3, 4, 7, 8].includes(typeOf(x) ?? 0);
export const isShadowRoot = (x: unknown): x is ShadowRoot =>
  typeOf(x) === 11 && (x as { host?: unknown }).host !== undefined;
export const isHTML = (x: unknown): x is HTMLElement => isElement(x) && x.namespaceURI === XHTML;
export const isSVG = (x: unknown): x is SVGElement => isElement(x) && x.namespaceURI === SVG;
export const isMathML = (x: unknown): x is MathMLElement =>
  isElement(x) && x.namespaceURI === MATHML;

/** True when `x` is an HTML element named one of `tags`. */
export function isTag<K extends keyof HTMLElementTagNameMap>(
  x: unknown,
  ...tags: readonly K[]
): x is HTMLElementTagNameMap[K] {
  return isHTML(x) && (tags as readonly string[]).includes(x.localName);
}

// Each tests a member no ancestor class has, so it holds only for an event
// whose type no sibling class fires: InputEvent has dataTransfer, StorageEvent key.
export const isPointerEvent = (e: Event): e is PointerEvent => "pointerType" in e;
export const isKeyboardEvent = (e: Event): e is KeyboardEvent => "key" in e;
export const isInputEvent = (e: Event): e is InputEvent => "inputType" in e;
export const isDragEvent = (e: Event): e is DragEvent => "dataTransfer" in e;
export const isCSSAnimation = (a: Animation): a is CSSAnimation => "animationName" in a;
export const isVTTCue = (c: TextTrackCue | null): c is VTTCue => c !== null && "vertical" in c;

/** A file that a person has chosen, whichever window's field it came from. */
export const isFile = (x: unknown): x is File =>
  Object.prototype.toString.call(x) === "[object File]";

/** The window that shows `node`: its document's, else this module's for a
 *  document with none (a template's or a parsed one), which shows nothing. */
export function windowOf(node: Node): Window & typeof globalThis {
  const doc = isDocument(node) ? node : node.ownerDocument;
  return doc?.defaultView ?? window;
}
