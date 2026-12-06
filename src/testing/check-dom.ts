import { createIcons, type IconsOptions } from "../foundations/icons/icons.js";
import { isCodeLanguage } from "./code-language.js";
import { type Finding, uiFile } from "./finding.js";
import { ELEMENTS, ICONS, STYLE_PROPERTIES, SYSTEM_CLASSES } from "./lists.gen.js";

export interface CheckDOMOptions {
  /** The app's style entries, as the build names them: a linked sheet or a
   *  dev server's injected `<style>` of any other file is reported. */
  readonly styles?: readonly string[];
  /** Where the app serves ui's glyphs, as it passes it to `createIcons`. */
  readonly icons?: IconsOptions<string>;
  /** `root` is the served page before any script runs: only the properties
   *  an app may set inline pass, not the ones ui's modules write. */
  readonly authored?: boolean;
}

const HTML_NS = "http://www.w3.org/1999/xhtml";
const SVG_NS = "http://www.w3.org/2000/svg";
const EMBEDS = new Set(["iframe", "frame", "object", "embed", "fencedframe"]);
const SHEET_NODES = 'style, link[rel~="stylesheet" i]';
const BUILD_SHEETS = 'style[data-vite-dev-id], link[rel~="stylesheet" i]';
const SYSTEM_SHEET = "css/system.css";
const UI_DEV_ID = /(?:^|\/)node_modules\/@cplieger\/ui\/css\/system\.css(?:\?.*)?$/;

/** The hosts whose `<svg>` ui draws, and the app's mark, which draws its logo. */
const DRAWINGS = ".cp-mark, .cp-qr, .cp-sparkline, .cp-state-history, .cp-chart";

/** The selector of `el` from its tree's root, each step `tag:nth-child(n)`,
 *  and from each open shadow root's host joined by ` >>> `. */
function selector(el: Element): string {
  const steps: string[] = [];
  for (let at: Element | null = el; at !== null; at = at.parentElement) {
    const parent = at.parentElement ?? at.parentNode;
    if (parent === null || parent.nodeType === Node.DOCUMENT_NODE) {
      steps.unshift(at.localName);
      break;
    }
    steps.unshift(`${at.localName}:nth-child(${String([...parent.children].indexOf(at) + 1)})`);
  }
  const root = el.getRootNode();
  const path = steps.join(" > ");
  return isShadow(root) ? `${selector(root.host)} >>> ${path}` : path;
}

// By node type, not instanceof: a tab's nodes belong to another realm.
function isShadow(node: Node): node is ShadowRoot {
  return node.nodeType === Node.DOCUMENT_FRAGMENT_NODE && "host" in node;
}

const longhandsOf = new WeakMap<Document, ReadonlySet<string>>();
const APP_PROPERTIES: ReadonlySet<string> = new Set(
  [...STYLE_PROPERTIES].flatMap(([name, by]) => (by === "app" ? [name] : [])),
);

/** `STYLE_PROPERTIES` with each shorthand's longhands as `doc`'s engine
 *  expands them, since an inline declaration lists longhands only. */
function inlineProperties(doc: Document): ReadonlySet<string> {
  const known = longhandsOf.get(doc);
  if (known !== undefined) {
    return known;
  }
  const names = new Set(STYLE_PROPERTIES.keys());
  const probe = doc.createElement("div").style;
  for (const name of STYLE_PROPERTIES.keys()) {
    probe.setProperty(name, "initial");
  }
  for (const name of probe) {
    names.add(name);
  }
  longhandsOf.set(doc, names);
  return names;
}

/** The URL `value`, one `url()`, points at, or undefined. */
function imageURL(value: string, base: string): string | undefined {
  const raw = /^url\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()\s]*))\s*\)$/.exec(value.trim());
  return URL.parse(raw?.[1] ?? raw?.[2] ?? raw?.[3] ?? "", base)?.href;
}

/** Whether a dev server's `<style>` holds one of `entries`: Vite names the
 *  file it injected by its path on disk, which ends in the entry's path. */
function isEntryStyle(style: Element, entries: ReadonlySet<string>): boolean {
  const file = style.getAttribute("data-vite-dev-id");
  return file !== null && [...entries].some((e) => file.endsWith(diskPath(new URL(e).pathname)));
}

/** A URL pathname as the file name it encodes; a lone '%', which the URL
 *  parser keeps as typed, leaves it as it is. */
