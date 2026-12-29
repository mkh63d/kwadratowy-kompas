import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName, type FunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import { StrictMode } from "react";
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
import type { StoredEntry } from "./editEntryModel";
import moderation from "./feature";

type Mocks = {
  entry: unknown;
  connected: boolean;
  call: Mock<(name: string, args: unknown) => Promise<unknown>>;
};

const mocks = vi.hoisted((): Mocks => ({
  entry: undefined,
  connected: true,
  call: vi.fn<(name: string, args: unknown) => Promise<unknown>>(),
}));

vi.mock("convex/react", () => ({
  useConvexAuth: () => ({ isLoading: false, isAuthenticated: true }),
  useQuery: (query: FunctionReference<"query">) => {
    switch (getFunctionName(query)) {
      case "accounts/queries:me":
        return { role: "moderator" };
      case "switches/queries:publicState":
        return { sponsoring: false };
      default:
        return mocks.entry;
    }
  },
  useMutation: (mutation: FunctionReference<"mutation">) => {
    const name = getFunctionName(mutation).split(":")[1]!;
    return (args: unknown) => mocks.call(name, args);
  },
  useQueries: () => ({ ping: { ok: true } }),
  useConvexConnectionState: () => ({ isWebSocketConnected: mocks.connected }),
}));
vi.mock("../../routes/HomePage", () => ({
  HomePage: () => <h1>Home page</h1>,
}));

const UNSAVED =
  "Masz niezapisane zmiany. Zapisz je, żeby użyć tych przycisków.";
const REJECT_WARNING =
  "Odrzucenie jest ostateczne: tego wpisu nie da się potem opublikować.";
const WITHDRAW_WARNING =
  "Wycofanie jest ostateczne: wpis zniknie ze strony i nie da się go przywrócić.";
const ENDED = "Daty tego wpisu już minęły. Popraw je, żeby opublikować.";
const CONFLICT =
  "Ktoś zmienił ten wpis w międzyczasie. Sprawdź jego stan i spróbuj ponownie.";

const PAST = Date.UTC(2020, 0, 15, 12);

const stored = (patch: Partial<StoredEntry> = {}) =>
  ({
    _id: "e1",
    slug: "nabor",
    type: "konkurs",
    title: "Nabór",
    summary: "Krótko",
    tags: [],
    status: "pending",
    sponsored: false,
    noCrosspost: false,
    noCrosspostLocked: false,
    sourceName: "example-scraper",
    updatedAt: 1000,
    history: [],
    ...patch,
  }) as StoredEntry;

function open(entry: StoredEntry = stored()) {
  mocks.entry = entry;
  const features = collectFeatures({
    "../features/moderation/feature.tsx": { default: moderation },
  });
  const router = createMemoryRouter(buildRoutes(features, false), {
    initialEntries: ["/panel/wpisy/e1"],
  });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  return {
    /** Someone else's change arriving through the live query. */
    live: async (next: StoredEntry) => {
      mocks.entry = next;
      await act(() =>
        router.navigate("/panel/wpisy/e1", {
          replace: true,
          state: Math.random(),
        }),
      );
    },
  };
}

const user = () => userEvent.setup();
const button = (name: string) => screen.getByRole("button", { name });
const queryButton = (name: string) => screen.queryByRole("button", { name });
const press = (name: string) => user().click(button(name));
const loaded = () => screen.findByLabelText("Tytuł");
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const halfType = (label: string) =>
  Object.defineProperty(screen.getByLabelText(label), "validity", {
    value: { badInput: true },
    configurable: true,
  });
const statusOf = (text: string) =>
  screen.getByText(text).closest('[role="status"]');
const appError = (code: string) => new ConvexError({ code, message: "hidden" });
const chooseReason = (label: string) =>
  user().selectOptions(screen.getByLabelText("Powód wycofania"), label);

/** The server answers after the live query has already shown the new state. */
function answerWith(view: ReturnType<typeof open>, next: StoredEntry) {
  let resolve: (value: null) => void;
  mocks.call.mockReturnValueOnce(new Promise((done) => (resolve = done)));
  return async () => {
    await view.live(next);
    await act(() => {
      resolve(null);
      return Promise.resolve();
    });
  };
}

