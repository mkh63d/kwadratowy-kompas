import { afterEach, describe, expect, it, vi } from "vitest";
import { fallbackTokenStorage } from "./tokenStorage";

function blocked(): never {
  throw new DOMException("blocked", "SecurityError");
}

describe("fallbackTokenStorage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("keeps the default storage when it works, leaving nothing behind", () => {
    expect(fallbackTokenStorage()).toBeUndefined();
    expect(window.localStorage).toHaveLength(0);
  });

  it.each([
    [
      "reading the property throws",
      () => vi.spyOn(window, "localStorage", "get").mockImplementation(blocked),
    ],
    [
      "writing throws",
      () => vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked),
    ],
  ])("falls back to memory when %s", async (_, breakStorage) => {
    breakStorage();
    const storage = fallbackTokenStorage()!;
    expect(await storage.getItem("key")).toBeNull();
    await storage.setItem("key", "value");
    expect(await storage.getItem("key")).toBe("value");
    await storage.removeItem("key");
    expect(await storage.getItem("key")).toBeNull();
  });
});
