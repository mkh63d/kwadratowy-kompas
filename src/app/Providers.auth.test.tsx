// The real client and auth provider, with a socket that never connects.
import { act, render, screen } from "@testing-library/react";
import { ConvexHttpClient } from "convex/browser";
import { ConvexReactClient } from "convex/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { Providers } from "./Providers";

vi.mock("../routes/HomePage", () => ({
  HomePage: () => <h1>Home page</h1>,
}));

const URL = "https://example.convex.cloud";
const NAMESPACE = "httpsexampleconvexcloud";
const JWT_KEY = `__convexAuthJWT_${NAMESPACE}`;
const REFRESH_KEY = `__convexAuthRefreshToken_${NAMESPACE}`;

class SilentSocket {
  close() {}
  send() {}
}

function blocked(): never {
  throw new DOMException("blocked", "SecurityError");
}

async function settle() {
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

describe("Providers with the real auth provider", () => {
  beforeEach(() => {
    vi.stubGlobal("WebSocket", SilentSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  it("ignores ?code= and keeps the stored tokens", async () => {
    const calls = [
      vi.spyOn(ConvexHttpClient.prototype, "action"),
      vi.spyOn(ConvexReactClient.prototype, "action"),
    ].map((spy) => spy.mockResolvedValue({ tokens: null }));
    window.localStorage.setItem(JWT_KEY, "stored-jwt");
    window.localStorage.setItem(REFRESH_KEY, "stored-refresh");
    window.history.replaceState({}, "", "/?code=abc");

    render(<Providers convexUrl={URL}>child</Providers>);
    await settle();

    for (const call of calls) expect(call).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(JWT_KEY)).toBe("stored-jwt");
    expect(window.localStorage.getItem(REFRESH_KEY)).toBe("stored-refresh");
  });

  it.each([
    [
      "site storage is blocked",
      () => vi.spyOn(window, "localStorage", "get").mockImplementation(blocked),
    ],
    [
      "storage refuses writes",
      () => vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked),
    ],
  ])("renders the online page when %s", async (_, breakStorage) => {
    breakStorage();
    vi.stubEnv("VITE_CONVEX_URL", URL);

    render(<App />);
    await settle();

    expect(
      screen.getByRole("heading", { level: 1, name: "Home page" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Kod źródłowy" }),
    ).toBeInTheDocument();
  });
});
