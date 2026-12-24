/**
 * one-time.ts: whether what stands in the password field has the form of a
 * one-time code, so that the page can say what comes next. The app decides
 * by itself what it is. The same rule as in cplieger/access (onetime).
 * @module
 */

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function looksLikeOneTimeCode(typed: string): boolean {
  if (new TextEncoder().encode(typed).length > 80) {
    return false;
  }
  const code = typed
    .replace(/[- ]/g, "")
    .replace(/[a-z]/g, (c) => c.toUpperCase())
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (!/^[0-9A-HJKMNP-TV-Z]{20}$/.test(code)) {
    return false;
  }
  let crc = 0xffffffff;
  for (const c of code.slice(0, 16)) {
    crc ^= c.charCodeAt(0);
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc & 1) === 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  crc = (crc ^ 0xffffffff) >>> 0;
  const check = [15, 10, 5, 0].map((shift) => ALPHABET[(crc >>> shift) & 31]).join("");
  return code.slice(16) === check;
}
