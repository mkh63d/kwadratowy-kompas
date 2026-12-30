import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName, type FunctionReference } from "convex/server";
import { StrictMode, useState } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicEntry } from "../../../convex/lib/publicEntry";
import { buildRoutes } from "../../app/router";
import { entry } from "./testEntry";

type SearchArgs = { query: string; type?: string };

const server = vi.hoisted(() => ({
  /** Answers by query text; a missing one has not arrived yet. */
  answers: new Map<string, unknown[]>(),
  failing: false,
  refresh: () => {},
  search: vi.fn(),
  asked: vi.fn(),
}));

vi.mock("convex/react", () => ({
  useQueries: () => ({ ping: { ok: true } }),
  useConvexConnectionState: () => ({ isWebSocketConnected: true }),
  usePaginatedQuery: (
    _: unknown,
    args: { featured?: boolean },
  ): { results: PublicEntry[]; status: string; loadMore: () => void } => ({
    results: [
      entry(
        args.featured
          ? { slug: "f", title: "Featured one" }
          : { slug: "l", title: "Listed one" },
      ),
    ],
    status: "Exhausted",
    loadMore: () => {},
  }),
  useQuery: (query: FunctionReference<"query">, args: SearchArgs | "skip") => {
    const [, setTick] = useState(0);
    server.refresh = () => setTick((n) => n + 1);
    if (args === "skip") return undefined;
    server.search(getFunctionName(query), args);
    server.asked(args.query);
    if (server.failing) throw new Error("internal detail");
    return (
      server.answers.get(args.query) as PublicEntry[] | undefined
    )?.filter((item) => !args.type || item.type === args.type);
  },
}));

function found(...titles: string[]) {
  return titles.map((title) => entry({ slug: title, title, type: "konkurs" }));
}

