/**
 * Checks that an app draws its screens with the design language only: ui's
 * classes, inline properties, elements, glyphs and drawings, the app's mark,
 * no sheet of the app's own beyond its seeds, tones and glyphs, no embedded
 * frame and no read of another window. `checkDOM` reads a rendered screen,
 * `checkSource` a source file and `checkCSS` a sheet.
 * @module
 */

import { pieces, read } from "./css.js";
import { ELEMENTS, ICONS, SEED_PROPERTIES, STYLE_PROPERTIES, SYSTEM_CLASSES } from "./lists.gen.js";
import { isOwnDrawing } from "./drawings.js";
import { isOwnSheet } from "./sheets.js";
import { isSpace, scan, trimHTML } from "./source.js";

export { ELEMENTS, ICONS, SEED_PROPERTIES, STYLE_PROPERTIES, SYSTEM_CLASSES };

/** One way a screen, source or sheet steps outside the design language. */
export interface Finding {
  readonly rule: "class" | "style" | "element" | "css" | "icon" | "window" | "syntax";
  /** The node, `path:line` or rule the finding is about. A node is a
   *  selector from its document, and from each open shadow root down,
   *  joined by ` >>> `. */
  readonly where: string;
  readonly detail: string;
}

export interface CheckDOMOptions {
  /** The bundle's style entry URLs; a linked sheet outside them is reported. */
  readonly styles?: readonly string[];
}

export interface CheckCSSOptions {
  /** The glyphs the app declares, each allowed one `[data-cp-icon]` rule. */
  readonly glyphs?: readonly string[];
  /** `css/system.css` built alone by the entry's bundler with the entry's
   *  targets, to check a built style entry, which starts with its rules. */
  readonly system?: string;
}

export interface CheckSourceOptions {
  /** The app's stylesheet entry, a path from the root `path` is under; an
   *  import of it with no query passes. */
  readonly stylesheet?: string;
}

