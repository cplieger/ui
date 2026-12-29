/**
 * gate.ts — what the four screens in front of the app share (sign-in,
 * setup, invite, registration): the panel with its heading and notice, the
 * reads it draws from, the one hand-over to the app, the wait of a rate
 * limit, and the pieces of their forms.
 * @module
 */

import {
  authCode,
  passkeySupport,
  takeFragmentToken,
  type AuthClient,
  type AuthErr,
  type AuthResult,
  type OIDCStartResponse,
  type StateResponse,
} from "@cplieger/access";

import { enhanceConfirm } from "../../buttons/confirm/confirm.js";
import { h } from "../../core/tree/tree.js";
import { announce, installAnnouncer } from "../../feedback/announce/announce.js";
import { notice } from "../../feedback/notice/notice.js";
import { clearError, reportErrors, type FieldError } from "../../forms/form/form.js";
import { glyph } from "../../foundations/icons/glyph.js";
import type { IconName } from "../../foundations/icons/icons.js";
import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import { generic, genericAfter, needsSecure, retryAfter, type Said } from "./answer.js";
import { accountForm, actionButton, forgetting, heading } from "./dom.js";
import { headingOr } from "./focus.js";
import { screenPart, type Got, type Part } from "./part.js";
import { runDirect, type AccountAction, type Runner } from "./run.js";
import {
  cycle,
  holdFor,
  httpsEnd,
  needsHttps,
  opens,
  partsOf,
  read,
  retryButton,
  slot,
  writer,
  type AccountPart,
  type Hold,
  type ScreenOptions,
  type Slot,
} from "./screen.js";
import { keepTick, takeTick, trustBox, type TrustedDevice } from "./trusted.js";
import { wordsOf, type AccountWords } from "./words.js";

export interface GateOptions extends ScreenOptions {
  /** The app's `@cplieger/access` client. */
  readonly client: AuthClient;
  /** False leaves out the `<h1>`, for a host that heads the screen itself. */
  readonly heading?: boolean;
  /** Offers "This is a trusted device", whose `is` the client asks. */
  readonly trusted?: TrustedDevice;
}

/** Mounts a gate screen with `mount` on a signal of its own, and anew each
 *  time the back/forward cache brings its page back: what the page held is
 *  over then, a sign-in it handed on and the fields it emptied. `again` marks
 *  such a visit, whose arrival the first one said. Answers what begins it
 *  anew. */
export function everyVisit(
  host: AbortSignal | undefined,
  mount: (signal: AbortSignal, again: boolean) => void,
): () => void {
  if (host?.aborted === true) {
    return () => undefined;
  }
  let visit = new AbortController();
  const begin = (again: boolean): void => {
    visit.abort();
    visit = new AbortController();
    mount(host === undefined ? visit.signal : AbortSignal.any([host, visit.signal]), again);
  };
  begin(false);
  addEventListener(
    "pageshow",
    (e) => {
      if (e.persisted) {
        begin(true);
      }
    },
    host === undefined ? {} : { signal: host },
  );
  return () => {
    begin(true);
  };
}

/** `everyVisit` for a page a link with `#token=` opens. The token leaves the
 *  address at once and is kept here alone, and such a link followed on the
 *  open page, which the browser does not load again, begins anew with its
 *  own. `mount` calls `spent` once the token was used, which drops it. */
export function everyLink(
  host: AbortSignal | undefined,
  mount: (signal: AbortSignal, token: string | undefined, spent: () => void) => void,
): void {
  if (host?.aborted === true) {
    return;
  }
  let token = takeFragmentToken("token");
  const again = everyVisit(host, (signal) => {
    mount(signal, token, () => {
      token = undefined;
    });
  });
  addEventListener(
    "hashchange",
    () => {
      const next = takeFragmentToken("token");
      if (next !== undefined) {
        token = next;
        again();
      }
    },
    host === undefined ? {} : { signal: host },
  );
}

/** What a screen draws from. */
interface Loaded<D> {
  readonly state: StateResponse;
  readonly webauthn: boolean;
  /** The browser offers passkeys in a field's autofill. */
  readonly conditional: boolean;
  readonly more: D | undefined;
}

interface GateSpec<D> {
  readonly app: string | undefined;
  readonly title: (w: AccountWords) => string;
  /** The state's first read, when the host already has it. */
  readonly state?: StateResponse | undefined;
  /** The provider sent the person back here. */
  readonly returned?: boolean;
  /** What the screen reads beside the state. Undefined: nothing now. */
  readonly more?: () => Promise<Got<D>> | undefined;
  /** Draws a state read over HTTPS; `said` is what the step before it left
   *  to say. */
  readonly draw: (got: Loaded<D>, said: Said | undefined) => void;
}

