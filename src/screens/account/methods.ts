/**
 * methods.ts — Account and security's sign-in methods: a `.cp-table` of
 * each method the person holds or may add, its state and its actions,
 * then the passkeys, as docs/guide/screens.md "Account and security"
 * says which shows when.
 * @module
 */

import {
  authCode,
  authReason,
  registerPasskey,
  sendSignals,
  storePasswordCredential,
  type AuthErr,
  type MeResponse,
  type PasskeyView,
  type RegisterOutcome,
  type SecondFactorProof,
  type Settled,
} from "@cplieger/access";

import type { Confirm } from "../../buttons/confirm/confirm.js";
import { clearError, showError } from "../../forms/form/form.js";
import { enhanceReveal } from "../../forms/secret/secret.js";
import { generic, lost, passkeyMiss, type Said } from "./answer.js";
import { using } from "./code.js";
import { glyph } from "../../foundations/icons/glyph.js";
import type { IconName } from "../../foundations/icons/icons.js";
import { h } from "../../core/tree/tree.js";
import { rowActions, rowHead, type Action } from "./actions.js";
import { formDialog, type FormDialog } from "./dialogs.js";
import {
  about,
  cell,
  cellStack,
  heading,
  infoGlyph,
  line,
  passwordField,
  stateMark,
  table,
  time,
} from "./dom.js";
import { setUpFactor, showRecoveryCode } from "./factor.js";
import { instantDate } from "./instant.js";
import { noteRefusal, passkeysNeedName, passkeysWork } from "./passkey-page.js";
import { newPassword, passwordWords } from "./password.js";
import { proofWays, withProof } from "./proof.js";
import type { Part } from "./part.js";
import { named } from "./rename.js";
import { cycle, ENDED, question, read, slot, untilEnded } from "./screen.js";
import type { Ctx } from "./security.js";
import { may, type OwnWords } from "./signed-in.js";
import type { StepUpAnswer } from "./step-up.js";
import type { LockWay } from "./words.js";

const DAY: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };

interface Row {
  readonly name: string;
  readonly state: Node;
  readonly actions: readonly Action[];
}

/** Runs `work` on `confirm`'s cycle when there is one, else as it is. */
function busyRun<T>(
  confirm: Confirm | undefined,
  work: () => Promise<T>,
  ok: (answer: T) => boolean,
): Promise<{ readonly answer: T } | undefined> {
  return confirm === undefined ? work().then((answer) => ({ answer })) : cycle(confirm, work, ok);
}

/** Draws the sign-in methods into `body`, the section `title` heads,
 *  keeping its notice slot; a passkey's Rename… edits under `renames`,
 *  the part that draws them. */
