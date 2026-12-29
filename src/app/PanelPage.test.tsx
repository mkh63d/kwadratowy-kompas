import { act, render, screen, within } from "@testing-library/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "../../convex/lib/enums";
import { PanelMenu, PanelPage } from "./PanelPage";
import { buildRoutes, collectFeatures } from "./router";

type Queries = Record<string, { query: FunctionReference<"query"> }>;

const mocks = vi.hoisted(() => ({
  auth: { isLoading: false, isAuthenticated: false },
  me: undefined as { role: string } | Error | null | undefined,
  useConvexAuth: vi.fn(),
  useQuery: vi.fn<(query: FunctionReference<"query">, args: unknown) => void>(),
  useFooterQueries: vi.fn<(queries: Queries) => void>(),
  childRendered: vi.fn(),
}));

vi.mock("convex/react", () => ({
  useConvexAuth: () => {
    mocks.useConvexAuth();
    return mocks.auth;
  },
  useQuery: (query: FunctionReference<"query">, args: unknown) => {
    mocks.useQuery(query, args);
    return args === "skip" ? undefined : mocks.me;
  },
  useQueries: (queries: Queries) => {
    if ("ping" in queries) return { ping: { ok: true } };
    mocks.useFooterQueries(queries);
    return "me" in queries ? { me: mocks.me } : {};
  },
  useConvexConnectionState: () => ({ isWebSocketConnected: true }),
}));
vi.mock("../routes/HomePage", () => ({
  HomePage: () => <h1>Home page</h1>,
}));

const LINKS = [
  { place: "footer", label: "Panel", minRole: "moderator" },
  { place: "panel", label: "Kolejka" },
];

function Child() {
  mocks.childRendered();
  return (
    <>
      <p>Treść panelu</p>
      <button>Zapisz</button>
    </>
  );
}

function panelFeatures(minRole: "moderator" | "admin" = "moderator") {
  return collectFeatures({
    "../features/demo/feature.tsx": {
      default: [
        {
          path: "/panel",
          order: 1,
          links: LINKS,
          element: (
            <PanelPage title="Kolejka wpisów" minRole={minRole}>
              <Child />
            </PanelPage>
          ),
        },
        {
          path: "/panel/konta",
          order: 2,
          links: [{ place: "panel", label: "Konta", minRole: "admin" }],
          element: (
            <PanelPage title="Konta" minRole="admin">
              <p>Lista kont</p>
            </PanelPage>
          ),
        },
      ],
    },
  });
}

function open(
  path = "/panel",
  { features = panelFeatures(), offline = false } = {},
) {
  const router = createMemoryRouter(buildRoutes(features, offline), {
    initialEntries: [path],
  });
  const view = render(<RouterProvider router={router} />);
  return {
    router,
    refresh: () =>
      act(() => router.navigate(path, { replace: true, state: Math.random() })),
    ...view,
  };
}

function signInAs(role: Role) {
  mocks.auth = { isLoading: false, isAuthenticated: true };
  mocks.me = { role };
}

const panelMenu = () =>
  screen.queryByRole("navigation", { name: "Menu panelu" });
const footerMenu = () =>
  screen.queryByRole("navigation", { name: "Menu w stopce" });
const title = () =>
  screen.getByRole("heading", { level: 1, name: "Kolejka wpisów" });
const status = () => within(screen.getByRole("main")).getByRole("status");

function expectClosed() {
  expect(mocks.childRendered).not.toHaveBeenCalled();
  expect(panelMenu()).not.toBeInTheDocument();
}

