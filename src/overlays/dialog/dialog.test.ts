import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { closeDialog, holdDialog, installDialogs, stopDialogExit } from "./dialog.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  for (const d of document.querySelectorAll("dialog")) {
    d.close();
  }
  document.body.replaceChildren();
});

function dialog(
  attrs: Record<string, string> = {},
  inner = "",
  into: ParentNode = document.body,
): HTMLDialogElement {
  const d = document.createElement("dialog");
  d.className = "cp-dialog";
  // A box well inside the window, so a press at its corner is outside it.
  Object.assign(d.style, { inlineSize: "300px", blockSize: "200px", padding: "0", margin: "auto" });
  for (const [k, v] of Object.entries(attrs)) {
    d.setAttribute(k, v);
  }
  d.innerHTML = inner;
  into.append(d);
  return d;
}

/** Counts each time `attr` is set on `d` from absent. */
function sets(d: HTMLDialogElement, attr: string): () => number {
  let n = 0;
  const count = (records: MutationRecord[]): void => {
    n += records.filter((r) => r.oldValue === null).length;
  };
  const watch = new MutationObserver(count);
  watch.observe(d, { attributeFilter: [attr], attributeOldValue: true });
  return () => {
    count(watch.takeRecords());
    return n;
  };
}

/** Counts each refusal: the attribute that plays the shake, set again. */
const refusals = (d: HTMLDialogElement): (() => number) => sets(d, "data-cp-refused");

// A dialog's exit ends on an animation frame, which a busy machine can hold past any fixed wait.
const settled = async () => {
  await Promise.allSettled(document.getAnimations().map((a) => a.finished));
  await new Promise((r) => setTimeout(r, 0));
};
// announce writes its words after a 100ms gap; a timer set later with an equal or longer
// timeout runs after it (https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html#timers).
const said = () => new Promise((r) => setTimeout(r, 150));
// What `open` reads as `d` closes: a close waits for the exit, which a loaded
// engine can stretch past any fixed wait.
const closing = (d: HTMLDialogElement) =>
  new Promise<boolean>((r) => {
    d.addEventListener("close", () => r(d.open), { once: true });
  });