export function drawMethods(
  ctx: Ctx,
  { heading: title, body }: { readonly heading: HTMLElement; readonly body: HTMLElement },
  me: MeResponse,
  passkeys: readonly PasskeyView[],
  renames: Pick<Part<unknown>, "edit">,
): void {
  const { w, client, has, provider } = ctx;
  const { totp: appTotp, password_length: passwordLength } = ctx.state;
  const nameOf = (k: PasskeyView): string => (k.name === "" ? w["passkeys.unnamed"] : k.name);
  const m = me.methods;
  let notes = body.querySelector<HTMLElement>(":scope > [data-part='notice']");
  if (notes === null) {
    notes = h("div");
    notes.dataset["part"] = "notice";
  }
  const notices = slot(notes);
  const dormant = me.sso_only && !me.owner;
  // access keeps such a password and lets nobody in with it.
  const rests = ctx.state.owner_passwords_only && !me.owner;
  const ways = proofWays(m, {
    webauthn: ctx.webauthn && passkeysWork("get"),
    has,
  });
  const needsProof = m.second_factor_held;
  const lockOf = (method: MeResponse["methods"]["locks"][number]): boolean =>
    m.locks.includes(method);
  // Ten wrong tries in a row here make this browser one the account does not
  // know. access then answers a locked password, right or not, as plain
  // auth_invalid_credentials.
  const wrongPassword = (): string =>
    w[lockOf("password") ? "password.wrongOrLocked" : "password.wrong"];
  const locked = (name: string, way: LockWay | undefined): Node =>
    cellStack(
      stateMark("warning", "lock", w["methods.locked"]),
      w["methods.lockedLine"](name, dormant ? undefined : way),
    );
  const set = (text = w["methods.set"]): Node => stateMark("success", "circle-check", text);
  const notSet = (text = w["methods.notSet"]): Node => stateMark("neutral", "circle-dashed", text);

  const rows: Row[] = [];

  // Whoever the provider manages sets nothing up here: a row says what they
  // still have.
  // Password.
  if (has("password") && ((!dormant && !rests) || m.password || lockOf("password"))) {
    const name = w["password.title"];
    const actions: Action[] = [];
    if (!dormant && m.password) {
      if (!rests) {
        actions.push({
          text: w["password.change"],
          short: w["password.changeShort"],
          key: "password-change",
          asks: true,
          busy: w["password.opening"],
          run: (opener, confirm) => {
            openPassword("change", opener, confirm);
          },
        });
      }
      // A passkey this page cannot run would leave no way in here.
      const keyHere =
        m.passkey_count > 0 &&
        ctx.webauthn &&
        passkeysWork("get") &&
        passkeys.some((k) => ctx.usableHere(k.rp_id));
      if (keyHere || m.oidc_linked) {
        actions.push({
          text: w["password.remove"],
          key: "password-remove",
          asks: true,
          danger: true,
          run: (opener) => {
            dropPassword(opener);
          },
        });
      }
    } else if (!dormant && !rests && !m.password) {
      actions.push({
        text: w["password.set"],
        short: w["password.setShort"],
        key: "password-set",
        asks: true,
        busy: w["password.opening"],
        run: (opener, confirm) => {
          openPassword("set", opener, confirm);
        },
      });
    }
    rows.push({
      name,
      state: rests
        ? cellStack(notSet(w["password.rests"]), w["password.ownersOnly"])
        : lockOf("password")
          ? locked(name, m.password ? "change" : "new-password")
          : m.password
            ? set()
            : notSet(),
      actions,
    });
  }

  // Passkeys.
  if (has("passkeys") && ((!dormant && m.passkeys_available) || m.passkey_count > 0)) {
    const name = w["passkeys.title"];
    const actions: Action[] = [];
    const addable =
      !dormant &&
      m.passkeys_available &&
      ctx.webauthn &&
      passkeysWork("create") &&
      (!needsProof || ways.code || ways.passkey);
    if (addable) {
      actions.push({
        text: w["passkeys.add"],
        short: w["passkeys.addShort"],
        key: "passkey-add",
        // With a second factor it opens the proof form before it writes.
        asks: needsProof && (ways.code || ways.passkey),
        icon: "plus",
        busy: w["passkeys.addBusy"],
        run: (_opener, confirm) => {
          addPasskey(confirm);
        },
      });
    }
    const count = m.passkey_count;
    const state = count > 0 ? set(w["passkeys.count"](count)) : notSet();
    rows.push({ name, state, actions });
  }

  // Authenticator app.
  const totp = m.totp;
  if (has("second-factor") && (totp.enrolled || (!dormant && !rests && appTotp && m.password))) {
    const name = w["totp.title"];
    const actions: Action[] = [];
    if (!dormant && !rests && appTotp && m.password && !totp.enrolled) {
      actions.push({
        text: w["totp.setUp"],
        short: w["totp.setUpShort"],
        key: "totp-set-up",
        busy: w["totp.loading"],
        run: (_opener, confirm) => {
          factor(false, confirm);
        },
      });
    }
    // A replacement is proved by a code from the old app.
    const replaceable = !dormant && totp.usable;
    if (replaceable) {
      actions.push({
        text: w["totp.replace"],
        key: "totp-replace",
        busy: w["totp.loading"],
        run: (_opener, confirm) => {
          factor(true, confirm);
        },
      });
    }
    if (!dormant && totp.removable) {
      actions.push({
        text: w["totp.remove"],
        short: w["totp.removeShort"],
        key: "totp-remove",
        asks: true,
        danger: true,
        run: (opener) => {
          removeFactor(opener);
        },
      });
    }
    let state: Node;
    if (lockOf("totp")) {
      state = locked(name, replaceable ? "replace" : "server");
    } else if (totp.enrolled && !totp.usable) {
      state = cellStack(
        stateMark("warning", "circle-dashed", w["totp.paused"]),
        w["totp.pausedLine"],
      );
    } else if (totp.enrolled) {
      state =
        totp.since === undefined
          ? set()
          : cellStack(
              set(),
              w["totp.since"](instantDate(totp.since).toLocaleDateString(undefined, DAY)),
            );
    } else {
      state = notSet();
    }
    rows.push({ name, state, actions });
  }

  // Recovery code.
  if (has("second-factor") && (m.recovery_code || totp.enrolled)) {
    const name = w["recoveryCode.title"];
    const actions: Action[] = [];
    if (!dormant && m.recovery_code && (ways.code || ways.passkey)) {
      actions.push({
        text: w["recoveryCode.replaceLabel"],
        short: w["recoveryCode.replace"],
        key: "recovery-code-replace",
        asks: true,
        run: (opener) => {
          replaceRecoveryCode(opener);
        },
      });
    }
    rows.push({
      name,
      state: lockOf("recovery_code")
        ? locked(name, actions.length > 0 ? "replace" : "server")
        : m.recovery_code
          ? set()
          : notSet(),
      actions,
    });
  }

  // Single sign-on.
  if (has("single-sign-on") && (m.oidc_available || m.oidc_linked)) {
    const name = w["oidc.title"];
    const actions: Action[] = [];
    // Under single sign-on only nothing of a person's own signs them in, so
    // access refuses the unlink, as it does with nothing of their own held.
    const ownWay = (me.owner || ctx.state.sso !== "only") && (m.passkey_count > 0 || m.password);
    if (m.oidc_linked && ownWay) {
      actions.push({
        text: w["oidc.unlinkLabel"](provider),
        short: w["oidc.unlink"],
        key: "oidc-unlink",
        asks: true,
        danger: true,
        run: (opener) => {
          unlinkProvider(opener);
        },
      });
    } else if (!m.oidc_linked && me.can_link_oidc && m.oidc_available) {
      actions.push({
        text: w["oidc.link"](provider),
        key: "oidc-link",
        busy: w["oidc.linkBusy"],
        run: (_opener, confirm) => {
          linkProvider(confirm);
        },
      });
    }
    rows.push({
      name,
      state: m.oidc_linked
        ? set(w["oidc.linkedTo"](provider, me.user.oidc_name))
        : notSet(w["oidc.notLinked"]),
      actions,
    });
  }

  const t = table(
    title,
    [
      { text: w["methods.method"] },
      { text: w["methods.state"] },
      { text: w["methods.actions"], col: "actions" },
    ],
    w["table.scroll"],
  );
  for (const r of rows) {
    const controls = rowActions(ctx, r.name, r.actions);
    const tr = h("tr");
    tr.append(rowHead(r.name), cell(r.state), controls);
    t.body.append(tr);
  }
  const content = h("div", { class: "cp-stack" });
  content.dataset["part"] = "methods";
  content.append(t.root);
  if (dormant) {
    content.append(line("cp-help", w["methods.ssoOnly"](provider)));
  } else if (passkeysNeedName(ctx)) {
    content.append(line("cp-meta", w["passkey.byAddress"]));
  }
  if (has("passkeys") && passkeys.length > 0) {
    content.append(...passkeyTable());
  }
  body.replaceChildren(notes, content);

  function passkeyTable(): Node[] {
    const headline = heading(ctx.level + 1, w["passkeys.title"]);
    headline.id = `${title.id}-passkeys`;
    const p = table(
      headline,
      [
        { text: w["passkeys.name"] },
        { text: w["passkeys.created"], priority: "mid" },
        { text: w["passkeys.lastUsed"], priority: "low" },
        { text: w["passkeys.where"] },
        { text: w["methods.actions"], col: "actions" },
      ],
      w["table.scroll"],
    );
    for (const k of passkeys) {
      const nameNode = h("span", {}, nameOf(k));
      const where = h("div", { class: "cp-cluster" });
      where.append(chip("neutral", k.backed_up ? w["passkeys.synced"] : w["passkeys.device"]));
      if (k.clone_warning === true) {
        where.append(chip("warning", w["passkeys.copied"], "triangle-alert"));
      }
      if (!ctx.usableHere(k.rp_id)) {
        where.append(chip("neutral", w["passkeys.elsewhere"]));
      }
      const actions: Action[] = [];
      if (!dormant) {
        actions.push({
          text: w["passkeys.rename"],
          key: `passkey-rename-${String(k.id)}`,
          asks: true,
          label: w["passkeys.renameLabel"](nameOf(k)),
          run: (opener) => {
            renamePasskey(k, nameNode, opener);
          },
        });
        if (k.removable && (!needsProof || ways.code || ways.passkey)) {
          actions.push({
            text: w["passkeys.remove"],
            key: `passkey-remove-${String(k.id)}`,
            asks: true,
            label: w["passkeys.removeLabel"](nameOf(k)),
            danger: true,
            run: (opener) => {
              removePasskey(k, opener);
            },
          });
        }
      }
      const controls = rowActions(ctx, nameOf(k), actions);
      const last = cell(
        k.last_used_at === undefined ? w["passkeys.never"] : time(k.last_used_at, DAY),
      );
      last.dataset["priority"] = "low";
      const added = cell(time(k.created_at, DAY));
      added.dataset["priority"] = "mid";
      const tr = h("tr");
      tr.append(rowHead(nameNode), added, last, cell(where), controls);
      p.body.append(tr);
    }
    return [headline, p.root];
  }

  function chip(tone: "neutral" | "warning", text: string, icon?: IconName): HTMLSpanElement {
    const c = h("span", { class: "cp-chip" });
    c.dataset["tone"] = tone;
    if (icon !== undefined) {
      c.append(glyph(icon));
    }
    c.append(text);
    return c;
  }

  /** Closes `d` and shows `answer` in the section, unless `kept` holds it
   *  in the dialog; true when the write succeeded. */
  async function ended(
    d: FormDialog,
    answer: StepUpAnswer<unknown>,
    kept: (r: AuthErr) => boolean,
  ): Promise<boolean | undefined> {
    if (answer.kind === "cancelled") {
      return undefined;
    }
    if (answer.kind === "done" && !answer.result.ok && kept(answer.result)) {
      return undefined;
    }
    await d.close();
    return settle(answer);
  }

  /** Shows a recovery code a write issued, once, before the screen moves
   *  on. */
  async function issuedCode(code: string | undefined): Promise<void> {
    if (code !== undefined) {
      await showRecoveryCode(code, w);
    }
  }

  function settle(a: StepUpAnswer<unknown>, own?: OwnWords): boolean {
    const did = ctx.settle(a, notices, own);
    if (lost(a)) {
      void ctx.refresh();
    }
    return did;
  }

  function done(text: string, focus?: string): void {
    notices.show("success", text);
    void ctx.refresh(focus);
  }

  /** Opens the form once it is known what the person can have made, since a new
   *  password ends it unless they say no. */
  function openPassword(
    mode: "change" | "set",
    opener: HTMLElement,
    confirm: Confirm | undefined,
  ): void {
    notices.clear();
    void busyRun(
      confirm,
      () => untilEnded(() => read(() => client.keys()), ctx.signal),
      () => false,
    ).then((got) => {
      if (got === undefined || got.answer === ENDED || ctx.signal.aborted) {
        return;
      }
      const { answer } = got;
      // Where nobody can tell, the box stands there. An app without API keys has
      // no such call.
      const keys = answer.ok ? answer.data.length > 0 : authCode(answer) !== "not_found";
      const invites = has("invites") && !me.single_user && may(me, "users");
      passwordDialog(mode, opener, keys || invites ? endBox(mode, keys, invites) : undefined);
    });
  }

  function endBox(
    mode: "change" | "set",
    keys: boolean,
    invites: boolean,
  ): { readonly root: HTMLElement; readonly input: HTMLInputElement } {
    const input = h("input", { class: "cp-checkbox" });
    input.type = "checkbox";
    // As the form's default too: a host may reset it.
    input.defaultChecked = true;
    const text = w["password.endToo"](keys, invites);
    const label = h("label", { class: "cp-list-row" });
    label.append(input, h("span", {}, text));
    const root = h("div", { class: "cp-cluster" });
    root.append(label);
    if (mode === "change") {
      root.append(infoGlyph(about(w, text, w["password.endWhy"])));
    }
    return { root, input };
  }

  function passwordDialog(
    mode: "change" | "set",
    opener: HTMLElement,
    ending: ReturnType<typeof endBox> | undefined,
  ): void {
    const d = formDialog({
      words: w,
      title: mode === "change" ? w["password.changeTitle"] : w["password.setTitle"],
      submit: w["password.save"],
      busy: w["password.busy"],
      done: w["password.done"],
      opener,
      ...ctx.life,
    });
    const user = h("input");
    user.type = "text";
    user.hidden = true;
    user.value = me.user.username;
    user.setAttribute("autocomplete", "username");
    const current =
      mode === "change"
        ? passwordField(
            {
              label: w["password.current"],
              name: "current_password",
              autocomplete: "current-password",
            },
            w["password.show"],
          )
        : undefined;
    const fresh = newPassword(w, passwordLength, ctx.life, {
      label: w["password.new"],
      name: "password",
    });
    if (current !== undefined) {
      enhanceReveal(current.reveal, current.input, ctx.life);
    }
    for (const f of [current, fresh]) {
      f?.input.addEventListener("input", () => {
        clearError(f.input);
      });
    }
    d.stack.append(user);
    if (current !== undefined) {
      d.stack.append(current.root);
    }
    d.stack.append(fresh.root);
    (current ?? fresh).input.focus();
    if (ending !== undefined) {
      d.stack.append(ending.root);
    }

    d.form.addEventListener("submit", () => {
      if (d.held()) {
        return;
      }
      if (current?.input.value === "") {
        showError(current.input, w["password.currentEmpty"]);
        current.input.focus();
        return;
      }
      const [misfit] = fresh.errors();
      if (misfit !== undefined) {
        showError(fresh.input, misfit.message);
        fresh.input.focus();
        return;
      }
      d.notices.clear();
      const request = {
        ...(current === undefined ? {} : { current_password: current.input.value }),
        password: fresh.input.value,
        // What was made since the form opened was asked about no more than what
        // the person keeps.
        ...(ending?.input.checked !== true && { keep_keys: true }),
      };
      void d
        .run(
          () =>
            ctx.write(
              "auth.password_set",
              w["password.recentSet"],
              () => client.setPassword(request),
              `password-${mode}`,
            ),
          (a) => a.kind === "done" && a.result.ok,
        )
        .then(async (got) => {
          if (got === undefined) {
            return;
          }
          const ok = await ended(d, got.answer, (r) => {
            switch (authCode(r)) {
              case "auth_invalid_credentials":
                if (current !== undefined) {
                  showError(current.input, wrongPassword());
                  current.input.focus();
                  current.input.select();
                  return true;
                }
                return false;
              case "auth_password_rejected":
                showError(fresh.input, passwordWords(r, w, passwordLength));
                fresh.input.focus();
                return true;
              case "auth_breach_check_unavailable":
                d.notices.show("warning", w.auth_breach_check_unavailable);
                return true;
              default:
                return d.waits(r);
            }
          });
          if (ok === true || lost(got.answer)) {
            ctx.keysChanged();
          }
          if (ok !== true) {
            return;
          }
          void storePasswordCredential(me.user.username, request.password);
          const a = got.answer;
          const code = a.kind === "done" && a.result.ok ? a.result.data.recovery_code : undefined;
          void issuedCode(code).then(() => {
            done(w["password.changed"], "password-change");
          });
        });
    });
  }

  function dropPassword(opener: HTMLElement): void {
    notices.clear();
    const d = formDialog({
      words: w,
      title: w["password.removeQuestion"],
      sentence: w["password.removeSentence"],
      submit: w["password.removeAnswer"],
      busy: w["password.busy"],
      done: false,
      opener,
      ...ctx.life,
    });
    d.submit.dataset["tone"] = "danger";
    const current = passwordField(
      { label: w["password.current"], name: "current_password", autocomplete: "current-password" },
      w["password.show"],
    );
    enhanceReveal(current.reveal, current.input, ctx.life);
    current.input.addEventListener("input", () => {
      clearError(current.input);
    });
    d.stack.append(current.root);
    current.input.focus();
    d.form.addEventListener("submit", () => {
      if (d.held()) {
        return;
      }
      if (current.input.value === "") {
        showError(current.input, w["password.currentEmpty"]);
        current.input.focus();
        return;
      }
      d.notices.clear();
      const request = { current_password: current.input.value };
      void d
        .run(
          () =>
            ctx.write(
              "auth.password_remove",
              w["password.recentRemove"],
              () => client.removePassword(request),
              "password-remove",
            ),
          (a) => a.kind === "done" && a.result.ok,
        )
        .then(async (got) => {
          if (got === undefined) {
            return;
          }
          const ok = await ended(d, got.answer, (r) => {
            switch (authCode(r)) {
              case "auth_invalid_credentials":
                showError(current.input, wrongPassword());
                current.input.focus();
                current.input.select();
                return true;
              case "auth_last_method":
                d.notices.show(
                  "danger",
                  authReason(r) === "owner_needs_break_glass"
                    ? w["auth_last_method.owner_needs_break_glass"]("password")
                    : w.auth_last_method,
                );
                return true;
              default:
                return d.waits(r);
            }
          });
          if (ok === true) {
            done(w["password.removed"]);
          }
        });
    });
  }

  /** Runs `write` with a proof first while one is needed. */
  function proved<T>(
    need: boolean,
    reason: string,
    call: (proof?: SecondFactorProof) => Promise<Settled<T>>,
    write: (work: () => Promise<Settled<T>>) => Promise<StepUpAnswer<T>>,
  ): Promise<StepUpAnswer<T>> {
    if (!need || (!ways.code && !ways.passkey)) {
      return write(() => call());
    }
    return withProof(
      {
        client,
        words: w,
        reason,
        code: ways.code,
        passkey: ways.passkey,
        ...ctx.life,
      },
      call,
      write,
    );
  }

  /** A write that asked for a proof this drawing did not know was needed:
   *  reads the account again, so the next press asks for it. */
  function proofAsked(r: AuthErr, text: string, focus?: string): Said | undefined {
    if (authReason(r) !== "second_factor_proof_required") {
      return undefined;
    }
    void ctx.refresh(focus);
    return { tone: "warning", text };
  }

  function addPasskey(confirm: Confirm | undefined): void {
    notices.clear();
    void busyRun(
      confirm,
      () =>
        proved(
          needsProof,
          w["proof.add"],
          async (proof) => {
            // A proof's refusal can retire passkeys while its dialog stays.
            const outcome: RegisterOutcome = passkeysWork("create")
              ? noteRefusal(await registerPasskey(client, proof))
              : { kind: "failed", error: "SecurityError" };
            return (
              outcome.kind === "failed" && typeof outcome.error !== "string"
                ? outcome.error
                : { ok: true, status: 200, headers: new Headers(), data: outcome }
            ) as Settled<RegisterOutcome>;
          },
          (work) => ctx.write("auth.passkey_add", w["passkeys.recentAdd"], work, "passkey-add"),
        ),
      (a) => a.kind === "done" && a.result.ok && a.result.data.kind === "registered",
    ).then((got) => {
      if (got === undefined) {
        return;
      }
      const a = got.answer;
      if (a.kind !== "done" || !a.result.ok) {
        settle(a, (r) => proofAsked(r, w["proof.add"], "passkey-add"));
        return;
      }
      const outcome = a.result.data;
      if (outcome.kind === "registered") {
        void issuedCode(outcome.recovery_code).then(() => {
          done(w["passkeys.added"], "passkey-add");
        });
        return;
      }
      const said = passkeyMiss(outcome, w);
      if (said !== undefined && "tone" in said) {
        notices.show(said.tone, said.text);
      }
    });
  }

  function renamePasskey(k: PasskeyView, node: HTMLElement, opener: HTMLElement): void {
    notices.clear();
    renames.edit({
      name: node,
      value: k.name,
      label: w["passkeys.renameLabel"](nameOf(k)),
      clearable: { placeholder: w["passkeys.unnamed"] },
      button: opener,
      words: w,
      save: async (name, edit) => {
        const a = await ctx.write(
          "auth.passkey_rename",
          w["security.recent"],
          () => client.renamePasskey(k.id, { name }),
          `passkey-rename-${String(k.id)}`,
        );
        return named(a, w, edit, notices, () => settle(a, ctx.retried(notices, edit.retry)));
      },
      ended: (saved) => {
        if (saved) {
          void ctx.refresh(`passkey-rename-${String(k.id)}`);
        }
      },
    });
  }

  function removePasskey(k: PasskeyView, opener: HTMLElement): void {
    notices.clear();
    void question(w["passkeys.removeSentence"], {
      title: w["passkeys.removeQuestion"](nameOf(k)),
      answer: w["passkeys.removeAnswer"],
      cancel: w["security.cancel"],
      danger: true,
    }).then(async (yes) => {
      if (!yes) {
        return;
      }
      const a = await proved(
        needsProof,
        w["proof.remove"],
        (proof) => client.removePasskey(k.id, proof),
        (work) =>
          ctx.write(
            "auth.passkey_remove",
            w["passkeys.recentRemove"],
            work,
            `passkey-remove-${String(k.id)}`,
          ),
      );
      if (settle(a, (r) => proofAsked(r, w["proof.remove"]))) {
        void sendSignals(client);
        done(w["passkeys.removed"](nameOf(k)));
      } else {
        opener.focus();
      }
    });
  }

  function factor(replace: boolean, confirm: Confirm | undefined): void {
    const totpKey = replace ? "totp-replace" : "totp-set-up";
    notices.clear();
    void busyRun(
      confirm,
      () => ctx.write("auth.totp_set_up", w["totp.recentSetUp"], () => client.beginTOTP(), totpKey),
      (a) => a.kind === "done" && a.result.ok,
    ).then(async (got) => {
      if (got === undefined) {
        return;
      }
      const a = got.answer;
      if (a.kind !== "done" || !a.result.ok) {
        settle(a, factorWords);
        return;
      }
      const end = await setUpFactor({
        begun: a.result.data,
        replace,
        words: w,
        finish: (r) =>
          ctx.write(
            "auth.totp_set_up",
            w["totp.recentSetUp"],
            () => using(r.current_code, () => client.finishTOTP(r)),
            totpKey,
          ),
        ...ctx.life,
      });
      if (end.kind === "done") {
        done(replace ? w["totp.replaced"] : w["totp.added"], "totp-replace");
      } else if (end.kind === "refused") {
        settle(end.answer, factorWords);
      }
    });
  }

  /** An authenticator app's refusals, said in the section. */
  function factorWords(r: AuthErr): Said | undefined {
    switch (authCode(r)) {
      case "auth_token_invalid":
        return { tone: "warning", text: w["totp.expired"] };
      case "auth_totp_disabled":
        void ctx.refresh();
        return generic(r, w);
      case "auth_forbidden":
        if (authReason(r) !== "totp_needs_password") {
          return undefined;
        }
        void ctx.refresh("password-set");
        return { tone: "warning", text: w["auth_forbidden.totp_needs_password"] };
      default:
        return undefined;
    }
  }

  function removeFactor(opener: HTMLElement): void {
    notices.clear();
    void question(w["totp.removeSentence"], {
      title: w["totp.removeQuestion"],
      answer: w["totp.removeAnswer"],
      cancel: w["security.cancel"],
      danger: true,
    }).then(async (yes) => {
      if (!yes) {
        return;
      }
      const a = await proved(
        totp.usable,
        w["proof.removeTotp"],
        (proof) => client.removeTOTP(proof),
        (work) => ctx.write("auth.totp_remove", w["totp.recentRemove"], work, "totp-remove"),
      );
      const own = (r: AuthErr): Said | undefined =>
        authCode(r) === "auth_last_method" && authReason(r) === "owner_needs_break_glass"
          ? { tone: "danger", text: w["auth_last_method.owner_needs_break_glass"]("totp") }
          : factorWords(r);
      if (settle(a, own)) {
        done(w["totp.removed"]);
      } else {
        opener.focus();
      }
    });
  }

  function replaceRecoveryCode(opener: HTMLElement): void {
    notices.clear();
    void question(w["recoveryCode.replaceSentence"], {
      title: w["recoveryCode.replaceQuestion"],
      answer: w["recoveryCode.replaceAnswer"],
      cancel: w["security.cancel"],
    }).then(async (yes) => {
      if (!yes) {
        return;
      }
      const a = await withProof(
        { client, words: w, reason: w["proof.replace"], ...ways, ...ctx.life },
        (proof) => client.regenerateRecoveryCode(proof),
        (work) =>
          ctx.write(
            "auth.recovery_code_replace",
            w["recoveryCode.recent"],
            work,
            "recovery-code-replace",
          ),
      );
      if (a.kind === "done" && a.result.ok) {
        await showRecoveryCode(a.result.data.recovery_code, w);
        void ctx.refresh("recovery-code-replace");
        return;
      }
      settle(a, factorWords);
      opener.focus();
    });
  }

  function linkProvider(confirm: Confirm | undefined): void {
    notices.clear();
    void busyRun(
      confirm,
      () =>
        ctx.write(
          "auth.oidc_link",
          w["security.recent"],
          () => client.oidcStartLink({ redirect: ctx.redirect }),
          "oidc-link",
        ),
      (a) => a.kind === "done" && a.result.ok,
    ).then((got) => {
      if (got === undefined) {
        return;
      }
      const a = got.answer;
      if (a.kind === "done" && a.result.ok) {
        ctx.navigate(a.result.data.url);
        return;
      }
      settle(a);
    });
  }

  function unlinkProvider(opener: HTMLElement): void {
    notices.clear();
    void question(w["oidc.unlinkSentence"](provider), {
      title: w["oidc.unlinkQuestion"](provider),
      answer: w["oidc.unlinkAnswer"],
      cancel: w["security.cancel"],
      danger: true,
    }).then(async (yes) => {
      if (!yes) {
        return;
      }
      const a = await ctx.write(
        "auth.oidc_unlink",
        w["security.recent"],
        () => client.oidcUnlink(),
        "oidc-unlink",
      );
      if (settle(a)) {
        done(w["oidc.unlinked"](provider), "oidc-link");
      } else {
        opener.focus();
      }
    });
  }
}
