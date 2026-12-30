import { describe, expect, it } from "vitest";

import {
  agreedTo,
  askText,
  followUp,
  mainLines,
  questionTitle,
  restLines,
  type AppFacts,
  type Question,
} from "./question.js";

const app: AppFacts = {
  words: { app: "notes", accounts: "accounts" },
  accounts: "accounts",
  hasSecrets: true,
  restartNote: "",
};
const restore: Question = {
  target: { run: "27", files: ["app"] },
  title: "27 December",
  missing: [],
  asks: [],
};
const back: Question = { ...restore, target: { state: "s1" }, files: ["app"] };
const text = (question: Question, facts = app): string =>
  [...mainLines(question, facts), ...restLines(question, facts)].join("\n");

describe("the question before a backup comes back", () => {
  it("says that everything goes, and what stays", () => {
    expect(questionTitle(restore)).toBe("Bring back the backup of 27 December?");
    expect(text(restore)).toContain("It erases and replaces everything the app has stored.");
    expect(text(restore)).toContain("Stays as it is today: people and their rights");
    expect(text(restore)).toContain("where the backup has the same address");
  });

  it("promises nothing of accounts and passwords to an app that has said nothing of them", () => {
    const plain = text(restore, { ...app, accounts: undefined, hasSecrets: false });
    expect(plain).not.toMatch(/people|password/iu);
  });

  it("calls nothing erased that the backup does not have", () => {
    const some = text({ ...restore, missing: ["accounts"] });
    expect(some).toContain("everything the app has stored, except: accounts.");
    expect(some).toContain("undone in all the rest.");
  });
});

describe("the question before the app goes back", () => {
  it("names what goes back, and what was taken away since", () => {
    const both = text({ ...back, files: ["app", "accounts"] });
    expect(questionTitle(back)).toBe("Go back to the state of 27 December?");
    expect(both).toContain("This goes back: notes and accounts.");
    expect(both).toContain("What was taken away since is valid again");
    expect(both).toContain("can be those of then");
    expect(both).not.toContain("everything the app has stored");
  });

  it("says that the accounts stay when they are not in it", () => {
    expect(text(back)).toContain("Stays as it is today: people");
  });
});

describe("the question for a file of today that cannot be read", () => {
  const wish = (question: Question) => ({ ...question, agreed: agreedTo(question) });

  it("says what it means to give up the accounts", () => {
    expect(text(followUp(wish(restore), "accounts"))).toContain("Nobody can sign in then");
    expect(text(followUp(wish(back), "accounts"))).toContain("is valid again");
    expect(text(followUp(wish(restore), "app"))).not.toContain("sign in");
  });

  it("names every file, and asks again for all that was agreed to", () => {
    const first = followUp(wish({ ...restore, asks: ["other_store"] }), "app");
    const second = followUp(wish(first), "accounts");
    expect(text(second)).toContain('Today\'s files "app", "accounts" cannot be read.');
    expect(second.asks).toEqual(["other_store"]);
    expect(agreedTo(second)).toEqual([
      "other_store",
      "today_unreadable:app",
      "today_unreadable:accounts",
    ]);
  });
});

it("shows an agreement that this page does not know by its name", () => {
  expect(askText("constructor")).toBe("constructor Bring it back all the same.");
});
