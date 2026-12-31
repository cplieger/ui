/** The tools as a person sees and presses them. */

import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { mountTools } from "./page.js";
import type { ToolsPageOptions } from "./page.js";
import { tools } from "./state.js";
import { bench, job, late, refused, tool } from "./test-helpers/server.js";

type Bench = ReturnType<typeof bench>;

let ends: AbortController[] = [];
afterEach(() => {
  for (const end of ends) {
    end.abort();
  }
  ends = [];
  document.body.replaceChildren();
});

function open(b: Bench, more: Partial<ToolsPageOptions> = {}): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  ends.push(b.end);
  mountTools(host, { tools: tools(b.options), signal: b.end.signal, ...more });
  return host;
}
const press = (name: string | RegExp): Promise<void> => page.getByRole("button", { name }).click();
const change = (b: Bench): string | undefined => b.asked.find((line) => !line.startsWith("GET "));

describe("the tools", () => {
  it("stand in their groups with what is wrong, and other programs apart", async () => {
    const b = bench([
      tool("gopls", { essential: true, lsp: true, installed_version: "0.21" }),
      tool("jq", { installed: false, last_error: "no room" }),
    ]);
    b.state.inventory.apt_packages = [{ name: "curl", version: "8" }];
    open(b);
    await expect.element(page.getByText("testapp needs these")).toBeVisible();
    await expect.element(page.getByText("Added by you")).toBeVisible();
    await expect.element(page.getByText("no room")).toBeVisible();
    await expect.element(page.getByText("Failed")).toBeVisible();
    await expect.element(page.getByText("curl")).not.toBeVisible();
    await page.getByText("Other programs (1)").click();
    await expect.element(page.getByText("curl")).toBeVisible();
  });

  it("say their version, and the ones that are out or wait", async () => {
    open(bench([tool("jq", { installed_version: "1.7", latest: "1.8", waiting_version: "1.9" })]));
    await expect.element(page.getByText("1.7, 1.8 is out, 1.9 waits")).toBeVisible();
  });

  it("are installed by the button in the row", async () => {
    const b = bench([tool("jq", { installed: false })]);
    open(b);
    await press("Install jq");
    await expect.poll(() => change(b)).toBe("POST /jq/install");
  });

  it("go back to in use when a person says no to the question", async () => {
    const b = bench([tool("node", { dependents: ["eslint"] })]);
    b.state.yes = false;
    open(b);
    const use = page.getByRole("switch", { name: /node/ });
    await use.click();
    await expect.poll(() => b.questions).toHaveLength(1);
    await expect.element(use).toBeChecked();
    expect(change(b)).toBeUndefined();
    expect(document.body.textContent).not.toMatch(/refused|not saved/i);
  });

  it("are switched off when the server takes it", async () => {
    const b = bench([tool("jq")]);
    b.next("PATCH /jq", () => {
      b.state.inventory.tools = [tool("jq", { disabled: true, installed: false })];
      return { status: 202, body: { job: null } };
    });
    open(b);
    await page.getByRole("switch", { name: /jq/ }).click();
    await expect.poll(() => b.bodies).toEqual([{ disabled: true }]);
    await expect.element(page.getByRole("switch", { name: /jq/ })).not.toBeChecked();
  });

  it("have their seldom switches in what unfolds", async () => {
    const b = bench([tool("prettier")]);
    b.next("PATCH /prettier", () => {
      b.state.inventory.tools = [tool("prettier", { allow_scripts: true })];
      return { status: 202, body: { job: null } };
    });
    const host = open(b);
    await expect.element(page.getByText("prettier")).toBeVisible();
    host.querySelector<HTMLElement>("[aria-expanded]")?.click();
    const scripts = page.getByRole("switch", { name: "Run install scripts" });
    await scripts.click();
    await expect.poll(() => b.bodies).toEqual([{ allow_scripts: true }]);
    await expect.element(scripts).toBeChecked();
  });

  it("have other switches in an open row once they are installed", async () => {
    const b = bench([tool("prettier", { installing: true, installed: false })]);
    const host = open(b);
    await expect.element(page.getByText("prettier")).toBeVisible();
    host.querySelector<HTMLElement>("[aria-expanded]")?.click();
    await expect.element(page.getByText("Source: npm:prettier")).toBeVisible();
    expect(page.getByRole("switch", { name: "Run install scripts" }).query()).toBeNull();
    b.state.inventory.tools = [tool("prettier")];
    b.news({ kind: "connected" });
    await expect.element(page.getByRole("switch", { name: "Run install scripts" })).toBeVisible();
  });

  it("say why they could not be read, and try again", async () => {
    const b = bench([tool("jq")]);
    b.next("GET ", () => refused(503, "tools_unavailable"));
    open(b);
    await expect.element(page.getByText(/^Tools are off/).first()).toBeVisible();
    await press(/try again/i);
    await expect.element(page.getByText("jq")).toBeVisible();
  });
});

