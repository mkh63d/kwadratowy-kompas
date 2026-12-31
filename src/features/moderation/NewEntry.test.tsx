import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName, type FunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import { StrictMode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EntryFields } from "../../../convex/moderation/contract";
import { buildRoutes, collectFeatures } from "../../app/router";
import moderation from "./feature";
import type { RawItemDetails } from "./RawItem";

type Call = (args: unknown) => Promise<unknown>;

const mocks = vi.hoisted(() => ({
  role: "moderator",
  item: undefined as RawItemDetails | null | undefined,
  sponsoring: false,
  connected: true,
  create: vi.fn<(args: unknown) => Promise<unknown>>(),
  dismiss: vi.fn<(args: unknown) => Promise<unknown>>(),
  ask: vi.fn<(args: unknown) => Promise<unknown>>(),
  itemQueried: vi.fn(),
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
        mocks.itemQueried(args);
        return mocks.item;
    }
  },
  useMutation: (mutation: FunctionReference<"mutation">): Call => {
    const name = getFunctionName(mutation);
    if (name === "moderation/mutations:createEntry") return mocks.create;
    return name === "moderation/mutations:fillRawItem"
      ? mocks.ask
      : mocks.dismiss;
  },
  useQueries: () => ({ ping: { ok: true } }),
  useConvexConnectionState: () => ({ isWebSocketConnected: mocks.connected }),
}));
vi.mock("../../routes/HomePage", () => ({
  HomePage: () => <h1>Home page</h1>,
}));

const CONFLICT =
  "Ktoś zmienił ten wpis w międzyczasie. Skopiuj swoje zmiany i odśwież stronę.";
const GENERAL = "Coś poszło nie tak. Spróbuj ponownie.";
const ENDED = "Daty tego wpisu już minęły. Popraw je, żeby opublikować.";

const rawItem = (patch: Partial<RawItemDetails> = {}) =>
  ({
    _id: "raw1",
    state: "manual",
    sourceName: "example-scraper",
    excerpt: "Nabór <b>trwa</b>",
    text: "Nabór <b>trwa</b>\n<img src=x onerror=alert(1)>",
    url: "https://example.org/nabor",
    receivedAt: Date.UTC(2026, 11, 1, 12),
    erased: false,
    noCrosspostLocked: false,
    fill: { status: "none" },
    canFill: false,
    history: [
      {
        action: "reopen",
        at: Date.UTC(2026, 11, 2, 12),
        byEmail: "mod@example.org",
      },
    ],
    ...patch,
  }) as RawItemDetails;

function open(path = "/panel/wpisy/nowy") {
  const features = collectFeatures({
    "../features/moderation/feature.tsx": { default: moderation },
  });
  const router = createMemoryRouter(buildRoutes(features, false), {
    initialEntries: [path],
  });
  const tree = () => (
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>
  );
  const view = render(tree());
  return {
    router,
    refresh: () =>
      act(() => router.navigate(path, { replace: true, state: Math.random() })),
    ...view,
  };
}

const openRaw = () => open("/panel/wpisy/nowy?surowa=raw1");
const field = (label: string) => screen.getByLabelText(label);
const button = (name: string) => screen.getByRole("button", { name });
const title = () => screen.findByLabelText("Tytuł");

async function fill(user = userEvent.setup()) {
  await title();
  await user.selectOptions(field("Rodzaj"), "Konkurs");
  await user.type(field("Tytuł"), "Nabór");
  await user.type(field("Streszczenie"), "Krótko");
  return user;
}

const appError = (code: string) => new ConvexError({ code, message: "hidden" });
const statusOf = (text: string | RegExp) =>
  screen.getByText(text).closest('[role="status"]');
const sentFields = () =>
  (mocks.create.mock.lastCall as [{ fields: EntryFields }])[0].fields;
const change = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const halfType = (label: string) =>
  Object.defineProperty(field(label), "validity", {
    value: { badInput: true },
  });

