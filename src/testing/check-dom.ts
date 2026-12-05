import type { Finding } from "./finding.js";
import { ELEMENTS, ICONS, STYLE_PROPERTIES, SYSTEM_CLASSES } from "./lists.gen.js";

export interface CheckDOMOptions {
  /** The bundle's style entry URLs; a linked sheet outside them is reported. */
  readonly styles?: readonly string[];
}

const HTML_NS = "http://www.w3.org/1999/xhtml";
const SVG_NS = "http://www.w3.org/2000/svg";
const EMBEDS = new Set(["iframe", "frame", "object", "embed", "fencedframe"]);

/** The hosts whose `<svg>` ui draws, and the app's mark, which draws its logo. */
const DRAWINGS = ".cp-mark, .cp-qr, .cp-sparkline, .cp-state-history, .cp-chart";

/** The class the HTML spec gives a code element's language, which ui's
 *  markdown writes.
 *  https://html.spec.whatwg.org/multipage/text-level-semantics.html#the-code-element */
const CODE_LANGUAGE = /^language-[A-Za-z0-9_+.#-]{1,32}$/;

/** A bundler's content hash after a file name: Vite and Rollup write 8
 *  base64url characters, webpack's `[contenthash]` 20 hex. */
const HASH = /^[A-Za-z0-9_-]{8,}$/;

/** The selector of `el` from its tree's root, each step `tag:nth-child(n)`,
 *  and from each open shadow root's host joined by ` >>> `. */
function selector(el: Element): string {
  const steps: string[] = [];
  for (let at: Element | null = el; at !== null; at = at.parentElement) {
    const parent = at.parentElement ?? at.parentNode;
    if (parent === null || parent instanceof Document) {
      steps.unshift(at.localName);
      break;
    }
    steps.unshift(`${at.localName}:nth-child(${String([...parent.children].indexOf(at) + 1)})`);
  }
  const root = el.getRootNode();
  const path = steps.join(" > ");
  return root instanceof ShadowRoot ? `${selector(root.host)} >>> ${path}` : path;
}

const longhandsOf = new WeakMap<Document, ReadonlySet<string>>();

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

/** The file name `value`, one `url()`, points at, or undefined. */
function imageFile(value: string, base: string): string | undefined {
  const raw = /^url\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()\s]*))\s*\)$/.exec(value.trim());
  const url = URL.parse(raw?.[1] ?? raw?.[2] ?? raw?.[3] ?? "", base);
  if (url === null || url.protocol === "data:") {
    return undefined;
  }
  return decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf("/") + 1));
}

/** Whether `file` is `<glyph>.svg` or `<glyph>-<hash>.svg`. A hash may hold
 *  `-`, so a file of a longer glyph such as `zap-off` is never `zap` hashed. */
function isGlyphFile(file: string, glyph: string): boolean {
  const stem = file.endsWith(".svg") ? file.slice(0, -".svg".length) : undefined;
  if (stem === glyph) {
    return true;
  }
  const prefix = `${glyph}-`;
  return (
    stem !== undefined &&
    stem.startsWith(prefix) &&
    HASH.test(stem.slice(prefix.length)) &&
    ![...ICONS].some((o) => o.startsWith(prefix) && (stem === o || stem.startsWith(`${o}-`)))
  );
}

/** Reports every class, inline property, element, glyph, `<svg>` and sheet
 *  under `root` and its open shadow roots that the design language does not
 *  own, and every linked or adopted sheet of the document and those shadow
 *  roots outside `o.styles`. An `<svg>` is read as one drawing, never
 *  walked into, and an embedded document is reported, never walked into.
 *  A closed shadow root and a node off the page are out of its reach. */
export function checkDOM(root: ParentNode, o: CheckDOMOptions = {}): readonly Finding[] {
  const doc = root instanceof Document ? root : (root.ownerDocument ?? document);
  const allowed = inlineProperties(doc);
  const out: Finding[] = [];
  const shadows: ShadowRoot[] = [];
  const visit = (el: Element) => {
    const report = (rule: Finding["rule"], detail: string) =>
      out.push({ rule, where: selector(el), detail });
    for (const name of el.classList) {
      const code = el.localName === "code" && CODE_LANGUAGE.test(name);
      if (!SYSTEM_CLASSES.has(name) && !code) {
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
    if (el.localName === "style") {
      report("css", "a <style> element");
    }
    const glyph = el.getAttribute("data-cp-icon");
    if (glyph !== null && !ICONS.has(glyph)) {
      report("icon", `glyph "${glyph}" is not one of ui's icons`);
    }
    const image = style?.getPropertyValue("--cp-icon-image") ?? "";
    if (image !== "" && glyph === null) {
      report("icon", "--cp-icon-image with no data-cp-icon");
    } else if (
      image !== "" &&
      glyph !== null &&
      !isGlyphFile(imageFile(image, doc.baseURI) ?? "", glyph)
    ) {
      report("icon", `--cp-icon-image is not glyph "${glyph}"'s file`);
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
  if (root instanceof Element) {
    visit(root);
  } else {
    [...root.children].forEach(visit);
  }

  const entries = new Set((o.styles ?? []).map((s) => new URL(s, doc.baseURI).href));
  const sheets = (of: Document | ShadowRoot, at: string) => {
    for (const sheet of of.styleSheets) {
      if (sheet.href !== null && !entries.has(sheet.href)) {
        out.push({ rule: "css", where: sheet.href, detail: "a linked sheet outside the bundle" });
      }
    }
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
