/**
 * first.ts: the first start of an app: the parts of its settings one after
 * another, and a look over all of them at the end. It opens by itself for
 * whoever may set the first part, until that was saved once; every step can
 * be left out, and all of it stands in the settings as well.
 * @module
 */

import { notice } from "../../src/feedback/notice/notice.js";
import { place } from "./address.js";
import { button, failure, glyph, h, link, type Child } from "./draw.js";
import { at, foreign } from "./entry.js";
import type { Page, View } from "./run.js";
import type { Shape } from "./screens.js";
import { copyHolds, sectionView, titleOf, type Copy } from "./sections.js";
import { settingFacts, type Told } from "./setting-fields.js";
import { section, sheet } from "./sheet.js";

/** The last step, after all parts. No part can have this name. */
const END = "look-over";
const startAt = (page: Page): string => `${page.settings}/start`;
/** The parts the app asks for at first, of which this person may set. */
const stepsOf = (page: Page): readonly string[] =>
  (page.app.first ?? []).filter((x) => page.may(`settings.save_${x}`));

interface Now {
  readonly value: Readonly<Record<string, unknown>>;
  readonly at: string;
  /** Empty while nobody has saved this part. */
  readonly by: string;
}
/** Where the first start is, while nobody has set the first part and this
 *  person may. */
export async function begins(page: Page): Promise<string | undefined> {
  const one = page.app.first?.[0];
  const mine = one !== undefined && page.may(`settings.save_${one}`);
  const a = mine ? await page.look(`settings.get_${one}`) : undefined;
  return a?.ok === true && (a.value as Now).by === "" ? startAt(page) : undefined;
}

/** The first start's page, or none when the address names no step of it. */
export function firstView(page: Page, url: URL, signal: AbortSignal): View | undefined {
  const { say } = page.said;
  const start = startAt(page);
  const steps = stepsOf(page);
  if ((url.pathname !== start && !url.pathname.startsWith(`${start}/`)) || steps.length === 0) {
    return undefined;
  }
  const asked = url.pathname.slice(start.length + 1).replace(/\/$/, "");
  const here = asked === "" ? 0 : asked === END ? steps.length : steps.indexOf(asked);
  if (here === -1) {
    return undefined;
  }
  const names = [...steps.map((x) => titleOf(page, x)), say("first.over")];
  const to = (i: number): string => (i === 0 ? start : `${start}/${steps[i] ?? END}`);
  const way = (
    path: string,
    look: Readonly<Record<string, string | undefined>>,
    ...kids: Child[]
  ): Child => {
    const there = place(path);
    return there !== undefined && link(there, look, ...kids);
  };
  const state = (i: number): "done" | "current" | "todo" =>
    i < here ? "done" : i === here ? "current" : "todo";
  const hidden = (words: string): HTMLElement => h("span", { class: "cp-visually-hidden" }, words);
  const count = say("first.at", { at: here + 1, of: names.length });
  const track = h(
    "div",
    { class: "cp-page-steps" },
    h(
      "ol",
      { class: "cp-steps", role: "list", "aria-label": say("first.steps") },
      ...names.map((name, i) =>
        h(
          "li",
          { "data-state": state(i), "aria-current": i === here ? "step" : undefined },
          i < here ? way(to(i), {}, name) : name,
          i !== here && hidden(say(`first.${state(i)}`)),
        ),
      ),
    ),
    h(
      "p",
      { class: "cp-steps-compact" },
      count,
      hidden(`: ${names.map((x, i) => `${x}${say(`first.${state(i)}`)}`).join("; ")}`),
    ),
  );
  const title = names[here] ?? "";
  const name = steps[here];
  const view =
    name === undefined
      ? overView(page, title, steps, to, signal)
      : sectionView(page, name, signal, {
          title,
          save: say("first.save"),
          next: () => {
            page.go(to(here + 1));
          },
        });
  // The heading takes the focus, so it says where one is as well.
  view.root.querySelector("h1")?.prepend(hidden(`${count}: `));
  for (const [i, x] of steps.slice(0, here).entries()) {
    void page.look(`settings.get_${x}`).then((a) => {
      if (!signal.aborted && a.ok && (a.value as Now).by === "") {
        leftOut(track, i, say("first.left"));
      }
    });
  }
  const instead = h("div", {});
  if (here === 0) {
    void copyInstead(page, instead, signal);
  }
  const ways = h(
    "div",
    { class: "cp-toolbar cp-page-ways" },
    here > 0 &&
      way(
        to(here - 1),
        { class: "cp-button", "data-variant": "quiet" },
        glyph("arrow-left"),
        say("first.back"),
      ),
    name === undefined
      ? way(
          "/",
          { class: "cp-button", "data-variant": "primary" },
          say("first.open", { name: page.app.name }),
        )
      : way(to(here + 1), { class: "cp-button", "data-variant": "quiet" }, say("first.skip")),
  );
  return {
    ...view,
    // For the window's name; on the page the steps above the heading say it.
    title: `${count}: ${title}`,
    root: h("div", { class: "cp-stack cp-page-form" }, track, instead, view.root, ways),
  };
}

