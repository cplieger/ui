import { ASYNC_TIMING } from "@cplieger/reactive/dom";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { page, userEvent } from "vitest/browser";

import { relative } from "../../core/format/format.js";
import { installAnnouncer } from "../../feedback/announce/announce.js";
import { createIcons } from "../../foundations/icons/icons.js";
import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import {
  createHeaderStatus,
  type HeaderStatus,
  type StatusCondition,
  type StatusModel,
  type StatusStart,
  type StatusWork,
} from "./header-status.js";
import { frame } from "../../core/test-helpers/frame.js";

let life = new AbortController();
let sheet: HTMLLinkElement;

beforeAll(async () => {
  document.documentElement.classList.add("cp");
  sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../../../css/system.css", import.meta.url).href;
  const loaded = new Promise((resolve, reject) => {
    sheet.addEventListener("load", resolve, { once: true });
    sheet.addEventListener("error", reject, { once: true });
  });
  document.head.append(sheet);
  await loaded;
});

afterAll(() => {
  sheet.remove();
  document.documentElement.classList.remove("cp");
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  installAnnouncer({ signal: life.signal });
});

afterEach(async () => {
  vi.useRealTimers();
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
  await page.viewport(1280, 720);
});

function mount(
  options?: Parameters<typeof createHeaderStatus>[1],
  { withBanner = true } = {},
  doc: Document = document,
): {
  button: HTMLButtonElement;
  panel: HTMLElement;
  banner: HTMLElement;
  status: HeaderStatus;
} {
  const header = doc.createElement("header");
  header.className = "cp-header";
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "cp-header-status";
  button.dataset["state"] = "ok";
  button.innerHTML = "<span>All good</span>";
  const panel = doc.createElement("div");
  panel.className = "cp-popover cp-status-panel";
  panel.dataset["variant"] = "panel";
  panel.popover = "auto";
  header.append(button, panel);
  const banner = doc.createElement("div");
  banner.className = "cp-stack";
  doc.body.append(header, banner);
  const parts = withBanner ? { button, panel, banner } : { button, panel };
  return { button, panel, banner, status: createHeaderStatus(parts, options) };
}

const words = (b: HTMLButtonElement) =>
  b.querySelector(":scope > span:not([data-part])")?.textContent;
const detail = (b: HTMLButtonElement) => b.querySelector('[data-part="detail"]')?.textContent;
const said = () => {
  vi.advanceTimersByTime(100);
  return document.querySelector('[aria-live="polite"]')?.textContent ?? "";
};

const problem = (id: string, extra: Partial<StatusCondition> = {}): StatusCondition => ({
  id,
  level: "problem",
  title: `${id} failed`,
  ...extra,
});
const warning = (id: string, extra: Partial<StatusCondition> = {}): StatusCondition => ({
  id,
  level: "warning",
  title: `${id} slow`,
  ...extra,
});
const job = (id: string, extra: Partial<StatusWork> = {}): StatusWork => ({
  id,
  title: id,
  ...extra,
});
const model = (m: Partial<StatusModel>): StatusModel => ({ conditions: [], work: [], ...m });

const UNIT_MS = { minute: 60_000, hour: 3_600_000 } as const;

/** A time's words as relative-time writes them by default: format's `relative`. */
const ago = (n: number, unit: keyof typeof UNIT_MS, locale?: string): string =>
  relative(-n * UNIT_MS[unit], { now: 0, ...(locale === undefined ? {} : { locale }) });

describe("the pill's words", () => {
  const rows: [string, Partial<StatusModel>, string, string, string | undefined][] = [
    ["nothing", {}, "ok", "All good", undefined],
    [
      "one item of work",
      { work: [job("Full check", { value: 3, max: 8 })] },
      "working",
      "Full check 3/8",
      undefined,
    ],
    [
      "one item with no amount",
      { work: [job("Scanning Sonarr")] },
      "working",
      "Scanning Sonarr",
      undefined,
    ],
    ["several items", { work: [job("a"), job("b"), job("c")] }, "working", "Working: 3", undefined],
    [
      "the newest few of more",
      { work: [job("a")], workTotal: 100 },
      "working",
      "Working: 100",
      undefined,
    ],
    ["queued only", { work: [job("a", { queued: true })] }, "ok", "All good", undefined],
    [
      "warnings only",
      { conditions: [warning("w1"), warning("w2")] },
      "warning",
      "2 warnings",
      undefined,
    ],
    [
      "a warning while work runs",
      { conditions: [warning("w1")], work: [job("a"), job("b")] },
      "warning",
      "1 warning",
      "Working: 2",
    ],
    [
      "problems over warnings",
      { conditions: [warning("w1"), problem("p1")] },
      "problem",
      "1 problem",
      undefined,
    ],
    [
      "problems while work runs",
      {
        conditions: [problem("p1"), problem("p2")],
        work: [job("Full check", { value: 1, max: 2 })],
      },
      "problem",
      "2 problems",
      "Full check 1/2",
    ],
    [
      "an urgent condition",
      { conditions: [problem("p1", { urgent: true, title: "Store full" })], work: [job("a")] },
      "problem",
      "Store full",
      "a",
    ],
    [
      "an urgent among problems",
      { conditions: [problem("p1"), problem("p2", { urgent: true, title: "Store full" })] },
      "problem",
      "Store full",
      "2 problems",
    ],
    [
      "an urgent warning",
      {
        conditions: [warning("w1", { urgent: true, title: "Sign-in turns off at restart" })],
        work: [job("a")],
      },
      "warning",
      "Sign-in turns off at restart",
      "a",
    ],
    [
      "an urgent warning among warnings",
      { conditions: [warning("w1"), warning("w2", { urgent: true, title: "Sign-in turns off" })] },
      "warning",
      "Sign-in turns off",
      "2 warnings",
    ],
    [
      "an urgent warning beside a problem",
      { conditions: [problem("p1"), warning("w1", { urgent: true, title: "Sign-in turns off" })] },
      "problem",
      "1 problem",
      undefined,
    ],
  ];
  for (const [name, m, state, main, more] of rows) {
    it(`reads ${name}`, () => {
      const { button, status } = mount();
      status.update(model(m));
      expect(button.dataset["state"]).toBe(state);
      expect(words(button)).toBe(main);
      expect(detail(button)).toBe(more);
    });
  }

  it("names the longest-standing urgent condition", () => {
    const { button, status } = mount();
    status.update(
      model({
        conditions: [
          problem("a", { urgent: true, title: "Exposed", since: 2000 }),
          problem("b", { urgent: true, title: "Sign-in is off", since: 1000 }),
        ],
      }),
    );
    expect(words(button)).toBe("Sign-in is off");
  });

  it("takes the app's words and formats counts in its locale", () => {
    const { button, status } = mount({
      locale: "en-US",
      words: { problems: (n) => `${String(n)} Probleme` },
    });
    status.update(model({ work: [job("a")], workTotal: 1200 }));
    expect(words(button)).toBe("Working: 1,200");
    status.update(model({ conditions: [problem("a"), problem("b")] }));
    expect(words(button)).toBe("2 Probleme");
  });

  it("writes the words into a pill that had none and drops a detail that went", () => {
    const { button, status } = mount();
    button.replaceChildren();
    status.update(model({ conditions: [warning("w")], work: [job("a")] }));
    expect([...button.children].map((c) => c.textContent)).toEqual(["1 warning", "a"]);
    status.update(model({ conditions: [warning("w")] }));
    expect([...button.children].map((c) => c.textContent)).toEqual(["1 warning"]);
  });
});

describe("the stream", () => {
  it("reads Reconnecting… for ten seconds, then turns offline and says so once", () => {
    const { button, status } = mount();
    status.update(model({ conditions: [warning("w")] }));
    status.connection("lost");
    expect(button.dataset["state"]).toBe("warning");
    expect(words(button)).toBe("1 warning");
    expect(detail(button)).toBe("Reconnecting…");
    vi.advanceTimersByTime(9_900);
    expect(button.dataset["state"]).toBe("warning");
    status.connection("lost");
    vi.advanceTimersByTime(100);
    expect(button.dataset["state"]).toBe("offline");
    expect(words(button)).toBe("Offline");
    expect(detail(button)).toBeUndefined();
    expect(said()).toBe("Offline");
    status.update(model({ conditions: [problem("p")] }));
    expect(button.dataset["state"]).toBe("offline");
  });

  it("heads the panel with Reconnecting… until offline, so a compact pill keeps it in sight", () => {
    const { panel, status } = mount();
    status.update(model({ conditions: [warning("w")] }));
    status.connection("lost");
    expect(heading(panel)).toBe("1 warning · Reconnecting…");
    status.update(
      model({ conditions: [problem("p")], work: [job("Full check", { value: 3, max: 8 })] }),
    );
    expect(heading(panel)).toBe("1 problem · Reconnecting…");
    vi.advanceTimersByTime(10_000);
    expect(heading(panel)).toMatch(/^Offline since /);
    status.connection("live");
    expect(heading(panel)).toBe("1 problem · Full check 3/8");
  });

  it("goes back at once when the stream returns, and in time never turns offline", () => {
    const { button, status } = mount({ offlineAfter: 500 });
    status.update(model({ work: [job("a")] }));
    status.connection("lost");
    vi.advanceTimersByTime(400);
    status.connection("live");
    vi.advanceTimersByTime(1000);
    expect(button.dataset["state"]).toBe("working");
    expect(detail(button)).toBeUndefined();
    status.connection("lost");
    vi.advanceTimersByTime(500);
    expect(button.dataset["state"]).toBe("offline");
    status.connection("live");
    expect(button.dataset["state"]).toBe("working");
    expect(words(button)).toBe("a");
  });

  it("refuses an offline delay that is not a count of ms", () => {
    expect(() => mount({ offlineAfter: -1 })).toThrow(RangeError);
    expect(() => mount({ offlineAfter: Number.NaN })).toThrow(RangeError);
    expect(() => mount({ offlineAfter: 2 ** 31 })).toThrow(RangeError);
    expect(() => mount({ offlineAfter: 2 ** 31 - 1 })).not.toThrow();
  });

  it("stops on destroy", () => {
    const { button, status } = mount();
    status.update(model({ work: [job("a")] }));
    status.connection("lost");
    status.destroy();
    vi.advanceTimersByTime(20_000);
    status.update(model({}));
    status.connection("live");
    expect(button.dataset["state"]).toBe("working");
    expect(detail(button)).toBe("Reconnecting…");
  });
});

describe("while nobody has said how the app is", () => {
  const unsaid = (more: Partial<StatusModel> = {}) => model({ unsaid: "Looking…", ...more });

  it("shows those words and not that all is good, and says nothing aloud", () => {
    const { button, panel, status } = mount();
    status.update(unsaid());
    expect(button.dataset["state"]).toBe("unsaid");
    expect(words(button)).toBe("Looking…");
    expect(heading(panel)).toBe("Looking…");
    expect(getComputedStyle(button, "::before").backgroundColor).toBe("rgba(0, 0, 0, 0)");
    status.update(model({ conditions: [problem("p")] }));
    expect(words(button)).toBe("1 problem");
    expect(said()).toBe("");
    status.update(unsaid());
    status.update(model({ conditions: [problem("p")] }));
    expect(said()).toBe("");
    status.update(model({ conditions: [problem("p"), problem("q")] }));
    expect(said()).toBe("2 problems: q failed");
    status.update(unsaid());
    status.update(model({}));
    expect(said()).toBe("All good");
  });

  it("reads Reconnecting… alone, and Offline after that", () => {
    const { button, status } = mount();
    status.update(unsaid());
    status.connection("lost");
    expect(words(button)).toBe("Reconnecting…");
    expect(detail(button)).toBeUndefined();
    vi.advanceTimersByTime(10_000);
    expect(words(button)).toBe("Offline");
    status.connection("live");
    expect(words(button)).toBe("Looking…");
  });

  it("offers Retry, whose answer is said in the panel", () => {
    const { panel, status } = mount();
    const reconnect = vi.fn();
    status.update(unsaid());
    expect(panel.querySelector("[data-cp-retry]")).toBeNull();
    status.update(unsaid({ reconnect }));
    panel.querySelector<HTMLElement>("[data-cp-retry]")?.click();
    expect(reconnect).toHaveBeenCalledOnce();
    status.connection("lost");
    vi.advanceTimersByTime(10_000);
    status.connection("live");
    expect(panelSaid(panel)).toBe("");
    status.update(model({ reconnect }));
    expect(panelSaid(panel)).toBe("All good");
    expect(panel.querySelector("[data-cp-retry]")).toBeNull();
  });
});

