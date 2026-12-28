import { commands } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fc from "fast-check";

import { begin, draw, h, release, type Kid } from "./draw.js";

let host: HTMLElement;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(() => {
  host.remove();
});
const one = (css: string): HTMLElement => host.querySelector(css) as HTMLElement;

describe("what a description says", () => {
  it("draws elements, text and nothing for what is not there", () => {
    draw(
      host,
      h("p", { class: "a", hidden: true, title: null }, "x ", 3, null, false, [h("b", null, "y")]),
    );
    expect(host.innerHTML).toBe('<p class="a" hidden="">x 3<b>y</b></p>');
  });

  it("writes markup in a text as text", () => {
    draw(host, h("p", null, "<img src=x>"));
    expect(host.querySelector("img")).toBeNull();
    expect(host.textContent).toBe("<img src=x>");
  });

  it("draws a picture's parts as such", () => {
    draw(host, h("svg", { viewBox: "0 0 1 1" }, h("path", { d: "M0 0" })));
    expect(one("path")).toBeInstanceOf(SVGPathElement);
  });

  it("changes, adds and takes away attributes", () => {
    draw(host, h("p", { class: "a", id: "i" }));
    const p = one("p");
    draw(host, h("p", { class: "b", lang: "en" }));
    expect(one("p")).toBe(p);
    expect(host.innerHTML).toBe('<p class="b" lang="en"></p>');
  });
});

describe("what stays", () => {
  it("leaves what somebody else has put on an element", () => {
    draw(host, h("button", { class: "a" }, "x"));
    const b = one("button");
    b.setAttribute("aria-expanded", "true");
    b.style.color = "red";
    b.append(document.createElement("i"));
    draw(host, h("button", { class: "b" }, "y"));
    expect(b.getAttribute("aria-expanded")).toBe("true");
    expect(b.style.color).toBe("red");
    expect(b.className).toBe("b");
    expect(b.innerHTML).toBe("y<i></i>");
  });

  it("keeps an element by its key when the order changes", () => {
    const row = (k: string): Kid => h("li", { key: k }, k);
    draw(host, ["a", "b", "c"].map(row));
    const [a, b, c] = host.children as unknown as [Element, Element, Element];
    draw(host, ["c", "x", "a"].map(row));
    expect([...host.children].map((e) => e.textContent)).toEqual(["c", "x", "a"]);
    expect(host.children[0]).toBe(c);
    expect(host.children[2]).toBe(a);
    expect(b.isConnected).toBe(false);
  });

  it("does not let a new first row take the element of the old one", () => {
    draw(host, h("li", { key: "a" }, h("input", null)));
    const field = one("input") as HTMLInputElement;
    field.value = "typed";
    draw(host, h("li", { key: "new" }, h("input", null)), h("li", { key: "a" }, h("input", null)));
    expect(host.querySelectorAll("input")[1]).toBe(field);
    expect(host.querySelectorAll("input")[0]?.value).toBe("");
  });

  it("keeps focus and selection in a row that others move around", () => {
    const row = (k: string): Kid => h("li", { key: k }, h("input", { value: k }));
    draw(host, ["a", "b", "c"].map(row));
    const field = host.querySelectorAll("input")[1] as HTMLInputElement;
    field.focus();
    field.setSelectionRange(0, 1);
    const blurred = vi.fn();
    field.addEventListener("blur", blurred);
    draw(host, ["c", "b", "a", "d"].map(row));
    draw(host, ["b", "d", "c"].map(row));
    expect(document.activeElement).toBe(field);
    expect(field.selectionEnd).toBe(1);
    expect(blurred).not.toHaveBeenCalled();
  });

  it("ends a press that began before the list was drawn anew", async () => {
    const pressed = vi.fn();
    const list = (rows: string[], n: number): void => {
      draw(
        host,
        rows.map((k) =>
          h(
            "div",
            { key: k },
            h(
              "button",
              {
                on: {
                  click: () => {
                    pressed(k, n);
                  },
                },
              },
              `${k}${String(n)}`,
            ),
          ),
        ),
      );
    };
    list(["a", "b"], 1);
    const box = (host.querySelectorAll("button")[1] as HTMLElement).getBoundingClientRect();
    const at = { x: box.x + 5, y: box.y + 5 };
    await commands.press(at, "down");
    list(["a", "b", "c"], 2);
    await commands.press(at, "up");
    expect(pressed.mock.calls).toEqual([["b", 2]]);
  });

  it("leaves nodes of somebody else between its own where they are", () => {
    draw(host, h("i", { key: "a" }), h("i", { key: "b" }));
    const foreign = document.createElement("u");
    host.insertBefore(foreign, host.lastChild);
    draw(host, h("i", { key: "a" }), h("i", { key: "b", class: "x" }));
    expect(host.innerHTML).toBe('<i></i><u></u><i class="x"></i>');
  });

  it("puts a new last one right after its own, before what follows", () => {
    draw(host, h("i", { key: "a" }));
    host.append(document.createElement("u"));
    draw(host, h("i", { key: "a" }), h("i", { key: "b" }));
    expect(host.innerHTML).toBe("<i></i><i></i><u></u>");
  });
});

