/**
 * settings.ts — the access settings: how single sign-on sits beside local
 * sign-in, each choice checked with the server for any admin and applied
 * by an owner, as docs/guide/screens.md "Admin" describes. The app's own
 * second-factor settings take their words from `AccountWords`.
 * @module
 */

import {
  authCode,
  authReason,
  type AuthErr,
  type MeResponse,
  type Readiness,
  type ReadinessRefusal,
  type SSOMode,
  type StateResponse,
} from "@cplieger/access";

import { enhanceConfirm } from "../../buttons/confirm/confirm.js";
import type { Tone } from "../../foundations/icons/glyph.js";
import { toggleId } from "../../core/aria-list/aria-list.js";
import { h, setAttr } from "../../core/tree/tree.js";
import { failedReturn, genericSignedIn, lost, noRight, type Said } from "./answer.js";
import { about, accountForm, accountId, actionButton, heading, infoGlyph, line } from "./dom.js";
import { screenPart } from "./part.js";
import {
  cycle,
  ENDED,
  latest,
  read,
  retryButton,
  slot,
  untilEnded,
  isOver,
  failedRead,
} from "./screen.js";
import { may, signedInScreen, type SignedInOptions } from "./signed-in.js";
import type { AccountWords } from "./words.js";
import { isTag } from "../../core/realm/realm.js";

export type AccessSettingsOptions = Omit<SignedInOptions, "parts" | "search">;

export interface AccessSettingsScreen {
  /** Reads the app's mode and the viewer again and redraws. */
  refresh(): Promise<void>;
}

const MODES: readonly SSOMode[] = ["alongside", "for_linked", "only"];

/** The words of a state the owner fixes elsewhere, which both the
 *  readiness read and the change answer; undefined for any other. `owner`:
 *  the viewer is an owner, whose own break-glass sign-in the server
 *  checks; for another admin, it checks whether any owner holds one. */
function blocker(
  r: ReadinessRefusal | undefined,
  w: AccountWords,
  owner: boolean,
): string | undefined {
  if (r?.code === "auth_oidc_unavailable") {
    return w["settings.needsOidc"];
  }
  if (r?.code !== "auth_forbidden") {
    return undefined;
  }
  switch (r.reason) {
    case "owner_needs_break_glass":
      return owner ? w["settings.needsBreakGlass"] : w["auth_forbidden.owner_needs_break_glass"];
    case "registration_enabled":
    case "not_owner":
      return w[`auth_forbidden.${r.reason}`];
    default:
      return w.auth_forbidden;
  }
}

/** `r` as the refusal a readiness read reports. */
function refusalOf(r: AuthErr): ReadinessRefusal | undefined {
  const code = authCode(r);
  const reason = authReason(r);
  return code === undefined ? undefined : { code, ...(reason === undefined ? {} : { reason }) };
}

/** A refusal worth sending again as it is: no answer, or a server that
 *  was busy or down for a moment. */
const passing = (r: AuthErr): boolean => {
  const code = authCode(r);
  return r.status === 0 || code === "accounts_unavailable" || code === "auth_busy";
};

/**
 * Fills `region` with the SSO mode's three choices for an admin of a
 * multi-user app, each previewed by the server; only an owner applies
 * one. It stays empty for anyone else.
 */
