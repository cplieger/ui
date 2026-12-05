import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

import { announce, installAnnouncer } from "../announce/announce.js";
import { toast } from "./toast.js";

afterEach(async () => {
  for (const d of document.querySelectorAll("dialog")) {
    d.close();
  }
  // A closed dialog's stack moves to the page a microtask later; it goes
  // with the page's children below.
  await Promise.resolve();
  // The announcer's pair stays, as it does on a page, emptied.
  const pairs = [...document.body.querySelectorAll(":scope > [data-cp-live-regions]")];
  document.body.replaceChildren(...pairs);
  for (const r of document.querySelectorAll("[data-cp-politeness]")) {
    r.textContent = "";
  }
});

const stack = () => document.querySelector(".cp-toaster") as HTMLElement;
const toasts = () => [
  ...document.querySelectorAll<HTMLElement>(".cp-toast-slot:not([data-cp-leaving]) .cp-toast"),
];
const gone = () => new Promise((r) => setTimeout(r, 700));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The words in `host`'s own announcer region at that politeness, once written. */
const heard = async (politeness: "polite" | "assertive", host: Element = document.body) => {
  await wait(250);
  return host.querySelector(
    `:scope > [data-cp-live-regions] > [data-cp-politeness="${politeness}"]`,
  )?.textContent;
};
const LIVE = '[aria-live], [role="status"], [role="alert"], [role="log"]';
/** Each non-empty text the page's polite region takes until `stop()`. */
const writes = () => {
  const region = document.querySelector('[data-cp-politeness="polite"]') as HTMLElement;
  const written: string[] = [];
  const watch = new MutationObserver(() => {
    if ((region.textContent ?? "") !== "") {
      written.push(region.textContent ?? "");
    }
  });
  watch.observe(region, { childList: true, characterData: true, subtree: true });
  return {
    written,
    stop: () => {
      watch.disconnect();
    },
  };
};

describe("toast in a modal removed without closing", () => {
  it("moves its sticky toast to the page, where its action still takes focus", async () => {
    const d = document.createElement("dialog");
    document.body.append(d);
    d.showModal();
    toast({ title: "3 entries removed", actions: [{ label: "Undo" }] });
    expect(stack().parentElement).toBe(d);
    d.remove();
    await wait(50);
    const undo = stack().querySelector<HTMLButtonElement>(".cp-toast-actions button");
    expect([stack().parentElement, stack().matches(":popover-open")]).toEqual([
      document.body,
      true,
    ]);
    undo?.focus();
    expect(document.activeElement).toBe(undo);
  });
});