beforeEach(() => {
  vi.stubEnv("VITE_CONVEX_URL", "https://example.convex.cloud");
  mocks.role = "moderator";
  mocks.item = undefined;
  mocks.sponsoring = false;
  mocks.connected = true;
  mocks.create.mockResolvedValue({ entryId: "e1", slug: "nabor" });
  mocks.dismiss.mockResolvedValue(null);
  mocks.ask.mockResolvedValue(null);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("/panel/wpisy/nowy", () => {
  it("is closed to a reader, who loads no form and asks nothing", () => {
    mocks.role = "user";
    openRaw();
    expect(screen.getByRole("main")).toHaveTextContent(
      "Potrzebna rola: moderator.",
    );
    expect(mocks.itemQueried).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Tytuł")).not.toBeInTheDocument();
  });

  it("publishes and links to the public page", async () => {
    open();
    const user = await fill();
    await user.click(button("Opublikuj"));
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith({
      fields: { type: "konkurs", title: "Nabór", summary: "Krótko" },
      publish: true,
      rawItemId: undefined,
    });
    expect(
      screen.getByRole("link", { name: "Zobacz na stronie" }),
    ).toHaveAttribute("href", "/w/nabor");
    expect(screen.getByText(/Opublikowano\./)).toBeInTheDocument();
    expect(screen.queryByLabelText("Tytuł")).not.toBeInTheDocument();
    expect(statusOf(/Opublikowano\./)).toHaveFocus();
    expect(
      screen.queryByRole("button", { name: "Odrzuć pozycję" }),
    ).not.toBeInTheDocument();
  });

  it("saves a draft", async () => {
    open();
    const user = await fill();
    await user.click(button("Zapisz jako szkic"));
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ publish: false }),
    );
    expect(screen.getByText("Zapisano jako szkic.")).toBeInTheDocument();
  });

  it("saves nothing on Enter", async () => {
    open();
    const user = await fill();
    await user.type(field("Tytuł"), "{Enter}");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("focuses the first bad field and keeps the text", async () => {
    open();
    const user = userEvent.setup();
    await title();
    await user.type(field("Streszczenie"), "Krótko");
    await user.selectOptions(field("Rodzaj"), "Konkurs");
    await user.click(button("Opublikuj"));
    expect(field("Tytuł")).toHaveFocus();
    expect(field("Tytuł")).toHaveAccessibleDescription("Podaj tytuł.");
    expect(field("Streszczenie")).toHaveValue("Krótko");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("does not cut a long text while it is typed", async () => {
    open();
    expect(await title()).not.toHaveAttribute("maxlength");
  });

  it("does not save a half-typed date as no date", async () => {
    open();
    const user = await fill();
    halfType("Termin zapisów lub zgłoszeń");
    await user.click(button("Opublikuj"));
    expect(field("Termin zapisów lub zgłoszeń")).toHaveFocus();
    expect(screen.getByText("Uzupełnij datę do końca.")).toBeInTheDocument();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("shows the filled-in end and the hint about a missing start", async () => {
    open();
    await title();
    const user = userEvent.setup();
    await user.selectOptions(field("Rodzaj"), "Wydarzenie");
    fireEvent.change(field("Termin zapisów lub zgłoszeń"), {
      target: { value: "2027-05-01" },
    });
    expect(field("Termin zapisów lub zgłoszeń")).toHaveAccessibleDescription(
      "Bez daty rozpoczęcia wydarzenie zniknie z listy po terminie zapisów.",
    );
    fireEvent.change(field("Data rozpoczęcia"), {
      target: { value: "2027-05-10" },
    });
    expect(field("Data zakończenia")).toHaveValue("2027-05-10");
    expect(screen.queryByText(/zniknie z listy/)).not.toBeInTheDocument();
  });

  it("does not send an ended entry for publication, but saves it as a draft", async () => {
    open();
    const user = await fill();
    fireEvent.change(field("Termin zapisów lub zgłoszeń"), {
      target: { value: "2020-05-01" },
    });
    await user.click(button("Opublikuj"));
    expect(mocks.create).not.toHaveBeenCalled();
    expect(field("Termin zapisów lub zgłoszeń")).toHaveFocus();
    expect(screen.getByText(ENDED)).toBeInTheDocument();
    await user.click(button("Zapisz jako szkic"));
    expect(mocks.create).toHaveBeenCalledOnce();
  });

  it.each([
    ["conflict", CONFLICT],
    [
      "forbidden",
      "Nie masz uprawnień do tej strony. Potrzebna rola: moderator.",
    ],
    ["invalid", GENERAL],
    ["switch_off", GENERAL],
    ["unknown", GENERAL],
  ])("keeps the text after %s", async (code, message) => {
    mocks.create.mockRejectedValue(appError(code));
    open();
    const user = await fill();
    await user.click(button("Opublikuj"));
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.queryByText("hidden")).not.toBeInTheDocument();
    expect(field("Tytuł")).toHaveValue("Nabór");
    expect(field("Tytuł")).toBeEnabled();
    expect(statusOf(message)).toHaveFocus();
  });

  it("creates one entry on a double click and locks the form meanwhile", async () => {
    let finish: (value: unknown) => void = () => {};
    mocks.create.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    open();
    const user = await fill();
    await user.dblClick(button("Opublikuj"));
    await user.click(button("Zapisz jako szkic"));
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(field("Tytuł")).toBeDisabled();
    expect(button("Opublikuj")).toHaveAttribute("aria-busy", "true");
    await act(() => Promise.resolve(finish({ entryId: "e1", slug: "nabor" })));
    expect(screen.getByText(/Opublikowano\./)).toBeInTheDocument();
  });

  it("warns against creating it twice while a save waits for the connection", async () => {
    mocks.create.mockReturnValue(new Promise(() => {}));
    const { refresh } = open();
    const user = await fill();
    await user.click(button("Opublikuj"));
    expect(screen.queryByText(/Brak połączenia/)).not.toBeInTheDocument();
    mocks.connected = false;
    await refresh();
    expect(
      screen.getByText(/nie dodawaj tego wpisu drugi raz/),
    ).toBeInTheDocument();
  });

  it("sends each checkbox as its own field", async () => {
    mocks.sponsoring = true;
    open();
    const user = await fill();
    await user.click(field("Online"));
    await user.click(field("Pomysł"));
    await user.click(field("MVP"));
    await user.click(field("Skalowanie"));
    await user.click(field("MVP"));
    await user.click(field("Nie przekazuj dalej na inne serwery Discord"));
    await user.click(button("Opublikuj"));
    expect(sentFields()).toMatchObject({
      isOnline: true,
      stages: ["idea", "scale"],
      noCrosspost: true,
    });
    expect(sentFields().sponsored).toBeUndefined();
  });

  it("shows the error of the type, the summary and the amount", async () => {
    open();
    await title();
    change("Maksymalna kwota w złotych", "dużo");
    await userEvent.setup().click(button("Opublikuj"));
    expect(field("Rodzaj")).toHaveAccessibleDescription(
      "Wybierz rodzaj wpisu.",
    );
    expect(field("Streszczenie")).toHaveAccessibleDescription(
      "Podaj streszczenie.",
    );
    expect(field("Maksymalna kwota w złotych")).toHaveAccessibleDescription(
      /pełnych złotych/,
    );
  });

  it.each([
    ["Data rozpoczęcia", "Godzina rozpoczęcia"],
    ["Data zakończenia", "Godzina zakończenia"],
    ["Termin zapisów lub zgłoszeń", "Godzina terminu"],
  ])("shows on its time field that %s has no such hour", async (date, time) => {
    open();
    const user = await fill();
    change(date, "2027-03-28");
    change(time, "02:30");
    await user.click(button("Opublikuj"));
    expect(field(time)).toHaveAccessibleDescription(/nie istnieje/);
    expect(field(time)).toHaveFocus();
  });

  it("fills the emptied end again on save and shows it", async () => {
    open();
    await title();
    const user = userEvent.setup();
    await user.selectOptions(field("Rodzaj"), "Wydarzenie");
    change("Data rozpoczęcia", "2027-05-10");
    change("Data zakończenia", "");
    await user.click(button("Opublikuj"));
    expect(field("Data zakończenia")).toHaveValue("2027-05-10");
    await user.type(field("Tytuł"), "Spotkanie");
    await user.type(field("Streszczenie"), "Krótko");
    change("Data zakończenia", "");
    await user.click(button("Opublikuj"));
    expect(sentFields().endsAt).toBeDefined();
  });

  it.each(["Data zakończenia", "Godzina zakończenia"])(
    "does not fill in the end over a half-typed %s",
    async (label) => {
      open();
      const user = await fill();
      await user.selectOptions(field("Rodzaj"), "Wydarzenie");
      halfType(label);
      change("Data rozpoczęcia", "2027-05-10");
      expect(field("Data zakończenia")).toHaveValue("");
      await user.click(button("Opublikuj"));
      expect(field("Data zakończenia")).toHaveValue("");
      expect(field(label)).toHaveFocus();
      expect(mocks.create).not.toHaveBeenCalled();
    },
  );

  it("prefers the half-typed message over the one for an empty date", async () => {
    open();
    const user = await fill();
    change("Godzina rozpoczęcia", "10:00");
    halfType("Data rozpoczęcia");
    await user.click(button("Opublikuj"));
    expect(field("Data rozpoczęcia")).toHaveAccessibleDescription(
      "Uzupełnij datę do końca.",
    );
  });

  it("explains an entry that ended while the request was on its way", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2027, 4, 1));
    mocks.create.mockImplementation(() => {
      now.mockReturnValue(Date.UTC(2027, 5, 1));
      return Promise.reject(appError("invalid"));
    });
    open();
    const user = await fill();
    change("Termin zapisów lub zgłoszeń", "2027-05-10");
    await user.click(button("Opublikuj"));
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(field("Termin zapisów lub zgłoszeń")).toHaveFocus();
    expect(screen.getByText(ENDED)).toBeInTheDocument();
    now.mockRestore();
  });

  it("does not warn about the connection while nothing is being saved", async () => {
    mocks.connected = false;
    open();
    await title();
    expect(screen.queryByText(/Brak połączenia/)).not.toBeInTheDocument();
  });

  it("keeps a ticked sponsored box and stops saving once sponsoring is off", async () => {
    mocks.sponsoring = true;
    const view = open();
    const user = await fill();
    await user.click(field("Sponsorowane"));
    mocks.sponsoring = false;
    await view.refresh();
    await user.click(button("Zapisz jako szkic"));
    expect(mocks.create).not.toHaveBeenCalled();
    expect(field("Sponsorowane")).toBeChecked();
    expect(field("Sponsorowane")).toHaveFocus();
    expect(field("Sponsorowane")).toHaveAccessibleDescription(
      /jest teraz wyłączone/,
    );
    await user.keyboard(" ");
    expect(screen.queryByLabelText("Sponsorowane")).not.toBeInTheDocument();
    expect(field("Maksymalna kwota w złotych")).toHaveFocus();
    await user.click(button("Zapisz jako szkic"));
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(sentFields().sponsored).toBeUndefined();
  });

  it("keeps the focus when the focused, unticked box is switched off", async () => {
    mocks.sponsoring = true;
    const view = open();
    await title();
    field("Sponsorowane").focus();
    mocks.sponsoring = false;
    await view.refresh();
    expect(field("Maksymalna kwota w złotych")).toHaveFocus();
  });

  it("offers the sponsored checkbox only while sponsoring is on", async () => {
    const view = open();
    await title();
    expect(screen.queryByLabelText("Sponsorowane")).not.toBeInTheDocument();
    mocks.sponsoring = true;
    await view.refresh();
    expect(field("Sponsorowane")).not.toBeChecked();
  });
});

describe("/panel/wpisy/nowy?surowa=", () => {
  it("shows the raw text as plain text, then its history, then the form", async () => {
    mocks.item = rawItem();
    const { container } = openRaw();
    await title();
    expect(screen.getByText(/<img src=x onerror=alert/)).toBeInTheDocument();
    expect(container.querySelector("img, b")).toBeNull();
    expect(screen.getByText(/example-scraper/)).toHaveTextContent("otrzymano");
    const link = screen.getByRole("link", {
      name: "https://example.org/nabor",
    });
    expect(link).toHaveAttribute("target", "_blank");
    const history = screen.getByRole("region", { name: "Historia pozycji" });
    expect(history).toHaveTextContent("Przywrócono pozycję do kolejki");
    expect(history).toHaveTextContent("mod@example.org");
    expect(
      history.compareDocumentPosition(field("Tytuł")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(field("Link do strony organizatora")).toHaveValue(
      "https://example.org/nabor",
    );
    for (const label of ["Tytuł", "Streszczenie", "Treść"]) {
      expect(field(label)).toHaveValue("");
    }
  });

  it.each(["http://example.org/x", "javascript:alert(1)"])(
    "neither links nor prefills %s",
    async (url) => {
      mocks.item = rawItem({ url });
      openRaw();
      await title();
      expect(screen.getByText(url)).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: url })).not.toBeInTheDocument();
      expect(field("Link do strony organizatora")).toHaveValue("");
    },
  );

  it("creates the entry from a waiting item", async () => {
    mocks.item = rawItem({ state: "waiting_ai", url: undefined });
    openRaw();
    const user = await fill();
    await user.click(button("Opublikuj"));
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ rawItemId: "raw1", publish: true }),
    );
  });

  it("shows a locked noCrosspost as checked and never sends it", async () => {
    mocks.item = rawItem({ noCrosspostLocked: true });
    openRaw();
    const user = await fill();
    const box = field("Nie przekazuj dalej na inne serwery Discord");
    expect(box).toBeChecked();
    expect(box).toBeDisabled();
    await user.click(button("Opublikuj"));
    expect(sentFields().noCrosspost).toBeUndefined();
  });

  it("keeps the typed text when someone else uses the item", async () => {
    mocks.item = rawItem();
    mocks.create.mockRejectedValue(appError("conflict"));
    const { refresh } = openRaw();
    const user = await fill();
    mocks.item = rawItem({ state: "processed" });
    await refresh();
    expect(
      screen.getByText("Ta pozycja została już obsłużona."),
    ).toBeInTheDocument();
    await user.click(button("Opublikuj"));
    expect(screen.getByText(CONFLICT)).toBeInTheDocument();
    expect(field("Tytuł")).toHaveValue("Nabór");
  });

  it("does not call one's own save someone else's", async () => {
    mocks.item = rawItem();
    mocks.create.mockReturnValue(new Promise(() => {}));
    const { refresh } = openRaw();
    const user = await fill();
    await user.click(button("Opublikuj"));
    mocks.item = rawItem({ state: "processed" });
    await refresh();
    expect(screen.queryByText(/już obsłużona/)).not.toBeInTheDocument();
  });

  it("offers the form when a closed item is reopened", async () => {
    mocks.item = rawItem({ state: "discarded" });
    const { refresh } = openRaw();
    expect(await screen.findByText(/jest odrzucona/)).toBeInTheDocument();
    mocks.item = rawItem();
    await refresh();
    expect(await title()).toBeInTheDocument();
    expect(screen.queryByText(/już obsłużona/)).not.toBeInTheDocument();
  });

  it("starts an empty form for another item", async () => {
    mocks.item = rawItem();
    const { router } = openRaw();
    await fill();
    mocks.item = rawItem({
      _id: "raw2" as RawItemDetails["_id"],
      url: undefined,
    });
    await act(() => router.navigate("/panel/wpisy/nowy?surowa=raw2"));
    expect(field("Tytuł")).toHaveValue("");
    expect(field("Link do strony organizatora")).toHaveValue("");
  });

  it("dismisses the item once", async () => {
    mocks.item = rawItem();
    openRaw();
    await title();
    await userEvent.setup().dblClick(button("Odrzuć pozycję"));
    expect(mocks.dismiss).toHaveBeenCalledExactlyOnceWith({
      rawItemId: "raw1",
    });
    expect(screen.getByText("Pozycja odrzucona.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Tytuł")).not.toBeInTheDocument();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("reports a failed dismissal", async () => {
    mocks.item = rawItem();
    mocks.dismiss.mockRejectedValue(appError("conflict"));
    openRaw();
    await title();
    await userEvent.setup().click(button("Odrzuć pozycję"));
    expect(screen.getByText(CONFLICT)).toBeInTheDocument();
  });

  it.each([
    [undefined, "Wczytuję…"],
    [null, "Nie ma takiej pozycji."],
    [rawItem({ state: "processed" }), "Ta pozycja została już obsłużona."],
    [rawItem({ state: "discarded" }), "Ta pozycja jest odrzucona."],
  ])("shows no form for %#", async (item, message) => {
    mocks.item = item;
    openRaw();
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByLabelText("Tytuł")).not.toBeInTheDocument();
  });

  it("says that an erased item has no text", async () => {
    mocks.item = rawItem({ erased: true, text: "", url: undefined });
    openRaw();
    await title();
    const main = within(screen.getByRole("main"));
    expect(
      main.getByText("Treść tej pozycji została usunięta."),
    ).toBeInTheDocument();
  });
});