/** The selector of `el` from its tree's root, each step `tag:nth-child(n)`. */
function selector(el: Element): string {
  const steps: string[] = [];
  for (let at: Element | null = el; at !== null; at = at.parentElement) {
    const tag = at.localName;
    const parent: ParentNode | null = at.parentElement ?? at.parentNode;
    if (parent === null || parent instanceof Document) {
      steps.unshift(tag);
      break;
    }
    steps.unshift(`${tag}:nth-child(${String([...parent.children].indexOf(at) + 1)})`);
  }
  const host =
    el.getRootNode() instanceof ShadowRoot ? (el.getRootNode() as ShadowRoot).host : null;
  const path = steps.join(" > ");
  return host === null ? path : `${selector(host)} >>> ${path}`;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** The class the HTML spec gives a code element's language, which ui's
 *  markdown writes; `LANG` in its `render.ts` owns the tag's shape.
 *  https://html.spec.whatwg.org/multipage/text-level-semantics.html#the-code-element */
const CODE_LANGUAGE = /^language-[A-Za-z0-9_+.#-]{1,32}$/;

/** Whether `name` is ui's, on `tag` when the source names the element. */
const isSystemClass = (name: string, tag?: string) =>
  SYSTEM_CLASSES.has(name) || (CODE_LANGUAGE.test(name) && (tag === undefined || tag === "code"));

const allowed = new WeakMap<Document, ReadonlySet<string>>();

/** `STYLE_PROPERTIES` with each shorthand's longhands as `doc`'s engine
 *  expands them, since an inline declaration lists longhands only. */
function longhands(doc: Document): ReadonlySet<string> {
  const known = allowed.get(doc);
  if (known !== undefined) {
    return known;
  }
  const names = new Set(STYLE_PROPERTIES);
  const probe = doc.createElement("div").style;
  for (const name of STYLE_PROPERTIES) {
    if (!name.startsWith("--")) {
      probe.setProperty(name, "initial");
    }
  }
  for (const name of probe) {
    names.add(name);
  }
  allowed.set(doc, names);
  return names;
}

const HTML_NS = "http://www.w3.org/1999/xhtml";
const EMBEDS = new Set(["iframe", "frame", "object", "embed", "fencedframe"]);

/** The essence of MIME type `s`, lower-cased, or undefined when it does not
 *  parse. https://mimesniff.spec.whatwg.org/#parse-a-mime-type */
function mimeEssence(s: string): string | undefined {
  const m = /^[\t\n\r ]*([^/]*)\/([^;]*?)[\t\n\r ]*(?:;[^]*)?$/.exec(s);
  const token = /^[-!#$%&'*+.^_`|~\dA-Za-z]+$/;
  if (m === null || !token.test(m[1] ?? "") || !token.test(m[2] ?? "")) {
    return undefined;
  }
  return `${m[1] ?? ""}/${m[2] ?? ""}`.replace(/[A-Z]+/g, (u) => u.toLowerCase());
}

/** A `<source>` type some engine reads as SVG. No engine parses it as a MIME
 *  type: each trims the ends and before `;` by its own whitespace, Blink's
 *  adding VT and the WS bidi class to ASCII's, and Gecko trims around `/`.
 *  https://html.spec.whatwg.org/multipage/images.html#update-the-source-set */
const SVG_TYPE =
  /^[\t\n\v\f\r \u1680\u2000-\u200a\u2028\u205f\u3000]*image[\t\n\f\r ]*\/[\t\n\f\r ]*svg\+xml[\t\n\v\f\r \u1680\u2000-\u200a\u2028\u205f\u3000]*(?:;|$)/i;

/** Whether `src` shows an SVG file: a path ending in `.svg` or an SVG data URL.
 *  https://fetch.spec.whatwg.org/#data-url-processor */
function isSvgSource(src: string, base: string): boolean {
  try {
    // The URL standard drops every tab and newline before parsing; Chromium
    // writes a data URL's as `%09`: https://url.spec.whatwg.org/#concept-basic-url-parser
    const url = new URL(src.replace(/[\t\n\r]/g, ""), base);
    if (url.protocol !== "data:") {
      return url.pathname.toLowerCase().endsWith(".svg");
    }
    const input = url.href.slice("data:".length).split("#", 1)[0] ?? "";
    const comma = input.indexOf(",");
    if (comma === -1) {
      return false;
    }
    const type = trimHTML(input.slice(0, comma)).replace(/; *base64$/i, "");
    return mimeEssence(type) === "image/svg+xml";
  } catch {
    return false;
  }
}

/** Whether a srcset candidate's descriptors parse, so the browser keeps it.
 *  https://html.spec.whatwg.org/multipage/images.html#parse-a-srcset-attribute */
function validDescriptors(descriptors: readonly string[]): boolean {
  let width = false;
  let density = false;
  let height = false;
  for (const d of descriptors) {
    const n = d.slice(0, -1);
    switch (d.at(-1)) {
      case "w":
        if (width || density || !/^\d+$/.test(n) || Number(n) === 0) {
          return false;
        }
        width = true;
        break;
      case "x":
        if (width || density || height || !/^-?(?:\d+|\d*\.\d+)(?:[eE][-+]?\d+)?$/.test(n)) {
          return false;
        }
        if (!Number.isFinite(Number(n)) || Number(n) < 0) {
          return false;
        }
        density = true;
        break;
      case "h":
        if (height || density || !/^\d+$/.test(n) || Number(n) === 0) {
          return false;
        }
        height = true;
        break;
      default:
        return false;
    }
  }
  return !height || width;
}

/** The image URLs of the candidates a `srcset` keeps; a URL may hold commas.
 *  https://html.spec.whatwg.org/multipage/images.html#parse-a-srcset-attribute */
function candidates(srcset: string): string[] {
  const out: string[] = [];
  const at = (k: number) => srcset.charAt(k);
  let k = 0;
  for (;;) {
    while (isSpace(at(k)) || at(k) === ",") {
      k++;
    }
    if (k >= srcset.length) {
      return out;
    }
    const from = k;
    while (k < srcset.length && !isSpace(at(k))) {
      k++;
    }
    let url = srcset.slice(from, k);
    const descriptors: string[] = [];
    if (url.endsWith(",")) {
      url = url.replace(/,+$/, "");
    } else {
      while (isSpace(at(k))) {
        k++;
      }
      let current = "";
      let parens = false;
      for (; k < srcset.length; k++) {
        const c = at(k);
        if (parens) {
          current += c;
          parens = c !== ")";
        } else if (isSpace(c)) {
          if (current !== "") {
            descriptors.push(current);
            current = "";
          }
        } else if (c === ",") {
          k++;
          break;
        } else {
          current += c;
          parens = c === "(";
        }
      }
      if (current !== "") {
        descriptors.push(current);
      }
    }
    if (validDescriptors(descriptors)) {
      out.push(url);
    }
  }
}

/** The file name of the one `url()` that `value` is, CSS escapes decoded,
 *  or undefined for any other value or a data URL.
 *  https://www.w3.org/TR/css-syntax-3/#consume-escaped-code-point */
function imageFile(value: string, base: string): string | undefined {
  const m =
    /^url\([\t\n ]*(?:"((?:[^"\\\n]|\\[\s\S])*)"|'((?:[^'\\\n]|\\[\s\S])*)'|((?:[^"'()\\\t\n ]|\\[^\n])*))[\t\n ]*\)$/i.exec(
      trim(value),
    );
  if (m === null) {
    return undefined;
  }
  const raw = (m[1] ?? m[2] ?? m[3] ?? "").replace(
    /\\(?:([0-9a-fA-F]{1,6})[\t\n ]?|\n|([\s\S]))/g,
    (_, hex: string | undefined, char: string | undefined) => {
      if (hex === undefined) {
        return char ?? "";
      }
      const code = parseInt(hex, 16);
      const valid = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
      return String.fromCodePoint(valid ? code : 0xfffd);
    },
  );
  try {
    const url = new URL(raw, base);
    if (url.protocol === "data:") {
      return undefined;
    }
    return decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf("/") + 1));
  } catch {
    return undefined;
  }
}