beforeEach(() => {
  vi.stubEnv("VITE_CONVEX_URL", "https://example.convex.cloud");
  mocks.auth = { isLoading: false, isAuthenticated: false };
  mocks.me = undefined;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe("PanelPage", () => {
  it("shows one sentence offline and calls no Convex hook", () => {
    vi.stubEnv("VITE_CONVEX_URL", "");
    open("/panel", { offline: true });
    expect(title()).toBeInTheDocument();
    expect(
      screen.getByText("Ta strona potrzebuje połączenia z serwerem."),
    ).toBeInTheDocument();
    expect(mocks.useConvexAuth).not.toHaveBeenCalled();
    expect(mocks.useQuery).not.toHaveBeenCalled();
    expect(mocks.useFooterQueries).not.toHaveBeenCalled();
    expect(footerMenu()).not.toBeInTheDocument();
    expectClosed();
  });

  it.each([
    ["the session is being checked", true, false],
    ["`me` has not answered", false, true],
  ])("is loading while %s", (_, isLoading, isAuthenticated) => {
    mocks.auth = { isLoading, isAuthenticated };
    open();
    expect(title()).toBeInTheDocument();
    expect(status()).toHaveTextContent("Wczytuję…");
    expect(screen.queryByText(/Nie masz uprawnień/)).not.toBeInTheDocument();
    expect(screen.queryByText(/żeby otworzyć panel/)).not.toBeInTheDocument();
    expectClosed();
  });

  it.each([
    ["without a session", false],
    ["with a session that has no profile", true],
  ])("asks to sign in %s", (_, isAuthenticated) => {
    mocks.auth = { isLoading: false, isAuthenticated };
    mocks.me = null;
    open("/panel?surowa=abc");
    expect(screen.getByRole("main")).toHaveTextContent(
      "Zaloguj się, żeby otworzyć panel.",
    );
    expect(screen.getByRole("link", { name: "Zaloguj się" })).toHaveAttribute(
      "href",
      "/konto?powrot=%2Fpanel%3Fsurowa%3Dabc",
    );
    expectClosed();
  });

  it("does not ask who the visitor is before the session is confirmed", () => {
    open();
    expect(mocks.useQuery.mock.lastCall?.[1]).toBe("skip");
  });

  it.each([
    ["user", "moderator", "moderator"],
    ["user", "admin", "administrator"],
    ["moderator", "admin", "administrator"],
  ] as const)("refuses a %s where %s is needed", (role, minRole, name) => {
    signInAs(role);
    open("/panel", { features: panelFeatures(minRole) });
    expect(
      screen.getByText(
        `Nie masz uprawnień do tej strony. Potrzebna rola: ${name}.`,
      ),
    ).toBeInTheDocument();
    expectClosed();
  });

  it.each([
    ["moderator", "moderator", ["Kolejka"]],
    ["admin", "moderator", ["Kolejka", "Konta"]],
    ["admin", "admin", ["Kolejka", "Konta"]],
  ] as const)(
    "lets a %s into a %s page with the links of that role",
    (role, minRole, labels) => {
      signInAs(role);
      open("/panel", { features: panelFeatures(minRole) });
      expect(screen.getByText("Treść panelu")).toBeInTheDocument();
      const links = within(panelMenu()!).getAllByRole("link");
      expect(links.map((link) => link.textContent)).toEqual(labels);
      expect(links[0]).toHaveAttribute("aria-current", "page");
      expect(getFunctionName(mocks.useQuery.mock.lastCall![0])).toBe(
        "accounts/queries:me",
      );
    },
  );

  it.each([
    ["moderator", "blue"],
    ["admin", "yellow"],
  ] as const)("gives a %s page the %s accent", (minRole, accent) => {
    signInAs("admin");
    open("/panel", { features: panelFeatures(minRole) });
    expect(title().closest("[data-accent]")).toHaveAttribute(
      "data-accent",
      accent,
    );
  });

  it("marks only the link of the open page, not the one above it", () => {
    signInAs("admin");
    open("/panel/konta");
    const menu = within(panelMenu()!);
    expect(menu.getByRole("link", { name: "Konta" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(menu.getByRole("link", { name: "Kolejka" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("leaves focus alone when the page loads already closed", async () => {
    // `PageHeading` remembers the pages opened by earlier tests.
    vi.resetModules();
    const fresh = await import("./PanelPage");
    const router = createMemoryRouter(
      [
        {
          path: "/panel",
          element: (
            <fresh.PanelPage title="Kolejka wpisów" minRole="moderator">
              <Child />
            </fresh.PanelPage>
          ),
        },
      ],
      { initialEntries: ["/panel"] },
    );
    render(<RouterProvider router={router} />);
    expect(screen.getByRole("status")).not.toBeEmptyDOMElement();
    expect(document.body).toHaveFocus();
  });

  it("announces each text state in one region that stays mounted", async () => {
    mocks.auth = { isLoading: true, isAuthenticated: false };
    const { refresh } = open();
    const region = status();
    // Stands for wherever the visitor is: only closing the content may move them.
    const elsewhere = screen.getByRole("link", { name: "Start" });
    elsewhere.focus();
    expect(region).toHaveTextContent("Wczytuję…");

    mocks.auth = { isLoading: false, isAuthenticated: false };
    await refresh();
    expect(status()).toBe(region);
    expect(region).toHaveTextContent("Zaloguj się, żeby otworzyć panel.");
    expect(elsewhere).toHaveFocus();

    signInAs("user");
    await refresh();
    expect(status()).toBe(region);
    expect(region).toHaveTextContent("Nie masz uprawnień do tej strony.");
    expect(elsewhere).toHaveFocus();

    signInAs("moderator");
    await refresh();
    expect(status()).toBe(region);
    expect(region).toBeEmptyDOMElement();
    expect(screen.getByText("Treść panelu")).toBeInTheDocument();
    expect(elsewhere).toHaveFocus();
  });

  it.each([
    ["the role drops", () => signInAs("user"), "Nie masz uprawnień"],
    [
      "the session ends",
      () => {
        mocks.auth = { isLoading: false, isAuthenticated: false };
      },
      "żeby otworzyć panel",
    ],
  ])(
    "replaces the content and focuses the heading when %s",
    async (_, change, text) => {
      signInAs("moderator");
      const { refresh } = open();
      screen.getByRole("button", { name: "Zapisz" }).focus();
      change();
      await refresh();
      expect(screen.queryByText("Treść panelu")).not.toBeInTheDocument();
      expect(panelMenu()).not.toBeInTheDocument();
      expect(status()).toHaveTextContent(text);
      expect(title()).toHaveFocus();
    },
  );

  it("sends a failed `me` to the route error", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    signInAs("moderator");
    mocks.useQuery.mockImplementation(() => {
      throw new Error("Server Error");
    });
    mocks.me = new Error("Server Error");
    open();
    expect(screen.getByRole("alert")).toHaveTextContent("Coś poszło nie tak");
    expect(footerMenu()).not.toBeInTheDocument();
    expect(mocks.childRendered).not.toHaveBeenCalled();
  });
});

describe("footer links", () => {
  it.each(["moderator", "admin"] as const)("shows a %s the Panel link", (r) => {
    signInAs(r);
    open("/");
    expect(
      within(footerMenu()!).getByRole("link", { name: "Panel" }),
    ).toHaveAttribute("href", "/panel");
    expect(
      screen.getByRole("link", { name: "Kod źródłowy" }),
    ).toBeInTheDocument();
  });

  it.each([
    ["a user", () => signInAs("user")],
    ["a visitor", () => {}],
    [
      "anyone while `me` is loading",
      () => {
        mocks.auth = { isLoading: false, isAuthenticated: true };
      },
    ],
  ])("hides a role link from %s", (_, arrange) => {
    arrange();
    open("/");
    expect(footerMenu()).not.toBeInTheDocument();
  });

  it("asks nothing about a visitor who is not signed in", () => {
    open("/");
    expect(mocks.useFooterQueries).toHaveBeenLastCalledWith({});
  });

  it("shows a link without a role to everyone, offline too", () => {
    const features = collectFeatures({
      "../features/demo/feature.tsx": {
        default: {
          path: "/about",
          order: 1,
          links: [{ place: "footer", label: "O nas" }],
          element: <p />,
        },
      },
    });
    open("/", { features, offline: true });
    expect(
      within(footerMenu()!).getByRole("link", { name: "O nas" }),
    ).toHaveAttribute("href", "/about");
    expect(mocks.useConvexAuth).not.toHaveBeenCalled();
  });

  it("leaves the footer as it was while nothing registers a link", () => {
    signInAs("admin");
    open("/", { features: collectFeatures({}) });
    const footer = screen.getByRole("contentinfo");
    expect(footer.children).toHaveLength(1);
    expect(footer).toHaveTextContent(/^Kod źródłowy$/);
    expect(screen.queryByText("Panel")).not.toBeInTheDocument();
    expect(mocks.useConvexAuth).not.toHaveBeenCalled();
    expect(mocks.useFooterQueries).not.toHaveBeenCalled();
  });
});

describe("PanelMenu in another feature", () => {
  function openAccountPage(role: Role | undefined, registered = true) {
    const account = {
      path: "/konto",
      order: 3,
      element: <PanelMenu role={role} />,
    };
    const panel = {
      path: "/panel",
      order: 1,
      links: [
        { place: "panel", label: "Kolejka" },
        { place: "footer", label: "Stopka" },
      ],
      element: <p />,
    };
    const accounts = {
      path: "/panel/konta",
      order: 2,
      links: [{ place: "panel", label: "Konta", minRole: "admin" }],
      element: <p />,
    };
    const features = collectFeatures({
      "../features/demo/feature.tsx": {
        default: registered ? [account, panel, accounts] : [account],
      },
    });
    open("/konto", { features, offline: true });
  }

  it.each([
    ["moderator", ["Kolejka"]],
    ["admin", ["Kolejka", "Konta"]],
  ] as const)("shows a %s the registered panel links", (role, labels) => {
    openAccountPage(role);
    const links = within(panelMenu()!).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(labels);
  });

  it.each([
    ["a user", "user", true],
    ["a visitor", undefined, true],
    ["an admin while nothing registers a link", "admin", false],
  ] as const)("renders nothing for %s", (_, role, registered) => {
    openAccountPage(role, registered);
    expect(screen.getByRole("main")).toBeEmptyDOMElement();
  });
});
