import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName, type FunctionReference } from "convex/server";
import { StrictMode, useState } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicEntry } from "../../../convex/lib/publicEntry";
import { buildRoutes, collectFeatures } from "../../app/router";
import feature from "./feature";
import { entry } from "./testEntry";

const server = vi.hoisted(() => ({
  pages: [] as unknown[][],
  failing: false,
  hold: false,
  hook: vi.fn(),
  args: vi.fn(),
  loadMore: vi.fn(),
  refresh: () => {},
}));

// Every `loadMore` delivers the next server page.
vi.mock("convex/react", () => ({
  useQueries: () => ({ ping: { ok: true } }),
  useConvexConnectionState: () => ({ isWebSocketConnected: true }),
  usePaginatedQuery: (
    query: FunctionReference<"query">,
    args: unknown,
    options: unknown,
  ) => {
    server.hook();
    server.args(getFunctionName(query), args, options);
    if (server.failing) throw new Error("internal detail");
    const [loaded, setLoaded] = useState(1);
    const [, setTick] = useState(0);
    server.refresh = () => setTick((tick) => tick + 1);
    const pages = server.pages as PublicEntry[][];
    const status = server.hold
      ? "LoadingFirstPage"
      : loaded >= pages.length
        ? "Exhausted"
        : "CanLoadMore";
    const loadMore = (numItems: number) => {
      server.loadMore(numItems);
      queueMicrotask(() => setLoaded((n) => n + 1));
    };
    const results = server.hold ? [] : pages.slice(0, loaded).flat();
    return { results, status, loadMore };
  },
}));

function news(count: number, from = 1) {
  return Array.from({ length: count }, (_, index) =>
    entry({
      type: "news",
      slug: `n${from + index}`,
      title: `News ${from + index}`,
    }),
  );
}

async function open(path = "/newsy", { offline = false } = {}) {
  vi.stubEnv("VITE_CONVEX_URL", offline ? "" : "https://example.convex.cloud");
  const features = collectFeatures({ entries: { default: feature } });
  const router = createMemoryRouter(buildRoutes(features, offline), {
    initialEntries: [path],
  });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  await act(async () => {});
  return router;
}

const titles = () =>
  screen.queryAllByRole("heading", { level: 2 }).map((h) => h.textContent);
const moreButton = () => screen.queryByRole("button", { name: "Pokaż więcej" });
const h1 = () => screen.getByRole("heading", { level: 1, name: "Newsy" });
const press = async () => {
  await userEvent.click(moreButton()!);
  await act(async () => {});
};

