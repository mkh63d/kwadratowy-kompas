import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PaginationStatus } from "convex/browser";
import { getFunctionName, type FunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import { StrictMode, useSyncExternalStore } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import { buildRoutes, collectFeatures } from "../../app/router";
import moderation from "../moderation/feature";
import switchesFeature from "./feature";
import type { AdminState, Source, SwitchState } from "./model";
// Loaded ahead, so that no test waits for the lazy screen against its timeout.
import "./Switches";

type Backlog = { count: number; capped: boolean; estimatedCostUsd?: number };
type Page = { results: object[]; status: PaginationStatus };

type Mocks = {
  role: string | null;
  version: number;
  listeners: Set<() => void>;
  subscribe: (listener: () => void) => () => void;
  admin: unknown;
  backlog: unknown;
  history: Map<string, unknown>;
  connected: boolean;
  blocked: boolean;
  asked: Mock<(name: string, args: unknown) => void>;
  loadMore: Mock<(numItems: number) => void>;
  set: Mock<(args: unknown) => Promise<unknown>>;
};

const mocks = vi.hoisted((): Mocks => {
  const listeners = new Set<() => void>();
  return {
    role: null,
    version: 0,
    listeners,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    admin: null,
    backlog: null,
    history: new Map<string, unknown>(),
    connected: true,
    blocked: true,
    asked: vi.fn<(name: string, args: unknown) => void>(),
    loadMore: vi.fn<(numItems: number) => void>(),
    set: vi.fn<(args: unknown) => Promise<unknown>>(),
  };
});

vi.mock("./blocked", async (original) => {
  const real = await original<typeof import("./blocked")>();
  return {
    cannotTurnOn: (key: string) => mocks.blocked && real.cannotTurnOn(key),
  };
});

vi.mock("convex/react", () => {
  const useStore = () =>
    useSyncExternalStore(mocks.subscribe, () => mocks.version);
  return {
    useConvexAuth: () => ({
      isLoading: false,
      isAuthenticated: mocks.role !== null,
    }),
    useQuery: (query: FunctionReference<"query">, args: unknown) => {
      useStore();
      const name = getFunctionName(query);
      if (name === "accounts/queries:me") {
        return mocks.role && { role: mocks.role };
      }
      if (args === "skip") return undefined;
      mocks.asked(name, args);
      if (name === "switches/queries:adminState") return mocks.admin;
      if (name === "switches/queries:backlog") return mocks.backlog;
      return undefined;
    },
    usePaginatedQuery: (query: unknown, args: { key?: string }) => {
      useStore();
      mocks.asked(getFunctionName(query as FunctionReference<"query">), args);
      const page = mocks.history.get(args.key ?? "") ?? {
        results: [],
        status: "Exhausted",
      };
      return { ...(page as Page), loadMore: mocks.loadMore };
    },
    useMutation: () => mocks.set,
    useQueries: (queries: Record<string, unknown>) =>
      "me" in queries
        ? { me: mocks.role && { role: mocks.role } }
        : { ping: { ok: true } },
    useConvexConnectionState: () => {
      useStore();
      return { isWebSocketConnected: mocks.connected };
    },
  };
});
vi.mock("../../routes/HomePage", () => ({
  HomePage: () => <h1>Home page</h1>,
}));

const AT = Date.UTC(2026, 11, 29, 11, 5);

const row = (key: string, enabled: boolean, patch: object = {}) => ({
  key,
  enabled,
  ...patch,
});

function adminState(overrides: Record<string, boolean> = {}): AdminState {
  const defaults: [string, boolean][] = [
    ["scraping", true],
    ["ai", false],
    ["discord", false],
    ["sponsoring", false],
    ["reminders", true],
    ["digest", true],
    ["mcp", true],
    ["submitForm", true],
    ["registration", false],
    ["scraping.source:example-scraper", true],
    ["ingest.source:example-scraper", true],
    ["promo.source:example-scraper", true],
    ["discord.channel:123", true],
    ["discord.crosspost:123", false],
    ["scraping.source:example-chat", true],
    ["ingest.source:example-chat", true],
    ["promo.source:example-chat", true],
  ];
  return {
    switches: defaults.map(([key, enabled]) =>
      row(key, overrides[key] ?? enabled),
    ) as SwitchState[],
    sources: [
      {
        key: "example-scraper",
        name: "Przykładowy scraper",
        kind: "scraper",
      } as Source,
      {
        key: "example-chat",
        name: "Przykładowy czat",
        kind: "whatsapp",
      } as Source,
    ],
  };
}

function update(change: () => void) {
  act(() => {
    change();
    mocks.version += 1;
    mocks.listeners.forEach((listener) => listener());
  });
}

const serverSays = (overrides: Record<string, boolean>) =>
  update(() => (mocks.admin = adminState(overrides)));

function patchRow(key: string, patch: Partial<SwitchState>) {
  const state = mocks.admin as AdminState;
  mocks.admin = {
    ...state,
    switches: state.switches.map((item) =>
      item.key === key ? { ...item, ...patch } : item,
    ),
  };
}

function open(path = "/panel/przelaczniki") {
  const features = collectFeatures({
    "../features/moderation/feature.tsx": { default: moderation },
    "../features/switches/feature.tsx": { default: switchesFeature },
  });
  const router = createMemoryRouter(buildRoutes(features, false), {
    initialEntries: [path],
  });
  return render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
}

async function openScreen() {
  const view = open();
  await screen.findByRole("heading", { name: "Historia" });
  return view;
}

const button = (name: string) => screen.getByRole("button", { name });
const queryButton = (name: string) => screen.queryByRole("button", { name });
const panel = (name: string) => screen.queryByRole("group", { name });
const reasonField = () => screen.getByLabelText("Powód (opcjonalnie)");
const rowOf = (name: string) => within(button(name).closest("li")!);
const statusOf = (text: string | RegExp) =>
  screen.getByText(text).closest('[role="status"]');
const appError = (code: string) => new ConvexError({ code, message: "hidden" });

function deferred() {
  let resolve!: (value: unknown) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise((done, failed) => {
    resolve = done;
    reject = failed;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.stubEnv("VITE_CONVEX_URL", "https://example.convex.cloud");
  mocks.role = "admin";
  mocks.connected = true;
  mocks.blocked = true;
  mocks.admin = adminState();
  mocks.backlog = { count: 0, capped: false };
  mocks.history.clear();
  mocks.set.mockImplementation((args) => {
    const { key, enabled } = args as { key: string; enabled: boolean };
    update(() => patchRow(key, { enabled }));
    return Promise.resolve({ backlogCount: 0 });
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("access", () => {
  it.each([
    ["moderator", /Potrzebna rola: administrator/],
    ["user", /Potrzebna rola: administrator/],
    [null, /żeby otworzyć panel/],
  ])("shows %s a message and asks nothing", async (role, message) => {
    mocks.role = role;
    open();
    await act(() => Promise.resolve());
    expect(screen.getByRole("main")).toHaveTextContent(message);
    expect(mocks.asked).not.toHaveBeenCalled();
  });

  it("links to the screen in the panel menu for an admin", async () => {
    await openScreen();
    const menu = screen.getByRole("navigation", { name: "Menu panelu" });
    expect(
      within(menu).getByRole("link", { name: "Przełączniki" }),
    ).toHaveAttribute("href", "/panel/przelaczniki");
  });

  it("does not link to it for a moderator", async () => {
    mocks.role = "moderator";
    open("/panel/wpisy");
    const menu = await screen.findByRole("navigation", { name: "Menu panelu" });
    expect(within(menu).queryByRole("link", { name: "Przełączniki" })).toBe(
      null,
    );
  });

  it("says that it is loading until the state arrives", async () => {
    mocks.admin = undefined;
    open();
    await act(() => Promise.resolve());
    expect(await screen.findByText("Wczytuję…")).toBeVisible();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Przełączniki",
    );
  });
});

describe("list", () => {
  it("groups the switches and names each control once", async () => {
    await openScreen();
    expect(
      screen
        .getAllByRole("heading", { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual([
      "Konta i treści",
      "Funkcje w przygotowaniu",
      "Jeszcze nieużywane",
      "Źródła",
      "Historia",
    ]);
    const names = screen.getAllByRole("button").map((item) => item.textContent);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain("Wyłącz: Pobieranie, Przykładowy scraper");
    expect(rowOf("Włącz: Rejestracja").getByText("Wyłączony")).toBeVisible();
  });

  it("keeps the order of the design, whatever the server sends", async () => {
    await openScreen();
    const group = screen.getByRole("region", { name: "Jeszcze nieużywane" });
    expect(
      within(group)
        .getAllByRole("heading", { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual([
      "Formularz zgłoszeń",
      "Przypomnienia",
      "Podsumowanie",
      "Dostęp dla asystentów AI (MCP)",
    ]);
  });

  it("shows who changed a switch and when, in Warsaw time", async () => {
    patchRow("sponsoring", { updatedAt: AT, byEmail: "admin@example.com" });
    patchRow("scraping", { updatedAt: AT });
    await openScreen();
    expect(
      rowOf("Włącz: Treści sponsorowane").getByText(/Ostatnia zmiana/),
    ).toHaveTextContent(
      "Ostatnia zmiana: 29 grudnia 2026, 12:05, admin@example.com",
    );
    expect(
      rowOf("Wyłącz: Pobieranie ze stron").getByText(/Ostatnia zmiana/),
    ).toHaveTextContent(/12:05$/);
    expect(
      rowOf("Włącz: Rejestracja").getByText("Bez zmian od początku"),
    ).toBeVisible();
  });

  it.each([
    "Formularz zgłoszeń",
    "Przypomnienia",
    "Podsumowanie",
    "Dostęp dla asystentów AI (MCP)",
  ])("says that nothing uses %s yet", async (name) => {
    await openScreen();
    expect(
      rowOf(`Wyłącz: ${name}`).getByText(
        "Nic jeszcze nie korzysta z tego przełącznika.",
      ),
    ).toBeVisible();
  });
});

describe("switches that cannot be turned on", () => {
  it.each([
    "Włącz: Wypełnianie przez AI",
    "Włącz: Discord",
    "Włącz: Udostępnianie z kanału 123",
  ])("refuses %s and says why", async (name) => {
    await openScreen();
    const control = button(name);
    expect(control).toHaveAttribute("aria-disabled", "true");
    expect(control).toHaveAccessibleDescription(
      "Ta funkcja jeszcze nie działa, więc nie można jej włączyć.",
    );
    await userEvent.click(control);
    expect(screen.queryByRole("group", { name })).not.toBeInTheDocument();
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it.each([
    ["ai", "Wypełnianie przez AI"],
    ["discord", "Discord"],
    ["discord.channel:123", "Kanał Discorda 123"],
    ["discord.crosspost:123", "Udostępnianie z kanału 123"],
  ])("can still turn %s off", async (key, name) => {
    mocks.admin = adminState({ [key]: true });
    await openScreen();
    await userEvent.click(button(`Wyłącz: ${name}`));
    await userEvent.click(button("Tak, wyłącz"));
    expect(mocks.set).toHaveBeenCalledWith({ key, enabled: false });
    expect(
      mocks.asked.mock.calls.filter(([query]) => query.endsWith("backlog")),
    ).toEqual([]);
  });
});

describe("changing a switch", () => {
  it.each([
    ["registration", "Włącz: Rejestracja", "Tak, włącz", true],
    ["sponsoring", "Włącz: Treści sponsorowane", "Tak, włącz", true],
    ["scraping", "Wyłącz: Pobieranie ze stron", "Tak, wyłącz", false],
    ["submitForm", "Wyłącz: Formularz zgłoszeń", "Tak, wyłącz", false],
    ["reminders", "Wyłącz: Przypomnienia", "Tak, wyłącz", false],
    ["digest", "Wyłącz: Podsumowanie", "Tak, wyłącz", false],
    ["mcp", "Wyłącz: Dostęp dla asystentów AI (MCP)", "Tak, wyłącz", false],
    [
      "scraping.source:example-scraper",
      "Wyłącz: Pobieranie, Przykładowy scraper",
      "Tak, wyłącz",
      false,
    ],
    [
      "ingest.source:example-scraper",
      "Wyłącz: Przyjmowanie pozycji, Przykładowy scraper",
      "Tak, wyłącz",
      false,
    ],
    [
      "promo.source:example-scraper",
      "Wyłącz: Notka o źródle, Przykładowy scraper",
      "Tak, wyłącz",
      false,
    ],
  ])("changes %s", async (key, name, confirm, enabled) => {
    await openScreen();
    await userEvent.click(button(name));
    expect(mocks.set).not.toHaveBeenCalled();
    await userEvent.click(button(confirm));
    expect(mocks.set).toHaveBeenCalledExactlyOnceWith({ key, enabled });
  });

  it("sends the reason, keeps focus on the control and announces", async () => {
    mocks.set.mockImplementation(() => {
      serverSays({ sponsoring: true });
      return Promise.resolve({ backlogCount: 0 });
    });
    await openScreen();
    const control = button("Włącz: Treści sponsorowane");
    await userEvent.click(control);
    expect(panel("Włącz: Treści sponsorowane")).toHaveFocus();
    await userEvent.type(reasonField(), "  test {Enter}");
    expect(mocks.set).toHaveBeenCalledWith({
      key: "sponsoring",
      enabled: true,
      reason: "test",
    });
    expect(panel("Włącz: Treści sponsorowane")).not.toBeInTheDocument();
    expect(control).toHaveFocus();
    expect(control).toHaveTextContent("Wyłącz");
    expect(statusOf("Włączono: Treści sponsorowane.")).not.toBeNull();
    expect(screen.queryByText(/Ktoś zmienił/)).not.toBeInTheDocument();
  });

  it("announces that a switch was turned off", async () => {
    await openScreen();
    await userEvent.click(button("Wyłącz: Podsumowanie"));
    await userEvent.click(button("Tak, wyłącz"));
    expect(statusOf("Wyłączono: Podsumowanie.")).not.toBeNull();
  });

  it("drops the announcement once it is no longer true", async () => {
    await openScreen();
    await userEvent.click(button("Włącz: Treści sponsorowane"));
    await userEvent.click(button("Tak, włącz"));
    update(() => patchRow("mcp", { enabled: false }));
    expect(statusOf("Włączono: Treści sponsorowane.")).not.toBeNull();
    update(() => patchRow("sponsoring", { enabled: false }));
    expect(screen.queryByText(/^Włączono:/)).not.toBeInTheDocument();
    update(() => patchRow("sponsoring", { enabled: true }));
    expect(screen.queryByText(/^Włączono:/)).not.toBeInTheDocument();
  });

  it("clears the old announcement when a new change starts", async () => {
    await openScreen();
    await userEvent.click(button("Włącz: Treści sponsorowane"));
    await userEvent.click(button("Tak, włącz"));
    await userEvent.click(button("Wyłącz: Podsumowanie"));
    expect(screen.queryByText(/^Włączono:/)).not.toBeInTheDocument();
  });

  it("does not warn about new accounts when registration is turned off", async () => {
    mocks.admin = adminState({ registration: true });
    await openScreen();
    await userEvent.click(button("Wyłącz: Rejestracja"));
    expect(panel("Wyłącz: Rejestracja")).not.toHaveTextContent("Po włączeniu");
  });

  it("keeps showing the server state until the server changes it", async () => {
    const request = deferred();
    mocks.set.mockReturnValue(request.promise);
    await openScreen();
    await userEvent.click(button("Włącz: Treści sponsorowane"));
    await userEvent.click(button("Tak, włącz"));
    const row = rowOf("Włącz: Treści sponsorowane");
    expect(row.getByText("Wyłączony")).toBeVisible();
    expect(button("Tak, włącz")).toHaveAttribute("aria-busy", "true");

    await userEvent.click(button("Tak, włącz"));
    await userEvent.click(button("Anuluj"));
    await userEvent.keyboard("{Escape}");
    await userEvent.click(button("Włącz: Rejestracja"));
    expect(panel("Włącz: Treści sponsorowane")).toBeInTheDocument();
    expect(panel("Włącz: Rejestracja")).not.toBeInTheDocument();
    expect(mocks.set).toHaveBeenCalledOnce();

    await act(() => {
      request.resolve({ backlogCount: 0 });
      return Promise.resolve();
    });
  });

  it("sends once for a double click", async () => {
    await openScreen();
    await userEvent.dblClick(button("Włącz: Treści sponsorowane"));
    await userEvent.dblClick(button("Tak, włącz"));
    expect(mocks.set).toHaveBeenCalledOnce();
  });

  it("says that the change is still waiting without a connection", async () => {
    mocks.set.mockReturnValue(new Promise(() => {}));
    await openScreen();
    await userEvent.click(button("Włącz: Treści sponsorowane"));
    await userEvent.click(button("Tak, włącz"));
    update(() => (mocks.connected = false));
    expect(statusOf(/Zmiana wciąż czeka/)).not.toBeNull();
    update(() => (mocks.connected = true));
    expect(screen.queryByText(/Zmiana wciąż czeka/)).not.toBeInTheDocument();
  });

  it.each([
    [appError("invalid"), /Serwer nie przyjął tej zmiany/],
    [appError("forbidden"), /Potrzebna rola: administrator/],
    [appError("unauthenticated"), /Twoja sesja wygasła/],
    [appError("conflict"), /Coś poszło nie tak/],
    [new Error("secret detail"), /Coś poszło nie tak/],
  ])("explains a failure and keeps the reason (%s)", async (error, text) => {
    mocks.set.mockRejectedValue(error);
    await openScreen();
    await userEvent.click(button("Włącz: Treści sponsorowane"));
    await userEvent.type(reasonField(), "test");
    await userEvent.click(button("Tak, włącz"));
    expect(statusOf(text)).not.toBeNull();
    expect(reasonField()).toHaveValue("test");
    expect(button("Tak, włącz")).toHaveFocus();
    expect(screen.queryByText(/hidden|secret/)).not.toBeInTheDocument();
  });

  it.each(["Anuluj", "{Escape}"])(
    "leaves the switch alone on %s",
    async (way) => {
      await openScreen();
      const control = button("Włącz: Treści sponsorowane");
      await userEvent.click(control);
      if (way === "Anuluj") await userEvent.click(button(way));
      else await userEvent.keyboard(way);
      expect(panel("Włącz: Treści sponsorowane")).not.toBeInTheDocument();
      expect(control).toHaveFocus();
      expect(mocks.set).not.toHaveBeenCalled();
    },
  );

  it("takes the question back when someone else makes the change", async () => {
    await openScreen();
    const control = button("Włącz: Treści sponsorowane");
    await userEvent.click(control);
    serverSays({ sponsoring: true });
    expect(panel("Włącz: Treści sponsorowane")).not.toBeInTheDocument();
    expect(
      statusOf("Ktoś zmienił ten przełącznik w międzyczasie."),
    ).not.toBeNull();
    expect(control).toHaveFocus();
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("warns before registration is turned on and while it is on", async () => {
    await openScreen();
    const warning = /Rejestracja jest włączona: każdy może teraz/;
    expect(screen.queryByText(warning)).not.toBeInTheDocument();
    await userEvent.click(button("Włącz: Rejestracja"));
    expect(panel("Włącz: Rejestracja")).toHaveTextContent(
      "Po włączeniu każdy może założyć konto.",
    );
    expect(mocks.set).not.toHaveBeenCalled();
    serverSays({ registration: true });
    expect(screen.getByText(warning)).toBeVisible();
  });
});

describe("backlog question, with the block lifted", () => {
  const NAME = "Włącz: Wypełnianie przez AI";

  async function ask(backlog: Backlog | undefined) {
    mocks.blocked = false;
    mocks.backlog = backlog;
    await openScreen();
    await userEvent.click(button(NAME));
  }

  it("shows the count and the cost and preselects nothing", async () => {
    await ask({ count: 9, capped: false, estimatedCostUsd: 0.018 });
    expect(panel(NAME)).toHaveTextContent(
      "Czeka: 9. Szacowany koszt przeczytania: około 0,018 USD.",
    );
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(2);
    for (const radio of radios) expect(radio).not.toBeChecked();

    await userEvent.click(button("Tak, włącz"));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Wybierz, co zrobić z czekającymi pozycjami.",
    );
    expect(radios[0]).toHaveFocus();
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("marks a capped count and calls the cost a lower bound", async () => {
    await ask({ count: 200, capped: true, estimatedCostUsd: 0.4 });
    expect(panel(NAME)).toHaveTextContent(
      "Czeka: 200+. Szacowany koszt przeczytania: co najmniej 0,40 USD.",
    );
  });

  it.each([
    [/Niech AI przeczyta też czekające/, "process"],
    [/Tylko nowe pozycje/, "onlyNew"],
  ])("sends the chosen mode %s", async (label, backlog) => {
    await ask({ count: 9, capped: false });
    await userEvent.click(screen.getByRole("radio", { name: label }));
    await userEvent.click(button("Tak, włącz"));
    expect(mocks.set).toHaveBeenCalledWith({
      key: "ai",
      enabled: true,
      backlog,
    });
  });

  it.each([
    [/Wyślij też czekające/, "send"],
    [/Porzuć czekające/, "skip"],
  ])("sends the Discord mode %s", async (label, backlog) => {
    mocks.blocked = false;
    mocks.backlog = { count: 1000, capped: true };
    await openScreen();
    await userEvent.click(button("Włącz: Discord"));
    expect(panel("Włącz: Discord")).toHaveTextContent("Czeka: 1000+.");
    expect(panel("Włącz: Discord")).not.toHaveTextContent("koszt");
    await userEvent.click(screen.getByRole("radio", { name: label }));
    await userEvent.click(button("Tak, włącz"));
    expect(mocks.set).toHaveBeenCalledWith({
      key: "discord",
      enabled: true,
      backlog,
    });
  });

  it.each([
    ["discord.channel:123", "Włącz: Kanał Discorda 123"],
    ["discord.crosspost:123", "Włącz: Udostępnianie z kanału 123"],
  ])("asks about the backlog of %s", async (key, name) => {
    mocks.blocked = false;
    mocks.admin = adminState({ [key]: false });
    mocks.backlog = { count: 3, capped: false };
    await openScreen();
    await userEvent.click(button(name));
    expect(mocks.asked).toHaveBeenCalledWith("switches/queries:backlog", {
      key,
    });
    expect(screen.getAllByRole("radio")).toHaveLength(2);
  });

  it("forgets the choice when the question goes away", async () => {
    await ask({ count: 3, capped: false });
    await userEvent.click(
      screen.getByRole("radio", { name: /Niech AI przeczyta/ }),
    );
    update(() => (mocks.backlog = { count: 0, capped: false }));
    update(() => (mocks.backlog = { count: 200, capped: true }));
    for (const radio of screen.getAllByRole("radio")) {
      expect(radio).not.toBeChecked();
    }
    await userEvent.click(button("Tak, włącz"));
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("forgets the complaint when the question goes away", async () => {
    await ask({ count: 3, capped: false });
    await userEvent.click(button("Tak, włącz"));
    update(() => (mocks.backlog = { count: 0, capped: false }));
    update(() => (mocks.backlog = { count: 3, capped: false }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("follows a count that changes while the question is open", async () => {
    await ask({ count: 9, capped: false });
    await userEvent.click(
      screen.getByRole("radio", { name: /Tylko nowe pozycje/ }),
    );
    update(() => (mocks.backlog = { count: 12, capped: false }));
    expect(panel(NAME)).toHaveTextContent("Czeka: 12.");
    update(() => (mocks.backlog = { count: 0, capped: false }));
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    await userEvent.click(button("Tak, włącz"));
    expect(mocks.set).toHaveBeenCalledWith({ key: "ai", enabled: true });
  });

  it("asks when items appeared after an empty count", async () => {
    mocks.set.mockImplementation(() => {
      update(() => (mocks.backlog = { count: 3, capped: false }));
      return Promise.reject(appError("conflict"));
    });
    await ask({ count: 0, capped: false });
    await userEvent.click(button("Tak, włącz"));
    expect(statusOf(/Pojawiły się czekające pozycje/)).not.toBeNull();
    expect(screen.getAllByRole("radio")).toHaveLength(2);
  });

  it("does not send anything before the count arrives", async () => {
    await ask(undefined);
    expect(button("Tak, włącz")).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(button("Tak, włącz"));
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("leaves the switch off when cancelled", async () => {
    await ask({ count: 9, capped: false });
    await userEvent.click(button("Anuluj"));
    expect(mocks.set).not.toHaveBeenCalled();
    expect(rowOf(NAME).getByText("Wyłączony")).toBeVisible();
    expect(queryButton("Anuluj")).not.toBeInTheDocument();
  });
});

describe("sources", () => {
  const card = () =>
    within(
      screen.getByRole("heading", { name: "Przykładowy scraper" })
        .parentElement!,
    );

  const cardOf = (name: string) =>
    within(screen.getByRole("heading", { name }).parentElement!);
  const NO_FETCHING =
    "Tu nic nie zmienia: automatycznie pobierane są tylko strony WWW.";
  const NO_ARRIVALS =
    "Tu nic nie zmienia: z zewnątrz przychodzą tylko pozycje z WhatsApp i stron WWW.";

  it("gives each source only its own switches", async () => {
    await openScreen();
    for (const name of ["Przykładowy scraper", "Przykładowy czat"]) {
      expect(
        cardOf(name)
          .getAllByRole("button")
          .map((item) => item.textContent),
      ).toEqual([
        `Wyłącz: Pobieranie, ${name}`,
        `Wyłącz: Przyjmowanie pozycji, ${name}`,
        `Wyłącz: Notka o źródle, ${name}`,
      ]);
    }
  });

  it.each(["whatsapp", "manual", "form"])(
    "shows no run facts for a %s source",
    async (kind) => {
      mocks.admin = {
        ...adminState(),
        sources: [{ key: "example-chat", name: "Przykładowy czat", kind }],
      };
      await openScreen();
      const chat = cardOf("Przykładowy czat");
      expect(
        chat.getByText("Ten rodzaj źródła nie zgłasza przebiegów."),
      ).toBeVisible();
      expect(chat.queryByText(/Ostatni przebieg/)).not.toBeInTheDocument();
      expect(
        chat.getByRole("button", { name: /Pobieranie/ }),
      ).toHaveAccessibleDescription(NO_FETCHING);
      const ingest = chat.getByRole("button", { name: /Przyjmowanie/ });
      if (kind === "whatsapp") {
        expect(ingest).not.toHaveAccessibleDescription();
      } else {
        expect(ingest).toHaveAccessibleDescription(NO_ARRIVALS);
      }
      expect(
        chat.getByRole("button", { name: /Notka/ }),
      ).not.toHaveAccessibleDescription();
    },
  );

  it("keeps a switch without effect usable, and says nothing on a scraper", async () => {
    await openScreen();
    expect(
      cardOf("Przykładowy scraper").queryByText(/Tu nic nie zmienia/),
    ).not.toBeInTheDocument();
    await userEvent.click(button("Wyłącz: Pobieranie, Przykładowy czat"));
    await userEvent.click(button("Tak, wyłącz"));
    expect(mocks.set).toHaveBeenCalledWith({
      key: "scraping.source:example-chat",
      enabled: false,
    });
  });

  it("says that a source has never run", async () => {
    await openScreen();
    expect(card().getByText("jeszcze nie uruchomione")).toBeVisible();
    expect(card().queryByText(/Ostatni błąd/)).not.toBeInTheDocument();
  });

  it("shows the last run and the error as plain text", async () => {
    const error = "<img src=x onerror=alert(1)> timeout";
    mocks.admin = {
      ...adminState(),
      sources: [
        {
          key: "example-scraper",
          name: "Przykładowy scraper",
          kind: "scraper",
          lastRunAt: AT,
          lastItemCount: 0,
          lastError: error,
        },
      ],
    };
    const view = await openScreen();
    expect(card().getByText("29 grudnia 2026, 12:05")).toHaveAttribute(
      "datetime",
      "2026-12-29T11:05:00.000Z",
    );
    expect(card().getByText("jeszcze nie było")).toBeVisible();
    expect(card().getByText("0")).toBeVisible();
    expect(card().getByText(error)).toBeVisible();
    expect(view.container.querySelector("img")).toBeNull();
  });
});

describe("history", () => {
  const change = (key: string, at: number, patch: object = {}) => ({
    key,
    from: false,
    to: true,
    at,
    ...patch,
  });
  const section = () =>
    within(screen.getByRole("heading", { name: "Historia" }).parentElement!);
  const setHistory = (
    key: string,
    results: object[],
    status: PaginationStatus,
  ) => update(() => mocks.history.set(key, { results, status }));

  it("lists changes in the order given, without an author for the CLI", async () => {
    mocks.history.set("", {
      status: "Exhausted",
      results: [
        change("ai", AT, {
          byEmail: "admin@example.com",
          reason: "<b>powód</b>",
          backlog: "onlyNew",
          backlogCount: 200,
        }),
        change("scraping", AT - 60_000, { to: false }),
      ],
    });
    await openScreen();
    const [first, second] = section().getAllByRole("listitem");
    expect(first).toHaveTextContent("Wypełnianie przez AI: włączono");
    expect(first).toHaveTextContent("12:05, admin@example.com");
    expect(first).toHaveTextContent("Powód: <b>powód</b>");
    expect(first).toHaveTextContent("Czekające (200+): tylko nowe pozycje");
    expect(second).toHaveTextContent("Pobieranie ze stron: wyłączono");
    expect(second).toHaveTextContent(/12:04$/);
  });

  it.each([
    [999, "999"],
    [1000, "1000+"],
  ])("shows a Discord count of %i as %s", async (backlogCount, shown) => {
    mocks.history.set("", {
      status: "Exhausted",
      results: [change("discord", AT, { backlog: "skip", backlogCount })],
    });
    await openScreen();
    expect(section().getByRole("listitem")).toHaveTextContent(
      `Czekające (${shown}): porzucić czekające`,
    );
  });

  it("asks for one switch when it is chosen", async () => {
    await openScreen();
    mocks.history.set("sponsoring", {
      status: "Exhausted",
      results: [change("sponsoring", AT)],
    });
    await userEvent.selectOptions(
      screen.getByLabelText("Pokaż zmiany"),
      "sponsoring",
    );
    expect(mocks.asked).toHaveBeenCalledWith("switches/queries:history", {
      key: "sponsoring",
    });
    expect(section().getByRole("listitem")).toHaveTextContent(
      "Treści sponsorowane: włączono",
    );
  });

  it("says that there is none", async () => {
    await openScreen();
    expect(section().getByText("Nie ma jeszcze historii.")).toBeVisible();
  });

  it("keeps loading past a short page", async () => {
    await openScreen();
    setHistory("", [change("mcp", AT)], "CanLoadMore");
    mocks.loadMore.mockClear();
    await userEvent.click(button("Pokaż więcej"));
    expect(mocks.loadMore).toHaveBeenCalledWith(20);
    setHistory("", [change("mcp", AT)], "LoadingMore");
    mocks.loadMore.mockClear();
    setHistory("", [change("mcp", AT)], "CanLoadMore");
    expect(mocks.loadMore).toHaveBeenCalledWith(20);
    expect(button("Pokaż więcej")).toHaveFocus();
  });
});
