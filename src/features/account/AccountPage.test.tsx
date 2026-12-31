import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName, type FunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import { StrictMode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "../../../convex/lib/enums";
import { buildRoutes, collectFeatures } from "../../app/router";
import account from "./feature";

type Result = { signingIn: boolean };

const mocks = vi.hoisted(() => ({
  auth: { isLoading: false, isAuthenticated: false },
  me: undefined as { role: string; email?: string } | null | undefined,
  registration: false,
  signIn: vi.fn<(...args: unknown[]) => Promise<{ signingIn: boolean }>>(),
  signOut: vi.fn<() => Promise<void>>(),
  hook: vi.fn(),
  meArgs: vi.fn(),
}));

vi.mock("@convex-dev/auth/react", () => ({
  useAuthActions: () => {
    mocks.hook();
    return { signIn: mocks.signIn, signOut: mocks.signOut };
  },
}));
vi.mock("convex/react", () => ({
  useConvexAuth: () => {
    mocks.hook();
    return mocks.auth;
  },
  useQuery: (query: FunctionReference<"query">, args: unknown) => {
    mocks.hook();
    if (getFunctionName(query) === "switches/queries:publicState") {
      return { registration: mocks.registration };
    }
    mocks.meArgs(args);
    return args === "skip" ? undefined : mocks.me;
  },
  useQueries: () => ({ ping: { ok: true } }),
  useConvexConnectionState: () => ({ isWebSocketConnected: true }),
}));
vi.mock("../../routes/HomePage", () => ({
  HomePage: () => <h1>Home page</h1>,
}));

const ADDRESS = "jan@example.com";
const PHRASE = "correct horse";
const NEW_PHRASE = "battery staple";
const CODE = "12345678";
const SIGN_IN_FAILED =
  "Nie udało się zalogować. Sprawdź e-mail i hasło albo ustaw nowe hasło.";
const RESET_SENT =
  "Jeśli to konto istnieje, wysłaliśmy kod. Jest ważny 15 minut.";
const RATE_LIMITED =
  "Za dużo próśb o kod. Ostatni kod działa przez 15 minut, a o nowy poproś za godzinę.";
const CODE_FAILED = "Kod jest błędny albo wygasł.";
const GENERAL = "Coś poszło nie tak. Spróbuj ponownie.";

const connectionLost = () =>
  new Error(
    "[CONVEX A(auth:signIn)] Connection lost while action was in flight\n  Called by client",
  );
const rateLimited = () => new ConvexError({ code: "rate_limited" });

function open(path = "/konto", { offline = false } = {}) {
  const features = collectFeatures({
    "../features/account/feature.tsx": { default: account },
    "../features/demo/feature.tsx": {
      default: [
        {
          path: "/panel",
          order: 1,
          links: [{ place: "panel", label: "Kolejka" }],
          element: <h1>Panel page</h1>,
        },
        {
          path: "/panel/wpisy",
          order: 2,
          links: [{ place: "panel", label: "Konta", minRole: "admin" }],
          element: <h1>Entries page</h1>,
        },
      ],
    },
  });
  const router = createMemoryRouter(buildRoutes(features, offline), {
    initialEntries: [path],
  });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  return {
    router,
    refresh: () =>
      act(() => router.navigate(path, { replace: true, state: Math.random() })),
  };
}

function signInAs(role: Role) {
  mocks.auth = { isLoading: false, isAuthenticated: true };
  mocks.me = { role, email: ADDRESS };
}

function deferred() {
  let resolve!: (value: Result) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<Result>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  mocks.signIn.mockReturnValueOnce(promise);
  return { resolve, reject };
}

const field = (label: string) => screen.getByLabelText(label);
const heading = (name: string) =>
  screen.getByRole("heading", { level: 2, name });
// The menu has a sign-out button of its own.
const button = (name: string) =>
  within(screen.getByRole("main")).getByRole("button", { name });
const click = (name: string) => userEvent.click(button(name));
const sent = () => mocks.signIn.mock.calls.map((call) => call[1]);
const announced = (text: string) =>
  screen.getAllByRole("status").find((region) => region.textContent === text) ??
  null;

async function fillIn(values: Record<string, string>) {
  for (const [label, value] of Object.entries(values)) {
    await userEvent.clear(field(label));
    await userEvent.type(field(label), value);
  }
}

async function submitSignIn() {
  await fillIn({ "E-mail": ADDRESS, Hasło: PHRASE });
  await click("Zaloguj się");
}

async function reachCodeStep() {
  mocks.signIn.mockResolvedValueOnce({ signingIn: false });
  await submitSignIn();
}

async function reachNewPasswordStep() {
  await click("Ustaw nowe hasło");
  await fillIn({ "E-mail": ADDRESS });
  await click("Wyślij kod");
}

function expectInvalid(label: string, message: string) {
  expect(field(label)).toHaveAttribute("aria-invalid", "true");
  expect(field(label)).toHaveAccessibleDescription(
    expect.stringContaining(message) as string,
  );
  expect(field(label)).toHaveFocus();
}

beforeEach(() => {
  vi.stubEnv("VITE_CONVEX_URL", "https://example.convex.cloud");
  mocks.auth = { isLoading: false, isAuthenticated: false };
  mocks.me = undefined;
  mocks.registration = false;
  mocks.signIn.mockResolvedValue({ signingIn: true });
  mocks.signOut.mockResolvedValue();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("states", () => {
  it("shows one sentence offline and calls no Convex hook", () => {
    vi.stubEnv("VITE_CONVEX_URL", "");
    open("/konto", { offline: true });
    expect(
      screen.getByRole("heading", { level: 1, name: "Konto" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Ta strona potrzebuje połączenia z serwerem."),
    ).toBeInTheDocument();
    expect(mocks.hook).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("E-mail")).not.toBeInTheDocument();
  });

  it.each([
    ["the session is being checked", true, false],
    ["`me` has not answered", false, true],
  ])("is loading while %s", (_, isLoading, isAuthenticated) => {
    mocks.auth = { isLoading, isAuthenticated };
    open();
    expect(announced("Wczytuję…")).toBeInTheDocument();
    expect(screen.queryByLabelText("E-mail")).not.toBeInTheDocument();
    expect(screen.queryByText("Zalogowano")).not.toBeInTheDocument();
  });

  it("does not ask who the visitor is before the session is confirmed", () => {
    open();
    expect(mocks.meArgs).toHaveBeenLastCalledWith("skip");
  });

  it("leaves focus alone on the first view", () => {
    open();
    expect(heading("Logowanie")).not.toHaveFocus();
  });
});

describe("signed in", () => {
  it.each([
    ["user", "użytkownik", []],
    ["moderator", "moderator", ["Kolejka"]],
    ["admin", "administrator", ["Kolejka", "Konta"]],
  ] as const)("shows a %s who they are", (role, name, links) => {
    signInAs(role);
    open();
    const main = within(screen.getByRole("main"));
    expect(main.getByText(ADDRESS)).toBeInTheDocument();
    expect(main.getByText(name, { selector: "dd" })).toBeInTheDocument();
    expect(main.queryAllByRole("link").map((l) => l.textContent)).toEqual(
      links,
    );
    expect(button("Wyloguj")).toBeInTheDocument();
  });

  it("signs out once, then focuses the sign-in step", async () => {
    signInAs("user");
    let finish!: () => void;
    mocks.signOut.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const { refresh } = open();
    await click("Wyloguj");
    await click("Wyloguj");
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(button("Wyloguj")).toHaveAttribute("aria-busy", "true");

    mocks.auth = { isLoading: false, isAuthenticated: false };
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    await refresh();
    expect(heading("Logowanie")).toHaveFocus();
  });

  it("offers a way out to a session without a profile", () => {
    mocks.auth = { isLoading: false, isAuthenticated: true };
    mocks.me = null;
    open();
    expect(screen.getByText(GENERAL)).toBeInTheDocument();
    expect(button("Wyloguj")).toBeInTheDocument();
  });

  it("follows `powrot` only once `me` is confirmed", async () => {
    const { router, refresh } = open("/konto?powrot=%2Fpanel%2Fwpisy%3Fa%3D1");
    await submitSignIn();
    expect(router.state.location.pathname).toBe("/konto");

    mocks.auth = { isLoading: false, isAuthenticated: true };
    await refresh();
    expect(router.state.location.pathname).toBe("/konto");

    mocks.me = { role: "moderator" };
    await act(() =>
      router.navigate("/konto?powrot=%2Fpanel%2Fwpisy%3Fa%3D1", {
        replace: true,
      }),
    );
    expect(router.state.location.pathname).toBe("/panel/wpisy");
    expect(router.state.location.search).toBe("?a=1");
  });

  it("does not follow `powrot` for a session without a profile", () => {
    mocks.auth = { isLoading: false, isAuthenticated: true };
    mocks.me = null;
    const { router } = open("/konto?powrot=%2Fpanel");
    expect(router.state.location.pathname).toBe("/konto");
    expect(screen.getByText(GENERAL)).toBeInTheDocument();
  });

  it("stays on the page for a `powrot` outside the panel", () => {
    signInAs("moderator");
    const { router } = open("/konto?powrot=%2F%2Fhost");
    expect(router.state.location.pathname).toBe("/konto");
    expect(heading("Zalogowano")).toBeInTheDocument();
  });
});

describe("sign in", () => {
  it("sends the normalised address and nothing else", async () => {
    const { router } = open();
    await fillIn({ "E-mail": " Jan@Example.com ", Hasło: PHRASE });
    await click("Zaloguj się");
    expect(mocks.signIn).toHaveBeenCalledWith("password", {
      flow: "signIn",
      email: ADDRESS,
      password: PHRASE,
    });
    expect(field("Hasło")).toHaveValue("");
    expect(router.state.location.search).toBe("");
    expect(
      JSON.stringify({ ...localStorage, ...sessionStorage }),
    ).not.toContain(PHRASE);
  });

  it("posts, so that a stray submit puts nothing in the URL", () => {
    open();
    expect(field("Hasło").closest("form")).toHaveAttribute("method", "post");
  });

  it("keeps the typed values when the connection is lost", async () => {
    mocks.signIn.mockRejectedValueOnce(connectionLost());
    open();
    await submitSignIn();
    expect(announced(GENERAL)).toHaveFocus();
    expect(heading("Logowanie")).toBeInTheDocument();
    expect(field("E-mail")).toHaveValue(ADDRESS);
    expect(field("Hasło")).toHaveValue(PHRASE);
    expect(field("Hasło")).not.toHaveAttribute("aria-invalid");
  });

  it("has the values password managers expect", () => {
    open();
    expect(field("E-mail")).toHaveAttribute("autocomplete", "username");
    expect(field("Hasło")).toHaveAttribute("autocomplete", "current-password");
  });

  it("points at bad fields without a request", async () => {
    open();
    await click("Zaloguj się");
    expectInvalid("E-mail", "Podaj poprawny adres e-mail.");
    expect(field("Hasło")).toHaveAccessibleDescription("Podaj hasło.");
    expect(mocks.signIn).not.toHaveBeenCalled();
  });

  it.each([
    ["an unknown address", new Error("InvalidAccountId")],
    ["a wrong password", new Error("InvalidSecret")],
    ["another code", new ConvexError({ code: "invalid" })],
  ])("answers %s with the same sentence", async (_, error) => {
    mocks.signIn.mockRejectedValue(error);
    open();
    await submitSignIn();
    expectInvalid("Hasło", SIGN_IN_FAILED);
    expect(screen.getByRole("main")).not.toHaveTextContent(error.message);
  });

  it("sends one request for a double submit", async () => {
    const answer = deferred();
    open();
    await fillIn({ "E-mail": ADDRESS, Hasło: PHRASE });
    await userEvent.dblClick(button("Zaloguj się"));
    await userEvent.type(field("Hasło"), "{Enter}");
    expect(mocks.signIn).toHaveBeenCalledTimes(1);
    expect(button("Zaloguj się")).toHaveAttribute("aria-disabled", "true");
    await act(async () => {
      answer.resolve({ signingIn: true });
      await Promise.resolve();
    });
    expect(button("Zaloguj się")).toHaveAttribute("aria-disabled", "false");
  });

  it.each([
    [
      "success",
      (a: ReturnType<typeof deferred>) => a.resolve({ signingIn: false }),
    ],
    ["failure", (a: ReturnType<typeof deferred>) => a.reject(rateLimited())],
  ])("ignores a late %s after the step was left", async (_, answerIt) => {
    const answer = deferred();
    open();
    await submitSignIn();
    await click("Ustaw nowe hasło");
    await act(async () => {
      answerIt(answer);
      await Promise.resolve();
    });
    expect(heading("Ustaw nowe hasło")).toBeInTheDocument();
    expect(screen.queryByText(RATE_LIMITED)).not.toBeInTheDocument();
  });

  it("forgets the password when the step is left", async () => {
    open();
    await fillIn({ "E-mail": ADDRESS, Hasło: PHRASE });
    await click("Ustaw nowe hasło");
    await click("Wróć do logowania");
    expect(field("E-mail")).toHaveValue(ADDRESS);
    expect(field("Hasło")).toHaveValue("");
  });
});

describe("the message above the form", () => {
  it("paints the error on the message, never on the region that can be empty", async () => {
    mocks.signIn.mockRejectedValue(connectionLost());
    open();
    const [region] = screen
      .getAllByRole("status")
      .filter((element) => element.getAttribute("tabindex") === "-1");
    expect(region).toBeEmptyDOMElement();
    expect(region).not.toHaveClass("error-text");

    await submitSignIn();

    expect(await screen.findByText(GENERAL)).toHaveClass("error-text");
    expect(region).not.toHaveClass("error-text");
  });

  it("does not paint a note as an error", async () => {
    mocks.signIn.mockResolvedValue({ signingIn: false });
    open();
    await reachNewPasswordStep();

    expect(screen.getByText(RESET_SENT)).not.toHaveClass("error-text");
  });
});

describe("code step", () => {
  it("follows an unconfirmed sign-in and sends the code with the password", async () => {
    open();
    await reachCodeStep();
    expect(heading("Potwierdź adres e-mail")).toHaveFocus();
    expect(field("Kod")).toHaveAttribute("autocomplete", "one-time-code");
    expect(field("Kod")).toHaveAttribute("inputmode", "numeric");

    await userEvent.type(field("Kod"), "1234 5678");
    await click("Potwierdź");
    expect(sent()[1]).toEqual({
      flow: "email-verification",
      email: ADDRESS,
      code: CODE,
      password: PHRASE,
    });
  });

  it.each([
    [
      "a refused code",
      () => Promise.reject(new Error("Could not verify code")),
    ],
    ["no session", () => Promise.resolve({ signingIn: false })],
  ])("says the code failed for %s", async (_, answer) => {
    open();
    await reachCodeStep();
    mocks.signIn.mockImplementationOnce(answer);
    await fillIn({ Kod: CODE });
    await click("Potwierdź");
    expectInvalid("Kod", CODE_FAILED);
  });

  it("asks for a code before sending", async () => {
    open();
    await reachCodeStep();
    await click("Potwierdź");
    expectInvalid("Kod", "Podaj kod z e-maila.");
    expect(mocks.signIn).toHaveBeenCalledTimes(1);
  });

  it("opens with the limit message when no new code can be sent", async () => {
    mocks.signIn.mockRejectedValueOnce(rateLimited());
    open();
    await submitSignIn();
    expect(heading("Potwierdź adres e-mail")).toHaveFocus();
    expect(announced(RATE_LIMITED)).toBeInTheDocument();

    await fillIn({ Kod: CODE });
    await click("Potwierdź");
    expect(sent()[1]).toMatchObject({ code: CODE, password: PHRASE });
  });

  it("forgets the password after a correct code", async () => {
    open();
    await reachCodeStep();
    await fillIn({ Kod: CODE });
    await click("Potwierdź");
    await click("Potwierdź");
    expect(sent()[2]).toMatchObject({ password: "" });
  });

  it("keeps the step and the code when the connection is lost", async () => {
    open();
    await reachCodeStep();
    mocks.signIn.mockRejectedValueOnce(connectionLost());
    await fillIn({ Kod: CODE });
    await click("Potwierdź");
    expect(announced(GENERAL)).toHaveFocus();
    expect(field("Kod")).toHaveValue(CODE);
    expect(field("Kod")).not.toHaveAttribute("aria-invalid");
  });
});

describe("password reset", () => {
  it.each([
    ["succeeds", () => Promise.resolve({ signingIn: false }), RESET_SENT],
    ["fails", () => Promise.reject(new Error("InvalidAccountId")), RESET_SENT],
    ["is limited", () => Promise.reject(rateLimited()), RATE_LIMITED],
  ])("goes on when the request %s", async (_, answer, message) => {
    mocks.signIn.mockImplementationOnce(answer);
    open();
    await reachNewPasswordStep();
    expect(sent()).toEqual([{ flow: "reset", email: ADDRESS }]);
    expect(heading("Kod i nowe hasło")).toHaveFocus();
    expect(announced(message)).toBeInTheDocument();
  });

  it("does not claim a code was sent when the connection is lost", async () => {
    mocks.signIn.mockRejectedValueOnce(connectionLost());
    open();
    await reachNewPasswordStep();
    expect(announced(GENERAL)).toHaveFocus();
    expect(heading("Ustaw nowe hasło")).toBeInTheDocument();
    expect(field("E-mail")).toHaveValue(ADDRESS);
  });

  it("keeps the new password step when the connection is lost", async () => {
    open();
    await reachNewPasswordStep();
    mocks.signIn.mockRejectedValueOnce(connectionLost());
    await fillIn({ Kod: CODE, "Nowe hasło": NEW_PHRASE });
    await click("Zapisz hasło i zaloguj");
    expect(announced(GENERAL)).toHaveFocus();
    expect(field("Kod")).toHaveValue(CODE);
    expect(field("Nowe hasło")).toHaveValue(NEW_PHRASE);
    expect(field("Kod")).not.toHaveAttribute("aria-invalid");
  });

  it("sends the code with the new password, then forgets it", async () => {
    open();
    await reachNewPasswordStep();
    expect(field("E-mail")).toHaveAttribute("readonly");
    expect(field("Nowe hasło")).toHaveAttribute("autocomplete", "new-password");
    await fillIn({ Kod: CODE, "Nowe hasło": NEW_PHRASE });
    await click("Zapisz hasło i zaloguj");
    expect(sent()[1]).toEqual({
      flow: "reset-verification",
      email: ADDRESS,
      code: CODE,
      newPassword: NEW_PHRASE,
    });
    expect(field("Nowe hasło")).toHaveValue("");
  });

  it("counts the length in characters, as the server does", async () => {
    open();
    await reachNewPasswordStep();
    await fillIn({ Kod: CODE, "Nowe hasło": "🔑".repeat(9) });
    await click("Zapisz hasło i zaloguj");
    expectInvalid("Nowe hasło", "co najmniej 10 znaków");
    expect(mocks.signIn).toHaveBeenCalledTimes(1);
  });

  it("says the code failed", async () => {
    open();
    await reachNewPasswordStep();
    mocks.signIn.mockRejectedValueOnce(new Error("Invalid code"));
    await fillIn({ Kod: CODE, "Nowe hasło": NEW_PHRASE });
    await click("Zapisz hasło i zaloguj");
    expectInvalid("Kod", CODE_FAILED);
  });
});

describe("sign-up", () => {
  async function submitSignUp() {
    await click("Załóż konto");
    await fillIn({ "E-mail": ADDRESS, Hasło: PHRASE });
    await click("Załóż konto");
  }

  it("is not offered while registration is off", () => {
    open();
    expect(
      screen.queryByRole("button", { name: "Załóż konto" }),
    ).not.toBeInTheDocument();
  });

  it("closes the open form when registration is turned off", async () => {
    mocks.registration = true;
    const { refresh } = open();
    await click("Załóż konto");
    expect(heading("Zakładanie konta")).toHaveFocus();
    expect(field("Hasło")).toHaveAttribute("autocomplete", "new-password");
    mocks.registration = false;
    await refresh();
    expect(heading("Logowanie")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Załóż konto" }),
    ).not.toBeInTheDocument();
  });

  it("stays on sign-in when registration opens again", async () => {
    mocks.registration = true;
    const { refresh } = open();
    await click("Załóż konto");
    await fillIn({ "E-mail": ADDRESS });
    mocks.registration = false;
    await refresh();
    expect(field("E-mail")).toHaveValue(ADDRESS);
    await fillIn({ Hasło: PHRASE });

    mocks.registration = true;
    await refresh();
    expect(heading("Logowanie")).toBeInTheDocument();
    expect(field("E-mail")).toHaveValue(ADDRESS);
    expect(field("Hasło")).toHaveValue(PHRASE);
  });

  async function closeDuringSignUp() {
    mocks.registration = true;
    const answer = deferred();
    const { refresh } = open();
    await submitSignUp();
    mocks.registration = false;
    await refresh();
    expect(heading("Zakładanie konta")).toBeInTheDocument();
    return answer;
  }

  it("counts the answer that arrives after registration closed", async () => {
    const answer = await closeDuringSignUp();
    await act(async () => {
      answer.resolve({ signingIn: false });
      await Promise.resolve();
    });
    expect(heading("Potwierdź adres e-mail")).toBeInTheDocument();
  });

  it("keeps the failure message when the closed form goes away", async () => {
    const answer = await closeDuringSignUp();
    await act(async () => {
      answer.reject(new Error("InvalidSecret"));
      await Promise.resolve();
    });
    expect(heading("Logowanie")).toBeInTheDocument();
    expect(announced(GENERAL)).toBeInTheDocument();
    expect(field("E-mail")).toHaveValue(ADDRESS);
    expect(field("Hasło")).toHaveValue("");
  });

  it.each([
    ["the next submit", () => click("Załóż konto")],
    ["another step", () => click("Wróć do logowania")],
  ])("drops the old message on %s", async (_, leave) => {
    mocks.registration = true;
    mocks.signIn.mockRejectedValueOnce(new Error("InvalidSecret"));
    open();
    await submitSignUp();
    deferred();
    await leave();
    expect(screen.queryByText(GENERAL)).not.toBeInTheDocument();
  });

  it("goes to the code step", async () => {
    mocks.registration = true;
    mocks.signIn.mockResolvedValueOnce({ signingIn: false });
    open();
    await submitSignUp();
    expect(sent()).toEqual([
      { flow: "signUp", email: ADDRESS, password: PHRASE },
    ]);
    expect(heading("Potwierdź adres e-mail")).toHaveFocus();
  });

  it.each([
    ["a failure", new Error("InvalidSecret"), GENERAL],
    ["the limit", rateLimited(), RATE_LIMITED],
  ])("reports %s and offers the reset", async (_, error, message) => {
    mocks.registration = true;
    mocks.signIn.mockRejectedValueOnce(error);
    open();
    await submitSignUp();
    expect(announced(message)).toHaveFocus();
    expect(button("Ustaw nowe hasło")).toBeInTheDocument();
    expect(heading("Zakładanie konta")).toBeInTheDocument();
  });

  it("refuses a short password before sending", async () => {
    mocks.registration = true;
    open();
    await click("Załóż konto");
    await fillIn({ "E-mail": ADDRESS, Hasło: "too short" });
    await click("Załóż konto");
    expectInvalid("Hasło", "co najmniej 10 znaków");
    expect(mocks.signIn).not.toHaveBeenCalled();
  });
});