describe("the page as a section of the settings", () => {
  it("says how many changes wait, and lets a link inside go", async () => {
    const onChange = vi.fn();
    const within = vi.fn(() => true);
    const host = open(bench(), { onChange, within });
    const days = page.getByRole("textbox", { name: "A new version waits" });
    await expect.element(days).toBeVisible();
    await days.fill("9");
    await expect.poll(() => onChange.mock.lastCall).toEqual([1]);
    const link = document.createElement("a");
    link.href = "/settings/mail";
    link.addEventListener("click", (event) => {
      event.preventDefault();
    });
    host.after(link);
    link.click();
    expect(within).toHaveBeenCalled();
    expect(document.querySelector("dialog[open]")).toBeNull();
  });
});

describe("a job that runs", () => {
  it("shows its lines, the last ones in view, and is stopped", async () => {
    const b = bench();
    open(b);
    b.state.jobs = { active: job("1", "running"), waiting: [], recent: [] };
    b.news({ kind: "job", job: job("1", "queued") });
    b.news({ kind: "job", job: job("1", "running") });
    b.news({
      kind: "output",
      id: "1",
      lines: Array.from({ length: 20 }, (_, i) => `line ${String(i)}.`),
    });
    await expect.element(page.getByText("Installing jq")).toBeVisible();
    await expect.element(page.getByText(/line 19\./)).toBeVisible();
    const box = document.querySelector("pre") as HTMLElement;
    expect(box.textContent.split("\n")).toHaveLength(20);
    expect(box.scrollHeight - box.scrollTop - box.clientHeight).toBeLessThan(2);
    await press("Cancel");
    await expect.poll(() => change(b)).toBe("POST /jobs/1/cancel");
  });

  it("of an update turns its button into the one that stops it, with the focus on it", async () => {
    const b = bench();
    open(b);
    const running = job("1", "running", { kind: "update", names: [] });
    b.next("POST /update", () => {
      b.state.jobs = { active: running, waiting: [], recent: [] };
      return { status: 202, body: { job: running } };
    });
    await press("Update all");
    const stop = page.getByRole("button", { name: "Cancel the update" });
    await expect.element(stop).toBeVisible();
    await expect.element(stop).toHaveFocus();
  });
});

