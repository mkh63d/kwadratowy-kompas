import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName, type FunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import { StrictMode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildRoutes, collectFeatures } from "../../app/router";
import type { StoredEntry } from "./editEntryModel";
import moderation from "./feature";

type Call = (args: unknown) => Promise<unknown>;

const mocks = vi.hoisted(() => ({
  role: "moderator",
  entries: new Map<string, StoredEntry | null | undefined>(),
  sponsoring: false,
  connected: true,
  update: vi.fn<(args: unknown) => Promise<unknown>>(),
  entryQueried: vi.fn(),
}));

vi.mock("convex/react", () => ({
  useConvexAuth: () => ({ isLoading: false, isAuthenticated: true }),
  useQuery: (query: FunctionReference<"query">, args: unknown) => {
    switch (getFunctionName(query)) {
      case "accounts/queries:me":
        return { role: mocks.role };
      case "switches/queries:publicState":
        return { sponsoring: mocks.sponsoring };
      default:
        mocks.entryQueried(args);
        return mocks.entries.get((args as { entryId: string }).entryId);
    }
  },
  useMutation: (): Call => mocks.update,
  useQueries: () => ({ ping: { ok: true } }),
  useConvexConnectionState: () => ({ isWebSocketConnected: mocks.connected }),
}));
vi.mock("../../routes/HomePage", () => ({
  HomePage: () => <h1>Home page</h1>,
}));

const CONFLICT =
  "Ktoś zmienił ten wpis w międzyczasie. Skopiuj swoje zmiany i odśwież stronę.";
const SAVED = "Zapisano zmiany.";
const NOTHING = "Nie ma zmian do zapisania.";

// 1 March 2027 is in winter time: Warsaw is UTC+1.
const warsaw = (day: number, hour: number, minute = 0, second = 0) =>
  Date.UTC(2027, 2, day, hour - 1, minute, second);

const stored = (patch: Partial<StoredEntry> = {}) =>
  ({
    _id: "e1",
    slug: "nabor",
    type: "konkurs",
    title: "Nabór",
    summary: "Krótko",
    tags: [],
    status: "published",
    sponsored: false,
    noCrosspost: false,
    noCrosspostLocked: false,
    sourceName: "example-scraper",
    updatedAt: 1000,
    history: [],
    ...patch,
  }) as StoredEntry;

const EVERYTHING = stored({
  body: "Pierwsza\r\nDruga",
  organizer: "  Fundacja  ",
  location: "Łódź",
  isOnline: true,
  url: "https://example.org/a",
  tags: ["ai", "start up"],
  stages: ["scale", "idea"],
  amountText: "do 5 tys.",
  amountMaxPln: 5000,
  cost: "free",
  // Seconds and the date-only times are not what the inputs show.
  deadline: warsaw(20, 23, 59, 30),
  sponsored: true,
  noCrosspost: true,
});

function open(entry: StoredEntry | null | undefined = stored(), id = "e1") {
  mocks.entries.set(id, entry);
  const path = `/panel/wpisy/${id}`;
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
  const refresh = () =>
    act(() =>
      router.navigate(router.state.location.pathname, {
        replace: true,
        state: Math.random(),
      }),
    );
  return {
    router,
    refresh,
    /** Someone else's change arriving through the live query. */
    live: async (next: StoredEntry) => {
      mocks.entries.set(id, next);
      await refresh();
    },
    ...view,
  };
}

const field = (label: string) => screen.getByLabelText(label);
const title = () => screen.findByLabelText("Tytuł");
const saveButton = () => screen.getByRole("button", { name: "Zapisz zmiany" });
const save = () => userEvent.setup().click(saveButton());
const change = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const tick = (label: string) => fireEvent.click(field(label));
const halfType = (label: string) => {
  Object.defineProperty(field(label), "validity", {
    value: { badInput: true },
    configurable: true,
  });
  fireEvent.keyUp(field(label), { key: "1" });
};
const sent = () =>
  (
    mocks.update.mock.lastCall as [
      { patch: Record<string, unknown>; expectedUpdatedAt: number },
    ]
  )[0];
const statusOf = (text: string | RegExp) =>
  screen.getByText(text).closest('[role="status"]');
const appError = (code: string) => new ConvexError({ code, message: "hidden" });