/** A bundler's content hash after a file name: Vite and Rollup write 8
 *  base64url characters, webpack's `[contenthash]` 20 hex. */
const HASH = /^[A-Za-z0-9_-]{8,}$/;

/** Whether `file` is `<glyph>.svg` or `<glyph>-<hash>.svg`. A hash may hold
 *  `-`, so a longer glyph such as `zap-off` is never read as `zap` hashed. */
function isGlyphFile(file: string, glyph: string): boolean {
  if (!file.endsWith(".svg")) {
    return false;
  }
  const stem = file.slice(0, -".svg".length);
  if (stem === glyph) {
    return true;
  }
  const prefix = `${glyph}-`;
  if (!stem.startsWith(prefix) || !HASH.test(stem.slice(prefix.length))) {
    return false;
  }
  for (const other of ICONS) {
    if (other.startsWith(prefix) && (stem === other || stem.startsWith(`${other}-`))) {
      return false;
    }
  }
  return true;
}

/** Where `el` sits relative to an `<svg>`: outside one, inside one already
 *  reported, or inside ui's drawing or the app's mark. */
type InSvg = "none" | "reported" | "drawing";

/** Whether `el` shows an SVG of its own: an outermost `<svg>`, an image
 *  source of an SVG file, or, inside an allowed drawing, an `image` or
 *  `use` that pulls one in. */
