// @ts-self-types="./code-language.d.ts"

const CODE_LANGUAGE = /^language-[A-Za-z0-9_+.#-]{1,32}$/;

export function isCodeLanguage(/** @type {string} */ tag, /** @type {string} */ name) {
  return tag === "code" && CODE_LANGUAGE.test(name);
}
