/**
 * hidden.ts — a text from outside as somebody has to see it who decides about
 * it: what does not show in it is written out.
 * @module
 */

/** What takes no room or turns the reading direction: controls, formats such as
 *  a direction override, private letters, halves of a letter, separators, fillers,
 *  and the blank Braille cell. */
const HIDDEN =
  "[\\p{Cc}\\p{Cf}\\p{Co}\\p{Cs}\\p{Zl}\\p{Zp}\\p{Default_Ignorable_Code_Point}\\u2800]";
/** A sign beyond those of a keyboard, which an emoji is built of. */
const DRAWN = "[\\p{S}--\\p{ASCII}]";
/** Letters that no joiner belongs between. The other scripts need them, as
 *  Persian and Hindi do. */
const PLAIN =
  "[[\\p{L}\\p{M}]--[\\p{sc=Latin}\\p{sc=Greek}\\p{sc=Cyrillic}\\p{sc=Han}\\p{sc=Inherited}]]";
/** The marks that say which way a number or a bracket belongs in a right-to-left
 *  text. They turn no letter. */
const MARKS = "[\\u200E\\u200F\\u061C]";

const OUT = new RegExp(
  `[\\n\\t]|${MARKS}|(?<=${DRAWN})\\uFE0F|(?<=${DRAWN}\\uFE0F?\\p{EMod}?)\\u200D(?=${DRAWN})|(?<=${PLAIN})[\\u200C\\u200D]|(${HIDDEN})`,
  "gv",
);

/** `text` with each sign that one cannot see as its number, `<U+202E>`. A line
 *  break, a tab and what a script or an emoji is written with stay. */
export const markHidden = (text: string): string =>
  text.replace(OUT, (sign: string, hidden: string | undefined) =>
    hidden === undefined
      ? sign
      : `<U+${(sign.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}>`,
  );
