import { toast } from "@cplieger/ui/toast";

// The gallery's own behaviour for the cards that do not run on src/ yet, in plain DOM.
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// Gallery behaviour: what the platform lacks, one small enhancer each, with
// no dependency.
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ------------------------------------------------------- settings form
// A change shows the save bar with its count; Save confirms on the button,
// Discard puts every field back.
for (const form of $$("form[data-settings]")) {
  const bar = $(".cp-savebar", form);
  // The theme and accent apply at once, so they are never unsaved.
  const fields = $$("input, select, textarea", form).filter((f) => f.name && !f.name.startsWith("g-") && !f.closest(".cp-savebar"));
  const value = (f) => (f.type === "checkbox" || f.type === "radio" ? f.checked : f.value);
  let saved = new Map(fields.map((f) => [f, value(f)]));
  const count = () => fields.filter((f) => saved.get(f) !== value(f)).length;
  const update = () => {
    const n = count();
    bar.hidden = n === 0;
    $("[data-part=count]", bar).textContent = `${n} unsaved change${n === 1 ? "" : "s"}`;
  };
  form.addEventListener("input", update);
  form.addEventListener("change", update);
  $("[data-discard]", form).addEventListener("click", () => {
    for (const f of fields) {
      if (f.type === "checkbox" || f.type === "radio") f.checked = saved.get(f);
      else f.value = saved.get(f);
    }
    update();
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const btn = $("[type='submit']", form);
    btn.dataset.state = "busy";
    btn.querySelector(".cp-icon").dataset.cpIcon = "spinner-arc";
    setTimeout(() => {
      btn.dataset.state = "done";
      btn.querySelector(".cp-icon").dataset.cpIcon = "check";
      saved = new Map(fields.map((f) => [f, value(f)]));
      setTimeout(() => {
        delete btn.dataset.state;
        btn.querySelector(".cp-icon").dataset.cpIcon = "download";
        update();
      }, 1200);
    }, 700);
  });
  update();
}

// --------------------------------------------------------------- sign-in
// An empty password is the field's error; a refused one is a notice over
// the form that names neither half, with a shake; any other signs in, the
// button confirming.
for (const form of $$("form[data-sign-in]")) {
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const btn = $("[type='submit']", form);
    if (btn.getAttribute("aria-disabled") === "true") return;
    const pw = $("input[type='password'], input[name='password']", form);
    const err = document.getElementById(pw.getAttribute("aria-describedby").split(" ").find((id) => id.endsWith("-error")));
    btn.setAttribute("aria-busy", "true");
    btn.setAttribute("aria-disabled", "true");
    $(".label", btn).textContent = "Signing in…";
    setTimeout(() => {
      btn.removeAttribute("aria-busy");
      btn.removeAttribute("aria-disabled");
      const refused = $("#si-refused", form);
      $(".label", btn).textContent = "Sign in";
      if (pw.value === "") {
        // A missing field is the field's own error.
        refused.hidden = true;
        pw.setAttribute("aria-invalid", "true");
        err.hidden = false;
        pw.focus();
      } else if (pw.value === "wrong") {
        // A refusal never says which half was wrong (design-account.md): a
        // notice over the form, and the password selected to type again.
        pw.removeAttribute("aria-invalid");
        err.hidden = true;
        refused.hidden = false;
        const panel = form.closest(".cp-panel");
        panel.classList.remove("g-refused");
        void panel.offsetWidth;
        panel.classList.add("g-refused");
        pw.focus();
        pw.select();
      } else {
        refused.hidden = true;
        pw.removeAttribute("aria-invalid");
        err.hidden = true;
        btn.dataset.state = "done";
        $(".label", btn).textContent = "Signed in";
        btn.querySelector(".cp-icon").dataset.cpIcon = "check";
      }
    }, 900);
  });
}