describe("what it says", () => {
  it("says nothing at the first update", () => {
    const { status } = mount();
    status.update(model({ conditions: [problem("p")] }));
    expect(said()).toBe("");
  });

  it("says the pill turning worse, with the condition that did it", () => {
    const { status } = mount();
    status.update(model({}));
    status.update(model({ conditions: [warning("Indexer")] }));
    expect(said()).toBe("1 warning: Indexer slow");
    status.update(
      model({
        conditions: [
          warning("Indexer"),
          problem("Sonarr", { title: "Sonarr rejected the API key" }),
        ],
      }),
    );
    expect(said()).toBe("1 problem: Sonarr rejected the API key");
  });

  it("says a rising problem count and an urgent condition by name", () => {
    const { status } = mount();
    status.update(model({ conditions: [problem("a")] }));
    status.update(model({ conditions: [problem("a"), problem("b")] }));
    expect(said()).toBe("2 problems: b failed");
    status.update(
      model({ conditions: [problem("b"), problem("c", { urgent: true, title: "Store full" })] }),
    );
    expect(said()).toBe("Store full");
  });

  it("never says work starting, moving or ending, nor a warning count rising", () => {
    const { status } = mount();
    status.update(model({}));
    status.update(model({ work: [job("a", { value: 1, max: 8 })] }));
    status.update(model({ work: [job("a", { value: 2, max: 8 }), job("b")] }));
    status.update(model({}));
    expect(said()).toBe("");
    status.update(model({ conditions: [warning("w1")] }));
    expect(said()).toBe("1 warning: w1 slow");
    status.update(model({ conditions: [warning("w1"), warning("w2")] }));
    expect(said()).toBe("1 warning: w1 slow");
  });

  it("says the return to All good after trouble, and not before", () => {
    const { status } = mount();
    status.update(model({ conditions: [problem("p")] }));
    status.update(model({ work: [job("a")] }));
    expect(said()).toBe("");
    status.update(model({ conditions: [problem("p")] }));
    expect(said()).toBe("1 problem: p failed");
    status.update(model({ work: [job("a")] }));
    status.update(model({}));
    expect(said()).toBe("All good");
  });

  it("says All good when the stream returns to nothing wrong", () => {
    const { status } = mount({ offlineAfter: 0 });
    status.update(model({}));
    status.connection("lost");
    vi.advanceTimersByTime(0);
    expect(said()).toBe("Offline");
    status.connection("live");
    expect(said()).toBe("All good");
  });
});

describe("at compact width", () => {
  it("shows the glyph alone and keeps the words as the button's name", async () => {
    const { button, status } = mount();
    status.update(model({ conditions: [problem("p")], work: [job("a")] }));
    await page.viewport(390, 800);
    const main = button.querySelector(":scope > span:not([data-part])") as HTMLElement;
    expect(main.getBoundingClientRect().width).toBeLessThanOrEqual(1);
    expect(getComputedStyle(button.querySelector('[data-part="detail"]') as Element).display).toBe(
      "none",
    );
    expect(button.getBoundingClientRect().width).toBeGreaterThanOrEqual(24);
    await expect
      .element(page.getByRole("button", { name: "1 problem", exact: true }))
      .toBeInTheDocument();
  });

  it("shows by its glyph that the stream is lost, and has it in its name", async () => {
    const { button, status } = mount();
    status.update(model({}));
    await page.viewport(390, 800);
    const glyph = (): string => getComputedStyle(button, "::before").maskImage;
    expect(glyph()).toBe("none");
    status.connection("lost");
    const lost = glyph();
    await expect
      .element(page.getByRole("button", { name: /All good.*Reconnecting…/u }))
      .toBeInTheDocument();
    vi.advanceTimersByTime(10_000);
    expect(button.dataset["state"]).toBe("offline");
    expect(glyph()).toBe(lost);
    status.connection("live");
    expect(glyph()).toBe("none");
  });
});

/** The panel's parts in order, leaving out its live region. */
const sections = (panel: HTMLElement) =>
  [...panel.children]
    .filter((c) => !c.hasAttribute("aria-live"))
    .map((c) =>
      c instanceof HTMLElement && c.dataset["cpStatus"] !== undefined
        ? c.dataset["cpStatus"]
        : c.tagName.toLowerCase(),
    );
/** What the panel's own polite region says, once its pause has passed. */
const panelSaid = (panel: HTMLElement) => {
  vi.advanceTimersByTime(100);
  return panel.querySelector('[aria-live="polite"]')?.textContent ?? "";
};
const rows = (panel: HTMLElement, name: string) => [
  ...panel.querySelectorAll<HTMLElement>(
    `[data-cp-status="${name}"] li[data-cp-key] > .cp-list-row`,
  ),
];
const heading = (panel: HTMLElement) => panel.querySelector("h2")?.textContent;
const stopButton = (panel: HTMLElement, id: string) =>
  panel.querySelector<HTMLButtonElement>(`[data-cp-stop="${id}"]`) as HTMLButtonElement;

const accept = (): Promise<void> => Promise.resolve();
const begin = (id: string, extra: Partial<StatusStart> = {}): StatusStart => ({
  id,
  label: id,
  run: () => Promise.resolve(),
  ...extra,
});
const startButton = (panel: HTMLElement, id: string) =>
  panel.querySelector<HTMLButtonElement>(`[data-cp-start="${id}"]`) as HTMLButtonElement;
const startLine = (panel: HTMLElement, id: string) =>
  startButton(panel, id).nextElementSibling as HTMLElement;

const full = (): StatusModel =>
  model({
    starts: [begin("Quick check"), begin("Full check")],
    conditions: [warning("w"), problem("p", { href: "/fix/p" })],
    work: [job("a", { stop: { run: () => Promise.resolve() } })],
    notices: [{ id: "n", title: "Backup restored" }],
    recent: [{ id: "r", words: "Check finished", at: Date.now() - 60_000 }],
    history: { href: "/activity", label: "Open activity" },
  });

