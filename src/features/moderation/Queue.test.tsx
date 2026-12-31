import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PaginationStatus } from "convex/browser";
import { getFunctionName, type FunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import { StrictMode, useSyncExternalStore } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { buildRoutes, collectFeatures } from "../../app/router";
import moderation from "./feature";

type Call = (args: unknown) => Promise<unknown>;
type Page = { results: object[]; status: PaginationStatus };

const mocks = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    role: null as string | null,
    pages: new Map<string, Page>(),
    version: 0,
    listeners,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    connected: true,
    asked: vi.fn<(key: string) => void>(),
    loadMore: vi.fn<(numItems: number) => void>(),
    dismiss: vi.fn<(args: unknown) => Promise<unknown>>(),
    reopen: vi.fn<(args: unknown) => Promise<unknown>>(),
  };
});

vi.mock("convex/react", () => ({
  useConvexAuth: () => ({
    isLoading: false,
    isAuthenticated: mocks.role !== null,
  }),
  useQuery: (query: FunctionReference<"query">) =>
    getFunctionName(query) === "accounts/queries:me"
      ? mocks.role && { role: mocks.role }
      : undefined,
  usePaginatedQuery: (
    _query: unknown,
    args: "skip" | { state?: string; status?: string },
  ) => {
    useSyncExternalStore(mocks.subscribe, () => mocks.version);
    const key = args === "skip" ? "skip" : (args.state ?? args.status!);
    if (args !== "skip") mocks.asked(key);
    const page =
      args === "skip"
        ? { results: [], status: "LoadingFirstPage" as const }
        : (mocks.pages.get(key) ?? { results: [], status: "Exhausted" });
    return { ...page, loadMore: mocks.loadMore };
  },
  useMutation: (mutation: FunctionReference<"mutation">): Call =>
    getFunctionName(mutation) === "moderation/mutations:dismissRawItem"
      ? mocks.dismiss
      : mocks.reopen,
  useQueries: (queries: Record<string, unknown>) =>
    "me" in queries
      ? { me: mocks.role && { role: mocks.role } }
      : { ping: { ok: true } },
  useConvexConnectionState: () => {
    useSyncExternalStore(mocks.subscribe, () => mocks.version);
    return { isWebSocketConnected: mocks.connected };
  },
}));
vi.mock("../../routes/HomePage", () => ({
  HomePage: () => <h1>Home page</h1>,
}));

const raw = (id: string, patch: object = {}) => ({
  _id: id,
  state: "manual",
  sourceName: "example-scraper",
  excerpt: `<img src=x onerror=alert(1)> ${id}`,
  receivedAt: Date.UTC(2026, 11, 1, 12),
  erased: false,
  ...patch,
});

const entry = (id: string, patch: object = {}) => ({
  _id: id,
  slug: id,
  type: "konkurs",
  title: `Wpis ${id}`,
  status: "pending",
  sponsored: false,
  sourceName: "example-scraper",
  updatedAt: Date.UTC(2026, 11, 1, 12),
  ...patch,
});

function set(key: string, results: object[], status: PaginationStatus) {
  act(() => {
    mocks.pages.set(key, { results, status });
    mocks.version += 1;
    mocks.listeners.forEach((listener) => listener());
  });
}

function open(path: string) {
  const features = collectFeatures({
    "../features/moderation/feature.tsx": { default: moderation },
  });
  const router = createMemoryRouter(buildRoutes(features, false), {
    initialEntries: [path],
  });
  const view = render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  return Object.assign(router, { unmount: view.unmount });
}

const openQueue = async (path = "/panel") => {
  const router = open(path);
  await screen.findByRole("navigation", { name: "Sekcje kolejki" });
  return router;
};

const rows = () =>
  within(screen.getByRole("main"))
    .queryAllByRole("listitem")
    .filter((row) => !row.closest("nav"));
