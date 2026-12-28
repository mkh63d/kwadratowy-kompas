import { act, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildRoutes, collectFeatures } from "./router";

vi.mock("convex/react", () => ({
  useQueries: () => ({ ping: undefined }),
  useConvexConnectionState: () => ({ isWebSocketConnected: false }),
}));
vi.mock("../routes/HomePage", () => ({
  HomePage: () => <h1>Home page</h1>,
}));

function renderAt(
  path: string,
  offline: boolean,
  features = collectFeatures({}),
) {
  const router = createMemoryRouter(buildRoutes(features, offline), {
    initialEntries: [path],
  });
  return render(<RouterProvider router={router} />);
}

describe("app shell", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it.each([
    [false, 1],
    [true, 0],
  ])(
    "shows the backend banner after 10 s only online (offline: %s)",
    (offline, banners) => {
      vi.useFakeTimers();
      renderAt("/", offline);
      act(() => {
        vi.advanceTimersByTime(10_000);
      });
      expect(
        screen.queryAllByText(/Nie możemy połączyć się z serwerem/),
      ).toHaveLength(banners);
    },
  );

  it("shows the offline banner when offline", () => {
    vi.stubEnv("VITE_CONVEX_URL", "");
    renderAt("/", true);
    expect(screen.getByText(/Tryb offline/)).toBeInTheDocument();
  });

  it("renders the home page without the offline banner when online", () => {
    vi.stubEnv("VITE_CONVEX_URL", "https://example.convex.cloud");
    renderAt("/", false);
    expect(screen.queryByText(/Tryb offline/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: "Home page" }),
    ).toBeInTheDocument();
  });

  it("renders the not-found page with a link home", () => {
    vi.stubEnv("VITE_CONVEX_URL", "");
    renderAt("/nope", true);
    expect(
      screen.getByRole("heading", { name: "Nie znaleziono strony" }),
    ).toBeInTheDocument();
    expect(document.title).toBe("Nie znaleziono strony · Kwadratowy Kompas");
    expect(
      screen.getByRole("link", { name: "Wróć na stronę główną" }),
    ).toHaveAttribute("href", "/");
  });

  it("adds a fixture feature to routes and nav without touching the router", () => {
    vi.stubEnv("VITE_CONVEX_URL", "");
    const features = collectFeatures({
      "../features/demo/feature.tsx": {
        default: {
          path: "/demo",
          navLabel: "Demo",
          order: 1,
          element: <h1>Demo page</h1>,
        },
      },
    });
    renderAt("/demo", true, features);
    expect(screen.getByRole("link", { name: "Demo" })).toHaveAttribute(
      "href",
      "/demo",
    );
    expect(
      screen.getByRole("heading", { name: "Demo page" }),
    ).toBeInTheDocument();
  });

  it("serves a route without navLabel but leaves it out of the menu", () => {
    const features = collectFeatures({
      "../features/demo/feature.tsx": {
        default: { path: "/w/:slug", order: 1, element: <h1>Entry page</h1> },
      },
    });
    renderAt("/w/demo", true, features);
    expect(
      screen.getByRole("heading", { name: "Entry page" }),
    ).toBeInTheDocument();
    const nav = screen.getByRole("navigation");
    expect(within(nav).getAllByRole("link")).toHaveLength(1);
  });

  it("rejects an empty navLabel", () => {
    expect(() =>
      collectFeatures({
        bad: {
          default: { path: "/x", navLabel: "", order: 1, element: <p /> },
        },
      }),
    ).toThrow(/navLabel/);
  });

  it.each([
    ["/", true],
    ["/nope", true],
    ["/", false],
  ])("shows the source link on %s (offline: %s)", (path, offline) => {
    renderAt(path, offline);
    expect(
      screen.getByRole("link", { name: "Kod źródłowy" }),
    ).toBeInTheDocument();
  });

  it("registers every feature of an array export, with its links", () => {
    const links = [
      { place: "footer", label: "Panel", minRole: "moderator" },
      { place: "panel", label: "Kolejka" },
    ];
    const features = collectFeatures({
      "../features/demo/feature.tsx": {
        default: [
          { path: "/demo/b", order: 2, element: <h1>Second page</h1> },
          { path: "/demo/a", order: 1, links, element: <h1>First page</h1> },
        ],
      },
    });
    expect(features.map((f) => [f.path, f.links])).toEqual([
      ["/demo/a", links],
      ["/demo/b", undefined],
    ]);
    renderAt("/demo/b", true, features);
    expect(
      screen.getByRole("heading", { name: "Second page" }),
    ).toBeInTheDocument();
  });

  it.each([
    ["place", { place: "header", label: "X" }],
    ["label", { place: "footer", label: "" }],
    ["minRole", { place: "panel", label: "X", minRole: "user" }],
  ])("rejects a link with a bad %s", (field, link) => {
    expect(() =>
      collectFeatures({
        bad: {
          default: { path: "/x", order: 1, links: [link], element: <p /> },
        },
      }),
    ).toThrow(`links.0.${field}`);
  });

  it("names the file and position of an invalid array item", () => {
    expect(() =>
      collectFeatures({
        bad: {
          default: [{ path: "/x", order: 1, element: <p /> }, { path: "/y" }],
        },
      }),
    ).toThrow("Invalid feature module bad[1]: order");
  });

  it.each([
    ["/x", "/x"],
    ["/x", "/X/"],
    ["/w/:slug", "/w/:id"],
  ])("refuses two features at %s and %s", (first, second) => {
    const make = (path: string) => ({ path, order: 1, element: <p /> });
    expect(() =>
      collectFeatures({
        a: { default: make(first) },
        b: { default: [make(second)] },
      }),
    ).toThrow(`Duplicate feature path ${second}: a and b[0]`);
  });

  it("orders features by `order` and rejects invalid modules", () => {
    const make = (path: string, order: number) => ({
      default: { path, navLabel: path, order, element: <p /> },
    });
    const sorted = collectFeatures({
      a: make("/b", 2),
      b: make("/a", 1),
    });
    expect(sorted.map((f) => f.path)).toEqual(["/a", "/b"]);
    expect(() => collectFeatures({ bad: { default: { path: "x" } } })).toThrow(
      /Invalid feature module bad/,
    );
  });
});
