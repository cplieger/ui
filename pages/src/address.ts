/**
 * address.ts: the only makers of addresses. A link or a picture takes no
 * plain string, so an address that skipped its check does not compile.
 * @module
 */

declare const checked: unique symbol;
/** A place inside this app: a path with its query and fragment. */
export type Place = string & { readonly [checked]: "place" };
/** A page outside, http or https, without a name and password in it. */
export type Outside = string & { readonly [checked]: "outside" };
/** A picture the app itself serves, so nobody outside learns who looks. */
export type Picture = string & { readonly [checked]: "picture" };

/** An authenticator app on this device, with a new secret for it. */
export type Authenticator = string & { readonly [checked]: "authenticator" };

/** `raw` as a place of the app at `origin`, else undefined. */
export function place(raw: string, origin: string = location.origin): Place | undefined {
  const u = URL.parse(raw, origin);
  // "//host" at a path's start would lead outside once it stands alone.
  if (u?.origin !== origin || u.pathname.startsWith("//")) {
    return undefined;
  }
  return `${u.pathname}${u.search}${u.hash}` as Place;
}

/** `raw` as an address outside, else undefined. */
export function outside(raw: string): Outside | undefined {
  const u = URL.parse(raw);
  if (u === null || (u.protocol !== "https:" && u.protocol !== "http:")) {
    return undefined;
  }
  return u.username === "" && u.password === "" ? (u.href as Outside) : undefined;
}

/** `raw` as a picture of the app at `origin`, else undefined. */
export function picture(raw: string, origin: string = location.origin): Picture | undefined {
  const p = place(raw, origin);
  return p?.startsWith("/api/") === true ? (p as string as Picture) : undefined;
}

/** `raw` as an address for an authenticator app, else undefined. */
export function authenticator(raw: string): Authenticator | undefined {
  return URL.parse(raw)?.protocol === "otpauth:" ? (raw as Authenticator) : undefined;
}

/** `raw` as the address of a login service, else undefined: encrypted, or on
 *  this very machine, where nobody can listen. */
export function loginService(raw: string): Outside | undefined {
  const to = outside(raw);
  const u = to === undefined ? null : URL.parse(to);
  return u?.protocol === "https:" || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u?.hostname ?? "")
    ? to
    : undefined;
}