describe("the source text within reach", () => {
  const TOGGLE = "Pokaż tekst źródła";
  const panel = () => screen.queryByRole("region", { name: "Tekst źródła" });
  const readableCopies = () =>
    screen
      .getAllByText(/Nabór <b>trwa<\/b>/)
      .filter((node) => !node.closest("[aria-hidden]"));

  async function openItem() {
    mocks.item = rawItem();
    const view = openRaw();
    await title();
    return { ...view, user: userEvent.setup() };
  }

  it("shows the text as text, once for a screen reader", async () => {
    const { container, user } = await openItem();
    expect(panel()).not.toBeInTheDocument();
    expect(readableCopies()).toHaveLength(1);

    await user.click(button(TOGGLE));

    expect(button(TOGGLE)).toHaveAttribute("aria-expanded", "true");
    expect(button(TOGGLE)).toHaveFocus();
    expect(button(TOGGLE)).toHaveAttribute("aria-controls", panel()!.id);
    expect(panel()!.textContent).toBe(
      "Nabór <b>trwa</b>\n<img src=x onerror=alert(1)>",
    );
    expect(container.querySelector("img")).toBeNull();
    expect(readableCopies()).toStrictEqual([panel()]);

    await user.click(button(TOGGLE));

    expect(button(TOGGLE)).toHaveAttribute("aria-expanded", "false");
    expect(panel()).not.toBeInTheDocument();
    expect(readableCopies()).toHaveLength(1);
  });

  it("brings the opened text into view", async () => {
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    const { user } = await openItem();

    await user.click(button(TOGGLE));

    expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
    expect(scroll.mock.contexts).toStrictEqual([panel()]);
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  });

  it("goes from the button into the text and back with Escape", async () => {
    const { user } = await openItem();
    button(TOGGLE).focus();
    await user.keyboard("{Enter}");
    await user.tab();
    expect(panel()).toHaveFocus();

    await user.keyboard("{Escape}");

    expect(panel()).not.toBeInTheDocument();
    expect(button(TOGGLE)).toHaveFocus();
  });

  it("leaves typed text and focus alone", async () => {
    const { user } = await openItem();
    await user.click(button(TOGGLE));
    await user.type(field("Tytuł"), "Moje");

    await user.keyboard("{Escape}");

    expect(panel()).not.toBeInTheDocument();
    expect(field("Tytuł")).toHaveFocus();
    expect(field("Tytuł")).toHaveValue("Moje");
  });

  it("publishes its height for as long as it is there", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 300, 64),
    );
    const height = () =>
      document.documentElement.style.getPropertyValue("--sticky-status-height");
    const { unmount } = await openItem();
    expect(height()).toBe("64px");

    unmount();

    expect(height()).toBe("");
    vi.restoreAllMocks();
  });

  it("leaves the text readable once the form is gone", async () => {
    const { user } = await openItem();
    await user.click(button(TOGGLE));

    await user.click(button("Odrzuć pozycję"));

    expect(panel()).not.toBeInTheDocument();
    expect(readableCopies()).toHaveLength(1);
  });

  it.each([
    ["an erased item", "/panel/wpisy/nowy?surowa=raw1"],
    ["a blank form", "/panel/wpisy/nowy"],
  ])("has no button for %s", async (_, path) => {
    mocks.item = rawItem({ erased: true, text: "", url: undefined });
    open(path);
    await title();
    expect(
      screen.queryByRole("button", { name: TOGGLE }),
    ).not.toBeInTheDocument();
  });
});

