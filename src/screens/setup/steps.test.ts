/** The first start, drawn and gone through. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { useSystemSheet } from "../../system/test-helpers/css.js";
import { everyMethod, Fake, noSSO, ok } from "../account/test-helpers/fake.js";
import { firstStart, type FirstStartOptions } from "./steps.js";
import { bench } from "./test-helpers/app.js";

useSystemSheet();

let host: HTMLElement;
const ends: AbortController[] = [];
beforeEach(() => {
  const gate = document.createElement("main");
  gate.className = "cp-gate";
  gate.dataset["variant"] = "steps";
  host = document.createElement("section");
  host.className = "cp-panel";
  gate.append(host);
  document.body.append(gate);
});
afterEach(() => {
  for (const end of ends.splice(0)) {
    end.abort();
  }
  document.body.replaceChildren();
});

/** The person who has just made the account, or one who comes back later. */
function start(options: Partial<FirstStartOptions> = {}): ReturnType<typeof bench> {
  const b = bench(options);
  ends.push(b.end);
  firstStart(host, b.options);
  return b;
}
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 5000 });
const at = (heading: string): Promise<void> =>
  until(() => {
    expect(host.querySelector("h1")?.textContent.replace(/^Step \d of \d: /u, "")).toBe(heading);
  });
const press = (name: string): Promise<void> =>
  page.getByRole("button", { name, exact: true }).click();
const type = (text: string): Promise<void> =>
  userEvent.fill(page.getByRole("textbox", { name: "Address" }), text);
const steps = (): string[] =>
  [...host.querySelectorAll<HTMLElement>(".cp-steps > li")].map(
    (li) => `${li.dataset["state"] ?? ""} ${li.textContent}`,
  );
const has = (name: string): boolean =>
  page.getByRole("button", { name, exact: true }).elements().length > 0;

const fake = (): Fake =>
  new Fake().answer("state", ok({ ...noSSO(everyMethod), setup_required: true }));

describe("the first start of a new app", () => {
  it("goes from the account through every step to the app", async () => {
    const b = start({ account: { client: fake().client } });
    await until(() => {
      expect(host.querySelector("input[name=username]")).not.toBeNull();
    });
    await userEvent.fill(host.querySelector("input[name=username]")!, "ada@example.com");
    await userEvent.fill(host.querySelector("input[name=password]")!, "made-up sentinel phrase");
    await press("Create account");
    await at("Address of the app");
    expect(document.activeElement).toBe(host.querySelector("h1"));
    expect(steps()).toEqual([
      "current Address of the app",
      "todo Sonarr, to come",
      "todo Radarr, to come",
    ]);
    await press("Skip for now");
    await at("Sonarr");
    await type("http://sonarr:8989");
    await press("Save and go on");
    await at("Radarr");
    expect(steps()[1]).toBe("done Sonarr, done");
    await press("Skip for now");
    await at("seadex-scout is ready");
    expect(host.textContent).toContain("The first check runs.");
    expect(b.saved).toEqual(["sonarr"]);
    await press("Open seadex-scout");
    expect(b.app.entered).toBe(1);
  });
});