beforeEach(() => {
  vi.stubEnv("VITE_CONVEX_URL", "https://example.convex.cloud");
  mocks.role = "moderator";
  mocks.entries.clear();
  mocks.sponsoring = false;
  mocks.connected = true;
  mocks.update.mockResolvedValue(null);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("/panel/wpisy/:entryId", () => {
  it("is closed to a reader, who asks nothing", () => {
    mocks.role = "user";
    open();
    expect(screen.getByRole("main")).toHaveTextContent(
      "Potrzebna rola: moderator.",
    );
    expect(mocks.entryQueried).not.toHaveBeenCalled();
  });

  it("says that it is loading", async () => {
    open(undefined);
    expect(await screen.findByText("Wczytuję…")).toBeInTheDocument();
    expect(screen.queryByLabelText("Tytuł")).not.toBeInTheDocument();
  });

  it("says that there is no such entry and leads back to the list", async () => {
    open(null, "not-an-id");
    expect(
      await screen.findByText("Nie ma takiego wpisu."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Wróć do listy wpisów" }),
    ).toHaveAttribute("href", "/panel/wpisy");
    expect(mocks.entryQueried).toHaveBeenLastCalledWith({
      entryId: "not-an-id",
    });
  });

  it("shows the stored entry", async () => {
    open(EVERYTHING);
    expect(await title()).toHaveValue("Nabór");
    expect(field("Treść")).toHaveValue("Pierwsza\nDruga");
    expect(field("Tagi")).toHaveValue("ai, start up");
    expect(field("Termin zapisów lub zgłoszeń")).toHaveValue("2027-03-20");
    expect(field("Godzina terminu")).toHaveValue("");
    expect(field("Sponsorowane")).toBeChecked();
    expect(screen.getByRole("main")).toHaveTextContent(
      "Opublikowany · example-scraper",
    );
    const link = screen.getByRole("link", {
      name: /^Zobacz na stronie ?\(otwiera się w nowej karcie\)$/,
    });
    expect(link).toHaveAttribute("href", "/w/nabor");
    expect(link).toHaveAttribute("target", "_blank");
    // Alone on its line, so it needs the full touch target.
    expect(link).toHaveClass("link-block");
  });
});

describe("what is sent", () => {
  it("is nothing when nothing was changed", async () => {
    open(EVERYTHING);
    await title();
    await save();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(statusOf(NOTHING)).toBeInTheDocument();
  });

  it("is nothing when a change was taken back", async () => {
    open(EVERYTHING);
    await title();
    change("Tytuł", "Inny");
    change("Tytuł", "Nabór");
    tick("Pomysł");
    tick("Pomysł");
    await save();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("is only the changed field, not what the form shows differently", async () => {
    open(EVERYTHING);
    await title();
    change("Tytuł", "Inny");
    await save();
    expect(mocks.update).toHaveBeenCalledExactlyOnceWith({
      entryId: "e1",
      expectedUpdatedAt: 1000,
      patch: { title: "Inny" },
    });
  });

  it("is `null` or an empty value for every emptied field", async () => {
    open(EVERYTHING);
    await title();
    for (const label of [
      "Treść",
      "Organizator",
      "Miejsce",
      "Link do strony organizatora",
      "Tagi",
      "Kwota (opis)",
      "Maksymalna kwota w złotych",
      "Koszt udziału",
      "Termin zapisów lub zgłoszeń",
    ]) {
      change(label, "");
    }
    tick("Online");
    tick("Pomysł");
    tick("Skalowanie");
    tick("Sponsorowane");
    tick("Nie przekazuj dalej na inne serwery Discord");
    await save();
    expect(sent().patch).toStrictEqual({
      body: null,
      organizer: null,
      location: null,
      isOnline: null,
      url: null,
      tags: [],
      stages: null,
      amountText: null,
      amountMaxPln: null,
      cost: null,
      deadline: null,
      sponsored: false,
      noCrosspost: false,
    });
  });

  it("is the new moment of a retyped date", async () => {
    open(EVERYTHING);
    await title();
    change("Godzina terminu", "12:00");
    await save();
    expect(sent().patch).toStrictEqual({ deadline: warsaw(20, 12) });
  });

  it("checks the dates nobody retyped against their stored moments", async () => {
    open(
      stored({
        type: "event",
        // 02:50 summer time, then 02:10 winter time: 20 minutes later.
        startsAt: Date.UTC(2027, 9, 31, 0, 50),
        endsAt: Date.UTC(2027, 9, 31, 1, 10),
      }),
    );
    await title();
    change("Tytuł", "Inny");
    await save();
    expect(sent().patch).toStrictEqual({ title: "Inny" });
  });

  it("keeps a bad value on its field and focuses it", async () => {
    open();
    await title();
    change("Tytuł", "");
    await save();
    expect(field("Tytuł")).toHaveFocus();
    expect(field("Tytuł")).toHaveAccessibleDescription("Podaj tytuł.");
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("is nothing while a date is half-typed", async () => {
    const view = open();
    await title();
    halfType("Data rozpoczęcia");
    await view.live(stored({ title: "Cudzy", updatedAt: 2000 }));
    expect(field("Tytuł")).toHaveValue("Nabór");
    await save();
    expect(field("Data rozpoczęcia")).toHaveAccessibleDescription(
      "Uzupełnij datę do końca.",
    );
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("does not go out on Enter", async () => {
    open();
    await title();
    await userEvent.setup().type(field("Tytuł"), "!{Enter}");
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe("live data", () => {
  it("is followed by a form without unsaved changes", async () => {
    const view = open();
    await title();
    await view.live(stored({ title: "Cudzy", updatedAt: 2000 }));
    expect(field("Tytuł")).toHaveValue("Cudzy");
    change("Streszczenie", "Moje");
    await save();
    expect(sent()).toStrictEqual({
      entryId: "e1",
      expectedUpdatedAt: 2000,
      patch: { summary: "Moje" },
    });
  });

  it("leaves typed text and the version it started from", async () => {
    mocks.update.mockRejectedValue(appError("conflict"));
    const view = open();
    await title();
    change("Streszczenie", "Moje");
    await view.live(stored({ title: "Cudzy", updatedAt: 2000 }));
    expect(field("Tytuł")).toHaveValue("Nabór");
    await save();
    expect(sent()).toStrictEqual({
      entryId: "e1",
      expectedUpdatedAt: 1000,
      patch: { summary: "Moje" },
    });
    expect(field("Streszczenie")).toHaveValue("Moje");
    expect(statusOf(CONFLICT)).toHaveFocus();
  });

  it("is followed again once the changes are taken back", async () => {
    const view = open();
    await title();
    change("Streszczenie", "Moje");
    await view.live(stored({ title: "Cudzy", updatedAt: 2000 }));
    change("Streszczenie", "Krótko");
    expect(field("Tytuł")).toHaveValue("Cudzy");
  });

  it("is followed after a save, which the next save starts from", async () => {
    const view = open();
    await title();
    change("Tytuł", "Inny");
    await save();
    expect(statusOf(SAVED)).toBeInTheDocument();
    expect(saveButton()).toHaveFocus();
    await view.live(stored({ title: "Zapisany", updatedAt: 3000 }));
    expect(field("Tytuł")).toHaveValue("Zapisany");
    await view.live(stored({ title: "Zapisany", updatedAt: 4000 }));
    change("Streszczenie", "Moje");
    expect(screen.queryByText(SAVED)).not.toBeInTheDocument();
    await save();
    expect(sent().expectedUpdatedAt).toBe(4000);
  });

  it("does not carry typed text over to another entry", async () => {
    const view = open();
    await title();
    change("Tytuł", "Moje");
    mocks.entries.set("e2", stored({ _id: "e2" as never, title: "Drugi" }));
    await act(() => view.router.navigate("/panel/wpisy/e2"));
    expect(field("Tytuł")).toHaveValue("Drugi");
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });
});

describe("the date-only rule", () => {
  const dayOnly = stored({ startsAt: warsaw(1, 0) });

  it("fills in the end when the type becomes an event, and takes it back", async () => {
    open(dayOnly);
    await title();
    await userEvent.setup().selectOptions(field("Rodzaj"), "Wydarzenie");
    expect(field("Data zakończenia")).toHaveValue("2027-03-01");
    await userEvent.setup().selectOptions(field("Rodzaj"), "Konkurs");
    expect(field("Data zakończenia")).toHaveValue("");
    await save();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("sends the end when only the type was changed", async () => {
    open(dayOnly);
    await title();
    await userEvent.setup().selectOptions(field("Rodzaj"), "Wydarzenie");
    await save();
    expect(sent().patch).toStrictEqual({
      type: "event",
      endsAt: warsaw(1, 23, 59),
    });
  });

  it("fills in a missing end when something else is saved", async () => {
    mocks.update.mockRejectedValue(appError("conflict"));
    open(stored({ type: "event", startsAt: warsaw(1, 0) }));
    await title();
    expect(field("Data zakończenia")).toHaveValue("");
    await save();
    expect(mocks.update).not.toHaveBeenCalled();
    change("Tytuł", "Inny");
    await save();
    expect(sent().patch).toStrictEqual({
      title: "Inny",
      endsAt: warsaw(1, 23, 59),
    });
    expect(field("Data zakończenia")).toHaveValue("2027-03-01");
  });
});

describe("the checkboxes", () => {
  const sponsored = stored({ sponsored: true });

  it("saves a sponsored entry while sponsoring is off", async () => {
    open(sponsored);
    await title();
    change("Tytuł", "Inny");
    await save();
    expect(sent().patch).toStrictEqual({ title: "Inny" });
  });

  it("can untick and tick again while sponsoring is off", async () => {
    open(sponsored);
    await title();
    tick("Sponsorowane");
    expect(field("Sponsorowane")).not.toBeChecked();
    tick("Sponsorowane");
    await save();
    expect(mocks.update).not.toHaveBeenCalled();
    tick("Sponsorowane");
    await save();
    expect(sent().patch).toStrictEqual({ sponsored: false });
  });

  it("offers no sponsoring to an unsponsored entry while it is off", async () => {
    open();
    await title();
    expect(screen.queryByLabelText("Sponsorowane")).not.toBeInTheDocument();
  });

  it("sends a new tick while sponsoring is on", async () => {
    mocks.sponsoring = true;
    open();
    await title();
    tick("Sponsorowane");
    await save();
    expect(sent().patch).toStrictEqual({ sponsored: true });
  });

  it("keeps the typed text and tick when sponsoring is switched off", async () => {
    mocks.sponsoring = true;
    const view = open();
    await title();
    change("Tytuł", "Inny");
    tick("Sponsorowane");
    mocks.sponsoring = false;
    await view.live(stored());
    expect(field("Tytuł")).toHaveValue("Inny");
    expect(field("Sponsorowane")).toBeChecked();
    await save();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("never sends a locked noCrosspost", async () => {
    open(stored({ noCrosspost: false, noCrosspostLocked: true }));
    await title();
    const box = field("Nie przekazuj dalej na inne serwery Discord");
    expect(box).toBeChecked();
    expect(box).toBeDisabled();
    change("Tytuł", "Inny");
    await save();
    expect(sent().patch).toStrictEqual({ title: "Inny" });
  });

  it("drops a tick made before the lock arrived", async () => {
    const view = open();
    await title();
    tick("Nie przekazuj dalej na inne serwery Discord");
    await view.live(stored({ noCrosspostLocked: true }));
    await save();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(statusOf(NOTHING)).toBeInTheDocument();
  });
});

describe("saving", () => {
  it.each([
    ["conflict", CONFLICT],
    [
      "forbidden",
      "Nie masz uprawnień do tej strony. Potrzebna rola: moderator.",
    ],
    ["invalid", "Coś poszło nie tak. Spróbuj ponownie."],
    ["switch_off", "Coś poszło nie tak. Spróbuj ponownie."],
  ])("keeps the text after %s", async (code, message) => {
    mocks.update.mockRejectedValue(appError(code));
    open();
    await title();
    change("Tytuł", "Inny");
    await save();
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.queryByText("hidden")).not.toBeInTheDocument();
    expect(field("Tytuł")).toHaveValue("Inny");
    expect(screen.queryByText(SAVED)).not.toBeInTheDocument();
  });

  it("sends once, locks the form and says that it waits for the network", async () => {
    mocks.update.mockReturnValue(new Promise(() => {}));
    const view = open();
    await title();
    change("Tytuł", "Inny");
    const user = userEvent.setup();
    await user.dblClick(saveButton());
    expect(mocks.update).toHaveBeenCalledOnce();
    expect(field("Tytuł")).toBeDisabled();
    expect(saveButton()).toHaveAttribute("aria-busy", "true");
    mocks.connected = false;
    await view.refresh();
    expect(
      screen.getByText(
        "Brak połączenia. Zapis wciąż czeka i dokończy się po powrocie sieci. Nie zamykaj ani nie odświeżaj tej strony.",
      ),
    ).toBeInTheDocument();
  });
});

describe("an entry that is over", () => {
  it.each([
    ["rejected", "Ten wpis jest odrzucony i nie można go zmieniać."],
    ["withdrawn", "Ten wpis jest wycofany i nie można go zmieniać."],
  ] as const)("is read-only when %s", async (status, note) => {
    open(stored({ status }));
    expect(await title()).toBeDisabled();
    expect(statusOf(note)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Zapisz zmiany" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Zobacz na stronie/ }),
    ).not.toBeInTheDocument();
  });

  it.each(["pending", "archived"] as const)(
    "is not one that is %s",
    async (status) => {
      open(stored({ status }));
      expect(await title()).toBeEnabled();
      expect(saveButton()).toBeInTheDocument();
    },
  );

  it("points to the entry it was merged into", async () => {
    open(
      stored({
        status: "withdrawn",
        mergedInto: { _id: "e9" as never, title: "Ten właściwy" },
      }),
    );
    await title();
    const link = screen.getByRole("link", {
      name: /^Ten właściwy ?\(otwiera się w nowej karcie\)$/,
    });
    expect(link).toHaveAttribute("href", "/panel/wpisy/e9");
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("takes the focus from a form that someone else closed", async () => {
    const view = open();
    (await title()).focus();
    await view.live(stored({ status: "rejected", updatedAt: 2000 }));
    expect(statusOf(/jest odrzucony/)).toHaveFocus();
  });

  it("leaves typed text usable and lets the server refuse it", async () => {
    mocks.update.mockRejectedValue(appError("conflict"));
    const view = open();
    await title();
    change("Tytuł", "Moje");
    await view.live(stored({ status: "withdrawn", updatedAt: 2000 }));
    expect(field("Tytuł")).toBeEnabled();
    expect(field("Tytuł")).toHaveValue("Moje");
    await save();
    expect(screen.getByText(CONFLICT)).toBeInTheDocument();
  });
});

describe("the source item", () => {
  const item = (patch: object) =>
    stored({
      rawItem: {
        _id: "raw1" as never,
        state: "processed",
        sourceName: "example-scraper",
        excerpt: "<img src=x onerror=alert(1)>",
        url: "javascript:alert(1)",
        receivedAt: Date.UTC(2027, 0, 1),
        postedAt: undefined,
        discardReason: undefined,
        erased: false,
        ...patch,
      },
    });

  it("is shown as text, with an unsafe address unlinked", async () => {
    const { container } = open(item({}));
    await title();
    expect(
      screen.getByText("<img src=x onerror=alert(1)>"),
    ).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("javascript:alert(1)").closest("a")).toBeNull();
  });

  it("says when its text was erased", async () => {
    open(item({ erased: true, excerpt: "", url: undefined }));
    await title();
    expect(
      screen.getByText("Treść tej pozycji została usunięta."),
    ).toBeInTheDocument();
  });
});

describe("a one-day event", () => {
  const oneDay = stored({
    type: "event",
    startsAt: warsaw(10, 0),
    endsAt: warsaw(10, 23, 59),
  });

  it.each([5, 15])("moves its end with the start to %i March", async (day) => {
    open(oneDay);
    await title();
    change("Data rozpoczęcia", `2027-03-${String(day).padStart(2, "0")}`);
    await save();
    expect(sent().patch).toStrictEqual({
      startsAt: warsaw(day, 0),
      endsAt: warsaw(day, 23, 59),
    });
  });

  it("drops the end of the day once the start gets a time", async () => {
    open(oneDay);
    await title();
    change("Godzina rozpoczęcia", "18:00");
    expect(field("Data zakończenia")).toHaveValue("");
    await save();
    expect(sent().patch).toStrictEqual({
      startsAt: warsaw(10, 18),
      endsAt: null,
    });
  });

  it("sends nothing when untouched", async () => {
    open(oneDay);
    await title();
    await save();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it.each([
    ["an end on a later day", { endsAt: warsaw(12, 23, 59) }],
    ["an end with a time", { endsAt: warsaw(10, 18) }],
    ["a call", { type: "konkurs" as const }],
  ])("is not what %s is", async (_, patch) => {
    open(stored({ ...oneDay, ...patch }));
    await title();
    change("Data rozpoczęcia", "2027-03-05");
    await save();
    expect(sent().patch).toStrictEqual({ startsAt: warsaw(5, 0) });
  });
});

describe("the version a save starts from", () => {
  it("stays after typing on past someone else's change", async () => {
    const view = open();
    await title();
    change("Streszczenie", "Moje");
    await view.live(stored({ title: "Cudzy", updatedAt: 2000 }));
    change("Streszczenie", "Moje dalej");
    await save();
    expect(sent().expectedUpdatedAt).toBe(1000);
  });

  it("stays for a second save after a conflict", async () => {
    mocks.update.mockRejectedValue(appError("conflict"));
    const view = open();
    await title();
    change("Streszczenie", "Moje");
    await view.live(stored({ title: "Cudzy", updatedAt: 2000 }));
    await save();
    await save();
    expect(mocks.update).toHaveBeenCalledTimes(2);
    expect(sent().expectedUpdatedAt).toBe(1000);
  });

  it("is also the one unchanged dates are checked against", async () => {
    const view = open(
      stored({
        type: "event",
        startsAt: Date.UTC(2027, 9, 31, 0, 50),
        endsAt: Date.UTC(2027, 9, 31, 1, 10),
      }),
    );
    await title();
    change("Tytuł", "Inny");
    await view.live(stored({ type: "event", updatedAt: 2000 }));
    await save();
    expect(sent().patch).toStrictEqual({ title: "Inny" });
  });

  it("keeps the sponsored tick that someone else removed", async () => {
    const view = open(stored({ sponsored: true }));
    await title();
    change("Tytuł", "Inny");
    await view.live(stored({ updatedAt: 2000 }));
    await save();
    expect(sent().patch).toStrictEqual({ title: "Inny" });
  });
});

describe("start and end", () => {
  const timed = stored({
    type: "event",
    startsAt: warsaw(1, 10),
    endsAt: warsaw(2, 12),
  });

  it.each([
    ["Data rozpoczęcia", "2027-03-02", { startsAt: warsaw(2, 10) }],
    ["Godzina rozpoczęcia", "11:00", { startsAt: warsaw(1, 11) }],
    ["Data zakończenia", "2027-03-03", { endsAt: warsaw(3, 12) }],
    ["Godzina zakończenia", "13:00", { endsAt: warsaw(2, 13) }],
  ])("saves a change of %s", async (label, value, patch) => {
    open(timed);
    await title();
    change(label, value);
    await save();
    expect(sent().patch).toStrictEqual(patch);
  });

  it("hides only the time that stands for no time", async () => {
    open(stored({ startsAt: warsaw(1, 23, 59), endsAt: warsaw(2, 0) }));
    await title();
    expect(field("Godzina rozpoczęcia")).toHaveValue("23:59");
    expect(field("Godzina zakończenia")).toHaveValue("00:00");
  });
});

describe("line breaks", () => {
  it.each(["Streszczenie", "Treść"])(
    "are no change in %s once retyped",
    async (label) => {
      open(stored({ summary: "Raz\r\nDwa", body: "Raz\r\nDwa" }));
      await title();
      change(label, "Inne");
      change(label, "Raz\nDwa");
      await save();
      expect(mocks.update).not.toHaveBeenCalled();
    },
  );
});

describe("what is left behind", () => {
  const clearHalfTyped = (label: string) =>
    Object.defineProperty(field(label), "validity", {
      value: { badInput: false },
    });

  it("sends nothing when a half-typed date was cleared without a key", async () => {
    open(stored({ type: "event", startsAt: warsaw(1, 0) }));
    await title();
    halfType("Termin zapisów lub zgłoszeń");
    clearHalfTyped("Termin zapisów lub zgłoszeń");
    await save();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(statusOf(NOTHING)).toBeInTheDocument();
  });

  it("removes the note of an earlier save attempt", async () => {
    open();
    await title();
    await save();
    halfType("Data rozpoczęcia");
    await save();
    expect(screen.queryByText(NOTHING)).not.toBeInTheDocument();
  });

  it("removes the old message while saving again", async () => {
    mocks.update.mockRejectedValueOnce(appError("conflict"));
    mocks.update.mockReturnValue(new Promise(() => {}));
    open();
    await title();
    change("Tytuł", "Inny");
    await save();
    await save();
    expect(screen.queryByText(CONFLICT)).not.toBeInTheDocument();
  });

  it("removes a field error once the change is taken back", async () => {
    open();
    await title();
    change("Tytuł", "");
    await save();
    change("Tytuł", "Nabór");
    expect(field("Tytuł")).not.toHaveAttribute("aria-invalid", "true");
  });

  it("leaves the focus where it is when the form closes", async () => {
    const view = open();
    await title();
    const elsewhere = screen.getByRole("link", { name: "Wpisy" });
    elsewhere.focus();
    await view.live(stored({ status: "rejected", updatedAt: 2000 }));
    expect(elsewhere).toHaveFocus();
  });
});