const row = (index: number) => within(rows()[index]!);
const dismissIn = (index: number) =>
  row(index).getByRole("button", { name: "Odrzuć pozycję" });
const statusOf = (text: string | RegExp) =>
  screen.getByText(text).closest('[role="status"]');
const current = (name: string) =>
  within(screen.getByRole("navigation", { name }))
    .getAllByRole("link")
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.textContent);
const appError = (code: string) => new ConvexError({ code, message: "hidden" });

// A first import can take longer than `findBy…` waits on a busy machine.
beforeAll(async () => {
  await Promise.all([
    import("./Queue"),
    import("./EntryList"),
    import("./NewEntry"),
    import("./EntryPage"),
  ]);
}, 30_000);

beforeEach(() => {
  vi.stubEnv("VITE_CONVEX_URL", "https://example.convex.cloud");
  mocks.role = "moderator";
  mocks.connected = true;
  mocks.pages.clear();
  mocks.dismiss.mockResolvedValue(null);
  mocks.reopen.mockResolvedValue(null);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("panel links and roles", () => {
  it.each(["/panel", "/panel/wpisy"])(
    "asks nothing about %s for a reader or a signed-out person",
    async (path) => {
      // Loaded first: a screen still on its way would ask nothing either way.
      const first = open(path);
      await screen.findByRole("navigation", { name: /^(Sekcje|Status) / });
      first.unmount();
      mocks.asked.mockClear();
      for (const role of ["user", null]) {
        mocks.role = role;
        open(path);
        await act(() => Promise.resolve());
      }
      expect(mocks.asked).not.toHaveBeenCalled();
      expect(
        screen.queryByRole("link", { name: "Panel" }),
      ).not.toBeInTheDocument();
    },
  );

  it.each(["moderator", "admin"])(
    "gives a %s the menu link and the panel menu",
    async (role) => {
      mocks.role = role;
      await openQueue();
      expect(screen.getByRole("link", { name: "Panel" })).toHaveAttribute(
        "href",
        "/panel",
      );
      const menu = screen.getByRole("navigation", { name: "Menu panelu" });
      expect(
        within(menu)
          .getAllByRole("link")
          .map((link) => [link.textContent, link.getAttribute("href")]),
      ).toEqual([
        ["Kolejka", "/panel"],
        ["Wpisy", "/panel/wpisy"],
        ["Nowy wpis", "/panel/wpisy/nowy"],
      ]);
    },
  );
});

describe("/panel", () => {
  it.each([
    ["/panel", "Do sprawdzenia", "manual"],
    ["/panel?stan=waiting_ai", "Czeka na AI", "waiting_ai"],
    ["/panel?stan=discarded", "Odrzucone", "discarded"],
    ["/panel?stan=processed", "Do sprawdzenia", "manual"],
    ["/panel?stan=toString", "Do sprawdzenia", "manual"],
  ])("opens %s as %s", async (path, label, state) => {
    await openQueue(path);
    expect(current("Sekcje kolejki")).toEqual([label]);
    expect(
      screen.getByRole("heading", { level: 2, name: label }),
    ).toBeInTheDocument();
    expect(mocks.asked).toHaveBeenCalledWith(state);
  });

  it("follows the sections in the address, also back", async () => {
    const router = await openQueue();
    await userEvent
      .setup()
      .click(screen.getByRole("link", { name: "Czeka na AI" }));
    expect(router.state.location.search).toBe("?stan=waiting_ai");
    expect(screen.getByText(/AI jest wyłączone/)).toBeInTheDocument();
    await act(() => router.navigate(-1));
    expect(current("Sekcje kolejki")).toEqual(["Do sprawdzenia"]);
  });

  it("shows outside text as text and links to the form of the item", async () => {
    set("manual", [raw("a")], "Exhausted");
    await openQueue();
    expect(
      row(0).getByText("<img src=x onerror=alert(1)> a"),
    ).toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
    expect(row(0).getByRole("link", { name: "Utwórz wpis" })).toHaveAttribute(
      "href",
      "/panel/wpisy/nowy?surowa=a",
    );
  });

  it("labels a filled row in words, read with its link", async () => {
    await openQueue();
    set(
      "manual",
      [
        raw("a", { filled: true }),
        raw("b", { filled: false }),
        raw("c", { filled: true }),
      ],
      "Exhausted",
    );
    expect(row(0).getByText("Wypełnione przez AI")).toBeInTheDocument();
    expect(row(1).queryByText("Wypełnione przez AI")).toBeNull();
    const link = (index: number) =>
      row(index).getByRole("link", { name: "Utwórz wpis" });
    expect(link(0)).toHaveAccessibleDescription(/^Wypełnione przez AI .* a$/);
    expect(link(1)).not.toHaveAccessibleDescription(/Wypełnione/);
    expect(link(2)).toHaveAccessibleDescription(/^Wypełnione przez AI .* c$/);
  });

  it("says loading while the first page is on its way", async () => {
    set("manual", [], "LoadingFirstPage");
    await openQueue();
    expect(statusOf("Wczytuję…")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Pokaż więcej" }),
    ).not.toBeInTheDocument();
  });

  it.each(["manual", "waiting_ai"])(
    "calls the queue empty in %s only when both open sections are",
    async (state) => {
      const router = await openQueue(`/panel?stan=${state}`);
      expect(screen.getByText("Kolejka jest pusta.")).toBeInTheDocument();
      set(
        state === "manual" ? "waiting_ai" : "manual",
        [raw("a")],
        "Exhausted",
      );
      expect(screen.queryByText("Kolejka jest pusta.")).not.toBeInTheDocument();
      expect(screen.getByText("Nie ma tu żadnych pozycji.")).toBeVisible();
      set(state === "manual" ? "waiting_ai" : "manual", [], "Exhausted");
      await userEvent
        .setup()
        .click(screen.getByRole("button", { name: "Dodaj wpis" }));
      expect(router.state.location.pathname).toBe("/panel/wpisy/nowy");
    },
  );

  it("has its own sentence for no discarded items", async () => {
    await openQueue("/panel?stan=discarded");
    expect(screen.getByText("Nie ma odrzuconych pozycji.")).toBeVisible();
  });

  it("keeps loading after an empty or a short page", async () => {
    set("manual", [], "CanLoadMore");
    await openQueue();
    expect(mocks.loadMore).toHaveBeenCalledWith(20);
    expect(statusOf("Wczytuję…")).toBeInTheDocument();
    set("manual", [raw("a")], "LoadingMore");
    mocks.loadMore.mockClear();
    set("manual", [raw("a")], "CanLoadMore");
    expect(mocks.loadMore).toHaveBeenCalled();
  });

  it("stops at a full batch and loads the next one on request", async () => {
    const batch = Array.from({ length: 20 }, (_, i) => raw(`r${i}`));
    set("manual", batch, "CanLoadMore");
    await openQueue();
    expect(mocks.loadMore).not.toHaveBeenCalled();
    // A row handled elsewhere must not pull in a whole further page.
    set("manual", batch.slice(1), "CanLoadMore");
    expect(mocks.loadMore).not.toHaveBeenCalled();
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Pokaż więcej" }));
    expect(mocks.loadMore).toHaveBeenCalledWith(20);
  });

  it("keeps the focus on the more button, then moves it to the first new row", async () => {
    const batch = Array.from({ length: 20 }, (_, i) => raw(`r${i}`));
    set("manual", batch, "CanLoadMore");
    await openQueue();
    const more = screen.getByRole("button", { name: "Pokaż więcej" });
    await userEvent.setup().click(more);
    set("manual", batch, "LoadingMore");
    expect(more).toHaveFocus();
    expect(more).toHaveAttribute("aria-busy", "true");
    set("manual", [...batch, raw("new")], "Exhausted");
    expect(rows()[20]).toHaveFocus();
  });

  it("dismisses once on a double click and announces it", async () => {
    set("manual", [raw("a"), raw("b")], "Exhausted");
    mocks.dismiss.mockImplementation(() => {
      set("manual", [raw("b")], "Exhausted");
      return Promise.resolve(null);
    });
    await openQueue();
    await userEvent.setup().dblClick(dismissIn(0));
    expect(mocks.dismiss).toHaveBeenCalledExactlyOnceWith({ rawItemId: "a" });
    expect(statusOf("Pozycja odrzucona.")).toBeInTheDocument();
    expect(rows()[0]).toHaveFocus();
  });

  it("ignores the second click even on the row that moved up", async () => {
    set("manual", [raw("a")], "Exhausted");
    await openQueue();
    fireEvent.click(dismissIn(0), { detail: 2 });
    expect(mocks.dismiss).not.toHaveBeenCalled();
  });

  it("sends one request for a row while the first is on its way", async () => {
    set("manual", [raw("a")], "Exhausted");
    mocks.dismiss.mockReturnValue(new Promise(() => {}));
    await openQueue();
    const user = userEvent.setup();
    await user.click(dismissIn(0));
    await user.click(dismissIn(0));
    expect(mocks.dismiss).toHaveBeenCalledOnce();
    expect(dismissIn(0)).toHaveAttribute("aria-busy", "true");
  });

  it("moves the focus to the message when the last row goes", async () => {
    set("manual", [raw("a")], "Exhausted");
    mocks.dismiss.mockImplementation(() => {
      set("manual", [], "Exhausted");
      return Promise.resolve(null);
    });
    await openQueue();
    await userEvent.setup().click(dismissIn(0));
    expect(statusOf("Kolejka jest pusta.")).toHaveFocus();
  });

  it.each([
    [1, "c"],
    [2, "b"],
  ])(
    "moves the focus on when someone else takes row %i",
    async (index, next) => {
      const all = [raw("a"), raw("b"), raw("c")];
      set("manual", all, "Exhausted");
      await openQueue();
      act(() => dismissIn(index).focus());
      set(
        "manual",
        all.filter((_, i) => i !== index),
        "Exhausted",
      );
      expect(document.activeElement).toHaveTextContent(`> ${next}`);
    },
  );

  it("leaves the focus alone once it has left the list", async () => {
    set("manual", [raw("a"), raw("b")], "Exhausted");
    await openQueue();
    act(() => dismissIn(0).focus());
    const link = screen.getByRole("link", { name: "Czeka na AI" });
    act(() => link.focus());
    set("manual", [raw("b")], "Exhausted");
    expect(link).toHaveFocus();
  });

  it.each([
    ["conflict", "Ta pozycja została już obsłużona."],
    [
      "forbidden",
      "Nie masz uprawnień do tej strony. Potrzebna rola: moderator.",
    ],
    ["not_found", "Coś poszło nie tak. Spróbuj ponownie."],
  ])("reports %s", async (code, message) => {
    set("manual", [raw("a")], "Exhausted");
    mocks.dismiss.mockRejectedValue(appError(code));
    await openQueue();
    await userEvent.setup().click(dismissIn(0));
    expect(statusOf(message)).toBeInTheDocument();
    expect(screen.queryByText("hidden")).not.toBeInTheDocument();
    expect(dismissIn(0)).toHaveAttribute("aria-busy", "false");
  });

  it("says that a change waits for the connection", async () => {
    set("manual", [raw("a")], "Exhausted");
    mocks.dismiss.mockReturnValue(new Promise(() => {}));
    await openQueue();
    await userEvent.setup().click(dismissIn(0));
    expect(screen.queryByText(/Brak połączenia/)).not.toBeInTheDocument();
    mocks.connected = false;
    set("manual", [raw("a")], "Exhausted");
    expect(statusOf(/Zmiana wciąż czeka/)).toBeInTheDocument();
  });

  it("reopens a discarded item, but not an erased one", async () => {
    set(
      "discarded",
      [
        raw("a", { state: "discarded", discardReason: "dismissed" }),
        raw("b", { state: "discarded", erased: true, excerpt: "" }),
      ],
      "Exhausted",
    );
    await openQueue("/panel?stan=discarded");
    expect(row(0).getByText(/Odrzucona ręcznie/)).toBeInTheDocument();
    expect(
      row(1).getByText("Treść tej pozycji została usunięta."),
    ).toBeInTheDocument();
    expect(row(1).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Utwórz wpis" })).toBeNull();
    await userEvent
      .setup()
      .click(row(0).getByRole("button", { name: "Przywróć do kolejki" }));
    expect(mocks.reopen).toHaveBeenCalledExactlyOnceWith({ rawItemId: "a" });
    expect(
      statusOf("Pozycja wróciła do sekcji „Do sprawdzenia”."),
    ).toBeInTheDocument();
  });
});

describe("a queue that others work on", () => {
  const spyOnFocus = () => vi.spyOn(HTMLElement.prototype, "focus");

  it("does not scroll to the row that replaces one taken by someone else", async () => {
    set("manual", [raw("a"), raw("b")], "Exhausted");
    await openQueue();
    act(() => dismissIn(0).focus());
    const focus = spyOnFocus();
    set("manual", [raw("b")], "Exhausted");
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
    focus.mockRestore();
  });

  it("scrolls to the focused row after one's own action, only that once", async () => {
    set("manual", [raw("a"), raw("b")], "Exhausted");
    mocks.dismiss.mockImplementation(() => {
      set("manual", [raw("b")], "Exhausted");
      return Promise.resolve(null);
    });
    await openQueue();
    const user = userEvent.setup();
    const focus = spyOnFocus();
    await user.click(dismissIn(0));
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: false });
    set("manual", [raw("a"), raw("b")], "Exhausted");
    act(() => dismissIn(0).focus());
    set("manual", [raw("b")], "Exhausted");
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    focus.mockRestore();
  });

  it("scrolls to the first new row only when more was asked for", async () => {
    const batch = Array.from({ length: 20 }, (_, i) => raw(`r${i}`));
    set("manual", batch, "CanLoadMore");
    await openQueue();
    act(() => screen.getByRole("button", { name: "Pokaż więcej" }).focus());
    const focus = spyOnFocus();
    set("manual", [...batch, raw("new")], "Exhausted");
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
    focus.mockRestore();
  });

  it("lets go of the focus after a click outside the rows", async () => {
    set("manual", [raw("a"), raw("b")], "Exhausted");
    await openQueue();
    act(() => dismissIn(0).focus());
    act(() => dismissIn(0).blur());
    fireEvent.pointerDown(screen.getByRole("heading", { level: 1 }));
    set("manual", [raw("b")], "Exhausted");
    expect(document.body).toHaveFocus();
  });

  it("does not take the focus from elsewhere", async () => {
    set("manual", [raw("a"), raw("b")], "Exhausted");
    await openQueue();
    act(() => dismissIn(0).focus());
    // No blur with a new target: only the check of the focused element is left.
    const link = screen.getByRole("link", { name: "Czeka na AI" });
    act(() => {
      dismissIn(0).blur();
      link.focus();
    });
    set("manual", [raw("b")], "Exhausted");
    expect(link).toHaveFocus();
  });

  it("loads on until the other section shows a row or ends", async () => {
    set("waiting_ai", [], "CanLoadMore");
    await openQueue();
    expect(mocks.loadMore).toHaveBeenCalledWith(1);
    set("waiting_ai", [], "Exhausted");
    expect(screen.getByText("Kolejka jest pusta.")).toBeVisible();
  });

  it.each([
    ["/panel", "manual", "Kolejka jest pusta."],
    ["/panel/wpisy", "pending", "Nie ma tu żadnych wpisów."],
  ])(
    "keeps the focus when a row replaces the button of %s",
    async (path, key, text) => {
      open(path);
      const add = await screen.findByRole("button", { name: "Dodaj wpis" });
      act(() => add.focus());
      const region = statusOf(text);
      set(key, [key === "manual" ? raw("a") : entry("a")], "Exhausted");
      expect(region).toHaveFocus();
    },
  );

  it("keeps the focus when the other section gets a row", async () => {
    await openQueue();
    const add = screen.getByRole("button", { name: "Dodaj wpis" });
    act(() => add.focus());
    const region = statusOf("Kolejka jest pusta.");
    set("waiting_ai", [raw("a")], "Exhausted");
    expect(region).toHaveFocus();
  });

  it("locks each row on its own", async () => {
    set("manual", [raw("a"), raw("b")], "Exhausted");
    mocks.dismiss.mockReturnValue(new Promise(() => {}));
    await openQueue();
    const user = userEvent.setup();
    await user.click(dismissIn(0));
    await user.click(dismissIn(1));
    expect(mocks.dismiss).toHaveBeenCalledTimes(2);
  });

  it("loads on when the whole first batch is gone", async () => {
    const batch = Array.from({ length: 20 }, (_, i) => raw(`r${i}`));
    set("manual", batch, "CanLoadMore");
    await openQueue();
    expect(mocks.loadMore).not.toHaveBeenCalled();
    set("manual", [], "CanLoadMore");
    expect(mocks.loadMore).toHaveBeenCalledWith(20);
  });

  it("wants a full batch, not just one row", async () => {
    set("manual", [raw("a")], "CanLoadMore");
    await openQueue();
    expect(mocks.loadMore).toHaveBeenCalledWith(20);
  });

  it("shows no waiting message while nothing is pending", async () => {
    mocks.connected = false;
    set("manual", [raw("a")], "Exhausted");
    await openQueue();
    expect(screen.queryByText(/Brak połączenia/)).not.toBeInTheDocument();
  });

  it("keeps an error until that row is tried again", async () => {
    set("manual", [raw("a"), raw("b")], "Exhausted");
    mocks.dismiss.mockRejectedValueOnce(appError("conflict"));
    await openQueue();
    const user = userEvent.setup();
    const failure = "Ta pozycja została już obsłużona.";
    await user.click(dismissIn(0));
    await user.click(dismissIn(1));
    expect(screen.getByText(failure)).toBeInTheDocument();
    expect(screen.getByText("Pozycja odrzucona.")).toBeInTheDocument();
    await user.click(dismissIn(0));
    expect(screen.queryByText(failure)).not.toBeInTheDocument();
  });

  it("drops the messages with the section", async () => {
    set("manual", [raw("a")], "Exhausted");
    mocks.dismiss.mockRejectedValueOnce(appError("conflict"));
    await openQueue();
    const user = userEvent.setup();
    await user.click(dismissIn(0));
    await user.click(screen.getByRole("link", { name: "Czeka na AI" }));
    expect(screen.queryByText(/już obsłużona/)).not.toBeInTheDocument();
  });

  it.each([
    [{ postedAt: Date.UTC(2026, 10, 5, 12) }, "wysłano 5 listopada 2026"],
    [{ postedAt: 9e15 }, "otrzymano 1 grudnia 2026"],
    [{ postedAt: 9e15, receivedAt: 9e15 }, "example-scraper<"],
  ])("shows a usable date of %o", async (patch, expected) => {
    set("manual", [raw("a", patch)], "Exhausted");
    await openQueue();
    const meta = rows()[0]!.querySelector("p")!;
    expect(`${meta.textContent}<`).toContain(expected);
  });
});

describe("/panel/wpisy", () => {
  it("dates a call by its end when it has no deadline", async () => {
    set(
      "pending",
      [entry("a", { endsAt: Date.UTC(2027, 4, 10, 21, 59) })],
      "Exhausted",
    );
    open("/panel/wpisy");
    await screen.findByRole("navigation", { name: "Status wpisów" });
    expect(rows()[0]).toHaveTextContent("Do 10 maja 2027");
  });

  it("dates rows by the same rule as the public cards", async () => {
    set(
      "pending",
      [
        entry("a", {
          type: "event",
          endsAt: Date.UTC(2027, 4, 12, 21, 59),
          deadline: Date.UTC(2027, 4, 1, 21, 59),
        }),
        entry("b", { type: "event", startsAt: Date.UTC(2027, 4, 9, 22) }),
      ],
      "Exhausted",
    );
    open("/panel/wpisy");
    await screen.findByRole("navigation", { name: "Status wpisów" });
    expect(rows()[0]).toHaveTextContent("Do 12 maja 2027");
    // A start without a time must not name the previous day in UTC.
    expect(rows()[1]!.querySelector("time")).toHaveAttribute(
      "datetime",
      "2027-05-10",
    );
  });

  const openList = async (path: string) => {
    const router = open(path);
    await screen.findByRole("navigation", { name: "Status wpisów" });
    return router;
  };

  it.each([
    ["/panel/wpisy", "Szkice", "pending"],
    ["/panel/wpisy?status=published", "Opublikowane", "published"],
    ["/panel/wpisy?status=archived", "Archiwum", "archived"],
    ["/panel/wpisy?status=rejected", "Odrzucone", "rejected"],
    ["/panel/wpisy?status=withdrawn", "Wycofane", "withdrawn"],
    ["/panel/wpisy?status=nonsense", "Szkice", "pending"],
  ])("opens %s as %s", async (path, label, status) => {
    await openList(path);
    expect(current("Status wpisów")).toEqual([label]);
    expect(mocks.asked).toHaveBeenCalledWith(status);
    expect(screen.getByText("Nie ma tu żadnych wpisów.")).toBeVisible();
  });

  it("follows the statuses in the address, also back", async () => {
    const router = await openList("/panel/wpisy");
    await userEvent
      .setup()
      .click(screen.getByRole("link", { name: "Archiwum" }));
    expect(router.state.location.search).toBe("?status=archived");
    await act(() => router.navigate(-1));
    expect(current("Status wpisów")).toEqual(["Szkice"]);
  });

  it("shows each entry with its type, main date and link", async () => {
    set(
      "pending",
      [
        entry("a", { deadline: Date.UTC(2027, 4, 10, 21, 59) }),
        entry("b", {
          type: "event",
          startsAt: Date.UTC(2027, 4, 10, 8),
          deadline: Date.UTC(2027, 4, 1, 21, 59),
          sponsored: true,
        }),
        entry("c"),
        entry("d", { type: "news" }),
      ],
      "Exhausted",
    );
    await openList("/panel/wpisy");
    expect(row(0).getByRole("link", { name: "Wpis a" })).toHaveAttribute(
      "href",
      "/panel/wpisy/a",
    );
    expect(rows()[0]).toHaveTextContent("Konkurs · example-scraper");
    expect(rows()[0]).toHaveTextContent("Do 10 maja 2027");
    expect(rows()[1]).toHaveTextContent("10 maja 2027, 10:00");
    expect(rows()[1]).toHaveTextContent("Sponsorowane");
    expect(rows()[1]).not.toHaveTextContent("Do 1 maja");
    expect(rows()[2]).toHaveTextContent("Bez terminu");
    expect(rows()[3]).not.toHaveTextContent("Bez terminu");
  });

  it("keeps loading after an empty page", async () => {
    set("pending", [], "CanLoadMore");
    await openList("/panel/wpisy");
    expect(mocks.loadMore).toHaveBeenCalledWith(20);
    expect(
      screen.queryByText("Nie ma tu żadnych wpisów."),
    ).not.toBeInTheDocument();
  });
});