describe("installDialogs", () => {
  it("closes a dialog marked closedby=any on a press that starts and ends outside it", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog({ closedby: "any" }, "<p>Hi</p>");
    d.showModal();
    const shut = closing(d);
    await userEvent.click(document.body, { position: { x: 5, y: 5 } });
    expect(await shut).toBe(false);
  });

  it("keeps a dialog open for a press inside it", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog({ closedby: "any" }, "<p>Hi</p>");
    d.showModal();
    await userEvent.click(d.querySelector("p") as HTMLElement);
    await settled();
    expect(d.open).toBe(true);
  });

  it("shakes a dialog holding typed changes instead of closing it, and closes it once they are gone", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog({ "data-keep-typed": "" }, '<input value="Sonarr">');
    d.showModal();
    const field = d.querySelector("input") as HTMLInputElement;
    field.value = "Sonarr 4K";
    await userEvent.click(document.body, { position: { x: 5, y: 5 } });
    expect(d.open).toBe(true);
    expect(d.hasAttribute("data-cp-refused")).toBe(true);
    field.value = "Sonarr";
    const shut = closing(d);
    await userEvent.click(document.body, { position: { x: 5, y: 5 } });
    expect(await shut).toBe(false);
  });

  it("says to a screen reader that typed changes are still there when it refuses a press outside", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog({ "data-keep-typed": "" }, '<input value="Sonarr">');
    d.showModal();
    (d.querySelector("input") as HTMLInputElement).value = "Sonarr 4K";
    await userEvent.click(document.body, { position: { x: 5, y: 5 } });
    await said();
    expect(d.querySelector('[aria-live="polite"]')?.textContent).toBe(
      "Your changes are still here. Save them, or cancel to drop them.",
    );
  });

  it("says a held dialog's words each time it refuses, and nothing without them", async () => {
    installDialogs({ signal: life.signal });
    const quiet = dialog({}, '<button type="button">Done</button>');
    holdDialog(quiet, () => true, { signal: life.signal });
    quiet.showModal();
    (quiet.querySelector("button") as HTMLButtonElement).focus();
    await userEvent.keyboard("{Escape}");
    await said();
    expect(quiet.querySelector('[aria-live="polite"]')?.textContent ?? "").toBe("");
    quiet.remove();
    const d = dialog({}, '<button type="button">Done</button>');
    holdDialog(d, () => true, { say: "Copy it first.", signal: life.signal });
    d.showModal();
    (d.querySelector("button") as HTMLButtonElement).focus();
    await userEvent.keyboard("{Escape}");
    await said();
    expect(d.querySelector('[aria-live="polite"]')?.textContent).toBe("Copy it first.");
  });

  it("keeps a held dialog open on Escape and a press outside, shaking it, and closes it once released", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog({ closedby: "any" }, '<button type="button" id="done">Done</button>');
    let held = true;
    holdDialog(d, () => held, { signal: life.signal });
    d.showModal();
    (d.querySelector("#done") as HTMLButtonElement).focus();
    await userEvent.keyboard("{Escape}");
    await settled();
    expect(d.open).toBe(true);
    expect(d.hasAttribute("data-cp-refused")).toBe(true);
    await userEvent.click(document.body, { position: { x: 5, y: 5 } });
    await settled();
    expect(d.open).toBe(true);
    held = false;
    const shut = closing(d);
    await userEvent.keyboard("{Escape}");
    expect(await shut).toBe(false);
  });

  it("closes a held dialog when the person chooses to, by a close command", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog({}, "");
    d.id = "held";
    const done = document.createElement("button");
    done.type = "button";
    done.setAttribute("commandfor", "held");
    done.setAttribute("command", "close");
    done.textContent = "Done";
    d.append(done);
    holdDialog(d, () => true, { signal: life.signal });
    d.showModal();
    const shut = closing(d);
    await userEvent.click(done);
    expect(await shut).toBe(false);
  });

  it("refuses a close request on a held dialog that opened before the listeners and the hold", async () => {
    const d = dialog({}, '<button type="button">Done</button>');
    d.showModal();
    installDialogs({ signal: life.signal });
    holdDialog(d, () => true, { signal: life.signal });
    const refused = refusals(d);
    d.requestClose();
    await settled();
    expect([d.open, refused()]).toEqual([true, 1]);
  });

  it("leaves Escape on a dialog marked data-cp-own-close to its own script, which closes it with its exit", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog({ "data-cp-own-close": "" }, '<button type="button">Keep</button>');
    let asked = 0;
    let refuse = true;
    d.addEventListener("cancel", (e) => {
      e.preventDefault();
      asked += 1;
      if (!refuse) {
        closeDialog(d, "route");
      }
    });
    d.showModal();
    (d.querySelector("button") as HTMLButtonElement).focus();
    await userEvent.keyboard("{Escape}");
    await settled();
    expect([d.open, asked, d.contains(document.activeElement)]).toEqual([true, 1, true]);
    await userEvent.keyboard("{Escape}");
    await settled();
    expect([d.open, asked]).toEqual([true, 2]);
    refuse = false;
    const shut = closing(d);
    await userEvent.keyboard("{Escape}");
    expect(await shut).toBe(false);
    expect([asked, d.returnValue]).toEqual([3, "route"]);
  });

  it("closes a dialog marked data-cp-own-close with its exit on Escape when no listener refuses", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog({ "data-cp-own-close": "" }, '<button type="button">Keep</button>');
    const leaving = sets(d, "data-cp-leaving");
    const exits = CSS.supports("overlay", "auto") ? 0 : 1;
    d.showModal();
    (d.querySelector("button") as HTMLButtonElement).focus();
    const shut = closing(d);
    await userEvent.keyboard("{Escape}");
    expect(await shut).toBe(false);
    expect(leaving()).toBe(exits);
  });

  it("still refuses a close request on a held dialog marked data-cp-own-close", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog({ "data-cp-own-close": "" }, '<button type="button">Keep</button>');
    holdDialog(d, () => true, { signal: life.signal });
    const refused = refusals(d);
    d.showModal();
    d.requestClose();
    await settled();
    expect([d.open, refused()]).toEqual([true, 1]);
  });

  /** A marked dialog with a close command and a dialog form, whose cancel
   *  listener counts each request and closes it with "route" once `go` is true. */
  function owned(attrs: Record<string, string> = {}): {
    d: HTMLDialogElement;
    command: HTMLButtonElement;
    submit: HTMLButtonElement;
    asked: () => number;
    go: (on: boolean) => void;
  } {
    const d = dialog(
      { id: "own", "data-cp-own-close": "", ...attrs },
      '<button type="button" commandfor="own" command="close">Close</button>' +
        '<form method="dialog"><button value="sent">Send</button></form>',
    );
    let asked = 0;
    let go = false;
    d.addEventListener("cancel", (e) => {
      e.preventDefault();
      asked += 1;
      if (go) {
        closeDialog(d, "route");
      }
    });
    return {
      d,
      command: d.querySelector("[command]") as HTMLButtonElement,
      submit: d.querySelector("form button") as HTMLButtonElement,
      asked: () => asked,
      go: (on) => {
        go = on;
      },
    };
  }

  it("leaves a close command and a dialog form on a dialog marked data-cp-own-close to its own cancel listener", async () => {
    installDialogs({ signal: life.signal });
    const { d, command, submit, asked } = owned();
    d.showModal();
    await userEvent.click(command);
    await settled();
    expect([d.open, asked()]).toEqual([true, 1]);
    await userEvent.click(submit);
    await settled();
    expect([d.open, asked()]).toEqual([true, 2]);
  });

  it("closes a marked dialog with its exit once its cancel listener closes it, from a close command and a dialog form", async () => {
    installDialogs({ signal: life.signal });
    const { d, command, submit, asked, go } = owned();
    const leaving = sets(d, "data-cp-leaving");
    const exits = CSS.supports("overlay", "auto") ? 0 : 1;
    go(true);
    d.showModal();
    let shut = closing(d);
    await userEvent.click(command);
    expect(await shut).toBe(false);
    expect([asked(), d.returnValue, leaving()]).toEqual([1, "route", exits]);
    d.showModal();
    shut = closing(d);
    await userEvent.click(submit);
    expect(await shut).toBe(false);
    expect([asked(), d.returnValue, leaving()]).toEqual([2, "route", 2 * exits]);
  });

  it.each([
    ["data-keep-typed", { "data-keep-typed": "" }],
    ["closedby=any", { closedby: "any" }],
  ])("leaves a press outside a marked %s dialog to its own cancel listener", async (_, attrs) => {
    installDialogs({ signal: life.signal });
    const { d, asked } = owned(attrs);
    d.showModal();
    await userEvent.click(document.body, { position: { x: 5, y: 5 } });
    await settled();
    expect([d.open, asked()]).toEqual([true, 1]);
  });

  it("still closes an unmarked dialog on a close command and a dialog form, with its value", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog(
      { id: "plain" },
      '<button type="button" commandfor="plain" command="close">Close</button>' +
        '<form method="dialog"><button value="sent">Send</button></form>',
    );
    d.showModal();
    let shut = closing(d);
    await userEvent.click(d.querySelector("[command]") as HTMLButtonElement);
    expect(await shut).toBe(false);
    d.showModal();
    shut = closing(d);
    await userEvent.click(d.querySelector("form button") as HTMLButtonElement);
    expect(await shut).toBe(false);
    expect(d.returnValue).toBe("sent");
  });

  /** Counts the cancel requests a marked dialog's listener refuses. */
  function refusing(d: HTMLDialogElement): () => number {
    let asked = 0;
    d.addEventListener("cancel", (e) => {
      e.preventDefault();
      asked += 1;
    });
    return () => asked;
  }

  it("leaves a formmethod=dialog submit in a get form to a marked dialog's cancel listener", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog(
      { "data-cp-own-close": "" },
      '<iframe name="cp-sink"></iframe>' +
        '<form method="get" action="about:blank" target="cp-sink">' +
        '<button formmethod="dialog" value="sent">Send</button></form>',
    );
    const asked = refusing(d);
    d.showModal();
    await userEvent.click(d.querySelector("button") as HTMLButtonElement);
    await settled();
    expect([d.open, asked()]).toEqual([true, 1]);
  });

  it("lets a formmethod=get submit in a dialog form through, with the dialog left open", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog(
      { "data-cp-own-close": "" },
      '<iframe name="cp-sink"></iframe>' +
        '<form method="dialog"><button formmethod="get" formaction="about:blank" ' +
        'formtarget="cp-sink">Search</button></form>',
    );
    const asked = refusing(d);
    let prevented: boolean | undefined;
    addEventListener(
      "submit",
      (e) => {
        prevented = e.defaultPrevented;
      },
      { signal: life.signal },
    );
    d.showModal();
    await userEvent.click(d.querySelector("button") as HTMLButtonElement);
    await settled();
    expect([prevented, d.open, asked()]).toEqual([false, true, 0]);
  });

  it("closes a dialog form submitted by an input with the input's value", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog({}, '<form method="dialog"><input type="submit" value="Save"></form>');
    d.showModal();
    const shut = closing(d);
    await userEvent.click(d.querySelector("input") as HTMLInputElement);
    expect(await shut).toBe(false);
    expect(d.returnValue).toBe("Save");
  });

  it("refuses Escape on a held, marked dialog, and lets its close command reach its cancel listener", async () => {
    installDialogs({ signal: life.signal });
    const { d, command, asked, go } = owned();
    holdDialog(d, () => true, { signal: life.signal });
    const refused = refusals(d);
    go(true);
    d.showModal();
    command.focus();
    await userEvent.keyboard("{Escape}");
    await settled();
    expect([d.open, asked(), refused()]).toEqual([true, 0, 1]);
    const shut = closing(d);
    await userEvent.click(command);
    expect(await shut).toBe(false);
    expect([asked(), d.returnValue]).toEqual([1, "route"]);
  });

  const marks = [
    ["an unmarked", {}],
    ["a data-cp-own-close", { "data-cp-own-close": "" }],
  ] as const;

  it.each(marks)(
    "closes %s dialog with the value a script's requestClose gives",
    async (_, attrs) => {
      installDialogs({ signal: life.signal });
      const d = dialog(attrs, '<button type="button">Keep</button>');
      d.showModal();
      const shut = closing(d);
      d.requestClose("saved");
      expect(await shut).toBe(false);
      expect(d.returnValue).toBe("saved");
    },
  );

  const press = {
    Escape: async (d: HTMLDialogElement) => {
      (d.querySelector("button") as HTMLButtonElement).focus();
      await userEvent.keyboard("{Escape}");
    },
    "a press outside": async () => {
      await userEvent.click(document.body, { position: { x: 5, y: 5 } });
    },
    "a close command with no value": async (d: HTMLDialogElement) => {
      await userEvent.click(d.querySelector("button") as HTMLButtonElement);
    },
  };
  it.each(
    Object.keys(press).flatMap((path) =>
      marks.map(([mark, attrs]) => [path as keyof typeof press, mark, attrs] as const),
    ),
  )("keeps the returnValue an earlier close set on %s to %s dialog", async (path, _, attrs) => {
    installDialogs({ signal: life.signal });
    const d = dialog(
      { id: "kept", closedby: "any", ...attrs },
      '<button type="button" commandfor="kept" command="close">Close</button>',
    );
    d.returnValue = "earlier";
    d.showModal();
    const shut = closing(d);
    await press[path](d);
    expect(await shut).toBe(false);
    expect(d.returnValue).toBe("earlier");
  });

  it.each(marks)("closes %s dialog with its close command's value", async (_, attrs) => {
    installDialogs({ signal: life.signal });
    const d = dialog(
      { id: "valued", ...attrs },
      '<button type="button" commandfor="valued" command="close" value="x">Close</button>',
    );
    d.returnValue = "earlier";
    d.showModal();
    const shut = closing(d);
    await userEvent.click(d.querySelector("button") as HTMLButtonElement);
    expect(await shut).toBe(false);
    expect(d.returnValue).toBe("x");
  });

  it.each(marks)(
    "keeps the returnValue an earlier close set when %s dialog's form is sent by a button with no value",
    async (_, attrs) => {
      installDialogs({ signal: life.signal });
      const d = dialog(attrs, '<form method="dialog"><button>Send</button></form>');
      d.returnValue = "earlier";
      d.showModal();
      const shut = closing(d);
      await userEvent.click(d.querySelector("button") as HTMLButtonElement);
      expect(await shut).toBe(false);
      expect(d.returnValue).toBe("earlier");
    },
  );

  // Firefox reads an image with no picture as pressed at 0,0.
  it("closes a dialog form sent by an image button with the point pressed, not its value", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog(
      {},
      '<form method="dialog"><input type="image" alt="Go" value="v" ' +
        'style="inline-size: 40px; block-size: 20px"></form>',
    );
    d.showModal();
    const shut = closing(d);
    await userEvent.click(d.querySelector("input") as HTMLInputElement, {
      position: { x: 3, y: 4 },
    });
    expect(await shut).toBe(false);
    expect(d.returnValue).toMatch(/^\d+,\d+$/);
  });

  it.each([
    ["Escape", press.Escape],
    ["a press outside", press["a press outside"]],
  ])("lets an unmarked dialog's own cancel listener refuse %s", async (_, act) => {
    installDialogs({ signal: life.signal });
    const d = dialog({ closedby: "any" }, '<button type="button">Keep</button>');
    const asked = refusing(d);
    d.showModal();
    await act(d);
    await settled();
    expect([d.open, asked()]).toEqual([true, 1]);
  });

  it("refuses a press outside a held closedby=any dialog once", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog({ closedby: "any" }, '<button type="button">Done</button>');
    holdDialog(d, () => true, { signal: life.signal });
    const refused = refusals(d);
    d.showModal();
    await userEvent.click(document.body, { position: { x: 5, y: 5 } });
    await settled();
    expect([d.open, refused()]).toEqual([true, 1]);
  });

  it("measures the scrollbar the page lock pads by, and forgets it once its signals abort", () => {
    installDialogs({ signal: life.signal });
    const w = document.documentElement.style.getPropertyValue("--cp-scrollbar-w");
    expect(w).toBe(`${String(Math.max(0, innerWidth - document.documentElement.clientWidth))}px`);
    life.abort();
    expect(document.documentElement.style.getPropertyValue("--cp-scrollbar-w")).toBe("");
  });
});

