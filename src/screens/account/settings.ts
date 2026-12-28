/**
 * settings.ts — the access settings: how single sign-on sits beside local
 * sign-in, each choice checked with the server for any admin and applied
 * by an owner, as docs/guide/screens.md "Admin" describes. The app's own
 * second-factor settings take their words from `AccountWords`.
 * @module
 */

import { enhanceConfirm } from "../../buttons/confirm/confirm.js";
import type { Tone } from "../../foundations/icons/glyph.js";
import { installAnnouncer } from "../../feedback/announce/announce.js";
import { installDialogs } from "../../overlays/dialog/dialog.js";
import { toggleId } from "../../core/aria-list/aria-list.js";
import { h, setAttr } from "../../core/tree/tree.js";
import { codeOf, failedReturn, genericSignedIn, lost, reasonOf, type Said } from "./answer.js";
import type {
  AccessSettingsClient,
  AccountView,
  Readiness,
  Refusal,
  Result,
  SSOMode,
  StateResponse,
  StepUpReturnAccess,
} from "./client.js";
import { accountForm, actionButton, heading, line, accountId } from "./dom.js";
import { screenPart } from "./part.js";
import { resumed, returnPath } from "./resume.js";
import { runDirect, type AccountAction } from "./run.js";
import {
  cleanAddress,
  cycle,
  endsSession,
  httpsEnd,
  httpsOriginOf,
  leaver,
  latest,
  needsHttps,
  read,
  retryButton,
  slot,
  type Policy,
  type ScreenOptions,
  type SignedOutOptions,
  readState,
  untilEnded,
  ENDED,
} from "./screen.js";
import { PLAIN, secureTransport } from "./send.js";
import { stepUpOn, type StepUpAnswer } from "./step-up.js";
import { wordsOf, type AccountWords } from "./words.js";
import { isTag } from "../../core/realm/realm.js";

export interface AccessSettingsOptions<C extends AccessSettingsClient>
  extends Omit<ScreenOptions, "parts" | "search">, SignedOutOptions {
  /** The host's `@cplieger/access` client. */
  readonly client: C;
  /** The host's `@cplieger/access` module, `import * as access`. */
  readonly access: StepUpReturnAccess<C>;
  /** The app's name, for "Open Release tracker over HTTPS". */
  readonly app: string;
  /** The heading's level. Default 2. */
  readonly level?: number;
  /** Where a single sign-on step-up comes back: a canonical path on this
   *  origin of at most 480 bytes, with no query, fragment, control byte,
   *  encoded separator or dot segment, else a `RangeError`. Default: this
   *  page's path. */
  readonly redirect?: string;
}

export interface AccessSettingsScreen {
  /** Reads the app's mode and the viewer again and redraws. */
  refresh(): Promise<void>;
}

const MODES: readonly SSOMode[] = ["alongside", "for_linked", "only"];
const NOT_RUN: Refusal = { ok: false, status: 0, error: "not run" };

/** The words of a state the owner fixes elsewhere, which both the
 *  readiness read and the change answer; undefined for any other. `owner`:
 *  the viewer is an owner, whose own break-glass sign-in the server
 *  checks; for another admin, it checks whether any owner holds one. */
function blocker(
  code: string | undefined,
  reason: string | undefined,
  w: AccountWords,
  owner: boolean,
): string | undefined {
  if (code === "auth_oidc_unavailable") {
    return reason === "oidc_multi_factor_unset"
      ? w["settings.multiFactorUnset"]
      : w["settings.needsOidc"];
  }
  if (code !== "auth_forbidden") {
    return undefined;
  }
  switch (reason) {
    case "owner_needs_break_glass":
      return owner ? w["settings.needsBreakGlass"] : w["auth_forbidden.owner_needs_break_glass"];
    case "registration_enabled":
      return w["auth_forbidden.registration_enabled"];
    case "not_owner":
      return w["auth_forbidden.not_owner"];
    default:
      return w.auth_forbidden;
  }
}

/** A refusal worth sending again as it is: no answer, or a server that
 *  was busy or down for a moment. */
const passing = (r: Refusal): boolean => {
  const code = codeOf(r);
  return r.status === 0 || code === "auth_unavailable" || code === "auth_busy";
};

