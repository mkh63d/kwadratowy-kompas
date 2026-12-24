import { afterEach, describe, expect, it, vi } from "vitest";
import {
  generateIngestToken,
  hashIngestToken,
  parseIngestToken,
  timingSafeEqualHex,
} from "./ingestToken";

const SPEC_PATTERN = /^kki\.([a-z0-9-]+)\.([A-Za-z0-9_-]{43})$/;
const SOURCE = "startupywpolsce-wa";

// FIPS 180-2 test vector for the input "abc".
const ABC_DIGEST =
  "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

function stubRandomBytes(fill: number) {
  return vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => {
    new Uint8Array(array.buffer).fill(fill);
    return array;
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("generateIngestToken", () => {
  it("matches the spec pattern and differs between calls", () => {
    const first = generateIngestToken(SOURCE);
    const second = generateIngestToken(SOURCE);
    expect(first).toMatch(SPEC_PATTERN);
    expect(second).toMatch(SPEC_PATTERN);
    expect(first).not.toBe(second);
  });

  it("takes 32 secret bytes from crypto.getRandomValues", () => {
    const random = stubRandomBytes(0);
    expect(generateIngestToken(SOURCE)).toBe(`kki.${SOURCE}.${"A".repeat(43)}`);
    expect(random).toHaveBeenCalledTimes(1);
    expect(random.mock.calls[0]?.[0]).toHaveLength(32);
  });

  it("encodes as unpadded base64url", () => {
    // 0xfb bytes produce both "+" and "/" in plain base64.
    stubRandomBytes(0xfb);
    const secret = generateIngestToken(SOURCE).split(".")[2];
    expect(secret).toBe(`${"-_v7".repeat(10)}-_s`);
  });
});

describe("parseIngestToken", () => {
  const secret = "a".repeat(43);

  it("returns the source key of a valid token", () => {
    expect(parseIngestToken(`kki.${SOURCE}.${secret}`)).toEqual({
      sourceKey: SOURCE,
    });
    expect(parseIngestToken(generateIngestToken(SOURCE))).toEqual({
      sourceKey: SOURCE,
    });
  });

  it.each([
    ["a wrong prefix", `kkx.${SOURCE}.${secret}`],
    ["an upper-case key", `kki.Startupy.${secret}`],
    ["an empty key", `kki..${secret}`],
    ["a 42-char secret", `kki.${SOURCE}.${"a".repeat(42)}`],
    ["a 44-char secret", `kki.${SOURCE}.${"a".repeat(44)}`],
    ["a non-base64url secret", `kki.${SOURCE}.${"a".repeat(42)}+`],
    ["an extra segment", `kki.${SOURCE}.${secret}.x`],
    ["a leading space", ` kki.${SOURCE}.${secret}`],
    ["a trailing newline", `kki.${SOURCE}.${secret}\n`],
    ["an empty string", ""],
    ["_ after the prefix", `kki_${SOURCE}.${secret}`],
    [": after the prefix", `kki:${SOURCE}.${secret}`],
    ["_ before the secret", `kki.${SOURCE}_${secret}`],
    [": before the secret", `kki.${SOURCE}:${secret}`],
  ])("returns null for %s", (_, token) => {
    expect(parseIngestToken(token)).toBeNull();
  });
});

describe("hashIngestToken", () => {
  it("is the SHA-256 hex digest", async () => {
    await expect(hashIngestToken("abc")).resolves.toBe(ABC_DIGEST);
  });

  it("covers the whole token string, not only the secret", async () => {
    const token = ["kki", "invented", "abc"].join(".");
    await expect(hashIngestToken(token)).resolves.toBe(
      "e8e6528e701c6e027cee4ab3be60b7409413dba140f9cff5362f7e1a93b4801f",
    );
  });
});

describe("timingSafeEqualHex", () => {
  it("is true for equal strings", () => {
    expect(timingSafeEqualHex(ABC_DIGEST, ABC_DIGEST.slice())).toBe(true);
  });

  it.each([0, 31, 63])("is false when only char %i differs", (index) => {
    const changed = ABC_DIGEST[index] === "0" ? "1" : "0";
    const other =
      ABC_DIGEST.slice(0, index) + changed + ABC_DIGEST.slice(index + 1);
    expect(timingSafeEqualHex(ABC_DIGEST, other)).toBe(false);
  });

  it("is false for different lengths", () => {
    expect(timingSafeEqualHex(ABC_DIGEST, ABC_DIGEST.slice(0, -1))).toBe(false);
    expect(timingSafeEqualHex("", "a")).toBe(false);
  });
});
