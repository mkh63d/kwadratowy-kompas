import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName, type FunctionReference } from "convex/server";
import { StrictMode, useSyncExternalStore } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "../../convex/lib/enums";
import account from "../features/account/feature";
import moderation from "../features/moderation/feature";
import { buildRoutes, collectFeatures } from "./router";

type Queries = Record<string, { query: FunctionReference<"query"> }>;

const mocks = vi.hoisted(() => ({
  auth: { isLoading: false, isAuthenticated: false },
  me: undefined as { role: string } | Error | null | undefined,
  signOut: vi.fn<() => Promise<void>>(),
  layoutQueries: vi.fn<(names: string[]) => void>(),
  listeners: new Set<() => void>(),
}));

vi.mock("@convex-dev/auth/react", () => ({
  useAuthActions: () => ({ signOut: mocks.signOut }),
}));
vi.mock("convex/react", () => ({
  useConvexAuth: () =>
    useSyncExternalStore(
      (listener) => {
        mocks.listeners.add(listener);
        return () => mocks.listeners.delete(listener);
      },
      () => mocks.auth,
    ),
  useQuery: (query: FunctionReference<"query">, args: unknown) => {
    if (getFunctionName(query) === "switches/queries:publicState") {
      return { registration: false };
    }
    return args === "skip" ? undefined : mocks.me;
  },
  useQueries: (queries: Queries) => {
    if ("ping" in queries) return { ping: { ok: true } };
    mocks.layoutQueries(Object.keys(queries));
    return "me" in queries ? { me: mocks.me } : {};
  },
  useConvexConnectionState: () => ({ isWebSocketConnected: true }),
}));
// The real screens load lazily, so they would appear at an unpredictable moment.
vi.mock("../features/moderation/LazyScreens", () => {
  const Screen = () => <p>Panel screen</p>;
  return {
    LazyEntryList: Screen,
    LazyEntryPage: Screen,
    LazyNewEntry: Screen,
    LazyQueue: Screen,
  };
});
vi.mock("../routes/HomePage", () => ({
  HomePage: () => <h1>Home page</h1>,
}));

const features = collectFeatures({
  "../features/account/feature.tsx": { default: account },
  "../features/moderation/feature.tsx": { default: moderation },
  "../features/demo/feature.tsx": {
    default: {
      path: "/newsy",
      navLabel: "Newsy",
      order: 1,
      element: <h1>News page</h1>,
    },
  },
});

function open(path = "/", { offline = false, registered = features } = {}) {
  const router = createMemoryRouter(buildRoutes(registered, offline), {
    initialEntries: [path],
  });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
}

function signInAs(role: Role) {
  mocks.auth = { isLoading: false, isAuthenticated: true };
  mocks.me = { role };
}

function endSession() {
  mocks.auth = { isLoading: false, isAuthenticated: false };
  mocks.me = undefined;
  act(() => mocks.listeners.forEach((listener) => listener()));
}

const menu = () => screen.getByRole("navigation", { name: "Główna nawigacja" });
const items = () =>
  [...menu().querySelectorAll("a, button")].map((item) => item.textContent);
const item = (name: string) => within(menu()).getByRole("link", { name });
const current = () =>
  [...menu().querySelectorAll('[aria-current="page"]')].map(
    (link) => link.textContent,
  );
const signOutButton = () =>
  within(menu()).getByRole("button", { name: "Wyloguj" });
const FAILED = "Nie udało się wylogować. Spróbuj ponownie.";

beforeEach(() => {
  vi.stubEnv("VITE_CONVEX_URL", "https://example.convex.cloud");
  mocks.auth = { isLoading: false, isAuthenticated: false };
  mocks.me = undefined;
  mocks.signOut.mockReset().mockResolvedValue();
  mocks.layoutQueries.mockReset();
});

afterEach(() => vi.unstubAllEnvs());