/** A step behind the person that nobody has set keeps its number. */
function leftOut(track: HTMLElement, i: number, words: string): void {
  const li = track.querySelectorAll<HTMLElement>(".cp-steps > li")[i];
  const said = li?.querySelector(".cp-visually-hidden");
  const short = track.querySelector(".cp-steps-compact > .cp-visually-hidden");
  if (li !== undefined && said != null && short !== null) {
    const name = li.firstElementChild?.textContent ?? "";
    short.textContent = short.textContent.replace(`${name}${said.textContent}`, name + words);
    li.dataset["state"] = "todo";
    said.textContent = words;
  }
}

/** Whoever moves house begins with a copy instead: said when there is one in
 *  which the first part was set. A new app soon has a copy of itself, too. */
async function copyInstead(page: Page, room: HTMLElement, signal: AbortSignal): Promise<void> {
  const to = place(`${page.settings}/copies`);
  if (to === undefined || !page.may("copies.restore") || !page.may("copies.list")) {
    return;
  }
  const a = await page.look("copies.list");
  const newest = (a.ok ? (a.value as { items: readonly Copy[] }).items : []).find((c) =>
    copyHolds(c, (page.app.first ?? []).slice(0, 1)),
  );
  if (newest !== undefined && !signal.aborted) {
    room.replaceChildren(
      notice("neutral", page.say("first.copy", { time: at(newest.made, page.lang) }), {
        action: link(to, { class: "cp-button" }, page.say("first.copy_open")),
      }),
    );
  }
}

/** All parts as they now are, each with a way back to it. */
function overView(
  page: Page,
  title: string,
  steps: readonly string[],
  to: (i: number) => string,
  signal: AbortSignal,
): View {
  const { say } = page.said;
  const { SHAPES, CALLS } = page.app.api;
  let turn = 0; // which reading counts: only the newest
  const read = async (): Promise<void> => {
    const mine = ++turn;
    const [all, ...parts] = await Promise.all([
      s.send("settings.sections"),
      ...steps.map((x) => s.send(`settings.get_${x}`)),
    ]);
    if (signal.aborted || mine !== turn) {
      return;
    }
    s.show([all], () => {
      const about = (all.ok ? all.value : undefined) as {
        readonly items: readonly { readonly name: string; readonly fields: readonly Told[] }[];
      };
      s.meta.textContent = say("first.over_lead", { name: page.app.name });
      return parts.map((a, i) => {
        const name = steps[i] ?? "";
        if (!a.ok) {
          const again = button(say("page.again"), { icon: "refresh-cw" });
          again.addEventListener("click", () => void read());
          return section(
            titleOf(page, name),
            undefined,
            failure(say("page.failed"), page.why(a), again),
          );
        }
        const now = a.value as Now;
        const out: Shape | undefined = SHAPES[CALLS[`settings.get_${name}`]?.out?.r ?? ""];
        const facts = settingFacts(page, {
          set: name,
          told: about.items.find((x) => x.name === name)?.fields ?? [],
          shape: out?.f?.["value"],
          value: now.value,
        });
        const back = place(to(i));
        return section(
          titleOf(page, name),
          now.by === ""
            ? say("first.kept")
            : say("set.by", { who: foreign(now.by), time: at(now.at, page.lang) }),
          h(
            "dl",
            { class: "cp-facts" },
            ...facts.flatMap(([word, value]) => [h("dt", {}, word), h("dd", {}, value)]),
          ),
          back !== undefined &&
            h(
              "div",
              {},
              link(
                back,
                {
                  class: "cp-button",
                  "data-size": "sm",
                  "aria-label": `${say("first.change")}: ${titleOf(page, name)}`,
                },
                say("first.change"),
              ),
            ),
        );
      });
    });
  };
  const s = sheet(page, title, read);
  for (const x of steps) {
    page.hear(`settings.get_${x}`, () => void read(), signal);
  }
  void read();
  return { root: s.root, title };
}
