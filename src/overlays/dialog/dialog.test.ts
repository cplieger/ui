import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { cdp, server, userEvent } from "vitest/browser";

import { sameValueWrites } from "../../core/test-helpers/writes.js";
import { closeDialog, holdDialog, installDialogs } from "./dialog.js";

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

  describe("a dialog-method form, where the engine has no CSS exit", () => {
    const FORM =
      '<form method="dialog"><input name="n"><button type="submit" value="ok">Go</button></form>';
    const withoutCssExit = (): void => {
      const real = CSS.supports.bind(CSS);
      vi.spyOn(CSS, "supports").mockImplementation((...a: [string, string?]) =>
        a[0] === "overlay" ? false : a.length === 1 ? real(a[0]) : real(a[0], a[1] ?? ""),
      );
    };

    it("closes the dialog with the submitter's value", async () => {
      withoutCssExit();
      installDialogs({ signal: life.signal });
      const d = dialog({}, FORM);
      d.showModal();
      const shut = closing(d);
      await userEvent.click(d.querySelector("button") as HTMLElement);
      expect(await shut).toBe(false);
      expect(d.returnValue).toBe("ok");
    });

    it("keeps the dialog open when the form's own listener handled the submission", async () => {
      withoutCssExit();
      installDialogs({ signal: life.signal });
      const d = dialog({}, FORM);
      d.querySelector("form")?.addEventListener("submit", (e) => {
        e.preventDefault();
      });
      d.showModal();
      await userEvent.click(d.querySelector("button") as HTMLElement);
      await settled();
      expect(d.open).toBe(true);
    });

    it("keeps the dialog open when a window submit listener cancels Enter", async () => {
      withoutCssExit();
      installDialogs({ signal: life.signal });
      addEventListener(
        "submit",
        (e) => {
          e.preventDefault();
        },
        { signal: life.signal },
      );
      const d = dialog({}, FORM);
      d.showModal();
      (d.querySelector("input") as HTMLInputElement).focus();
      await userEvent.keyboard("{Enter}");
      await settled();
      expect(d.open).toBe(true);
    });

    it("keeps the dialog open when a window submit listener added during the dispatch cancels it", async () => {
      withoutCssExit();
      installDialogs({ signal: life.signal });
      document.addEventListener(
        "submit",
        () => {
          addEventListener(
            "submit",
            (e) => {
              e.preventDefault();
            },
            { once: true, signal: life.signal },
          );
        },
        { signal: life.signal },
      );
      const d = dialog({}, FORM);
      d.showModal();
      await userEvent.click(d.querySelector("button") as HTMLElement);
      await settled();
      expect(d.open).toBe(true);
    });

    it("sends the form by its submitter's formmethod and leaves the dialog open", async () => {
      withoutCssExit();
      installDialogs({ signal: life.signal });
      const id = crypto.randomUUID();
      const target = `cp-dialog-${id}`;
      const frame = document.createElement("iframe");
      frame.name = target;
      document.body.append(frame);
      const d = dialog(
        {},
        `<form method="dialog"><button type="submit" formmethod="get" formaction="/__submit-hit/${id}" formtarget="${target}">Send</button></form>`,
      );
      d.showModal();
      await userEvent.click(d.querySelector("button") as HTMLElement);
      await expect
        .poll(async () => (await (await fetch(`/__submit-log/${id}`)).json()) as number)
        .toBe(1);
      await settled();
      expect(d.open).toBe(true);
    });

    it("closes the dialog with an input submitter's value", async () => {
      withoutCssExit();
      installDialogs({ signal: life.signal });
      const d = dialog({}, '<form method="dialog"><input type="submit" value="ok"></form>');
      d.showModal();
      const shut = closing(d);
      await userEvent.click(d.querySelector("input") as HTMLElement);
      expect(await shut).toBe(false);
      expect(d.returnValue).toBe("ok");
    });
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

  // Both marks a running router sets, and the cancels its bound dialog's
  // listener would take as close requests: those no listener refused.
  function routed(d: HTMLDialogElement): () => number {
    let requests = 0;
    d.setAttribute("data-router-dialog", "");
    document.documentElement.setAttribute("data-router-links", "");
    onTestFinished(() => {
      document.documentElement.removeAttribute("data-router-links");
    });
    d.addEventListener(
      "cancel",
      (e) => {
        if (!e.defaultPrevented) {
          requests += 1;
        }
      },
      { signal: life.signal },
    );
    return () => requests;
  }

  it("still shakes a held dialog the router binds, on Escape, sending the router nothing", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog({}, '<button type="button" id="done">Done</button>');
    const requests = routed(d);
    const shakes = refusals(d);
    holdDialog(d, () => true, { signal: life.signal });
    d.showModal();
    (d.querySelector("#done") as HTMLButtonElement).focus();
    await userEvent.keyboard("{Escape}");
    await settled();
    expect([d.open, shakes(), requests()]).toEqual([true, 1, 0]);
  });

  it("still shakes a data-keep-typed dialog the router binds, on a press outside it holding typed changes, sending the router nothing", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog({ "data-keep-typed": "" }, '<input value="Sonarr">');
    const requests = routed(d);
    const shakes = refusals(d);
    d.showModal();
    (d.querySelector("input") as HTMLInputElement).value = "Sonarr 4K";
    await userEvent.click(document.body, { position: { x: 5, y: 5 } });
    await settled();
    expect([d.open, shakes(), requests()]).toEqual([true, 1, 0]);
  });

  it("keeps a dialog open when a page's one-shot listener refuses its Escape, sending the router nothing", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog({}, '<button type="button" id="done">Done</button>');
    const requests = routed(d);
    addEventListener(
      "cancel",
      (e) => {
        e.preventDefault();
      },
      { capture: true, once: true, signal: life.signal },
    );
    d.showModal();
    (d.querySelector("#done") as HTMLButtonElement).focus();
    await userEvent.keyboard("{Escape}");
    await settled();
    expect([d.open, requests()]).toEqual([true, 0]);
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

  it("leaves Escape on a dialog marked data-cp-own-close to its own script, which closes it", async () => {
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

  it("still refuses a close request on a held dialog marked data-cp-own-close, its listener not asked", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog({ "data-cp-own-close": "" }, '<button type="button">Keep</button>');
    holdDialog(d, () => true, { signal: life.signal });
    const refused = refusals(d);
    const asked = refusing(d);
    d.showModal();
    d.requestClose();
    await settled();
    expect([d.open, refused(), asked()]).toEqual([true, 1, 0]);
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

  it("closes a marked dialog once its cancel listener closes it, from a close command and a dialog form", async () => {
    installDialogs({ signal: life.signal });
    const { d, command, submit, asked, go } = owned();
    go(true);
    d.showModal();
    let shut = closing(d);
    await userEvent.click(command);
    expect(await shut).toBe(false);
    expect([asked(), d.returnValue]).toEqual([1, "route"]);
    d.showModal();
    shut = closing(d);
    await userEvent.click(submit);
    expect(await shut).toBe(false);
    expect([asked(), d.returnValue]).toEqual([2, "route"]);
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

  /** Counts the cancel requests a marked dialog's listener refuses. */
  function refusing(d: HTMLDialogElement): () => number {
    let asked = 0;
    d.addEventListener("cancel", (e) => {
      e.preventDefault();
      asked += 1;
    });
    return () => asked;
  }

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

  it.each([
    ["an unmarked", {}],
    ["a data-cp-own-close", { "data-cp-own-close": "" }],
  ])(
    "keeps %s dialog open when the page's own submit listener prevents its dialog form",
    async (_, attrs) => {
      installDialogs({ signal: life.signal });
      const d = dialog(attrs, '<form method="dialog"><button value="sent">Send</button></form>');
      const asked = refusing(d);
      d.querySelector("form")?.addEventListener("submit", (e) => {
        e.preventDefault();
      });
      d.showModal();
      await userEvent.click(d.querySelector("button") as HTMLButtonElement);
      await settled();
      expect([d.open, asked()]).toEqual([true, 0]);
    },
  );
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

  // closedBy is taken off the prototype for an engine without it; a synthetic
  // press sends no light dismiss, so only the library can close the dialog.
  it.each(["any", "ANY"])(
    "closes a closedby=%s dialog in an engine without closedby on a touch tap outside whose click comes a task after the lift",
    async (closedby) => {
      const closedBy = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "closedBy");
      Reflect.deleteProperty(HTMLDialogElement.prototype, "closedBy");
      try {
        installDialogs({ signal: life.signal });
        const d = dialog({ closedby }, "<p>Hi</p>");
        d.showModal();
        const shut = closing(d);
        const at = { bubbles: true, composed: true, clientX: 5, clientY: 5, pointerType: "touch" };
        d.dispatchEvent(new PointerEvent("pointerdown", at));
        d.dispatchEvent(new PointerEvent("pointerup", at));
        await new Promise((r) => setTimeout(r));
        d.dispatchEvent(new MouseEvent("click", at));
        expect(await shut).toBe(false);
      } finally {
        if (closedBy !== undefined) {
          Object.defineProperty(HTMLDialogElement.prototype, "closedBy", closedBy);
        }
      }
    },
  );

  it("keeps a dialog open when the page refuses its close command at the dialog, a typed change kept", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog(
      { id: "veto" },
      '<input aria-label="Name"><button type="button" commandfor="veto" command="close">Close</button>',
    );
    d.addEventListener("command", (e) => {
      e.preventDefault();
    });
    d.showModal();
    const input = d.querySelector("input") as HTMLInputElement;
    await userEvent.type(input, "Ada");
    await userEvent.click(d.querySelector("button") as HTMLButtonElement);
    await settled();
    expect([d.open, input.value]).toEqual([true, "Ada"]);
  });

  it("keeps a dialog open when a page's submit listener on the window refuses its dialog form, a typed change kept", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog(
      {},
      '<form method="dialog"><input aria-label="Name"><button value="sent">Save</button></form>',
    );
    const refuse = (e: Event): void => {
      e.preventDefault();
    };
    addEventListener("submit", refuse);
    onTestFinished(() => {
      removeEventListener("submit", refuse);
    });
    d.showModal();
    const input = d.querySelector("input") as HTMLInputElement;
    await userEvent.type(input, "Ada");
    await userEvent.click(d.querySelector("button") as HTMLButtonElement);
    await settled();
    expect([d.open, input.value]).toEqual([true, "Ada"]);
  });

  // Form submission reads the method and the result after its submit event:
  // https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#concept-form-submit
  it("lets a dialog form through as a post when a window submit listener changes its method", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog(
      {},
      '<iframe name="cp-sink"></iframe>' +
        '<form method="dialog" action="about:blank" target="cp-sink">' +
        '<button value="sent">Send</button></form>',
    );
    let submit: Event | undefined;
    addEventListener(
      "submit",
      (e) => {
        (e.target as HTMLFormElement).method = "post";
        submit = e;
      },
      { signal: life.signal },
    );
    d.showModal();
    await userEvent.click(d.querySelector("button") as HTMLButtonElement);
    await settled();
    expect([submit?.defaultPrevented, d.open]).toEqual([false, true]);
  });

  it("asks a marked dialog's cancel listener when a window submit listener turns a post into a dialog form", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog(
      { "data-cp-own-close": "" },
      '<iframe name="cp-sink"></iframe>' +
        '<form method="post" action="about:blank" target="cp-sink">' +
        '<button value="sent">Send</button></form>',
    );
    const asked = refusing(d);
    let submit: Event | undefined;
    addEventListener(
      "submit",
      (e) => {
        (e.target as HTMLFormElement).method = "dialog";
        submit = e;
      },
      { signal: life.signal },
    );
    d.showModal();
    await userEvent.click(d.querySelector("button") as HTMLButtonElement);
    await settled();
    expect([submit?.defaultPrevented, d.open, asked()]).toEqual([true, true, 1]);
  });

  it("closes a dialog form with the value a window submit listener gave its submit button", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog({}, '<form method="dialog"><button value="sent">Send</button></form>');
    addEventListener(
      "submit",
      (e) => {
        (e.submitter as HTMLButtonElement).value = "changed";
      },
      { signal: life.signal },
    );
    d.showModal();
    const shut = closing(d);
    await userEvent.click(d.querySelector("button") as HTMLButtonElement);
    expect(await shut).toBe(false);
    expect(d.returnValue).toBe("changed");
  });

  it("leaves a close command or a dialog form a listener stops unprevented to the engine, asking nothing", async () => {
    installDialogs({ signal: life.signal });
    const { d, command, submit, asked } = owned();
    d.addEventListener("command", (e) => {
      e.stopImmediatePropagation();
    });
    d.querySelector("form")?.addEventListener("submit", (e) => {
      e.stopPropagation();
    });
    d.showModal();
    let shut = closing(d);
    await userEvent.click(command);
    expect(await shut).toBe(false);
    d.showModal();
    shut = closing(d);
    await userEvent.click(submit);
    expect(await shut).toBe(false);
    expect([asked(), d.returnValue]).toEqual([0, "sent"]);
  });

  it("measures the scrollbar the page lock pads by, and forgets it once its signals abort", () => {
    installDialogs({ signal: life.signal });
    const w = document.documentElement.style.getPropertyValue("--cp-scrollbar-w");
    expect(w).toBe(`${String(Math.max(0, innerWidth - document.documentElement.clientWidth))}px`);
    life.abort();
    expect(document.documentElement.style.getPropertyValue("--cp-scrollbar-w")).toBe("");
  });
});

