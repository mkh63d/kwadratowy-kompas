import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName, type FunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import { StrictMode, useSyncExternalStore } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildRoutes, collectFeatures } from "../../app/router";
import accounts from "./feature";

type Row = {
  userId: string;
  email?: string;
  emailConfirmed: boolean;
  role: string;
  createdAt: number;
};

const mocks = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    role: "admin",
    registration: false,
    connected: true,
    rows: [] as object[],
    status: "Exhausted",
    version: 0,
    listeners,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    asked: vi.fn(),
    loadMore: vi.fn<(numItems: number) => void>(),
    setRole: vi.fn<(args: unknown) => Promise<unknown>>(),
    endSessions: vi.fn<(args: unknown) => Promise<{ ended: number }>>(),
    signOut: vi.fn<() => Promise<void>>(),
  };
});

vi.mock("convex/react", () => ({
  useConvexAuth: () => ({ isLoading: false, isAuthenticated: true }),
  useQuery: (query: FunctionReference<"query">) => {
    useSyncExternalStore(mocks.subscribe, () => mocks.version);
    return getFunctionName(query) === "accounts/queries:me"
      ? { role: mocks.role, email: "admin@example.com" }
      : { registration: mocks.registration };
  },
  usePaginatedQuery: () => {
    useSyncExternalStore(mocks.subscribe, () => mocks.version);
    mocks.asked();
    return {
      results: mocks.rows,
      status: mocks.status,
      loadMore: mocks.loadMore,
    };
  },
  useMutation: (mutation: FunctionReference<"mutation">) =>
    getFunctionName(mutation) === "accounts/mutations:setRole"
      ? mocks.setRole
      : mocks.endSessions,
  useQueries: (queries: Record<string, unknown>) =>
    "me" in queries ? { me: { role: mocks.role } } : { ping: { ok: true } },
  useConvexConnectionState: () => {
    useSyncExternalStore(mocks.subscribe, () => mocks.version);
    return { isWebSocketConnected: mocks.connected };
  },
}));
vi.mock("@convex-dev/auth/react", () => ({
  useAuthActions: () => ({ signOut: mocks.signOut }),
}));
vi.mock("../../routes/HomePage", () => ({
  HomePage: () => <h1>Home page</h1>,
}));

const AT = Date.UTC(2026, 10, 3, 12);
const account = (id: string, patch: Partial<Row> = {}): Row => ({
  userId: id,
  email: `${id}@example.com`,
  emailConfirmed: true,
  role: "user",
  createdAt: AT,
  ...patch,
});
const ADMIN = account("admin", { role: "admin" });
const MOD = account("mod", { role: "moderator" });
const NEW = account("new", { emailConfirmed: false });

function change(patch: Partial<typeof mocks>) {
  act(() => {
    Object.assign(mocks, patch);
    mocks.version += 1;
    mocks.listeners.forEach((listener) => listener());
  });
}

async function open() {
  const features = collectFeatures({
    "../features/accounts-admin/feature.tsx": { default: accounts },
  });
  const router = createMemoryRouter(buildRoutes(features, false), {
    initialEntries: ["/panel/konta"],
  });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  if (mocks.role === "admin") {
    await (mocks.rows.length > 0
      ? screen.findAllByRole("listitem")
      : screen.findByRole("button", { name: "Pokaż więcej" }));
  }
  return userEvent.setup();
}

const button = (name: string) => screen.getByRole("button", { name });
const roleButton = (who: string) => button(`Zmień rolę: ${who}`);
const sessionsButton = (who: string) => button(`Zakończ sesje: ${who}`);
const radio = (name: RegExp) => screen.getByRole("radio", { name });
const save = (who: string) => button(`Zapisz rolę: ${who}`);
const confirmEnd = (who: string) => button(`Tak, zakończ sesje: ${who}`);
const appError = (code: string) => new ConvexError({ code, message: "hidden" });
const announced = (text: string | RegExp) =>
  screen.getByText(text).closest('[role="status"]');

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