const ALL_ACTIONS = [
  "Opublikuj",
  "Odrzuć wpis",
  "Przenieś do archiwum",
  "Archiwizuj jako odwołane",
  "Przywróć z archiwum",
  "Wycofaj wpis",
  "Wyróżnij",
  "Scal z wybranym wpisem",
];

beforeEach(() => {
  vi.stubEnv("VITE_CONVEX_URL", "https://example.convex.cloud");
  mocks.connected = true;
  mocks.call.mockResolvedValue(null);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe("actions by status", () => {
  it.each([
    ["pending", ["Opublikuj", "Odrzuć wpis"]],
    [
      "published",
      [
        "Przenieś do archiwum",
        "Archiwizuj jako odwołane",
        "Wycofaj wpis",
        "Wyróżnij",
        "Scal z wybranym wpisem",
      ],
    ],
    [
      "archived",
      ["Przywróć z archiwum", "Wycofaj wpis", "Scal z wybranym wpisem"],
    ],
    ["rejected", []],
    ["withdrawn", []],
  ] as const)(
    "offers for %s only what the server takes",
    async (status, own) => {
      open(stored({ status }));
      await loaded();
      const offered = ALL_ACTIONS.filter((name) => queryButton(name));
      expect(offered).toStrictEqual(
        ALL_ACTIONS.filter((name) => (own as readonly string[]).includes(name)),
      );
    },
  );
});

describe("an action", () => {
  it.each([
    ["published", "Przenieś do archiwum", { reason: "manual" }],
    ["published", "Archiwizuj jako odwołane", { reason: "cancelled" }],
  ] as const)("on a %s entry: %s", async (status, name, args) => {
    const view = open(stored({ status }));
    await loaded();
    const answer = answerWith(
      view,
      stored({ status: "archived", updatedAt: 2000 }),
    );
    await press(name);
    await answer();
    expect(mocks.call).toHaveBeenCalledExactlyOnceWith("archiveEntry", {
      entryId: "e1",
      ...args,
    });
    expect(statusOf("Przeniesiono do archiwum.")).toHaveFocus();
  });

  it("publishes, says so and links to the public page", async () => {
    const view = open();
    await loaded();
    const answer = answerWith(
      view,
      stored({ status: "published", updatedAt: 2000 }),
    );
    await press("Opublikuj");
    await answer();
    expect(mocks.call).toHaveBeenCalledExactlyOnceWith("publishEntry", {
      entryId: "e1",
    });
    const region = statusOf("Opublikowano.") as HTMLElement;
    expect(region).toHaveFocus();
    expect(
      within(region).getByRole("link", { name: /^Zobacz na stronie/ }),
    ).toHaveAttribute("href", "/w/nabor");
    // Inside the sentence, so it stays an inline link.
    expect(within(region).getByRole("link")).toHaveClass("link");
  });

  it("restores an archived entry", async () => {
    const view = open(stored({ status: "archived" }));
    await loaded();
    const answer = answerWith(
      view,
      stored({ status: "published", updatedAt: 2000 }),
    );
    await press("Przywróć z archiwum");
    await answer();
    expect(mocks.call).toHaveBeenCalledExactlyOnceWith("publishEntry", {
      entryId: "e1",
    });
    expect(statusOf("Przywrócono z archiwum.")).toHaveFocus();
  });

  it("no longer announces a result that someone else has undone", async () => {
    const view = open();
    await loaded();
    const answer = answerWith(
      view,
      stored({ status: "published", updatedAt: 2000 }),
    );
    await press("Opublikuj");
    await answer();
    await view.live(stored({ status: "archived", updatedAt: 3000 }));
    expect(screen.queryByText("Opublikowano.")).not.toBeInTheDocument();
  });

  it("is sent once, and locks the form until the answer", async () => {
    mocks.call.mockReturnValue(new Promise(() => {}));
    open();
    await loaded();
    await press("Opublikuj");
    await press("Opublikuj");
    await press("Odrzuć wpis");
    await press("Zapisz zmiany");
    expect(mocks.call).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Tytuł")).toBeDisabled();
    expect(button("Opublikuj")).toHaveAttribute("aria-busy", "true");
    expect(queryButton("Tak, odrzuć na zawsze")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Nie ma zmian do zapisania."),
    ).not.toBeInTheDocument();
  });

  it("ignores the second click of a double click", async () => {
    open(stored({ status: "published" }));
    await loaded();
    fireEvent.click(button("Przenieś do archiwum"), { detail: 2 });
    expect(mocks.call).not.toHaveBeenCalled();
  });

  it("says that it waits for the network", async () => {
    mocks.call.mockReturnValue(new Promise(() => {}));
    const view = open();
    await loaded();
    await press("Opublikuj");
    mocks.connected = false;
    await view.live(stored());
    expect(screen.getByText(/^Brak połączenia\./)).toBeInTheDocument();
  });

  it.each([
    ["conflict", CONFLICT],
    [
      "forbidden",
      "Nie masz uprawnień do tej strony. Potrzebna rola: moderator.",
    ],
    ["not_found", "Coś poszło nie tak. Spróbuj ponownie."],
  ])("explains a %s answer and takes the focus there", async (code, text) => {
    mocks.call.mockRejectedValue(appError(code));
    open();
    await loaded();
    await press("Opublikuj");
    expect(statusOf(text)).toHaveFocus();
    expect(screen.queryByText("hidden")).not.toBeInTheDocument();
    expect(button("Opublikuj")).toHaveAttribute("aria-disabled", "false");
  });
});

describe("old messages", () => {
  const FAILED = "Coś poszło nie tak. Spróbuj ponownie.";

  it("go away when the next action starts", async () => {
    mocks.call.mockRejectedValueOnce(appError("not_found"));
    mocks.call.mockReturnValue(new Promise(() => {}));
    open();
    await loaded();
    await press("Opublikuj");
    expect(screen.getByText(FAILED)).toBeInTheDocument();
    await press("Opublikuj");
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
  });

  it("of a save go away when an action starts", async () => {
    open();
    await loaded();
    await press("Zapisz zmiany");
    await press("Opublikuj");
    expect(
      screen.queryByText("Nie ma zmian do zapisania."),
    ).not.toBeInTheDocument();
  });

  it("of an action go away on save", async () => {
    mocks.call.mockRejectedValueOnce(appError("not_found"));
    open();
    await loaded();
    await press("Opublikuj");
    await press("Zapisz zmiany");
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
  });

  it("do not include a confirmation left after a failure", async () => {
    mocks.call.mockRejectedValue(appError("not_found"));
    open();
    await loaded();
    await press("Odrzuć wpis");
    await press("Tak, odrzuć na zawsze");
    expect(screen.getByText(FAILED)).toBeInTheDocument();
    expect(queryButton("Anuluj")).not.toBeInTheDocument();
    expect(button("Odrzuć wpis")).toBeInTheDocument();
  });
});

describe("an entry that has ended", () => {
  it.each([
    ["pending", "Opublikuj"],
    ["archived", "Przywróć z archiwum"],
  ] as const)(
    "is explained when only the server sees it, from %s",
    async (status, name) => {
      mocks.call.mockRejectedValue(appError("invalid"));
      open(stored({ status, deadline: Date.UTC(2099, 0, 15, 12) }));
      await loaded();
      await press(name);
      const date = screen.getByLabelText("Termin zapisów lub zgłoszeń");
      expect(date).toHaveFocus();
      expect(date).toHaveAccessibleDescription(ENDED);
    },
  );

  it("marks the date that decides after someone else moved it", async () => {
    let reject: (error: unknown) => void;
    mocks.call.mockReturnValue(new Promise((_, fail) => (reject = fail)));
    const view = open(stored({ deadline: Date.UTC(2099, 0, 15, 12) }));
    await loaded();
    await press("Opublikuj");
    await view.live(stored({ endsAt: PAST, updatedAt: 2000 }));
    await act(() => {
      reject(appError("invalid"));
      return Promise.resolve();
    });
    const date = screen.getByLabelText("Data zakończenia");
    expect(date).toHaveFocus();
    expect(date).toHaveAccessibleDescription(ENDED);
  });

  it.each([
    ["Przenieś do archiwum", "archiveEntry"],
    ["Tak, wycofaj na zawsze", "withdrawEntry"],
  ])("can still be taken down: %s", async (name, mutation) => {
    open(stored({ status: "published", deadline: PAST }));
    await loaded();
    if (mutation === "withdrawEntry") {
      await chooseReason("Spam");
      await press("Wycofaj wpis");
    }
    await press(name);
    expect(mocks.call).toHaveBeenCalledWith(mutation, expect.anything());
  });

  it.each([
    ["pending", "Opublikuj"],
    ["archived", "Przywróć z archiwum"],
  ] as const)("is not sent from %s", async (status, name) => {
    open(stored({ status, deadline: PAST }));
    await loaded();
    await press(name);
    expect(mocks.call).not.toHaveBeenCalled();
    const date = screen.getByLabelText("Termin zapisów lub zgłoszeń");
    expect(date).toHaveFocus();
    expect(date).toHaveAccessibleDescription(ENDED);
  });

  it("is explained when it ended while the request was on its way", async () => {
    const deadline = Date.UTC(2099, 0, 15, 12);
    mocks.call.mockImplementation(() => {
      vi.spyOn(Date, "now").mockReturnValue(deadline + 1);
      return Promise.reject(appError("invalid"));
    });
    open(stored({ deadline }));
    await loaded();
    await press("Opublikuj");
    const date = screen.getByLabelText("Termin zapisów lub zgłoszeń");
    expect(date).toHaveFocus();
    expect(date).toHaveAccessibleDescription(ENDED);
  });
});

describe("unsaved changes", () => {
  it.each([
    ["pending", ["Opublikuj", "Odrzuć wpis"]],
    [
      "published",
      ["Przenieś do archiwum", "Archiwizuj jako odwołane", "Wycofaj wpis"],
    ],
    ["archived", ["Przywróć z archiwum", "Wycofaj wpis"]],
  ] as const)("disable every action on a %s entry", async (status, names) => {
    open(stored({ status }));
    await loaded();
    change("Tytuł", "Inny");
    for (const name of names) {
      expect(button(name)).toHaveAttribute("aria-disabled", "true");
      expect(button(name)).toHaveAccessibleDescription(
        expect.stringContaining(UNSAVED),
      );
      await press(name);
    }
    expect(mocks.call).not.toHaveBeenCalled();
    expect(queryButton("Anuluj")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Wybierz powód wycofania."),
    ).not.toBeInTheDocument();
  });

  it("enable the actions again once saved", async () => {
    open();
    await loaded();
    change("Tytuł", "Inny");
    await press("Zapisz zmiany");
    expect(screen.queryByText(UNSAVED)).not.toBeInTheDocument();
    expect(button("Opublikuj")).toHaveAttribute("aria-disabled", "false");
  });

  it("include a date that is half-typed without any event", async () => {
    open();
    await loaded();
    halfType("Data rozpoczęcia");
    await press("Opublikuj");
    expect(mocks.call).not.toHaveBeenCalled();
    expect(screen.getByText(UNSAVED)).toBeInTheDocument();
  });
});

describe.each([
  {
    status: "pending",
    ask: "Odrzuć wpis",
    confirm: "Tak, odrzuć na zawsze",
    warning: REJECT_WARNING,
    mutation: "rejectEntry",
    args: { entryId: "e1" },
    result: "Odrzucono wpis.",
    next: "rejected",
  },
  {
    status: "published",
    ask: "Wycofaj wpis",
    confirm: "Tak, wycofaj na zawsze",
    warning: WITHDRAW_WARNING,
    mutation: "withdrawEntry",
    args: { entryId: "e1", reason: "spam" },
    result: "Wycofano wpis.",
    next: "withdrawn",
  },
] as const)("$ask", (final) => {
  async function asked() {
    const view = open(stored({ status: final.status }));
    await loaded();
    if (final.status === "published") await chooseReason("Spam");
    await press(final.ask);
    return view;
  }
  const isAsked = () => queryButton(final.confirm) !== null;

  it("is sent only after confirming", async () => {
    const view = await asked();
    expect(mocks.call).not.toHaveBeenCalled();
    expect(button("Anuluj")).toHaveFocus();
    expect(button(final.confirm)).toHaveAccessibleDescription(final.warning);
    const answer = answerWith(
      view,
      stored({ status: final.next, updatedAt: 2000 }),
    );
    await press(final.confirm);
    await answer();
    expect(mocks.call).toHaveBeenCalledExactlyOnceWith(
      final.mutation,
      final.args,
    );
    expect(statusOf(final.result)).toHaveFocus();
  });

  it.each([
    ["the button", () => press("Anuluj")],
    ["Escape", () => user().keyboard("{Escape}")],
  ])("is backed out of by %s", async (_, backOut) => {
    await asked();
    await backOut();
    expect(isAsked()).toBe(false);
    expect(button(final.ask)).toHaveFocus();
    expect(mocks.call).not.toHaveBeenCalled();
  });

  it("is taken back when someone else changes the entry", async () => {
    const view = await asked();
    button(final.confirm).focus();
    await view.live(stored({ status: final.status, updatedAt: 2000 }));
    expect(isAsked()).toBe(false);
    expect(button(final.ask)).toHaveFocus();
  });

  it("is taken back by typing, and stays taken back", async () => {
    await asked();
    change("Tytuł", "Inny");
    change("Tytuł", "Nabór");
    expect(isAsked()).toBe(false);
  });

  it("is not confirmed by a double click on the first button", async () => {
    open(stored({ status: final.status }));
    await loaded();
    if (final.status === "published") await chooseReason("Spam");
    await user().dblClick(button(final.ask));
    expect(mocks.call).not.toHaveBeenCalled();
  });
});

describe("the reason for withdrawing", () => {
  it("cannot be changed while the request is on its way", async () => {
    mocks.call.mockReturnValue(new Promise(() => {}));
    open(stored({ status: "published" }));
    await loaded();
    await press("Przenieś do archiwum");
    expect(screen.getByLabelText("Powód wycofania")).toBeDisabled();
  });

  it("is required, and said on its field", async () => {
    open(stored({ status: "published" }));
    await loaded();
    await press("Wycofaj wpis");
    const reason = screen.getByLabelText("Powód wycofania");
    expect(reason).toHaveFocus();
    expect(reason).toHaveAccessibleDescription("Wybierz powód wycofania.");
    expect(queryButton("Tak, wycofaj na zawsze")).not.toBeInTheDocument();
  });

  it.each([
    ["Błąd", "error"],
    ["Prośba prawna", "legal"],
  ])("is sent as chosen: %s", async (label, reason) => {
    open(stored({ status: "archived" }));
    await loaded();
    await chooseReason(label);
    await press("Wycofaj wpis");
    await press("Tak, wycofaj na zawsze");
    expect(mocks.call).toHaveBeenCalledWith("withdrawEntry", {
      entryId: "e1",
      reason,
    });
  });

  it("is not confirmed by the second click of a double click", async () => {
    open(stored({ status: "published" }));
    await loaded();
    await chooseReason("Spam");
    await press("Wycofaj wpis");
    fireEvent.click(button("Tak, wycofaj na zawsze"), { detail: 2 });
    expect(mocks.call).not.toHaveBeenCalled();
  });

  it("asks again once it is changed", async () => {
    open(stored({ status: "published" }));
    await loaded();
    await chooseReason("Spam");
    await press("Wycofaj wpis");
    await chooseReason("Błąd");
    expect(queryButton("Tak, wycofaj na zawsze")).not.toBeInTheDocument();
  });
});

describe("someone else's change of status", () => {
  const MOVED = "Ktoś zmienił stan tego wpisu.";

  it.each([
    ["published", "Przenieś do archiwum", "archived"],
    ["pending", "Odrzuć wpis", "published"],
  ] as const)(
    "says why the button on a %s entry is gone",
    async (status, name, next) => {
      const view = open(stored({ status }));
      await loaded();
      button(name).focus();
      await view.live(stored({ status: next, updatedAt: 2000 }));
      expect(statusOf(MOVED)).toHaveFocus();
    },
  );

  it("is no longer mentioned after the next action", async () => {
    const view = open(stored({ status: "published" }));
    await loaded();
    button("Przenieś do archiwum").focus();
    await view.live(stored({ status: "archived", updatedAt: 2000 }));
    await press("Przywróć z archiwum");
    expect(screen.queryByText(MOVED)).not.toBeInTheDocument();
  });

  it("is not mentioned when no button was lost", async () => {
    const view = open(stored({ status: "published" }));
    await loaded();
    screen.getByRole("link", { name: "Wpisy" }).focus();
    await view.live(stored({ status: "archived", updatedAt: 2000 }));
    expect(screen.queryByText(MOVED)).not.toBeInTheDocument();
  });

  it("is not what one's own action is taken for", async () => {
    const view = open(stored({ status: "published" }));
    await loaded();
    mocks.call.mockReturnValue(new Promise(() => {}));
    await press("Przenieś do archiwum");
    await view.live(stored({ status: "archived", updatedAt: 2000 }));
    expect(screen.queryByText(MOVED)).not.toBeInTheDocument();
  });

  it("does not bring an earlier result back", async () => {
    const view = open();
    await loaded();
    const answer = answerWith(
      view,
      stored({ status: "published", updatedAt: 2000 }),
    );
    await press("Opublikuj");
    await answer();
    await view.live(stored({ status: "archived", updatedAt: 3000 }));
    await view.live(stored({ status: "published", updatedAt: 4000 }));
    expect(screen.queryByText("Opublikowano.")).not.toBeInTheDocument();
  });

  it("changes the actions and keeps the focus on the page", async () => {
    const view = open(stored({ status: "published" }));
    await loaded();
    button("Przenieś do archiwum").focus();
    await view.live(stored({ status: "archived", updatedAt: 2000 }));
    expect(button("Przywróć z archiwum")).toBeInTheDocument();
    expect(queryButton("Przenieś do archiwum")).not.toBeInTheDocument();
    expect(document.body).not.toHaveFocus();
  });

  it("leads to the note when the entry is closed", async () => {
    const view = open();
    await loaded();
    button("Opublikuj").focus();
    await view.live(stored({ status: "rejected", updatedAt: 2000 }));
    expect(
      statusOf("Ten wpis jest odrzucony i nie można go zmieniać."),
    ).toHaveFocus();
  });
});

describe("the history", () => {
  const history = () => screen.getByRole("region", { name: "Historia wpisu" });
  const rows = (count: number, last: "create" | "edit") =>
    Array.from({ length: count }, (_, index) => ({
      action: index === count - 1 ? last : ("edit" as const),
      at: 100_000 - index,
    }));

  it("lists the rows as given, with the reason and who did it", async () => {
    open(
      stored({
        history: [
          { action: "withdraw", at: 3000, reason: "legal" },
          { action: "publish", at: 2000, byEmail: "mod@example.org" },
          { action: "create", at: 1000 },
        ] as StoredEntry["history"],
      }),
    );
    await loaded();
    const items = within(history()).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toStrictEqual([
      expect.stringMatching(/^Wycofano \(Prośba prawna\) · [^·]+$/),
      expect.stringMatching(/^Opublikowano · .+ · mod@example\.org$/),
      expect.stringMatching(/^Utworzono wpis · [^·]+$/),
    ]);
  });

  it.each([
    [50, "edit", true],
    [50, "create", false],
    [49, "edit", false],
  ] as const)(
    "of %i rows ending in %s is said to be cut: %s",
    async (count, last, cut) => {
      const given = rows(count, last) as StoredEntry["history"];
      open(stored({ history: given }));
      await loaded();
      const note = within(history()).queryByText(/^Pokazano tylko/);
      expect(note !== null).toBe(cut);
    },
  );
});