describe("toast", () => {
  it("shows a toast in the stack, in the top layer, the toast itself no live region", () => {
    toast({ kind: "success", title: "Saved", body: "The next check uses the new interval." });
    expect(stack().matches(":popover-open")).toBe(true);
    const [t] = toasts();
    expect(t?.matches(LIVE)).toBe(false);
    expect(stack().querySelector(LIVE)).toBeNull();
    expect(t?.dataset["kind"]).toBe("success");
    expect(t?.querySelector("strong")?.textContent).toBe("Saved");
    expect(t?.querySelector("p")?.textContent).toBe("The next check uses the new interval.");
  });

  it("says a toast's words through regions in the page before they arrive, a danger assertively", async () => {
    const life = new AbortController();
    installAnnouncer({ signal: life.signal });
    await wait(250);
    const regions = new Set(document.querySelectorAll(LIVE));
    const arrived: string[] = [];
    const watch = new MutationObserver((records) => {
      for (const n of records.flatMap((r) => [...r.addedNodes])) {
        if (n instanceof Element) {
          for (const live of [n, ...n.querySelectorAll("*")].filter((x) => x.matches(LIVE))) {
            if ((live.textContent ?? "").trim() !== "") {
              arrived.push(live.outerHTML);
            }
          }
        }
      }
    });
    watch.observe(document.documentElement, { childList: true, subtree: true });
    toast({ kind: "success", title: "Saved", body: "The next check uses the new interval." });
    toast({ kind: "danger", title: "Sonarr refused the API key" });
    const polite = await heard("polite");
    const assertive = await heard("assertive");
    watch.disconnect();
    life.abort();
    expect(polite).toBe("Saved. The next check uses the new interval.");
    expect(assertive).toBe("Sonarr refused the API key");
    const pair = document.body.querySelector(":scope > [data-cp-live-regions]");
    expect([...(pair?.children ?? [])].every((r) => regions.has(r))).toBe(true);
    expect(arrived).toEqual([]);
  });

  it("says toasts raised together in turn, and an update only when its words or politeness change", async () => {
    await wait(250);
    toast({ kind: "success", title: "Copied" });
    toast({ title: "Link saved", body: "It opens the same view." });
    expect(await heard("polite")).toBe("Copied. Link saved. It opens the same view.");
    const t = toast({ title: "Checking 0 of 412 entries…", busy: true });
    expect(await heard("polite")).toBe("Checking 0 of 412 entries…");
    const region = document.querySelector('[data-cp-politeness="polite"]');
    t.update({ title: "Checking 0 of 412 entries…", busy: true });
    // announce() empties its region at once before writing, so an unchanged
    // update that was said again would leave it empty here.
    expect(region?.textContent).toBe("Checking 0 of 412 entries…");
    t.update({ title: "Checking 103 of 412 entries…", busy: true });
    expect(await heard("polite")).toBe("Checking 103 of 412 entries…");
    t.update({ kind: "danger", title: "Checking 103 of 412 entries…" });
    expect(await heard("assertive")).toBe("Checking 103 of 412 entries…");
  });

  it("says a counting toast's new title once at each count, never its buttons' words", async () => {
    const life = new AbortController();
    installAnnouncer({ signal: life.signal });
    await wait(250);
    const region = document.querySelector('[data-cp-politeness="polite"]') as HTMLElement;
    const written: string[] = [];
    const watch = new MutationObserver(() => {
      if ((region.textContent ?? "") !== "") {
        written.push(region.textContent ?? "");
      }
    });
    watch.observe(region, { childList: true, characterData: true, subtree: true });
    const actions = [{ label: "Open", keep: true }, { label: "Cancel" }];
    const buttonWords = () =>
      [...document.querySelectorAll(LIVE)].filter((r) => /Open|Cancel/u.test(r.textContent ?? ""));
    const t = toast({ title: "Checking 0 of 412 entries…", busy: true, actions });
    await wait(250);
    expect(buttonWords()).toEqual([]);
    t.update({ title: "Checking 103 of 412 entries…", busy: true, actions });
    await wait(250);
    t.update({ title: "Checking 103 of 412 entries…", busy: true, actions });
    await wait(250);
    t.update({ title: "Checking 206 of 412 entries…", busy: true, actions });
    await wait(250);
    expect(buttonWords()).toEqual([]);
    watch.disconnect();
    life.abort();
    expect(written).toEqual([
      "Checking 0 of 412 entries…",
      "Checking 103 of 412 entries…",
      "Checking 206 of 412 entries…",
    ]);
  });

  it("says only a counting toast's last count within the pause, after another source's words", async () => {
    const life = new AbortController();
    installAnnouncer({ signal: life.signal });
    await wait(250);
    const seen = writes();
    const t = toast({ title: "Checking 1 of 5", busy: true });
    announce("Import finished");
    for (const n of [2, 3, 4, 5]) {
      t.update({ title: `Checking ${String(n)} of 5`, busy: true });
    }
    await wait(250);
    seen.stop();
    life.abort();
    expect(seen.written).toEqual(["Import finished. Checking 5 of 5"]);
  });

  it("says nothing for an update to a dismissed or an evicted toast", async () => {
    const life = new AbortController();
    installAnnouncer({ signal: life.signal });
    await wait(250);
    const working = toast({ title: "Exporting", busy: true });
    const passing = toast({ title: "Copied" });
    for (const n of [1, 2, 3]) {
      toast({ title: `Pinned ${String(n)}`, sticky: true });
    }
    working.dismiss();
    await wait(250);
    const seen = writes();
    working.update({ kind: "success", title: "Export finished" });
    passing.update({ title: "Copied again" });
    await wait(250);
    seen.stop();
    life.abort();
    expect(seen.written).toEqual([]);
    expect(document.body.textContent).not.toContain("Export finished");
    expect(document.body.textContent).not.toContain("Copied again");
  });

  it("moves focus from a changed or removed action to its replacement, else to Dismiss", async () => {
    const t = toast({ title: "Removed 3 rows", actions: [{ label: "Undo", keep: true }] });
    const el = toasts()[0] as HTMLElement;
    (el.querySelector(".cp-toast-actions button") as HTMLButtonElement).focus();
    t.update({ title: "Removed 3 rows", actions: [{ label: "Undo all", keep: true }] });
    const undoAll = el.querySelector(".cp-toast-actions button");
    expect(undoAll?.textContent).toBe("Undo all");
    expect(document.activeElement).toBe(undoAll);
    t.update({ title: "Rows restored", sticky: true });
    expect(el.querySelector(".cp-toast-actions")).toBeNull();
    expect(document.activeElement).toBe(el.querySelector(".cp-toast-close"));
  });

  it("keeps focus on an action an update moves along the row, by label and occurrence", () => {
    const t = toast({ title: "Removed 3 rows", actions: [{ label: "Undo" }] });
    const el = toasts()[0] as HTMLElement;
    (el.querySelector(".cp-toast-actions button") as HTMLButtonElement).focus();
    t.update({ title: "Removed 3 rows", actions: [{ label: "Delete" }, { label: "Undo" }] });
    const row = () => [...el.querySelectorAll(".cp-toast-actions button")];
    expect(row().indexOf(document.activeElement as Element)).toBe(1);
    t.update({ title: "Removed 3 rows", actions: [{ label: "Open" }, { label: "Open" }] });
    (row()[1] as HTMLButtonElement).focus();
    t.update({
      title: "Removed 3 rows",
      actions: [{ label: "Open" }, { label: "Keep" }, { label: "Open" }],
    });
    expect(row().indexOf(document.activeElement as Element)).toBe(2);
  });

  it("drops a toast's waiting words from the politeness an update moved it off, keeping another source's", async () => {
    await wait(250);
    const polite = writes();
    const t = toast({ title: "Checking" });
    await wait(20);
    t.update({ kind: "danger", title: "Failed" });
    await wait(60);
    announce("Saved");
    expect(await heard("assertive")).toBe("Failed");
    polite.stop();
    expect(polite.written).toEqual(["Saved"]);
  });

  it("leaves focus where an action moved it when the action updates its toast", async () => {
    const elsewhere = document.createElement("button");
    elsewhere.textContent = "Elsewhere";
    document.body.append(elsewhere);
    const t = toast({
      title: "Removed 3 rows",
      actions: [
        {
          label: "Undo",
          keep: true,
          run: () => {
            elsewhere.focus();
            t.update({ title: "Rows restored", sticky: true });
          },
        },
      ],
    });
    await userEvent.click(toasts()[0]?.querySelector(".cp-toast-actions button") as HTMLElement);
    expect(document.activeElement).toBe(elsewhere);
  });

  it("is heard on a page whose own announcer has stopped", async () => {
    await wait(250);
    const life = new AbortController();
    installAnnouncer({ signal: life.signal });
    life.abort();
    toast({ title: "Copied" });
    expect(await heard("polite")).toBe("Copied");
  });

  it("makes a danger toast one that stays, led by circle-x, and a passing toast one that drains", () => {
    toast({ kind: "danger", title: "Sonarr refused the API key" });
    toast({ kind: "info", title: "The next check starts at 14:30", life: 3000 });
    const [danger, info] = toasts();
    expect(danger?.dataset["kind"]).toBe("danger");
    expect(danger?.querySelector(".cp-toast-time")).toBeNull();
    expect(danger?.querySelector<HTMLElement>(".cp-toast-lead")?.dataset["cpIcon"]).toBe(
      "circle-x",
    );
    const line = info?.querySelector<HTMLElement>(".cp-toast-time");
    expect(line?.style.getPropertyValue("--cp-toast-life")).toBe("3000ms");
  });

  it("leaves when its time runs out", async () => {
    toast({ title: "Copied" });
    toasts()[0]?.querySelector(".cp-toast-time")?.dispatchEvent(new AnimationEvent("animationend"));
    await gone();
    expect(toasts()).toHaveLength(0);
  });

  it("dismisses on a press anywhere on it but its own buttons", async () => {
    const undone: string[] = [];
    toast({
      title: "3 entries removed",
      actions: [{ label: "Undo", run: () => undone.push("undo"), keep: true }],
    });
    const t = toasts()[0] as HTMLElement;
    await userEvent.click(t.querySelector(".cp-toast-actions button") as HTMLElement);
    expect(undone).toEqual(["undo"]);
    expect(toasts()).toHaveLength(1);
    // The live region says the same words, so an element's own text locator can match both.
    await page
      .getByRole("region", { name: "Notifications" })
      .getByText("3 entries removed")
      .click();
    await gone();
    expect(toasts()).toHaveLength(0);
  });

  it("dismisses on its close button", async () => {
    toast({ kind: "danger", title: "Radarr is offline" });
    await userEvent.click(toasts()[0]?.querySelector(".cp-toast-close") as HTMLElement);
    await gone();
    expect(toasts()).toHaveLength(0);
  });

  it("keeps a toast with an action until dismissed, and runs and closes on a plain action", async () => {
    let ran = false;
    toast({ title: "3 entries removed", actions: [{ label: "Undo", run: () => (ran = true) }] });
    expect(toasts()[0]?.querySelector(".cp-toast-time")).toBeNull();
    await userEvent.click(toasts()[0]?.querySelector(".cp-toast-actions button") as HTMLElement);
    expect(ran).toBe(true);
    await gone();
    expect(toasts()).toHaveLength(0);
  });

  it("turns a working toast into its outcome, which then drains", () => {
    const t = toast({ title: "Checking 0 of 412 entries…", busy: true });
    const el = toasts()[0] as HTMLElement;
    expect(el.querySelector(".cp-loader")).not.toBeNull();
    expect(el.querySelector(".cp-toast-time")).toBeNull();
    t.update({
      kind: "success",
      title: "Check finished",
      body: "33 entries have a better release.",
    });
    expect(el.dataset["kind"]).toBe("success");
    expect(el.querySelector(".cp-loader")).toBeNull();
    expect(el.querySelector(".cp-toast-time")).not.toBeNull();
    expect(el.querySelector("strong")?.textContent).toBe("Check finished");
  });

  it("counts a working toast in place, its loader and focused button kept", async () => {
    const ran: string[] = [];
    const actions = (n: number) => [
      { label: "Open", keep: true, run: () => ran.push(`open ${String(n)}`) },
      { label: "Cancel" },
    ];
    const t = toast({ title: "Checking 0 of 412 entries…", busy: true, actions: actions(0) });
    const el = toasts()[0] as HTMLElement;
    const loader = el.querySelector(".cp-loader");
    const open = el.querySelector<HTMLButtonElement>(".cp-toast-actions button");
    open?.focus();
    t.update({ title: "Checking 103 of 412 entries…", busy: true, actions: actions(103) });
    expect(el.querySelector("strong")?.textContent).toBe("Checking 103 of 412 entries…");
    expect(el.querySelector(".cp-loader")).toBe(loader);
    expect(el.querySelector(".cp-toast-actions button")).toBe(open);
    expect(document.activeElement).toBe(open);
    await userEvent.click(open as HTMLElement);
    expect(ran).toEqual(["open 103"]);
    t.update({
      kind: "success",
      title: "Check finished",
      body: "33 entries have a better release.",
    });
    expect(el.querySelector(".cp-toast-actions")).toBeNull();
    expect([...el.querySelectorAll(".cp-toast-text > *")].map((n) => n.tagName)).toEqual([
      "STRONG",
      "P",
    ]);
  });

  it("keeps a selection in a body that an update leaves unchanged", () => {
    const body = "Verdicts may be up to an hour old.";
    const t = toast({ title: "Checking 0 of 412 entries…", body, busy: true });
    const p = (toasts()[0] as HTMLElement).querySelector("p") as HTMLElement;
    getSelection()?.selectAllChildren(p);
    t.update({ title: "Checking 103 of 412 entries…", body, busy: true });
    expect(String(getSelection())).toBe(body);
    getSelection()?.removeAllRanges();
  });

  it("shows four at most, the oldest passing one making room", () => {
    toast({ kind: "danger", title: "kept" });
    for (const n of [1, 2, 3, 4]) {
      toast({ title: `passing ${String(n)}` });
    }
    expect(toasts().map((t) => t.querySelector("strong")?.textContent)).toEqual([
      "kept",
      "passing 2",
      "passing 3",
      "passing 4",
    ]);
  });

  it("stays readable, pressable and heard inside a modal dialog that opens, and comes back out as it closes", async () => {
    await wait(250);
    toast({ title: "first" });
    const d = document.createElement("dialog");
    document.body.append(d);
    d.showModal();
    toast({ title: "second" });
    const box = toasts()[1]?.getBoundingClientRect();
    const top = document.elementFromPoint((box?.left ?? 0) + 4, (box?.top ?? 0) + 4);
    expect(stack().contains(top)).toBe(true);
    expect(stack().parentElement).toBe(d);
    // The first toast's words, not yet written when the dialog made the page
    // inert, are said from the dialog with the second's.
    expect(await heard("polite", d)).toBe("first. second");
    const closed = new Promise((r) => {
      d.addEventListener("toggle", (e) => {
        if ((e as ToggleEvent).newState === "closed") {
          r(null);
        }
      });
    });
    d.close();
    await closed;
    expect(stack().parentElement).toBe(document.body);
    expect(stack().matches(":popover-open")).toBe(true);
  });
});

