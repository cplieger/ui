import { afterEach, describe, expect, it } from "vitest";

import { layoutPasses, mostPasses, readInOneFrame } from "../../core/test-helpers/layout-passes.js";
import { enhanceScrollRegion } from "../../core/scroll-region/scroll-region.js";
import { sizedAt } from "./bone.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

const twoFrames = (): Promise<void> =>
  new Promise((done) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        done();
      });
    });
  });

function sized(): { holder: HTMLElement; stand: HTMLElement } {
  const holder = document.createElement("div");
  holder.style.inlineSize = "300px";
  const stand = document.createElement("div");
  stand.style.blockSize = "40px";
  holder.append(stand);
  document.body.append(holder);
  sizedAt(stand, holder, 1);
  return { holder, stand };
}

const kept = (stand: HTMLElement): boolean => stand.style.getPropertyValue("block-size") !== "";

describe("sizedAt", () => {
  it("drops a stand's sizes once its holder's width changes, and keeps them at the same width", async () => {
    const narrowed = sized();
    const taller = sized();
    await twoFrames();
    narrowed.holder.style.inlineSize = "200px";
    taller.holder.style.blockSize = "90px";
    await expect.poll(() => kept(narrowed.stand)).toBe(false);
    await twoFrames();
    expect([narrowed.stand.dataset["cpSizedAt"], kept(taller.stand)]).toEqual([undefined, true]);
  });

  it("drops a copy's sizes as it goes in under another holder, and keeps the first's", async () => {
    const { stand } = sized();
    const elsewhere = document.createElement("div");
    elsewhere.style.inlineSize = "300px";
    document.body.append(elsewhere);
    const copy = stand.cloneNode(true) as HTMLElement;
    elsewhere.append(copy);
    await Promise.resolve();
    expect([kept(copy), kept(stand)]).toEqual([false, true]);
  });

  it("reads its holders' widths in the page's shared frame, with the other elements' reads", async () => {
    const all = Array.from({ length: 8 }, () => sized());
    const region = document.body.appendChild(document.createElement("div"));
    Object.assign(region.style, { inlineSize: "40rem", overflow: "hidden" });
    region.append(Object.assign(document.createElement("span"), { textContent: "x".repeat(60) }));
    enhanceScrollRegion(region, { label: "Log", signal: life.signal });
    await twoFrames();
    const passes = await layoutPasses(
      document.body,
      () => {
        for (const { holder } of all) {
          holder.style.inlineSize = "200px";
        }
        region.style.inlineSize = "4rem";
      },
      () => all.every(({ stand }) => !kept(stand)) && region.getAttribute("role") === "region",
    );
    expect(mostPasses(passes)).toBe(1);
    expect(readInOneFrame(passes, [...all.map(({ holder }) => holder), region])).toBe(true);
  });
});
