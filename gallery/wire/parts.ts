/**
 * parts.ts — the gallery's card with the parts of a page that show one thing:
 * two films from a made-up server that is slow, fails when asked to, and grows
 * old; and one with the filters of a list.
 */

import { facts, figures, filters, head, text, type Filter } from "@cplieger/ui/parts";

const FILMS = [
  { id: "1", title: "Akira", studio: "TMS", year: "1988", size: "12.4 GB", missing: 0, words: 3 },
  {
    id: "2",
    title: "Paprika",
    studio: "Madhouse",
    year: "2006",
    size: "8.1 GB",
    missing: 2,
    words: 1,
  },
] as const;
const host = document.getElementById("parts-host");
if (host !== null) {
  const box = (): HTMLElement => {
    const one = document.createElement("div");
    host.append(one);
    return one;
  };
  let at = 0;
  let fails = false;
  const retry = (): void => {
    read();
  };
  const top = head(box(), { retry });
  const counts = figures(box(), { name: "Subtitles", retry });
  const about = facts(box(), { retry });
  const story = text(box(), { markdown: true });
  const wait = (): Promise<void> =>
    new Promise((done) => {
      setTimeout(done, 900);
    });
  const read = (): void => {
    const film = FILMS[at % FILMS.length] ?? FILMS[0];
    const of = film.id;
    for (const part of [top, counts, about, story]) {
      part.show({ of });
    }
    setTimeout(() => {
      if (fails) {
        fails = false;
        about.show({ of, failed: "The server did not answer." });
        return;
      }
      top.show({
        of,
        is: {
          title: film.title,
          state:
            film.missing > 0
              ? { state: "Missing", tone: "danger" }
              : { state: "Complete", tone: "success" },
          line: [film.studio, film.year],
          back: { text: "All films", href: "#parts" },
          acts: [
            { name: "find", label: "Find subtitles", first: true, run: wait },
            { name: "hold", label: "Leave it alone", run: wait },
            {
              name: "drop",
              label: "Remove",
              danger: true,
              closed: "A search is running.",
              run: wait,
            },
          ],
        },
      });
      counts.show({
        of,
        is: [
          { label: "Subtitles", value: film.words, href: "#parts" },
          {
            label: "Missing",
            value: film.missing,
            ...(film.missing > 0 && { tone: "warning" as const, note: "Since Monday" }),
          },
        ],
      });
      about.show({
        of,
        is: [
          { label: "Size", value: film.size },
          { label: "Folder", value: { code: `/films/${film.title}` } },
          { label: "Added", value: { at: Date.now() - 86_400_000 * 3 } },
        ],
      });
      story.show({ of, is: `**${film.title}** was made by ${film.studio} in ${film.year}.` });
    }, 1000);
  };
  const on = (what: string, run: () => void): void => {
    document.querySelector(`[data-parts="${what}"]`)?.addEventListener("click", run);
  };
  on("other", () => {
    at += 1;
    read();
  });
  on("fail", () => {
    fails = true;
    read();
  });
  on("old", () => {
    about.show({ asOf: Date.now() - 3_600_000 });
  });
  read();
}

const side = document.getElementById("filters-host");
const told = document.getElementById("filters-told");
if (side !== null && told !== null) {
  let now: readonly Filter[] = [
    { name: "q", label: "Search titles", kind: "search" },
    {
      name: "state",
      label: "State",
      kind: "choices",
      value: ["missing"],
      choices: [
        { value: "missing", text: "Missing", count: 9 },
        { value: "worse", text: "Not the best", count: 41 },
        { value: "best", text: "On the best", count: 268 },
      ],
    },
    {
      name: "arr",
      label: "From",
      kind: "choice",
      choices: [
        { value: "sonarr", text: "Sonarr", count: 201 },
        { value: "radarr", text: "Radarr", count: 117 },
      ],
    },
    { name: "new", label: "Only new ones", kind: "yes" },
    {
      name: "sort",
      label: "Order",
      kind: "order",
      value: "-added",
      choices: [
        { value: "-added", text: "Newest first" },
        { value: "title", text: "By title" },
      ],
    },
  ];
  const part = filters(side, {
    name: "Filters of the library",
    onChange: (name, value) => {
      now = now.map((one) => (one.name === name ? ({ ...one, value } as Filter) : one));
      show();
    },
  });
  const show = (): void => {
    part.show({ is: now });
    told.textContent = now
      .filter(({ value }) => value !== undefined)
      .map(({ name, value }) => `${name}=${String(value)}`)
      .join("  ");
  };
  show();
}