/**
 * Fills `region` with the SSO mode's three choices for an admin of a
 * multi-user app, each previewed by the server; only an owner applies
 * one. It stays empty for anyone else, and on a client without
 * `adminSSOReadiness`.
 */
export function mountAccessSettings<C extends AccessSettingsClient>(
  region: HTMLElement,
  options: AccessSettingsOptions<C>,
): AccessSettingsScreen {
  const { client, access } = options;
  const plainEnd = httpsEnd(options.signal);
  const signal = plainEnd.signal;
  const ended = (): boolean => signal.aborted;
  const w = wordsOf(options.words);
  const run = options.run ?? runDirect;
  let provider = w.provider;
  /** The last `state()` answer, which names the step-up's provider. */
  let policy: Policy = { kind: "invalid" };
  /** The app's HTTPS address, from the last `state()` read. */
  let httpsOrigin: string | undefined;
  const level = options.level ?? 2;
  const life = { signal };
  const navigate =
    options.navigate ??
    ((url: string) => {
      location.assign(url);
    });
  const redirect = returnPath(options.redirect);
  const search = location.search;
  const back = access.readOIDCReturn(search);
  if (back.kind !== "none") {
    cleanAddress();
  }
  const elsewhere = resumed(access.continuation, search, "settings") !== undefined;
  const leave = leaver(options, navigate);
  installAnnouncer(life);
  installDialogs(life);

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
  if (back.kind === "stepped_up" && !elsewhere) {
    notices.show("success", w["stepUp.returned"]);
  }
  /** True, having ended the screen, when `r` is access's refusal over plain HTTP. */
  const plain = (r: Refusal): boolean => {
    if (codeOf(r) !== "auth_https_required") {
      return false;
    }
    plainEnd.end();
    region.replaceChildren(needsHttps({ httpsOrigin }, options.app, w));
    return true;
  };

  let current: SSOMode = "alongside";
  let owner = false;

  const guarded = <T>(
    work: () => Promise<Result<T>>,
    name: AccountAction,
  ): Promise<StepUpAnswer<T>> =>
    stepUpOn(
      async () => {
        try {
          return await run(name, work);
        } catch {
          return NOT_RUN;
        }
      },
      {
        client,
        access,
        reason: w["settings.recent"],
        run,
        ...(options.words === undefined ? {} : { words: options.words }),
        signal,
        ...(options.navigate === undefined ? {} : { navigate: options.navigate }),
        redirect,
      },
      () => policy,
    );

  const wordsFor = (r: Refusal): Said => {
    if (r === NOT_RUN) {
      return { tone: "danger", text: w["generic.server"] };
    }
    const said = blocker(codeOf(r), reasonOf(r), w, owner);
    return said === undefined ? genericSignedIn(r, w) : { tone: "danger", text: said };
  };

  // access answers the readiness read to any admin, and the change only
  // to an owner.
  const shows = (me: AccountView): boolean =>
    me.single_user !== true &&
    (me.owner === true || me.user.role === "admin") &&
    client.adminSSOReadiness !== undefined;
  const changes = (me: AccountView): boolean =>
    me.owner === true && client.adminApplySSO !== undefined;

  const part = screenPart<{ readonly state: StateResponse; readonly me: AccountView }>({
    content,
    scope: region,
    heading: headline,
    busy: region,
    notices,
    signal,
    read: async () => {
      const [state, me] = await Promise.all([
        readState(client),
        secureTransport() ? read(() => client.me()) : PLAIN,
      ]);
      httpsOrigin = state.ok ? httpsOriginOf(state.data.https_origin) : undefined;
      if (!me.ok || !state.ok) {
        return me.ok ? (state as Refusal) : me;
      }
      return { ok: true, data: { state: state.data, me: me.data } };
    },
    refused: (r, again) => {
      if (endsSession(r, leave)) {
        return;
      }
      if (!root.isConnected) {
        region.replaceChildren(root);
      }
      if (plain(r)) {
        return;
      }
      const said = genericSignedIn(r, w);
      notices.show(said.tone, said.text, retryButton(w["generic.retry"], again));
    },
    draw: ({ state, me }) => {
      if (!shows(me)) {
        region.replaceChildren();
        return;
      }
      policy = { kind: "valid", state };
      provider = state.oidc_provider ?? w.provider;
      if (!root.isConnected) {
        region.replaceChildren(root);
      }
      current = state.sso ?? "alongside";
      owner = me.owner === true;
      draw(me, state.oidc_provider === undefined);
      if (unsaid && back.kind === "error") {
        unsaid = false;
        const said = failedReturn(back.code, w, provider);
        notices.show(said.tone, said.text);
      }
    },
  });

  /** `off`: the state names no provider, which it does while single
   *  sign-on is off for a reason every mode's readiness then answers. */
  function draw(me: AccountView, off: boolean): void {
    // One form's readiness reads: a newer choice drops an older one's answer.
    const checks = latest(signal);
    const form = accountForm("cp-form");
    const set = h("fieldset", { class: "cp-choices" });
    set.append(h("legend", { class: "cp-label" }, w["settings.mode"](provider)));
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
      words.append(h("small", {}, w["settings.modeLine"](mode, provider)));
      choice.append(input, words);
      set.append(choice);
      return input;
    });
    const owns = changes(me);
    const help = line("cp-help", owns ? w["settings.help"] : w["auth_forbidden.not_owner"]);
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
          readiness.show("danger", standing);
        }
        return;
      }
      const ask = client.adminSSOReadiness?.bind(client);
      if (ask === undefined) {
        return;
      }
      setAttr(readiness.root, "aria-busy", "true");
      readiness.root.replaceChildren(line("cp-help", w["settings.checking"]));
      const r = await untilEnded(() => read(() => ask(mode)), signal);
      if (r === ENDED || !fresh()) {
        if (ended()) {
          readiness.root.removeAttribute("aria-busy");
        }
        return;
      }
      readiness.root.removeAttribute("aria-busy");
      if (!r.ok) {
        if (!plain(r) && !endsSession(r, leave)) {
          const said = wordsFor(r);
          readiness.show(said.tone, said.text, passing(r) ? retry(mode) : undefined);
        }
        return;
      }
      const refusal = r.data.refusal;
      if (refusal !== undefined) {
        readiness.show(
          "danger",
          blocker(refusal.code, refusal.reason, w, owner) ?? w["generic.server"],
        );
        return;
      }
      const said = outcome(mode, r.data);
      readiness.show(said.tone, said.node);
      setAttr(apply, "hidden", owns ? null : "");
    }

    async function standOff(): Promise<void> {
      const ask = client.adminSSOReadiness?.bind(client);
      if (ask === undefined) {
        return;
      }
      // A choice made meanwhile keeps its own read: this one only fills
      // `standing`, shown while the current mode stays chosen.
      const r = await untilEnded(() => read(() => ask(current)), signal);
      if (r === ENDED || ended() || !form.isConnected) {
        return;
      }
      if (!r.ok && (plain(r) || endsSession(r, leave))) {
        return;
      }
      const refusal = r.ok ? r.data.refusal : { code: codeOf(r) ?? "", reason: reasonOf(r) };
      if (refusal?.code === "auth_oidc_unavailable") {
        standing = blocker(refusal.code, refusal.reason, w, owner);
        if (chosen === current && standing !== undefined) {
          readiness.show("danger", standing);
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
      const change = client.adminApplySSO?.bind(client);
      const mode = chosen;
      if (apply.hidden || mode === current || change === undefined) {
        return;
      }
      notices.clear();
      void cycle(
        confirm,
        () => guarded(() => change(mode), "auth.admin_sso_apply"),
        (a) => a.kind === "done" && a.result.ok,
      ).then((got) => {
        if (got === undefined || signal.aborted) {
          return;
        }
        const a = got.answer;
        switch (a.kind) {
          case "cancelled":
          case "redirecting":
            return;
          case "failed":
            if (a.refusal !== undefined && plain(a.refusal)) {
              return;
            }
            if (a.refusal === undefined || !endsSession(a.refusal, leave)) {
              readiness.show("danger", a.words);
            }
            return;
          case "done":
            break;
        }
        const r = a.result;
        if (r.ok) {
          current = mode;
          setAttr(apply, "hidden", "");
          readiness.clear();
          notices.show("success", w["settings.applied"](label(mode)));
          return;
        }
        if (plain(r) || endsSession(r, leave)) {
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