describe("every way a dialog closes", () => {
  const picture = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"/>',
  )}`;
  const box = "display: block; inline-size: 40px; block-size: 20px";
  const markup =
    '<button type="button" id="keep">Keep</button>' +
    '<button type="button" id="close" commandfor="t" command="close">Close</button>' +
    '<button type="button" id="close-x" commandfor="t" command="close" value="x">Close</button>' +
    '<button type="button" id="request-x" commandfor="t" command="request-close" value="x">Ask</button>' +
    '<form method="dialog">' +
    '<button id="button">Send</button><button id="button-sent" value="sent">Send</button>' +
    '<input type="submit" id="input"><input type="submit" id="input-save" value="Save">' +
    `<input type="image" id="image" alt="Go" src="${picture}" style="${box}; border: 2px solid; padding: 3px">` +
    `<input type="image" id="no-picture" alt="Go" style="${box}">` +
    "</form>" +
    '<iframe name="cp-sink"></iframe>' +
    '<form method="get" action="about:blank" target="cp-sink">' +
    '<button id="formmethod" formmethod="dialog" value="sent">Send</button></form>';

  type Act = (d: HTMLDialogElement) => Promise<unknown> | undefined;
  const press =
    (id: string, position?: { x: number; y: number }): Act =>
    (d) =>
      userEvent.click(d.querySelector(`#${id}`) as HTMLElement, position && { position });
  const outsideAt = { position: { x: 5, y: 5 } };
  /** A finger on the backdrop at (5, 5), lifted; a tap's click follows a task later. */
  const finger = (d: HTMLDialogElement, ...types: string[]): void => {
    for (const type of types) {
      d.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          composed: true,
          clientX: 5,
          clientY: 5,
          pointerType: "touch",
          isPrimary: true,
        }),
      );
    }
  };
  const tap: Act = async (d) => {
    finger(d, "pointerdown", "pointerup");
    await new Promise((r) => setTimeout(r));
    d.dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true, clientX: 5, clientY: 5 }),
    );
  };

  /** Which dialogs' `cancel` listeners hear of a close: every dialog where
   *  the platform sends one, a `data-cp-own-close` one for a chosen close,
   *  none for a script's direct close. */
  type Asks = "every" | "marked" | "none";

  // The results come from the standard: a close request and a close keep
  // returnValue with no value (https://html.spec.whatwg.org/multipage/interactive-elements.html#close-the-dialog),
  // a command or a submit button gives its optional value, an image button
  // its selected coordinate from its picture's top left corner, 0,0 from the
  // keyboard or with no picture, and requestClose(value) and close(value)
  // their value. A close the library runs closes in the task that asks.
  const rows: readonly [string, Record<string, string>, Act, Asks, string, boolean][] = [
    [
      "Escape",
      {},
      async (d) => {
        await press("keep")(d);
        await userEvent.keyboard("{Escape}");
      },
      "every",
      "earlier",
      true,
    ],
    [
      "a press outside a closedby=any dialog",
      { closedby: "any" },
      () => userEvent.click(document.body, outsideAt),
      "every",
      "earlier",
      true,
    ],
    [
      "a script's requestClose after a right press outside",
      {},
      async (d) => {
        await userEvent.click(document.body, { ...outsideAt, button: "right" });
        d.requestClose("saved");
      },
      "every",
      "saved",
      false,
    ],
    [
      "a touch tap outside a data-keep-typed dialog",
      { "data-keep-typed": "" },
      tap,
      "every",
      "earlier",
      true,
    ],
    [
      "a script's requestClose after a touch long press outside",
      {},
      (d) => {
        finger(d, "pointerdown", "pointerup", "contextmenu");
        d.requestClose("saved");
        return undefined;
      },
      "every",
      "saved",
      false,
    ],
    [
      "a script's requestClose",
      {},
      (d) => {
        d.requestClose("saved");
        return undefined;
      },
      "every",
      "saved",
      false,
    ],
    ["a close command", {}, press("close"), "marked", "earlier", true],
    ["a close command with a value", {}, press("close-x"), "marked", "x", true],
    ["a request-close command with a value", {}, press("request-x"), "every", "x", true],
    ["a submit button", {}, press("button"), "marked", "earlier", true],
    ["a submit button with a value", {}, press("button-sent"), "marked", "sent", true],
    ["a submit input", {}, press("input"), "marked", "earlier", true],
    ["a submit input with a value", {}, press("input-save"), "marked", "Save", true],
    // Pressed 10px into the padding box, inside a 2px border and 3px padding.
    ["an image button pressed", {}, press("image", { x: 10, y: 10 }), "marked", "7,7", true],
    [
      "an image button from the keyboard",
      {},
      async (d) => {
        (d.querySelector("#image") as HTMLInputElement).focus();
        await userEvent.keyboard("{Enter}");
      },
      "marked",
      "0,0",
      true,
    ],
    ["an image button with no src", {}, press("no-picture", { x: 3, y: 4 }), "marked", "0,0", true],
    ["a formmethod=dialog button in a get form", {}, press("formmethod"), "marked", "sent", true],
    [
      "closeDialog",
      {},
      (d) => {
        closeDialog(d, "x");
        return undefined;
      },
      "none",
      "x",
      true,
    ],
    [
      "a script's close",
      {},
      (d) => {
        d.close("x");
        return undefined;
      },
      "none",
      "x",
      false,
    ],
  ];
  const marks = [
    ["unmarked", {}],
    ["data-cp-own-close", { "data-cp-own-close": "" }],
  ] as const;
  const table = rows.flatMap(([source, attrs, act, asks, value, exit]) =>
    marks.flatMap(([mark, own]) =>
      (["lets it close", "refuses"] as const).map((listener) => {
        const asked = asks === "every" || (asks === "marked" && mark !== "unmarked") ? 1 : 0;
        const open = listener === "refuses" && asked === 1;
        return [
          source,
          mark,
          listener,
          { ...attrs, ...own },
          act,
          asked,
          open,
          value,
          exit,
        ] as const;
      }),
    ),
  );

  it.each(table)(
    "%s on a %s dialog whose cancel listener %s",
    async (_, __, listener, attrs, act, asked, open, value, exit) => {
      installDialogs({ signal: life.signal });
      const d = dialog({ id: "t", ...attrs }, markup);
      let heard = 0;
      d.addEventListener("cancel", (e) => {
        heard += 1;
        if (listener === "refuses") {
          e.preventDefault();
        }
      });
      d.returnValue = "earlier";
      d.showModal();
      const shut = closing(d);
      await act(d);
      if (open) {
        await settled();
        expect([d.open, heard]).toEqual([true, asked]);
        return;
      }
      if (exit) {
        expect(d.open, "closed in the act's task").toBe(false);
      }
      expect(await shut).toBe(false);
      expect([heard, d.returnValue]).toEqual([asked, value]);
    },
  );
});

