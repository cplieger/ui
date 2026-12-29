import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { installAnnouncer } from "../../feedback/announce/announce.js";
import { useSystemSheet } from "../../system/test-helpers/css.js";
import { form, type Form, type SaveAnswer, type Saving } from "./form.js";
import type { FieldOf } from "./fields.js";
import type { Values } from "./model.js";

useSystemSheet();

let host: HTMLElement;
let life: AbortController;
let sent: Saving[];
let answer: SaveAnswer | undefined;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  life = new AbortController();
  sent = [];
  answer = undefined;
});
afterEach(() => {
  life.abort();
  host.remove();
});

const make = (more: Partial<FieldOf<"file">> = {}, data: Values = {}): Form => {
  const made = form(host, {
    name: "Add a subtitle",
    fields: [
      { name: "file", label: "Subtitle", kind: "file", ...more },
      { name: "note", label: "Note", kind: "text" },
    ],
    save: (saving) => {
      sent.push(saving);
      return Promise.resolve(answer);
    },
    signal: life.signal,
  });
  made.show({ data });
  return made;
};
const box = (): HTMLElement => host.querySelector('[data-field="file"]') as HTMLElement;
const input = (): HTMLInputElement => box().querySelector("input") as HTMLInputElement;
const names = (): (string | undefined)[] =>
  [...box().querySelectorAll("li .cp-cell-stack")].map((el) => el.textContent);
const error = (): string | undefined => box().querySelector(".cp-field-error")?.textContent;
const file = (name: string, size = 10): File => new File([new Uint8Array(size)], name);
const transfer = (...files: readonly File[]): DataTransfer => {
  const all = new DataTransfer();
  for (const one of files) {
    all.items.add(one);
  }
  return all;
};
const choose = (...files: readonly File[]): void => {
  input().files = transfer(...files).files;
  input().dispatchEvent(new Event("change", { bubbles: true }));
};
const button = (label: string): HTMLButtonElement =>
  [...host.querySelectorAll("button")].find(
    (one) => one.textContent.trim() === label || one.getAttribute("aria-label") === label,
  ) as HTMLButtonElement;
const said = (): string =>
  [...document.querySelectorAll("[data-cp-live-regions] > *")].map((r) => r.textContent).join("|");
const save = async (): Promise<unknown> => {
  button("Save").click();
  await new Promise((done) => setTimeout(done));
  return sent.at(-1)?.values["file"];
};