// ------------------------------------------------------- settings nav
// The category in view is the current one; a press scrolls to it.
const snav = $(".cp-settings-nav");
if (snav) {
  const links = $$("a", snav);
  const mark = (id) => links.forEach((a) => (a.getAttribute("href") === `#${id}` ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  const seen = new IntersectionObserver((entries) => {
    const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (top) mark(top.target.id);
  }, { rootMargin: "-20% 0px -60% 0px" });
  for (const a of links) {
    const sec = document.getElementById(a.getAttribute("href").slice(1));
    if (sec) seen.observe(sec);
  }
}

// ===================================================== pieces for app screens

// --------------------------------------------- settings across sections
// A dot on each category with unsaved changes, in the nav and the select; a
// guard when leaving with unsaved changes; a banner when the settings
// changed elsewhere; and Save's error summary links a field in any section.
for (const form of $$("form[data-settings]")) {
  const links = $$(".cp-settings-nav a");
  const select = $(".g-cat-select select");
  const dirtySections = () => {
    const set = new Set();
    for (const f of $$("input, select, textarea", form)) {
      if (!f.name || f.name.startsWith("g-")) continue;
      // A select has no defaultValue: its saved choice is the option marked selected.
      const was = f.type === "checkbox" || f.type === "radio" ? f.defaultChecked : f.tagName === "SELECT" ? ([...f.options].find((o) => o.defaultSelected) ?? f.options[0])?.value : f.defaultValue;
      const now = f.type === "checkbox" || f.type === "radio" ? f.checked : f.value;
      if (was !== now) set.add(f.closest("section")?.id);
    }
    return set;
  };
  const mark = () => {
    const d = dirtySections();
    for (const a of links) a.toggleAttribute("data-dirty", d.has(a.getAttribute("href").slice(1)));
    if (select) for (const o of select.options) o.textContent = `${d.has(o.value) ? "• " : ""}${o.dataset.label}`;
  };
  if (select) {
    for (const o of select.options) o.dataset.label = o.textContent;
    select.addEventListener("change", () => document.getElementById(select.value).scrollIntoView({ behavior: reduced() ? "auto" : "smooth" }));
  }
  form.addEventListener("input", mark);
  form.addEventListener("change", mark);
  $("[data-discard]", form).addEventListener("click", () => setTimeout(mark));
  addEventListener("beforeunload", (e) => {
    if (dirtySections().size) e.preventDefault();
  });
  $("[data-elsewhere]")?.addEventListener("click", () => ($("#st-elsewhere").hidden = false));
  $("[data-keep-mine]")?.addEventListener("click", () => {
    $("#st-elsewhere").hidden = true;
    toast({ kind: "success", title: "Loaded the latest", body: "Your 1 unsaved change is still here." });
  });
  form.addEventListener("submit", (e) => {
    const name = $("#st-name", form);
    const summary = $("#st-summary");
    if (name.value.trim() === "") {
      e.stopImmediatePropagation();
      e.preventDefault();
      name.setAttribute("aria-invalid", "true");
      $("#st-name-error").hidden = false;
      summary.hidden = false;
      summary.focus();
    } else {
      name.removeAttribute("aria-invalid");
      $("#st-name-error").hidden = true;
      summary.hidden = true;
      for (const f of $$("input, select, textarea", form)) {
        if (f.type === "checkbox" || f.type === "radio") f.defaultChecked = f.checked;
        else if (f.tagName === "SELECT") for (const o of f.options) o.defaultSelected = o.selected;
        else f.defaultValue = f.value;
      }
      setTimeout(mark, 0);
    }
  }, { capture: true });
}

// ===================================================== the word glide

// A word that changes, Grab to Grabbed: the label's box glides to the new
// word's width, so the button never sits wider than what it says.
for (const roll of $$(".roll")) {
  const btn = roll.closest("button");
  const [rest, done] = $$(":scope > span", roll);
  const idle = rest.textContent;
  // A row action keeps one footprint across all its words (idle, busy, done):
  // an end margin takes up what the current word leaves and glides with it,
  // so its start edge, its icon and the buttons beside it never move.
  const hold = btn.closest('[data-col="actions"]');
  const measure = (text) => {
    const keep = rest.textContent;
    rest.textContent = text;
    const w = rest.scrollWidth;
    rest.textContent = keep;
    return w;
  };
  const fit = () => {
    const now = btn.classList.contains("grabbed") || btn.dataset.state === "done" ? done : rest;
    const widest = () => Math.max(measure(idle), done.scrollWidth, measure(btn.dataset.busyWords ?? idle));
    const w = now.scrollWidth;
    roll.style.inlineSize = `${w}px`;
    if (hold) btn.style.marginInlineEnd = `${widest() - w}px`;
  };
  new MutationObserver(fit).observe(btn, { attributes: true, attributeFilter: ["class", "data-state"] });
  new ResizeObserver(fit).observe(rest);
  fit();
}
