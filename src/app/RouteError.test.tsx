import { fireEvent, render, screen } from "@testing-library/react";
import { useQuery } from "convex/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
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
});