describe("a step", () => {
  it("that the app cannot do without cannot be left out, once nothing else can stand for it", async () => {
    start();
    await at("Sonarr");
    expect(host.textContent).toContain("Without Sonarr or Radarr there is nothing");
    expect(has("Skip for now")).toBe(true);
    await press("Skip for now");
    await at("Radarr");
    expect(has("Skip for now")).toBe(false);
    expect(steps()).toEqual(["todo Sonarr, skipped", "current Radarr"]);
    await press("Back");
    await at("Sonarr");
  });

  it("takes the focus on its heading after a press, and names the panel", async () => {
    start();
    await at("Sonarr");
    expect(document.activeElement).toBe(document.body);
    await press("Skip for now");
    await at("Radarr");
    expect(document.activeElement).toBe(host.querySelector("h1"));
    await expect.element(page.getByRole("region", { name: "Step 2 of 2: Radarr" })).toBeVisible();
  });

  it("stays open with what the server refuses", async () => {
    const b = start();
    await at("Sonarr");
    b.app.refuses = "There is no Sonarr at this address.";
    await type("http://wrong");
    await press("Save and go on");
    await until(() => {
      expect(host.textContent).toContain("There is no Sonarr at this address.");
    });
    await at("Sonarr");
    expect(b.saved).toEqual([]);
  });

  it("asks before what was typed is lost", async () => {
    start();
    await at("Sonarr");
    await press("Skip for now");
    await at("Radarr");
    await type("http://radarr:7878");
    await press("Back");
    await until(() => {
      expect(document.querySelector("dialog[open]")).not.toBeNull();
    });
    await at("Radarr");
  });

  it("that is a list goes on once the app has one of them, and says why until then", async () => {
    const b = bench({
      steps: ["sites"],
      why: { sites: "Without a site there is nothing to read." },
    });
    b.app.needs = [["sites"]];
    ends.push(b.end);
    firstStart(host, b.options);
    await at("Sites");
    expect(host.textContent).toContain("Without a site there is nothing to read.");
    await press("Go on");
    await until(() => {
      expect(host.textContent).toContain("seadex-scout cannot work without this.");
    });
    await press("Add GitHub");
    await press("Go on");
    await at("seadex-scout is ready");
  });

  it("is kept when the app does not answer after it, and goes on once it does", async () => {
    const b = start();
    await at("Sonarr");
    await type("http://sonarr:8989");
    b.app.isAway = true;
    await press("Save and go on");
    await until(() => {
      expect(host.textContent).toContain("What you have saved is kept.");
    });
    expect(b.saved).toEqual(["sonarr"]);
    b.app.isAway = false;
    await press("Try again");
    await at("Radarr");
    expect(b.saved).toEqual(["sonarr"]);
  });
});

describe("what was typed", () => {
  const asked = (): Promise<void> =>
    until(() => {
      expect(document.querySelector("dialog[open]")?.textContent).toContain("Discard");
    });

  it("is not lost to a switch that is saved as soon as it is made", async () => {
    const b = bench();
    ends.push(b.end);
    b.app.needs = [["address"]];
    const [first, ...others] = b.options.sections;
    firstStart(host, {
      ...b.options,
      steps: ["address"],
      sections: [{ ...first!, each: true } as typeof first & object, ...others],
    });
    await at("Address of the app");
    await type("https://app.example.com");
    await page.getByRole("switch", { name: "Switched on" }).click();
    await until(() => {
      expect(b.saved).toEqual(["address"]);
    });
    await at("Address of the app");
    await expect
      .element(page.getByRole("textbox", { name: "Address" }))
      .toHaveValue("https://app.example.com");
  });

  it("after a save whose reading failed is asked about before it goes on", async () => {
    const b = start();
    await at("Sonarr");
    await type("http://wrong");
    b.app.isAway = true;
    await press("Save and go on");
    await until(() => {
      expect(has("Try again")).toBe(true);
    });
    await type("http://sonarr:8989");
    b.app.isAway = false;
    await press("Try again");
    await asked();
    await at("Sonarr");
  });

  it("in a list of the app's own is asked about as well", async () => {
    const b = bench({ steps: ["sites", "sonarr"] });
    b.app.needs = [["sites", "sonarr"]];
    ends.push(b.end);
    firstStart(host, b.options);
    await at("Sites");
    b.app.waits?.(1);
    await press("Go on");
    await asked();
    await press("Discard 1 change");
    await at("Sonarr");
    // Nothing is in the list, and Sonarr can still stand for it.
    expect(steps()[0]).toBe("todo Sites, skipped");
  });
});