describe("news page", () => {
  beforeEach(() => {
    server.pages = [[]];
    server.failing = false;
    server.hold = false;
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("asks for news, newest published first, site-only ones included", async () => {
    server.pages = [
      [
        entry({
          type: "news",
          title: "Site only",
          siteOnly: true,
          publishedAt: Date.UTC(2027, 2, 2, 11, 0),
        }),
        ...news(1),
      ],
    ];
    await open();
    expect(server.args).toHaveBeenLastCalledWith(
      "entries/queries:list",
      { type: "news", sort: "published", order: "desc", includeSiteOnly: true },
      { initialNumItems: 20 },
    );
    expect(titles()).toEqual(["Site only", "News 1"]);
    expect(screen.getByRole("list", { name: "Newsy" })).toBeInTheDocument();
  });

  it("dates a card by publication and has no line about a term", async () => {
    server.pages = [
      [
        entry({
          type: "news",
          publishedAt: Date.UTC(2027, 2, 2, 11, 0),
          deadline: Date.UTC(2027, 3, 1),
        }),
      ],
    ];
    await open();
    const date = screen.getByText("2 marca 2027", { selector: "time" });
    expect(date).toHaveAttribute("datetime", "2027-03-02T11:00:00.000Z");
    expect(date.parentElement).toHaveTextContent("Opublikowano 2 marca 2027");
    expect(screen.queryByText(/Bez terminu|^Do /)).not.toBeInTheDocument();
  });

  it("says the publication date once, and draws it apart", async () => {
    server.pages = [
      [1, 2, 3, 4].map((index) =>
        entry({
          type: "news",
          slug: `n${index}`,
          publishedAt: Date.UTC(2027, 2, index, 23, 30),
        }),
      ),
    ];
    await open();
    const cards = within(
      screen.getByRole("list", { name: "Newsy" }),
    ).getAllByRole("listitem");
    cards.forEach((card, index) => {
      // Warsaw is already on the next day.
      const day = String(index + 2);
      expect(within(card).getAllByText(/Opublikowano/)).toHaveLength(1);
      expect(card.querySelector("time")).toHaveTextContent(`${day} marca 2027`);
      const drawn = card.querySelector('p[aria-hidden="true"]');
      expect(drawn).toHaveTextContent(`${day}marca2027`);
      // From the fourth on a wide screen swaps the large date for the slanted one.
      const slanted = within(card).queryByText(day, {
        selector: '[aria-hidden="true"] span span',
        ignore: "p *",
      });
      expect(slanted !== null).toBe(index >= 3);
    });
    expect(screen.queryByText("Z dnia")).not.toBeInTheDocument();
  });

  it("shows the organiser, the amount and the labels, the title as the link", async () => {
    server.pages = [
      [
        entry({
          type: "news",
          slug: "call",
          title: "Call opens",
          summary: "Short summary",
          organizer: "Example organiser",
          amountText: "Example amount",
          featured: true,
        }),
      ],
    ];
    await open();
    const card = within(screen.getByRole("list", { name: "Newsy" }));
    expect(card.getByRole("link", { name: "Call opens" })).toHaveAttribute(
      "href",
      "/w/call",
    );
    expect(card.getByText("Short summary")).toBeInTheDocument();
    expect(card.getByText("Example organiser")).toBeInTheDocument();
    expect(card.getByText("Example amount")).toBeInTheDocument();
    expect(card.getByText("Wyróżnione")).toBeInTheDocument();
    expect(card.getAllByRole("link")).toHaveLength(1);
  });

  it("makes the whole card the target of its title link", async () => {
    server.pages = [news(4)];
    await open();
    const cards = within(
      screen.getByRole("list", { name: "Newsy" }),
    ).getAllByRole("listitem");
    for (const card of cards) {
      expect(card).toHaveClass("relative");
      expect(within(card).getByRole("link")).toHaveClass(
        "after:absolute",
        "after:inset-0",
      );
    }
  });

  it("gives the large day a full line in forced colours", async () => {
    server.pages = [news(1)];
    await open();
    expect(
      document.querySelector('li p[aria-hidden="true"] > span'),
    ).toHaveClass("forced-colors:leading-none");
  });

  it("keeps the focus on its news when one is added on top", async () => {
    server.pages = [news(3)];
    await open();
    const link = screen.getByRole("link", { name: "News 2" });
    act(() => link.focus());
    server.pages = [[...news(1, 9), ...news(3)]];
    act(() => server.refresh());
    expect(titles()).toEqual(["News 9", "News 1", "News 2", "News 3"]);
    expect(screen.getByRole("link", { name: "News 2" })).toBe(link);
    expect(link).toHaveFocus();
  });

  it("puts only the first card on paper, with ink for its secondary text", async () => {
    server.pages = [news(3)];
    await open();
    const cards = within(
      screen.getByRole("list", { name: "Newsy" }),
    ).getAllByRole("listitem");
    expect(cards.map((card) => card.classList.contains("on-paper"))).toEqual([
      true,
      false,
      false,
    ]);
    expect(
      cards.map(
        (card) =>
          within(card).getByText("Example summary").parentElement?.className,
      ),
    ).toEqual(["text-ink-muted", "text-muted", "text-muted"]);
  });

  it("is the menu item after home and sets the document title", async () => {
    await open();
    const menu = screen.getByRole("navigation", { name: "Główna nawigacja" });
    expect(
      within(menu)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Start", "Newsy"]);
    expect(within(menu).getByRole("link", { name: "Newsy" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(document.title).toBe("Newsy · Kwadratowy Kompas");
  });

  it("moves the focus to the heading when opened from the menu", async () => {
    await open("/no-such-page");
    await userEvent.click(screen.getByRole("link", { name: "Newsy" }));
    expect(h1()).toHaveFocus();
  });

  it("says it needs the server when offline, without a Convex hook", async () => {
    await open("/newsy", { offline: true });
    expect(h1()).toBeInTheDocument();
    expect(
      screen
        .getByText("Ta strona potrzebuje połączenia z serwerem.")
        .closest(".bg-card"),
    ).toBeInTheDocument();
    expect(server.hook).not.toHaveBeenCalled();
  });

  it("shows a loading text before the first page", async () => {
    server.hold = true;
    await open();
    expect(h1()).toBeInTheDocument();
    expect(screen.getByText("Wczytuję…")).toBeInTheDocument();
    expect(
      document.querySelector('main [aria-hidden="true"].rounded-card'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Nie ma jeszcze/)).not.toBeInTheDocument();
  });

  it("keeps loading over empty pages and then says there is no news", async () => {
    server.pages = [[], [], []];
    await open();
    expect(
      screen.getByText("Nie ma jeszcze newsów.").closest(".bg-card"),
    ).toBeInTheDocument();
    expect(h1()).toBeInTheDocument();
    expect(server.loadMore).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("fills short pages, keeps the focus and announces the number", async () => {
    server.pages = [news(3), [], news(17, 4), news(20, 21), news(1, 41)];
    await open();
    expect(titles()).toHaveLength(20);
    await press();
    expect(titles()).toHaveLength(40);
    expect(moreButton()).toHaveFocus();
    expect(screen.getByText("Wczytano kolejne newsy: 20.")).toBeInTheDocument();
  });

  it("focuses the first new entry when the button is gone", async () => {
    server.pages = [news(20), news(2, 21)];
    await open();
    await press();
    expect(screen.getByRole("link", { name: "News 21" })).toHaveFocus();
  });

  it("says so when the last request brought nothing", async () => {
    server.pages = [news(20), []];
    await open();
    await press();
    expect(screen.getByText("Nie ma więcej newsów.")).toBeInTheDocument();
  });

  it("keeps the heading when the query fails, and retries", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server.failing = true;
    await open();
    expect(h1()).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Coś poszło nie tak. Spróbuj ponownie.",
    );
    expect(screen.queryByText("internal detail")).not.toBeInTheDocument();

    server.failing = false;
    server.pages = [news(1)];
    await userEvent.click(
      screen.getByRole("button", { name: "Wczytaj ponownie" }),
    );
    expect(titles()).toEqual(["News 1"]);
  });
});
