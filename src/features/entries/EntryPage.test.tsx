import { act, render, screen } from "@testing-library/react";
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
  entries: new Map<string, unknown>(),
  loading: false,
  failing: false,
  refresh: () => {},
  query: vi.fn(),
}));

vi.mock("convex/react", () => ({
  useQueries: () => ({ ping: { ok: true } }),
  useConvexConnectionState: () => ({ isWebSocketConnected: true }),
  usePaginatedQuery: () => ({
    results: [],
    status: "Exhausted",
    loadMore: () => {},
  }),
  useQuery: (query: FunctionReference<"query">, args: { slug: string }) => {
    server.query(getFunctionName(query), args);
    const [, setTick] = useState(0);
    server.refresh = () => setTick((tick) => tick + 1);
    if (server.failing) throw new Error("internal detail");
    if (server.loading) return undefined;
    return (server.entries.get(args.slug) as PublicEntry | undefined) ?? null;
  },
}));

function open(path = "/w/example", { offline = false } = {}) {
  vi.stubEnv("VITE_CONVEX_URL", offline ? "" : "https://example.convex.cloud");
  const features = collectFeatures({ "entries/feature": { default: feature } });
  const router = createMemoryRouter(buildRoutes(features, offline), {
    initialEntries: [path],
  });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  return router;
}

const serve = (fields: Partial<PublicEntry>) => {
  server.entries = new Map([["example", entry(fields)]]);
};
/** Stands for a change that arrives by itself over the live connection. */
const live = (change: () => void) => {
  change();
  act(() => server.refresh());
};
const status = () =>
  screen
    .getByRole("heading", { level: 1 })
    .closest("section")!
    .querySelector('[role="status"]');
const h1 = () => screen.getByRole("heading", { level: 1 });
const UNAVAILABLE = "Ten wpis jest niedostępny.";
const ORGANIZER_LINK = /Przejdź do strony organizatora/;
const terms = () =>
  [...document.querySelectorAll("dl > div")].map(
    (row) =>
      `${row.querySelector("dt")?.textContent}: ${row.querySelector("dd")?.textContent}`,
  );

