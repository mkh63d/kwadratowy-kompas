import { describe, expect, it } from "vitest";
import { GET } from "../sitemap.js";

describe("/api/sitemap", () => {
  it("answers 501 to GET", async () => {
    const response = GET();
    expect(response.status).toBe(501);
    await expect(response.json()).resolves.toEqual({
      error: "not_implemented",
    });
  });
});
