import { type Finding, uiFile } from "./finding.js";
import { ICONS, SEED_PROPERTIES } from "./lists.gen.js";

export interface CheckCSSOptions {
  /** The glyphs of ui's the app declares, each allowed one `[data-cp-icon]` rule. */
  readonly glyphs?: readonly string[];
}

interface Block {
  readonly prelude: string;
  /** `undefined` for a statement ended by `;`. */
  readonly body: string | undefined;
}

/** `css` with each comment a space, and a mask of the same length where each
 *  string's text is `_`, so a brace, a semicolon or a comment opener inside a
 *  string is no structure. A newline ends a string, as CSS reads it:
 *  https://www.w3.org/TR/css-syntax-3/#consume-string-token */
export function mask(css: string): { text: string; code: string } {
  let text = "";
  let code = "";
  for (let k = 0; k < css.length;) {
    const c = css[k] ?? "";
    if (c === "/" && css[k + 1] === "*") {
      const close = css.indexOf("*/", k + 2);
      k = close === -1 ? css.length : close + 2;
      text += " ";
      code += " ";
    } else if (c === '"' || c === "'") {
      let j = k + 1;
      while (j < css.length && css[j] !== c && css[j] !== "\n") {
        j += css[j] === "\\" ? 2 : 1;
      }
      const end = Math.min(css[j] === c ? j + 1 : j, css.length);
      text += css.slice(k, end);
      code += c + "_".repeat(Math.max(end - k - 2, 0)) + (end - k > 1 ? c : "");
      k = end;
    } else {
      text += c;
      code += c;
      k++;
    }
  }
  return { text, code };
}

/** The top-level statements of `text`, structured by `code`. A `}` outside a
 *  block is the next rule's prelude, so no text hides the rules after it. */
export function blocks(text: string, code: string): Block[] {
  const out: Block[] = [];
  let from = 0;
  let open = -1;
  let depth = 0;
  for (let k = 0; k < code.length; k++) {
    const c = code[k];
    if (c === "{") {
      open = depth === 0 ? k : open;
      depth++;
    } else if (c === "}" && depth > 0 && --depth === 0) {
      out.push({ prelude: text.slice(from, open).trim(), body: text.slice(open + 1, k) });
      from = k + 1;
    } else if (c === ";" && depth === 0) {
      out.push({ prelude: text.slice(from, k).trim(), body: undefined });
      from = k + 1;
    }
  }
  if (depth > 0) {
    out.push({ prelude: text.slice(from, open).trim(), body: text.slice(open + 1) });
  } else if (text.slice(from).trim() !== "") {
    out.push({ prelude: text.slice(from).trim(), body: undefined });
  }
  return out.filter((b) => b.prelude !== "" || b.body !== undefined);
}

/** Each `name: value` of a rule's body; `undefined` when it nests a rule. */
export function declarations(body: string): [string, string][] | undefined {
  const list = blocks(body, mask(body).code);
  if (list.some((b) => b.body !== undefined)) {
    return undefined;
  }
  return list.map((b) => {
    const colon = b.prelude.indexOf(":");
    return colon === -1
      ? [b.prelude, ""]
      : [b.prelude.slice(0, colon).trim(), b.prelude.slice(colon + 1).trim()];
  });
}

/** The value of the one attribute selector `[<name>=<value>]` that `prelude`
 *  is, quoted or not and spaced or not, as the browser reads it. */
export function selects(prelude: string, name: string): string | undefined {
  const m = new RegExp(
    `^\\[\\s*${name}\\s*=\\s*(?:"([\\w-]+)"|'([\\w-]+)'|([\\w-]+))\\s*\\]$`,
  ).exec(prelude);
  return m?.[1] ?? m?.[2] ?? m?.[3];
}

const UI_TONES = new Set(["accent", "neutral", "danger", "warning", "success"]);
export const NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i;
const URL = /^url\(\s*(["']?)([^"')]*)\1\s*\)$/;
const IMPORT = /^@import\s+(?:url\(\s*(["']?)([^"')]*)\1\s*\)|(["'])([^"']*)\3)$/;
const IMPORTANT = /\s*!\s*important$/i;
const AT_RULE = "only the system stylesheet's @import is an app's at-rule";

type Check = (name: string, value: string) => string | undefined;

const bareNumber = (name: string, value: string): string | undefined =>
  NUMBER.test(value) ? undefined : `${name} is no bare number`;

/** Reports every rule of an app's stylesheet beyond the system stylesheet's
 *  `@import`, the seeds on `:root`, the app's own tones and the glyphs it
 *  declares, and every `!important`, as a `css` finding. */
export function checkCSS(css: string, o: CheckCSSOptions = {}): readonly Finding[] {
  const seeds = new Set(SEED_PROPERTIES);
  const glyphs = new Set(o.glyphs ?? []);
  const out: Finding[] = [];
  const refuse = (where: string, detail: string) => out.push({ rule: "css", where, detail });
  const { text, code } = mask(css);
  const list = blocks(text, code);
  if (list[0]?.body === undefined && /^@charset\s/i.test(list[0]?.prelude ?? "")) {
    list.shift();
  }
  for (const { prelude, body } of list) {
    const where = prelude.replace(/\s+/g, " ");
    if (prelude.startsWith("@")) {
      const target = IMPORT.exec(prelude);
      const file = uiFile(target?.[2] ?? target?.[4] ?? "");
      if (body !== undefined || !/^css\/system(?:\.css)?$/.test(file ?? "")) {
        refuse(/^@[\w-]*/.exec(prelude)?.[0] ?? "@", AT_RULE);
      }
      continue;
    }
    const decls = body === undefined ? undefined : declarations(body);
    if (decls === undefined) {
      refuse(where, "a rule outside a selector and its declarations");
      continue;
    }
    const tone = selects(prelude, "data-tone");
    const glyph = selects(prelude, "data-cp-icon");
    let check: Check | undefined;
    if (prelude === ":root") {
      check = (name, value) => (seeds.has(name) ? bareNumber(name, value) : `${name} is no seed`);
    } else if (tone !== undefined && !UI_TONES.has(tone)) {
      check = (name, value) =>
        name === "--cp-tone-h" || name === "--cp-tone-c"
          ? bareNumber(name, value)
          : `a tone sets only --cp-tone-h and --cp-tone-c, not ${name}`;
    } else if (glyph !== undefined && glyphs.has(glyph) && ICONS.has(glyph)) {
      check = (name, value) =>
        name !== "--cp-icon-image"
          ? `a glyph sets only --cp-icon-image, not ${name}`
          : uiFile(URL.exec(value)?.[2] ?? "") === `icons/svg/${glyph}.svg`
            ? undefined
            : `--cp-icon-image is not ui's icons/svg/${glyph}.svg`;
    }
    if (check === undefined) {
      refuse(where, tone !== undefined ? `ui draws the ${tone} tone` : "a rule of the app's own");
      continue;
    }
    for (const [name, raw] of decls) {
      const value = raw.replace(IMPORTANT, "");
      const why = value === raw ? check(name, value) : `${name} is !important`;
      if (why !== undefined) {
        refuse(where, why);
      }
    }
  }
  return out;
}