export interface GateScreen<D = unknown> {
  readonly client: AuthClient;
  readonly w: AccountWords;
  readonly has: (p: AccountPart) => boolean;
  readonly navigate: (url: string) => void;
  readonly run: Runner;
  readonly life: { readonly signal: AbortSignal };
  readonly title: HTMLHeadingElement | undefined;
  readonly body: HTMLElement;
  readonly notices: Slot;
  readonly part: Part<Loaded<D>>;
  /** Aborts once the screen ends or takes a sign-in: from then no form
   *  sends, no read runs and no answer draws. */
  readonly until: AbortSignal;
  /** Aborts once the screen takes a sign-in. */
  readonly taken: AbortSignal;
  /** Marks the sign-in taken: the moment an answer signs somebody in or
   *  makes an account, before the password is kept. */
  readonly take: () => void;
  /** Takes the sign-in and runs `go`, once for the screen's life: a second
   *  way that also signs in hands nothing on. */
  readonly leave: (go: () => void) => void;
  /** `leave` for `url` at the provider, keeping the tick for the way back. */
  readonly depart: (url: string) => void;
  /** Whether a rate limit or a sign-in already taken stops a send. */
  readonly held: () => boolean;
  /** The buttons a rate limit holds; a draw replaces them. */
  holdable: HTMLElement[];
  /** The "This is a trusted device" box, or nothing when the host offers
   *  none: once in a draw, above the first button that signs in. */
  readonly trust: () => HTMLElement[];
  /** Runs one write, which sends nothing once `until` has aborted. */
  readonly attempt: ReturnType<typeof writer>;
  /** Reads the state and draws the screen from it, saying `next` over it. */
  readonly load: (next?: Said) => Promise<boolean>;
  /** Draws what is drawn again, saying `next` over it. */
  readonly redraw: (next: Said) => void;
  /** Only `text` under `icon`, then `more`, in place of the forms. Where a
   *  form stood it is said, and the heading takes focus. */
  readonly settle: (icon: IconName, text: string, ...more: Node[]) => void;
  /** "This app needs HTTPS" in place of the forms, ending the screen. */
  readonly https: () => void;
  readonly say: (said: Said, action?: HTMLElement) => void;
  /** Shows a refusal no screen words itself: the end for want of HTTPS, a
   *  rate limit's countdown, else the shared words. Null: the write itself
   *  failed. */
  readonly refused: (r: AuthErr | null, action?: HTMLElement) => void;
}

/** Fills `panel` with the frame and draws it with `spec.draw` once `load`
 *  runs; undefined on an aborted signal, which draws nothing. */
export function gateScreen<D>(
  panel: HTMLElement,
  options: GateOptions,
  spec: GateSpec<D>,
): GateScreen<D> | undefined {
  const { client } = options;
  const plainEnd = httpsEnd(options.signal);
  const { signal } = plainEnd;
  if (signal.aborted) {
    return undefined;
  }
  const w = wordsOf(options.words);
  const run = options.run ?? runDirect;
  const life = { signal };
  installAnnouncer(life);
  installTooltips(life);
  const ticked = takeTick();
  options.trusted?.set(ticked && spec.returned === true);

  const stack = h("div", { class: "cp-stack" });
  const title = options.heading === false ? undefined : heading(1, spec.title(w));
  if (title !== undefined) {
    title.tabIndex = -1;
    panel.setAttribute("aria-labelledby", title.id);
    stack.append(title);
  }
  const body = h("div", { class: "cp-stack" });
  const lead = headingOr(title, body);
  const notices = slot(h("div"), lead);
  notices.root.dataset["part"] = "notice";
  stack.append(notices.root, body);
  panel.replaceChildren(stack);

  const taken = new AbortController();
  const until = AbortSignal.any([signal, taken.signal]);
  const isTaken = (): boolean => taken.signal.aborted;
  forgetting(stack, until);
  let handed = false;
  let drawing = false;
  let draws = 0;
  let hold: Hold | undefined;
  let httpsOrigin: string | undefined;
  let first = spec.state;
  /** What a write's answer leaves for the next draw to say. */
  let said: Said | undefined;

  const say = (words: Said, action?: HTMLElement): void => {
    notices.show(words.tone, words.text, action);
  };
  const https = (): void => {
    screen.holdable = [];
    plainEnd.end();
    panel.removeAttribute("aria-busy");
    notices.clear();
    body.replaceChildren(needsHttps(httpsOrigin, spec.app ?? w["signIn.app"], w));
  };

  const part = screenPart<Loaded<D>>({
    content: body,
    scope: stack,
    heading: lead,
    busy: panel,
    notices,
    signal,
    read: async () => {
      if (isTaken()) {
        return undefined;
      }
      const [state, support, more] = await Promise.all([
        first === undefined ? read(() => client.state()) : { ok: true as const, data: first },
        passkeySupport(),
        spec.more?.(),
      ]);
      if (isTaken()) {
        return undefined;
      }
      if (more?.ok === false) {
        return more;
      }
      return state.ok
        ? { ok: true, data: { state: state.data, ...support, more: more?.data } }
        : state;
    },
    // `said` stays for the draw Retry brings.
    refused: (r, again) => {
      if (needsSecure(r)) {
        https();
      } else {
        notices.show("danger", genericAfter(said, r, w), retryButton(w["generic.retry"], again));
      }
    },
    draw: (got) => {
      first = undefined;
      httpsOrigin = got.state.https_origin;
      const words = said;
      said = undefined;
      notices.clear();
      if (got.state.secure) {
        drawing = true;
        spec.draw(got, words);
        drawing = false;
        draws += 1;
      } else {
        https();
      }
    },
  });

  const screen: GateScreen<D> = {
    client,
    w,
    has: partsOf(options.parts),
    navigate: opens(options),
    run,
    life,
    title,
    body,
    notices,
    part,
    until,
    taken: taken.signal,
    take: () => {
      taken.abort();
    },
    leave: (go) => {
      taken.abort();
      if (!handed) {
        handed = true;
        go();
      }
    },
    depart: (url) => {
      screen.leave(() => {
        if (options.trusted?.is() === true) {
          keepTick();
        }
        screen.navigate(url);
      });
    },
    held: () => isTaken() || hold?.active() === true,
    holdable: [],
    trust: () => (options.trusted === undefined ? [] : [trustBox(options.trusted, w)]),
    attempt: writer(run, until),
    load: (next) => {
      said = next;
      return part.load();
    },
    redraw: (next) => {
      const drawn = part.drawn();
      if (drawn !== undefined && !isTaken()) {
        said = next;
        part.show(drawn);
      }
    },
    settle: (icon, text, ...more) => {
      const box = h("div", { class: "cp-empty" });
      box.append(glyph(icon), h("p", {}, text), ...more);
      screen.holdable = [];
      notices.clear();
      (drawing ? body : part.lend()).replaceChildren(box);
      if (draws > 0) {
        announce(text, icon === "circle-alert" ? "assertive" : "polite");
        const to = title ?? box;
        to.tabIndex = -1;
        to.focus();
      }
    },
    https,
    say,
    refused: (r, action) => {
      if (r === null) {
        notices.show("danger", w["generic.server"], action);
        return;
      }
      if (needsSecure(r)) {
        https();
        return;
      }
      const seconds = authCode(r) === "rate_limited" ? retryAfter(r) : undefined;
      if (seconds !== undefined && seconds > 0) {
        hold = holdFor(
          seconds,
          notices,
          screen.holdable,
          { text: w.rate_limited, again: w["signIn.again"] },
          until,
        );
        return;
      }
      say(generic(r, w), action);
    },
  };
  return screen;
}

