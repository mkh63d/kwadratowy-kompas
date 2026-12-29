import { afterEach, describe, expect, it, vi } from "vitest";
import { httpsUrl } from "./httpsUrl";

describe("httpsUrl", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("accepts an https address", () => {
    expect(httpsUrl("https://example.org/a?b=1")?.href).toBe(
      "https://example.org/a?b=1",
    );
  });

  it("works without URL.canParse, which older browsers lack", () => {
    const OldUrl = class extends URL {};
    Object.defineProperty(OldUrl, "canParse", { value: undefined });
    vi.stubGlobal("URL", OldUrl);
    expect(typeof URL.canParse).toBe("undefined");
    expect(httpsUrl("https://example.org/")?.href).toBe("https://example.org/");
    expect(httpsUrl("not an address")).toBeUndefined();
  });

  it.each([
    undefined,
    "",
    "http://example.org",
    "javascript:alert(1)",
    "data:text/html,x",
    "//example.org",
    "/relative",
    "example.org",
    "https://name@example.org",
    "https://name:pass@example.org",
    "https://",
  ])("refuses %s", (value) => {
    expect(httpsUrl(value)).toBeUndefined();
  });
});
