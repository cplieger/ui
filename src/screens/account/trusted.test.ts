import { createAuthClient, type AuthClient, type StateResponse } from "@cplieger/access";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { mountInvite } from "./invite.js";
import { mountRegister } from "./register.js";
import type { AccountPart } from "./screen.js";
import { mountSetup } from "./setup.js";
import { mountSignIn } from "./sign-in.js";
import { everyMethod, Fake, noSSO, ok, refuse, signedIn } from "./test-helpers/fake.js";
import { button, input, noticeOf, submit, useSignIn } from "./test-helpers/sign-in.js";
import { trustedDevice, type TrustedDevice } from "./trusted.js";

useSignIn();

let life = new AbortController();
afterEach(() => {
  life.abort();
  life = new AbortController();
});

const HELP =
  "You stay signed in for 7 days after your last use. Without it: 30 minutes, and it ends when the browser closes. A page you have open in front of you is a use.";

const boxes = (panel: HTMLElement): HTMLInputElement[] => [
  ...panel.querySelectorAll<HTMLInputElement>("input[name='trusted_device']"),
];

type Screen = "sign-in" | "setup" | "invite" | "register";

/** What `state()` answers so that the screen draws its form. */
const STATES: Readonly<Record<Screen, StateResponse>> = {
  "sign-in": everyMethod,
  setup: { ...noSSO(everyMethod), setup_required: true },
  invite: everyMethod,
  register: { ...noSSO(everyMethod), registration: "open" },
};

async function draw(
  screen: Screen,
  client: AuthClient,
  trusted?: TrustedDevice,
  search = "",
  parts?: readonly AccountPart[],
): Promise<HTMLElement> {
  const panel = document.createElement("section");
  panel.className = "cp-panel";
  document.body.append(panel);
  const options = {
    client,
    app: "Release tracker",
    navigate: () => undefined,
    search,
    signal: life.signal,
    ...(trusted === undefined ? {} : { trusted }),
    ...(parts === undefined ? {} : { parts }),
  };
  switch (screen) {
    case "sign-in":
      mountSignIn(panel, options);
      break;
    case "setup":
      mountSetup(panel, options);
      break;
    case "invite":
      mountInvite(panel, { ...options, token: "inv-1" });
      break;
    case "register":
      mountRegister(panel, options);
      break;
  }
  await vi.waitFor(() => {
    expect(panel.querySelector("button")).not.toBeNull();
    expect(panel.getAttribute("aria-busy")).toBeNull();
  });
  return panel;
}

const drawFake = (
  screen: Screen,
  trusted?: TrustedDevice,
  state = STATES[screen],
  parts?: readonly AccountPart[],
): Promise<HTMLElement> => {
  const fake = new Fake()
    .always("state", ok(state))
    .always("me", refuse(401, "auth_session_expired"));
  return draw(screen, fake.client, trusted, "", parts);
};

/** Fills the form's empty fields and sends it. */
async function send(panel: HTMLElement): Promise<void> {
  for (const name of ["username", "password"]) {
    const field = input(panel, name) as HTMLInputElement | null;
    if (field !== null && field.value === "") {
      await userEvent.fill(field, name === "username" ? "ada@home" : "lantern harbour quietly");
    }
  }
  await userEvent.click(submit(panel));
}

const FORMS = ["sign-in", "setup", "invite", "register"] as const;

