/**
 * profile.ts — Account and security's profile: the username as a fact and
 * the display name, the one thing the profile route changes, saved with
 * "Save profile".
 * @module
 */

import { enhanceConfirm } from "../../buttons/confirm/confirm.js";
import { clearError, showError } from "../../forms/form/form.js";
import { h, setProp } from "../../core/tree/tree.js";
import { codeOf, lost, reasonOf } from "./answer.js";
import type { AccountView, SecurityClient } from "./client.js";
import { accountForm, actionButton, field } from "./dom.js";
import { cycle, slot } from "./screen.js";
import type { Ctx } from "./security.js";

/** Fills `body` with the profile of `me`. Answers what takes each later
 *  account read: the read's name becomes the field's default, and its
 *  value too unless the field holds an edit. A read that lands during a
 *  save waits for it: a saved name supersedes it, a refusal takes it. */
export function drawProfile<C extends SecurityClient>(
  ctx: Ctx<C>,
  body: HTMLElement,
  me: AccountView,
): (me: AccountView) => void {
  const { w, client } = ctx;
  const notices = slot(h("div"));
  notices.root.dataset["part"] = "notice";
  const form = accountForm("cp-form");
  const facts = h("dl", { class: "cp-facts" });
  facts.append(h("dt", {}, w["profile.username"]), h("dd", {}, me.user.username));
  const name = field({
    label: w["profile.displayName"],
    name: "display_name",
    autocomplete: "name",
  });
  name.input.defaultValue = me.user.display_name ?? "";
  name.input.dataset["cpAction"] = "profile-name";
  let saving = false;
  let edits = 0;
  let missed: AccountView | undefined;
  const take = (got: AccountView): void => {
    const stored = got.user.display_name ?? "";
    if (name.input.value === name.input.defaultValue) {
      name.input.value = stored;
    }
    setProp(name.input, "defaultValue", stored);
  };
  const save = actionButton(w["profile.save"], { type: "submit" });
  const confirm = enhanceConfirm(save, {
    busy: w["profile.busy"],
    done: w["profile.done"],
    ...ctx.life,
  });
  form.append(facts, name.root, save);
  body.replaceChildren(notices.root, form);

  name.input.addEventListener("input", () => {
    edits += 1;
    clearError(name.input);
  });
  form.addEventListener("submit", () => {
    // Sent as typed; rename.ts's submit says why.
    const value = name.input.value;
    const edit = edits;
    notices.clear();
    void cycle(
      confirm,
      () => {
        saving = true;
        return ctx.write(
          "auth.profile_save",
          w["security.recent"],
          () => client.updateProfile({ display_name: value }),
          "profile-name",
        );
      },
      (answer) => answer.kind === "done" && answer.result.ok,
    ).then((got) => {
      // Undefined when a save already running kept this one from starting.
      // The done state's wait can outlast the screen.
      if (got === undefined || ctx.signal?.aborted === true) {
        return;
      }
      saving = false;
      const late = missed;
      missed = undefined;
      const answer = got.answer;
      if (answer.kind === "done" && answer.result.ok) {
        // The server stores the mapped name, and clears one that maps to empty.
        // An edit made while the save was pending is newer, so it stays.
        const saved = answer.result.data.user.display_name ?? "";
        if (name.input.value === value) {
          name.input.value = saved;
        }
        setProp(name.input, "defaultValue", saved);
        if (ctx.has("passkeys") && ctx.webauthn) {
          void ctx.access.sendSignals(client);
        }
        // Supersedes a read begun before the save, whose name is older.
        void ctx.refresh();
        return;
      }
      if (late !== undefined) {
        take(late);
      }
      ctx.settle(answer, notices, (r) => {
        const reason = reasonOf(r);
        if (
          codeOf(r) === "auth_bad_request" &&
          (reason === "display_name_disallowed_character" || reason === "display_name_too_long")
        ) {
          // A refusal of an edit since replaced says nothing about the field.
          if (edit === edits) {
            showError(name.input, w[`auth_bad_request.${reason}`]);
            name.input.focus();
          }
          return null;
        }
        return undefined;
      });
      if (lost(answer)) {
        void ctx.refresh();
      }
    });
  });
  return (got) => {
    if (saving) {
      missed = got;
      return;
    }
    take(got);
  };
}