/** A form of a gate screen, with the summary of its field errors. */
export interface GateForm {
  readonly form: HTMLFormElement;
  /** Marks `errors` on their fields, and none of the others; true when
   *  there are none. */
  report(errors: readonly FieldError[]): boolean;
}

/** Clears `input`'s error once something is typed. */
export function clearing(input: HTMLInputElement, life: GateScreen["life"]): void {
  input.addEventListener(
    "input",
    () => {
      if (input.value.trim() !== "") {
        clearError(input);
      }
    },
    life,
  );
}

/** A form that sends nothing while `x` is held, each error of `inputs`
 *  clearing once something is typed. */
export function gateForm(
  x: Pick<GateScreen, "w" | "life" | "held">,
  inputs: readonly HTMLInputElement[],
  submit: () => unknown,
): GateForm {
  const form = accountForm("cp-stack");
  const summary = notice("danger", "");
  summary.hidden = true;
  form.append(summary);
  for (const input of inputs) {
    clearing(input, x.life);
  }
  form.addEventListener(
    "submit",
    () => {
      if (!x.held()) {
        void submit();
      }
    },
    x.life,
  );
  return {
    form,
    report(errors) {
      reportErrors(form, errors, { summary, heading: x.w["form.summary"] });
      return errors.length === 0;
    },
  };
}

/** The error of `input` left empty. */
export const emptyError = (input: HTMLInputElement, message: string): FieldError[] =>
  input.value.trim() === "" ? [{ field: input, message }] : [];

/** A button that asks the server for the provider's address and goes there;
 *  `refused` shows any other answer. */
export function providerButton(
  x: GateScreen,
  spec: {
    readonly text: string;
    readonly busy: string;
    readonly primary: boolean;
    readonly icon?: IconName;
    readonly name: AccountAction;
    readonly start: () => Promise<AuthResult<OIDCStartResponse>>;
    readonly refused?: (r: AuthErr | null) => void;
  },
): HTMLButtonElement {
  const go = actionButton(spec.text, spec);
  x.holdable.push(go);
  const confirm = enhanceConfirm(go, { busy: spec.busy, done: false, ...x.life });
  go.addEventListener(
    "click",
    () => {
      if (x.held()) {
        return;
      }
      // A notice may hold the button itself.
      if (!x.notices.root.contains(go)) {
        x.notices.clear();
      }
      void cycle(
        confirm,
        () => x.attempt(spec.name, spec.start),
        (a) => a?.ok === true && !x.until.aborted,
        (a) => {
          if (a?.ok === true) {
            x.depart(a.data.url);
          }
        },
      ).then((got) => {
        if (got !== undefined && got.answer?.ok !== true && !x.until.aborted) {
          (spec.refused ?? x.refused)(got.answer);
        }
      });
    },
    x.life,
  );
  return go;
}
