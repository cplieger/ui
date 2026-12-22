import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { DUR, EASE } from "../../foundations/motion/motion.js";
import { announce, installAnnouncer } from "../announce/announce.js";
import { useSystemSheet } from "../../system/test-helpers/css.js";
import { reported } from "../test-helpers/reported.js";
import { configureToasts, toast } from "./toast.js";

afterEach(async () => {
  vi.unstubAllGlobals();
  configureToasts({});
  Reflect.deleteProperty(document, "visibilityState");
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
/** Each non-empty text the page's region at that politeness takes until `stop()`. */
const writes = (politeness: "polite" | "assertive" = "polite") => {
  const region = document.querySelector(`[data-cp-politeness="${politeness}"]`) as HTMLElement;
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
    const t = toast({ title: "Removed 1 row" });
    expect(await heard("polite")).toBe("Removed 1 row");
    const region = document.querySelector('[data-cp-politeness="polite"]');
    t.update({ title: "Removed 1 row" });
    // announce() empties its region at once before writing, so an unchanged
    // update that was said again would leave it empty here.
    expect(region?.textContent).toBe("Removed 1 row");
    t.update({ title: "Removed 2 rows" });
    expect(await heard("polite")).toBe("Removed 2 rows");
    t.update({ kind: "danger", title: "Removed 2 rows" });
    expect(await heard("assertive")).toBe("Removed 2 rows");
  });

  it("says a toast's new title once at each change, never its buttons' words", async () => {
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
    const actions = [{ label: "Undo", keep: true }, { label: "Open trash" }];
    const buttonWords = () =>
      [...document.querySelectorAll(LIVE)].filter((r) => /Undo|trash/u.test(r.textContent ?? ""));
    const t = toast({ title: "Removed 1 row", actions });
    await wait(250);
    expect(buttonWords()).toEqual([]);
    t.update({ title: "Removed 2 rows", actions });
    await wait(250);
    t.update({ title: "Removed 2 rows", actions });
    await wait(250);
    t.update({ title: "Removed 3 rows", actions });
    await wait(250);
    expect(buttonWords()).toEqual([]);
    watch.disconnect();
    life.abort();
    expect(written).toEqual(["Removed 1 row", "Removed 2 rows", "Removed 3 rows"]);
  });

  it("says only a toast's last words within the pause, after another source's words", async () => {
    const life = new AbortController();
    installAnnouncer({ signal: life.signal });
    await wait(250);
    const seen = writes();
    const t = toast({ title: "Removed 1 row" });
    announce("Import finished");
    for (const n of [2, 3, 4, 5]) {
      t.update({ title: `Removed ${String(n)} rows` });
    }
    await wait(250);
    seen.stop();
    life.abort();
    expect(seen.written).toEqual(["Import finished. Removed 5 rows"]);
  });

  it("says a working toast as it starts and at its outcome, never its counts", async () => {
    const life = new AbortController();
    installAnnouncer({ signal: life.signal });
    await wait(250);
    const polite = writes();
    const assertive = writes("assertive");
    const t = toast({ title: "Checking 0 of 412 entries…", busy: true });
    await wait(250);
    const shown = () => toasts()[0]?.querySelector("strong")?.textContent;
    for (const n of [103, 206, 309]) {
      t.update({
        title: `Checking ${String(n)} of 412 entries…`,
        body: `${String(n)} checked`,
        busy: true,
      });
      expect(shown()).toBe(`Checking ${String(n)} of 412 entries…`);
      await wait(150);
    }
    await wait(250);
    expect(polite.written).toEqual(["Checking 0 of 412 entries…"]);
    t.update({
      kind: "success",
      title: "Check finished",
      body: "33 entries have a better release.",
    });
    await wait(250);
    polite.stop();
    assertive.stop();
    life.abort();
    expect(polite.written).toEqual([
      "Checking 0 of 412 entries…",
      "Check finished. 33 entries have a better release.",
    ]);
    expect(assertive.written).toEqual([]);
  });

  it("says a working toast's outcome in the words it first showed, after counts in its body", async () => {
    const life = new AbortController();
    installAnnouncer({ signal: life.signal });
    await wait(250);
    const t = toast({ title: "Library sync", busy: true });
    await wait(250);
    const seen = writes();
    t.update({ title: "Library sync", body: "12 of 40", busy: true });
    await wait(250);
    t.update({ kind: "success", title: "Library sync" });
    await wait(250);
    seen.stop();
    life.abort();
    expect(seen.written).toEqual(["Library sync"]);
  });

  it("says an update that makes a toast working, and not its next counts", async () => {
    const life = new AbortController();
    installAnnouncer({ signal: life.signal });
    await wait(250);
    const t = toast({ title: "Export queued" });
    await wait(250);
    const seen = writes();
    t.update({ title: "Exporting 0 of 40", busy: true });
    await wait(250);
    t.update({ title: "Exporting 20 of 40", busy: true });
    await wait(250);
    seen.stop();
    life.abort();
    expect(seen.written).toEqual(["Exporting 0 of 40"]);
  });

  it("says a working update that makes it a danger toast, assertively, and not its next counts", async () => {
    const life = new AbortController();
    installAnnouncer({ signal: life.signal });
    await wait(250);
    const t = toast({ title: "Checking 103 of 412 entries…", busy: true });
    await wait(250);
    const polite = writes();
    const assertive = writes("assertive");
    t.update({ kind: "danger", title: "Sonarr stopped answering", busy: true });
    await wait(250);
    t.update({ kind: "danger", title: "Sonarr stopped answering, retry 2 of 3", busy: true });
    await wait(250);
    polite.stop();
    assertive.stop();
    life.abort();
    expect(assertive.written).toEqual(["Sonarr stopped answering"]);
    expect(polite.written).toEqual([]);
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

  it.each([
    [false, DUR.medium, ["opacity", "translate"]],
    [true, DUR.exit, ["opacity"]],
  ])(
    "leaves easing in on the motion tokens, only fading under reduced motion: %s",
    (reduce, duration, props) => {
      vi.stubGlobal("matchMedia", (q: string) => ({
        matches: reduce && q.includes("reduce"),
      }));
      const { dismiss } = toast({ kind: "danger", title: "Radarr is offline" });
      const t = toasts()[0] as HTMLElement;
      dismiss();
      const effect = t.getAnimations()[0]?.effect as KeyframeEffect | undefined;
      const end = effect?.getKeyframes().at(-1) ?? {};
      const easing = document.createElement("i").animate([], { easing: EASE.in }).effect;
      expect(["opacity", "translate"].filter((k) => k in end)).toEqual(props);
      expect([effect?.getTiming().duration, effect?.getTiming().easing]).toEqual([
        duration,
        easing?.getTiming().easing,
      ]);
    },
  );

  describe("with the stylesheet", () => {
    useSystemSheet();

    it("closes a leaving toast's row on the medium token, then removes it", async () => {
      const { dismiss } = toast({ kind: "danger", title: "Radarr is offline" });
      const slot = document.querySelector(".cp-toast-slot") as HTMLElement;
      dismiss();
      await expect.poll(() => slot.hasAttribute("data-cp-closing")).toBe(true);
      expect(slot.getAnimations()).toHaveLength(1);
      const row = slot.getAnimations()[0] as CSSTransition;
      const out = document.createElement("i").animate([], { easing: EASE.out }).effect;
      expect([
        row.transitionProperty,
        row.effect?.getTiming().duration,
        row.effect?.getTiming().easing,
      ]).toEqual(["grid-template-rows", DUR.medium, out?.getTiming().easing]);
      row.finish();
      await expect.poll(() => slot.isConnected).toBe(false);
    });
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
    expect(el.querySelector(".cp-loader")?.getAttribute("data-size")).toBe("ui");
    expect(el.querySelector(".cp-toast-time")).toBeNull();
    t.update({
      kind: "success",
      title: "Check finished",
      body: "33 entries have a better release.",
    });
    expect(el.dataset["kind"]).toBe("success");
    expect(el.querySelector(".cp-loader")).toBeNull();
    expect(el.querySelector(".cp-toast-lead")?.hasAttribute("data-size")).toBe(false);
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
    // The stack follows a dialog's toggle in a document capture listener, ahead of this one.
    const shown = new Promise((r) => {
      a.addEventListener("toggle", r, { once: true });
    });
    b.showModal();
    a.showModal();
    toast({ title: "second" });
    await shown;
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

/** The person's attention as the page reads it: its focus and whether the
 *  page is visible. */
const attention = (focused: boolean, visible = true) => {
  vi.spyOn(document, "hasFocus").mockReturnValue(focused);
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => (visible ? "visible" : "hidden"),
  });
};
const titles = () => toasts().map((t) => t.querySelector("strong")?.textContent);

describe("shown", () => {
  it("reads page for a toast in the page, and none under browser-only while looking", () => {
    attention(true);
    expect(toast({ title: "Saved" }).shown).toBe("page");
    expect(toast({ title: "Session 2 rang", surface: "browser-only" }).shown).toBe("none");
    expect(titles()).toEqual(["Saved"]);
  });

  it("takes looking as focused and visible by default, and as visible alone when configured", () => {
    const here = { title: "Build 7 failed", here: () => true };
    attention(false);
    expect(toast(here).shown).toBe("page");
    attention(true, false);
    expect(toast(here).shown).toBe("page");
    attention(true);
    expect(toast(here).shown).toBe("none");
    configureToasts({ looking: "visible" });
    attention(false);
    expect(toast(here).shown).toBe("none");
    attention(false, false);
    expect(toast(here).shown).toBe("page");
  });

  it("asks a looking function at each raise, its answer over focus", () => {
    let answer = false;
    configureToasts({ looking: () => answer });
    attention(true);
    const here = { title: "Build 7 failed", here: () => true };
    expect(toast(here).shown).toBe("page");
    answer = true;
    attention(false, false);
    expect(toast(here).shown).toBe("none");
  });

  it("reads a throwing looking function as away and reports it", () => {
    const errors = reported();
    const boom = new Error("no answer");
    configureToasts({
      looking: () => {
        throw boom;
      },
    });
    attention(true);
    expect(toast({ title: "Build 7 failed", here: () => true }).shown).toBe("page");
    expect(errors).toEqual([boom]);
  });

  it("shows a page toast to a person the looking function calls away", () => {
    configureToasts({ looking: () => false });
    expect(toast({ title: "Saved", surface: "page" }).shown).toBe("page");
    expect(titles()).toEqual(["Saved"]);
  });

  it("sets the whole configuration at each call, an option left out back to its default", () => {
    configureToasts({ looking: "visible" });
    configureToasts({ icon: "/icon-192.png" });
    attention(false);
    expect(toast({ title: "Build 7 failed", here: () => true }).shown).toBe("page");
  });
});

describe("here", () => {
  it("raises nothing for a looking person on the subject's screen, its handle doing nothing", () => {
    attention(true);
    const t = toast({ title: "Session 2 rang", here: () => true });
    expect(t.shown).toBe("none");
    t.update({ title: "Session 2 rang again" });
    t.dismiss();
    expect(toasts()).toHaveLength(0);
    expect(document.querySelector(".cp-toaster")).toBeNull();
  });

  it("raises in the page when it answers false", () => {
    attention(true);
    expect(toast({ title: "Session 2 rang", here: () => false }).shown).toBe("page");
    expect(titles()).toEqual(["Session 2 rang"]);
  });

  it("is not asked for a person who is away", () => {
    attention(false);
    const here = vi.fn(() => true);
    expect(toast({ title: "Session 2 rang", here }).shown).toBe("page");
    expect(here).not.toHaveBeenCalled();
  });

  it("raises a toast whose here throws, and reports it", () => {
    const errors = reported();
    const boom = new Error("no screen");
    attention(true);
    const t = toast({
      title: "Session 2 rang",
      here: () => {
        throw boom;
      },
    });
    expect(t.shown).toBe("page");
    expect(errors).toEqual([boom]);
  });
});

describe("once", () => {
  it("raises a key's second toast nowhere", () => {
    const first = toast({ title: "Notice 41", once: "once-repeat" });
    const second = toast({ title: "Notice 41 again", once: "once-repeat" });
    expect([first.shown, second.shown]).toEqual(["page", "none"]);
    second.dismiss();
    second.update({ title: "Notice 41 changed" });
    expect(titles()).toEqual(["Notice 41"]);
  });

  it("records the key when the raise shows nowhere", () => {
    attention(true);
    toast({ title: "Session 2 rang", once: "once-nowhere", here: () => true });
    expect(toast({ title: "Session 2 rang", once: "once-nowhere" }).shown).toBe("none");
    expect(toasts()).toHaveLength(0);
  });

  it("remembers the last 256 keys, the 257th evicting the first", () => {
    attention(true);
    for (let n = 0; n <= 256; n++) {
      toast({ title: `Notice ${String(n)}`, once: `once-k${String(n)}`, surface: "browser-only" });
    }
    expect(toast({ title: "Notice 0", once: "once-k0" }).shown).toBe("page");
    expect(toast({ title: "Notice 2", once: "once-k2" }).shown).toBe("none");
    expect(toast({ title: "Notice 256", once: "once-k256" }).shown).toBe("none");
    expect(titles()).toEqual(["Notice 0"]);
  });

  it("is checked before the subject, so a repeat leaves the subject's toast alone", () => {
    toast({ title: "Run 3 waits", subject: "run-3", once: "once-run-3a" });
    expect(toast({ title: "Run 3 asks", subject: "run-3", once: "once-run-3a" }).shown).toBe(
      "none",
    );
    expect(titles()).toEqual(["Run 3 waits"]);
  });
});

describe("subject", () => {
  it("updates the subject's open toast in place, one in the stack, and returns its handle", async () => {
    const first = toast({ title: "1 check failed", subject: "checks" });
    const el = toasts()[0];
    const again = toast({
      title: "2 checks failed",
      body: "Sonarr and Radarr.",
      subject: "checks",
    });
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]).toBe(el);
    expect(el?.querySelector("p")?.textContent).toBe("Sonarr and Radarr.");
    expect(titles()).toEqual(["2 checks failed"]);
    expect(again.shown).toBe("page");
    again.dismiss();
    expect(toasts()).toHaveLength(0);
    first.update({ title: "3 checks failed" });
    await gone();
    expect(document.body.textContent).not.toContain("3 checks failed");
  });

  it("is said again when the replacement's words change", async () => {
    await wait(250);
    toast({ title: "1 check failed", subject: "said" });
    expect(await heard("polite")).toBe("1 check failed");
    toast({ title: "2 checks failed", subject: "said" });
    expect(await heard("polite")).toBe("2 checks failed");
  });

  it("raises a new toast once the subject's toast is leaving", () => {
    const first = toast({ title: "1 check failed", subject: "left" });
    const el = toasts()[0];
    first.dismiss();
    toast({ title: "2 checks failed", subject: "left" });
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]).not.toBe(el);
    expect(titles()).toEqual(["2 checks failed"]);
  });

  it("keeps a toast per subject, and none for a toast without one", () => {
    toast({ title: "Run 1 waits", subject: "run-1" });
    toast({ title: "Run 2 waits", subject: "run-2" });
    toast({ title: "Copied" });
    toast({ title: "Copied" });
    toast({ title: "Run 1 asks", subject: "run-1" });
    expect(titles()).toEqual(["Run 1 asks", "Run 2 waits", "Copied", "Copied"]);
  });
});