beforeEach(() => {
  vi.stubEnv("VITE_CONVEX_URL", "https://example.convex.cloud");
  mocks.role = "admin";
  mocks.registration = false;
  mocks.connected = true;
  mocks.rows = [NEW, MOD, ADMIN];
  mocks.status = "Exhausted";
  mocks.setRole.mockResolvedValue(null);
  mocks.endSessions.mockResolvedValue({ ended: 2 });
  mocks.signOut.mockResolvedValue();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("who may open it", () => {
  it("registers a menu link for admins only", () => {
    expect(accounts.path).toBe("/panel/konta");
    expect(accounts.links).toEqual([
      { place: "panel", label: "Konta", minRole: "admin" },
    ]);
  });

  it.each(["moderator", "user"])("asks for no account for a %s", async (r) => {
    mocks.role = r;
    await open();
    expect(
      screen.getByText(
        "Nie masz uprawnień do tej strony. Potrzebna rola: administrator.",
      ),
    ).toBeInTheDocument();
    expect(mocks.asked).not.toHaveBeenCalled();
  });
});

describe("the list", () => {
  it("shows e-mail, confirmation, role and date in the server's order", async () => {
    mocks.rows = [NEW, ADMIN, account("x", { email: undefined })];
    await open();
    const [first, second, third] = screen.getAllByRole("listitem");
    expect(first).toHaveTextContent(
      "new@example.comUżytkownik · E-mail niepotwierdzonyKonto założono 3 listopada 2026",
    );
    expect(second).toHaveTextContent(
      "Administrator · To Ty · E-mail potwierdzony",
    );
    expect(
      within(third!).getByRole("heading", { name: "Konto bez adresu" }),
    ).toBeInTheDocument();
  });

  it("tells accounts without an address apart", async () => {
    mocks.rows = [
      account("a", { email: undefined }),
      account("b", { email: undefined, createdAt: AT + 60_000 }),
    ];
    await open();
    const names = screen
      .getAllByRole("button", { name: /^Zmień rolę/ })
      .map((node) => node.getAttribute("aria-label"));
    expect(new Set(names).size).toBe(2);
  });

  it("goes on loading past an empty page", async () => {
    mocks.rows = [];
    mocks.status = "CanLoadMore";
    await open();
    expect(mocks.loadMore).toHaveBeenCalledWith(20);
    expect(screen.getByText("Wczytuję…")).toBeInTheDocument();
  });

  it("warns while registration is on, and only then", async () => {
    await open();
    expect(screen.queryByText(/Rejestracja jest/)).not.toBeInTheDocument();
    change({ registration: true });
    expect(announced(/Rejestracja jest włączona/)).toHaveTextContent(
      "Rejestracja jest włączona: każdy może teraz założyć konto. Wyłącz ją, gdy nowa osoba potwierdzi kod.",
    );
  });
});

describe("changing a role", () => {
  it("confirms in the page, then shows only what the server says", async () => {
    const answer = deferred<null>();
    mocks.setRole.mockReturnValue(answer.promise);
    const user = await open();
    await user.click(roleButton("mod@example.com"));
    expect(radio(/^Moderator \(teraz\)/)).toHaveFocus();
    expect(save("mod@example.com")).toHaveAttribute("aria-disabled", "true");
    await user.click(save("mod@example.com"));
    expect(mocks.setRole).not.toHaveBeenCalled();

    await user.click(radio(/^Administrator/));
    expect(
      screen.getByText(
        "Zmiana roli konta mod@example.com: z „Moderator” na „Administrator”.",
      ),
    ).toBeInTheDocument();
    await user.dblClick(save("mod@example.com"));
    expect(mocks.setRole).toHaveBeenCalledExactlyOnceWith({
      userId: "mod",
      role: "admin",
    });
    expect(screen.getAllByRole("listitem")[1]).toHaveTextContent(
      "mod@example.comModerator ·",
    );
    for (const off of [
      button("Anuluj"),
      roleButton("new@example.com"),
      sessionsButton("mod@example.com"),
    ]) {
      expect(off).toHaveAttribute("aria-disabled", "true");
      await user.click(off);
    }
    await user.keyboard("{Escape}");
    expect(radio(/^Administrator/)).toBeChecked();

    change({ rows: [NEW, { ...MOD, role: "admin" }, ADMIN] });
    expect(screen.queryByText(/Ktoś zmienił/)).not.toBeInTheDocument();
    save("mod@example.com").focus();
    await act(() => {
      answer.resolve(null);
      return answer.promise;
    });
    expect(
      announced("Zapisano rolę: Administrator. Konto: mod@example.com."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(roleButton("mod@example.com")).toHaveFocus();
  });

  it("keeps (teraz) on the saved role and warns nobody else", async () => {
    const user = await open();
    await user.click(roleButton("mod@example.com"));
    await user.click(radio(/^Użytkownik/));
    expect(radio(/^Moderator \(teraz\)/)).not.toBeChecked();
    expect(radio(/^Użytkownik/)).not.toHaveAccessibleName(/teraz/);
    expect(screen.queryByText(/Zmieniasz własną rolę/)).not.toBeInTheDocument();
  });

  it("leaves a refusal behind with its account", async () => {
    mocks.setRole.mockRejectedValue(appError("invalid"));
    const user = await open();
    await user.click(roleButton("mod@example.com"));
    await user.click(radio(/^Użytkownik/));
    await user.click(save("mod@example.com"));
    expect(announced(/Coś poszło nie tak/)).toBeInTheDocument();
    await user.click(roleButton("new@example.com"));
    expect(screen.queryByText(/Coś poszło nie tak/)).not.toBeInTheDocument();
  });

  it.each([
    [ADMIN, /^Moderator/, "conflict", /To jedyny administrator/],
    [MOD, /^Użytkownik/, "conflict", /Ktoś zmienił to konto/],
    [MOD, /^Użytkownik/, "forbidden", /Potrzebna rola: administrator/],
    [MOD, /^Użytkownik/, "not_found", /Tego konta już nie ma/],
    [MOD, /^Użytkownik/, "invalid", /Coś poszło nie tak/],
  ])("explains a refusal (%#)", async (row, pick, code, message) => {
    mocks.setRole.mockRejectedValue(appError(code));
    const user = await open();
    await user.click(roleButton(row.email!));
    await user.click(radio(pick));
    await user.click(save(row.email!));
    expect(announced(message)).toBeInTheDocument();
    expect(screen.queryByText(/hidden/)).not.toBeInTheDocument();
    expect(save(row.email!)).toHaveFocus();
  });

  it("offers no raise for an unconfirmed address and says why", async () => {
    const user = await open();
    await user.click(roleButton("new@example.com"));
    expect(radio(/^Użytkownik \(teraz\)/)).toHaveFocus();
    expect(radio(/^Moderator/)).toBeDisabled();
    expect(radio(/^Administrator/)).toBeDisabled();
    expect(radio(/^Moderator/)).toHaveAccessibleDescription(
      "Wyższą rolę nadasz, gdy ta osoba potwierdzi swój e-mail.",
    );
  });

  it("explains a conflict about an unconfirmed address", async () => {
    mocks.rows = [account("new")];
    mocks.setRole.mockRejectedValue(appError("conflict"));
    const user = await open();
    await user.click(roleButton("new@example.com"));
    await user.click(radio(/^Moderator/));
    change({ rows: [NEW] });
    await user.click(save("new@example.com"));
    expect(
      screen.getAllByText(/gdy ta osoba potwierdzi swój e-mail/),
    ).toHaveLength(2);
  });

  it("drops the choice when someone else changes the account", async () => {
    const user = await open();
    await user.click(roleButton("mod@example.com"));
    await user.click(radio(/^Administrator/));
    change({ rows: [NEW, { ...MOD, role: "user" }, ADMIN] });
    expect(announced(/Ktoś zmienił w międzyczasie/)).toHaveTextContent(
      "Teraz: Użytkownik.",
    );
    expect(radio(/^Użytkownik \(teraz\)/)).toBeChecked();
    expect(save("mod@example.com")).toHaveAttribute("aria-disabled", "true");
  });

  it.each([
    [/^Moderator/, "Stracisz przełączniki i konta, także tę stronę."],
    [/^Użytkownik/, "Stracisz dostęp do całego panelu, także do tej strony."],
  ])("says what an admin loses (%s)", async (pick, loss) => {
    const user = await open();
    await user.click(roleButton("admin@example.com"));
    await user.click(radio(pick));
    expect(
      screen.getByText(`Zmieniasz własną rolę. ${loss}`),
    ).toBeInTheDocument();
  });

  it("closes the page when the admin's own role is gone", async () => {
    const user = await open();
    await user.click(roleButton("admin@example.com"));
    change({ role: "moderator" });
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: "Konta" }),
    ).toHaveFocus();
    expect(screen.getByText(/Potrzebna rola: administrator/)).toBeVisible();
  });

  it.each(["Anuluj", "Escape"])("backs out with %s", async (how) => {
    const user = await open();
    await user.click(roleButton("mod@example.com"));
    if (how === "Anuluj") await user.click(button("Anuluj"));
    else await user.keyboard("{Escape}");
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(roleButton("mod@example.com")).toHaveFocus();
    expect(mocks.setRole).not.toHaveBeenCalled();
  });

  it("keeps the panel open through a double click", async () => {
    const user = await open();
    await user.dblClick(roleButton("mod@example.com"));
    expect(roleButton("mod@example.com")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("says that a change is still waiting for the connection", async () => {
    mocks.setRole.mockReturnValue(new Promise(() => {}));
    const user = await open();
    await user.click(roleButton("mod@example.com"));
    await user.click(radio(/^Użytkownik/));
    await user.click(save("mod@example.com"));
    change({ connected: false });
    expect(announced(/Zmiana wciąż czeka/)).toBeInTheDocument();
  });
});

describe("ending sessions", () => {
  const ADVICE = /najpierw obniż rolę/;

  it("asks first, with the advice for someone who has a role", async () => {
    const user = await open();
    await user.click(sessionsButton("mod@example.com"));
    expect(button("Anuluj")).toHaveFocus();
    expect(confirmEnd("mod@example.com")).toHaveAccessibleDescription(
      /mod@example\.com zostanie wylogowane.*do godziny.*najpierw obniż rolę/,
    );
    expect(mocks.endSessions).not.toHaveBeenCalled();
    await user.click(sessionsButton("new@example.com"));
    expect(screen.queryByText(ADVICE)).not.toBeInTheDocument();
  });

  it("does not send an admin to lower their own role first", async () => {
    const user = await open();
    await user.click(sessionsButton("admin@example.com"));
    expect(confirmEnd("admin@example.com")).toHaveAccessibleDescription(
      /Nie obniżaj najpierw swojej roli, bo zamknie to ten ekran: zacznij od sesji\./,
    );
    expect(screen.queryByText(ADVICE)).not.toBeInTheDocument();
    await user.click(sessionsButton("mod@example.com"));
    expect(screen.getByText(ADVICE)).toBeInTheDocument();
    expect(screen.queryByText(/swojej roli/)).not.toBeInTheDocument();
  });

  it("cannot be backed out of while the calls run", async () => {
    mocks.endSessions.mockReturnValue(new Promise(() => {}));
    const user = await open();
    await user.click(sessionsButton("mod@example.com"));
    await user.click(confirmEnd("mod@example.com"));
    await user.click(button("Anuluj"));
    expect(confirmEnd("mod@example.com")).toBeInTheDocument();
  });

  it("repeats while a call ends a full batch", async () => {
    mocks.endSessions
      .mockResolvedValueOnce({ ended: 1000 })
      .mockResolvedValueOnce({ ended: 1000 })
      .mockResolvedValueOnce({ ended: 3 });
    const user = await open();
    await user.click(sessionsButton("mod@example.com"));
    await user.click(confirmEnd("mod@example.com"));
    expect(mocks.endSessions.mock.calls).toEqual(
      Array(3).fill([{ userId: "mod" }]),
    );
    expect(
      announced("Zakończono sesje. Konto: mod@example.com."),
    ).toBeInTheDocument();
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(sessionsButton("mod@example.com")).toHaveFocus();
  });

  it("warns about one's own sessions and signs out after the last call", async () => {
    mocks.endSessions
      .mockResolvedValueOnce({ ended: 1000 })
      .mockResolvedValueOnce({ ended: 1 });
    const user = await open();
    await user.click(sessionsButton("admin@example.com"));
    expect(
      screen.getByText(
        "Wylogujesz się na wszystkich urządzeniach, także na tym.",
      ),
    ).toBeInTheDocument();
    await user.click(confirmEnd("admin@example.com"));
    expect(mocks.signOut).toHaveBeenCalledOnce();
    expect(mocks.signOut.mock.invocationCallOrder[0]).toBeGreaterThan(
      mocks.endSessions.mock.invocationCallOrder[1]!,
    );
  });

  it("sends one request for a double click", async () => {
    mocks.endSessions.mockReturnValue(new Promise(() => {}));
    const user = await open();
    await user.click(sessionsButton("mod@example.com"));
    await user.dblClick(confirmEnd("mod@example.com"));
    await user.keyboard("{Enter}");
    expect(mocks.endSessions).toHaveBeenCalledOnce();
  });

  it.each([
    ["not_found", /Tego konta już nie ma/],
    ["invalid", /Nie udało się zakończyć wszystkich sesji/],
  ])("keeps the question open after %s", async (code, message) => {
    mocks.endSessions
      .mockResolvedValueOnce({ ended: 1000 })
      .mockRejectedValueOnce(appError(code));
    const user = await open();
    await user.click(sessionsButton("admin@example.com"));
    await user.click(confirmEnd("admin@example.com"));
    expect(announced(message)).toBeInTheDocument();
    expect(confirmEnd("admin@example.com")).toHaveFocus();
    expect(mocks.signOut).not.toHaveBeenCalled();
  });
});
