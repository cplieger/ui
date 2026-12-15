/**
 * tree.ts — building an element, writing an attribute or a reflected
 * property only when it changes,
 * naming one with an id no other element on the page has, and finding one by
 * id in the tree a node is in, which is a document, a shadow root, or the
 * topmost element of a tree not yet in the document. Only the first two have
 * `getElementById`.
 * @module
 */

import { isDocument, isElement, isHTML, isShadowRoot } from "../realm/realm.js";

/** A child `h()` appends: a node, or a string as text; `false`,
 *  `undefined` and `""` are skipped. */
export type Child = Node | string | false | undefined;

/** A `tag` element with `attrs` set, those whose value is `undefined`
 *  skipped, and `kids` appended in order. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Readonly<Record<string, string | undefined>> = {},
  ...kids: readonly Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value !== undefined) {
      el.setAttribute(name, value);
    }
  }
  for (const kid of kids) {
    if (kid !== false && kid !== undefined && kid !== "") {
      el.append(kid);
    }
  }
  return el;
}

/** Sets `el`'s `name` attribute to `value`, or removes it for null, only
 *  when it holds another value. A write of the held value still queues a
 *  mutation record, and in Blink a `hidden` write still dirties style and
 *  a `tabindex` on the focused element forces any pending style update
 *  (`Element::AttributeChanged`, https://source.chromium.org/chromium/chromium/src/+/main:third_party/blink/renderer/core/dom/element.cc). */
export function setAttr(el: Element, name: string, value: string | null): void {
  if (el.getAttribute(name) === value) {
    return;
  }
  if (value === null) {
    el.removeAttribute(name);
  } else {
    el.setAttribute(name, value);
  }
}

/** Sets `el[key]` to `value` only when it holds another. A reflected
 *  property's setter writes its attribute, and queues a mutation record,
 *  even when the value is the one held. */
export function setProp<T extends object, K extends keyof T>(el: T, key: K, value: T[K]): void {
  if (el[key] !== value) {
    el[key] = value;
  }
}

let seq = 0;

/** A new id, `cp-`, `stem` and a number no earlier call on the page
 *  gave. */
export function uid(stem: string): string {
  return `cp-${stem}-${String(++seq)}`;
}

/** `el`'s id, given one from `uid(stem)` when it has none. */
export function ensureId(el: Element, stem: string): string {
  if (el.id === "") {
    el.id = uid(stem);
  }
  return el.id;
}

/** The element whose id is `id` in `node`'s tree, else null. */
export function byId(node: Node, id: string): HTMLElement | null {
  const root = node.getRootNode();
  if (isDocument(root) || isShadowRoot(root)) {
    return root.getElementById(id);
  }
  if (!isElement(root)) {
    return null;
  }
  const found = root.querySelector(`#${CSS.escape(id)}`);
  return isHTML(found) ? found : null;
}