async function open(path = "/") {
  vi.stubEnv("VITE_CONVEX_URL", "https://example.convex.cloud");
  const router = createMemoryRouter(buildRoutes([], false), {
    initialEntries: ["/before", path],
    initialIndex: 1,
  });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  await wait(0);
  return router;
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const setup = () =>
  userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
const field = () => screen.getByRole("searchbox", { name: "Szukaj" });
const titles = () =>
  screen.queryAllByRole("heading", { level: 3 }).map((h) => h.textContent);
const sections = () =>
  screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
const status = () =>
  within(screen.getByRole("region", { name: "Wyniki wyszukiwania" })).getByRole(
    "status",
  );
const typeLink = (name: string) =>
  within(screen.getByRole("navigation", { name: "Typ okazji" })).getByRole(
    "link",
    { name },
  );
const type = async (text: string) => {
  await setup().type(field(), text);
  await wait(300);
};

describe("search on the home page", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    // Testing Library only advances fake timers that it takes for Jest's.
    vi.stubGlobal("jest", {
      advanceTimersByTime: vi.advanceTimersByTime.bind(vi),
    });
    server.answers = new Map([["kod", found("Kod A", "Kod B")]]);
    server.failing = false;
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("asks only 300 ms after the last key", async () => {
    const router = await open();
    await setup().type(field(), "ko");
    await wait(299);
    await setup().type(field(), "d");
    await wait(299);
    expect(server.search).not.toHaveBeenCalled();
    expect(router.state.location.search).toBe("");
    await wait(1);
    expect(server.search).toHaveBeenLastCalledWith("entries/queries:search", {
      query: "kod",
      type: undefined,
      limit: 20,
      includeSiteOnly: true,
    });
    expect(router.state.location.search).toBe("?q=kod");
    expect(titles()).toEqual(["Kod A", "Kod B"]);
    expect(field()).toHaveFocus();
  });

  it("shows results instead of the list and the featured section", async () => {
    await open();
    expect(sections()).toEqual(["Wyróżnione", "Wszystkie okazje"]);
    await setup().type(field(), "k");
    expect(sections()).toEqual(["Wyniki wyszukiwania"]);
    expect(status()).toHaveTextContent("Wczytuję…");
    await setup().type(field(), "od");
    await wait(300);
    expect(sections()).toEqual(["Wyniki wyszukiwania"]);
    expect(
      screen.getByRole("list", { name: "Wyniki wyszukiwania" }),
    ).toBeInTheDocument();
    await setup().clear(field());
    await wait(0);
    expect(sections()).toEqual(["Wyróżnione", "Wszystkie okazje"]);
  });

  it("takes blank text for no search", async () => {
    const router = await open();
    await type("   ");
    expect(sections()).toEqual(["Wyróżnione", "Wszystkie okazje"]);
    expect(router.state.location.search).toBe("");
    expect(server.search).not.toHaveBeenCalled();
    expect(field()).toHaveValue("   ");
  });

  it("never shows old results as results of the new text", async () => {
    await open();
    await type("kod");
    expect(status()).toHaveTextContent("Znalezione wyniki: 2.");
    await setup().type(field(), "y");
    expect(titles()).toEqual([]);
    expect(status()).toHaveTextContent(/^Wczytuję…$/);
    await wait(300);
    // Asked, not answered yet.
    expect(titles()).toEqual([]);
    expect(status()).toHaveTextContent(/^Wczytuję…$/);
    server.answers.set("kody", found("Kody C"));
    act(() => server.refresh());
    expect(titles()).toEqual(["Kody C"]);
    expect(status()).toHaveTextContent("Znalezione wyniki: 1.");
  });

  it("draws still rows while searching, then the empty text on a card", async () => {
    await open();
    await type("żółć");
    const still = () =>
      document.querySelector('main [aria-hidden="true"] > div');
    expect(still()).not.toBeNull();
    server.answers.set("żółć", []);
    act(() => server.refresh());
    expect(still()).toBeNull();
    expect(screen.getByText(/Nic nie znaleźliśmy/).parentElement).toHaveClass(
      "bg-card",
    );
  });

  it("says so when nothing matches, only once the answer is there", async () => {
    await open();
    await type("żółć");
    expect(screen.queryByText(/Nic nie znaleźliśmy/)).not.toBeInTheDocument();
    server.answers.set("żółć", []);
    act(() => server.refresh());
    expect(status()).toHaveTextContent(
      "Nic nie znaleźliśmy dla „żółć”. Spróbuj krótszego hasła.",
    );
    await setup().type(field(), "x");
    expect(screen.queryByText(/Nic nie znaleźliśmy/)).not.toBeInTheDocument();
  });

  it("does not announce the count again when the results change", async () => {
    await open();
    await type("kod");
    server.answers.set("kod", found("Kod A", "Kod B", "Kod C"));
    act(() => server.refresh());
    expect(titles()).toHaveLength(3);
    expect(status()).toHaveTextContent("Znalezione wyniki: 2.");
  });

  it("narrows by the chosen type and keeps the text", async () => {
    const router = await open();
    await type("kod");
    await setup().click(typeLink("Hackathon"));
    await wait(0);
    expect(router.state.location.search).toBe("?q=kod&typ=hackathon");
    expect(server.search).toHaveBeenLastCalledWith(
      "entries/queries:search",
      expect.objectContaining({ query: "kod", type: "hackathon" }),
    );
    expect(field()).toHaveValue("kod");
    expect(status()).toHaveTextContent("Nic nie znaleźliśmy");
    await setup().click(typeLink("Wszystkie"));
    await wait(0);
    expect(router.state.location.search).toBe("?q=kod");
    expect(titles()).toEqual(["Kod A", "Kod B"]);
  });

  it("opens the same view from the address", async () => {
    await open("/?q=kod&typ=konkurs");
    expect(field()).toHaveValue("kod");
    expect(typeLink("Konkurs")).toHaveAttribute("aria-current", "page");
    expect(titles()).toEqual(["Kod A", "Kod B"]);
    expect(screen.queryByText("Wczytuję…")).not.toBeInTheDocument();
  });

  it("adds one history entry for a search, however long it is typed", async () => {
    const router = await open();
    await type("ko");
    await type("d");
    await type("y");
    expect(router.state.location.search).toBe("?q=kody");
    await act(() => router.navigate(-1));
    expect(router.state.location.search).toBe("");
    expect(field()).toHaveValue("");
    expect(sections()).toEqual(["Wyróżnione", "Wszystkie okazje"]);
    await act(() => router.navigate(1));
    expect(router.state.location.search).toBe("?q=kody");
    expect(field()).toHaveValue("kody");
  });

  it("leaves no empty step behind when a search is cleared", async () => {
    const router = await open();
    await type("kod");
    await setup().click(screen.getByRole("button", { name: "Wyczyść" }));
    await wait(0);
    expect(router.state.location.search).toBe("");
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe("/before");
  });

  it("keeps a search opened from a link on its own entry", async () => {
    const router = await open("/?q=kod");
    await setup().clear(field());
    await wait(0);
    expect(router.state.location.pathname).toBe("/");
    expect(router.state.location.search).toBe("");
  });

  it("forgets text not yet searched when Back changes the search", async () => {
    const router = await open();
    await type("kod");
    await setup().type(field(), "zz");
    await act(() => router.navigate(-1));
    await wait(1000);
    expect(field()).toHaveValue("");
    expect(router.state.location.search).toBe("");
  });

  it.each(["button", "Escape"])("is cleared by %s", async (way) => {
    const router = await open();
    await type("kod");
    if (way === "button") {
      await setup().tab();
      expect(screen.getByRole("button", { name: "Wyczyść" })).toHaveFocus();
      await setup().keyboard("{Enter}");
    } else {
      await setup().keyboard("{Escape}");
    }
    await wait(0);
    expect(field()).toHaveValue("");
    expect(field()).toHaveFocus();
    expect(router.state.location.search).toBe("");
    expect(
      screen.queryByRole("button", { name: "Wyczyść" }),
    ).not.toBeInTheDocument();
  });

  it("leaves a composition alone and searches the composed text", async () => {
    await open();
    fireEvent.compositionStart(field());
    fireEvent.change(field(), { target: { value: "ko" } });
    fireEvent.keyDown(field(), { key: "Escape", isComposing: true });
    expect(field()).toHaveValue("ko");
    await wait(300);
    // Some keyboards compose a whole word, so a pause must search it.
    expect(server.asked).toHaveBeenLastCalledWith("ko");
    fireEvent.change(field(), { target: { value: "kód" } });
    fireEvent.compositionEnd(field());
    await wait(300);
    expect(field()).toHaveValue("kód");
    expect(server.asked).toHaveBeenLastCalledWith("kód");
  });

  it("stays on the page when Enter is pressed", async () => {
    const router = await open();
    await type("kod{Enter}");
    expect(router.state.location.search).toBe("?q=kod");
  });

  it("keeps the field after a failed search and tries the next text", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await open();
    server.failing = true;
    await type("zle");
    expect(screen.getByRole("alert")).toHaveTextContent("Coś poszło nie tak.");
    expect(screen.queryByText("internal detail")).not.toBeInTheDocument();
    expect(field()).toHaveFocus();
    server.failing = false;
    await setup().clear(field());
    await type("kod");
    expect(titles()).toEqual(["Kod A", "Kod B"]);
  });

  it("keeps Back working after the current type was pressed again", async () => {
    const router = await open();
    await type("kod");
    await setup().click(typeLink("Wszystkie"));
    await setup().click(screen.getByRole("button", { name: "Wyczyść" }));
    await wait(0);
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe("/before");
  });

  it("stays on the new type when a search is cleared there", async () => {
    const router = await open();
    await type("kod");
    await setup().click(typeLink("Konkurs"));
    await setup().clear(field());
    await wait(0);
    expect(router.state.location.search).toBe("?typ=konkurs");
  });

  it("keeps the chosen type when a search starts", async () => {
    const router = await open("/?typ=konkurs");
    await type("kod");
    expect(router.state.location.search).toBe("?typ=konkurs&q=kod");
  });

  it("steps back over a search typed with two pauses", async () => {
    const router = await open();
    await type("ko");
    await type("d");
    await setup().clear(field());
    await wait(0);
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe("/before");
  });

  it("keeps a space at the end through a pause", async () => {
    const router = await open();
    await type("kod ");
    expect(field()).toHaveValue("kod ");
    expect(router.state.location.search).toBe("?q=kod");
  });

  it("announces the count of the new type", async () => {
    server.answers.set("kod", [
      ...found("Kod A", "Kod B"),
      entry({ slug: "h", title: "Kod H", type: "hackathon" }),
    ]);
    await open();
    await type("kod");
    expect(status()).toHaveTextContent("Znalezione wyniki: 3.");
    await setup().click(typeLink("Hackathon"));
    await wait(0);
    expect(status()).toHaveTextContent("Znalezione wyniki: 1.");
  });

  it("takes the older text when Back returns to another search", async () => {
    const router = await open();
    await type("kod");
    await setup().click(typeLink("Konkurs"));
    await setup().click(typeLink("Hackathon"));
    await type("y");
    await act(() => router.navigate(-1));
    await wait(1000);
    expect(field()).toHaveValue("kod");
    expect(router.state.location.search).toBe("?q=kod&typ=konkurs");
  });

  it("does not submit the form", async () => {
    await open();
    expect(fireEvent.submit(screen.getByRole("search"))).toBe(false);
  });

  it("drops a pending search when Start is pressed", async () => {
    const router = await open();
    await setup().type(field(), "kod");
    await setup().click(screen.getByRole("link", { name: "Start" }));
    await wait(1000);
    expect(field()).toHaveValue("");
    expect(router.state.location.search).toBe("");
    expect(server.search).not.toHaveBeenCalled();
  });

  it.each(["Konkurs", "Wszystkie"])(
    "keeps a pending search when the type %s is pressed",
    async (name) => {
      const router = await open();
      await setup().type(field(), "kod");
      await setup().click(typeLink(name));
      await wait(300);
      expect(field()).toHaveValue("kod");
      expect(router.state.location.search).toContain("q=kod");
    },
  );
});