describe("This is a trusted device", () => {
  it.each(FORMS)(
    "stands once on %s, off, below the fields and above the buttons",
    async (screen) => {
      const trusted = trustedDevice();
      trusted.set(true);
      const panel = await drawFake(screen, trusted);
      const [box, ...more] = boxes(panel);
      expect(more).toEqual([]);
      expect([box?.checked, trusted.is()]).toEqual([false, false]);
      const order = [...panel.querySelectorAll("input, button")].filter(
        (n) => n.closest(".cp-input-wrap") === null || n.localName === "input",
      );
      const at = order.indexOf(box!);
      expect(
        order.slice(0, at).every((n) => n.localName === "input" || n.closest(".cp-field")),
      ).toBe(true);
      expect(order.slice(at + 1).every((n) => n.localName === "button")).toBe(true);
      expect(order[at + 1]).toBe(submit(panel));
    },
  );

  it.each(FORMS)("is left out of %s when the host offers none", async (screen) => {
    expect(boxes(await drawFake(screen))).toEqual([]);
  });

  it("is named by its words alone, and described by the app's two times", async () => {
    const panel = await drawFake("sign-in", trustedDevice());
    const box = boxes(panel)[0]!;
    const words = (attr: string): string | undefined =>
      document.getElementById(box.getAttribute(attr) ?? "")?.textContent;
    expect(words("aria-labelledby")).toBe("This is a trusted device");
    expect(words("aria-describedby")).toBe(HELP);
    const own = await drawFake("sign-in", trustedDevice({ trusted: 86_400, other: 3 * 3600 }));
    expect(own.textContent).toContain(
      "You stay signed in for 24 hours after your last use. Without it: 3 hours, and it ends when the browser closes. A page you have open in front of you is a use.",
    );
  });

  it("stands above the first button where no form leads", async () => {
    for (const [state, parts] of [
      [{ ...everyMethod, sso: "only" as const }, undefined],
      [everyMethod, ["single-sign-on"] as const],
    ] as const) {
      const panel = await drawFake("sign-in", trustedDevice(), state, parts);
      expect(boxes(panel)).toHaveLength(1);
      const [first] = [...panel.querySelectorAll("input, button, summary")];
      expect(first).toBe(boxes(panel)[0]);
      panel.remove();
    }
  });

  it.each([
    ["24 hours", 86_400],
    ["7 days", 604_800],
    ["90 minutes", 5_400],
    ["90 seconds", 90],
    ["1 hour", 3_600],
    ["1 minute", 60],
    ["1 second", 1],
    ["3601 seconds", 3_601],
  ])("says %s for %i seconds", async (words, other) => {
    const panel = await drawFake("sign-in", trustedDevice({ trusted: 604_800, other }));
    expect(panel.textContent).toContain(`Without it: ${words}, and it ends`);
  });

  it("stays ticked through a return from the provider that failed, and only through that one", async () => {
    const fake = (): Fake =>
      new Fake().always("state", ok(everyMethod)).always("me", refuse(401, "auth_session_expired"));
    const next = async (search: string): Promise<boolean> => {
      const trusted = trustedDevice();
      const panel = await draw("sign-in", fake().client, trusted, search);
      const box = boxes(panel)[0]!;
      expect(trusted.is()).toBe(box.checked);
      panel.remove();
      return box.checked;
    };
    const leave = async (tick: boolean): Promise<void> => {
      const client = fake();
      const panel = await draw("sign-in", client.client, trustedDevice());
      if (tick) {
        await userEvent.click(boxes(panel)[0]!);
      }
      await userEvent.click(button(panel, "Continue with Authelia"));
      await vi.waitFor(() => {
        expect(client.named("oidcStartSignIn")).toHaveLength(1);
        expect(button(panel, "Continue with Authelia").getAttribute("aria-busy")).toBeNull();
      });
      panel.remove();
    };
    await leave(true);
    expect(await next("?auth_error=auth_oidc_failed")).toBe(true);
    expect(await next("?auth_error=auth_oidc_failed")).toBe(false);
    await leave(true);
    expect(await next("")).toBe(false);
    expect(await next("?auth_error=auth_oidc_failed")).toBe(false);
    await leave(true);
    await leave(false);
    expect(await next("?auth_error=auth_oidc_failed")).toBe(false);
  });

  it("is ticked and unticked with the keyboard", async () => {
    const trusted = trustedDevice();
    const panel = await drawFake("sign-in", trusted);
    boxes(panel)[0]!.focus();
    await userEvent.keyboard(" ");
    expect(trusted.is()).toBe(true);
    await userEvent.keyboard(" ");
    expect(trusted.is()).toBe(false);
  });
});

/** The package's own client on a transport that keeps each write's path and
 *  whether it said the device is trusted. */