function diskPath(pathname: string): string {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

/** Whether `node` loads ui's own stylesheet, which passes with no entry: a
 *  dev server's `<style>` named by its file on disk, or a sheet linked from
 *  the page's own origin through `node_modules`. */
function isUISheet(node: Element, doc: Document): boolean {
  if (node.localName === "link") {
    const url = URL.parse((node as HTMLLinkElement).href);
    // A parsed document has no location; its URL is its creator's.
    const origin = (doc.location as Location | null)?.origin ?? new URL(doc.URL).origin;
    return url?.origin === origin && uiFile(url.pathname) === SYSTEM_SHEET;
  }
  // A dev id is a disk path, not a URL: a '#', '?' or UNC '//host' in it is plain text.
  const file = node.getAttribute("data-vite-dev-id");
  return file !== null && UI_DEV_ID.test(file);
}

/** Reports every class, inline property, element, glyph, `<svg>` and sheet
 *  under `root` and its open shadow roots that the design language does not
 *  own, and every `<style>`, linked or adopted sheet of `root`'s document
 *  and those shadow roots outside `o.styles`. An `<svg>` is read as one
 *  drawing, never walked into, and an embedded document is reported, never
 *  walked into. A closed shadow root is out of its reach. */
export function checkDOM(root: ParentNode, o: CheckDOMOptions = {}): readonly Finding[] {
  const doc =
    root.nodeType === Node.DOCUMENT_NODE ? (root as Document) : (root as Node).ownerDocument;
  if (doc === null) {
    throw new TypeError("checkDOM: root is no document, element or shadow root");
  }
  const allowed = o.authored === true ? APP_PROPERTIES : inlineProperties(doc);
  const icons = o.icons === undefined ? undefined : createIcons(o.icons);
  const out: Finding[] = [];
  const shadows: ShadowRoot[] = isShadow(root) ? [root] : [];
  const sheetNodes = new Set<Element>();
  const visit = (el: Element) => {
    const report = (rule: Finding["rule"], detail: string) =>
      out.push({ rule, where: selector(el), detail });
    for (const name of el.classList) {
      if (!SYSTEM_CLASSES.has(name) && !isCodeLanguage(el.localName, name)) {
        report("class", `class "${name}" is not in the stylesheet`);
      }
    }
    const style = (el as Partial<ElementCSSInlineStyle>).style;
    const foreign = style === undefined ? [] : [...style].filter((p) => !allowed.has(p));
    if (foreign.length > 0) {
      report("style", `inline ${foreign.join(", ")}`);
    }
    const html = el.namespaceURI === HTML_NS;
    // Only an HTML element is custom: SVG names such as font-face carry a hyphen.
    for (const name of [
      html && el.localName.includes("-") ? el.localName : null,
      el.getAttribute("is"),
    ]) {
      if (name !== null && !ELEMENTS.has(name)) {
        report("element", `<${name}> is not a ui element`);
      }
    }
    if (el.matches(SHEET_NODES)) {
      sheetNodes.add(el);
    }
    const glyph = el.getAttribute("data-cp-icon");
    if (glyph !== null && !ICONS.has(glyph)) {
      report("icon", `glyph "${glyph}" is not one of ui's icons`);
    }
    const image = style?.getPropertyValue("--cp-icon-image") ?? "";
    if (image !== "" && glyph === null) {
      report("icon", "--cp-icon-image with no data-cp-icon");
    } else if (image !== "" && icons === undefined) {
      report("icon", "--cp-icon-image with no icons option to check it against");
    } else if (image !== "" && glyph !== null && icons !== undefined) {
      const want = icons.icon(glyph).style.getPropertyValue("--cp-icon-image");
      const at = imageURL(image, doc.baseURI);
      if (at === undefined || at !== imageURL(want, doc.baseURI)) {
        report("icon", `--cp-icon-image is not glyph "${glyph}"'s file`);
      }
    }
    if (html && el.localName === "canvas") {
      report("element", "a <canvas> draws what ui does not");
    }
    if (html && EMBEDS.has(el.localName)) {
      report("element", `<${el.localName}> embeds a document`);
      return;
    }
    if (el.namespaceURI === SVG_NS && el.localName === "svg") {
      if (el.closest(DRAWINGS) === null) {
        report("icon", "an <svg> outside ui's drawings and the app's mark");
      }
      return;
    }
    if (el.shadowRoot !== null) {
      shadows.push(el.shadowRoot);
      [...el.shadowRoot.children].forEach(visit);
    }
    [...el.children].forEach(visit);
  };
  if (root.nodeType === Node.ELEMENT_NODE) {
    visit(root as Element);
  } else {
    [...root.children].forEach(visit);
  }

  const entries = new Set((o.styles ?? []).map((s) => new URL(s, doc.baseURI).href));
  // Outside the walked tree only what a build injects is read: a test
  // runner's own `<style>` sits in the same head and carries no file.
  for (const of of [doc, ...shadows]) {
    of.querySelectorAll(BUILD_SHEETS).forEach((n) => sheetNodes.add(n));
  }
  for (const node of sheetNodes) {
    if (isUISheet(node, doc)) {
      continue;
    }
    const href = node.localName === "link" ? (node as HTMLLinkElement).href : undefined;
    if (href === undefined && !isEntryStyle(node, entries)) {
      out.push({ rule: "css", where: selector(node), detail: "a <style> element" });
    } else if (href !== undefined && !entries.has(href)) {
      out.push({ rule: "css", where: href, detail: "a linked sheet outside the bundle" });
    }
  }
  const sheets = (of: Document | ShadowRoot, at: string) => {
    of.adoptedStyleSheets.forEach((_, i) => {
      out.push({
        rule: "css",
        where: `${at}adoptedStyleSheets[${String(i)}]`,
        detail: "a sheet the app constructed",
      });
    });
  };
  sheets(doc, "");
  for (const shadow of shadows) {
    sheets(shadow, `${selector(shadow.host)} >>> `);
  }
  return out;
}