export function mountAccessSettings(
  region: HTMLElement,
  options: AccessSettingsOptions,
): AccessSettingsScreen {
  const x = signedInScreen(region, options, { screen: "settings", viewer: () => undefined });
  const { client, w, level, signal, life, back } = x;

  const root = h("section", { class: "cp-stack" });
  const headline = heading(level, w["settings.title"]);
  headline.tabIndex = -1;
  root.setAttribute("aria-labelledby", headline.id);
  const notices = slot(h("div"), headline);
  notices.root.dataset["part"] = "notice";
  const content = h("div", { class: "cp-stack" });
  content.dataset["part"] = "sso-mode";
  root.append(headline, notices.root, content);
  /** A failed return's notice, shown on the first draw: it names the state's provider. */
  let unsaid = back.kind === "error";
  if (back.kind === "stepped_up" && x.again === undefined) {
    notices.show("success", w["stepUp.returned"]);
  }
  let current: SSOMode = "alongside";
  let owner = false;

  const wordsFor = (r: AuthErr): Said => {
    const said = blocker(refusalOf(r), w, owner);
    return said === undefined ? genericSignedIn(r, w) : { tone: "danger", text: said };
  };

  // access answers the readiness read to whoever manages people, and the
  // change only to an owner.
  const shows = (me: MeResponse): boolean => !me.single_user && may(me, "users");

  const part = screenPart<{ readonly state: StateResponse; readonly me: MeResponse }>({
    content,
    scope: region,
    heading: headline,
    busy: region,
    notices,
    signal,
    read: async () => {
      const [state, me] = await Promise.all([read(() => client.state()), read(() => x.me())]);
      if (state.ok) {
        x.state = state.data;
      }
      return me.ok && state.ok
        ? { ok: true, data: { state: state.data, me: me.data } }
        : failedRead(me, state);
    },
    refused: (r, again) => {
      if (!root.isConnected) {
        region.replaceChildren(root);
      }
      if (noRight(r)) {
        notices.show("danger", w.auth_right_required);
      } else {
        x.unread(r, notices, again);
      }
    },
    draw: ({ state, me }) => {
      if (!shows(me)) {
        region.replaceChildren();
        return;
      }
      if (!root.isConnected) {
        region.replaceChildren(root);
      }
      current = state.sso;
      owner = me.owner;
      draw(state.oidc_provider === undefined);
      if (unsaid && back.kind === "error") {
        unsaid = false;
        const said = failedReturn(back.code, w, x.provider);
        notices.show(said.tone, said.text);
      }
    },
  });

  /** `off`: the state names no provider, which it does while single
   *  sign-on is off for a reason every mode's readiness then answers. */
  function draw(off: boolean): void {
    // One form's readiness reads: a newer choice drops an older one's answer.
    const checks = latest(signal);
    const form = accountForm("cp-form");
    const set = h("fieldset", { class: "cp-choices" });
    const asks = w["settings.mode"](x.provider);
    const legend = h("legend", { class: "cp-label" }, asks);
    if (owner) {
      legend.append(infoGlyph(about(w, asks, w["settings.help"])));
      set.setAttribute("aria-label", asks);
    }
    set.append(legend);
    const name = accountId("sso");
    const radios = MODES.map((mode) => {
      const choice = h("label", { class: "cp-list-row" });
      const input = h("input", { class: "cp-radio" });
      input.type = "radio";
      input.name = name;
      input.value = mode;
      input.checked = mode === current;
      input.dataset["cpAction"] = `sso-${mode}`;
      const words = h("span", { class: "cp-cell-stack" });
      words.append(h("span", {}, w["settings.modeOf"](mode)));
      words.append(h("small", {}, w["settings.modeLine"](mode, x.provider)));
      choice.append(input, words);
      set.append(choice);
      return input;
    });
    const help = line("cp-help", owner ? w["settings.help"] : w["auth_forbidden.not_owner"]);
    // Whoever may choose finds it behind the glyph, and the others why they cannot.
    help.hidden = owner;
    help.id = accountId("sso-help");
    const parts: HTMLElement[] = [set, help];
    toggleId(set, "aria-describedby", help.id, true);
    const readiness = slot(h("div"), () => radios.find((r) => r.checked));
    readiness.root.dataset["part"] = "readiness";
    const apply = actionButton(w["settings.apply"], { primary: true, type: "submit" });
    apply.hidden = true;
    const confirm = enhanceConfirm(apply, {
      busy: w["settings.applyBusy"],
      done: w["settings.applyDone"],
      ...life,
    });
    form.append(...parts, readiness.root, apply);
    content.replaceChildren(form);

    let chosen = current;
    /** Why single sign-on is off, shown under the current mode until the
     *  owner fixes it. */
    let standing: string | undefined;
    const label = (mode: SSOMode): string => w["settings.modeOf"](mode);

    const retry = (mode: SSOMode): HTMLButtonElement =>
      retryButton(w["generic.retry"], () => choose(mode));

    const outcome = (mode: SSOMode, r: Readiness): { readonly tone: Tone; readonly node: Node } => {
      const lines = [
        ...(r.locked_out > 0 ? [w["settings.lockedOut"](r.locked_out)] : []),
        ...(r.methods_made_dormant > 0 ? [w["settings.dormant"](r.methods_made_dormant)] : []),
        ...(r.methods_restored > 0 ? [w["settings.restored"](r.methods_restored)] : []),
        ...(r.temporary_passwords_withdrawn > 0
          ? [w["settings.withdrawn"](r.temporary_passwords_withdrawn)]
          : []),
      ];
      const tone = r.locked_out > 0 || r.temporary_passwords_withdrawn > 0 ? "warning" : "neutral";
      if (lines.length === 0) {
        return { tone, node: document.createTextNode(w["settings.noChange"]) };
      }
      const box = h("div", { class: "cp-stack" });
      box.dataset["gap"] = "tight";
      const list = h("ul", { class: "cp-stack" });
      // WebKit reads a list drawn with no markers as a group unless its role
      // says list: https://scottohara.me/blog/2019/01/12/lists-and-safari.html
      list.setAttribute("role", "list");
      list.dataset["gap"] = "tight";
      for (const l of lines) {
        list.append(h("li", {}, l));
      }
      box.append(h("p", {}, w["settings.changes"](label(mode))), list);
      return { tone, node: box };
    };

    async function choose(mode: SSOMode): Promise<void> {
      if (signal.aborted) {
        return;
      }
      setAttr(apply, "hidden", "");
      readiness.clear();
      chosen = mode;
      const fresh = checks.start();
      if (mode === current) {
        readiness.root.removeAttribute("aria-busy");
        if (standing !== undefined) {
          readiness.show("neutral", standing);
        }
        return;
      }
      setAttr(readiness.root, "aria-busy", "true");
      readiness.root.replaceChildren(line("cp-help", w["settings.checking"]));
      const r = await untilEnded(() => read(() => client.adminSSOReadiness(mode)), signal);
      if (r === ENDED || !fresh()) {
        if (isOver(signal)) {
          readiness.root.removeAttribute("aria-busy");
        }
        return;
      }
      readiness.root.removeAttribute("aria-busy");
      if (!r.ok) {
        if (noRight(r)) {
          part.failed(r);
        } else if (!x.over(r)) {
          const said = wordsFor(r);
          readiness.show(said.tone, said.text, passing(r) ? retry(mode) : undefined);
        }
        return;
      }
      const refusal = r.data.refusal;
      if (refusal !== undefined) {
        // An app without a provider lacks nothing.
        const isBare = refusal.code === "auth_oidc_unavailable";
        readiness.show(
          isBare ? "neutral" : "danger",
          blocker(refusal, w, owner) ?? w["generic.server"],
        );
        return;
      }
      const said = outcome(mode, r.data);
      readiness.show(said.tone, said.node);
      setAttr(apply, "hidden", owner ? null : "");
    }

    async function standOff(): Promise<void> {
      // A choice made meanwhile keeps its own read: this one only fills
      // `standing`, shown while the current mode stays chosen.
      const r = await untilEnded(() => read(() => client.adminSSOReadiness(current)), signal);
      if (r === ENDED || !form.isConnected) {
        return;
      }
      if (!r.ok && noRight(r)) {
        part.failed(r);
        return;
      }
      if (!r.ok && x.over(r)) {
        return;
      }
      const refusal = r.ok ? r.data.refusal : refusalOf(r);
      if (refusal?.code === "auth_oidc_unavailable") {
        standing = blocker(refusal, w, owner);
        if (chosen === current && standing !== undefined) {
          readiness.show("neutral", standing);
        }
      }
    }
    if (off) {
      void standOff();
    }

    set.addEventListener(
      "change",
      (e) => {
        const target = e.target;
        if (isTag(target, "input") && radios.includes(target)) {
          void choose(target.value as SSOMode);
        }
      },
      life,
    );

    form.addEventListener("submit", () => {
      const mode = chosen;
      if (apply.hidden || mode === current) {
        return;
      }
      notices.clear();
      void cycle(
        confirm,
        () =>
          x.write(
            "auth.admin_sso_apply",
            w["settings.recent"],
            () => client.adminApplySSO(mode),
            "",
          ),
        (a) => a.kind === "done" && a.result.ok,
      ).then((got) => {
        if (got === undefined || signal.aborted) {
          return;
        }
        const a = got.answer;
        if (a.kind !== "done") {
          x.settle(a, readiness);
          return;
        }
        const r = a.result;
        if (r.ok) {
          current = mode;
          setAttr(apply, "hidden", "");
          readiness.clear();
          notices.show("success", w["settings.applied"](label(mode)));
          return;
        }
        if (x.over(r)) {
          return;
        }
        if (noRight(r)) {
          part.failed(r);
          return;
        }
        if (lost(a)) {
          const words = wordsFor(r);
          notices.show(words.tone, words.text);
          void part.refresh();
          return;
        }
        // A change refused for the state it meets, the readiness read's own
        // refusal, holds until the owner fixes that state and chooses again.
        setAttr(apply, "hidden", passing(r) ? null : "");
        const said = wordsFor(r);
        readiness.show(said.tone, said.text);
      });
    });
  }

  void part.load();
  return {
    refresh: async () => {
      await part.refresh();
    },
  };
}
