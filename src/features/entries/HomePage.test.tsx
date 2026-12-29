import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName, type FunctionReference } from "convex/server";
import { StrictMode, useState } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicEntry } from "../../../convex/lib/publicEntry";
import { buildRoutes } from "../../app/router";
import { entry } from "./testEntry";

type Args = {
  type?: string;
  featured?: boolean;
  excludeNews?: boolean;
  includeSiteOnly?: boolean;
};

const server = vi.hoisted(() => ({
  pages: [] as unknown[][],
  failing: false,
  hold: false,
  release: undefined as (() => void) | undefined,
  refresh: () => {},
  hook: vi.fn(),
  args: vi.fn(),
  loadMore: vi.fn(),
  featured: [] as unknown[][],
  featuredArgs: vi.fn(),
  featuredLoadMore: vi.fn(),
  featuredFailing: false,
}));

// The featured query has its own pages, so it leaves the list's controls alone.
function useFeatured(args: Args, options: { initialNumItems: number }) {
  server.featuredArgs(args, options);
  const [loaded, setLoaded] = useState(1);
  if (server.featuredFailing) throw new Error("internal detail");
  const pages = server.featured as PublicEntry[][];
  return {
    results: pages
      .slice(0, loaded)
      .flat()
      .filter((item) => !args.type || item.type === args.type),
    status: loaded >= pages.length ? "Exhausted" : "CanLoadMore",
    loadMore: (numItems: number) => {
      server.featuredLoadMore(numItems);
      queueMicrotask(() => setLoaded((n) => n + 1));
    },
  };
}

// Stands in for the paginated hook: every `loadMore` delivers the next server page.
vi.mock("convex/react", () => ({
  useQueries: () => ({ ping: { ok: true } }),
  useConvexConnectionState: () => ({ isWebSocketConnected: true }),
  usePaginatedQuery: (
    query: FunctionReference<"query">,
    args: Args,
    options: { initialNumItems: number },
  ) => {
    // A call site never changes kind, so the hooks below keep their order.
    // eslint-disable-next-line react-hooks/rules-of-hooks
    if (args.featured) return useFeatured(args, options);
    server.hook();
    server.args(getFunctionName(query), args, options);
    if (server.failing) throw new Error("internal detail");
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const [state, setState] = useState({
      type: args.type,
      loaded: 1,
      loading: false,
      arrived: !server.hold,
    });
    if (state.type !== args.type) {
      setState({ ...state, type: args.type, loaded: 1, loading: false });
    }
    server.refresh = () => setState((s) => ({ ...s }));
    const pages = server.pages as PublicEntry[][];
    const first = !state.arrived;
    if (first)
      server.release = () => setState((s) => ({ ...s, arrived: true }));
    const results = pages
      .slice(0, state.loaded)
      .flat()
      .filter((item) => !args.type || item.type === args.type);
    const status = first
      ? "LoadingFirstPage"
      : state.loading
        ? "LoadingMore"
        : state.loaded >= pages.length
          ? "Exhausted"
          : "CanLoadMore";
    const loadMore = (numItems: number) => {
      server.loadMore(numItems);
      const arrive = () =>
        setState((s) => ({ ...s, loaded: s.loaded + 1, loading: false }));
      setState((s) => ({ ...s, loading: true }));
      if (server.hold) server.release = arrive;
      else queueMicrotask(arrive);
    };
    return { results: first ? [] : results, status, loadMore };
  },
}));

function entries(count: number, from = 1, type: PublicEntry["type"] = "event") {
  return Array.from({ length: count }, (_, index) =>
    entry({
      slug: `e${from + index}`,
      title: `Entry ${from + index}`,
      type,
    }),
  );
}

function open(path = "/", { offline = false } = {}) {
  vi.stubEnv("VITE_CONVEX_URL", offline ? "" : "https://example.convex.cloud");
  const router = createMemoryRouter(buildRoutes([], offline), {
    initialEntries: [path],
  });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  return router;
}