describe("open", () => {
  // The announcer's regions say the same words, so a locator by text can
  // match two elements once they are heard.
  const byTestId = (el: Element | null) => {
    (el as HTMLElement).dataset["testid"] = "pressed";
    return page.getByTestId("pressed");
  };
  const opener = (more: Partial<Parameters<typeof toast>[0]> = {}) => {
    const opened = vi.fn();
    toast({ title: "Build 7 failed", body: "2 tests failed.", open: opened, ...more });
    const t = toasts()[0] as HTMLElement;
    return { opened, t, button: t.querySelector<HTMLButtonElement>("button.cp-toast-open") };
  };

  it("draws the title as a button, the title's words its name", () => {
    const { t, button } = opener();
    expect(button?.type).toBe("button");
    expect(button?.closest("strong")).toBe(t.querySelector("strong"));
    expect(t.querySelector("strong")?.textContent).toBe("Build 7 failed");
    expect(page.elementLocator(t).getByRole("button", { name: "Build 7 failed" }).query()).toBe(
      button,
    );
  });

  it("runs open and closes the toast on a press on its title", async () => {
    const { opened, button } = opener();
    await userEvent.click(button as HTMLElement);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(toasts()).toHaveLength(0);
  });

  it("runs open and closes the toast on Enter on its title", async () => {
    const { opened, button } = opener();
    button?.focus();
    await userEvent.keyboard("{Enter}");
    expect(opened).toHaveBeenCalledTimes(1);
    expect(toasts()).toHaveLength(0);
  });

  it("runs open and closes the toast on a press on its body", async () => {
    const { opened, t } = opener();
    await userEvent.click(byTestId(t.querySelector("p")));
    expect(opened).toHaveBeenCalledTimes(1);
    expect(toasts()).toHaveLength(0);
  });

  it("does not run open on a press on an action or on Dismiss", async () => {
    const { opened, t } = opener({ actions: [{ label: "Retry", keep: true }] });
    await userEvent.click(t.querySelector(".cp-toast-actions button") as HTMLElement);
    expect(toasts()).toHaveLength(1);
    await userEvent.click(t.querySelector(".cp-toast-close") as HTMLElement);
    expect(opened).not.toHaveBeenCalled();
    expect(toasts()).toHaveLength(0);
  });

  it("closes the toast when open throws, and reports it", async () => {
    const errors = reported();
    const boom = new Error("no route");
    const { button } = opener({
      open: () => {
        throw boom;
      },
    });
    await userEvent.click(button as HTMLElement);
    expect(errors).toEqual([boom]);
    expect(toasts()).toHaveLength(0);
  });

  it("runs the open its last raise or update gave, and drops the button with it", async () => {
    const later = vi.fn();
    const { opened, t } = opener({ subject: "build-7" });
    toast({ title: "Build 7 failed again", subject: "build-7", open: later });
    await userEvent.click(t.querySelector("button.cp-toast-open") as HTMLElement);
    expect([opened.mock.calls.length, later.mock.calls.length]).toEqual([0, 1]);
    const plain = toast({ title: "Build 8 failed", open: later });
    const el = toasts().at(-1) as HTMLElement;
    plain.update({ title: "Build 8 failed twice" });
    expect(el.querySelector("button.cp-toast-open")).toBeNull();
    expect(el.querySelector("strong")?.textContent).toBe("Build 8 failed twice");
  });

  it("runs open once, a click on the leaving toast doing nothing", () => {
    const { opened, t } = opener();
    t.click();
    t.click();
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it("keeps the title plain without open, and a press dismisses", async () => {
    toast({ title: "Copied" });
    const t = toasts()[0] as HTMLElement;
    expect(t.querySelector(".cp-toast-open")).toBeNull();
    await userEvent.click(byTestId(t.querySelector("strong")));
    expect(toasts()).toHaveLength(0);
  });
});