describe("while a save or a reading decides", () => {
  const isHeld = (name: string): boolean =>
    page.getByRole("button", { name, exact: true }).element().getAttribute("aria-disabled") ===
    "true";
  const held = (all: () => unknown[] | undefined): Promise<void> =>
    until(() => {
      expect(all()).toHaveLength(1);
    });
  const give = (all: (() => void)[] | undefined): void => {
    for (const one of all ?? []) {
      one();
    }
  };

  it("nothing leaves the step, and it is read once", async () => {
    const b = start();
    await at("Sonarr");
    await press("Skip for now");
    await at("Radarr");
    b.app.heldSaves = [];
    b.app.held = [];
    await type("http://radarr:7878");
    await press("Save and go on");
    await held(() => b.app.heldSaves);
    expect(isHeld("Back")).toBe(true);
    give(b.app.heldSaves);
    await held(() => b.app.held);
    expect(isHeld("Back")).toBe(true);
    (page.getByRole("button", { name: "Back" }).element() as HTMLElement).click();
    const { reads } = b.app;
    give(b.app.held);
    await at("seadex-scout is ready");
    expect(b.app.reads).toBe(reads);
    expect(document.querySelector("dialog[open]")).toBeNull();
  });

  it("says that it loads once that takes a moment", async () => {
    const b = bench();
    b.app.held = [];
    ends.push(b.end);
    firstStart(host, b.options);
    await expect.element(page.getByRole("status")).toHaveTextContent("Loading…");
    give(b.app.held);
    await at("Sonarr");
    await expect.element(page.getByRole("status")).toHaveTextContent("");
  });

  it("what is typed is asked about, also at the last step", async () => {
    const b = bench({ steps: ["sonarr", "address"] });
    b.app.needs = [["sonarr", "address"]];
    ends.push(b.end);
    firstStart(host, b.options);
    await at("Sonarr");
    await type("http://sonarr:8989");
    await press("Save and go on");
    await at("Address of the app");
    b.app.held = [];
    await press("Skip for now");
    await held(() => b.app.held);
    await type("https://app.example.com");
    give(b.app.held);
    await until(() => {
      expect(document.querySelector("dialog[open]")?.textContent).toContain("Discard");
    });
    await press("Keep editing");
    await at("Address of the app");
  });

  it("of a save that got lost goes on as well, since it is stored", async () => {
    const b = start();
    await at("Sonarr");
    b.app.losesSave = true;
    await type("http://sonarr:8989");
    await press("Save and go on");
    await at("Radarr");
    expect(b.saved).toEqual(["sonarr"]);
  });
});

describe("another window", () => {
  it("that has set the other one of a group lets this one be skipped", async () => {
    const b = start();
    await at("Sonarr");
    await press("Skip for now");
    await at("Radarr");
    await type("half");
    expect(has("Skip for now")).toBe(false);
    b.saved.push("sonarr");
    dispatchEvent(new Event("focus"));
    await until(() => {
      expect(has("Skip for now")).toBe(true);
    });
    await expect.element(page.getByRole("textbox", { name: "Address" })).toHaveValue("half");
  });

  it("that has taken away what was there keeps the app shut", async () => {
    const b = start();
    await at("Sonarr");
    await type("http://sonarr:8989");
    await press("Save and go on");
    await at("Radarr");
    await press("Skip for now");
    await at("seadex-scout is ready");
    b.saved.length = 0;
    await press("Open seadex-scout");
    await at("Sonarr");
    expect(b.app.entered).toBe(0);
    await press("Skip for now");
    await at("Radarr");
    expect(steps()[0]).toBe("todo Sonarr, skipped");
  });

  it("counts by its newest answer, whatever order they come in", async () => {
    const b = start();
    await at("Sonarr");
    await press("Skip for now");
    await at("Radarr");
    const held: (() => void)[] = [];
    b.app.held = held;
    b.app.isStale = true;
    dispatchEvent(new Event("focus"));
    b.saved.push("sonarr");
    dispatchEvent(new Event("focus"));
    await until(() => {
      expect(held).toHaveLength(2);
    });
    held[1]?.();
    await until(() => {
      expect(has("Skip for now")).toBe(true);
    });
    held[0]?.();
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(has("Skip for now")).toBe(true);
  });

  it("that has taken away what was there ends the end", async () => {
    const b = start();
    await at("Sonarr");
    await type("http://sonarr:8989");
    await press("Save and go on");
    await at("Radarr");
    await press("Skip for now");
    await at("seadex-scout is ready");
    b.saved.length = 0;
    dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    await at("Sonarr");
  });
});

