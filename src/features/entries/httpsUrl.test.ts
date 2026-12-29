import { describe, expect, it } from "vitest";
import { httpsUrl } from "./httpsUrl";

describe("httpsUrl", () => {
  it("accepts an https address", () => {
    expect(httpsUrl("https://example.org/a?b=1")?.href).toBe(
      "https://example.org/a?b=1",
    );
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
