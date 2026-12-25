import { expect, it } from "vitest";
import { authenticator, loginService, outside, picture, place } from "./address.js";

const HOME = "https://app.example";

it("takes places of the app", () => {
  expect(place("/titles/3?state=gaps#x", HOME)).toBe("/titles/3?state=gaps#x");
  expect(place(`${HOME}/a`, HOME)).toBe("/a");
  expect(place("/a/../b", HOME)).toBe("/b");
});
it.each([
  "https://evil.example/",
  "//evil.example",
  "/\\evil.example",
  "\\\\evil.example",
  "/x/..//evil.example",
  "javascript:alert(1)",
  " java\tscript:alert(1)",
  "data:text/html,x",
  "https://app.example.evil.example/",
  "http://app.example/",
])("refuses %s as a place", (raw) => {
  expect(place(raw, HOME)).toBeUndefined();
});
it("takes pages outside, without a name and password", () => {
  expect(outside("https://github.com/a")).toBe("https://github.com/a");
  for (const raw of [
    "javascript:alert(1)",
    "data:text/html,x",
    "blob:https://app.example/1",
    "ftp://a.example/",
    "/a",
    "https://app.example@evil.example/",
    "https://a:b@evil.example/",
  ]) {
    expect(outside(raw), raw).toBeUndefined();
  }
});
it("takes pictures only from the app's own calls", () => {
  expect(picture("/api/titles/3/poster", HOME)).toBe("/api/titles/3/poster");
  for (const raw of [
    "https://image.example/x.jpg",
    "/other/x.jpg",
    "/api/../x.jpg",
    "data:image/svg+xml,x",
  ]) {
    expect(picture(raw, HOME), raw).toBeUndefined();
  }
});
it("opens an authenticator app with its own kind of address alone", () => {
  const uri = "otpauth://totp/App:ann?secret=ABC&issuer=App";
  expect(authenticator(uri)).toBe(uri);
  for (const raw of ["javascript:alert(1)", "https://evil.example/", "otpauth", " x"]) {
    expect(authenticator(raw), raw).toBeUndefined();
  }
});
it("goes to a login service encrypted, or on this machine", () => {
  for (const good of [
    "https://auth.example/a?b=1",
    "http://127.0.0.1:9000/a",
    "http://localhost/",
  ]) {
    expect(loginService(good), good).toBe(good);
  }
  for (const bad of [
    "http://auth.example/",
    "http://localhost.evil.example/",
    "javascript:1",
    "/a",
  ]) {
    expect(loginService(bad), bad).toBeUndefined();
  }
});