describe("a tool that is not there yet", () => {
  it("is found, installed, and the search closed", async () => {
    const b = bench();
    b.state.found.results = [{ name: "ripgrep", source: "aqua:x", description: "Search files" }];
    open(b);
    await press("Add a tool");
    await expect.element(page.getByRole("dialog", { name: "Add a tool" })).toBeVisible();
    await userEvent.type(page.getByRole("searchbox"), "rip");
    const confirms = new KeyboardEvent("keydown", {
      key: "Enter",
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    document.querySelector("dialog[open] input[type=search]")?.dispatchEvent(confirms);
    expect(confirms.defaultPrevented).toBe(false);
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => b.asked).toContain("GET /search?q=rip");
    await press("Install ripgrep");
    await expect.poll(() => b.bodies).toEqual([{ name: "ripgrep" }]);
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows what cannot be installed after a press, with the reason and no Install", async () => {
    const b = bench();
    open(b);
    await press("Add a tool");
    b.state.found.results = [
      { name: "brew", source: "aqua:x", unavailable: true, reason: "There is no build for ARM." },
    ];
    await page.getByRole("switch", { name: "Also show what cannot be installed" }).click();
    await expect.poll(() => b.asked).toContain("GET /search?q=&unavailable=true");
    await expect.element(page.getByText("There is no build for ARM.")).toBeVisible();
    expect(page.getByRole("button", { name: "Install brew" }).query()).toBeNull();
    await press("Close");
    await press("Add a tool");
    // Each search begins with what can be installed.
    await expect
      .element(page.getByRole("switch", { name: "Also show what cannot be installed" }))
      .not.toBeChecked();
  });

  it("keeps the search open when the server refuses it", async () => {
    const b = bench();
    b.state.found.results = [{ name: "ripgrep", source: "aqua:x" }];
    b.next("POST ", () => refused(503, "tool_queue_full"));
    open(b);
    await press("Add a tool");
    await press("Install ripgrep");
    await expect.poll(() => b.notes).toHaveLength(1);
    await expect.element(page.getByRole("dialog", { name: "Add a tool" })).toBeVisible();
  });

  it("does not close a new search when the install of an old one is taken", async () => {
    const b = bench();
    b.state.found.results = [{ name: "ripgrep", source: "aqua:x" }];
    const slow = late();
    b.next("POST ", slow.answer);
    open(b);
    await press("Add a tool");
    await press("Install ripgrep");
    await press("Close");
    await press("Add a tool");
    await userEvent.type(page.getByRole("searchbox"), "bio");
    slow.give({ status: 202, body: { job: null } });
    await expect.poll(() => b.asked.filter((line) => line === "GET ").length).toBeGreaterThan(1);
    await expect.element(page.getByRole("searchbox")).toHaveValue("bio");
  });

  it("is searched for anew each time", async () => {
    const b = bench();
    open(b);
    await press("Add a tool");
    await userEvent.type(page.getByRole("searchbox"), "zzz");
    await expect.element(page.getByText(/^No tool matches/)).toBeVisible();
    await press("Close");
    await press("Add a tool");
    await expect.element(page.getByRole("searchbox")).toHaveValue("");
    await expect.element(page.getByText(/^Everything recommended is installed/)).toBeVisible();
  });
});

describe("the page", () => {
  it("saves the days a new version waits", async () => {
    const b = bench();
    open(b);
    const days = page.getByRole("textbox", { name: "A new version waits" });
    await days.fill("3");
    await press("Save");
    await expect.poll(() => b.state.days).toBe(3);
  });

  it("shows the language servers alone until a person wants all, and keeps what was typed", async () => {
    const b = bench([tool("gopls", { lsp: true }), tool("jq")]);
    open(b, { servers: true });
    await expect.element(page.getByText("gopls")).toBeVisible();
    expect(page.getByText("jq").query()).toBeNull();
    const days = page.getByRole("textbox", { name: "A new version waits" });
    await days.fill("7");
    await press("Show all tools");
    await expect.element(page.getByText("jq")).toBeVisible();
    await expect.element(days).toHaveValue("7");
  });

  it("does nothing any more once it has ended, while the tools go on", async () => {
    const b = bench([tool("jq", { installed: false })]);
    const end = new AbortController();
    open(b, { signal: end.signal });
    const install = page.getByRole("button", { name: "Install jq" });
    await expect.element(install).toBeVisible();
    end.abort();
    await install.click();
    await new Promise((settled) => setTimeout(settled, 50));
    expect(change(b)).toBeUndefined();
  });

  it("opens the list as a file where the app can", async () => {
    const openList = vi.fn();
    open(bench(), { openList });
    await press("Open the list as a file");
    expect(openList).toHaveBeenCalledOnce();
  });
});
