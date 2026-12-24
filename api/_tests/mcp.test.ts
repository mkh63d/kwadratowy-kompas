import { describe, expect, it } from "vitest";
import { GET, POST } from "../mcp.js";

describe("/api/mcp", () => {
  it.each([
    ["GET", GET],
    ["POST", POST],
  ])("answers 501 to %s", async (_, handler) => {
    const response = handler();
    expect(response.status).toBe(501);
    await expect(response.json()).resolves.toEqual({
      error: "not_implemented",
    });
  });
});