describe("when something fails", () => {
  it("opens a list again that could not be loaded", async () => {
    vi.spyOn(globalThis, "reportError").mockImplementation(() => undefined);
    const b = bench({ steps: ["sites"] });
    b.app.needs = [["sites"]];
    b.app.isListAway = true;
    ends.push(b.end);
    firstStart(host, b.options);
    await until(() => {
      expect(host.textContent).toContain("Sites could not be opened.");
    });
    expect(has("Go on")).toBe(false);
    b.app.isListAway = false;
    await press("Try again");
    await until(() => {
      expect(has("Add GitHub")).toBe(true);
    });
    expect(document.querySelector("dialog[open]")).toBeNull();
    vi.restoreAllMocks();
  });

  it("offers to try again when no answer comes in time", async () => {
    const late = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(late.signal);
    const b = bench();
    b.app.held = [];
    ends.push(b.end);
    firstStart(host, b.options);
    timeout.mockRestore();
    late.abort();
    await until(() => {
      expect(host.textContent).toContain("The app did not answer.");
    });
    b.app.held = undefined;
    await press("Try again");
    await at("Sonarr");
  });

  it("lets a person past a step that cannot be read", async () => {
    const b = bench();
    b.app.unread = ["sonarr"];
    ends.push(b.end);
    firstStart(host, b.options);
    await at("Sonarr");
    await press("Skip for now");
    await at("Radarr");
  });

  it("says what the server says, and keeps the focus on the button", async () => {
    const b = bench();
    b.app.readRefused = "Sign in again.";
    ends.push(b.end);
    firstStart(host, b.options);
    await until(() => {
      expect(host.textContent).toContain("Sign in again.");
    });
    await press("Try again");
    const again = page.getByRole("button", { name: "Try again" });
    await expect.element(again).toHaveFocus();
    b.app.readRefused = undefined;
    await press("Try again");
    await at("Sonarr");
    expect(document.activeElement).toBe(host.querySelector("h1"));
  });

  it("refuses a step that no section is named after, and leaves what is there alone", async () => {
    start();
    await at("Sonarr");
    await type("half");
    expect(() => {
      firstStart(host, bench({ steps: ["sonar"] }).options);
    }).toThrow('no section is named "sonar"');
    await expect.element(page.getByRole("textbox", { name: "Address" })).toHaveValue("half");
  });
});

describe("the end", () => {
  it("does not come while a needed list was emptied again", async () => {
    const b = bench({ steps: ["sites", "sonarr"] });
    b.app.needs = [["sites"]];
    ends.push(b.end);
    b.app.sites.push("github");
    firstStart(host, { ...b.options, account: { client: fake().client } });
    await until(() => {
      expect(host.querySelector("input[name=username]")).not.toBeNull();
    });
    await userEvent.fill(host.querySelector("input[name=username]")!, "ada@example.com");
    await userEvent.fill(host.querySelector("input[name=password]")!, "made-up sentinel phrase");
    await press("Create account");
    await at("Sites");
    await press("Go on");
    await at("Sonarr");
    b.app.sites.length = 0;
    await press("Skip for now");
    await at("Sites");
  });

  it("names what is missing when no step can set it", async () => {
    const b = bench({ steps: ["address"] });
    ends.push(b.end);
    firstStart(host, b.options);
    await until(() => {
      expect(host.textContent).toContain("It still lacks: Sonarr or Radarr.");
    });
    expect(has("Open seadex-scout")).toBe(false);
    b.saved.push("sonarr");
    await press("Try again");
    await at("seadex-scout is ready");
  });
});

describe("another day", () => {
  it("asks for nothing when the app has what it needs", async () => {
    const b = bench();
    b.saved.push("sonarr");
    ends.push(b.end);
    firstStart(host, b.options);
    await at("seadex-scout is ready");
  });

  it("tells somebody who may not change settings whom to ask, and makes no account", async () => {
    const made = fake();
    start({ may: false, account: { client: made.client } });
    expect(made.named("state")).toHaveLength(0);
    await until(() => {
      expect(host.textContent).toContain("The app is not set up yet. Ask its owner.");
    });
    expect(host.querySelector("button")).toBeNull();
  });
});

it("shows the count alone in a narrow panel, and every step to a screen reader", async () => {
  host.style.inlineSize = "20rem";
  start();
  await at("Sonarr");
  const compact = host.querySelector<HTMLElement>(".cp-steps-compact")!;
  expect(getComputedStyle(compact).display).toBe("block");
  expect(getComputedStyle(host.querySelector(".cp-steps")!).display).toBe("none");
  expect(compact.textContent).toBe("Step 1 of 2: Sonarr, current step; Radarr, to come");
});