describe("closeDialog", () => {
  it("closes in the task that asks, with its return value, in every engine", () => {
    installDialogs({ signal: life.signal });
    const d = dialog();
    d.showModal();
    closeDialog(d, "saved");
    closeDialog(d, "twice");
    expect([d.open, d.returnValue]).toEqual([false, "saved"]);
  });

  it("writes no same-value data-cp-shut as it closes a dialog drawn in place", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog();
    d.show();
    const writes = await sameValueWrites(d, () => {
      closeDialog(d, "saved");
    }, ["data-cp-shut"]);
    expect([writes, d.open, d.hasAttribute("data-cp-shut")]).toEqual([[], false, false]);
  });

  it("leaves a closed dialog alone", () => {
    const d = dialog();
    expect(() => {
      closeDialog(d, "x");
    }).not.toThrow();
    expect(d.returnValue).toBe("");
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

// Only Chromium's provider sends real touch input, through the DevTools protocol.
describe.skipIf(server.browser !== "chromium")("installDialogs with a real finger", () => {
  afterEach(async () => {
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
  });

  it("closes a data-keep-typed dialog holding no change on a tap outside it", async () => {
    installDialogs({ signal: life.signal });
    const d = dialog({ "data-keep-typed": "" }, '<input value="Sonarr">');
    d.showModal();
    const shut = closing(d);
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await cdp().send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: 5, y: 5 }],
    });
    await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    expect(await shut).toBe(false);
  });
});
