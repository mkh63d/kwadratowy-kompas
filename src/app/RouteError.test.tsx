import { act, fireEvent, render, screen } from "@testing-library/react";
import { useQuery } from "convex/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { PageHeading } from "../components/ui/PageHeading";
import { buildRoutes, collectFeatures } from "./router";

vi.mock("../routes/HomePage", () => ({
  HomePage: () => <h1>Home page</h1>,
}));

function QueryPage() {
  useQuery(api.entries.queries.getBySlug, { slug: "demo" });
  return <h1>Query page</h1>;
}

describe("a feature page that throws", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("keeps the layout when a query has no provider, and lets the visitor leave", async () => {
    vi.stubEnv("VITE_CONVEX_URL", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const features = collectFeatures({
      "../features/demo/feature.tsx": {
        default: { path: "/demo", order: 1, element: <QueryPage /> },
      },
    });
    const router = createMemoryRouter(buildRoutes(features, true), {
      initialEntries: ["/demo"],
    });
    render(<RouterProvider router={router} />);

    expect(screen.getByRole("alert")).toHaveTextContent("Coś poszło nie tak");
    expect(screen.getByText(/Tryb offline/)).toBeInTheDocument();
    expect(screen.getByRole("navigation")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Kod źródłowy" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Start" }));
    expect(
      await screen.findByRole("heading", { name: "Home page" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("still shows its own heading when the failed page had one", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    function Broken(): never {
      throw new Error("broken");
    }
    const features = collectFeatures({
      "../features/demo/feature.tsx": {
        default: {
          path: "/demo",
          order: 1,
          element: (
            <>
              <PageHeading title="Demo" />
              <Broken />
            </>
          ),
        },
      },
    });
    const router = createMemoryRouter(buildRoutes(features, true), {
      initialEntries: ["/"],
    });
    render(<RouterProvider router={router} />);
    await act(() => router.navigate("/demo"));

    const heading = screen.getByRole("heading", {
      level: 1,
      name: "Coś poszło nie tak",
    });
    expect(heading).toHaveFocus();
    expect(document.title).toBe("Coś poszło nie tak · Kwadratowy Kompas");
  });
});