describe("toast in modal dialogs", () => {
  it("lives in the modal opened last when sibling dialogs open in reverse order", async () => {
    toast({ title: "first" });
    const a = document.createElement("dialog");
    const b = document.createElement("dialog");
    document.body.append(a, b);
    b.showModal();
    a.showModal();
    toast({ title: "second" });
    await wait(50);
    expect(stack().parentElement).toBe(a);
  });
});

describe("toast focus as a focused toast leaves", () => {
  const control = (tag: "button" | "main", label = "") => {
    const el = document.createElement(tag);
    el.textContent = label;
    document.body.append(el);
    return el;
  };
  const firstButton = (t: HTMLElement | undefined) => t?.querySelector("button") as HTMLElement;

  it.each([
    ["Undo", ".cp-toast-actions button"],
    ["Dismiss", ".cp-toast-close"],
  ])("returns focus to the control that raised it when %s is pressed by key", async (_, which) => {
    const remove = control("button", "Remove");
    remove.focus();
    toast({ title: "3 entries removed", actions: [{ label: "Undo" }] });
    const t = toasts()[0] as HTMLElement;
    (t.querySelector(which) as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement).toBe(remove);
    // The leaving toast takes no focus back while it slides out.
    await userEvent.tab();
    expect(t.contains(document.activeElement)).toBe(false);
  });

  it("moves focus to the next toast's first button, else the one before", async () => {
    control("button", "Remove").focus();
    toast({ title: "first removed", actions: [{ label: "Undo first" }] });
    toast({ title: "second removed", actions: [{ label: "Undo second" }] });
    toast({ kind: "danger", title: "Radarr is offline" });
    const [first, second, third] = toasts();
    firstButton(second).focus();
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement).toBe(firstButton(third));
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement).toBe(firstButton(first));
  });

  it("moves focus to the main region when the control focused before has gone", async () => {
    const main = control("main");
    const remove = control("button", "Remove");
    remove.focus();
    toast({ title: "3 entries removed", actions: [{ label: "Undo" }] });
    firstButton(toasts()[0]).focus();
    remove.remove();
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement).toBe(main);
  });

  it("moves focus to the main region when nothing was focused before", async () => {
    const main = control("main");
    toast({ title: "3 entries removed", actions: [{ label: "Undo" }] });
    firstButton(toasts()[0]).focus();
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement).toBe(main);
  });

  it("moves focus to the modal dialog the stack sits in when the control in it has gone", async () => {
    control("main");
    const d = document.createElement("dialog");
    const remove = document.createElement("button");
    remove.textContent = "Remove";
    d.append(remove);
    document.body.append(d);
    d.showModal();
    remove.focus();
    toast({ title: "3 entries removed", actions: [{ label: "Undo" }] });
    firstButton(toasts()[0]).focus();
    remove.remove();
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement).toBe(d);
  });

  it("moves focus to the modal dialog the stack sits in when nothing was focused before", async () => {
    control("main");
    const d = document.createElement("dialog");
    d.textContent = "Import finished";
    document.body.append(d);
    d.showModal();
    (document.activeElement as HTMLElement).blur();
    toast({ title: "3 entries removed", actions: [{ label: "Undo" }] });
    firstButton(toasts()[0]).focus();
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement).toBe(d);
  });

  it("leaves focus where an action put it", async () => {
    control("button", "Remove").focus();
    const field = document.createElement("input");
    document.body.append(field);
    toast({ title: "Name kept", actions: [{ label: "Rename", run: () => field.focus() }] });
    firstButton(toasts()[0]).focus();
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement).toBe(field);
  });
});
