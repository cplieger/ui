/**
 * Checks that an app draws its screens with the design language only: the
 * stylesheet's classes, ui's own inline properties and elements, and no
 * stylesheet of the app's own beyond its seeds, tones and glyphs.
 * `checkDOM` runs on a rendered screen in any of the three engines,
 * `checkSource` on one source file's text and `checkCSS` on the app's sheet.
 * @module
 */

import { ELEMENTS, ICONS, SEED_PROPERTIES, STYLE_PROPERTIES, SYSTEM_CLASSES } from "./lists.gen.js";
import { isOwnSheet } from "./sheets.js";
import { scan } from "./source.js";

export { ELEMENTS, ICONS, SEED_PROPERTIES, STYLE_PROPERTIES, SYSTEM_CLASSES };

/** One way a screen, source or sheet steps outside the design language. */
export interface Finding {
  readonly rule: "class" | "style" | "element" | "css" | "icon" | "window";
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

function* tree(root: ParentNode): Generator<Element> {
  if (root instanceof Element) {
    yield root;
  }
  for (const el of root.querySelectorAll("*")) {
    yield el;
  }
}

/** Reports every class, inline property, element and sheet under `root`, its
 *  open shadow roots and the document that the design language does not own.
 *  A `<style>` element is reported where it stands, in any tree. */
export function checkDOM(root: ParentNode, o: CheckDOMOptions = {}): readonly Finding[] {
  const doc = root instanceof Document ? root : (root.ownerDocument ?? document);
  const out: Finding[] = [];
  const shadows: ShadowRoot[] = [];
  const styleProps = longhands(doc);
  const walk = (from: ParentNode) => {
    for (const el of tree(from)) {
      const where = () => selector(el);
      for (const name of el.classList) {
        if (!SYSTEM_CLASSES.has(name)) {
          out.push({
            rule: "class",
            where: where(),
            detail: `class "${name}" is not in the stylesheet`,
          });
        }
      }
      const style = (el as Partial<ElementCSSInlineStyle>).style;
      const foreign = style === undefined ? [] : [...style].filter((p) => !styleProps.has(p));
      if (foreign.length > 0) {
        out.push({ rule: "style", where: where(), detail: `inline ${foreign.join(", ")}` });
      }
      const is = el.getAttribute("is");
      for (const name of [el.localName.includes("-") ? el.localName : null, is]) {
        if (name !== null && !ELEMENTS.has(name)) {
          out.push({ rule: "element", where: where(), detail: `<${name}> is not a ui element` });
        }
      }
      if (el.localName === "style") {
        out.push({ rule: "css", where: where(), detail: "a <style> element" });
      }
      if (el.shadowRoot !== null) {
        shadows.push(el.shadowRoot);
        walk(el.shadowRoot);
      }
    }
  };
  walk(root);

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
      const href = rule.styleSheet?.href ?? new URL(rule.href, sheet.href ?? doc.baseURI).href;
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

/** Reports the class literals outside `SYSTEM_CLASSES` and the style writes in
 *  one TypeScript source, or an HTML page when `path` ends in `.html`, read as
 *  text. A style write passes only when it sets a custom property in
 *  `STYLE_PROPERTIES`. */
export function checkSource(path: string, text: string): readonly Finding[] {
  return scan(text, path.endsWith(".html")).flatMap((hit): Finding[] => {
    const where = `${path}:${String(hit.line)}`;
    switch (hit.form) {
      case "class":
        return SYSTEM_CLASSES.has(hit.value)
          ? []
          : [{ rule: "class", where, detail: `class "${hit.value}" is not in the stylesheet` }];
      case "element":
        return [{ rule: "element", where, detail: `defines <${hit.value || "?"}>` }];
      case "property":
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
      case "insert-rule":
      case "style-element":
        return [{ rule: "style", where, detail: STYLE_DETAIL[hit.form] }];
    }
  });
}

const STYLE_DETAIL = {
  "template-style": "a style attribute in markup",
  "key-style": "a style key in el()",
  "css-text": "a cssText write",
  "attribute-style": 'setAttribute("style")',
  sheet: "a constructed stylesheet",
  "insert-rule": "an insertRule call",
  "style-element": "a <style> element",
} as const;

const UI_TONES = new Set(["accent", "neutral", "danger", "warning", "success"]);
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const IMPORT = /^(?:url\(\s*(["']?)([^"')]*)\1\s*\)|(["'])([^"']*)\3)$/;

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

/** The top-level statements of a sheet with its comments removed. */
function blocks(css: string): Block[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, " ");
  const out: Block[] = [];
  let from = 0;
  let depth = 0;
  let open = -1;
  for (let k = 0; k < text.length; k++) {
    const c = text[k];
    if (c === '"' || c === "'") {
      const end = text.indexOf(c, k + 1);
      k = end === -1 ? text.length : end;
    } else if (c === "{") {
      if (depth === 0) {
        open = k;
      }
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0) {
        out.push({ prelude: text.slice(from, open).trim(), body: text.slice(open + 1, k) });
        from = k + 1;
      }
    } else if (c === ";" && depth === 0) {
      out.push({ prelude: text.slice(from, k).trim(), body: undefined });
      from = k + 1;
    }
  }
  const rest = text.slice(from).trim();
  if (rest !== "") {
    out.push({ prelude: rest, body: undefined });
  }
  return out;
}

/** Each `name: value` of a rule's body; `undefined` when it nests a rule. */
function declarations(body: string): [string, string][] | undefined {
  if (body.includes("{")) {
    return undefined;
  }
  return body
    .split(";")
    .map((d) => d.trim())
    .filter((d) => d !== "")
    .map((d): [string, string] => {
      const colon = d.indexOf(":");
      return colon === -1 ? [d, ""] : [d.slice(0, colon).trim(), d.slice(colon + 1).trim()];
    });
}

const ICON = /^url\(\s*(["']?)([^"')]*)\1\s*\)$/;

/** Reports every rule of an app's stylesheet beyond its seeds, its own tones
 *  and the glyphs it declares, and every `!important`. */
export function checkCSS(css: string, o: CheckCSSOptions = {}): readonly Finding[] {
  const glyphs = new Set(o.glyphs ?? []);
  const seeds = new Set(SEED_PROPERTIES);
  const out: Finding[] = [];
  const refuse = (where: string, detail: string) => out.push({ rule: "css", where, detail });
  for (const { prelude, body } of blocks(css)) {
    const where = prelude.replace(/\s+/g, " ");
    if (prelude.startsWith("@")) {
      const at = /^@[\w-]+/.exec(prelude)?.[0] ?? "@";
      const target = IMPORT.exec(prelude.slice(at.length).trim());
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
      const value = raw.replace(/\s*!\s*important$/i, "");
      const why = value === raw ? check(name, value) : `${name} is !important`;
      if (why !== undefined) {
        refuse(where, why);
      }
    }
  }
  return out;
}