describe("the way back to the queue", () => {
  it("is offered after saving", async () => {
    open();
    const user = await fill();
    await user.click(button("Zapisz jako szkic"));
    expect(
      screen.getByRole("link", { name: "Wróć do kolejki" }),
    ).toHaveAttribute("href", "/panel");
  });

  it("is offered after dismissing", async () => {
    mocks.item = rawItem();
    openRaw();
    await title();
    await userEvent.setup().click(button("Odrzuć pozycję"));
    expect(
      screen.getByRole("link", { name: "Wróć do kolejki" }),
    ).toHaveAttribute("href", "/panel");
  });
});

describe("the menu link to the open form", () => {
  const newLink = () => screen.getByRole("link", { name: "Nowy wpis" });

  it("keeps the typed text before saving", async () => {
    open();
    const user = await fill();
    await user.click(newLink());
    expect(field("Tytuł")).toHaveValue("Nabór");
    expect(newLink()).toHaveFocus();
  });

  it.each([
    ["/panel/wpisy/nowy", "Zapisz jako szkic"],
    ["/panel/wpisy/nowy?surowa=raw1", "Odrzuć pozycję"],
  ])("gives an empty form after %s was done with", async (path, action) => {
    mocks.item = rawItem();
    open(path);
    const user = await fill();
    await user.click(button(action));
    await user.click(newLink());
    expect(field("Tytuł")).toHaveValue("");
    expect(field("Rodzaj")).toHaveFocus();
  });

  it("does so a second time", async () => {
    open();
    for (let round = 0; round < 2; round += 1) {
      const user = await fill();
      await user.click(button("Zapisz jako szkic"));
      await user.click(newLink());
      expect(field("Tytuł")).toHaveValue("");
    }
  });
});

it("shows a raw item whose dates are unusable", async () => {
  mocks.item = rawItem({ postedAt: 9e15, receivedAt: 9e15 });
  openRaw();
  await title();
  expect(screen.getByText("example-scraper")).toBeInTheDocument();
});

type Fill = Extract<RawItemDetails["fill"], { status: "filled" }>;

const filled = (
  fields: Fill["fields"],
  doubts: Fill["doubts"] = [],
  at = 1,
): Fill => ({
  status: "filled",
  at,
  fields,
  doubts,
  unsureRelevant: false,
  test: false,
});