describe("entry page", () => {
  beforeEach(() => {
    server.entries = new Map();
    server.loading = false;
    server.failing = false;
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("shows everything about an entry", () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2027, 0, 10));
    serve({
      type: "hackathon",
      title: "Example hackathon",
      summary: "Short text",
      body: "Line one\nLine two",
      organizer: "Example organiser",
      location: "Example hall",
      url: "https://example.org/event",
      amountText: "Example prize",
      featured: true,
      sponsored: true,
      startsAt: Date.UTC(2027, 2, 1, 9),
      endsAt: Date.UTC(2027, 2, 1, 15),
      deadline: Date.UTC(2027, 1, 1, 22, 59),
      publishedAt: Date.UTC(2027, 0, 2, 12),
      attributions: [{ name: "Example source", url: "https://example.com/" }],
      promos: [{ sourceName: "Example source", line: "Example promo" }],
    });
    open();

    expect(h1()).toHaveTextContent("Example hackathon");
    expect(document.title).toBe("Example hackathon · Kwadratowy Kompas");
    for (const text of [
      "Hackathon",
      "Short text",
      "Example organiser",
      "1 mar",
      "Wyróżnione",
      "Sponsorowane",
      "Example promo",
    ]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(terms()).toEqual([
      "Kwota: Example prize",
      "Miejsce: Example hall",
      "Początek: 1 marca 2027, 10:00",
      "Koniec: 1 marca 2027, 16:00",
      "Zapisy do: 1 lutego 2027",
      "Opublikowano: 2 stycznia 2027",
    ]);
    expect(screen.getByText("1 lutego 2027")).toHaveAttribute(
      "datetime",
      "2027-02-01",
    );

    const organizer = screen.getByRole("link", { name: ORGANIZER_LINK });
    expect(organizer).toHaveAttribute("href", "https://example.org/event");
    expect(organizer).toHaveAttribute("rel", "noopener noreferrer nofollow");
    expect(organizer).toHaveAccessibleDescription(
      "Link prowadzi poza serwis: example.org",
    );
    const source = screen.getByRole("link", {
      name: /^Example source\s*\(strona zewnętrzna\)$/,
    });
    expect(source).toHaveAttribute("rel", "noopener noreferrer nofollow");
    const promo = screen.getByText("Example promo");
    expect(
      source.compareDocumentPosition(promo) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("names the closing date of a call", () => {
    serve({ deadline: Date.UTC(2027, 1, 1, 22, 59) });
    open();
    expect(terms()).toContain("Zgłoszenia do: 1 lutego 2027");
  });

  it("shows no time for an end at the end of the day", () => {
    serve({ type: "event", endsAt: Date.UTC(2027, 2, 1, 22, 59) });
    open();
    expect(terms()).toContain("Koniec: 1 marca 2027");
  });

  it.each([
    [{ isOnline: true }, "Online"],
    [{ isOnline: true, location: "Hall" }, "Hall (także online)"],
    [{ isOnline: false, location: "Hall" }, "Hall"],
  ])("names the place of %o", (fields, place) => {
    serve(fields);
    open();
    expect(terms()).toContain(`Miejsce: ${place}`);
  });

  it("has no place row without a location or an online flag", () => {
    serve({ isOnline: false });
    open();
    expect(screen.queryByText("Miejsce")).not.toBeInTheDocument();
  });

  it("does not call undated news open-ended", () => {
    serve({ type: "news" });
    open();
    expect(screen.queryByText("Bez terminu")).not.toBeInTheDocument();
    expect(terms()).toEqual([]);
  });

  it("says that an undated call has no closing date", () => {
    serve({ type: "konkurs", amountText: "Example prize" });
    open();
    expect(terms()).toContain("Termin: Bez terminu");
  });

  it("puts each promo line right below its own source", () => {
    serve({
      attributions: [{ name: "First" }, { name: "Second" }, { name: "Third" }],
      promos: [
        { sourceName: "First", line: "Promo one" },
        { sourceName: "Third", line: "Promo three" },
      ],
    });
    open();
    const lines = [
      ...document.querySelectorAll("article section > div:last-child p"),
    ];
    expect(lines.map((line) => line.textContent)).toEqual([
      "Źródło: First",
      "Promo one",
      "Źródło: Second",
      "Źródło: Third",
      "Promo three",
    ]);
  });

  it("shows a promo line once when two sources share a name", () => {
    serve({
      attributions: [{ name: "Same" }, { name: "Same" }],
      promos: [{ sourceName: "Same", line: "Promo" }],
    });
    open();
    expect(screen.getAllByText("Promo")).toHaveLength(1);
  });

  it("asks for the slug, site-only news included", () => {
    serve({ type: "news", siteOnly: true, title: "Site news" });
    open();
    expect(server.query).toHaveBeenLastCalledWith("entries/queries:getBySlug", {
      slug: "example",
      includeSiteOnly: true,
    });
    expect(h1()).toHaveTextContent("Site news");
  });

  it("shows the body as plain text with its line breaks", () => {
    const body =
      "<b>bold</b>\n[link](https://example.org)\nhttps://example.org";
    serve({ body });
    open();
    const paragraph = document.querySelector(".whitespace-pre-wrap");
    expect(paragraph?.textContent).toBe(body);
    expect(paragraph?.children).toHaveLength(0);
    expect(document.querySelector("article a, article b")).toBeNull();
    expect(paragraph?.closest("article")).toHaveClass("wrap-break-word");
  });

  it.each(["http://example.org", "javascript:alert(1)", "not an address"])(
    "does not link to %s",
    (url) => {
      serve({ url, attributions: [{ name: "Example source", url }] });
      open();
      expect(screen.getByText("Źródło: Example source")).toBeInTheDocument();
      expect(document.querySelector("article a")).toBeNull();
      expect(screen.queryByText(/poza serwis/)).not.toBeInTheDocument();
    },
  );

  it.each([
    ["expired", "Ten wpis jest już nieaktualny: termin minął."],
    ["cancelled", "Odwołane przez organizatora."],
    ["manual", "Ten wpis jest w archiwum."],
    [undefined, "Ten wpis jest w archiwum."],
  ] as const)("explains an archived entry (%s)", (archiveReason, text) => {
    serve({ archived: true, archiveReason });
    open();
    expect(screen.getByText(text).closest('[role="status"]')).not.toBeNull();
    expect(h1()).toHaveTextContent("Example title");
  });

  it.each([
    "/w/unknown",
    "/w/Example",
    "/w/%3Cscript%3E",
    "/w/a%2Fb",
    "/w/%E0%A4%A",
    "/w/constructor",
    `/w/${"a".repeat(5000)}`,
  ])("says one thing about any other slug (case %#)", (path) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    serve({});
    open(path);
    expect(h1()).toHaveTextContent("Wpis niedostępny");
    expect(document.title).toBe("Wpis niedostępny · Kwadratowy Kompas");
    expect(screen.getByText(UNAVAILABLE)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Zobacz aktualne okazje" }),
    ).toHaveAttribute("href", "/");
  });

  it("has a heading and a title while loading", () => {
    server.loading = true;
    open();
    expect(h1()).toHaveTextContent("Wpis");
    expect(document.title).toBe("Wpis · Kwadratowy Kompas");
    expect(screen.getByText("Wczytuję…")).toBeInTheDocument();
    expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument();
  });

  it("focuses the heading on navigation and leaves focus alone after", async () => {
    serve({ title: "Example title" });
    const router = open("/");
    await act(() => router.navigate("/w/example"));
    expect(h1()).toHaveFocus();

    server.loading = true;
    await act(() => router.navigate("/w/other"));
    const start = screen.getByRole("link", { name: "Start" });
    act(() => start.focus());
    live(() => {
      server.loading = false;
      server.entries.set("other", entry({ slug: "other", title: "First" }));
    });
    expect(h1()).toHaveTextContent("First");
    expect(start).toHaveFocus();
    live(() => {
      server.entries.set("other", entry({ slug: "other", title: "Second" }));
    });
    expect(h1()).toHaveTextContent("Second");
    expect(start).toHaveFocus();
  });

  it("follows an entry that is withdrawn while open", () => {
    serve({ url: "https://example.org/" });
    open();
    const region = status();
    act(() => screen.getByRole("link", { name: ORGANIZER_LINK }).focus());
    live(() => {
      server.entries = new Map();
    });
    expect(region).toHaveTextContent(UNAVAILABLE);
    expect(h1()).toHaveTextContent("Wpis niedostępny");
    expect(h1()).toHaveFocus();
  });

  it("leaves focus outside the entry alone when it is withdrawn", () => {
    serve({});
    open();
    const start = screen.getByRole("link", { name: "Start" });
    act(() => start.focus());
    live(() => {
      server.entries = new Map();
    });
    expect(start).toHaveFocus();
  });

  it("follows an entry that is archived while open", () => {
    serve({ url: "https://example.org/" });
    open();
    const link = screen.getByRole("link", { name: ORGANIZER_LINK });
    act(() => link.focus());
    live(() => serve({ url: "https://example.org/", archived: true }));
    expect(status()).toHaveTextContent("Ten wpis jest w archiwum.");
    expect(link).toHaveFocus();
  });

  it("relabels an entry that ends while open", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2027, 2, 1, 12));
    serve({
      type: "event",
      startsAt: Date.UTC(2027, 2, 1, 11),
      endsAt: Date.UTC(2027, 2, 1, 12, 0, 10),
    });
    open();
    expect(screen.getByText("Trwa")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.getByText("Zakończone")).toBeInTheDocument();
  });

  it("keeps the heading, menu and footer when the query fails, and retries", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server.failing = true;
    open();
    expect(h1()).toHaveTextContent("Wpis");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Coś poszło nie tak. Spróbuj ponownie.",
    );
    expect(screen.queryByText("internal detail")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start" })).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Kod źródłowy" }),
    ).toBeInTheDocument();

    server.failing = false;
    serve({});
    await userEvent.click(
      screen.getByRole("button", { name: "Wczytaj ponownie" }),
    );
    expect(h1()).toHaveTextContent("Example title");
  });

  it("moves the focus to the heading on retry, and back to the error if it fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server.failing = true;
    open();
    const retry = () =>
      userEvent.click(screen.getByRole("button", { name: "Wczytaj ponownie" }));
    await retry();
    expect(document.activeElement).toContainElement(screen.getByRole("alert"));

    server.failing = false;
    server.loading = true;
    await retry();
    expect(h1()).toHaveFocus();
    live(() => {
      server.failing = true;
    });
    expect(document.activeElement).toContainElement(screen.getByRole("alert"));

    server.failing = false;
    server.loading = false;
    serve({});
    await retry();
    expect(h1()).toHaveFocus();
  });

  it("does not pull back a reader who moved on when the retry fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server.failing = true;
    open();
    server.failing = false;
    server.loading = true;
    await userEvent.click(
      screen.getByRole("button", { name: "Wczytaj ponownie" }),
    );
    const back = screen.getByRole("link", { name: "Okazje" });
    act(() => back.focus());
    live(() => {
      server.failing = true;
    });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(back).toHaveFocus();
  });

  it("leaves focus on the heading when the next entry fails after a retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server.failing = true;
    const router = open();
    server.failing = false;
    serve({});
    await userEvent.click(
      screen.getByRole("button", { name: "Wczytaj ponownie" }),
    );
    server.failing = true;
    await act(() => router.navigate("/w/other"));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(h1()).toHaveFocus();
  });

  it("has a facts card and its column for a link alone", () => {
    serve({ type: "news", url: "https://example.org/" });
    open();
    const link = screen.getByRole("link", { name: ORGANIZER_LINK });
    expect(link).toBeInTheDocument();
    expect(document.querySelector("article")?.className).toContain("grid-cols");
    expect(document.querySelector("dl")).toBeNull();
  });

  it("keeps every other date of news", () => {
    serve({
      type: "news",
      startsAt: Date.UTC(2027, 2, 1, 9),
      endsAt: Date.UTC(2027, 2, 2, 9),
      deadline: Date.UTC(2027, 1, 1, 9),
    });
    open();
    expect(terms().map((row) => row.split(":")[0])).toEqual([
      "Początek",
      "Koniec",
      "Zgłoszenia do",
    ]);
  });

  it("gives the big date its machine form", () => {
    serve({ type: "news", publishedAt: Date.UTC(2027, 0, 2, 12) });
    open();
    expect(document.querySelector("article header time")).toHaveAttribute(
      "datetime",
      "2027-01-02T12:00:00.000Z",
    );
  });

  it("trims the amount and drops a blank one", () => {
    serve({ amountText: "  Example prize \n" });
    open();
    expect(
      [...document.querySelectorAll("dd")].map((value) => value.textContent),
    ).toContain("Example prize");
    live(() => serve({ amountText: "   " }));
    expect(terms().join()).not.toContain("Kwota");
  });

  it("keeps the focus near a query that fails under it", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    serve({ url: "https://example.org/" });
    open();
    act(() => screen.getByRole("link", { name: ORGANIZER_LINK }).focus());
    live(() => {
      server.failing = true;
    });
    expect(h1()).toHaveTextContent("Wpis");
    expect(document.activeElement).toContainElement(screen.getByRole("alert"));
  });

  it("recovers from a failed query on the next entry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server.failing = true;
    const router = open();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    server.failing = false;
    server.entries.set("other", entry({ slug: "other", title: "Next one" }));
    await act(() => router.navigate("/w/other"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(h1()).toHaveTextContent("Next one");
  });

  it.each([
    ["loading", () => (server.loading = true)],
    ["an entry", () => serve({})],
    ["an unknown entry", () => {}],
    ["a failed query", () => (server.failing = true)],
  ])("links back to the list above the cards with %s", (_, arrange) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    arrange();
    open();
    const back = screen.getByRole("link", { name: "Okazje" });
    expect(back).toHaveAttribute("href", "/");
    expect(
      back.compareDocumentPosition(h1()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("links back to the list when offline", () => {
    open("/w/example", { offline: true });
    expect(screen.getByRole("link", { name: "Okazje" })).toHaveAttribute(
      "href",
      "/",
    );
  });

  it("keeps one heading element through every state", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server.loading = true;
    const router = open();
    const heading = h1();
    const still = () => expect(h1()).toBe(heading);

    live(() => {
      server.loading = false;
      serve({ url: "https://example.org/" });
    });
    expect(heading).toHaveTextContent("Example title");
    still();
    live(() => {
      server.failing = true;
    });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    still();
    server.failing = false;
    await userEvent.click(
      screen.getByRole("button", { name: "Wczytaj ponownie" }),
    );
    expect(heading).toHaveTextContent("Example title");
    still();
    live(() => {
      server.entries = new Map();
    });
    expect(heading).toHaveTextContent("Wpis niedostępny");
    still();
    server.entries.set("other", entry({ slug: "other", title: "Next one" }));
    await act(() => router.navigate("/w/other"));
    expect(heading).toHaveTextContent("Next one");
    still();
  });

  it("shows still shapes only while loading", () => {
    server.loading = true;
    open();
    const shapes = () => document.querySelector("article ~ [aria-hidden]");
    // A taller loading page breaks the focus after Back.
    expect(shapes()?.children).toHaveLength(1);
    live(() => {
      server.loading = false;
      serve({});
    });
    expect(shapes()).toBeNull();
  });

  it.each([
    ["an entry", () => serve({})],
    ["an unknown entry", () => (server.entries = new Map())],
    ["a failed query", () => (server.failing = true)],
  ])("keeps room above the heading only until %s arrives", (_, arrive) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server.loading = true;
    open();
    const header = h1().closest("header");
    expect(header).toHaveClass("pt-40");
    live(() => {
      server.loading = false;
      arrive();
    });
    expect(header).not.toHaveClass("pt-40");
  });

  it.each([
    [false, "bg-accent"],
    [true, "bg-raised"],
  ])(
    "gives the organizer link the look of a button (archived: %s)",
    (archived, look) => {
      serve({ url: "https://example.org/", archived });
      open();
      expect(screen.getByRole("link", { name: ORGANIZER_LINK })).toHaveClass(
        look,
        "min-h-12",
      );
    },
  );

  it.each([
    [{ type: "konkurs", amountText: "do 5000 zł" }, "do 5000 zł"],
    [{ type: "event", amountText: "Free" }, "Bez terminu"],
    [{ type: "news", amountText: "Free", publishedAt: 0 }, "1 sty 1970"],
  ] as const)("puts the right text big for %o", (fields, big) => {
    serve(fields);
    open();
    expect(document.querySelector("article header")).toHaveTextContent(big);
    expect(terms()).toContain(`Kwota: ${fields.amountText}`);
  });

  it("names the publication day of news once", () => {
    serve({ type: "news", publishedAt: 0, amountText: "Free" });
    open();
    expect(screen.getAllByText(/1970/)).toHaveLength(1);
    expect(terms()).toEqual(["Kwota: Free"]);
  });

  it("has no facts card when there is nothing to put in it", () => {
    serve({ type: "news" });
    open();
    expect(document.querySelector("dl")).toBeNull();
    expect(document.querySelector("article")?.className).not.toContain(
      "grid-cols",
    );
  });

  it("heads the body text, and has no heading without one", () => {
    serve({ body: "Text" });
    open();
    expect(
      screen.getByRole("heading", { level: 2, name: "Szczegóły" }),
    ).toBeInTheDocument();
    live(() => serve({ attributions: [{ name: "Example source" }] }));
    expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
    expect(screen.getByText("Źródło: Example source")).toBeInTheDocument();
  });

  it("orders the header, the facts and the body", () => {
    serve({ body: "Body text", location: "Hall", summary: "Short text" });
    open();
    const parts = ["Short text", "Hall", "Body text"].map((text) =>
      screen.getByText(text),
    );
    for (const [index, part] of parts.slice(1).entries()) {
      expect(
        parts[index]!.compareDocumentPosition(part) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it("says it needs the server when offline, without a Convex hook", () => {
    open("/w/example", { offline: true });
    expect(h1()).toHaveTextContent("Wpis");
    expect(
      screen.getByText("Ta strona potrzebuje połączenia z serwerem."),
    ).toBeInTheDocument();
    expect(server.query).not.toHaveBeenCalled();
  });
});
