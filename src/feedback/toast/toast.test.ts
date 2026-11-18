import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { installAnnouncer } from "../announce/announce.js";
import { toast } from "./toast.js";

afterEach(() => {
  for (const d of document.querySelectorAll("dialog")) {
    d.close();
  }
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
    await userEvent.click(t.querySelector("strong") as HTMLElement);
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