describe("what a result put in the form", () => {
  const FOUND: Fill["fields"] = {
    type: "event",
    title: "Spotkanie",
    summary: "Krótko",
    location: "Łódź",
    start: { date: "2027-05-10", time: "17:00" },
  };

  async function openFilled(
    fields: Fill["fields"] = FOUND,
    doubts: Fill["doubts"] = [],
    patch: Partial<RawItemDetails> = {},
  ) {
    mocks.item = rawItem({ fill: filled(fields, doubts), ...patch });
    const view = openRaw();
    await title();
    return view;
  }
  async function arrive(
    view: ReturnType<typeof open>,
    fill: Fill,
    patch: Partial<RawItemDetails> = {},
  ) {
    mocks.item = rawItem({ fill, ...patch });
    await view.refresh();
  }
  const agree = (name: string) => button(`Zgadza się: ${name}`);

  it("shows the values and says which fields hold them", async () => {
    await openFilled();
    expect(field("Tytuł")).toHaveValue("Spotkanie");
    expect(field("Tytuł")).toHaveAccessibleDescription("Z AI");
    expect(field("Rodzaj")).toHaveAccessibleDescription("Z AI");
    expect(
      screen.queryByRole("button", { name: /Zgadza się/ }),
    ).not.toBeInTheDocument();
  });

  it("gives the item's own link no note", async () => {
    await openFilled({ ...FOUND, url: "https://example.org/other" });
    const link = field("Link do strony organizatora");
    expect(link).toHaveValue("https://example.org/nabor");
    expect(link).not.toHaveAttribute("aria-describedby");
  });

  it.each([
    ["an item without a result", () => (mocks.item = rawItem()), openRaw],
    ["an entry written from nothing", () => {}, () => open()],
  ])("adds no note to %s", async (_, prepare, show) => {
    prepare();
    show();
    await title();
    change("Data rozpoczęcia", "2027-05-10");
    for (const label of ["Rodzaj", "Tytuł", "Data rozpoczęcia"]) {
      expect(field(label)).not.toHaveAttribute("aria-describedby");
    }
    expect(screen.queryByText(/AI/)).not.toBeInTheDocument();
  });

  it.each<[Fill["doubts"][number], string]>([
    [{ field: "title", reason: "unsure" }, "Sprawdź: AI nie jest pewne."],
    [
      { field: "title", reason: "shortened" },
      "Sprawdź: tekst był za długi i został skrócony.",
    ],
    [
      { field: "title", reason: "not_in_source", quote: "Nabór" },
      "Sprawdź: tekst nie potwierdza tego dosłownie.",
    ],
    [
      { field: "start", reason: "not_in_source", quote: "10 maja" },
      "Sprawdź: tekst nie potwierdza tego dosłownie. AI wskazało: „10 maja”.",
    ],
    [
      { field: "start", reason: "year_added", quote: "10 maja" },
      "Sprawdź rok, bo nie wynika wprost z tekstu: „10 maja”. Nie znamy daty publikacji.",
    ],
    [
      { field: "start", reason: "conflict" },
      "Sprawdź obie daty: AI podało koniec przed początkiem.",
    ],
  ])("words the doubt %o", async (doubt, words) => {
    const end = { date: "2027-05-09" };
    await openFilled({ ...FOUND, end }, [
      doubt,
      ...(doubt.reason === "conflict"
        ? [{ field: "end" as const, reason: doubt.reason }]
        : []),
    ]);
    const label = doubt.field === "start" ? "Data rozpoczęcia" : "Tytuł";
    expect(field(label)).toHaveAccessibleDescription(words);
    expect(agree(label)).toHaveTextContent("Zgadza się");
  });

  it("does not speak of the publication date when it is known", async () => {
    await openFilled(
      FOUND,
      [{ field: "start", reason: "year_added", quote: "10 maja" }],
      { postedAt: Date.UTC(2026, 11, 1) },
    );
    expect(field("Data rozpoczęcia")).toHaveAccessibleDescription(
      "Sprawdź rok, bo nie wynika wprost z tekstu: „10 maja”.",
    );
  });

  it.each(["Data rozpoczęcia", "Godzina rozpoczęcia"])(
    "has one note for a date and its time, which editing the %s removes",
    async (label) => {
      await openFilled(FOUND, [{ field: "start", reason: "unsure" }]);
      const note = "Sprawdź: AI nie jest pewne.";
      expect(screen.getAllByText(note)).toHaveLength(1);
      expect(field("Data rozpoczęcia")).toHaveAccessibleDescription(note);
      expect(field("Godzina rozpoczęcia")).toHaveAccessibleDescription(note);
      change(label, label.startsWith("Data") ? "2027-05-11" : "18:00");
      expect(screen.queryByText(note)).not.toBeInTheDocument();
      expect(field("Data rozpoczęcia")).not.toHaveAttribute("aria-describedby");
      expect(field("Godzina rozpoczęcia")).not.toHaveAttribute(
        "aria-describedby",
      );
    },
  );

  it("removes the doubt on agreement and keeps the value from later results", async () => {
    const doubts: Fill["doubts"] = [{ field: "title", reason: "unsure" }];
    const view = await openFilled(FOUND, doubts);
    await userEvent.click(agree("Tytuł"));
    expect(screen.getByText("Sprawdzone")).toHaveFocus();
    expect(field("Tytuł")).toHaveValue("Spotkanie");
    expect(field("Tytuł")).toHaveAccessibleDescription("Sprawdzone");
    expect(
      screen.queryByRole("button", { name: /Zgadza się/ }),
    ).not.toBeInTheDocument();

    await arrive(view, filled({ ...FOUND, title: "Inny" }, doubts, 2));
    expect(field("Tytuł")).toHaveValue("Spotkanie");
    expect(field("Tytuł")).toHaveAccessibleDescription("Sprawdzone");

    await userEvent.type(field("Tytuł"), "!");
    expect(field("Tytuł")).not.toHaveAttribute("aria-describedby");
  });

  it("confirms a date together with its time, from the keyboard", async () => {
    await openFilled(FOUND, [{ field: "start", reason: "unsure" }]);
    agree("Data rozpoczęcia").focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByText("Sprawdzone")).toHaveFocus();
    expect(field("Godzina rozpoczęcia")).toHaveValue("17:00");
    expect(field("Godzina rozpoczęcia")).toHaveAccessibleDescription(
      "Sprawdzone",
    );
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("reads an error and a note at the same field", async () => {
    await openFilled(
      { ...FOUND, deadline: { date: "2027-05-20" }, isOnline: true },
      [{ field: "deadline", reason: "unsure" }],
    );
    await userEvent.click(button("Zapisz jako szkic"));
    const deadline = field("Termin zapisów lub zgłoszeń");
    expect(deadline).toHaveAttribute("aria-invalid", "true");
    expect(deadline).toHaveAccessibleDescription(
      expect.stringMatching(
        /^Zapisy kończą się .+ Sprawdź: AI nie jest pewne\.$/,
      ),
    );
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("notes the checkboxes and every other field a result can fill", async () => {
    await openFilled(
      {
        ...FOUND,
        start: { date: "2027-05-10" },
        organizer: "Fundacja",
        isOnline: true,
        tags: ["a"],
        stages: ["idea"],
        cost: "free",
        amountText: "5 zł",
        amountMaxPln: 5,
        deadline: { date: "2027-05-01" },
      },
      [{ field: "stages", reason: "unsure" }],
    );
    for (const label of [
      "Streszczenie",
      "Organizator",
      "Miejsce",
      "Online",
      "Data zakończenia",
      "Termin zapisów lub zgłoszeń",
      "Godzina terminu",
      "Tagi",
      "Koszt udziału",
      "Kwota (opis)",
      "Maksymalna kwota w złotych",
    ]) {
      expect(field(label)).toHaveAccessibleDescription(
        expect.stringMatching(/Z AI$|Dodane automatycznie/),
      );
    }
    const stages = screen.getByRole("group", { name: "Etap projektu" });
    expect(stages).toHaveAccessibleDescription("Sprawdź: AI nie jest pewne.");
    expect(field("Pomysł")).not.toHaveAttribute("aria-describedby");
    await userEvent.click(field("MVP"));
    expect(stages).not.toHaveAttribute("aria-describedby");
  });

  it("says what is missing, following the type", async () => {
    await openFilled({ title: "Nabór" }, [], { url: undefined });
    const missing = "AI nie znalazło tego w tekście.";
    for (const label of [
      "Rodzaj",
      "Streszczenie",
      "Organizator",
      "Link do strony organizatora",
    ]) {
      expect(field(label)).toHaveAccessibleDescription(missing);
    }
    expect(field("Data rozpoczęcia")).not.toHaveAttribute("aria-describedby");
    await userEvent.selectOptions(field("Rodzaj"), "Wydarzenie");
    expect(field("Data rozpoczęcia")).toHaveAccessibleDescription(missing);
    expect(field("Miejsce")).toHaveAccessibleDescription(missing);
    await userEvent.click(field("Online"));
    expect(field("Miejsce")).not.toHaveAttribute("aria-describedby");
    await userEvent.selectOptions(field("Rodzaj"), "Konkurs");
    expect(field("Data rozpoczęcia")).not.toHaveAttribute("aria-describedby");
    expect(field("Termin zapisów lub zgłoszeń")).toHaveAccessibleDescription(
      missing,
    );
  });

  it("says that an end was added by the rule", async () => {
    await openFilled({ ...FOUND, start: { date: "2027-05-10" } });
    expect(field("Data zakończenia")).toHaveValue("2027-05-10");
    const note = "Dodane automatycznie: ten sam dzień co początek.";
    expect(field("Data zakończenia")).toHaveAccessibleDescription(note);
    expect(field("Godzina zakończenia")).toHaveAccessibleDescription(note);
    change("Data zakończenia", "2027-05-11");
    expect(screen.queryByText(note)).not.toBeInTheDocument();
  });

  it("fills an untouched form when the result arrives, without moving focus", async () => {
    mocks.item = rawItem({ state: "waiting_ai" });
    const view = openRaw();
    (await title()).focus();
    await arrive(view, filled(FOUND));
    expect(field("Tytuł")).toHaveValue("Spotkanie");
    expect(field("Tytuł")).toHaveAccessibleDescription("Z AI");
    expect(field("Tytuł")).toHaveFocus();
  });

  it("changes nothing when the result arrives after a change", async () => {
    mocks.item = rawItem({ state: "waiting_ai" });
    const view = openRaw();
    await userEvent.type(await title(), "Mój");
    await arrive(view, filled(FOUND));
    expect(field("Tytuł")).toHaveValue("Mój");
    expect(field("Streszczenie")).toHaveValue("");
    expect(screen.queryByText("Z AI")).not.toBeInTheDocument();
    expect(field("Streszczenie")).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByRole("heading", { name: /^Do / })).toBeNull();
  });

  it("changes nothing when a date is half-typed as the result arrives", async () => {
    mocks.item = rawItem({ state: "waiting_ai" });
    const view = openRaw();
    await title();
    halfType("Data rozpoczęcia");
    await arrive(view, filled(FOUND));
    expect(field("Data rozpoczęcia")).toHaveValue("");
    expect(field("Tytuł")).toHaveValue("");
  });

  it("takes no result while saving", async () => {
    let fail: (error: Error) => void = () => {};
    mocks.create.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    const view = await openFilled();
    await userEvent.click(button("Zapisz jako szkic"));
    await arrive(view, filled({ ...FOUND, title: "Inny" }, [], 2));
    expect(field("Tytuł")).toHaveValue("Spotkanie");
    // Nothing was saved and nothing was changed, so the newer result then applies.
    await act(() => {
      fail(new Error("offline"));
      return Promise.resolve();
    });
    expect(field("Tytuł")).toHaveValue("Inny");
  });

  // jsdom lays nothing out: each element is put where the test says.
  const place = (element: Element, top: () => number) =>
    vi
      .spyOn(element, "getBoundingClientRect")
      .mockImplementation(() => new DOMRect(0, top(), 100, 20));
  const scrolls = () => {
    const scrollBy = vi.fn();
    vi.stubGlobal("scrollBy", scrollBy);
    return scrollBy;
  };

  it("keeps the focused field in its place when the form fills by itself", async () => {
    mocks.item = rawItem({ state: "waiting_ai" });
    const view = openRaw();
    const summary = await screen.findByLabelText("Streszczenie");
    const scrollBy = scrolls();
    summary.focus();
    place(summary, () => (field("Tytuł").getAttribute("value") ? 356 : 300));
    await arrive(view, filled(FOUND));
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({
      top: 56,
      behavior: "instant",
    });
    expect(summary).toHaveFocus();
  });

  it("moves the page once for one result", async () => {
    mocks.item = rawItem({ state: "waiting_ai" });
    const view = openRaw();
    const summary = await screen.findByLabelText("Streszczenie");
    const scrollBy = scrolls();
    summary.focus();
    place(summary, () => (field("Tytuł").getAttribute("value") ? 356 : 300));
    await arrive(view, filled(FOUND));
    change("Organizator", "Fundacja");
    expect(scrollBy).toHaveBeenCalledOnce();
  });

  it.each([
    ["no field has the focus", false],
    ["the person has changed something", true],
  ])("scrolls nothing when %s", async (_, typed) => {
    mocks.item = rawItem({ state: "waiting_ai" });
    const view = openRaw();
    const summary = await screen.findByLabelText("Streszczenie");
    const scrollBy = scrolls();
    let top = 300;
    place(summary, () => (top += 50));
    if (typed) await userEvent.type(summary, "a");
    await arrive(view, filled(FOUND));
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it.each([
    [
      "its note",
      { tags: ["b"] },
      () => screen.getByText("Z AI", { selector: '[data-unit="tags"] p' }),
    ],
    ["the field, when no note is left", {}, () => field("Tagi")],
  ])(
    "moves the focus of a button that a later result removes to %s",
    async (_, patch, target) => {
      const view = await openFilled({ ...FOUND, tags: ["a"] }, [
        { field: "tags", reason: "unsure" },
      ]);
      agree("Tagi").focus();
      await arrive(view, filled({ ...FOUND, ...patch }, [], 2));
      expect(target()).toHaveFocus();
    },
  );

  it("takes no result into the form once the item is used", async () => {
    mocks.item = rawItem({ state: "waiting_ai" });
    const view = openRaw();
    await title();
    await arrive(view, filled(FOUND), { state: "processed" });
    expect(field("Tytuł")).toHaveValue("");
  });

  it("keeps typed text after a save that an error stopped", async () => {
    mocks.item = rawItem({ state: "waiting_ai" });
    const view = openRaw();
    await userEvent.type(await title(), "Mój");
    await userEvent.click(button("Opublikuj"));
    expect(field("Rodzaj")).toHaveAttribute("aria-invalid", "true");
    await arrive(view, filled(FOUND));
    expect(field("Tytuł")).toHaveValue("Mój");
  });

  it("removes the errors of the fields it fills and keeps the others", async () => {
    mocks.item = rawItem({ state: "waiting_ai" });
    const view = openRaw();
    await title();
    await userEvent.click(button("Opublikuj"));
    expect(field("Rodzaj")).toHaveFocus();
    await arrive(view, filled({ type: "event", title: "Spotkanie" }));
    expect(field("Tytuł")).not.toHaveAttribute("aria-invalid");
    expect(field("Rodzaj")).not.toHaveAttribute("aria-invalid");
    expect(field("Streszczenie")).toHaveAttribute("aria-invalid", "true");
    // The result is no new failure, so the focus is not sent to one.
    expect(field("Rodzaj")).toHaveFocus();
  });

  it("makes a missing note bold", async () => {
    await openFilled({ title: "Nabór" });
    expect(
      screen.getAllByText("AI nie znalazło tego w tekście.")[0],
    ).toHaveClass("font-bold");
    expect(screen.getByText("Z AI")).not.toHaveClass("font-bold");
  });

  it("keeps the link and the amount inputs as they were", async () => {
    open();
    await title();
    expect(field("Link do strony organizatora")).toHaveAttribute("type", "url");
    expect(field("Maksymalna kwota w złotych")).toHaveAttribute(
      "inputmode",
      "numeric",
    );
  });

  it("saves the fields and nothing about the result", async () => {
    await openFilled(FOUND, [{ field: "title", reason: "unsure" }]);
    await userEvent.click(button("Zapisz jako szkic"));
    expect(sentFields()).toStrictEqual(
      expect.objectContaining({ title: "Spotkanie", type: "event" }),
    );
    expect(JSON.stringify(sentFields())).not.toMatch(/unsure|doubt|AI/);
  });
});

describe("the summary above the form", () => {
  const FOUND: Fill["fields"] = {
    type: "event",
    title: "Spotkanie",
    summary: "Krótko",
    location: "Łódź",
    start: { date: "2027-05-10", time: "17:00" },
  };
  type Patch = Partial<RawItemDetails>;

  const region = () =>
    field("Tytuł")
      .closest("form")!
      .querySelector<HTMLElement>('[role="status"]')!;
  const said = () =>
    [...region().querySelectorAll("p")].map((line) => line.textContent);
  const offered = () =>
    screen
      .queryAllByRole("button", {
        name: /Wypełnij przez AI|Spróbuj ponownie|Uzupełnij puste pola/,
      })
      .map((element) => element.textContent);
  const list = (name: string) => {
    const heading = screen.queryByRole("heading", { name });
    if (!heading) return [];
    return within(heading.closest("section")!)
      .getAllByRole("button")
      .map((element) => element.textContent);
  };

  async function show(patch: Patch) {
    mocks.item = rawItem({ state: "waiting_ai", ...patch });
    const view = openRaw();
    await title();
    return view;
  }
  async function arrive(view: ReturnType<typeof open>, patch: Patch) {
    mocks.item = rawItem({ state: "manual", ...patch });
    await view.refresh();
  }

  const WAITING =
    "Pozycja czeka, aż AI ją przeczyta. Możesz już wypełniać formularz.";
  const RUNNING =
    "AI czyta tekst. Możesz już wypełniać formularz: tego, co wpiszesz, nie zmienimy.";
  const OFF = "AI jest wyłączone. Wypełnij formularz ręcznie.";
  const taken = (count: number) =>
    `AI wypełniło pola: ${count}. Porównaj je z tekstem źródła.`;
  const NOT_TAKEN = "AI skończyło czytać tekst.";
  const UNSURE = "AI nie jest pewne, czy ta pozycja pasuje do Kompasu.";
  const TEST_DATA = "To dane testowe, a nie odczyt z tekstu. Nie publikuj ich.";
  const ENDED_DATES = "Daty tej pozycji już minęły.";
  const failed = (why: string) =>
    `AI nie wypełniło formularza: ${why}. Wypełnij go ręcznie albo spróbuj ponownie.`;

  it("is in the page, empty, before there is anything to say", async () => {
    await show({ state: "manual" });
    expect(region()).toBeEmptyDOMElement();
    expect(offered()).toEqual([]);
    expect(screen.queryByRole("heading", { name: /^Do / })).toBeNull();
  });

  it("says nothing of passed dates that were typed by hand", async () => {
    await show({ state: "manual" });
    change("Data rozpoczęcia", "2020-05-10");
    expect(region()).toBeEmptyDOMElement();
  });

  it("is absent from an entry written from nothing", async () => {
    open();
    await title();
    const form = screen.getByLabelText("Tytuł").closest("form")!;
    expect(form.firstElementChild?.tagName).toBe("FIELDSET");
  });

  it.each<[string, Patch, string[], string[]]>([
    [
      "waiting",
      { fill: { status: "waiting" }, canFill: true },
      [WAITING],
      ["Wypełnij przez AI"],
    ],
    ["running", { fill: { status: "running" } }, [RUNNING], []],
    ["off", { fill: { status: "off" } }, [OFF], []],
    [
      "none that can be filled",
      { state: "manual", canFill: true },
      [],
      ["Wypełnij przez AI"],
    ],
    ["none that cannot", { state: "manual" }, [], []],
    [
      "filled",
      { state: "manual", fill: filled(FOUND), canFill: true },
      [taken(5)],
      [],
    ],
    [
      "filled, not sure it belongs",
      { state: "manual", fill: { ...filled(FOUND), unsureRelevant: true } },
      [taken(5), UNSURE],
      [],
    ],
    [
      "filled with test data",
      {
        state: "manual",
        fill: { ...filled(FOUND), test: true },
        canFill: true,
      },
      [taken(5), TEST_DATA],
      ["Wypełnij przez AI"],
    ],
    [
      "test data with AI off",
      { state: "manual", fill: { ...filled(FOUND), test: true } },
      [taken(5), TEST_DATA],
      [],
    ],
    [
      "dates that have passed",
      {
        state: "manual",
        fill: filled({ ...FOUND, start: { date: "2020-05-10" } }),
      },
      [taken(5), ENDED_DATES],
      [],
    ],
    [
      "an end that has passed",
      {
        state: "manual",
        fill: filled({
          ...FOUND,
          start: { date: "2020-05-10" },
          end: { date: "2020-05-11" },
        }),
      },
      [taken(6), ENDED_DATES],
      [],
    ],
    [
      "a future start with an end that has passed",
      {
        state: "manual",
        fill: filled({ ...FOUND, end: { date: "2020-05-11" } }),
      },
      [taken(6), ENDED_DATES],
      [],
    ],
    [
      "an empty reply",
      { state: "manual", fill: filled({}) },
      ["AI nie dodało żadnego pola. Wypełnij formularz ręcznie."],
      [],
    ],
    [
      "a passed deadline without a type",
      { state: "manual", fill: filled({ deadline: { date: "2020-05-10" } }) },
      [taken(1), ENDED_DATES],
      [],
    ],
    [
      "news with a passed date",
      {
        state: "manual",
        fill: filled({ type: "news", start: { date: "2020-05-10" } }),
      },
      [taken(2)],
      [],
    ],
  ])("says what it says for %s", async (_, patch, words, buttons) => {
    await show(patch);
    expect(said()).toEqual(words);
    expect(offered()).toEqual(buttons);
  });

  it.each([
    ["timeout", "model nie odpowiada"],
    ["unavailable", "model nie odpowiada"],
    ["rate_limited", "model nie odpowiada"],
    ["bad_response", "odpowiedź była nieczytelna"],
    ["auth", "błąd ustawień, daj znać administratorowi"],
    ["config", "błąd ustawień, daj znać administratorowi"],
    ["daily_limit", "wykorzystano dzienny limit"],
    ["lost", "praca została przerwana"],
    ["internal", "praca została przerwana"],
  ])("words the failure %s", async (errorCode, why) => {
    await show({
      state: "manual",
      fill: { status: "failed", errorCode },
      canFill: true,
    });
    expect(said()).toEqual([failed(why)]);
    expect(offered()).toEqual(["Spróbuj ponownie"]);
  });

  it("offers no retry when the server would refuse one", async () => {
    await show({
      state: "manual",
      fill: { status: "failed", errorCode: "lost" },
    });
    expect(said()).toEqual([
      "AI nie wypełniło formularza: praca została przerwana. Wypełnij go ręcznie.",
    ]);
    expect(offered()).toEqual([]);
  });

  it("says that the button filled nothing", async () => {
    const view = await show({ fill: { status: "running" } });
    await userEvent.type(field("Tytuł"), "Mój");
    await arrive(view, { fill: filled({ title: "Inny" }) });
    await userEvent.click(button("Uzupełnij puste pola"));
    expect(said()).toEqual([
      "AI nie dodało żadnego pola. Wypełnij formularz ręcznie.",
    ]);
  });

  it("says that the button filled nothing after an earlier result did", async () => {
    const view = await show({ state: "manual", fill: filled(FOUND) });
    expect(said()).toEqual([taken(5)]);
    await userEvent.type(field("Organizator"), "Mój");
    await arrive(view, { fill: filled(FOUND, [], 2) });
    await userEvent.click(button("Uzupełnij puste pola"));
    expect(said()).toEqual([
      "AI nie dodało żadnego pola. Wypełnij formularz ręcznie.",
    ]);
  });

  it("says that a request waits for the connection, until it is back", async () => {
    mocks.ask.mockReturnValue(new Promise(() => {}));
    const view = await show({ state: "manual", canFill: true });
    await userEvent.click(button("Wypełnij przez AI"));
    expect(said()).toEqual([]);
    mocks.connected = false;
    await view.refresh();
    expect(said()).toEqual([
      "Nie ma połączenia z serwerem. Zapytamy AI, gdy wróci.",
    ]);
    mocks.connected = true;
    await view.refresh();
    expect(said()).toEqual([]);
  });

  it("says nothing of the connection without a request", async () => {
    mocks.connected = false;
    await show({ state: "manual", canFill: true });
    expect(said()).toEqual([]);
  });

  it.each<[string, Patch]>([
    ["waiting", { fill: { status: "waiting" }, canFill: true }],
    ["running", { fill: { status: "running" } }],
    ["off", { fill: { status: "off" } }],
    [
      "failed",
      { state: "manual", fill: { status: "failed", errorCode: "lost" } },
    ],
  ])("lets the entry be saved by hand while %s", async (_, patch) => {
    await show(patch);
    const user = await fill();
    await user.click(button("Zapisz jako szkic"));
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(screen.getByText("Zapisano jako szkic.")).toBeInTheDocument();
  });

  it("lists what to check and what to complete, outside the status region", async () => {
    await show({
      state: "manual",
      url: undefined,
      fill: filled(FOUND, [
        { field: "title", reason: "unsure" },
        { field: "start", reason: "unsure" },
      ]),
    });
    expect(list("Do sprawdzenia")).toEqual(["Tytuł", "Data rozpoczęcia"]);
    expect(list("Do uzupełnienia")).toEqual([
      "Organizator",
      "Link do strony organizatora",
    ]);
    expect(within(region()).queryByRole("button")).toBeNull();
    expect(within(region()).queryByRole("list")).toBeNull();
  });

  it.each([
    ["Tytuł", "Tytuł"],
    ["Data rozpoczęcia", "Data rozpoczęcia"],
    ["Etap projektu", "Pomysł"],
    ["Organizator", "Organizator"],
  ])(
    "moves the focus from the list item %s to its field",
    async (item, target) => {
      await show({
        state: "manual",
        fill: filled({ ...FOUND, stages: ["mvp"] }, [
          { field: "title", reason: "unsure" },
          { field: "start", reason: "unsure" },
          { field: "stages", reason: "unsure" },
        ]),
      });
      const scrolled = vi.fn();
      const unit = field(target).closest("[data-unit]") as HTMLElement;
      unit.scrollIntoView = scrolled;
      await userEvent.click(button(item));
      expect(field(target)).toHaveFocus();
      expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
    },
  );

  it("shrinks the lists as the person works", async () => {
    await show({
      state: "manual",
      fill: filled(FOUND, [
        { field: "title", reason: "unsure" },
        { field: "summary", reason: "unsure" },
      ]),
    });
    await userEvent.click(button("Zgadza się: Tytuł"));
    expect(list("Do sprawdzenia")).toEqual(["Streszczenie"]);
    await userEvent.type(field("Streszczenie"), "!");
    expect(
      screen.queryByRole("heading", { name: "Do sprawdzenia" }),
    ).toBeNull();
    await userEvent.type(field("Organizator"), "Fundacja");
    expect(
      screen.queryByRole("heading", { name: "Do uzupełnienia" }),
    ).toBeNull();
  });

  it("keeps the focus when a later result removes the focused list item", async () => {
    const view = await show({
      state: "manual",
      fill: filled(FOUND, [{ field: "title", reason: "unsure" }]),
    });
    button("Tytuł").focus();
    await arrive(view, { fill: filled(FOUND, [], 2) });
    expect(region()).toHaveFocus();
  });

  it("adds no note and no list item for a result it has not taken", async () => {
    const view = await show({ fill: { status: "running" } });
    await userEvent.type(field("Tytuł"), "Mój");
    await arrive(view, {
      fill: filled(FOUND, [{ field: "summary", reason: "unsure" }]),
    });
    expect(said()).toEqual([NOT_TAKEN]);
    expect(offered()).toEqual(["Uzupełnij puste pola"]);
    expect(screen.queryByRole("heading", { name: /^Do / })).toBeNull();
    expect(screen.queryByText("Z AI")).toBeNull();
  });

  it("describes the taken values until the newer result is taken", async () => {
    const view = await show({
      state: "manual",
      fill: filled(FOUND, [{ field: "summary", reason: "unsure" }]),
    });
    await userEvent.type(field("Tytuł"), "!");
    await arrive(view, {
      fill: filled(
        { ...FOUND, organizer: "Fundacja" },
        [{ field: "organizer", reason: "unsure" }],
        2,
      ),
    });
    expect(said()).toEqual([NOT_TAKEN]);
    expect(list("Do sprawdzenia")).toEqual(["Streszczenie"]);
    expect(list("Do uzupełnienia")).toEqual(["Organizator"]);
    await userEvent.click(button("Uzupełnij puste pola"));
    expect(said()).toEqual([taken(1)]);
    expect(list("Do sprawdzenia")).toEqual(["Streszczenie", "Organizator"]);
    expect(region()).toHaveFocus();
  });

  it("fills only empty fields that were never changed", async () => {
    const found: Fill["fields"] = {
      ...FOUND,
      organizer: "Fundacja",
      deadline: { date: "2027-05-01" },
      tags: ["a"],
    };
    const view = await show({
      state: "manual",
      fill: filled({ tags: ["x"] }, [{ field: "tags", reason: "unsure" }]),
    });
    await userEvent.click(button("Zgadza się: Tagi"));
    await userEvent.type(field("Tytuł"), "Mój");
    await userEvent.type(field("Miejsce"), "a{Backspace}");
    await arrive(view, { fill: filled(found, [], 2) });
    halfType("Termin zapisów lub zgłoszeń");
    await userEvent.click(button("Uzupełnij puste pola"));
    expect(field("Tytuł")).toHaveValue("Mój");
    expect(field("Miejsce")).toHaveValue("");
    expect(field("Termin zapisów lub zgłoszeń")).toHaveValue("");
    expect(field("Tagi")).toHaveValue("x");
    expect(field("Organizator")).toHaveValue("Fundacja");
    expect(field("Streszczenie")).toHaveValue("Krótko");
    // Type, summary, organizer and start.
    expect(said()).toEqual([taken(4)]);
    expect(offered()).toEqual([]);
  });

  it("removes the errors of the fields the button fills", async () => {
    const view = await show({ fill: { status: "running" } });
    await userEvent.type(field("Miejsce"), "Łódź");
    await userEvent.click(button("Opublikuj"));
    await arrive(view, { fill: filled({ type: "event", title: "Spotkanie" }) });
    expect(field("Tytuł")).toHaveAttribute("aria-invalid", "true");
    await userEvent.click(button("Uzupełnij puste pola"));
    expect(field("Tytuł")).not.toHaveAttribute("aria-invalid");
    expect(field("Rodzaj")).not.toHaveAttribute("aria-invalid");
    expect(field("Streszczenie")).toHaveAttribute("aria-invalid", "true");
    expect(region()).toHaveFocus();
  });

  it("fills nothing and asks nothing while saving", async () => {
    mocks.create.mockReturnValue(new Promise(() => {}));
    const view = await show({ state: "manual", canFill: true });
    const user = await fill();
    await arrive(view, {
      fill: filled({ ...FOUND, organizer: "Fundacja" }),
      canFill: true,
    });
    await user.click(button("Zapisz jako szkic"));
    const use = button("Uzupełnij puste pola");
    expect(use).toHaveAttribute("aria-disabled", "true");
    await user.click(use);
    expect(field("Organizator")).toHaveValue("");

    await arrive(view, { fill: { status: "none" }, canFill: true });
    expect(button("Wypełnij przez AI")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await user.click(button("Wypełnij przez AI"));
    expect(mocks.ask).not.toHaveBeenCalled();
  });

  it("asks once, and leaves the focus on the status when the button goes", async () => {
    const view = await show({ state: "manual", canFill: true });
    await userEvent.click(button("Wypełnij przez AI"));
    expect(mocks.ask).toHaveBeenCalledExactlyOnceWith({ rawItemId: "raw1" });
    await arrive(view, { state: "waiting_ai", fill: { status: "running" } });
    expect(said()).toEqual([RUNNING]);
    expect(region()).toHaveFocus();
  });

  it("does not take the focus when the button goes without it", async () => {
    const view = await show({ state: "manual", canFill: true });
    field("Tytuł").focus();
    await arrive(view, { state: "waiting_ai", fill: { status: "running" } });
    expect(field("Tytuł")).toHaveFocus();
  });

  it("ignores a second click while the request is on its way", async () => {
    mocks.ask.mockReturnValue(new Promise(() => {}));
    await show({ state: "manual", canFill: true });
    await userEvent.click(button("Wypełnij przez AI"));
    await userEvent.click(button("Wypełnij przez AI"));
    expect(mocks.ask).toHaveBeenCalledOnce();
    expect(button("Wypełnij przez AI")).toHaveAttribute("aria-busy", "true");
    // Saving does not wait for it.
    await userEvent.click(button("Zapisz jako szkic"));
    expect(field("Tytuł")).toHaveAttribute("aria-invalid", "true");
  });

  it.each([
    [
      appError("rate_limited"),
      "Dzienny limit AI jest wykorzystany. Wypełnij formularz ręcznie.",
    ],
    [
      appError("conflict"),
      "Tę pozycję właśnie czyta AI albo ktoś już ją obsłużył.",
    ],
    [appError("switch_off"), OFF],
    [
      appError("forbidden"),
      "Nie masz uprawnień do tej strony. Potrzebna rola: moderator.",
    ],
    [new Error("offline"), GENERAL],
  ])("words the refusal %s in the status region", async (error, words) => {
    mocks.ask.mockRejectedValue(error);
    await show({ state: "manual", canFill: true });
    await userEvent.click(button("Wypełnij przez AI"));
    expect(said()).toEqual([words]);
    expect(button("Wypełnij przez AI")).toHaveFocus();
    await userEvent.type(field("Tytuł"), "Mój");
    expect(field("Tytuł")).toHaveValue("Mój");
  });

  it.each<[string, Patch]>([
    ["the run state", { fill: { status: "running" }, canFill: true }],
    ["whether AI can be asked", { fill: { status: "none" }, canFill: false }],
    ["the result", { fill: filled(FOUND, [], 2), canFill: true }],
  ])("drops the refusal when %s changes", async (what, patch) => {
    mocks.ask.mockRejectedValue(appError("conflict"));
    const view = await show({
      state: "manual",
      fill:
        what === "the result"
          ? { ...filled(FOUND), test: true }
          : { status: "none" },
      canFill: true,
    });
    await userEvent.click(button("Wypełnij przez AI"));
    const refusal = "Tę pozycję właśnie czyta AI albo ktoś już ją obsłużył.";
    await view.refresh();
    expect(said()).toContain(refusal);
    await arrive(view, patch);
    expect(said()).not.toContain(refusal);
  });

  it("drops the refusal on the next try", async () => {
    mocks.ask.mockRejectedValueOnce(appError("rate_limited"));
    await show({ state: "manual", canFill: true });
    await userEvent.click(button("Wypełnij przez AI"));
    expect(said()).toHaveLength(1);
    await userEvent.click(button("Wypełnij przez AI"));
    expect(said()).toEqual([]);
  });

  it("says and offers nothing once someone else used the item", async () => {
    mocks.ask.mockRejectedValue(appError("rate_limited"));
    const view = await show({
      state: "manual",
      fill: filled(FOUND, [{ field: "title", reason: "unsure" }]),
      canFill: false,
    });
    expect(list("Do sprawdzenia")).toEqual(["Tytuł"]);
    button("Tytuł").focus();
    await arrive(view, {
      state: "discarded",
      fill: { status: "failed", errorCode: "lost" },
    });
    expect(region()).toBeEmptyDOMElement();
    expect(region()).toHaveFocus();
    expect(offered()).toEqual([]);
    expect(screen.queryByRole("heading", { name: /^Do / })).toBeNull();
    expect(
      screen.getByText("Ta pozycja została już obsłużona."),
    ).toBeInTheDocument();
  });

  // jsdom lays nothing out: the summary and the field are put where the test says.
  it.each([
    ["grows", 100, 140, 1],
    ["stays as high", 100, 100, 0],
  ])(
    "when the summary %s, a focused field keeps its place",
    async (_, before, after, calls) => {
      const view = await show({ fill: { status: "waiting" } });
      const scrollBy = vi.fn();
      vi.stubGlobal("scrollBy", scrollBy);
      const running = () => said()[0] === RUNNING;
      vi.spyOn(
        region().parentElement!,
        "getBoundingClientRect",
      ).mockImplementation(
        () => new DOMRect(0, 0, 100, running() ? after : before),
      );
      const input = field("Tytuł");
      input.focus();
      vi.spyOn(input, "getBoundingClientRect").mockImplementation(
        () => new DOMRect(0, running() ? 340 : 300, 100, 20),
      );
      await arrive(view, { state: "waiting_ai", fill: { status: "running" } });
      expect(scrollBy).toHaveBeenCalledTimes(calls);
      if (calls) {
        expect(scrollBy).toHaveBeenCalledWith({ top: 40, behavior: "instant" });
      }
    },
  );
});
