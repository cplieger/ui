/** A same-origin frame on the page, 320 by 240 px, with its document and
 *  window: a realm of their own, whose nodes and events fail this window's
 *  `instanceof`. It leaves with the body. */
export function frame(): { doc: Document; win: Window & typeof globalThis; el: HTMLIFrameElement } {
  const el = document.createElement("iframe");
  Object.assign(el.style, { inlineSize: "320px", blockSize: "240px", border: "0" });
  document.body.append(el);
  const doc = el.contentDocument;
  const win = el.contentWindow as (Window & typeof globalThis) | null;
  if (doc === null || win === null) {
    throw new Error("frame: no document");
  }
  return { doc, win, el };
}

/** Links the system stylesheet into `doc` and marks its root `cp`, as an
 *  app's page does; resolves once the sheet has loaded. */
export async function systemSheetIn(doc: Document): Promise<void> {
  const link = doc.createElement("link");
  link.rel = "stylesheet";
  link.href = new URL("../../../css/system.css", import.meta.url).href;
  const loaded = new Promise((resolve, reject) => {
    link.addEventListener("load", resolve, { once: true });
    link.addEventListener("error", reject, { once: true });
  });
  doc.head.append(link);
  doc.documentElement.classList.add("cp");
  await loaded;
}

/** Puts in `doc`'s body, in place of `node`, a deep copy `doc` made, so the
 *  copy and every node in it are of `doc`'s realm. */
export function copyInto<T extends Node>(doc: Document, node: T): T {
  const copy = doc.importNode(node, true);
  doc.body.append(copy);
  node.parentNode?.removeChild(node);
  return copy;
}