describe("the panel's sections", () => {
  it("adds no second banner and no second contentinfo to the page whose header it lies in", () => {
    const { panel, status } = mount();
    status.update(full());
    expect(
      [...panel.querySelectorAll(":scope > :is(header, footer)")].map((el) =>
        el.getAttribute("role"),
      ),
    ).toEqual(["none", "none"]);
  });

  it("writes the heading, then starts, conditions, running, notices, recent and the foot", () => {
    const { panel, status } = mount();
    status.update(full());
    expect(sections(panel)).toEqual([
      "header",
      "starts",
      "conditions",
      "work",
      "notices",
      "recent",
      "footer",
    ]);
    expect(
      [...panel.querySelectorAll('[data-cp-status="starts"] > ul.cp-cluster > li > button')].map(
        (b) => b.textContent,
      ),
    ).toEqual(["Quick check", "Full check"]);
    expect(panel.querySelector("footer > a")?.getAttribute("href")).toBe("/activity");
    expect(panel.getAttribute("aria-labelledby")).toBe(panel.querySelector("h2")?.id);
    for (const list of panel.querySelectorAll("section > .cp-list")) {
      expect(list.getAttribute("data-surface")).toBe("plain");
      expect(document.getElementById(list.getAttribute("aria-labelledby") ?? "")).toBe(
        list.previousElementSibling,
      );
    }
  });

  it("gives each section's markerless list the list role WebKit would drop", () => {
    const { panel, status } = mount();
    status.update(full());
    const lists = [...panel.querySelectorAll("section > .cp-list, section > .cp-cluster")];
    expect(lists.length).toBeGreaterThan(1);
    for (const list of lists) {
      expect(list.getAttribute("role")).toBe("list");
    }
  });

  it("gives the foot's history link the hit size under a mouse", () => {
    const { panel, status } = mount();
    status.update(full());
    panel.showPopover();
    const link = panel.querySelector("footer > a") as HTMLElement;
    // offsetHeight, since the panel's entry scales its box.
    expect(link.offsetHeight).toBeGreaterThanOrEqual(24);
  });

  it("draws a one-line row a menu item tall under a mouse", () => {
    const { panel, status } = mount();
    status.update(
      model({
        conditions: [
          problem("full", { since: Date.now() - 60_000 }),
          warning("slow", { reasons: ["Sonarr took 9 s"] }),
        ],
        recent: [{ id: "r", words: "Check finished", at: Date.now() - 60_000 }],
      }),
    );
    panel.showPopover();
    const menu = document.createElement("div");
    menu.className = "cp-menu";
    menu.innerHTML = '<button class="cp-list-row" type="button" role="menuitem">Rename</button>';
    document.body.append(menu);
    const option = menu.firstElementChild as HTMLElement;
    const one = [
      ...panel.querySelectorAll<HTMLElement>(
        '[data-cp-status="conditions"] li:first-child .cp-list-row, [data-cp-status="recent"] .cp-list-row',
      ),
    ];
    expect(one).toHaveLength(2);
    const two = panel.querySelector(
      '[data-cp-status="conditions"] li:last-child .cp-list-row',
    ) as HTMLElement;
    expect(two.textContent).toContain("Sonarr took 9 s");
    const inset = () => Number.parseFloat(getComputedStyle(two).paddingBlockStart);
    // offsetHeight, since the panel's entry scales its box.
    for (const r of one) {
      expect(r.offsetHeight, r.textContent ?? "").toBe(option.offsetHeight);
    }
    expect(inset()).toBeGreaterThan(0);
    expect(option.offsetHeight).toBeLessThan(44);
  });

  it("leaves out every empty section", () => {
    const { panel, status } = mount();
    status.update(full());
    status.update(model({ starts: [], work: [job("a")] }));
    expect(sections(panel)).toEqual(["header", "work"]);
    status.update(model({}));
    expect(sections(panel)).toEqual(["header"]);
  });

  it("heads the panel with the pill's words in full", () => {
    const { panel, status } = mount();
    status.update(model({ conditions: [problem("a"), problem("b")], work: [job("x"), job("y")] }));
    expect(heading(panel)).toBe("2 problems · Working: 2");
    status.update(model({}));
    expect(heading(panel)).toBe("All good");
  });

  it("orders problems before warnings, urgent first in each, the longest-standing first", () => {
    const { panel, status } = mount();
    status.update(
      model({
        conditions: [
          warning("w", { since: 1 }),
          problem("p2", { since: 3000 }),
          problem("p1", { since: 2000 }),
          warning("u", { urgent: true, title: "Sign-in turns off", since: 5000 }),
          problem("x", { urgent: true, title: "Store full", since: 9000 }),
        ],
      }),
    );
    const list = rows(panel, "conditions");
    expect(list.map((r) => r.closest("li")?.dataset["cpKey"])).toEqual(["x", "p1", "p2", "u", "w"]);
    expect(list[3]?.querySelector('[data-cp-icon="triangle-alert"]')).not.toBeNull();
  });

  it("writes a condition's reasons as lines and links the whole row to its fix", async () => {
    const { panel, status } = mount();
    status.update(
      model({
        conditions: [
          problem("p", {
            title: "Restart pending",
            reasons: ["Port changed", "Base URL changed"],
            since: Date.now() - 3_600_000,
            href: "/settings#restart",
          }),
          warning("w", { title: "Indexer slow" }),
        ],
      }),
    );
    panel.showPopover();
    const [linked, fact] = rows(panel, "conditions") as [HTMLElement, HTMLElement];
    expect(linked.tagName).toBe("A");
    expect(linked.getAttribute("href")).toBe("/settings#restart");
    expect(linked.querySelector('[data-cp-icon="chevron-right"]')).not.toBeNull();
    expect(
      [...linked.querySelectorAll(".cp-cell-stack > small")].map((s) => s.textContent),
    ).toEqual(["Port changed", "Base URL changed"]);
    expect(
      linked.querySelector("[data-part='end'] time")?.textContent?.startsWith(ago(1, "hour")),
    ).toBe(true);
    await expect
      .element(page.getByRole("link", { name: /^Problem Restart pending.*Details and fix$/ }))
      .toBeInTheDocument();
    expect(fact.tagName).toBe("DIV");
    expect(fact.querySelector('[data-cp-icon="chevron-right"]')).toBeNull();
    expect(fact.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("Warning");
  });

  it("closes on a problem's link, so the component's status heading it lands on takes focus", async () => {
    const { panel, status } = mount();
    const block = document.createElement("h3");
    block.id = "cs-sonarr";
    block.tabIndex = -1;
    block.textContent = "Sonarr";
    document.body.append(block);
    status.update(model({ conditions: [problem("p", { href: "#cs-sonarr" })] }));
    panel.showPopover();
    const [link] = rows(panel, "conditions") as [HTMLAnchorElement];
    try {
      link.click();
      expect(panel.matches(":popover-open")).toBe(false);
      await expect.poll(() => document.activeElement).toBe(block);
    } finally {
      history.replaceState(null, "", location.pathname + location.search);
    }
  });

  it("stays open on a link pressed to open elsewhere", () => {
    const { panel, status } = mount();
    status.update(model({ conditions: [problem("p", { href: "#cs-sonarr" })] }));
    panel.showPopover();
    const [link] = rows(panel, "conditions") as [HTMLAnchorElement];
    const away = new AbortController();
    document.addEventListener("click", (e) => e.preventDefault(), { signal: away.signal });
    for (const key of ["ctrlKey", "metaKey", "shiftKey", "altKey"] as const) {
      link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, [key]: true }));
      expect(panel.matches(":popover-open"), key).toBe(true);
    }
    link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 1 }));
    expect(panel.matches(":popover-open")).toBe(true);
    away.abort();
  });

  it("returns focus to its button at Escape from inside the panel a press opened", async () => {
    vi.useRealTimers();
    const { button, panel, status } = mount();
    panel.id = "status-panel";
    button.setAttribute("popovertarget", panel.id);
    status.update(full());
    const search = document.createElement("input");
    search.type = "search";
    search.setAttribute("aria-label", "Search");
    document.body.append(search);
    search.focus();
    // A click that focuses no button, as WebKit's mouse press does.
    button.click();
    await expect.poll(() => document.activeElement?.tagName).toBe("H2");
    await userEvent.keyboard("{Escape}");
    expect(panel.matches(":popover-open")).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it("writes notices with the info glyph, and five recent events at most", () => {
    const { panel, status } = mount();
    const at = Date.now();
    status.update(
      model({
        notices: [{ id: "n", title: "View rebuilt", href: "/notes" }],
        recent: Array.from({ length: 7 }, (_, i) => ({
          id: `r${String(i)}`,
          words: `Event ${String(i)}`,
          at: at - i * 60_000,
        })),
      }),
    );
    const [notice] = rows(panel, "notices") as [HTMLElement];
    expect(notice.tagName).toBe("A");
    expect(notice.querySelector('[data-cp-icon="info"]')).not.toBeNull();
    const recent = rows(panel, "recent");
    expect(recent.map((r) => r.querySelector(".cp-cell-stack")?.textContent)).toEqual([
      "Event 0",
      "Event 1",
      "Event 2",
      "Event 3",
      "Event 4",
    ]);
    expect(recent[0]?.querySelector("time")?.dataset["cpTip"]).toBeTruthy();
  });

  it("refuses an invalid date and keeps working on the model before it", () => {
    const { button, status } = mount({ offlineAfter: 500 });
    status.update(model({ conditions: [warning("w")] }));
    expect(() =>
      status.update(model({ recent: [{ id: "r", words: "x", at: Number.NaN }] })),
    ).toThrow(RangeError);
    expect(() => {
      status.update(model({ conditions: [problem("p", { since: Number.NaN })] }));
    }).toThrow(RangeError);
    expect(() => {
      status.update(model({ conditions: [problem("p", { seen: new Date(Number.NaN) })] }));
    }).toThrow(RangeError);
    expect(words(button)).toBe("1 warning");
    status.connection("lost");
    expect(detail(button)).toBe("Reconnecting…");
    vi.advanceTimersByTime(500);
    expect(button.dataset["state"]).toBe("offline");
  });

  it("lets go of a time once its row leaves or its moment changes", () => {
    const signals = vi.spyOn(AbortSignal, "any");
    const { status } = mount();
    const ended = model({ recent: [{ id: "r", words: "Scan ended", at: Date.now() - 60_000 }] });
    status.update(ended);
    const recent = signals.mock.results.at(-1)?.value as AbortSignal;
    expect(recent.aborted).toBe(false);
    status.update(model({}));
    expect(recent.aborted).toBe(true);
    status.update(ended);
    const back = signals.mock.results.at(-1)?.value as AbortSignal;
    expect(back).not.toBe(recent);
    expect(back.aborted).toBe(false);
    const urgent = (seen: number) =>
      model({ conditions: [problem("u", { urgent: true, seen, href: "/u" })] });
    status.update(urgent(Date.now() - 60_000));
    const first = signals.mock.results.at(-1)?.value as AbortSignal;
    expect(first.aborted).toBe(false);
    status.update(urgent(Date.now() - 30_000));
    expect(first.aborted).toBe(true);
    expect((signals.mock.results.at(-1)?.value as AbortSignal).aborted).toBe(false);
    signals.mockRestore();
  });
});

describe("a time that comes back", () => {
  const now = new Date(2026, 10, 15, 12, 0).getTime();
  const words = (row: HTMLElement | undefined) =>
    row?.querySelector("time")?.firstChild?.textContent;

  it("keeps a recent event's time moving after the section emptied", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now });
    const { panel, status } = mount({ locale: "en-GB" });
    const ended = model({ recent: [{ id: "r", words: "Scan ended", at: now - 60_000 }] });
    status.update(ended);
    expect(words(rows(panel, "recent")[0])).toBe(ago(1, "minute", "en-GB"));
    status.update(model({}));
    status.update(ended);
    vi.advanceTimersByTime(5 * 60_000);
    expect(words(rows(panel, "recent")[0])).toBe(ago(6, "minute", "en-GB"));
  });

  it("keeps a condition's since moving after the conditions emptied", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now });
    const { panel, status } = mount({ locale: "en-GB" });
    const failing = model({ conditions: [problem("p", { since: now - 60_000 })] });
    status.update(failing);
    expect(words(rows(panel, "conditions")[0])).toBe(ago(1, "minute", "en-GB"));
    status.update(model({}));
    status.update(failing);
    vi.advanceTimersByTime(5 * 60_000);
    expect(words(rows(panel, "conditions")[0])).toBe(ago(6, "minute", "en-GB"));
  });
});