function showsSvg(el: Element, at: InSvg, base: string): boolean {
  const svg = (src: string | null) => src !== null && isSvgSource(src, base);
  const srcset = (s: string | null) => candidates(s ?? "").some(svg);
  if (el.namespaceURI === SVG_NS) {
    return el.localName === "svg"
      ? at === "none"
      : at === "drawing" &&
          (el.localName === "image" || el.localName === "use") &&
          svg(el.getAttribute("href") ?? el.getAttributeNS("http://www.w3.org/1999/xlink", "href"));
  }
  switch (el.localName) {
    case "img":
      return svg(el.getAttribute("src")) || srcset(el.getAttribute("srcset"));
    case "source":
      return (
        el.parentElement?.localName === "picture" &&
        (SVG_TYPE.test(el.getAttribute("type") ?? "") || srcset(el.getAttribute("srcset")))
      );
    case "input":
      return el.getAttribute("type")?.toLowerCase() === "image" && svg(el.getAttribute("src"));
    default:
      return false;
  }
}

/** Reports every class, inline property, element, glyph, drawing and sheet
 *  under `root`, its open shadow roots and the document that the design
 *  language does not own. A `<style>` element is reported under `root` and
 *  its open shadow roots, inside an `<svg>` too; pass the document to include
 *  the head. An app's `<svg>` is reported once, its content read for sheets
 *  and a `foreignObject`'s HTML. An embedded document is not walked into. */
export function checkDOM(root: ParentNode, o: CheckDOMOptions = {}): readonly Finding[] {
  const doc = root instanceof Document ? root : (root.ownerDocument ?? document);
  const out: Finding[] = [];
  const shadows: ShadowRoot[] = [];
  const styleProps = longhands(doc);
  const visit = (el: Element, at: InSvg) => {
    const where = () => selector(el);
    const html = el.namespaceURI === HTML_NS;
    // A drawing's shapes carry the drawing's own classes and presentation
    // styles; the outermost <svg> is the one finding about them.
    const shape = at !== "none" && el.namespaceURI === SVG_NS;
    for (const name of shape ? [] : el.classList) {
      if (!isSystemClass(name, el.localName)) {
        out.push({
          rule: "class",
          where: where(),
          detail: `class "${name}" is not in the stylesheet`,
        });
      }
    }
    const style = shape ? undefined : (el as Partial<ElementCSSInlineStyle>).style;
    const foreign = style === undefined ? [] : [...style].filter((p) => !styleProps.has(p));
    if (foreign.length > 0) {
      out.push({ rule: "style", where: where(), detail: `inline ${foreign.join(", ")}` });
    }
    // Custom elements are HTML only; SVG names such as font-face carry a hyphen.
    const is = html ? el.getAttribute("is") : null;
    for (const name of [html && el.localName.includes("-") ? el.localName : null, is]) {
      if (name !== null && !ELEMENTS.has(name)) {
        out.push({ rule: "element", where: where(), detail: `<${name}> is not a ui element` });
      }
    }
    if (el.localName === "style") {
      out.push({ rule: "css", where: where(), detail: "a <style> element" });
    }
    const glyph = shape ? null : el.getAttribute("data-cp-icon");
    if (glyph !== null && !ICONS.has(glyph)) {
      out.push({
        rule: "icon",
        where: where(),
        detail: `glyph "${glyph}" is not one of ui's icons`,
      });
    }
    const image = style?.getPropertyValue("--cp-icon-image") ?? "";
    if (image !== "") {
      if (glyph === null) {
        out.push({ rule: "icon", where: where(), detail: "--cp-icon-image with no data-cp-icon" });
      } else if (!isGlyphFile(imageFile(image, doc.baseURI) ?? "", glyph)) {
        out.push({
          rule: "icon",
          where: where(),
          detail: `--cp-icon-image is not glyph "${glyph}"'s ${glyph}.svg`,
        });
      }
    }
    if (html && EMBEDS.has(el.localName)) {
      out.push({ rule: "element", where: where(), detail: `<${el.localName}> embeds a document` });
      return;
    }
    let next = at;
    if (showsSvg(el, at, doc.baseURI)) {
      const allowed = el.closest(".cp-mark") !== null || isOwnDrawing(el);
      if (!allowed) {
        out.push({
          rule: "icon",
          where: where(),
          detail: "a drawing outside ui and the app's mark",
        });
      }
      if (el.localName === "svg") {
        next = allowed ? "drawing" : "reported";
      }
    } else if (el.namespaceURI === SVG_NS && el.localName === "foreignObject") {
      next = "none";
    }
    if (el.shadowRoot !== null) {
      shadows.push(el.shadowRoot);
      walk(el.shadowRoot, next);
    }
    for (const child of el.children) {
      visit(child, next);
    }
  };
  const walk = (from: ParentNode, at: InSvg) => {
    if (from instanceof Element) {
      visit(from, at);
    } else {
      for (const child of from.children) {
        visit(child, at);
      }
    }
  };
  walk(root, "none");

  const entries = new Set((o.styles ?? []).map((s) => new URL(s, doc.baseURI).href));
  const linked = (sheets: StyleSheetList) => {
    for (const sheet of sheets) {
      if (sheet.href === null) {
        continue;
      }
      if (!entries.has(sheet.href)) {
        out.push({ rule: "css", where: sheet.href, detail: "a linked sheet outside the bundle" });
      } else {
        imports(sheet);
      }
    }
  };
  const imports = (sheet: CSSStyleSheet) => {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      // A cross-origin sheet's rules cannot be read (CSSOM, "cssRules").
      return;
    }
    for (const rule of rules) {
      if (!(rule instanceof CSSImportRule)) {
        continue;
      }
      const href = URL.parse(rule.href, sheet.href ?? doc.baseURI)?.href ?? rule.href;
      if (!entries.has(href)) {
        out.push({
          rule: "css",
          where: href,
          detail: "a sheet an entry imports from outside the bundle",
        });
      } else if (rule.styleSheet !== null) {
        imports(rule.styleSheet);
      }
    }
  };
  const adopted = (sheets: readonly CSSStyleSheet[], at: string) => {
    sheets.forEach((sheet, i) => {
      if (!isOwnSheet(sheet)) {
        out.push({
          rule: "css",
          where: `${at}adoptedStyleSheets[${String(i)}]`,
          detail: "a sheet the app constructed",
        });
      }
    });
  };
  linked(doc.styleSheets);
  adopted(doc.adoptedStyleSheets, "");
  for (const shadow of shadows) {
    linked(shadow.styleSheets);
    adopted(shadow.adoptedStyleSheets, `${selector(shadow.host)} >>> `);
  }
  return out;
}