const titles = () =>
  within(screen.queryByRole("list", { name: "Okazje" }) ?? document.body)
    .queryAllByRole("heading", { level: 3 })
    .map((h) => h.textContent);
const moreButton = () => screen.queryByRole("button", { name: "Pokaż więcej" });
const filter = () => screen.getByRole("navigation", { name: "Typ okazji" });
const current = () =>
  within(filter())
    .getAllByRole("link")
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.textContent);
const h1 = () =>
  screen.getByRole("heading", { level: 1, name: "Kwadratowy Kompas" });
const settle = () => act(async () => {});
/** Stands for a change that arrives by itself over the live connection. */
const live = async (change: () => void) => {
  change();
  act(() => server.refresh());
  await settle();
};
const expectFocusAround = (element: HTMLElement) => {
  expect(document.activeElement).not.toBe(document.body);
  expect(document.activeElement).toContainElement(element);
};

describe("home page", () => {
  beforeEach(() => {
    server.pages = [[]];
    server.failing = false;
    server.hold = false;
    server.release = undefined;
    server.featured = [[]];
    server.featuredFailing = false;
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("says it needs the server when offline, without a Convex hook", () => {
    open("/", { offline: true });
    expect(h1()).toBeInTheDocument();
    expect(
      screen.getByText("Ta strona potrzebuje połączenia z serwerem.")
        .parentElement,
    ).toHaveClass("bg-card");
    expect(server.hook).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("navigation", { name: "Typ okazji" }),
    ).not.toBeInTheDocument();
  });

  it("asks for opportunities, site-only ones included", async () => {
    server.pages = [entries(2)];
    open();
    await settle();
    expect(server.args).toHaveBeenCalledWith(
      "entries/queries:list",
      { type: undefined, excludeNews: true, includeSiteOnly: true },
      { initialNumItems: 20 },
    );
    expect(titles()).toEqual(["Entry 1", "Entry 2"]);
    expect(screen.getByRole("link", { name: "Entry 1" })).toHaveAttribute(
      "href",
      "/w/e1",
    );
    expect(moreButton()).not.toBeInTheDocument();
  });

  it("shows a loading text before the first page", () => {
    server.hold = true;
    open();
    expect(h1()).toBeInTheDocument();
    expect(screen.getByText("Wczytuję…")).toBeInTheDocument();
    expect(screen.queryByText(/Nie ma teraz/)).not.toBeInTheDocument();
  });

  it("keeps loading over empty pages and says nothing before the end", async () => {
    server.hold = true;
    server.pages = [[], [], [], [], entries(1)];
    open();
    act(() => server.release?.());
    for (let page = 0; page < 4; page += 1) {
      expect(screen.getByText("Wczytuję…")).toBeInTheDocument();
      expect(screen.queryByText(/Nie ma teraz/)).not.toBeInTheDocument();
      act(() => server.release?.());
    }
    await settle();
    expect(titles()).toEqual(["Entry 1"]);
    expect(screen.queryByText("Wczytuję…")).not.toBeInTheDocument();
  });

  it("says the list is empty only once it ended", async () => {
    server.pages = [[], [], []];
    open();
    await settle();
    expect(
      screen.getByText("Nie ma teraz otwartych okazji. Zajrzyj wkrótce."),
    ).toBeInTheDocument();
    expect(server.loadMore).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByRole("button", { name: "Pokaż wszystkie" }),
    ).not.toBeInTheDocument();
  });

  it("fills a short page up to 20 and does not load the whole list", async () => {
    server.pages = [
      entries(3),
      [],
      entries(17, 4),
      entries(20, 21),
      entries(20, 41),
    ];
    open();
    await settle();
    expect(titles()).toHaveLength(20);
    expect(server.loadMore).toHaveBeenCalledTimes(2);
    expect(moreButton()).toHaveAttribute("aria-disabled", "false");
  });

  it("loads 20 more on request, keeps the focus and announces the number", async () => {
    server.pages = [entries(20), [], entries(8, 21), entries(12, 29), []];
    open();
    await settle();
    expect(server.loadMore).not.toHaveBeenCalled();
    await userEvent.click(moreButton()!);
    await settle();
    expect(titles()).toHaveLength(40);
    expect(server.loadMore).toHaveBeenCalledTimes(3);
    expect(moreButton()).toHaveFocus();
    expect(
      screen.getByText("Wczytano kolejne okazje: 20."),
    ).toBeInTheDocument();
  });

  it("marks the button busy and ignores a second press while loading", async () => {
    server.hold = true;
    server.pages = [entries(20), entries(20, 21), entries(1, 41)];
    open();
    act(() => server.release?.());
    await userEvent.click(moreButton()!);
    expect(moreButton()).toHaveAttribute("aria-busy", "true");
    expect(moreButton()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(moreButton()!);
    expect(server.loadMore).toHaveBeenCalledTimes(1);
  });

  it("focuses the first new entry when the button is gone", async () => {
    server.pages = [entries(20), entries(2, 21)];
    open();
    await settle();
    await userEvent.click(moreButton()!);
    await settle();
    expect(moreButton()).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Entry 21" })).toHaveFocus();
    expect(screen.getByText("Wczytano kolejne okazje: 2.")).toBeInTheDocument();
  });

  it("does not move the focus when the reader has moved on", async () => {
    server.hold = true;
    server.pages = [entries(20), entries(2, 21)];
    open();
    act(() => server.release?.());
    await userEvent.click(moreButton()!);
    const link = screen.getByRole("link", { name: "Kod źródłowy" });
    act(() => link.focus());
    act(() => server.release?.());
    await settle();
    expect(moreButton()).not.toBeInTheDocument();
    expect(link).toHaveFocus();
  });

  it("says so when the last request brought nothing", async () => {
    server.pages = [entries(20), []];
    open();
    await settle();
    await userEvent.click(moreButton()!);
    await settle();
    expect(screen.getByText("Nie ma więcej okazji.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Entry 20" })).toHaveFocus();
  });

  it("announces through a region that is there while loading", async () => {
    server.hold = true;
    server.pages = [entries(20), entries(20, 21), entries(1, 41)];
    open();
    const region = screen.getByText("Wczytuję…").closest('[role="status"]');
    expect(region).not.toBeNull();
    act(() => server.release?.());
    await userEvent.click(moreButton()!);
    act(() => server.release?.());
    await settle();
    expect(region).toHaveTextContent("Wczytano kolejne okazje: 20.");
  });

  it("ignores a press while a request has only part of its entries", async () => {
    server.hold = true;
    server.pages = [
      entries(20),
      entries(5, 21),
      entries(15, 26),
      entries(5, 41),
      entries(1, 46),
    ];
    open();
    act(() => server.release?.());
    await userEvent.click(moreButton()!);
    act(() => server.release?.());
    expect(titles()).toHaveLength(25);
    await userEvent.click(moreButton()!);
    act(() => server.release?.());
    await settle();
    expect(titles()).toHaveLength(40);
    expect(server.loadMore).toHaveBeenCalledTimes(2);
    expect(
      screen.getByText("Wczytano kolejne okazje: 20."),
    ).toBeInTheDocument();
  });

  it("loads and announces nothing when an entry is removed later", async () => {
    server.pages = [entries(20), entries(20, 21), entries(20, 41)];
    open();
    await settle();
    await userEvent.click(moreButton()!);
    await settle();
    server.loadMore.mockClear();
    await live(() => {
      server.pages = [entries(19, 2), ...server.pages.slice(1)];
    });
    expect(titles()).toHaveLength(39);
    expect(server.loadMore).not.toHaveBeenCalled();
    expect(
      screen.getByText("Wczytano kolejne okazje: 20."),
    ).toBeInTheDocument();
  });

  it("does not top up a short first load after a removal", async () => {
    server.pages = [entries(20), entries(20, 21)];
    open();
    await settle();
    await live(() => {
      server.pages = [entries(19, 2), entries(20, 21)];
    });
    expect(server.loadMore).not.toHaveBeenCalled();
  });

  it("refills, without an announcement, when nothing is left to show", async () => {
    server.pages = [entries(20), entries(20, 21), entries(20, 41), []];
    open();
    await settle();
    await userEvent.click(moreButton()!);
    await settle();
    server.loadMore.mockClear();
    await live(() => {
      server.pages = [[], [], entries(20, 41), []];
    });
    expect(server.loadMore).toHaveBeenCalledTimes(1);
    expect(titles()).toHaveLength(20);
    expect(screen.queryByText(/Wczytano/)).not.toBeInTheDocument();
  });

  it("does not take the focus when the list ends long after a press", async () => {
    server.pages = [entries(20), entries(20, 21), entries(1, 41)];
    open();
    await settle();
    await userEvent.click(moreButton()!);
    await settle();
    act(() => moreButton()!.blur());
    await live(() => {
      server.pages = server.pages.slice(0, 2);
    });
    expect(moreButton()).not.toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });

  it("keeps the focus in the list when a query fails under it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server.pages = [entries(1)];
    open();
    await settle();
    act(() => screen.getByRole("link", { name: "Entry 1" }).focus());
    await live(() => {
      server.failing = true;
    });
    expectFocusAround(screen.getByRole("alert"));
  });

  it("leaves the focus elsewhere when a query fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server.pages = [entries(1)];
    open();
    await settle();
    const link = screen.getByRole("link", { name: "Kod źródłowy" });
    act(() => link.focus());
    await live(() => {
      server.failing = true;
    });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(link).toHaveFocus();
  });

  it.each([true, false])(
    "keeps the focus in the list after a retry (fails again: %s)",
    async (failing) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      server.failing = true;
      server.pages = [entries(1)];
      open();
      server.failing = failing;
      await userEvent.click(
        screen.getByRole("button", { name: "Wczytaj ponownie" }),
      );
      await settle();
      expectFocusAround(
        failing
          ? screen.getByRole("alert")
          : screen.getByRole("link", { name: "Entry 1" }),
      );
    },
  );

  it("follows the type in the address, Back and Forward included", async () => {
    server.pages = [[...entries(1), ...entries(1, 2, "konkurs")]];
    const router = open("/?typ=konkurs");
    await settle();
    expect(titles()).toEqual(["Entry 2"]);
    expect(current()).toEqual(["Konkurs"]);

    await userEvent.click(
      within(filter()).getByRole("link", { name: "Wydarzenie" }),
    );
    expect(router.state.location.search).toBe("?typ=event");
    expect(titles()).toEqual(["Entry 1"]);
    expect(
      within(filter()).getByRole("link", { name: "Wydarzenie" }),
    ).toHaveFocus();

    await act(() => router.navigate(-1));
    expect(titles()).toEqual(["Entry 2"]);
    expect(current()).toEqual(["Konkurs"]);
    await act(() => router.navigate(1));
    expect(titles()).toEqual(["Entry 1"]);
    expect(current()).toEqual(["Wydarzenie"]);
  });

  it.each([
    ["/?typ=nothing", undefined],
    ["/?typ=news", undefined],
    ["/?typ=", undefined],
    ["/?typ=konkurs&typ=event", "konkurs"],
  ])("reads the type of %s", async (path, type) => {
    open(path);
    await settle();
    expect(server.args).toHaveBeenLastCalledWith(
      "entries/queries:list",
      expect.objectContaining({ type }),
      expect.anything(),
    );
    expect(current()).toEqual([type ? "Konkurs" : "Wszystkie"]);
  });

  it("offers no news filter", () => {
    open();
    expect(
      within(filter())
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual([
      "Wszystkie",
      "Dofinansowanie",
      "Konkurs",
      "Hackathon",
      "Szkolenie",
      "Wydarzenie",
      "Ogłoszenie",
    ]);
  });

  it("offers all types when a type has nothing", async () => {
    server.pages = [entries(1)];
    const router = open("/?typ=konkurs");
    await settle();
    expect(screen.getByText("Brak okazji tego typu.")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Pokaż wszystkie" }),
    );
    expect(router.state.location.search).toBe("");
    expect(titles()).toEqual(["Entry 1"]);
    expect(
      within(filter()).getByRole("link", { name: "Wszystkie" }),
    ).toHaveFocus();
  });

  it("forgets the extra pages when the type changes", async () => {
    server.pages = [entries(20), entries(20, 21), entries(20, 41)];
    open();
    await settle();
    await userEvent.click(moreButton()!);
    await settle();
    server.loadMore.mockClear();
    await userEvent.click(
      within(filter()).getByRole("link", { name: "Wydarzenie" }),
    );
    await settle();
    expect(titles()).toHaveLength(20);
    expect(server.loadMore).not.toHaveBeenCalled();
    expect(screen.queryByText(/Wczytano/)).not.toBeInTheDocument();
  });

  it("keeps the heading, menu and footer when the query fails, and retries", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server.failing = true;
    open();
    expect(h1()).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Coś poszło nie tak. Spróbuj ponownie.",
    );
    expect(screen.queryByText("internal detail")).not.toBeInTheDocument();
    expect(screen.getByRole("alert").firstElementChild).toHaveClass("bg-card");
    expect(screen.getByRole("link", { name: "Start" })).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Kod źródłowy" }),
    ).toBeInTheDocument();

    server.failing = false;
    server.pages = [entries(1)];
    await userEvent.click(
      screen.getByRole("button", { name: "Wczytaj ponownie" }),
    );
    await settle();
    expect(titles()).toEqual(["Entry 1"]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("tries again after a failure when the type changes", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server.failing = true;
    open();
    server.failing = false;
    server.pages = [entries(1)];
    await userEvent.click(
      within(filter()).getByRole("link", { name: "Wydarzenie" }),
    );
    await settle();
    expect(titles()).toEqual(["Entry 1"]);
  });

  it("relabels an entry that ends while the page is open", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2027, 2, 1, 12, 0));
    server.pages = [
      [
        entry({
          type: "event",
          startsAt: Date.UTC(2027, 2, 1, 11, 0),
          endsAt: Date.UTC(2027, 2, 1, 12, 0, 10),
        }),
      ],
    ];
    open();
    expect(screen.getByText("Trwa")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.getByText("Zakończone")).toBeInTheDocument();
  });

  it("shows entry text as plain text", async () => {
    server.pages = [
      [
        entry({
          title: "<img src=x onerror=alert(1)>",
          summary: "<b>bold</b>",
          organizer: "A".repeat(200),
        }),
      ],
    ];
    open();
    await settle();
    expect(titles()).toEqual(["<img src=x onerror=alert(1)>"]);
    expect(screen.getByText("<b>bold</b>")).toBeInTheDocument();
    expect(document.querySelector("img, b")).toBeNull();
    expect(screen.getByText(/A{200}/).closest("li")).toHaveClass(
      "wrap-break-word",
    );
  });

  const placeholders = () =>
    document.querySelector('main [aria-hidden="true"] > div');

  it("draws still rows only until the first entries arrive", async () => {
    server.hold = true;
    server.pages = [entries(20), entries(1, 21)];
    open();
    expect(placeholders()).not.toBeNull();
    act(() => server.release?.());
    expect(placeholders()).toBeNull();
    await userEvent.click(moreButton()!);
    expect(screen.getByText("Wczytuję…")).toBeInTheDocument();
    expect(placeholders()).toBeNull();
  });

  it("puts the empty text on a card, in the same live region", async () => {
    server.hold = true;
    server.pages = [[]];
    open("/?typ=konkurs");
    const region = screen.getByText("Wczytuję…").closest('[role="status"]');
    act(() => server.release?.());
    await settle();
    expect(region).toHaveTextContent("Brak okazji tego typu.");
    expect(region?.parentElement).toHaveClass("bg-card");
    expect(region?.parentElement).toContainElement(
      screen.getByRole("button", { name: "Pokaż wszystkie" }),
    );
    expect(placeholders()).toBeNull();
  });

  describe("featured section", () => {
    const section = () => screen.queryByRole("region", { name: "Wyróżnione" });
    const featured = () =>
      within(screen.getByRole("list", { name: "Wyróżnione okazje" }))
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent);
    const sectionHeadings = () =>
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);

    it("asks for featured opportunities, without news", async () => {
      open();
      await settle();
      expect(server.featuredArgs).toHaveBeenLastCalledWith(
        {
          featured: true,
          type: undefined,
          excludeNews: true,
          includeSiteOnly: true,
        },
        { initialNumItems: 20 },
      );
    });

    it("is not there, heading included, when nothing is featured", async () => {
      server.pages = [entries(1)];
      server.featured = [[], []];
      open();
      await settle();
      expect(section()).not.toBeInTheDocument();
      expect(sectionHeadings()).toEqual(["Wszystkie okazje"]);
    });

    const cards = () =>
      [...screen.getByRole("list", { name: "Wyróżnione okazje" }).children].map(
        (card) => card.classList.contains("col-span-full"),
      );

    it.each([
      [1, [true]],
      [2, [true, true]],
      [3, [true, false, false]],
      [5, [true, false, false]],
    ])("lays out %i featured entries", async (count, wide) => {
      server.featured = [entries(count)];
      open();
      await settle();
      expect(featured()).toEqual(
        entries(Math.min(count, 3)).map((item) => item.title),
      );
      expect(cards()).toEqual(wide);
      expect(screen.getByRole("heading", { name: "Wyróżnione" })).toHaveClass(
        "sr-only",
      );
    });

    it("reads on over short pages and shows at most 3", async () => {
      server.featured = [[], entries(2), [], entries(2, 3), entries(1, 5)];
      open();
      await settle();
      expect(featured()).toEqual(["Entry 1", "Entry 2", "Entry 3"]);
      expect(sectionHeadings()).toEqual(["Wyróżnione", "Wszystkie okazje"]);
    });

    it("stops at the end with fewer than 3", async () => {
      server.featured = [entries(1), []];
      open();
      await settle();
      expect(featured()).toEqual(["Entry 1"]);
    });

    it("does not read on once it has 3", async () => {
      server.featured = [entries(3), entries(1, 4)];
      open();
      await settle();
      expect(server.featuredLoadMore).not.toHaveBeenCalled();
    });

    it("keeps the entry in the list too", async () => {
      server.pages = [entries(2)];
      server.featured = [entries(1)];
      open();
      await settle();
      expect(featured()).toEqual(["Entry 1"]);
      expect(titles()).toEqual(["Entry 1", "Entry 2"]);
    });

    it("leaves the list when only its query fails, and tries again", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      server.pages = [entries(1)];
      server.featured = [entries(1)];
      server.featuredFailing = true;
      open();
      await settle();
      expect(titles()).toEqual(["Entry 1"]);
      expect(section()).not.toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();

      server.featuredFailing = false;
      await userEvent.click(
        within(filter()).getByRole("link", { name: "Wydarzenie" }),
      );
      await settle();
      expect(featured()).toEqual(["Entry 1"]);
    });

    it("follows the chosen type", async () => {
      server.featured = [entries(1, 1, "konkurs")];
      open("/?typ=event");
      await settle();
      expect(server.featuredArgs).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: "event" }),
        expect.anything(),
      );
      expect(section()).not.toBeInTheDocument();
      await userEvent.click(
        within(filter()).getByRole("link", { name: "Konkurs" }),
      );
      await settle();
      expect(featured()).toEqual(["Entry 1"]);
    });
  });
});
