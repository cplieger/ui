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
    expect(host.querySelector("h1")?.textContent).toBe(heading);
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
    await expect.element(page.getByRole("region", { name: "Radarr" })).toBeVisible();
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
    expect(host.querySelector("h1")?.textContent).toBe("Radarr");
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

describe("another day", () => {
  it("asks for nothing when the app has what it needs", async () => {
    const b = bench();
    b.saved.push("sonarr");
    ends.push(b.end);
    firstStart(host, b.options);
    await at("seadex-scout is ready");
  });

  it("tells somebody who may not change settings whom to ask", async () => {
    start({ may: false });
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