describe("fields", () => {
  it("leaves typed text until the description itself changes", () => {
    const field = (value: string, title: string): Kid => h("input", { value, title });
    draw(host, field("a", "1"));
    const input = one("input") as HTMLInputElement;
    expect(input.value).toBe("a");
    input.value = "typed";
    draw(host, field("a", "2"));
    expect(input.value).toBe("typed");
    draw(host, field("b", "2"));
    expect(input.value).toBe("b");
  });

  it("puts a tick back that the description does not have", () => {
    const box = (title: string): Kid => h("input", { type: "checkbox", checked: false, title });
    draw(host, box("1"));
    const input = one("input") as HTMLInputElement;
    input.click();
    expect(input.checked).toBe(true);
    draw(host, box("2"));
    expect(input.checked).toBe(false);
  });

  it("puts a tick back when the very same description is drawn again", () => {
    const box = h("input", { type: "checkbox", checked: false });
    draw(host, box);
    one("input").click();
    draw(host, box);
    expect((one("input") as HTMLInputElement).checked).toBe(false);
  });

  it("chooses an option that comes later than its choice", () => {
    const choice = (options: string[]): Kid =>
      h(
        "select",
        { value: "b" },
        options.map((value) => h("option", { value })),
      );
    draw(host, choice([]));
    draw(host, choice(["a", "b", "c"]));
    expect((one("select") as HTMLSelectElement).value).toBe("b");
  });

  it("leaves a choice alone that no description makes", () => {
    const choice = (title: string): Kid =>
      h(
        "select",
        { title },
        ["a", "b"].map((value) => h("option", { value })),
      );
    draw(host, choice("1"));
    (one("select") as HTMLSelectElement).value = "b";
    draw(host, choice("2"));
    expect((one("select") as HTMLSelectElement).value).toBe("b");
  });

  it("chooses an option that comes in the same drawing", () => {
    draw(
      host,
      h(
        "select",
        { value: "b" },
        ["a", "b", "c"].map((value) => h("option", { value })),
      ),
    );
    expect((one("select") as HTMLSelectElement).value).toBe("b");
  });
});

