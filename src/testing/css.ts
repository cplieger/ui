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

/** `css` as a stylesheet's decoding leaves it, a leading byte order mark
 *  dropped, then preprocessed. https://encoding.spec.whatwg.org/#decode */
export const read = (css: string): string =>
  preprocess(css.startsWith("\uFEFF") ? css.slice(1) : css);

// https://www.w3.org/TR/css-syntax-3/#whitespace
const SPACE = /[\t\n ]/;
const HEX = /[\da-fA-F]/;
const DIGIT = /\d/;

const codeAt = (css: string, k: number): number => css.codePointAt(k) ?? -1;
const width = (css: string, k: number): number => (codeAt(css, k) > 0xffff ? 2 : 1);

// https://www.w3.org/TR/css-syntax-3/#ident-start-code-point
function isIdentStart(css: string, k: number): boolean {
  const c = codeAt(css, k);
  return (
    (c >= 0x41 && c <= 0x5a) ||
    (c >= 0x61 && c <= 0x7a) ||
    c === 0x5f ||
    c === 0xb7 ||
    (c >= 0xc0 && c <= 0xd6) ||
    (c >= 0xd8 && c <= 0xf6) ||
    (c >= 0xf8 && c <= 0x37d) ||
    (c >= 0x37f && c <= 0x1fff) ||
    c === 0x200c ||
    c === 0x200d ||
    c === 0x203f ||
    c === 0x2040 ||
    (c >= 0x2070 && c <= 0x218f) ||
    (c >= 0x2c00 && c <= 0x2fef) ||
    (c >= 0x3001 && c <= 0xd7ff) ||
    (c >= 0xf900 && c <= 0xfdcf) ||
    (c >= 0xfdf0 && c <= 0xfffd) ||
    c >= 0x10000
  );
}

const isIdentCode = (css: string, k: number): boolean =>
  isIdentStart(css, k) || DIGIT.test(css[k] ?? "") || css[k] === "-";

// https://www.w3.org/TR/css-syntax-3/#starts-with-a-valid-escape
const isEscape = (css: string, k: number): boolean => css[k] === "\\" && css[k + 1] !== "\n";

/** The index after the escape whose backslash is at `k`: up to six hex
 *  digits and one whitespace after them, or one code point.
 *  https://www.w3.org/TR/css-syntax-3/#consume-escaped-code-point */
function escapeEnd(css: string, k: number): number {
  let j = k + 1;
  if (!HEX.test(css[j] ?? "")) {
    return Math.min(j + width(css, j), css.length);
  }
  for (const stop = j + 6; j < stop && HEX.test(css[j] ?? "");) {
    j++;
  }
  return SPACE.test(css[j] ?? "") ? j + 1 : j;
}

// https://www.w3.org/TR/css-syntax-3/#would-start-an-identifier
function startsIdent(css: string, k: number): boolean {
  if (css[k] === "-") {
    return css[k + 1] === "-" || isIdentStart(css, k + 1) || isEscape(css, k + 1);
  }
  return isIdentStart(css, k) || isEscape(css, k);
}

// https://www.w3.org/TR/css-syntax-3/#starts-with-a-number
function startsNumber(css: string, k: number): boolean {
  const digit = (j: number) => DIGIT.test(css[j] ?? "");
  const c = css[k];
  if (c === "+" || c === "-") {
    return digit(k + 1) || (css[k + 1] === "." && digit(k + 2));
  }
  return c === "." ? digit(k + 1) : digit(k);
}

/** https://www.w3.org/TR/css-syntax-3/#consume-name */
function identEnd(css: string, k: number): number {
  let j = k;
  while (j < css.length) {
    if (isIdentCode(css, j)) {
      j += width(css, j);
    } else if (isEscape(css, j)) {
      j = escapeEnd(css, j);
    } else {
      break;
    }
  }
  return j;
}