describe("the running section", () => {
  it("shows the newest three, then Show all N running", () => {
    const { panel, status } = mount();
    status.update(
      model({
        work: [job("a"), job("b"), job("c"), job("d")],
        workTotal: 12,
        workHref: "/running",
      }),
    );
    expect(rows(panel, "work").map((r) => r.closest("li")?.dataset["cpKey"])).toEqual([
      "a",
      "b",
      "c",
    ]);
    const more = panel.querySelector<HTMLAnchorElement>(
      '[data-cp-status="work"] .cp-list-foot > a',
    );
    expect(more?.textContent).toBe("Show all 12 running");
    expect(more?.getAttribute("href")).toBe("/running");
    status.update(model({ work: [job("a"), job("b")], workHref: "/running" }));
    expect(panel.querySelector(".cp-list-foot")).toBeNull();
  });

  it("counts only running work in Show all, never the queue", () => {
    const { panel, status } = mount();
    const queued = (id: string) => job(id, { queued: true });
    status.update(
      model({
        work: [queued("q1"), queued("q2"), queued("q3"), queued("q4")],
        workHref: "/running",
      }),
    );
    expect(rows(panel, "work")).toHaveLength(3);
    expect(panel.querySelector(".cp-list-foot")).toBeNull();
    status.update(
      model({ work: [job("a"), queued("q1"), queued("q2"), queued("q3")], workHref: "/running" }),
    );
    expect(panel.querySelector(".cp-list-foot")).toBeNull();
    status.update(
      model({
        work: [queued("q1"), job("a"), job("b"), job("c"), job("d")],
        workHref: "/running",
      }),
    );
    expect(panel.querySelector(".cp-list-foot > a")?.textContent).toBe("Show all 4 running");
  });

  it("shows running work before the queue, each in the app's order", () => {
    const { panel, status } = mount();
    const stop = { run: () => Promise.resolve() };
    const queued = (id: string) => job(id, { queued: true, stop });
    status.update(
      model({ work: [queued("q1"), queued("q2"), queued("q3"), job("a", { stop }), job("b")] }),
    );
    expect(rows(panel, "work").map((r) => r.closest("li")?.dataset["cpKey"])).toEqual([
      "a",
      "b",
      "q1",
    ]);
    expect(stopButton(panel, "a").textContent).toBe("Cancel");
  });

  it("writes a row's progress, how far it is and its phase", () => {
    const { panel, status } = mount();
    status.update(
      model({
        work: [
          job("Scanning Sonarr", { value: 12, max: 40, phase: "Searching providers" }),
          job("Full check"),
        ],
      }),
    );
    const [counted, open] = rows(panel, "work") as [HTMLElement, HTMLElement];
    const bar = counted.querySelector(":scope > progress") as HTMLProgressElement;
    expect(bar.value).toBe(12);
    expect(bar.max).toBe(40);
    expect(bar.getAttribute("aria-label")).toBe("Scanning Sonarr");
    expect(counted.querySelector(":scope > small")?.textContent).toBe(
      "12 of 40 · Searching providers",
    );
    expect(open.querySelector(":scope > progress")?.hasAttribute("value")).toBe(false);
    expect(open.querySelector(":scope > small")).toBeNull();
  });

  it("shows the idle line while nothing runs", () => {
    const { panel, status } = mount();
    status.update(model({ next: "Next scan 03:00" }));
    expect(panel.querySelector('[data-cp-status="work"] .cp-cell-stack')?.textContent).toBe(
      "Next scan 03:00",
    );
    status.update(model({ next: "Next scan 03:00", work: [job("a")] }));
    expect(panel.querySelector('[data-cp-status="work"]')?.textContent).not.toContain("Next scan");
    status.update(model({ next: "Next scan 03:00", work: [job("q", { queued: true })] }));
    const lines = [
      ...panel.querySelectorAll('[data-cp-status="work"] li > .cp-list-row > .cp-cell-stack'),
    ].map((s) => s.textContent);
    expect(lines).toEqual(["q", "Next scan 03:00"]);
  });

  it("links the whole row with no Cancel, and the title beside a Stop", () => {
    const { panel, status } = mount();
    status.update(
      model({
        work: [
          job("a", { href: "/a" }),
          job("b", { href: "/b", stop: { run: () => Promise.resolve() } }),
        ],
      }),
    );
    const [whole, both] = rows(panel, "work") as [HTMLElement, HTMLElement];
    expect(whole.tagName).toBe("A");
    expect(whole.querySelector('[data-cp-icon="chevron-right"]')).not.toBeNull();
    expect(both.tagName).toBe("DIV");
    expect(both.querySelector(".cp-cell-stack > a")?.getAttribute("href")).toBe("/b");
    expect(both.querySelector("[data-cp-stop]")).not.toBeNull();
  });

  it("stops at once, reading Cancelling… until the item leaves", async () => {
    const { panel, status } = mount();
    const run = vi.fn(() => Promise.resolve());
    const m = model({ work: [job("Scanning Sonarr", { stop: { run } })] });
    status.update(m);
    panel.showPopover();
    await expect
      .element(page.getByRole("button", { name: "Cancel Scanning Sonarr" }))
      .toBeInTheDocument();
    stopButton(panel, "Scanning Sonarr").click();
    await vi.waitFor(() => {
      expect(run).toHaveBeenCalledOnce();
    });
    const button = stopButton(panel, "Scanning Sonarr");
    expect(button.firstChild?.textContent).toBe("Cancelling…");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    button.click();
    status.update(m);
    expect(stopButton(panel, "Scanning Sonarr").firstChild?.textContent).toBe("Cancelling…");
    expect(run).toHaveBeenCalledOnce();
    status.update(model({}));
    status.update(m);
    expect(stopButton(panel, "Scanning Sonarr").firstChild?.textContent).toBe("Cancel");
  });

  it("names Cancel for a reader in the app's words, its shown word kept", async () => {
    const stopName = (verb: string, x: StatusWork) => `${verb} ${x.title.toLowerCase()}`;
    const { panel, status } = mount({ words: { cancel: "End it", stopName } });
    status.update(
      model({
        work: [job("Full check", { stop: { run: () => new Promise<void>(() => undefined) } })],
      }),
    );
    panel.showPopover();
    const button = stopButton(panel, "Full check");
    expect(button.textContent).toBe("End it");
    await expect
      .element(page.getByRole("button", { name: "End it full check" }))
      .toBeInTheDocument();
    button.click();
    await vi.waitFor(() => {
      expect(button.getAttribute("aria-label")).toBe("Cancelling… full check");
    });
  });

  it("asks first when the app says so, and stops only on the answer", async () => {
    vi.useRealTimers();
    // Less motion closes the question at once, so its answer arrives without
    // waiting on the exit Firefox and WebKit play in script.
    const real = matchMedia.bind(window);
    vi.stubGlobal("matchMedia", (q: string) =>
      q === "(prefers-reduced-motion: reduce)" ? { ...real(q), matches: true } : real(q),
    );
    const { panel, status } = mount();
    const run = vi.fn(() => Promise.resolve());
    status.update(
      model({
        work: [
          job("Full check", {
            stop: {
              run,
              ask: {
                message: "Stop the full check?",
                confirmLabel: "Stop the check",
                tone: "danger",
              },
            },
          }),
        ],
      }),
    );
    stopButton(panel, "Full check").click();
    const dialog = await vi.waitFor(() => {
      const d = document.querySelector<HTMLDialogElement>("dialog[open]");
      expect(d?.textContent).toContain("Stop the full check?");
      return d as HTMLDialogElement;
    });
    (dialog.querySelector("footer > button:not([value])") as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(document.querySelector("dialog")).toBeNull();
    });
    expect(run).not.toHaveBeenCalled();
    expect(stopButton(panel, "Full check").firstChild?.textContent).toBe("Cancel");
    stopButton(panel, "Full check").click();
    const again = await vi.waitFor(() => {
      const d = document.querySelector<HTMLDialogElement>("dialog[open]");
      expect(d).not.toBeNull();
      return d as HTMLDialogElement;
    });
    const answer = again.querySelector<HTMLButtonElement>('button[value="confirm"]');
    expect(answer?.dataset["tone"]).toBe("danger");
    (answer as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(run).toHaveBeenCalledOnce();
    });
    expect(stopButton(panel, "Full check").firstChild?.textContent).toBe("Cancelling…");
  });

  it("writes a refusal as the row's reason line, and Cancel again", async () => {
    const { panel, status } = mount();
    const run = vi.fn(() => Promise.reject(new Error("The pass is writing; try in a minute")));
    status.update(model({ work: [job("a", { stop: { run } })] }));
    stopButton(panel, "a").click();
    await vi.waitFor(() => {
      expect(rows(panel, "work")[0]?.querySelector(".cp-cell-stack > small")?.textContent).toBe(
        "The pass is writing; try in a minute",
      );
    });
    expect(stopButton(panel, "a").firstChild?.textContent).toBe("Cancel");
    expect(stopButton(panel, "a").hasAttribute("aria-disabled")).toBe(false);
  });

  it("stops nothing when its item left while the question was open", async () => {
    vi.useRealTimers();
    const real = matchMedia.bind(window);
    vi.stubGlobal("matchMedia", (q: string) =>
      q === "(prefers-reduced-motion: reduce)" ? { ...real(q), matches: true } : real(q),
    );
    const { panel, status } = mount();
    const run = vi.fn(() => Promise.resolve());
    const m = model({
      work: [job("Full check", { stop: { run, ask: { message: "Stop the full check?" } } })],
    });
    status.update(m);
    stopButton(panel, "Full check").click();
    const dialog = await vi.waitFor(() => {
      const d = document.querySelector<HTMLDialogElement>("dialog[open]");
      expect(d).not.toBeNull();
      return d as HTMLDialogElement;
    });
    status.update(model({}));
    (dialog.querySelector('button[value="confirm"]') as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(document.querySelector("dialog")).toBeNull();
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(run).not.toHaveBeenCalled();
    expect(document.querySelector('[aria-live="polite"]')?.textContent ?? "").toBe("");
    status.update(m);
    expect(stopButton(panel, "Full check").firstChild?.textContent).toBe("Cancel");
  });

  it("closes a Cancel's open question as declined when it is destroyed", async () => {
    vi.useRealTimers();
    const { panel, status } = mount();
    const run = vi.fn(() => Promise.resolve());
    status.update(
      model({
        work: [job("Full check", { stop: { run, ask: { message: "Stop the full check?" } } })],
      }),
    );
    stopButton(panel, "Full check").click();
    await vi.waitFor(() => {
      expect(document.querySelector("dialog[open]")).not.toBeNull();
    });
    status.destroy();
    await vi.waitFor(() => {
      expect(document.querySelector("dialog")).toBeNull();
    });
    expect(run).not.toHaveBeenCalled();
  });

  it("stops the item shown when the question closes, not the one asked about", async () => {
    vi.useRealTimers();
    const real = matchMedia.bind(window);
    vi.stubGlobal("matchMedia", (q: string) =>
      q === "(prefers-reduced-motion: reduce)" ? { ...real(q), matches: true } : real(q),
    );
    const { panel, status } = mount();
    const before = vi.fn(() => Promise.resolve());
    const after = vi.fn(() => Promise.resolve());
    const ask = { message: "Stop the full check?" };
    status.update(model({ work: [job("Full check", { stop: { run: before, ask } })] }));
    stopButton(panel, "Full check").click();
    const dialog = await vi.waitFor(() => {
      const d = document.querySelector<HTMLDialogElement>("dialog[open]");
      expect(d).not.toBeNull();
      return d as HTMLDialogElement;
    });
    status.update(model({ work: [job("Full check", { stop: { run: after, ask } })] }));
    (dialog.querySelector('button[value="confirm"]') as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(after).toHaveBeenCalledOnce();
    });
    expect(before).not.toHaveBeenCalled();
  });

  /** An open panel whose work items each ask before they stop, with the
   *  exit motion off so a question's answer arrives at once. */
  const asking = async (ids: readonly string[]) => {
    vi.useRealTimers();
    const real = matchMedia.bind(window);
    vi.stubGlobal("matchMedia", (q: string) =>
      q === "(prefers-reduced-motion: reduce)" ? { ...real(q), matches: true } : real(q),
    );
    const mounted = mount();
    const opened = new Promise((resolve) => {
      mounted.panel.addEventListener("toggle", resolve, { once: true });
    });
    mounted.panel.showPopover();
    await opened;
    const run = vi.fn(() => Promise.resolve());
    const items = ids.map((id) => job(id, { stop: { run, ask: { message: `Stop ${id}?` } } }));
    mounted.status.update(model({ work: items }));
    return { ...mounted, run, items };
  };
  const question = () =>
    vi.waitFor(() => {
      const d = document.querySelector<HTMLDialogElement>("dialog[open]");
      expect(d).not.toBeNull();
      return d as HTMLDialogElement;
    });
  const presses = [
    [
      "the keys",
      async (b: HTMLButtonElement) => {
        b.focus({ focusVisible: true });
        await userEvent.keyboard("{Enter}");
      },
    ],
    [
      "the mouse",
      async (b: HTMLButtonElement) => {
        await userEvent.click(b);
      },
    ],
    [
      "a press that leaves the focus where it was, as Safari's mouse does",
      (b: HTMLButtonElement) => {
        b.click();
        return Promise.resolve();
      },
    ],
  ] as const;

  it.each(presses)(
    "keeps the panel open over Cancel's question pressed by %s, and gives focus back to Cancel at either answer",
    async (_by, press) => {
      const { panel, run } = await asking(["Full check"]);
      for (const [answer, calls] of [
        ["footer > button:not([value])", 0],
        ['button[value="confirm"]', 1],
      ] as const) {
        await press(stopButton(panel, "Full check"));
        const d = await question();
        expect(panel.matches(":popover-open")).toBe(true);
        (d.querySelector(answer) as HTMLButtonElement).click();
        await vi.waitFor(() => {
          expect(document.querySelector("dialog")).toBeNull();
        });
        expect(panel.matches(":popover-open")).toBe(true);
        expect(document.activeElement).toBe(stopButton(panel, "Full check"));
        expect(run).toHaveBeenCalledTimes(calls);
      }
      expect(stopButton(panel, "Full check").firstChild?.textContent).toBe("Cancelling…");
    },
  );

  it.each([
    ["declined", "footer > button:not([value])"],
    ["answered", 'button[value="confirm"]'],
  ])(
    "gives focus to the next row's control when the asking row left before its question was %s",
    async (_how, answer) => {
      const { panel, status, run, items } = await asking(["a", "b"]);
      await presses[0][1](stopButton(panel, "a"));
      const d = await question();
      status.update(model({ work: items.slice(1) }));
      expect(panel.contains(d)).toBe(true);
      (d.querySelector(answer) as HTMLButtonElement).click();
      await vi.waitFor(() => {
        expect(document.querySelector("dialog")).toBeNull();
      });
      expect(panel.matches(":popover-open")).toBe(true);
      expect(document.activeElement).toBe(stopButton(panel, "b"));
      expect(run).not.toHaveBeenCalled();
    },
  );

  it("gives focus to the start that is back in the asking Cancel's place, not to the next one", async () => {
    const { panel, status, items } = await asking(["a"]);
    const starts = [begin("q", { work: "a" }), begin("f")];
    status.update(model({ starts, work: items }));
    await presses[0][1](stopButton(panel, "a"));
    const d = await question();
    status.update(model({ starts }));
    (d.querySelector("footer > button:not([value])") as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(document.querySelector("dialog")).toBeNull();
    });
    expect(document.activeElement).toBe(startButton(panel, "q"));
  });

  it("stops only the run it asked about, never one that has taken its place", async () => {
    const { panel, status, run, items } = await asking(["a"]);
    await presses[0][1](stopButton(panel, "a"));
    const d = await question();
    status.update(model({}));
    status.update(model({ work: items }));
    (d.querySelector('button[value="confirm"]') as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(document.querySelector("dialog")).toBeNull();
    });
    expect(run).not.toHaveBeenCalled();
  });

  it("drops a refusal that comes back after its item left", async () => {
    const { panel, status } = mount();
    let refuse = (_: Error): void => undefined;
    const run = vi.fn(() => {
      const { promise, reject } = Promise.withResolvers<undefined>();
      refuse = reject;
      return promise;
    });
    const m = model({ work: [job("a", { stop: { run } })] });
    status.update(m);
    stopButton(panel, "a").click();
    await vi.waitFor(() => {
      expect(run).toHaveBeenCalledOnce();
    });
    status.update(model({}));
    refuse(new Error("No such pass"));
    await vi.advanceTimersByTimeAsync(0);
    expect(said()).toBe("");
    status.update(m);
    expect(rows(panel, "work")[0]?.querySelector(".cp-cell-stack > small")).toBeNull();
    expect(stopButton(panel, "a").firstChild?.textContent).toBe("Cancel");
  });

  it("keeps a second stop's Cancelling… when the first stop's refusal comes late", async () => {
    const { panel, status } = mount();
    const refusals: ((error: Error) => void)[] = [];
    const run = vi.fn(() => {
      const { promise, reject }: PromiseWithResolvers<void> = Promise.withResolvers();
      refusals.push(reject);
      return promise;
    });
    const m = model({ work: [job("a", { stop: { run } })] });
    status.update(m);
    stopButton(panel, "a").click();
    await vi.waitFor(() => {
      expect(run).toHaveBeenCalledOnce();
    });
    status.update(model({}));
    status.update(m);
    stopButton(panel, "a").click();
    await vi.waitFor(() => {
      expect(run).toHaveBeenCalledTimes(2);
    });
    refusals[0]?.(new Error("No such pass"));
    await vi.advanceTimersByTimeAsync(0);
    expect(said()).toBe("");
    expect(stopButton(panel, "a").firstChild?.textContent).toBe("Cancelling…");
    expect(stopButton(panel, "a").getAttribute("aria-disabled")).toBe("true");
    expect(rows(panel, "work")[0]?.querySelector(".cp-cell-stack > small")).toBeNull();
  });

  it("shows a queued item as Queued with Cancel, never counted, and cancels at once", async () => {
    const { button, panel, status } = mount();
    const run = vi.fn(() => Promise.resolve());
    status.update(model({ work: [job("Next pass", { queued: true, stop: { run } })] }));
    panel.showPopover();
    expect(button.dataset["state"]).toBe("ok");
    const [queued] = rows(panel, "work") as [HTMLElement];
    expect(queued.querySelector("[data-part='end'] > .cp-state")?.textContent).toBe("Queued");
    expect(queued.querySelector("progress")).toBeNull();
    await expect
      .element(page.getByRole("button", { name: "Cancel Next pass" }))
      .toBeInTheDocument();
    stopButton(panel, "Next pass").click();
    await vi.waitFor(() => {
      expect(run).toHaveBeenCalledOnce();
    });
    expect(document.querySelector("dialog")).toBeNull();
  });
});

