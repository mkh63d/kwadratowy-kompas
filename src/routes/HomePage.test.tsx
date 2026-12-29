import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HomePage } from "./HomePage";

vi.mock("../features/entries/Opportunities", () => ({
  Opportunities: () => <button type="button">last of the list</button>,
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("HomePage", () => {
  it("links to the feed and the calendar after the list, by keyboard", async () => {
    vi.stubEnv("VITE_CONVEX_URL", "https://example.convex.cloud");
    render(<HomePage />, { wrapper: MemoryRouter });
    const feed = screen.getByRole("link", { name: "Kanał RSS" });
    const calendar = screen.getByRole("link", {
      name: "Kalendarz wydarzeń (iCal)",
    });
    expect(feed).toHaveAttribute("href", "/feed.xml");
    expect(calendar).toHaveAttribute("href", "/events.ics");

    screen.getByRole("button", { name: "last of the list" }).focus();
    await userEvent.tab();
    expect(feed).toHaveFocus();
    await userEvent.tab();
    expect(calendar).toHaveFocus();
  });

  it("offers neither without a server", () => {
    vi.stubEnv("VITE_CONVEX_URL", "");
    render(<HomePage />, { wrapper: MemoryRouter });
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
