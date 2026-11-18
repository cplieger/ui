/** A run of a stylesheet's text: a comment, a string, an unquoted url, an
 *  escape, or the code between them. */
export interface Piece {
  readonly kind: "code" | "comment" | "string" | "url" | "escape";
  readonly from: number;
  readonly to: number;
}

/** `css` as CSS reads it: CRLF, CR and FF become LF, NUL and a lone surrogate
 *  U+FFFD. https://www.w3.org/TR/css-syntax-3/#input-preprocessing */
export const preprocess = (css: string): string =>
  css
    .replace(/\r\n?|\f/g, "\n")
    .replaceAll("\0", "\uFFFD")
    .toWellFormed();

const URL_OPEN = /url\(\s*(?!["'\s])/iy;
const IDENT = /[\w\-\\\u0080-\uffff]/;

/** The index after the string opening at `k`. A newline ends it as a bad
 *  string, left for the code after it. */
function stringEnd(css: string, k: number): number {
  const quote = css[k];
  for (let j = k + 1; j < css.length; j++) {
    const c = css[j];
    if (c === quote) {
      return j + 1;
    }
    if (c === "\\") {
      j++;
    } else if (c === "\n") {
      return j;
    }
  }
  return css.length;
}

/** The index after the unquoted url whose body starts at `k`. */
function urlEnd(css: string, k: number): number {
  for (let j = k; j < css.length; j++) {
    if (css[j] === "\\") {
      j++;
    } else if (css[j] === ")") {
      return j + 1;
    }
  }
  return css.length;
}

/** `css`, preprocessed, cut into pieces in the states of the CSS tokenizer: a
 *  comment opens only outside a string or a url, and an escape ends neither.
 *  https://www.w3.org/TR/css-syntax-3/#tokenization */
export function pieces(css: string): Piece[] {
  const out: Piece[] = [];
  let code = 0;
  for (let k = 0; k < css.length;) {
    const c = css[k];
    let kind: Piece["kind"] | undefined;
    let to = k;
    if (c === "/" && css[k + 1] === "*") {
      const close = css.indexOf("*/", k + 2);
      [kind, to] = ["comment", close === -1 ? css.length : close + 2];
    } else if (c === '"' || c === "'") {
      [kind, to] = ["string", stringEnd(css, k)];
    } else if (c === "\\") {
      [kind, to] = ["escape", Math.min(k + 2, css.length)];
    } else if ((c === "u" || c === "U") && !IDENT.test(css[k - 1] ?? "")) {
      URL_OPEN.lastIndex = k;
      if (URL_OPEN.test(css)) {
        [kind, to] = ["url", urlEnd(css, URL_OPEN.lastIndex)];
      }
    }
    if (kind === undefined) {
      k++;
      continue;
    }
    if (code < k) {
      out.push({ kind: "code", from: code, to: k });
    }
    out.push({ kind, from: k, to });
    code = k = to;
  }
  if (code < css.length) {
    out.push({ kind: "code", from: code, to: css.length });
  }
  return out;
}