describe("closeDialog", () => {
  it("closes with its return value, after the exit where the engine needs one", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog();
    d.showModal();
    const shut = closing(d);
    closeDialog(d, "saved");
    closeDialog(d, "twice");
    expect(await shut).toBe(false);
    expect(d.returnValue).toBe("saved");
  });

  // Chromium plays dialog.css's own exit, so only the script's is checked here.
  const fade = [{ opacity: "1" }, { opacity: "0" }];
  it.skipIf(CSS.supports("overlay", "auto")).each([
    [
      "a dialog",
      {},
      1280,
      false,
      [
        { opacity: "1", scale: "1" },
        { opacity: "0", scale: "0.96" },
      ],
      160,
    ],
    ["a dialog on a phone", {}, 390, false, [{ translate: "0 0" }, { translate: "0 100%" }], 160],
    [
      "a sheet",
      { "data-variant": "sheet" },
      1280,
      false,
      [{ translate: "0 0" }, { translate: "100% 0" }],
      280,
    ],
    [
      "a sheet right to left",
      { "data-variant": "sheet", dir: "rtl" },
      1280,
      false,
      [{ translate: "0 0" }, { translate: "-100% 0" }],
      280,
    ],
    ["a dialog under reduced motion", {}, 1280, true, fade, 160],
    ["a dialog on a phone under reduced motion", {}, 390, true, fade, 160],
    ["a sheet under reduced motion", { "data-variant": "sheet" }, 1280, true, fade, 280],
  ])("leaves as dialog.css draws %s leaving", async (_, attrs, width, reduce, frames, duration) => {
    await page.viewport(width, 720);
    if (reduce) {
      const real = matchMedia.bind(window);
      vi.spyOn(window, "matchMedia").mockImplementation((q) =>
        q === "(prefers-reduced-motion: reduce)" ? ({ matches: true } as MediaQueryList) : real(q),
      );
    }
    try {
      installDialogs({ signal: life.signal });
      const d = dialog(attrs);
      d.showModal();
      const shut = closing(d);
      closeDialog(d, "x");
      const effect = d.getAnimations()[0]?.effect as KeyframeEffect;
      // Each engine writes a keyframe's value its own way ("0 0" or "0px"), so
      // both sides go through one element's style first.
      const probe = document.createElement("i").style;
      const meta = new Set(["offset", "computedOffset", "easing", "composite"]);
      const norm = (k: object) =>
        Object.fromEntries(
          Object.entries(k)
            .filter(([p]) => !meta.has(p))
            .map(([p, v]) => {
              probe.setProperty(p, String(v));
              return [p, probe.getPropertyValue(p)];
            }),
        );
      expect(effect.getKeyframes().map(norm)).toEqual(frames.map(norm));
      expect(effect.getTiming().duration).toBe(duration);
      expect(await shut).toBe(false);
    } finally {
      vi.restoreAllMocks();
      await page.viewport(1280, 720);
    }
  });

  // An exit cancelled from outside closeDialog, as an engine cutting it short,
  // settles a microtask late, after a close in the same task set a fresh mark.
  it.skipIf(CSS.supports("overlay", "auto"))(
    "keeps a fresh exit's leaving mark when an exit cancelled before it settles",
    async () => {
      installDialogs({ signal: life.signal });
      const d = dialog();
      d.showModal();
      closeDialog(d, "first");
      for (const a of d.getAnimations()) {
        a.cancel();
      }
      d.removeAttribute("data-cp-leaving");
      closeDialog(d, "second");
      const [exit] = d.getAnimations();
      exit?.pause();
      await new Promise((r) => setTimeout(r, 0));
      closeDialog(d, "third");
      expect([d.getAnimations().length, d.hasAttribute("data-cp-leaving")]).toEqual([1, true]);
      const shut = closing(d);
      exit?.play();
      expect(await shut).toBe(false);
      expect(d.returnValue).toBe("second");
    },
  );

  it("leaves a closed dialog alone", () => {
    const d = dialog();
    expect(() => {
      closeDialog(d, "x");
    }).not.toThrow();
    expect(d.returnValue).toBe("");
  });
});

