import { expect, it } from "vitest";
import { checkWays } from "./ways.js";

const book = { path: "/books/:id", back: "books" };

it("passes screens that lead to each other", () => {
  const parts = [{ kind: "rows", opens: { screen: "book", id: "id" } }];
  expect(() => {
    checkWays({ books: { opens: { screen: "book", id: "id" } }, book, overview: { parts } });
  }).not.toThrow();
});

it("takes a value of the app for what it is", () => {
  const parts = [{ call: "overview.get", input: { screen: "wide", back: "no" }, parts: [] }];
  expect(() => {
    checkWays({ overview: { parts } });
  }).not.toThrow();
});

it("names a screen that leads nowhere", () => {
  expect(() => {
    checkWays({ books: { opens: { screen: "bok", id: "id" } }, book });
  }).toThrow("the screen “books” leads to “bok”");
  expect(() => {
    checkWays({ book: { ...book, back: "/" } });
  }).toThrow("the screen “book” leads to “/”");
  expect(() => {
    checkWays({ overview: { parts: [{ figures: [{ opens: { screen: "gaps" } }] }] } });
  }).toThrow("the screen “overview” leads to “gaps”");
});