/** Reports the classes and glyphs outside `SYSTEM_CLASSES` and `ICONS`, the
 *  style writes, element definitions, sheet imports other than the system
 *  stylesheet and `o.stylesheet`, and reads of another window in a
 *  TypeScript source, or an HTML page when `path` ends in `.html`. A style
 *  write passes only for a custom property in `STYLE_PROPERTIES` but
 *  `--cp-icon-image`. A source needs Node 22.13 or later on the 22 line, or
 *  23.2 or later (a TypeError in a runtime with no type stripper), and one
 *  the stripper refuses is one `syntax` finding. */
export function checkSource(
  path: string,
  text: string,
  o: CheckSourceOptions = {},
): readonly Finding[] {
  return scan(text, path.endsWith(".html")).flatMap((hit): Finding[] => {
    const where = hit.line === undefined ? path : `${path}:${String(hit.line)}`;
    switch (hit.form) {
      case "syntax":
        return [
          { rule: "syntax", where, detail: `TypeScript's type stripper refuses it: ${hit.reason}` },
        ];
      case "import":
        return !isSheet(hit.value) ||
          isUiFile(hit.value, SYSTEM_FILE) ||
          isEntry(path, hit.value, o.stylesheet)
          ? []
          : [{ rule: "css", where, detail: `imports the sheet ${hit.value}` }];
      case "glob":
        return braces(hit.value).some(
          (p) => mayBeSheets(p) && !isUiFile(p, SYSTEM_FILE) && !isEntry(path, p, o.stylesheet),
        )
          ? [{ rule: "css", where, detail: `imports the sheets matching ${hit.value}` }]
          : [];
      case "class":
        return isSystemClass(hit.value, hit.tag)
          ? []
          : [{ rule: "class", where, detail: `class "${hit.value}" is not in the stylesheet` }];
      case "element":
        return [{ rule: "element", where, detail: `defines <${hit.value || "?"}>` }];
      case "icon":
        return ICONS.has(hit.value)
          ? []
          : [{ rule: "icon", where, detail: `glyph "${hit.value}" is not one of ui's icons` }];
      case "window":
        return [{ rule: "window", where, detail: `reaches another window through ${hit.value}` }];
      case "secure":
        return [];
      case "property":
        if (hit.value === "--cp-icon-image") {
          return [{ rule: "icon", where, detail: "writes --cp-icon-image; set data-cp-icon" }];
        }
        return hit.value.startsWith("--") && STYLE_PROPERTIES.has(hit.value)
          ? []
          : [
              {
                rule: "style",
                where,
                detail: `writes ${hit.value || "a computed property"} inline`,
              },
            ];
      case "template-style":
      case "key-style":
      case "css-text":
      case "attribute-style":
      case "sheet":
      case "style-element":
        return [{ rule: "style", where, detail: STYLE_DETAIL[hit.form] }];
      case "insert-rule":
        return [{ rule: "style", where, detail: `calls ${hit.value}` }];
    }
  });
}