describe("the starts", () => {
  const pending = () => {
    const box = { finish: (): void => undefined };
    const run = vi.fn(() => {
      const { promise, resolve } = Promise.withResolvers<undefined>();
      box.finish = () => {
        resolve(undefined);
      };
      return promise;
    });
    return { box, run };
  };

  const { icon } = createIcons({ base: "/static/icons/" });

  it("writes each start as a small button, first in the panel, patched by id", async () => {
    const { panel, status } = mount();
    panel.showPopover();
    const quick = begin("q", { label: "Quick check" });
    const fullCheck = begin("f", { label: "Full check" });
    status.update(model({ starts: [quick, fullCheck], conditions: [problem("p")] }));
    expect(sections(panel)).toEqual(["header", "starts", "conditions"]);
    const q = startButton(panel, "q");
    expect(q.matches('.cp-button[data-size="sm"]')).toBe(true);
    expect(startLine(panel, "q").hidden).toBe(true);
    await expect.element(page.getByRole("button", { name: "Quick check" })).toBeInTheDocument();
    status.update(model({ starts: [fullCheck, quick] }));
    expect(startButton(panel, "q")).toBe(q);
    expect([...panel.querySelectorAll("[data-cp-start]")].map((b) => b.textContent)).toEqual([
      "Full check",
      "Quick check",
    ]);
  });

  const quick = (more: Partial<StatusStart> = {}): StatusStart =>
    begin("q", { label: "Quick check", work: "w1", ...more });
  const stopOf = (panel: HTMLElement): HTMLButtonElement =>
    panel.querySelector<HTMLButtonElement>("[data-cp-stop]")!;

  it("gives its place to the Cancel of the work it began, until that has left", async () => {
    const { panel, status } = mount();
    const run = vi.fn(() => Promise.resolve());
    const stop = vi.fn(() => Promise.resolve());
    const work = [job("w1", { title: "Checking Sonarr", stop: { run: stop } })];
    status.update(model({ starts: [quick({ run }), begin("f")], work }));
    const cancel = stopOf(panel);
    expect(panel.querySelectorAll("[data-cp-stop]")).toHaveLength(1);
    expect(panel.querySelectorAll("[data-cp-start]")).toHaveLength(1);
    expect(cancel.closest("section")?.dataset["cpStatus"]).toBe("starts");
    expect(cancel.textContent).toBe("Cancel");
    expect(cancel.getAttribute("aria-label")).toBe("Cancel Checking Sonarr");
    expect(cancel.querySelector('[data-cp-icon="spinner-arc"]')).not.toBeNull();
    cancel.click();
    await vi.advanceTimersByTimeAsync(0);
    expect([stop.mock.calls.length, run.mock.calls.length]).toEqual([1, 0]);
    expect([cancel.textContent, cancel.getAttribute("aria-disabled")]).toEqual([
      "Cancelling…",
      "true",
    ]);
    status.update(model({ starts: [quick({ run }), begin("f")] }));
    expect(panel.querySelector("[data-cp-stop]")).toBeNull();
    expect(startButton(panel, "q").textContent).toBe("Quick check");
  });

  describe("when a start and its Cancel change places under a press", () => {
    const swap = () => {
      let now = 10_000;
      const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
      onTestFinished(() => {
        clock.mockRestore();
      });
      const { panel, status } = mount();
      const run = vi.fn(accept);
      const other = vi.fn(accept);
      const stop = vi.fn(accept);
      const starts = [quick({ run }), begin("f", { run: other })];
      const work = [job("w1", { stop: { run: stop } })];
      return {
        panel,
        run,
        other,
        stop,
        idle: () => {
          status.update(model({ starts }));
        },
        working: () => {
          status.update(model({ starts, work }));
        },
        pass: (ms: number) => {
          now += ms;
        },
      };
    };
    const press = (button: HTMLElement): void => {
      button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    };

    it("the second click of a double click does not cancel what the first began", () => {
      const { panel, run, stop, idle, working, pass } = swap();
      idle();
      press(startButton(panel, "q"));
      working();
      pass(150);
      press(stopOf(panel));
      expect([run.mock.calls.length, stop.mock.calls.length]).toEqual([1, 0]);
      pass(500);
      press(stopOf(panel));
      expect(stop).toHaveBeenCalledOnce();
    });

    it("a press on the Cancel starts nothing once the work has just ended", () => {
      const { panel, run, idle, working, pass } = swap();
      working();
      idle();
      press(startButton(panel, "q"));
      expect(run).not.toHaveBeenCalled();
      pass(500);
      press(startButton(panel, "q"));
      expect(run).toHaveBeenCalledOnce();
    });

    it("a start beside them, which has moved, waits as they do", () => {
      const { panel, other, idle, working, pass } = swap();
      idle();
      working();
      press(startButton(panel, "f"));
      expect(other).not.toHaveBeenCalled();
      pass(500);
      press(startButton(panel, "f"));
      expect(other).toHaveBeenCalledOnce();
    });

    it("a finger that came down on the start and lifts late does not cancel", () => {
      const { panel, stop, idle, working, pass } = swap();
      idle();
      startButton(panel, "q").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      working();
      pass(900);
      stopOf(panel).dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      expect(stop).not.toHaveBeenCalled();
    });

    it("a key held down does not cancel however long it is held", () => {
      const { panel, stop, idle, working, pass } = swap();
      idle();
      startButton(panel, "q").click();
      working();
      for (let held = 0; held < 2000; held += 50) {
        pass(50);
        stopOf(panel).click();
      }
      expect(stop).not.toHaveBeenCalled();
      pass(500);
      stopOf(panel).click();
      expect(stop).toHaveBeenCalledOnce();
    });

    it("an update that swaps nothing holds no press up", () => {
      const { panel, stop, working } = swap();
      working();
      working();
      press(stopOf(panel));
      expect(stop).toHaveBeenCalledOnce();
    });
  });

  it("says a start's words when its Cancel has come before the app's answer", async () => {
    const { panel, status } = mount();
    const { box, run } = pending();
    status.update(model({ starts: [quick({ run })] }));
    startButton(panel, "q").click();
    status.update(
      model({ starts: [quick({ run })], work: [job("w1", { stop: { run: accept } })] }),
    );
    box.finish();
    await vi.advanceTimersByTimeAsync(200);
    expect(panel.querySelector('[aria-live="polite"]')?.textContent).toBe("Quick check");
  });

  it("hands the focus on with the work: to the Cancel, to its row, and back", async () => {
    const { panel, status } = mount();
    const opened = new Promise((resolve) => {
      panel.addEventListener("toggle", resolve, { once: true });
    });
    panel.showPopover();
    await opened;
    const work = [job("w1", { stop: { run: accept } })];
    status.update(model({ starts: [quick()] }));
    startButton(panel, "q").focus();
    status.update(model({ starts: [quick()], work }));
    expect(document.activeElement).toBe(stopOf(panel));
    status.update(model({ starts: [], work }));
    expect(stopOf(panel).closest("section")?.dataset["cpStatus"]).toBe("work");
    expect(document.activeElement).toBe(stopOf(panel));
    status.update(model({ starts: [quick()], work }));
    expect(document.activeElement).toBe(stopOf(panel));
    status.update(model({ starts: [quick()] }));
    expect(document.activeElement).toBe(startButton(panel, "q"));
  });

  it("says under it why its work was not cancelled", async () => {
    const { panel, status } = mount();
    const stop = () => Promise.reject(new Error("It is saving."));
    status.update(model({ starts: [quick()], work: [job("w1", { stop: { run: stop } })] }));
    stopOf(panel).click();
    await vi.advanceTimersByTimeAsync(0);
    const lines = [...panel.querySelectorAll<HTMLElement>("[data-cp-refused]")];
    expect(lines.map((line) => [line.hidden, line.textContent])).toEqual([
      [false, expect.stringContaining("It is saving.")],
    ]);
  });

  it.each([
    ["cannot be stopped", {}],
    ["still waits in the queue", { queued: true, stop: { run: () => Promise.resolve() } }],
  ])("stays while the work it began %s", (_, more) => {
    const { panel, status } = mount();
    status.update(model({ starts: [quick()], work: [job("w1", more)] }));
    expect(startButton(panel, "q").textContent).toBe("Quick check");
  });

  it("is one Cancel for two starts of the same work", () => {
    const { panel, status } = mount();
    const work = [job("w1", { stop: { run: accept } })];
    status.update(model({ starts: [quick(), begin("f", { work: "w1" })], work }));
    expect(panel.querySelectorAll("[data-cp-stop]")).toHaveLength(1);
    expect(startButton(panel, "f")).not.toBeNull();
  });

  it("reads Starting… only once a start runs past the busy delay, so a fast one shows no busy state", async () => {
    const { panel, status } = mount();
    const { box, run } = pending();
    status.update(model({ starts: [begin("q", { label: "Quick check", run })] }));
    const q = startButton(panel, "q");
    const looks = () => [
      q.textContent,
      q.getAttribute("aria-busy"),
      q.getAttribute("aria-disabled"),
    ];
    q.click();
    expect(looks()).toEqual(["Quick check", null, null]);
    vi.advanceTimersByTime(ASYNC_TIMING.busyDelay - 1);
    expect(looks()).toEqual(["Quick check", null, null]);
    box.finish();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(ASYNC_TIMING.busyDelay);
    expect(looks()).toEqual(["Quick check", null, null]);
    expect(run).toHaveBeenCalledOnce();
  });

  it("reads Starting… while it starts, keeps focus and ignores a second press", async () => {
    const { panel, status } = mount();
    // The panel's opening moves focus to its heading, on the toggle task.
    const opened = new Promise((resolve) => {
      panel.addEventListener("toggle", resolve, { once: true });
    });
    panel.showPopover();
    await opened;
    let finish: () => void = () => undefined;
    const run = vi.fn(() => {
      const { promise, resolve } = Promise.withResolvers<undefined>();
      finish = () => {
        resolve(undefined);
      };
      return promise;
    });
    const m = model({ starts: [begin("q", { label: "Quick check", run })] });
    status.update(m);
    const q = startButton(panel, "q");
    q.focus();
    q.click();
    expect(run).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(ASYNC_TIMING.busyDelay);
    expect(q.textContent).toBe("Starting…");
    expect([q.getAttribute("aria-busy"), q.hasAttribute("aria-disabled")]).toEqual(["true", false]);
    expect(document.activeElement).toBe(q);
    await expect
      .element(page.getByRole("button", { name: "Starting… Quick check" }))
      .toBeInTheDocument();
    q.click();
    status.update(m);
    expect(startButton(panel, "q")).toBe(q);
    expect(q.textContent).toBe("Starting…");
    expect(run).toHaveBeenCalledOnce();
    finish();
    await vi.waitFor(() => {
      expect(q.textContent).toBe("Quick check");
    });
    expect(q.hasAttribute("aria-disabled")).toBe(false);
    expect(document.activeElement).toBe(q);
    expect(said()).toBe("");
  });

  it("leaves a turning start's busy state to the shared cycle, Starting… with it, never disabled", async () => {
    const { panel, status } = mount();
    const { box, run } = pending();
    status.update(
      model({
        starts: [begin("f", { label: "Full check", icon: icon("refresh-cw"), turn: true, run })],
      }),
    );
    const f = startButton(panel, "f");
    const disabled: MutationRecord[] = [];
    const watch = new MutationObserver((records) => disabled.push(...records));
    watch.observe(f, { attributeFilter: ["aria-disabled"] });
    const looks = () => [
      f.getAttribute("data-async-status"),
      f.getAttribute("aria-busy"),
      f.textContent,
    ];
    f.click();
    expect(looks()).toEqual(["pending", null, "Full check"]);
    await vi.advanceTimersByTimeAsync(149);
    expect(looks()).toEqual(["pending", null, "Full check"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(looks()).toEqual(["busy", "true", "Starting…"]);
    status.update(
      model({
        starts: [begin("f", { label: "Full check", icon: icon("refresh-cw"), turn: true, run })],
      }),
    );
    expect(looks()).toEqual(["busy", "true", "Starting…"]);
    box.finish();
    await vi.advanceTimersByTimeAsync(399);
    expect(looks()).toEqual(["busy", "true", "Starting…"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(looks()).toEqual([null, null, "Full check"]);
    disabled.push(...watch.takeRecords());
    expect(disabled).toEqual([]);
  });

  it("rests a turning start that leaves while busy, so it comes back ready for a press", async () => {
    const { panel, status } = mount();
    const first = pending();
    const m = model({
      starts: [
        begin("f", { label: "Full check", icon: icon("refresh-cw"), turn: true, run: first.run }),
      ],
    });
    status.update(m);
    startButton(panel, "f").click();
    await vi.advanceTimersByTimeAsync(150);
    const gone = startButton(panel, "f");
    expect(gone.getAttribute("aria-busy")).toBe("true");
    status.update(model({}));
    expect([gone.hasAttribute("data-async-status"), gone.hasAttribute("aria-busy")]).toEqual([
      false,
      false,
    ]);
    status.update(m);
    const back = startButton(panel, "f");
    expect([back.hasAttribute("data-async-status"), back.textContent]).toEqual([
      false,
      "Full check",
    ]);
    back.click();
    expect(first.run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(150);
    expect([back.getAttribute("aria-busy"), back.textContent]).toEqual(["true", "Starting…"]);
  });

  it("puts a turning start at rest at once when it is destroyed", async () => {
    const { panel, status } = mount();
    const { run } = pending();
    status.update(model({ starts: [begin("f", { icon: icon("refresh-cw"), turn: true, run })] }));
    const f = startButton(panel, "f");
    f.click();
    await vi.advanceTimersByTimeAsync(150);
    expect(f.getAttribute("aria-busy")).toBe("true");
    status.destroy();
    expect([f.hasAttribute("data-async-status"), f.hasAttribute("aria-busy")]).toEqual([
      false,
      false,
    ]);
    await vi.advanceTimersByTimeAsync(0);
    expect([f.textContent, f.getAttribute("aria-label")]).toEqual(["f", "f"]);
  });

  it("says a start's settled words once from the panel when the app accepts it, again at the next", async () => {
    const { panel, status } = mount();
    panel.showPopover();
    const run = vi.fn(() => Promise.resolve());
    status.update(model({ starts: [begin("q", { label: "Quick check", run })] }));
    const q = startButton(panel, "q");
    q.click();
    expect(panelSaid(panel)).toBe("");
    await vi.waitFor(() => {
      expect(q.textContent).toBe("Quick check");
    });
    expect(panelSaid(panel)).toBe("Quick check");
    expect(said()).toBe("");
    q.click();
    await vi.waitFor(() => {
      expect(run).toHaveBeenCalledTimes(2);
    });
    await vi.advanceTimersByTimeAsync(0);
    const region = panel.querySelector('[aria-live="polite"]');
    expect(region?.textContent).toBe("");
    expect(panelSaid(panel)).toBe("Quick check");
  });

  it("says a refused start once, from the page and not the panel", async () => {
    const { panel, status } = mount();
    panel.showPopover();
    const run = vi.fn((): Promise<void> => Promise.reject(new Error("No budget left")));
    status.update(model({ starts: [begin("f", { label: "Full check", run })] }));
    startButton(panel, "f").click();
    await vi.waitFor(() => {
      expect(startLine(panel, "f").textContent).toBe("No budget left");
    });
    expect(said()).toBe("No budget left");
    expect(panelSaid(panel)).toBe("");
  });

  it("writes a refusal as the start's reason line, says it, and gives the button back", async () => {
    const { panel, status } = mount();
    panel.showPopover();
    const run = vi.fn((): Promise<void> =>
      Promise.reject(new Error("GitHub budget resets at 15:40")),
    );
    status.update(model({ starts: [begin("f", { label: "Full check", run })] }));
    startButton(panel, "f").click();
    await vi.waitFor(() => {
      expect(startLine(panel, "f").textContent).toBe("GitHub budget resets at 15:40");
    });
    expect(startLine(panel, "f").hidden).toBe(false);
    expect(said()).toBe("GitHub budget resets at 15:40");
    const f = startButton(panel, "f");
    expect(f.textContent).toBe("Full check");
    expect(f.hasAttribute("aria-disabled")).toBe(false);
    await expect
      .element(page.getByRole("button", { name: "Full check" }))
      .toHaveAccessibleDescription("GitHub budget resets at 15:40");
    run.mockImplementationOnce(() => new Promise<void>(() => undefined));
    f.click();
    expect(startLine(panel, "f").hidden).toBe(true);
    expect(f.hasAttribute("aria-describedby")).toBe(false);
  });

  it("says Could not start for a refusal with no message", async () => {
    const { panel, status } = mount();
    status.update(model({ starts: [begin("f", { run: () => Promise.reject(new Error("")) })] }));
    startButton(panel, "f").click();
    await vi.waitFor(() => {
      expect(startLine(panel, "f").textContent).toBe("Could not start");
    });
  });

  it("drops a refusal that comes back after its start left or was pressed again", async () => {
    const { panel, status } = mount();
    const refusals: ((error: Error) => void)[] = [];
    const run = vi.fn(() => {
      const { promise, reject }: PromiseWithResolvers<void> = Promise.withResolvers();
      refusals.push(reject);
      return promise;
    });
    const m = model({ starts: [begin("f", { icon: icon("refresh-cw"), turn: true, run })] });
    status.update(m);
    startButton(panel, "f").click();
    status.update(model({}));
    status.update(m);
    expect(startButton(panel, "f").textContent).toBe("f");
    startButton(panel, "f").click();
    expect(run).toHaveBeenCalledTimes(2);
    refusals[0]?.(new Error("No budget"));
    await vi.advanceTimersByTimeAsync(ASYNC_TIMING.busyDelay);
    expect(said()).toBe("");
    expect(startButton(panel, "f").textContent).toBe("Starting…");
    expect(startButton(panel, "f").getAttribute("aria-busy")).toBe("true");
    expect(startLine(panel, "f").hidden).toBe(true);
    status.update(model({}));
    refusals[1]?.(new Error("No budget"));
    await vi.advanceTimersByTimeAsync(0);
    expect(said()).toBe("");
    status.update(m);
    expect(startLine(panel, "f").hidden).toBe(true);
    expect(startButton(panel, "f").textContent).toBe("f");
  });

  it("shows an unavailable start focusable with its reason, and runs nothing", async () => {
    const { panel, status } = mount();
    panel.showPopover();
    const run = vi.fn(() => Promise.resolve());
    const refresh = { label: "Refresh now", run };
    status.update(
      model({ starts: [begin("r", { ...refresh, unavailable: "Refreshed 10 seconds ago" })] }),
    );
    const r = startButton(panel, "r");
    expect(r.disabled).toBe(false);
    expect(r.getAttribute("aria-disabled")).toBe("true");
    expect(r.textContent).toBe("Refresh now");
    const line = startLine(panel, "r");
    expect(line.hidden).toBe(false);
    expect(line.textContent).toBe("Refreshed 10 seconds ago");
    await expect
      .element(page.getByRole("button", { name: "Refresh now" }))
      .toHaveAccessibleDescription("Refreshed 10 seconds ago");
    r.focus();
    expect(document.activeElement).toBe(r);
    r.click();
    expect(run).not.toHaveBeenCalled();
    status.update(model({ starts: [begin("r", refresh)] }));
    expect(r.hasAttribute("aria-disabled")).toBe(false);
    expect(line.hidden).toBe(true);
    r.click();
    expect(run).toHaveBeenCalledOnce();
  });

  it("shows the unavailable reason over a refusal, and drops the refusal", async () => {
    const { panel, status } = mount();
    let refuse = (_: Error): void => undefined;
    const run = vi.fn(() => {
      const { promise, reject } = Promise.withResolvers<undefined>();
      refuse = reject;
      return promise;
    });
    const later = "Checked a minute ago";
    status.update(model({ starts: [begin("f", { run })] }));
    startButton(panel, "f").click();
    refuse(new Error("GitHub budget resets at 15:40"));
    await vi.waitFor(() => {
      expect(startLine(panel, "f").textContent).toBe("GitHub budget resets at 15:40");
    });
    status.update(model({ starts: [begin("f", { run, unavailable: later })] }));
    expect(startLine(panel, "f").textContent).toBe(later);
    status.update(model({ starts: [begin("f", { run })] }));
    expect(startLine(panel, "f").hidden).toBe(true);
    startButton(panel, "f").click();
    vi.advanceTimersByTime(ASYNC_TIMING.busyDelay);
    status.update(model({ starts: [begin("f", { run, unavailable: later })] }));
    expect(startButton(panel, "f").textContent).toBe("Starting…");
    refuse(new Error("GitHub budget resets at 15:40"));
    await vi.advanceTimersByTimeAsync(0);
    expect(said()).toBe("GitHub budget resets at 15:40");
    expect(startButton(panel, "f").textContent).toBe("f");
    expect(startLine(panel, "f").textContent).toBe(later);
    status.update(model({ starts: [begin("f", { run })] }));
    expect(startLine(panel, "f").hidden).toBe(true);
  });

  it("shows the started work under Running, and the pill reads it as work", async () => {
    const { button, panel, status } = mount();
    const quick: StatusStart = begin("q", {
      label: "Quick check",
      run: () => {
        status.update(model({ starts: [quick], work: [job("Quick check", { value: 0, max: 8 })] }));
        return Promise.resolve();
      },
    });
    status.update(model({ starts: [quick] }));
    expect(button.dataset["state"]).toBe("ok");
    startButton(panel, "q").click();
    await vi.waitFor(() => {
      expect(startButton(panel, "q").textContent).toBe("Quick check");
    });
    expect(rows(panel, "work").map((r) => r.querySelector(".cp-cell-stack")?.textContent)).toEqual([
      "Quick check",
    ]);
    expect(button.dataset["state"]).toBe("working");
    expect(words(button)).toBe("Quick check 0/8");
  });

  const drawing = (el: Element | null | undefined) =>
    el instanceof HTMLElement ? el.style.getPropertyValue("--cp-icon-image") : undefined;

  it("draws a copy of a start's icon before its label and keeps it through Starting…", async () => {
    const { panel, status } = mount();
    const { box, run } = pending();
    const zap = icon("zap");
    status.update(model({ starts: [begin("q", { label: "Quick check", icon: zap, run })] }));
    const q = startButton(panel, "q");
    const glyph = q.firstElementChild;
    expect(glyph?.matches('.cp-icon[data-cp-icon="zap"][aria-hidden="true"]')).toBe(true);
    expect(drawing(glyph)).toBe('url("/static/icons/zap.svg")');
    expect(zap.isConnected).toBe(false);
    expect(q.textContent).toBe("Quick check");
    q.click();
    vi.advanceTimersByTime(ASYNC_TIMING.busyDelay);
    expect(q.textContent).toBe("Starting…");
    expect(q.firstElementChild).toBe(glyph);
    box.finish();
    await vi.waitFor(() => {
      expect(q.textContent).toBe("Quick check");
    });
    expect(q.firstElementChild).toBe(glyph);
    // A strict content policy refuses a style set as an attribute.
    const set = vi.spyOn(Element.prototype, "setAttribute");
    status.update(
      model({ starts: [begin("q", { label: "Quick check", icon: icon("timer"), run })] }),
    );
    expect(q.firstElementChild).toBe(glyph);
    expect(glyph?.getAttribute("data-cp-icon")).toBe("timer");
    expect(drawing(glyph)).toBe('url("/static/icons/timer.svg")');
    expect(set.mock.calls.filter(([name]) => name === "style")).toEqual([]);
    set.mockRestore();
    status.update(model({ starts: [begin("q", { label: "Quick check", run })] }));
    expect(q.querySelector(".cp-icon")).toBeNull();
  });

  it("turns a start's icon while it starts, only when asked, and marks it busy", async () => {
    const { panel, status } = mount();
    const full = pending();
    const quick = pending();
    status.update(
      model({
        starts: [
          begin("f", { label: "Full check", icon: icon("refresh-cw"), turn: true, run: full.run }),
          begin("q", { label: "Quick check", icon: icon("zap"), run: quick.run }),
        ],
      }),
    );
    const f = startButton(panel, "f");
    const q = startButton(panel, "q");
    const glyph = (b: HTMLButtonElement) => b.querySelector(".cp-icon") as HTMLElement;
    expect(glyph(f).getAnimations()).toHaveLength(0);
    f.click();
    q.click();
    expect(glyph(f).getAnimations()).toHaveLength(1);
    expect(glyph(q).getAnimations()).toHaveLength(0);
    vi.advanceTimersByTime(ASYNC_TIMING.busyDelay);
    expect(f.getAttribute("aria-busy")).toBe("true");
    expect(q.getAttribute("aria-busy")).toBe("true");
    status.update(
      model({
        starts: [
          begin("f", { label: "Full check", icon: icon("refresh-cw"), turn: true, run: full.run }),
        ],
      }),
    );
    expect([f.getAttribute("aria-busy"), f.getAttribute("data-async-status")]).toEqual([
      "true",
      "busy",
    ]);
    const turning = glyph(f).getAnimations();
    expect(turning).toHaveLength(1);
    // Held half a turn in, so a slow machine neither reaches a second turn
    // nor lets the animation end and leave getAnimations() before the check.
    const anim = turning[0] as Animation;
    anim.pause();
    anim.currentTime = 450;
    full.box.finish();
    await vi.waitFor(() => {
      expect(f.textContent).toBe("Full check");
    });
    expect(f.hasAttribute("aria-busy")).toBe(false);
    // The turn in progress finishes: the animation now ends.
    expect(anim.effect?.getTiming().iterations).toBe(1);
  });

  it("describes a start by its tip, after its reason", async () => {
    const { panel, status } = mount();
    panel.showPopover();
    const tip = "Reads what SeaDex changed in the last 48 hours and judges only those entries.";
    status.update(model({ starts: [begin("q", { label: "Quick check", tip })] }));
    const q = startButton(panel, "q");
    expect(q.dataset["cpTip"]).toBe(tip);
    await expect
      .element(page.getByRole("button", { name: "Quick check" }))
      .toHaveAccessibleDescription(tip);
    status.update(
      model({
        starts: [begin("q", { label: "Quick check", tip, unavailable: "A check is queued" })],
      }),
    );
    expect(startButton(panel, "q")).toBe(q);
    expect(startLine(panel, "q").textContent).toBe("A check is queued");
    await expect
      .element(page.getByRole("button", { name: "Quick check" }))
      .toHaveAccessibleDescription(`A check is queued ${tip}`);
    q.focus();
    status.update(model({ starts: [begin("q", { label: "Quick check" })] }));
    expect(startButton(panel, "q")).toBe(q);
    expect(document.activeElement).toBe(q);
    expect(q.hasAttribute("data-cp-tip")).toBe(false);
    expect(q.hasAttribute("aria-describedby")).toBe(false);
  });

  describe("with the tooltip", () => {
    const tip = () => document.getElementById("cp-tooltip") as HTMLElement;
    const moving = (step: number): StatusModel =>
      model({
        work: [job("Full check", { value: step, max: 8 })],
        starts: [
          begin("q", { label: "Quick check", tip: "Reads the last 48 hours." }),
          begin("r", { label: "Refresh now", unavailable: "Refreshed 10 seconds ago" }),
        ],
      });

    beforeEach(() => {
      installTooltips({ signal: life.signal, delay: 10 });
    });

    /** Opens `panel` from its header button, which anchors it in view as
     *  a tap on the button does, and ends its fade-in from opacity 0,
     *  during which its controls show no tip, so no test waits out frames
     *  a busy host holds back. WebKit can list no transition yet right
     *  after showPopover, so each poll finishes what is listed by then. */
    const open = async (panel: HTMLElement) => {
      panel.showPopover({ source: document.querySelector(".cp-header-status") as HTMLElement });
      await expect
        .poll(() => {
          for (const a of panel.getAnimations()) {
            a.finish();
          }
          return getComputedStyle(panel).opacity;
        })
        .toBe("1");
    };

    it("shows an unavailable start's reason as its tip to a mouse and the keys", async () => {
      const { panel, status } = mount();
      status.update(moving(1));
      await open(panel);
      const r = startButton(panel, "r");
      const reason = "Refreshed 10 seconds ago";
      expect(panel.querySelector('[data-cp-tip-toggle], [data-cp-icon="info"]')).toBeNull();
      expect(r.getAttribute("aria-describedby")?.split(" ")).toContain(startLine(panel, "r").id);
      await expect
        .element(page.getByRole("button", { name: "Refresh now" }))
        .toHaveAccessibleDescription(reason);
      r.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
      vi.advanceTimersByTime(10);
      expect(tip().matches(":popover-open")).toBe(true);
      expect(tip().textContent).toBe(reason);
      r.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
      expect(tip().matches(":popover-open")).toBe(false);
      r.focus({ focusVisible: true });
      expect(tip().matches(":popover-open")).toBe(true);
      expect(tip().textContent).toBe(reason);
      r.blur();
      expect(tip().matches(":popover-open")).toBe(false);
    });

    it("keeps a start's tip shown to a mouse on it across an update", async () => {
      const { panel, status } = mount();
      status.update(moving(1));
      await open(panel);
      const q = startButton(panel, "q");
      const own = q.getAttribute("aria-describedby");
      q.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
      vi.advanceTimersByTime(10);
      expect(tip().matches(":popover-open")).toBe(true);
      status.update(moving(2));
      expect(startButton(panel, "q")).toBe(q);
      expect(q.getAttribute("aria-describedby")).toBe(own);
      expect(tip().matches(":popover-open")).toBe(true);
    });
  });
});

describe("a Cancel refused while offline", () => {
  const refusal = (r: HTMLElement | undefined) =>
    r?.querySelector<HTMLElement>(".cp-cell-stack > small:not(.cp-kept)");

  it("keeps a refusal from before the drop in sight once offline, and after the return", async () => {
    const { panel, status } = mount();
    const run = vi.fn(() => Promise.reject(new Error("The pass is writing")));
    const m = model({ work: [job("a", { stop: { run } })] });
    status.update(m);
    stopButton(panel, "a").click();
    await vi.waitFor(() => {
      expect(refusal(rows(panel, "work")[0])?.textContent).toBe("The pass is writing");
    });
    status.connection("lost");
    vi.advanceTimersByTime(10_000);
    const [a] = rows(panel, "work") as [HTMLElement];
    expect(a.hasAttribute("data-kept")).toBe(true);
    expect(refusal(a)?.hidden).toBe(false);
    status.update(m);
    expect(refusal(rows(panel, "work")[0])?.hidden).toBe(false);
    status.connection("live");
    expect(a.hasAttribute("data-kept")).toBe(false);
    expect(refusal(a)?.hidden).toBe(false);
    expect(refusal(a)?.textContent).toBe("The pass is writing");
  });

  it("shows a refusal made while offline, with Cancel back", async () => {
    const { panel, status } = mount();
    const run = vi.fn(() => Promise.reject(new Error("The pass is writing")));
    status.update(model({ work: [job("a", { stop: { run } })] }));
    status.connection("lost");
    vi.advanceTimersByTime(10_000);
    stopButton(panel, "a").click();
    await vi.waitFor(() => {
      expect(refusal(rows(panel, "work")[0])?.textContent).toBe("The pass is writing");
    });
    const [a] = rows(panel, "work") as [HTMLElement];
    expect(a.hasAttribute("data-kept")).toBe(true);
    expect(refusal(a)?.hidden).toBe(false);
    expect(a.querySelector(".cp-kept")).not.toBeNull();
    expect(stopButton(panel, "a").textContent).toBe("Cancel");
  });
});

describe("the panel while offline", () => {
  it("heads it Offline since, with Retry, and keeps every row as of the drop", () => {
    const reconnect = vi.fn();
    const { panel, status } = mount({ locale: "en-GB" });
    const lost = new Date(2026, 10, 14, 14, 2).getTime();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: lost });
    status.update(
      model({
        conditions: [problem("p", { reasons: ["Port changed"] })],
        work: [job("a", { phase: "Searching" })],
        recent: [{ id: "r", words: "Done", at: lost - 60_000 }],
        reconnect,
      }),
    );
    status.connection("lost");
    expect(panel.querySelector("[data-cp-retry]")).toBeNull();
    vi.advanceTimersByTime(10_000);
    expect(heading(panel)).toBe("Offline since 14:02");
    const retry = panel.querySelector<HTMLButtonElement>("header > [data-cp-retry]");
    expect(retry?.textContent).toBe("Retry");
    retry?.click();
    expect(reconnect).toHaveBeenCalledOnce();
    for (const r of [...rows(panel, "conditions"), ...rows(panel, "work")]) {
      expect(r.hasAttribute("data-kept")).toBe(true);
      expect(r.querySelector(".cp-kept")?.textContent).toBe("As of 14:02");
    }
    expect(rows(panel, "recent")[0]?.hasAttribute("data-kept")).toBe(false);
    status.update(model({ conditions: [problem("p", { reasons: ["Port changed"] })], reconnect }));
    expect(rows(panel, "conditions")[0]?.querySelector(".cp-kept")?.textContent).toBe(
      "As of 14:02",
    );
    status.connection("live");
    expect(panel.querySelector("[data-cp-retry]")).toBeNull();
    const [row] = rows(panel, "conditions") as [HTMLElement];
    expect(row.hasAttribute("data-kept")).toBe(false);
    expect(row.querySelector(".cp-kept")).toBeNull();
    expect(row.querySelector("small:not([hidden])")?.textContent).toBe("Port changed");
  });

  /** A panel gone offline, with its model's `reconnect`. */
  const offline = (m: Partial<StatusModel>) => {
    const mounted = mount();
    mounted.panel.showPopover();
    const reconnect = vi.fn();
    mounted.status.update(model({ ...m, reconnect }));
    mounted.status.connection("lost");
    vi.advanceTimersByTime(10_000);
    expect(said()).toBe("Offline");
    return { ...mounted, reconnect };
  };
  const retry = (panel: HTMLElement) => {
    panel.querySelector<HTMLButtonElement>("[data-cp-retry]")?.click();
  };

  it("says the pill's words once from the panel when Retry brings the stream back", () => {
    const { panel, status, reconnect } = offline({
      work: [job("Full check", { value: 3, max: 8 })],
    });
    retry(panel);
    expect(reconnect).toHaveBeenCalledOnce();
    status.connection("live");
    expect(heading(panel)).toBe("Full check 3/8");
    expect(panelSaid(panel)).toBe("Full check 3/8");
    expect(said()).toBe("Offline");
    status.update(model({ work: [job("Full check", { value: 4, max: 8 })], reconnect }));
    expect(panelSaid(panel)).toBe("Full check 3/8");
  });

  it("says nothing from the panel when the stream comes back with no Retry", () => {
    const { panel, status } = offline({ work: [job("Full check", { value: 3, max: 8 })] });
    status.connection("live");
    expect(panelSaid(panel)).toBe("");
    expect(said()).toBe("Offline");
  });

  it("says All good once, from the page, when Retry brings back nothing wrong", () => {
    const { panel, status } = offline({});
    retry(panel);
    status.connection("live");
    expect(said()).toBe("All good");
    expect(panelSaid(panel)).toBe("");
  });
});

describe("live updates", () => {
  it("patches rows in place by id", () => {
    const { panel, status } = mount();
    status.update(model({ work: [job("a", { value: 1, max: 4 }), job("b")] }));
    const [a, b] = rows(panel, "work");
    status.update(model({ work: [job("c"), job("a", { value: 2, max: 4 }), job("b")] }));
    const now = rows(panel, "work");
    expect(now[1]).toBe(a);
    expect(now[2]).toBe(b);
    expect((a?.querySelector("progress") as HTMLProgressElement).value).toBe(2);
  });

  it("keeps focus on a row that stays, and moves it to the next when it leaves", () => {
    const { panel, status } = mount();
    panel.showPopover();
    const link = (id: string) => job(id, { href: `/${id}` });
    status.update(model({ work: [link("a"), link("b"), link("c")] }));
    const b = rows(panel, "work")[1] as HTMLElement;
    b.focus();
    status.update(model({ work: [link("x"), link("b"), link("c")] }));
    expect(document.activeElement).toBe(b);
    status.update(model({ work: [link("x"), link("c")] }));
    expect(document.activeElement).toBe(rows(panel, "work")[1]);
  });

  it("moves focus to the section's heading, else the panel's heading", () => {
    const { panel, status } = mount();
    panel.showPopover();
    status.update(
      model({ conditions: [problem("p", { href: "/p" }), problem("q", { href: "/q" })] }),
    );
    (rows(panel, "conditions")[1] as HTMLElement).focus();
    status.update(model({ conditions: [problem("p", { href: "/p" })] }));
    expect(document.activeElement).toBe(panel.querySelector('[data-cp-status="conditions"] h3'));
    (rows(panel, "conditions")[0] as HTMLElement).focus();
    status.update(model({}));
    expect(document.activeElement).toBe(panel.querySelector("h2"));
  });

  it("keeps focus on Cancel when its row turns Cancelling…", async () => {
    const { panel, status } = mount();
    panel.showPopover();
    status.update(
      model({ work: [job("a", { stop: { run: () => new Promise<void>(() => undefined) } })] }),
    );
    const stop = stopButton(panel, "a");
    stop.focus();
    stop.click();
    await vi.waitFor(() => {
      expect(stop.firstChild?.textContent).toBe("Cancelling…");
    });
    expect(document.activeElement).toBe(stop);
  });
});

describe("an address that is none to follow", () => {
  it("leaves every part its words, and links none of them", () => {
    const { banner, panel, status } = mount();
    const href = "javascript:alert(1)";
    const stop = { run: () => Promise.resolve() };
    status.update(
      model({
        conditions: [
          problem("p", { href }),
          problem("u", { urgent: true, href }),
          problem("d", { urgent: true, docs: { href, label: "How to limit access" } }),
        ],
        work: [
          job("a", { title: "Scanning Sonarr", href }),
          job("b", { title: "Full check", href, stop }),
        ],
        workTotal: 9,
        workHref: href,
        notices: [{ id: "n", title: "View rebuilt", href }],
        recent: [{ id: "r", words: "Scan finished", at: Date.now(), href }],
        history: { href, label: "Open activity" },
      }),
    );
    for (const words of [
      "p failed",
      "u failed",
      "Scanning Sonarr",
      "Full check",
      "View rebuilt",
      "Scan finished",
    ]) {
      expect(panel.textContent).toContain(words);
    }
    expect(panel.textContent).not.toContain("Details and fix");
    expect(banner.textContent).toContain("d failed");
    expect([...panel.querySelectorAll("a"), ...banner.querySelectorAll("a")]).toEqual([]);
  });

  it("leads a banner to the fix where only the address of its guide is none to follow", () => {
    const { banner, status } = mount();
    const docs = { href: "javascript:alert(1)", label: "How to limit access" };
    status.update(
      model({ conditions: [problem("u", { urgent: true, href: "/settings/access", docs })] }),
    );
    const links = [...banner.querySelectorAll("a")];
    expect(links.map((a) => [a.getAttribute("href"), a.textContent])).toEqual([
      ["/settings/access", "Details and fix"],
    ]);
  });
});

describe("the urgent banner", () => {
  const exposed = (extra: Partial<StatusCondition> = {}): StatusCondition =>
    problem("exposed", {
      urgent: true,
      title: "This app can be reached from the internet",
      reasons: ["It answers on a public address.", "Sign-in by password is on."],
      since: Date.now() - 7_200_000,
      seen: Date.now() - 2_400_000,
      href: "/settings/access",
      docs: { href: "/docs/access", label: "How to limit access" },
      ...extra,
    });
  const banners = (banner: HTMLElement) => [...banner.querySelectorAll<HTMLElement>(".cp-notice")];

  it("stands each urgent condition as a danger banner: heading, reasons, last seen, one link", () => {
    const { banner, status } = mount();
    expect(banner.hidden).toBe(true);
    status.update(model({ conditions: [warning("w"), problem("p"), exposed()] }));
    expect(banner.hidden).toBe(false);
    const [one, ...rest] = banners(banner) as [HTMLElement];
    expect(rest).toEqual([]);
    expect(one.dataset["variant"]).toBe("banner");
    expect(one.dataset["tone"]).toBe("danger");
    expect(one.hasAttribute("role")).toBe(false);
    expect(one.querySelector(":scope > strong")?.textContent).toBe(
      "This app can be reached from the internet",
    );
    expect(one.querySelector(':scope > strong > .cp-icon[data-cp-icon="circle-x"]')).not.toBeNull();
    expect([...one.querySelectorAll(":scope > ul > li")].map((li) => li.textContent)).toEqual([
      "It answers on a public address.",
      "Sign-in by password is on.",
    ]);
    const foot = one.querySelector(":scope > small") as HTMLElement;
    expect(foot.textContent.startsWith(`Last seen ${ago(40, "minute")}`)).toBe(true);
    expect(foot.textContent).toMatch(/ How to limit access$/);
    expect([...foot.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
      "/docs/access",
    ]);
    const cs = getComputedStyle(one);
    expect(cs.display).toBe("grid");
  });

  it("stands an urgent warning as a warning banner, after an urgent problem's", () => {
    const { banner, status } = mount();
    status.update(
      model({
        conditions: [
          warning("restart", { urgent: true, title: "Sign-in turns off at the next restart" }),
          exposed(),
        ],
      }),
    );
    const [first, second] = banners(banner) as [HTMLElement, HTMLElement];
    expect(first.dataset["tone"]).toBe("danger");
    expect(second.dataset["cpKey"]).toBe("restart");
    expect(second.dataset["tone"]).toBe("warning");
    expect(second.querySelector('[data-cp-icon="triangle-alert"]')).not.toBeNull();
    expect(second.querySelector('[data-cp-icon="circle-x"]')).toBeNull();
  });

  it("links a banner with no docs to the condition's fix, and leaves out a foot with nothing in it", () => {
    const { banner, status } = mount({ words: { seen: () => "Seen" } });
    status.update(
      model({
        conditions: [
          problem("a", {
            urgent: true,
            title: "Store full",
            reasons: [],
            since: Date.now() - 60_000,
            seen: Date.now() - 2_400_000,
            href: "/settings/access",
          }),
          problem("b", { urgent: true, title: "Sign-in is off", since: Date.now() }),
        ],
      }),
    );
    const [a, b] = banners(banner) as [HTMLElement, HTMLElement];
    expect(a.querySelector(":scope > .cp-icon")).not.toBeNull();
    expect(a.querySelector(':scope > [data-part="body"] > strong')?.textContent).toBe("Store full");
    expect(a.querySelector("ul")).toBeNull();
    const foot = a.querySelector(':scope > [data-part="body"] > small') as HTMLElement;
    expect(foot.textContent.startsWith(`Seen ${ago(40, "minute")}`)).toBe(true);
    expect(foot.textContent).toMatch(/ Details and fix$/);
    expect(foot.querySelector("a")?.getAttribute("href")).toBe("/settings/access");
    expect(b.querySelector("small")).toBeNull();
    expect(b.textContent).toBe("Sign-in is off");
  });

  it("orders banners as the panel does and patches them in place, hiding the place once none holds", () => {
    const { banner, status } = mount();
    const app = document.createElement("div");
    app.className = "cp-notice";
    app.textContent = "Reload to use the new version.";
    banner.after(app);
    const older = exposed({ id: "older", title: "Store full", since: Date.now() - 9_000_000 });
    status.update(model({ conditions: [exposed(), older] }));
    const [first, second] = banners(banner) as [HTMLElement, HTMLElement];
    expect(first.dataset["cpKey"]).toBe("older");
    expect(second.dataset["cpKey"]).toBe("exposed");
    status.update(
      model({ conditions: [exposed({ reasons: ["It answers on a public address."] }), older] }),
    );
    expect(banners(banner)[1]).toBe(second);
    expect(second.querySelectorAll("li")).toHaveLength(1);
    status.update(model({ conditions: [older] }));
    expect(banners(banner)).toEqual([first]);
    status.update(model({ conditions: [problem("p")] }));
    expect(banners(banner)).toEqual([]);
    expect(banner.hidden).toBe(true);
    expect(app.isConnected).toBe(true);
    expect(app.textContent).toBe("Reload to use the new version.");
  });

  it("writes no banner when the app gives no place for it", () => {
    const { banner, button, status } = mount(undefined, { withBanner: false });
    status.update(model({ conditions: [exposed()] }));
    expect(words(button)).toBe("This app can be reached from the internet");
    expect(banner.childElementCount).toBe(0);
    expect(banner.hidden).toBe(false);
  });
});

describe("createHeaderStatus in a second document", () => {
  it("keeps focus on a row that stays, and moves it to the next when it leaves", () => {
    const { doc } = frame();
    const { panel, status } = mount(undefined, {}, doc);
    panel.showPopover();
    const link = (id: string) => job(id, { href: `/${id}` });
    status.update(model({ work: [link("a"), link("b"), link("c")] }));
    const b = rows(panel, "work")[1] as HTMLElement;
    b.focus();
    status.update(model({ work: [link("x"), link("b"), link("c")] }));
    expect(doc.activeElement).toBe(b);
    status.update(model({ work: [link("x"), link("c")] }));
    expect(doc.activeElement).toBe(rows(panel, "work")[1]);
  });
});