function recording(
  trusted: TrustedDevice,
  answers: Readonly<Record<string, readonly unknown[]>>,
): { readonly client: AuthClient; readonly sent: (readonly [string, boolean])[] } {
  const sent: (readonly [string, boolean])[] = [];
  const left = new Map(Object.entries(answers).map(([path, list]) => [path, [...list]]));
  const requestRaw = (
    method: string,
    url: string,
    o: { readonly headers?: Readonly<Record<string, string>> },
  ): Promise<unknown> => {
    const path = new URL(url, location.href).pathname.replace("/api/auth", "");
    if (method === "POST") {
      sent.push([path, new Headers(o.headers).get("X-Auth-Trusted-Device") === "true"]);
    }
    const list = left.get(path) ?? [];
    return Promise.resolve(list.length > 1 ? list.shift() : list[0]);
  };
  void new Fake().client;
  return {
    client: createAuthClient({
      fetch: { requestRaw } as unknown as Parameters<typeof createAuthClient>[0]["fetch"],
      prefix: "/api/auth",
      oidcPrefix: "/api/auth/oidc",
      trustedDevice: trusted.is,
    }),
    sent,
  };
}

const WRONG = { ok: false, status: 401, code: "auth_invalid_credentials", error: "refused" };
const PENDING = ok({ pending: { ticket: "t1", next: "second_factor", methods: ["totp"] } });

describe("the trusted device, on the client's requests", () => {
  it("goes with every step of a password sign-in, a wrong password first", async () => {
    const trusted = trustedDevice();
    const { client, sent } = recording(trusted, {
      "/state": [ok(everyMethod)],
      "/login/password": [WRONG, PENDING],
      "/login/code": [ok({ signed_in: signedIn })],
    });
    const panel = await draw("sign-in", client, trusted);
    await userEvent.click(boxes(panel)[0]!);
    await send(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe("The email address or password is wrong.");
    });
    expect(boxes(panel)[0]?.checked).toBe(true);
    await send(panel);
    await vi.waitFor(() => {
      expect(input(panel, "code")).not.toBeNull();
    });
    await userEvent.fill(input(panel, "code"), "123456");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(sent).toEqual([
        ["/login/password", true],
        ["/login/password", true],
        ["/login/code", true],
      ]);
    });
  });

  it("goes with the start at the provider", async () => {
    const trusted = trustedDevice();
    const { client, sent } = recording(trusted, {
      "/state": [ok(everyMethod)],
      "/oidc/start/signin": [ok({ url: "https://id.example/authorize" })],
    });
    const panel = await draw("sign-in", client, trusted);
    await userEvent.click(boxes(panel)[0]!);
    await userEvent.click(button(panel, "Continue with Authelia"));
    await vi.waitFor(() => {
      expect(sent).toEqual([["/oidc/start/signin", true]]);
    });
  });

  it.each([
    ["setup", "/setup/password"],
    ["invite", "/invite/password"],
    ["register", "/register/password"],
  ] as const)("goes with %s, and only when ticked", async (screen, path) => {
    for (const on of [true, false]) {
      const trusted = trustedDevice();
      const { client, sent } = recording(trusted, {
        "/state": [ok(STATES[screen])],
        [path]: [ok({ signed_in: signedIn })],
      });
      const panel = await draw(screen, client, trusted);
      if (on) {
        await userEvent.click(boxes(panel)[0]!);
      }
      await send(panel);
      await vi.waitFor(() => {
        expect(sent).toEqual([[path, on]]);
      });
      panel.remove();
    }
  });

  it("stays ticked on the form a new password leads back to, and is off on the next screen", async () => {
    const trusted = trustedDevice();
    const { client, sent } = recording(trusted, {
      "/state": [ok(everyMethod)],
      "/login/password": [
        ok({ pending: { ticket: "t1", next: "set_credential", methods: ["password"] } }),
        ok({ signed_in: signedIn }),
      ],
      "/login/set-password": [ok({ credential_set: {} })],
    });
    const panel = await draw("sign-in", client, trusted);
    await userEvent.click(boxes(panel)[0]!);
    await send(panel);
    await vi.waitFor(() => {
      expect(input(panel, "new_password")).not.toBeNull();
    });
    await userEvent.fill(input(panel, "new_password"), "copper lantern harbour");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(boxes(panel)[0]?.checked).toBe(true);
    });
    await send(panel);
    await vi.waitFor(() => {
      expect(sent.filter(([path]) => path === "/login/password")).toEqual([
        ["/login/password", true],
        ["/login/password", true],
      ]);
    });
    panel.remove();
    const next = await draw("sign-in", client, trusted);
    expect([boxes(next)[0]?.checked, trusted.is()]).toEqual([false, false]);
  });
});