const STYLE_DETAIL = {
  "template-style": "a style attribute in markup",
  "key-style": "a style key in el()",
  "css-text": "a cssText write",
  "attribute-style": 'setAttribute("style")',
  sheet: "a constructed stylesheet",
  "style-element": "a <style> element",
} as const;

// Vite's CSS_LANGS_RE, the files it bundles as a sheet:
// https://github.com/vitejs/vite/blob/main/packages/vite/src/node/constants.ts
const SHEET_FILE = /\.(?:css|less|sass|scss|styl|stylus|pcss|postcss|sss)$/;
const SYSTEM_FILE = /^css\/system(?:\.css)?$/;

/** Whether the module `spec` names is a sheet: a sheet's file or ui's css. */
function isSheet(spec: string): boolean {
  return isSheetFile(spec.replace(/[?#][\s\S]*$/, ""));
}

const isSheetFile = (file: string): boolean => SHEET_FILE.test(file) || isUiFile(file, /^css\//);

/** Whether a brace-free `glob` can match a sheet's file: it names one, or
 *  its last segment's extension (the text after its last `.`, the whole
 *  segment with no `.`) holds a wildcard, a class, an extglob or an escape.
 *  https://github.com/micromatch/picomatch#globbing-features */
function mayBeSheets(glob: string): boolean {
  const name = glob.slice(glob.lastIndexOf("/") + 1);
  return isSheetFile(glob) || /[*?[(\\]/.test(name.slice(name.lastIndexOf(".") + 1));
}

/** Each pattern `glob`'s brace alternatives expand to, nested ones too; a
 *  brace pair holding no top-level comma is literal text.
 *  https://github.com/micromatch/picomatch#braces */
function braces(glob: string): string[] {
  for (let open = glob.indexOf("{"); open !== -1; open = glob.indexOf("{", open + 1)) {
    const cuts = [open];
    let depth = 0;
    for (let k = open + 1; k < glob.length; k++) {
      const c = glob[k];
      if (c === "{") {
        depth++;
      } else if (c === "}" && depth-- === 0) {
        if (cuts.length === 1) {
          break;
        }
        const alternatives = [...cuts, k]
          .slice(1)
          .map((end, i) => glob.slice((cuts[i] ?? 0) + 1, end));
        const rest = glob.slice(k + 1);
        return alternatives.flatMap((a) => braces(glob.slice(0, open) + a + rest));
      } else if (c === "," && depth === 0) {
        cuts.push(k);
      }
    }
  }
  return [glob];
}

/** Whether `spec`, imported from `path`, is `entry` itself: a relative or
 *  rooted specifier with no query, both paths from one root. */
function isEntry(path: string, spec: string, entry: string | undefined): boolean {
  if (entry === undefined || !/^\.{0,2}\//.test(spec)) {
    return false;
  }
  const root = "file:///";
  return URL.parse(spec, new URL(path, root))?.href === new URL(entry, root).href;
}

const UI_TONES = new Set(["accent", "neutral", "danger", "warning", "success"]);
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const IMPORT = /^(?:url\([\t\n ]*(["']?)([^"')]*)\1[\t\n ]*\)|(["'])([^"']*)\3)$/;

/** `s` without the CSS whitespace around it, which is tab, LF and space
 *  only: https://www.w3.org/TR/css-syntax-3/#whitespace */
const trim = (s: string): string => s.replace(/^[\t\n ]+|[\t\n ]+$/g, "");
const collapse = (s: string): string => s.replace(/[\t\n ]+/g, " ");

/** Whether `target` names ui's `file`: the bare package specifier, or a
 *  relative or rooted path into `node_modules`, never another origin. */
function isUiFile(target: string, file: RegExp): boolean {
  const at = /^(?:\.{0,2}\/)*(?:node_modules\/|[^:]*?\/node_modules\/)?@cplieger\/ui\/(.*)$/.exec(
    target,
  );
  return (
    !/^[a-z][\w+.-]*:|^\/\//i.test(target) &&
    at?.[1] !== undefined &&
    (target.startsWith("@") || target.includes("node_modules/")) &&
    file.test(at[1])
  );
}

interface Block {
  readonly prelude: string;
  /** `undefined` for a statement ended by `;`. */
  readonly body: string | undefined;
}

/** The top-level statements of a sheet, each comment read as a space. A
 *  `}` outside a block is the next rule's prelude, as CSS Syntax 3 reads it:
 *  https://www.w3.org/TR/css-syntax-3/#consume-qualified-rule */
function blocks(css: string): Block[] {
  const out: Block[] = [];
  let text = "";
  let from = 0;
  let depth = 0;
  let open = -1;
  for (const p of pieces(css)) {
    if (p.kind !== "code") {
      text += p.kind === "comment" ? " " : css.slice(p.from, p.to);
      continue;
    }
    for (let k = p.from; k < p.to; k++) {
      const c = css[k] ?? "";
      text += c;
      if (c === "{") {
        if (depth === 0) {
          open = text.length - 1;
        }
        depth++;
      } else if (c === "}" && depth > 0) {
        depth--;
        if (depth === 0) {
          out.push({ prelude: trim(text.slice(from, open)), body: text.slice(open + 1, -1) });
          from = text.length;
        }
      } else if (c === ";" && depth === 0) {
        out.push({ prelude: trim(text.slice(from, -1)), body: undefined });
        from = text.length;
      }
    }
  }
  const rest = depth === 0 ? trim(text.slice(from)) : "";
  if (rest !== "") {
    out.push({ prelude: rest, body: undefined });
  } else if (depth > 0) {
    out.push({ prelude: trim(text.slice(from, open)), body: text.slice(open + 1) });
  }
  return out;
}

/** Each `name: value` of a rule's body; `undefined` when it nests a rule. */
function declarations(body: string): [string, string][] | undefined {
  const list = blocks(body);
  if (list.some((b) => b.body !== undefined)) {
    return undefined;
  }
  return list
    .map((b) => b.prelude)
    .filter((d) => d !== "")
    .map((d): [string, string] => {
      const colon = d.indexOf(":");
      return colon === -1 ? [d, ""] : [trim(d.slice(0, colon)), trim(d.slice(colon + 1))];
    });
}

const ICON = /^url\([\t\n ]*(["']?)([^"')]*)\1[\t\n ]*\)$/;

/** `list` without a leading `@charset`, which is no rule: it names the
 *  sheet's encoding. https://www.w3.org/TR/css-syntax-3/#charset-rule */
const withoutCharset = (list: Block[]): Block[] =>
  list[0]?.body === undefined && /^@charset[\t\n ]/i.test(list[0]?.prelude ?? "")
    ? list.slice(1)
    : list;

/** Reports every rule of an app's stylesheet beyond its seeds, its own tones
 *  and the glyphs it declares, and every `!important`. With `o.system`, the
 *  sheet is a built entry: it must start with exactly the rules of `system`,
 *  which are skipped, and a glyph's file is read by its name, hashed or not. */
export function checkCSS(css: string, o: CheckCSSOptions = {}): readonly Finding[] {
  const glyphs = new Set(o.glyphs ?? []);
  const seeds = new Set(SEED_PROPERTIES);
  const out: Finding[] = [];
  const refuse = (where: string, detail: string) => out.push({ rule: "css", where, detail });
  let list = withoutCharset(blocks(read(css)));
  if (o.system !== undefined) {
    const system = withoutCharset(blocks(read(o.system)));
    const at = system.findIndex((b, i) => {
      const got = list[i];
      return got?.prelude !== b.prelude || got.body !== b.body;
    });
    if (at !== -1) {
      const where = collapse(list[at]?.prelude ?? "the sheet's end");
      refuse(where, `rule ${String(at + 1)} is not the system stylesheet's`);
      return out;
    }
    list = list.slice(system.length);
  }
  for (const { prelude, body } of list) {
    const where = collapse(prelude);
    if (prelude.startsWith("@")) {
      const at = /^@[\w-]+/.exec(prelude)?.[0] ?? "@";
      const target = IMPORT.exec(trim(prelude.slice(at.length)));
      if (
        at !== "@import" ||
        body !== undefined ||
        !isUiFile(target?.[2] ?? target?.[4] ?? "", /^css\/system(?:\.css)?$/)
      ) {
        refuse(at, "only the system stylesheet's @import is an app's at-rule");
      }
      continue;
    }
    const decls = body === undefined ? undefined : declarations(body);
    if (decls === undefined) {
      refuse(where, "a rule outside a selector and its declarations");
      continue;
    }
    const tone = /^\[data-tone=(["']?)([\w-]+)\1\]$/.exec(prelude)?.[2];
    const glyph = /^\[data-cp-icon=(["']?)([\w-]+)\1\]$/.exec(prelude)?.[2];
    let check: ((name: string, value: string) => string | undefined) | undefined;
    if (prelude === ":root") {
      check = (name, value) =>
        !seeds.has(name)
          ? `${name} is no seed`
          : NUMBER.test(value)
            ? undefined
            : `${name} is no bare number`;
    } else if (tone !== undefined && !UI_TONES.has(tone)) {
      check = (name, value) =>
        name !== "--cp-tone-h" && name !== "--cp-tone-c"
          ? `a tone sets only --cp-tone-h and --cp-tone-c, not ${name}`
          : NUMBER.test(value)
            ? undefined
            : `${name} is no bare number`;
    } else if (glyph !== undefined && glyphs.has(glyph)) {
      check = (name, value) => {
        const url = ICON.exec(value)?.[2];
        if (name !== "--cp-icon-image") {
          return `a glyph sets only --cp-icon-image, not ${name}`;
        }
        if (o.system !== undefined) {
          return isGlyphFile(imageFile(value, "file:///") ?? "", glyph)
            ? undefined
            : `--cp-icon-image is not glyph "${glyph}"'s ${glyph}.svg`;
        }
        return url !== undefined && isUiFile(url, new RegExp(`^icons/svg/${glyph}\\.svg$`))
          ? undefined
          : `--cp-icon-image is not ui's icons/svg/${glyph}.svg`;
      };
    }
    if (check === undefined) {
      refuse(where, tone !== undefined ? `ui draws the ${tone} tone` : "a rule of the app's own");
      continue;
    }
    for (const [name, raw] of decls) {
      const value = raw.replace(/[\t\n ]*![\t\n ]*important$/i, "");
      const why = value === raw ? check(name, value) : `${name} is !important`;
      if (why !== undefined) {
        refuse(where, why);
      }
    }
  }
  return out;
}
