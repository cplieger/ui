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
/** A picture, which an emoji is built of. */
const DRAWN = "[\\p{ExtPict}--\\p{ASCII}]";
/** Letters that no joiner belongs between. The other scripts need them, as
 *  Persian and Hindi do. */
const PLAIN =
  "[[\\p{L}\\p{M}]--[\\p{sc=Latin}\\p{sc=Greek}\\p{sc=Cyrillic}\\p{sc=Han}\\p{sc=Inherited}]]";

/** What belongs to a letter, a number or a picture beside it, or to a text that
 *  runs from the right, and turns no letter of it. */
const WRITTEN = [
  "[\\n\\t]",
  "[\\u200E\\u200F\\u061C]",
  `(?<=${DRAWN})\\uFE0F`,
  "(?<=[0-9#*])\\uFE0F(?=\\u20E3)",
  `(?<=${DRAWN}\\uFE0F?\\p{EMod}?)\\u200D(?=${DRAWN})`,
  // The flag of a part of a country, such as Wales.
  "(?<=\\u{1F3F4}[\\u{E0030}-\\u{E007A}]*)[\\u{E0030}-\\u{E007F}]",
  `(?<=${PLAIN})[\\u200C\\u200D]`,
  // Another form of one letter, as in a Japanese name.
  "(?<=\\p{sc=Han})[\\uFE00-\\uFE02\\u{E0100}-\\u{E01EF}]",
  "(?<=\\p{sc=Mong})[\\u180B-\\u180F]",
].join("|");
const OUT = new RegExp(`${WRITTEN}|(${HIDDEN})`, "gv");

/** `text` with each sign that one cannot see as its number, `<U+202E>`. A line
 *  break, a tab and what a script or an emoji is written with stay. */
export const markHidden = (text: string): string =>
  text.replace(OUT, (sign: string, hidden: string | undefined) =>
    hidden === undefined
      ? sign
      : `<U+${(sign.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}>`,
  );