describe("a file", () => {
  it("is chosen, named with its size, and sent as it is", async () => {
    make();
    const one = file("a.srt", 2048);
    choose(one);
    expect(names()).toEqual(["a.srt"]);
    expect(box().querySelector("[data-part=end]")?.textContent).toBe("2.0\u00a0KiB");
    expect(host.querySelector(".cp-savebar")?.textContent).toContain("1 unsaved change");
    expect(await save()).toBe(one);
    expect(host.querySelector(".cp-savebar")).toBeNull();
    // It has arrived, so the next save does not send it once more.
    expect(names()).toEqual([]);
    expect(input().files).toHaveLength(0);
  });

  it("can be dropped anywhere on its place", async () => {
    make();
    const one = file("a.srt");
    const zone = box().querySelector(".cp-drop") as HTMLElement;
    zone.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer(one), bubbles: true }));
    expect(names()).toEqual(["a.srt"]);
    expect(((await save()) as File).name).toBe("a.srt");
  });

  it("takes none while it is closed", () => {
    make({ closed: () => "Not now." });
    const zone = box().querySelector(".cp-drop") as HTMLElement;
    for (const what of ["dragover", "drop"]) {
      const event = new DragEvent(what, {
        dataTransfer: transfer(file("a.srt")),
        bubbles: true,
        cancelable: true,
      });
      zone.dispatchEvent(event);
      // Or the browser would leave the page for the file.
      expect(event.defaultPrevented).toBe(true);
      expect(zone.hasAttribute("data-cp-over")).toBe(false);
    }
    expect(names()).toEqual([]);
  });

  it("says what it takes", () => {
    make({ accept: [".srt", ".ass"], most: 1024 * 1024 });
    expect(input().accept).toBe(".srt,.ass");
    expect(box().querySelector(".cp-drop")?.textContent).toBe(
      "Drop a file hereor choose from this device: .srt, .ass, up to 1.0\u00a0MiB",
    );
  });

  it("is another one after the next choice, and none once it is removed", async () => {
    make();
    choose(file("a.srt"));
    choose(file("b.srt"));
    expect(names()).toEqual(["b.srt"]);
    button("Remove b.srt").focus();
    await userEvent.keyboard("{Enter}");
    expect(names()).toEqual([]);
    expect(input().files).toHaveLength(0);
    expect(document.activeElement).toBe(input());
    expect(host.querySelector(".cp-savebar")).toBeNull();
  });

  it("stays when another one is not taken, which is named with the reason", async () => {
    make({ accept: [".srt"], most: 100 });
    const good = file("a.srt");
    choose(good);
    choose(file("b.txt"));
    expect(names()).toEqual(["a.srt"]);
    expect(error()).toBe("b.txt was not added: only .srt files can be.");
    expect(input().getAttribute("aria-describedby")).toBe(
      box().querySelector(".cp-field-error")?.id,
    );
    expect(input().files?.[0]?.name).toBe("a.srt");
    choose(file("c.srt", 101));
    expect(error()).toMatch(/^c\.srt was not added: it is over 100/u);
    expect(await save()).toBe(good);
    expect(error()).toBeUndefined();
  });

  it("says no more of one that was not taken after the next that is", () => {
    make({ accept: [".srt"] });
    choose(file("b.txt"));
    expect(error()).toBeDefined();
    choose(file("a.srt"));
    expect(error()).toBeUndefined();
  });

  it("is asked for where it is needed", async () => {
    make({ needed: true });
    const note = host.querySelector('[data-field="note"] input') as HTMLInputElement;
    note.value = "x";
    note.dispatchEvent(new Event("input", { bubbles: true }));
    expect(await save()).toBeUndefined();
    expect(sent).toHaveLength(0);
    expect(error()).toBe("Fill this in.");
    expect(document.activeElement).toBe(input());
    choose(file("a.srt"));
    expect(error()).toBeUndefined();
  });

  it("is the corrected one when the same is chosen again, which the browser calls cancelled", async () => {
    make();
    choose(file("a.srt", 10));
    const corrected = file("a.srt", 12);
    input().addEventListener("click", (event) => {
      event.preventDefault();
    });
    input().click();
    input().dispatchEvent(new Event("cancel", { bubbles: true }));
    expect(box().querySelector("[data-part=end]")?.textContent).toContain("10");
    input().click();
    input().files = transfer(corrected).files;
    input().dispatchEvent(new Event("cancel", { bubbles: true }));
    expect(box().querySelector("[data-part=end]")?.textContent).toContain("12");
    expect(((await save()) as File).size).toBe(12);
  });

  it("is the first that can be taken of those that are dropped together", () => {
    make({ accept: [".srt"] });
    choose(file("b.nfo"), file("a.srt"));
    expect(names()).toEqual(["a.srt"]);
    expect(error()).toContain("b.nfo");
  });

  it("goes with everything else that is discarded", () => {
    make();
    choose(file("a.srt"));
    button("Discard").click();
    expect(names()).toEqual([]);
    expect(input().files).toHaveLength(0);
  });

  it("has the server's word at its place", async () => {
    make();
    choose(file("a.srt"));
    answer = { refused: [{ field: "file", text: "This is no subtitle." }] };
    await save();
    expect(error()).toBe("This is no subtitle.");
    expect(names()).toEqual(["a.srt"]);
  });

  it("is another value than another file with the same name", () => {
    make({}, { file: file("a.srt") });
    expect(names()).toEqual(["a.srt"]);
    choose(file("a.srt"));
    expect(host.querySelector(".cp-savebar")).not.toBeNull();
  });
});

describe("several files", () => {
  it("come one after the other, each once, and go one by one", async () => {
    installAnnouncer({ signal: life.signal });
    make({ several: true });
    expect(input().multiple).toBe(true);
    const [a, b, c] = [file("a.srt"), file("b.srt"), file("c.srt")];
    const again = new File([b], "b.srt", { lastModified: b.lastModified });
    choose(a, b);
    choose(again, c);
    expect(names()).toEqual(["a.srt", "b.srt", "c.srt"]);
    button("Remove b.srt").click();
    expect(names()).toEqual(["a.srt", "c.srt"]);
    await vi.waitFor(() => {
      expect(said()).toContain("b.srt removed");
    });
    expect(await save()).toEqual([a, c]);
  });

  it("are taken but for those that cannot be, each of which is named", () => {
    make({ several: true, accept: [".srt"] });
    choose(file("a.srt"), file("b.txt"), file("c.md"));
    expect(names()).toEqual(["a.srt"]);
    expect(error()).toBe(
      "b.txt was not added: only .srt files can be. c.md was not added: only .srt files can be.",
    );
  });

  it("can have one name, from two folders", async () => {
    make({ several: true });
    const [one, other] = [1, 2].map((at) => new File(["ab"], "a.srt", { lastModified: at }));
    choose(one as File);
    choose(other as File);
    expect(await save()).toEqual([one, other]);
  });
});