describe("items by visitor", () => {
  it("offers a signed-out reader the sign-in, and asks nothing about them", () => {
    open();
    expect(items()).toEqual(["Start", "Newsy", "Zaloguj się"]);
    expect(item("Zaloguj się")).toHaveAttribute("href", "/konto");
    expect(mocks.layoutQueries.mock.calls.flat(2)).toEqual([]);
  });

  it.each([
    ["user", ["Start", "Newsy", "Konto", "Wyloguj"]],
    ["moderator", ["Start", "Newsy", "Panel", "Konto", "Wyloguj"]],
    ["admin", ["Start", "Newsy", "Panel", "Konto", "Wyloguj"]],
  ] as const)("shows a %s their items in order", (role, expected) => {
    signInAs(role);
    open();
    expect(items()).toEqual(expected);
    expect(item("Konto")).toHaveAttribute("href", "/konto");
    expect(
      screen.queryByRole("navigation", { name: "Menu w stopce" }),
    ).not.toBeInTheDocument();
  });

  it("leaves signing out to the account page on a phone", () => {
    signInAs("user");
    open();
    expect(signOutButton()).toHaveClass("max-md:hidden");
  });

  it("keeps hidden room until it is known who is signed in", () => {
    mocks.auth = { isLoading: true, isAuthenticated: false };
    open();
    expect(items()).toEqual(["Start", "Newsy"]);
    const room = within(menu()).getByText("Zaloguj się");
    expect(room).toHaveClass("invisible", "min-h-11");
    expect(room).toHaveAttribute("aria-hidden", "true");
  });

  it.each([
    ["slow", undefined],
    ["failed", new Error("boom")],
    ["profile-less", null],
  ])("keeps the account items and no Panel while `me` is %s", (_, me) => {
    mocks.auth = { isLoading: false, isAuthenticated: true };
    mocks.me = me;
    open("/newsy");
    expect(items()).toEqual(["Start", "Newsy", "Konto", "Wyloguj"]);
    expect(
      screen.getByRole("heading", { name: "News page" }),
    ).toBeInTheDocument();
  });

  it("has the account items when no other link needs a role", () => {
    signInAs("user");
    open("/", {
      registered: collectFeatures({
        "../features/account/feature.tsx": { default: account },
      }),
    });
    expect(items()).toEqual(["Start", "Konto", "Wyloguj"]);
  });

  it("has no account items offline", () => {
    signInAs("admin");
    open("/", { offline: true });
    expect(items()).toEqual(["Start", "Newsy"]);
  });
});

describe("current item", () => {
  it.each([
    ["/konto", "Konto"],
    ["/newsy", "Newsy"],
    ["/panel", "Panel"],
    ["/panel/wpisy", "Panel"],
    ["/panel/wpisy/nowy", "Panel"],
    ["/panel/wpisy/abc", "Panel"],
  ])("at %s is %s alone", (path, label) => {
    signInAs("moderator");
    open(path);
    expect(current()).toEqual([label]);
  });

  it("is the sign-in entry on the account page of a signed-out visitor", () => {
    open("/konto?powrot=%2Fpanel");
    expect(current()).toEqual(["Zaloguj się"]);
  });
});

describe("signing out from the menu", () => {
  it("signs out once while busy, then focuses the sign-in entry", async () => {
    signInAs("user");
    let finish!: () => void;
    mocks.signOut.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    open("/newsy");

    await userEvent.click(signOutButton());
    await userEvent.keyboard("{Enter}");
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(signOutButton()).toHaveAttribute("aria-busy", "true");
    expect(signOutButton()).toHaveAttribute("aria-disabled", "true");

    endSession();
    await act(() => {
      finish();
      return Promise.resolve();
    });
    expect(item("Zaloguj się")).toHaveFocus();
  });

  it.each([
    ["/panel", 1],
    ["/konto", 2],
  ])("leaves the focus to the page at %s", async (path, level) => {
    signInAs("moderator");
    open(path);
    await userEvent.click(signOutButton());
    endSession();
    expect(screen.getByRole("heading", { level })).toHaveFocus();
  });

  it("says the usual words on a panel page afterwards", async () => {
    signInAs("moderator");
    open("/panel");
    await userEvent.click(signOutButton());
    endSession();
    expect(screen.getByRole("main")).toHaveTextContent(
      "Zaloguj się, żeby otworzyć panel.",
    );
  });

  it("does not take the focus when the session ends elsewhere", () => {
    signInAs("user");
    open("/newsy");
    endSession();
    expect(item("Zaloguj się")).not.toHaveFocus();
  });

  it("leaves the focus where the visitor moved it while signing out", async () => {
    signInAs("user");
    mocks.signOut.mockReturnValue(new Promise<void>(() => {}));
    open("/newsy");
    await userEvent.click(signOutButton());
    act(() => item("Start").focus());
    endSession();
    expect(item("Start")).toHaveFocus();
  });

  it("forgets a failed sign-out when the session ends later", async () => {
    signInAs("user");
    mocks.signOut.mockRejectedValueOnce(new Error("storage"));
    open("/newsy");
    await userEvent.click(signOutButton());
    act(() => signOutButton().blur());
    endSession();
    expect(item("Zaloguj się")).not.toHaveFocus();
  });

  it("keeps the focus in the menu when the session ends elsewhere under it", () => {
    signInAs("user");
    open("/newsy");
    act(() => signOutButton().focus());
    endSession();
    expect(item("Zaloguj się")).toHaveFocus();
  });

  it("says a failure in words and allows another try", async () => {
    signInAs("user");
    mocks.signOut.mockRejectedValueOnce(new Error("storage"));
    open("/newsy");
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();

    await userEvent.click(signOutButton());
    expect(screen.getByText(FAILED).closest('[role="status"]')).not.toBeNull();
    expect(signOutButton()).toHaveAttribute("aria-busy", "false");

    await userEvent.click(signOutButton());
    expect(mocks.signOut).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
  });

  it("says the same on the account page", async () => {
    signInAs("user");
    mocks.signOut.mockRejectedValueOnce(new Error("storage"));
    open("/konto");
    await userEvent.click(
      within(screen.getByRole("main")).getByRole("button", { name: "Wyloguj" }),
    );
    expect(screen.getByRole("main")).toHaveTextContent(FAILED);
  });
});
