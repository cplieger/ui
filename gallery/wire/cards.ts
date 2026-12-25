/**
 * cards.ts: what every page of the gallery needs because it shows many
 * samples at once, and because it is served over plain HTTP.
 */

// The gallery serves its fake screens from a loopback HTTP port, which the
// screens refuse as plain HTTP; the demo reads its page as HTTPS instead.
if (location.protocol === "http:" && ["127.0.0.1", "localhost"].includes(location.hostname)) {
  Object.defineProperty(globalThis, "origin", {
    value: location.origin.replace(/^http:/, "https:"),
    configurable: true,
  });
}

// A page holds many cards with a region or a pager of the same name; the
// card's own heading leads each name, as a page with one screen never needs.
let cardNames = 0;
function nameByCard(section: Element): void {
  const card = section.closest(".card");
  const own = card?.querySelector(":scope > h2");
  const by = section.getAttribute("aria-labelledby");
  if (own === null || own === undefined || by === null) {
    return;
  }
  if (own.id === "") {
    cardNames += 1;
    own.id = `card-${String(cardNames)}`;
  }
  if (!by.split(" ").includes(own.id)) {
    section.setAttribute("aria-labelledby", `${own.id} ${by}`);
  }
}
const named = (): void => {
  for (const section of document.querySelectorAll(".card section[aria-labelledby]")) {
    nameByCard(section);
  }
  for (const box of document.querySelectorAll(
    ".card nav[aria-label], .card [role='region'][aria-label]",
  )) {
    const card = box.closest(".card")?.querySelector(":scope > h2")?.textContent ?? "";
    const label = box.getAttribute("aria-label") ?? "";
    if (card !== "" && !label.startsWith(`${card}: `)) {
      box.setAttribute("aria-label", `${card}: ${label}`);
    }
    if (box.localName !== "nav") {
      continue;
    }
    for (const a of box.querySelectorAll("a")) {
      if (card !== "" && a.getAttribute("aria-label") === null) {
        a.setAttribute("aria-label", `${a.textContent}, ${card}`);
      }
    }
  }
};
named();
new MutationObserver(named).observe(document.body, {
  subtree: true,
  childList: true,
  attributeFilter: ["aria-labelledby", "aria-label"],
});

export {};
