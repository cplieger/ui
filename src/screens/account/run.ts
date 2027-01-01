/**
 * run.ts — every write the account screens make goes through a `Runner`
 * under one of `accountActions`' names, so a host can make each one a
 * `@cplieger/reactive/actions` definition marked `sensitive`, and its action
 * log and every subscriber see no password, key or answer.
 * @module
 */

/** The name of every write, one per call. */
export const accountActions = [
  "auth.setup",
  "auth.sign_in",
  "auth.sign_in_passkey",
  "auth.sign_in_oidc",
  "auth.sign_in_code",
  "auth.sign_in_recovery_code",
  "auth.sign_in_second_passkey",
  "auth.sign_in_set_password",
  "auth.sign_in_set_passkey",
  "auth.enrol_totp",
  "auth.enrol_passkey",
  "auth.pending_create",
  "auth.pending_link",
  "auth.pending_link_admin",
  "auth.pending_confirm",
  "auth.oidc_recover",
  "auth.invite_accept",
  "auth.invite_accept_oidc",
  "auth.register",
  "auth.register_passkey",
  "auth.step_up",
  "auth.step_up_code",
  "auth.profile_save",
  "auth.password_set",
  "auth.password_remove",
  "auth.passkey_add",
  "auth.passkey_rename",
  "auth.passkey_remove",
  "auth.totp_set_up",
  "auth.totp_remove",
  "auth.recovery_code_replace",
  "auth.oidc_link",
  "auth.oidc_unlink",
  "auth.session_rename",
  "auth.session_revoke",
  "auth.sessions_revoke_others",
  "auth.browser_forget",
  "auth.browsers_forget_others",
  "auth.api_key_create",
  "auth.api_key_rename",
  "auth.api_key_revoke",
  "auth.api_key_rotate",
  "auth.api_key_rights",
  "auth.api_key_pause",
  "auth.api_key_resume",
  "auth.admin_user_create",
  "auth.admin_user_update",
  "auth.admin_user_delete",
  "auth.admin_temporary_password",
  "auth.admin_owner",
  "auth.admin_unlink_oidc",
  "auth.admin_invite",
  "auth.admin_key_revoke",
  "auth.admin_sso_apply",
] as const;

export type AccountAction = (typeof accountActions)[number];

/** Runs one write. Rejects when the write itself failed or was cancelled,
 *  which the screens show as a failure with no words of its own. */
export type Runner = <T>(name: AccountAction, work: () => Promise<T>) => Promise<T>;

/** The runner a screen uses without one: the call runs as it is. */
export const runDirect: Runner = (_name, work) => work();

type Work = () => Promise<unknown>;

/** The shape of `@cplieger/reactive/actions`' `defineAction`, as far as
 *  `accountRunner` calls it. */
export type DefineAction = (definition: {
  readonly name: string;
  readonly sensitive: true;
  readonly error: false;
  readonly run: (work: Work) => Promise<unknown>;
}) => {
  dispatch(work: Work): {
    readonly outcome: Promise<
      | { readonly status: "success"; readonly value: unknown }
      | { readonly status: "error" | "cancelled" | "waiting" }
    >;
  };
};

/**
 * A runner that dispatches each write as an action the host's own
 * `defineAction` defines, once per name on first use, with `sensitive: true`
 * and no error notification of its own. Make one per page: a second runner
 * defines each name again, which the registry warns about.
 */
export function accountRunner(defineAction: DefineAction): Runner {
  const defined = new Map<AccountAction, ReturnType<DefineAction>>();
  return async <T>(name: AccountAction, work: () => Promise<T>): Promise<T> => {
    let action = defined.get(name);
    if (action === undefined) {
      action = defineAction({ name, sensitive: true, error: false, run: (w) => w() });
      defined.set(name, action);
    }
    const outcome = await action.dispatch(work).outcome;
    if (outcome.status !== "success") {
      throw new Error(`${name} ended: ${outcome.status}`);
    }
    // The action's value is what `work` resolved.
    return outcome.value as T;
  };
}