/** https://www.w3.org/TR/css-syntax-3/#consume-numeric-token */
function numberEnd(css: string, k: number): number {
  const digits = (from: number) => {
    let j = from;
    while (DIGIT.test(css[j] ?? "")) {
      j++;
    }
    return j;
  };
  let j = digits(css[k] === "+" || css[k] === "-" ? k + 1 : k);
  if (css[j] === "." && DIGIT.test(css[j + 1] ?? "")) {
    j = digits(j + 1);
  }
  if (css[j] === "e" || css[j] === "E") {
    const sign = css[j + 1] === "+" || css[j + 1] === "-" ? 1 : 0;
    if (DIGIT.test(css[j + 1 + sign] ?? "")) {
      j = digits(j + 1 + sign);
    }
  }
  if (startsIdent(css, j)) {
    return identEnd(css, j);
  }
  return css[j] === "%" ? j + 1 : j;
}

/** Whether the name from `from` to `to`, escapes decoded, is `url`. */
const isUrl = (css: string, from: number, to: number): boolean =>
  css
    .slice(from, to)
    .replace(/\\([\da-fA-F]{1,6})[\t\n ]?|\\([\s\S])/g, (_, hex?: string, c?: string) =>
      hex === undefined ? (c ?? "") : String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)),
    )
    .toLowerCase() === "url";

/** The index after the string opening at `k`. A newline ends it as a bad
 *  string, left for the code after it; an escape, a backslash and newline
 *  included, ends neither. https://www.w3.org/TR/css-syntax-3/#consume-string-token */
function stringEnd(css: string, k: number): number {
  const quote = css[k];
  for (let j = k + 1; j < css.length;) {
    const c = css[j];
    if (c === quote) {
      return j + 1;
    }
    if (c === "\n") {
      return j;
    }
    j = c !== "\\" ? j + 1 : css[j + 1] === "\n" ? j + 2 : escapeEnd(css, j);
  }
  return css.length;
}

/** The index after the unquoted url whose body starts at `k`, bad or not.
 *  https://www.w3.org/TR/css-syntax-3/#consume-url-token */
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
 *  comment opens only outside a string or a url, an escape ends neither, and
 *  a url opens only at a name that is `url`, escapes decoded.
 *  https://www.w3.org/TR/css-syntax-3/#consume-token */
export function pieces(css: string): Piece[] {
  const out: Piece[] = [];
  let code = 0;
  const put = (kind: Piece["kind"], from: number, to: number) => {
    if (code < from) {
      out.push({ kind: "code", from: code, to: from });
    }
    out.push({ kind, from, to });
    code = to;
  };
  const word = (from: number, to: number) => {
    for (let j = from; j < to;) {
      if (isEscape(css, j)) {
        const e = escapeEnd(css, j);
        put("escape", j, e);
        j = e;
      } else {
        j++;
      }
    }
  };
  let k = 0;
  while (k < css.length) {
    const c = css[k];
    let to = k + 1;
    if (c === "/" && css[k + 1] === "*") {
      const close = css.indexOf("*/", k + 2);
      to = close === -1 ? css.length : close + 2;
      put("comment", k, to);
    } else if (c === '"' || c === "'") {
      to = stringEnd(css, k);
      put("string", k, to);
    } else if (startsNumber(css, k)) {
      to = numberEnd(css, k);
      word(k, to);
    } else if (css.startsWith("-->", k)) {
      to = k + 3;
    } else if (css.startsWith("<!--", k)) {
      to = k + 4;
    } else if (startsIdent(css, k)) {
      to = identEnd(css, k);
      let m = to + 1;
      while (SPACE.test(css[m] ?? "")) {
        m++;
      }
      if (css[to] === "(" && css[m] !== '"' && css[m] !== "'" && isUrl(css, k, to)) {
        to = urlEnd(css, m);
        put("url", k, to);
      } else {
        word(k, to);
      }
    } else if (
      (c === "#" && (isIdentCode(css, k + 1) || isEscape(css, k + 1))) ||
      (c === "@" && startsIdent(css, k + 1))
    ) {
      to = identEnd(css, k + 1);
      word(k + 1, to);
    }
    k = to;
  }
  if (code < css.length) {
    out.push({ kind: "code", from: code, to: css.length });
  }
  return out;
}
