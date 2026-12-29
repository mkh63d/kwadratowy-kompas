import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName, type FunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import { StrictMode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import { buildRoutes, collectFeatures } from "../../app/router";
import { fromWarsawInput } from "../../lib/dates";
import type { StoredEntry } from "./editEntryModel";
import moderation from "./feature";

type Mocks = {
  entry: unknown;
  targets: Map<string, unknown>;
  found: unknown;
  sponsoring: boolean;
  connected: boolean;
  searched: Mock<(args: unknown) => void>;
  call: Mock<(name: string, args: unknown) => Promise<unknown>>;
};

const mocks = vi.hoisted((): Mocks => ({
  entry: undefined,
  targets: new Map(),
  found: [],
  sponsoring: false,
  connected: true,
  searched: vi.fn<(args: unknown) => void>(),
  call: vi.fn<(name: string, args: unknown) => Promise<unknown>>(),
}));

vi.mock("convex/react", () => ({
  useConvexAuth: () => ({ isLoading: false, isAuthenticated: true }),
  useQuery: (query: FunctionReference<"query">, args: unknown) => {
    const name = getFunctionName(query);
    if (name === "accounts/queries:me") return { role: "moderator" };
    if (name === "switches/queries:publicState") {
      return { sponsoring: mocks.sponsoring };
    }
    if (args === "skip") return undefined;
    if (name === "moderation/queries:searchEntries") {
      mocks.searched(args);
      return mocks.found;
    }
    const { entryId } = args as { entryId: string };
    return entryId === "e1" ? mocks.entry : mocks.targets.get(entryId);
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
const PAST_MESSAGE = "Podaj termin z przyszłości.";

const at = (date: string, time = "") => {
  const parsed = fromWarsawInput({ date, time }, "end");
  if (!parsed.ok) throw new Error(date);
  return parsed.timestamp;
};
const LATER = at("2090-05-10");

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

const other = (patch: Partial<StoredEntry> = {}) =>
  stored({
    _id: "e2" as StoredEntry["_id"],
    title: "Nabór wiosenny",
    deadline: LATER,
    ...patch,
  });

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
  const refresh = () =>
    act(() =>
      router.navigate("/panel/wpisy/e1", {
        replace: true,
        state: Math.random(),
      }),
    );
  return {
    refresh,
    live: async (next: StoredEntry) => {
      mocks.entry = next;
      await refresh();
    },
  };
}

const user = () => userEvent.setup();
const button = (name: string) => screen.getByRole("button", { name });
const queryButton = (name: string) => screen.queryByRole("button", { name });
const press = (name: string) => user().click(button(name));
const field = (label: string) => screen.getByLabelText(label);
const change = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const loaded = () => screen.findByLabelText("Tytuł");
const statusOf = (text: string | RegExp) =>
  screen.getByText(text).closest('[role="status"]');
const appError = (code: string) => new ConvexError({ code, message: "hidden" });

const DATE = "Wyróżnij do dnia";
const TIME = "Godzina końca wyróżnienia";
const SEARCH = "Szukaj wpisu, który zostaje";
const MERGE = "Scal z wybranym wpisem";
const CONFIRM = "Tak, scal na zawsze";

async function choose(target: StoredEntry = other()) {
  mocks.found = [target];
  mocks.targets.set(target._id, target);
  change(SEARCH, "nabór");
  await user().click(
    await screen.findByRole("radio", { name: new RegExp(target.title) }),
  );
}

async function merge() {
  await press(MERGE);
  await press(CONFIRM);
}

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

beforeAll(async () => {
  await import("./EntryPage");
}, 30_000);

beforeEach(() => {
  vi.stubEnv("VITE_CONVEX_URL", "https://example.convex.cloud");
  mocks.targets.clear();
  mocks.found = [];
  mocks.sponsoring = false;
  mocks.connected = true;
  mocks.call.mockResolvedValue(null);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("featuring", () => {
  it.each(["pending", "archived", "rejected", "withdrawn"] as const)(
    "is not offered for a %s entry",
    async (status) => {
      open(stored({ status }));
      await loaded();
      expect(queryButton("Wyróżnij")).not.toBeInTheDocument();
    },
  );

  it.each([
    ["2090-05-10", "", at("2090-05-10")],
    ["2090-05-10", "12:30", at("2090-05-10", "12:30")],
  ])("sends %s %j as a Warsaw time", async (date, time, until) => {
    const view = open();
    await loaded();
    change(DATE, date);
    change(TIME, time);
    const answer = answerWith(
      view,
      stored({ featuredUntil: until, updatedAt: 2000 }),
    );
    await press("Wyróżnij");
    await answer();
    expect(mocks.call).toHaveBeenCalledExactlyOnceWith("setFeatured", {
      entryId: "e1",
      until,
    });
    expect(statusOf(/^Wyróżniono wpis do 10 maja 2090/)).toHaveFocus();
  });

  it.each([
    ["", "", DATE, "Podaj datę."],
    ["", "12:00", DATE, "Podaj datę."],
    ["2020-01-01", "", DATE, PAST_MESSAGE],
    ["2101-01-01", "", DATE, "Podaj poprawną datę z lat 2000–2100."],
    ["2027-03-28", "02:30", TIME, /Ta godzina nie istnieje/],
  ])("refuses %j %j", async (date, time, label, message) => {
    open();
    await loaded();
    change(DATE, date);
    change(TIME, time);
    await press("Wyróżnij");
    expect(field(label)).toHaveAccessibleDescription(
      expect.stringMatching(message),
    );
    expect(field(label)).toHaveFocus();
    expect(mocks.call).not.toHaveBeenCalled();
  });

  it("takes the date error away while the person types", async () => {
    open();
    await loaded();
    await press("Wyróżnij");
    change(DATE, "2090-05-10");
    expect(field(DATE)).not.toHaveAccessibleDescription("Podaj datę.");
    expect(field(DATE)).not.toHaveAttribute("aria-invalid", "true");
  });

  it("does not take a half-typed date for an empty one", async () => {
    open();
    await loaded();
    Object.defineProperty(field(DATE), "validity", {
      value: { badInput: true },
    });
    await press("Wyróżnij");
    expect(field(DATE)).toHaveAccessibleDescription("Uzupełnij datę do końca.");
    expect(mocks.call).not.toHaveBeenCalled();
  });

  it("shows until when, and changes and ends it", async () => {
    const view = open(stored({ featuredUntil: LATER }));
    await loaded();
    expect(screen.getByText(/Wyróżniony do/)).toHaveTextContent("10 maja 2090");
    change(DATE, "2090-06-01");
    await press("Zmień termin wyróżnienia");
    expect(mocks.call).toHaveBeenLastCalledWith("setFeatured", {
      entryId: "e1",
      until: at("2090-06-01"),
    });
    const answer = answerWith(view, stored({ updatedAt: 2000 }));
    await press("Zakończ wyróżnienie");
    await answer();
    expect(mocks.call).toHaveBeenLastCalledWith("setFeatured", {
      entryId: "e1",
      until: null,
    });
    expect(statusOf("Zakończono wyróżnienie.")).toHaveFocus();
    expect(queryButton("Zakończ wyróżnienie")).not.toBeInTheDocument();
  });

  it("does not call a past time current", async () => {
    open(stored({ featuredUntil: at("2020-01-01") }));
    await loaded();
    expect(
      screen.getByText("Ten wpis nie jest teraz wyróżniony."),
    ).toBeInTheDocument();
    expect(queryButton("Zakończ wyróżnienie")).not.toBeInTheDocument();
  });

  it("keeps the focus when someone else ends it", async () => {
    const view = open(stored({ featuredUntil: LATER }));
    await loaded();
    button("Zakończ wyróżnienie").focus();
    await view.live(stored({ updatedAt: 2000 }));
    expect(button("Wyróżnij")).toHaveFocus();
  });

  // A focused control that stays would get the focus back from React itself.
  it("takes no focus when someone else ends it and nothing has it", async () => {
    const view = open(stored({ featuredUntil: LATER }));
    await loaded();
    (document.activeElement as HTMLElement).blur();
    await view.live(stored({ updatedAt: 2000 }));
    expect(document.body).toHaveFocus();
  });

  it.each([
    ["invalid", PAST_MESSAGE],
    ["conflict", /Ktoś zmienił ten wpis w międzyczasie/],
    ["not_found", "Coś poszło nie tak. Spróbuj ponownie."],
  ])("explains %s", async (code, message) => {
    open();
    await loaded();
    mocks.call.mockRejectedValueOnce(appError(code));
    change(DATE, "2090-05-10");
    await press("Wyróżnij");
    expect(statusOf(message)).toHaveFocus();
  });

  it("sends one request for a double click", async () => {
    open();
    await loaded();
    mocks.call.mockReturnValue(new Promise(() => {}));
    change(DATE, "2090-05-10");
    await user().dblClick(button("Wyróżnij"));
    expect(mocks.call).toHaveBeenCalledOnce();
  });
});

describe("unsaved changes", () => {
  it("turn featuring and merging off, with the note", async () => {
    open(stored({ featuredUntil: LATER }));
    await loaded();
    await choose();
    await press(MERGE);
    change("Tytuł", "Inny");
    expect(queryButton(CONFIRM)).not.toBeInTheDocument();
    change(DATE, "2090-05-10");
    for (const name of [
      "Zmień termin wyróżnienia",
      "Zakończ wyróżnienie",
      MERGE,
    ]) {
      expect(button(name)).toHaveAttribute("aria-disabled", "true");
      expect(button(name)).toHaveAccessibleDescription(
        expect.stringContaining(UNSAVED),
      );
      await press(name);
    }
    expect(queryButton(CONFIRM)).not.toBeInTheDocument();
    expect(mocks.call).not.toHaveBeenCalled();
  });
});

describe("the merge search", () => {
  it.each(["pending", "rejected", "withdrawn"] as const)(
    "is not offered for a %s entry",
    async (status) => {
      open(stored({ status }));
      await loaded();
      expect(screen.queryByLabelText(SEARCH)).not.toBeInTheDocument();
    },
  );

  it("is offered for an archived entry", async () => {
    open(stored({ status: "archived" }));
    await loaded();
    expect(field(SEARCH)).toBeInTheDocument();
  });

  it("waits for a pause in typing", async () => {
    open();
    await loaded();
    vi.useFakeTimers();
    change(SEARCH, "na");
    act(() => void vi.advanceTimersByTime(299));
    change(SEARCH, " nabór ");
    act(() => void vi.advanceTimersByTime(299));
    expect(mocks.searched).not.toHaveBeenCalled();
    expect(screen.getByText("Szukam…")).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(1));
    expect(mocks.searched).toHaveBeenLastCalledWith({
      query: "nabór",
      limit: 20,
    });
  });

  it("tells similar entries apart and never offers the open one", async () => {
    open();
    await loaded();
    mocks.found = [
      stored(),
      other(),
      other({
        _id: "e3" as StoredEntry["_id"],
        status: "pending",
        type: "event",
        deadline: undefined,
      }),
    ];
    change(SEARCH, "nabór");
    const radios = await screen.findAllByRole("radio");
    expect(radios).toHaveLength(2);
    expect(radios[0]).toHaveAccessibleName(
      "Nabór wiosenny Opublikowany · Konkurs · Do 10 maja 2090 · example-scraper",
    );
    expect(radios[1]).toHaveAccessibleName(
      "Nabór wiosenny Szkic · Wydarzenie · Bez terminu · example-scraper",
    );
    expect(statusOf("Znalezione wpisy: 2.")).not.toBeNull();
  });

  it("says that nothing was found", async () => {
    open();
    await loaded();
    mocks.found = [stored()];
    change(SEARCH, "nabór");
    expect(await screen.findByText(/Nic nie znaleźliśmy/)).toBeInTheDocument();
  });
});

describe("merging", () => {
  it("asks for a target first", async () => {
    open();
    await loaded();
    await press(MERGE);
    expect(field(SEARCH)).toHaveFocus();
    expect(field(SEARCH)).toHaveAccessibleDescription(
      "Wyszukaj i wybierz wpis, który zostaje.",
    );
    expect(queryButton(CONFIRM)).not.toBeInTheDocument();
  });

  it("says what stays, what goes and that it is final, then merges", async () => {
    const view = open();
    await loaded();
    await choose();
    await press(MERGE);
    expect(mocks.call).not.toHaveBeenCalled();
    const description = expect.stringMatching(
      /nie da się cofnąć.*Zostaje: „Nabór wiosenny”.*Znika: „Nabór”/,
    ) as string;
    expect(button(CONFIRM)).toHaveAccessibleDescription(description);
    expect(screen.queryByText(/^Uwaga/)).not.toBeInTheDocument();
    const answer = answerWith(
      view,
      stored({ status: "withdrawn", updatedAt: 2000 }),
    );
    await press(CONFIRM);
    await answer();
    expect(mocks.call).toHaveBeenCalledExactlyOnceWith("mergeEntries", {
      duplicateId: "e1",
      targetId: "e2",
    });
    expect(statusOf("Scalono wpisy.")).toHaveFocus();
    expect(screen.queryByText(/^Uwaga/)).not.toBeInTheDocument();
  });

  it("keeps the choice when the search changes", async () => {
    open();
    await loaded();
    await choose();
    mocks.found = [];
    change(SEARCH, "inne");
    expect(await screen.findByText(/Nic nie znaleźliśmy/)).toBeInTheDocument();
    await merge();
    expect(mocks.call).toHaveBeenCalledOnce();
  });

  it.each([
    ["published", { status: "pending" }, "jest szkicem"],
    ["published", { status: "archived" }, "jest w archiwum"],
    ["published", { deadline: at("2020-01-01") }, "ma już minione daty"],
    ["published", { sponsored: true }, "jest sponsorowany"],
    ["archived", { status: "pending" }, "jest szkicem"],
    ["archived", { sponsored: true }, "jest sponsorowany"],
  ] as const)(
    "warns before the confirmation: %s into %j",
    async (status, patch, reason) => {
      open(stored({ status }));
      await loaded();
      await choose(other(patch));
      expect(screen.getByText(/^Uwaga/)).toHaveTextContent(reason);
      expect(queryButton(CONFIRM)).not.toBeInTheDocument();
    },
  );

  it.each([
    ["published", {}],
    ["archived", { status: "archived" }],
    ["archived", { deadline: at("2020-01-01") }],
  ] as const)("does not warn: %s into %j", async (status, patch) => {
    open(stored({ status }));
    await loaded();
    await choose(other(patch));
    expect(screen.getByText(/^Zostaje/)).toBeInTheDocument();
    expect(screen.queryByText(/^Uwaga/)).not.toBeInTheDocument();
  });

  it("does not warn about a sponsored target while sponsoring is on", async () => {
    mocks.sponsoring = true;
    open();
    await loaded();
    await choose(other({ sponsored: true }));
    expect(screen.queryByText(/^Uwaga/)).not.toBeInTheDocument();
  });

  it("takes the confirmation back when the target changes", async () => {
    const view = open();
    await loaded();
    await choose();
    await press(MERGE);
    mocks.targets.set("e2", other({ status: "archived", updatedAt: 2000 }));
    await view.refresh();
    expect(queryButton(CONFIRM)).not.toBeInTheDocument();
    expect(screen.getByText(/^Uwaga/)).toHaveTextContent("jest w archiwum");
  });

  it("drops a target that can no longer be used", async () => {
    const view = open();
    await loaded();
    await choose();
    mocks.targets.set("e2", other({ status: "withdrawn" }));
    await view.refresh();
    expect(screen.getByText(/nie można już użyć/)).toBeInTheDocument();
    await press(MERGE);
    expect(queryButton(CONFIRM)).not.toBeInTheDocument();
  });

  it("says when the target stopped being public during the merge", async () => {
    const view = open();
    await loaded();
    await choose();
    await press(MERGE);
    const answer = answerWith(
      view,
      stored({ status: "withdrawn", updatedAt: 2000 }),
    );
    await press(CONFIRM);
    mocks.targets.set("e2", other({ status: "archived", updatedAt: 2000 }));
    await answer();
    const region = statusOf("Scalono wpisy.") as HTMLElement;
    expect(region).toHaveTextContent("jest w archiwum");
    expect(
      within(region).getByRole("link", { name: /Otwórz „Nabór wiosenny”/ }),
    ).toHaveAttribute("href", "/panel/wpisy/e2");
  });

  it.each([
    ["conflict", /któryś z wpisów zmienił się/],
    ["not_found", "Coś poszło nie tak. Spróbuj ponownie."],
    ["invalid", "Coś poszło nie tak. Spróbuj ponownie."],
  ])("explains %s", async (code, message) => {
    open();
    await loaded();
    await choose();
    mocks.call.mockRejectedValueOnce(appError(code));
    await merge();
    expect(statusOf(message)).toHaveFocus();
  });

  it("says that it is waiting while the connection is lost", async () => {
    const view = open();
    await loaded();
    await choose();
    mocks.call.mockReturnValue(new Promise(() => {}));
    await merge();
    mocks.connected = false;
    await view.refresh();
    expect(screen.getByText(/Brak połączenia/)).toBeInTheDocument();
  });

  it("merges once for a double click on the confirmation", async () => {
    open();
    await loaded();
    await choose();
    mocks.call.mockReturnValue(new Promise(() => {}));
    await press(MERGE);
    await user().dblClick(button(CONFIRM));
    expect(mocks.call).toHaveBeenCalledOnce();
  });
});

const twin = (id: string, patch: Partial<StoredEntry> = {}) =>
  other({ _id: id as StoredEntry["_id"], ...patch });
const radios = () => screen.getAllByRole("radio");

async function findTwins(first: StoredEntry, second: StoredEntry) {
  mocks.found = [first, second];
  mocks.targets.set(first._id, first);
  mocks.targets.set(second._id, second);
  change(SEARCH, "nabór");
  await screen.findByText("Znalezione wpisy: 2.");
}

describe("choosing between entries with one title", () => {
  const spring = twin("e2");
  const autumn = twin("e3", {
    deadline: at("2090-10-01"),
    sourceName: "example-second",
  });

  it("merges into the chosen row and says which one it is", async () => {
    open(stored({ deadline: at("2090-03-01") }));
    await loaded();
    await findTwins(spring, autumn);
    await user().click(radios()[1]!);
    expect(screen.getByText(/^Zostaje/)).toHaveTextContent(
      "(Opublikowany · Konkurs · Do 1 października 2090 · example-second)",
    );
    expect(screen.getByText(/^Znika/)).toHaveTextContent(
      "(Opublikowany · Konkurs · Do 1 marca 2090 · example-scraper)",
    );
    await merge();
    expect(mocks.call).toHaveBeenCalledExactlyOnceWith("mergeEntries", {
      duplicateId: "e1",
      targetId: "e3",
    });
  });

  it("keeps the chosen row when a new search does not find it", async () => {
    open();
    await loaded();
    await findTwins(spring, autumn);
    await user().click(radios()[1]!);
    mocks.found = [spring];
    change(SEARCH, "inne");
    await screen.findByText("Znalezione wpisy: 1.");
    expect(radios()).toHaveLength(2);
    expect(radios()[1]).toBeChecked();
    expect(radios()[1]).toHaveAccessibleName(/1 października 2090/);
    change(SEARCH, "");
    expect(radios()).toHaveLength(1);
    expect(radios()[0]).toBeChecked();
  });

  it("moves no row when another one is chosen", async () => {
    open();
    await loaded();
    await findTwins(spring, autumn);
    await user().click(radios()[1]!);
    const winter = twin("e4", { deadline: at("2090-12-01") });
    mocks.found = [spring, winter];
    mocks.targets.set(winter._id, winter);
    change(SEARCH, "inne");
    await screen.findByRole("radio", { name: /1 grudnia/ });
    const [first, second] = radios();
    await user().dblClick(second!);
    expect(radios()[0]).toBe(first);
    expect(radios()[1]).toBe(second);
    expect(second).toBeChecked();
  });

  it("ignores the second click of a double click on another row", async () => {
    open();
    await loaded();
    await findTwins(spring, autumn);
    await user().click(radios()[0]!);
    fireEvent.click(radios()[1]!.closest("label")!, { detail: 2 });
    expect(radios()[0]).toBeChecked();
    expect(radios()[1]).not.toBeChecked();
  });

  it("shows no row to click until the answer is there", async () => {
    open();
    await loaded();
    await findTwins(spring, autumn);
    await user().click(radios()[1]!);
    mocks.found = undefined;
    change(SEARCH, "inne");
    await act(() => new Promise((done) => setTimeout(done, 350)));
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.getByText(/^Zostaje/)).toHaveTextContent("października");
  });

  it("takes the confirmation back when another row is chosen", async () => {
    open();
    await loaded();
    await findTwins(spring, autumn);
    await user().click(radios()[0]!);
    await press(MERGE);
    await user().click(radios()[1]!);
    expect(queryButton(CONFIRM)).not.toBeInTheDocument();
  });
});

describe("a change during the confirmation", () => {
  async function ask(target = other()) {
    const view = open();
    await loaded();
    await choose(target);
    await press(MERGE);
    expect(button(CONFIRM)).toBeInTheDocument();
    return view;
  }

  it("to the open entry takes it back", async () => {
    const view = await ask();
    await view.live(stored({ updatedAt: 2000 }));
    expect(queryButton(CONFIRM)).not.toBeInTheDocument();
  });

  it("to the target takes it back", async () => {
    const view = await ask();
    mocks.targets.set("e2", other({ title: "Inny", updatedAt: 2000 }));
    await view.refresh();
    expect(queryButton(CONFIRM)).not.toBeInTheDocument();
  });

  it("to what the merge would lose takes it back", async () => {
    mocks.sponsoring = true;
    const view = await ask(other({ sponsored: true }));
    mocks.sponsoring = false;
    await view.refresh();
    expect(queryButton(CONFIRM)).not.toBeInTheDocument();
  });

  it.each([
    ["rejected", { status: "rejected" }],
    ["merged", { mergedInto: { _id: "e9", title: "Trzeci" } }],
  ])("that leaves a %s target drops it", async (_, patch) => {
    const view = await ask();
    mocks.targets.set("e2", other(patch as Partial<StoredEntry>));
    await view.refresh();
    expect(screen.getByText(/nie można już użyć/)).toBeInTheDocument();
    expect(queryButton(CONFIRM)).not.toBeInTheDocument();
  });
});

describe("a duplicate that gave the public less", () => {
  it.each([
    ["hidden as sponsored", { sponsored: true }, { status: "pending" }],
    [
      "archived and hidden as sponsored",
      { status: "archived", sponsored: true },
      { status: "pending" },
    ],
    [
      "published but ended",
      { deadline: at("2020-01-01") },
      { status: "archived" },
    ],
  ] as const)("does not warn when it is %s", async (_, duplicate, target) => {
    open(stored(duplicate));
    await loaded();
    await choose(other(target));
    expect(screen.getByText(/^Zostaje/)).toBeInTheDocument();
    expect(screen.queryByText(/^Uwaga/)).not.toBeInTheDocument();
  });
});

describe("after a merge", () => {
  async function mergeThen(
    after: Partial<StoredEntry>,
    duplicate: Partial<StoredEntry> = {},
  ) {
    const view = open(stored(duplicate));
    await loaded();
    await choose();
    await press(MERGE);
    const answer = answerWith(
      view,
      stored({ ...duplicate, status: "withdrawn", updatedAt: 2000 }),
    );
    await press(CONFIRM);
    mocks.targets.set("e2", other(after));
    await answer();
    return statusOf("Scalono wpisy.") as HTMLElement;
  }

  const third = twin("e9", { title: "Trzeci" });
  const movedOn = {
    status: "withdrawn",
    mergedInto: { _id: third._id, title: third.title },
  } as const;

  it("names the public entry the target was merged into", async () => {
    mocks.targets.set("e9", third);
    const region = await mergeThen(movedOn);
    expect(region).toHaveTextContent("scalono potem z innym");
    expect(region).not.toHaveTextContent("Uwaga");
    expect(
      within(region).getByRole("link", { name: /Otwórz „Trzeci”/ }),
    ).toHaveAttribute("href", "/panel/wpisy/e9");
  });

  it("warns when that entry is not public", async () => {
    mocks.targets.set("e9", { ...third, status: "pending" });
    const region = await mergeThen(movedOn);
    expect(region).toHaveTextContent("jest szkicem");
    expect(
      within(region).getByRole("link", { name: /Otwórz „Trzeci”/ }),
    ).toHaveAttribute("href", "/panel/wpisy/e9");
  });

  it("says that the target was withdrawn", async () => {
    const region = await mergeThen({ status: "withdrawn" });
    expect(region).toHaveTextContent("został odrzucony albo wycofany");
  });

  it("does not warn about a sponsored target while sponsoring is on", async () => {
    mocks.sponsoring = true;
    const region = await mergeThen({ sponsored: true });
    expect(region).not.toHaveTextContent("Uwaga");
  });

  it("warns about a sponsored target while sponsoring is off", async () => {
    const region = await mergeThen({ sponsored: true });
    expect(region).toHaveTextContent("jest sponsorowany");
  });

  it("does not warn when an archived duplicate keeps a page", async () => {
    const region = await mergeThen(
      { status: "archived" },
      { status: "archived" },
    );
    expect(region).not.toHaveTextContent("Uwaga");
  });
});