describe("stopDialogExit", () => {
  // A script keeping a closing dialog open, as list-detail reopening its sheet.
  it.skipIf(CSS.supports("overlay", "auto"))(
    "keeps a leaving dialog open once its exit's late settle has run",
    async () => {
      installDialogs({ signal: life.signal });
      const d = dialog({ "data-variant": "sheet", "data-cp-own-close": "" });
      d.showModal();
      closeDialog(d, "gone");
      stopDialogExit(d);
      expect([d.getAnimations().length, d.hasAttribute("data-cp-leaving")]).toEqual([0, false]);
      await settled();
      expect(d.open).toBe(true);
    },
  );

  // A route closing the sheet inside its dismiss handler, in the same task.
  it.skipIf(CSS.supports("overlay", "auto"))(
    "lets a close in the same task play a fresh exit and close with its value",
    async () => {
      installDialogs({ signal: life.signal });
      const d = dialog({ "data-variant": "sheet", "data-cp-own-close": "" });
      d.showModal();
      closeDialog(d, "first");
      const [first] = d.getAnimations();
      stopDialogExit(d);
      closeDialog(d, "route");
      const [fresh] = d.getAnimations();
      expect([fresh !== undefined && fresh !== first, d.hasAttribute("data-cp-leaving")]).toEqual([
        true,
        true,
      ]);
      const shut = closing(d);
      expect(await shut).toBe(false);
      expect(d.returnValue).toBe("route");
    },
  );

  it("does nothing to a dialog with no exit playing", () => {
    installDialogs({ signal: life.signal });
    const d = dialog();
    d.showModal();
    stopDialogExit(d);
    expect([d.open, d.hasAttribute("data-cp-leaving")]).toEqual([true, false]);
  });
});

describe("data-keep-typed", () => {
  it("counts a choice changed in a select or a box as typed, and lets the dialog close once each is put back", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog(
      { "data-keep-typed": "" },
      '<input type="hidden" value="7"><select><option>x</option><option selected>y</option></select><input type="checkbox" checked>',
    );
    d.showModal();
    const select = d.querySelector("select") as HTMLSelectElement;
    const box = d.querySelector('[type="checkbox"]') as HTMLInputElement;
    select.selectedIndex = 0;
    await userEvent.click(document.body, { position: { x: 5, y: 5 } });
    expect([d.open, d.hasAttribute("data-cp-refused")]).toEqual([true, true]);
    select.selectedIndex = 1;
    box.checked = false;
    d.removeAttribute("data-cp-refused");
    await userEvent.click(document.body, { position: { x: 5, y: 5 } });
    expect([d.open, d.hasAttribute("data-cp-refused")]).toEqual([true, true]);
    box.checked = true;
    const shut = closing(d);
    await userEvent.click(document.body, { position: { x: 5, y: 5 } });
    expect(await shut).toBe(false);
  });
});