describe("listeners", () => {
  it("runs the newest one, once, and none that is gone", () => {
    const first = vi.fn();
    const second = vi.fn();
    draw(host, h("button", { on: { click: first } }));
    draw(host, h("button", { on: { click: second } }));
    one("button").click();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    draw(host, h("button", null));
    one("button").click();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe("use", () => {
  it("runs once when the element stands in the page, and ends with it", () => {
    const signals: AbortSignal[] = [];
    const use = vi.fn((el: Element, signal: AbortSignal) => {
      expect(el.isConnected).toBe(true);
      expect(el.textContent).toBe("x");
      signals.push(signal);
    });
    draw(host, h("div", { key: "a" }, h("p", { use }, "x")));
    draw(host, h("div", { key: "a" }, h("p", { use, class: "b" }, "x")));
    expect(use).toHaveBeenCalledTimes(1);
    expect(signals[0]?.aborted).toBe(false);
    draw(host);
    expect(signals[0]?.aborted).toBe(true);
    expect(host.childNodes).toHaveLength(0);
  });
});

describe("use, when the page is not there yet or changes meanwhile", () => {
  it("waits until the host stands in the page", () => {
    const row = document.createElement("li");
    const use = vi.fn();
    draw(row, h("p", { use }));
    begin(row);
    expect(use).not.toHaveBeenCalled();
    host.append(row);
    begin(row);
    begin(row);
    expect(use).toHaveBeenCalledTimes(1);
  });

  it("starts nothing for an element that has gone by then", () => {
    const late = vi.fn();
    const first = (): void => {
      draw(host);
    };
    draw(host, h("p", { use: first }), h("i", { use: late }));
    expect(late).not.toHaveBeenCalled();
  });

  it("ends everything when a host is emptied that has left the page", () => {
    const row = document.createElement("li");
    host.append(row);
    let ended: AbortSignal | undefined;
    draw(
      row,
      h("p", {
        use: (_, signal) => {
          ended = signal;
        },
      }),
    );
    row.remove();
    draw(row);
    expect(ended?.aborted).toBe(true);
  });
});

describe("release", () => {
  it("ends what runs, inside too, and leaves what is shown", () => {
    const signals: AbortSignal[] = [];
    const use = (_: Element, signal: AbortSignal): void => {
      signals.push(signal);
    };
    const press = vi.fn();
    draw(host, h("div", { use, on: { click: press } }, h("p", { use }, "x")));
    release(host);
    one("p").click();
    expect(press).not.toHaveBeenCalled();
    expect(signals.map((s) => s.aborted)).toEqual([true, true]);
    expect(host.textContent).toBe("x");
    release(host);
  });
});

describe("keys", () => {
  it("tells an empty key from none", () => {
    draw(host, h("input", null), h("input", { key: "" }));
    const second = host.querySelectorAll("input")[1] as HTMLInputElement;
    second.focus();
    draw(host, h("input", { key: "" }));
    expect(one("input")).toBe(second);
    expect(document.activeElement).toBe(second);
  });

  it("refuses two siblings with one key before anything changes", () => {
    draw(host, h("p", null, "before"));
    expect(() => {
      draw(
        host,
        h("p", null, "after"),
        h("ul", null, h("li", { key: "a" }), h("li", { key: "a" })),
      );
    }).toThrow(TypeError);
    expect(host.textContent).toBe("before");
  });

  it("does not look again into a still description that is the very same", () => {
    const list = h("ul", { still: true }, h("input", { type: "checkbox", checked: false }));
    draw(host, h("p", null, "1"), list);
    host.querySelector("input")?.click();
    draw(host, h("p", null, "2"), list);
    expect(host.querySelector("input")?.checked).toBe(true);
    expect(host.querySelector("p")?.textContent).toBe("2");
    draw(host, h("ul", null, h("li", { key: "a", class: "y" }, "b")));
    expect(host.innerHTML).toBe('<ul><li class="y">b</li></ul>');
  });

  it("always ends at the order it is told, with every kept row the same element", () => {
    const rows = fc.uniqueArray(fc.integer({ min: 0, max: 12 }), { maxLength: 12 });
    fc.assert(
      fc.property(
        fc.array(rows, { minLength: 1, maxLength: 6 }),
        fc.nat({ max: 12 }),
        (steps, focus) => {
          const list = document.createElement("ul");
          host.replaceChildren(list);
          let was = new Map<string, Element>();
          for (const step of steps) {
            draw(
              list,
              step.map((k) => h("li", { key: String(k), tabindex: "-1" }, k)),
            );
            expect([...list.children].map((e) => e.textContent)).toEqual(step.map(String));
            const now = new Map([...list.children].map((e) => [e.textContent, e]));
            for (const [k, el] of now) {
              expect(was.get(k) ?? el).toBe(el);
            }
            was = now;
            (now.get(String(focus)) as HTMLElement | undefined)?.focus();
          }
        },
      ),
      { numRuns: 60 },
    );
  });
});
