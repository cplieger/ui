/**
 * value-text.ts — a value in the words that the form of its field has for it.
 * @module
 */

import type { Field } from "./fields.js";
import { sayValue } from "./kinds.js";
import type { Value } from "./model.js";
import { wordsOf } from "./words.js";

/** What `value` of `field` reads as outside of a form, such as "90 days" or "No".
 *  A secret is said to be there or not, and never what it is. */
export const valueText = (field: Field, value: Value): string => sayValue(field, value, wordsOf());
