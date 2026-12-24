import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import {
  assert,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { internal } from "../_generated/api";
import type { AppErrorCode } from "../lib/errors";
import {
  generateIngestToken,
  hashIngestToken,
  parseIngestToken,
  timingSafeEqualHex,
} from "../lib/ingestToken";
import schema from "../schema";

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

const WHATSAPP = "startupywpolsce-wa";
const SCRAPER = "invented-scraper";
const CONSOLE_METHODS = [
  "log",
  "info",
  "warn",
  "error",
  "debug",
  "trace",
] as const;

let consoleSpies: MockInstance[];

beforeEach(() => {
  consoleSpies = CONSOLE_METHODS.map((method) => vi.spyOn(console, method));
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function newTest() {
  const t = convexTest(schema, modules);
  await t.mutation(internal.sources.seed.run, {});
  await t.run((ctx) =>
    ctx.db.insert("sources", {
      key: SCRAPER,
      name: "Invented scraper",
      kind: "scraper",
      noCrosspost: false,
      newsSiteOnly: false,
    }),
  );
  return t;
}

type T = Awaited<ReturnType<typeof newTest>>;

function rotate(t: T, sourceKey: string) {
  return t.action(internal.sources.cli.rotateIngestToken, { sourceKey });
}

function revoke(t: T, sourceKey: string) {
  return t.mutation(internal.sources.cli.revokeIngestToken, { sourceKey });
}

function storedHash(t: T, sourceKey: string) {
  return t.query(internal.sources.queries.getIngestTokenHash, { sourceKey });
}

function allSources(t: T) {
  return t.run((ctx) => ctx.db.query("sources").collect());
}

async function sourceByKey(t: T, key: string) {
  return (await allSources(t)).find((source) => source.key === key)!;
}

async function rejection(promise: Promise<unknown>) {
  const error = await promise.then(
    () => {
      throw new Error("expected the call to be rejected");
    },
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ConvexError);
  return error as ConvexError<{ code: AppErrorCode; message?: string }>;
}

async function errorCode(promise: Promise<unknown>) {
  return (await rejection(promise)).data.code;
}

function expectNoLeak(text: string, token: string) {
  const secret = token.split(".")[2];
  assert(secret);
  const WINDOW = 8;
  for (let start = 0; start + WINDOW <= secret.length; start++) {
    expect(text).not.toContain(secret.slice(start, start + WINDOW));
  }
}

function consoleOutput() {
  return consoleSpies
    .flatMap((spy) => spy.mock.calls)
    .flat()
    .map((value) =>
      value instanceof Error
        ? `${value.message}\n${value.stack}`
        : JSON.stringify(value),
    )
    .join("\n");
}

describe("internal.sources.cli.rotateIngestToken", () => {
  it.each([WHATSAPP, SCRAPER])(
    "returns a token for %s and stores only its hash",
    async (sourceKey) => {
      const t = await newTest();
      const startedAt = Date.now();
      const result = await rotate(t, sourceKey);
      expect(Object.keys(result)).toEqual(["token"]);
      expect(parseIngestToken(result.token)).toEqual({ sourceKey });
      const source = await sourceByKey(t, sourceKey);
      expect(source.ingestTokenHash).toBe(await hashIngestToken(result.token));
      expect(source.ingestTokenRotatedAt).toBeGreaterThanOrEqual(startedAt);
      expect(source.ingestTokenRotatedAt).toBeLessThanOrEqual(Date.now());
      expect(Object.values(source)).not.toContain(result.token);
      expectNoLeak(JSON.stringify(await allSources(t)), result.token);
    },
  );

  it("replaces the hash so the previous token stops matching", async () => {
    const t = await newTest();
    const first = await rotate(t, WHATSAPP);
    const second = await rotate(t, WHATSAPP);
    const stored = (await storedHash(t, WHATSAPP))!;
    expect(timingSafeEqualHex(await hashIngestToken(first.token), stored)).toBe(
      false,
    );
    expect(
      timingSafeEqualHex(await hashIngestToken(second.token), stored),
    ).toBe(true);
  });

  it("changes only the requested source", async () => {
    const t = await newTest();
    await rotate(t, SCRAPER);
    await expect(storedHash(t, WHATSAPP)).resolves.toBeNull();
  });

  it("never prints any part of the token", async () => {
    const t = await newTest();
    const first = await rotate(t, WHATSAPP);
    const second = await rotate(t, WHATSAPP);
    await revoke(t, WHATSAPP);
    expectNoLeak(consoleOutput(), first.token);
    expectNoLeak(consoleOutput(), second.token);
  });

  it.each(["invented_scraper", "invented.scraper", "Invented"])(
    "rejects the existing key %s that no token can carry",
    async (key) => {
      const t = await newTest();
      await t.run((ctx) =>
        ctx.db.insert("sources", {
          key,
          name: "Invented",
          kind: "scraper",
          noCrosspost: false,
          newsSiteOnly: false,
        }),
      );
      const before = await allSources(t);
      await expect(errorCode(rotate(t, key))).resolves.toBe("invalid");
      await expect(allSources(t)).resolves.toStrictEqual(before);
    },
  );

  it("keeps not_found for an unknown key that no token can carry", async () => {
    const t = await newTest();
    await expect(errorCode(rotate(t, "no_such_source"))).resolves.toBe(
      "not_found",
    );
  });

  it.each([
    ["no-such-source", "not_found"],
    ["manual", "invalid"],
    ["form", "invalid"],
  ])(
    "rejects %s with %s, writes nothing and leaks nothing",
    async (sourceKey, code) => {
      const t = await newTest();
      const before = await allSources(t);
      // Fixes the discarded token's secret so the error and logs can be searched for it.
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => {
        new Uint8Array(array.buffer).set(bytes);
        return array;
      });
      const token = generateIngestToken(sourceKey);
      const error = await rejection(rotate(t, sourceKey));
      expect(error.data.code).toBe(code);
      expectNoLeak(
        `${error.message}\n${error.stack}\n${JSON.stringify(error.data)}`,
        token,
      );
      expectNoLeak(consoleOutput(), token);
      await expect(allSources(t)).resolves.toStrictEqual(before);
    },
  );
});

describe("internal.sources.cli.setIngestTokenHash", () => {
  it("refuses anything but a SHA-256 digest without echoing it", async () => {
    const t = await newTest();
    const { token } = await rotate(t, WHATSAPP);
    const before = await allSources(t);
    const error = await rejection(
      t.mutation(internal.sources.cli.setIngestTokenHash, {
        sourceKey: WHATSAPP,
        tokenHash: token,
      }),
    );
    expect(error.data.code).toBe("invalid");
    expectNoLeak(`${error.message}\n${JSON.stringify(error.data)}`, token);
    await expect(allSources(t)).resolves.toStrictEqual(before);
  });
});

describe("internal.sources.cli.revokeIngestToken", () => {
  it("clears both fields of that source only", async () => {
    const t = await newTest();
    await rotate(t, WHATSAPP);
    await rotate(t, SCRAPER);
    await revoke(t, WHATSAPP);
    const source = await sourceByKey(t, WHATSAPP);
    expect(source).not.toHaveProperty("ingestTokenHash");
    expect(source).not.toHaveProperty("ingestTokenRotatedAt");
    await expect(storedHash(t, WHATSAPP)).resolves.toBeNull();
    await expect(storedHash(t, SCRAPER)).resolves.not.toBeNull();
  });

  it("rejects an unknown source with not_found", async () => {
    const t = await newTest();
    await expect(errorCode(revoke(t, "no-such-source"))).resolves.toBe(
      "not_found",
    );
  });
});

describe("internal.sources.queries.getIngestTokenHash", () => {
  it.each(["manual", "form"] as const)(
    "returns null once a source with a token becomes %s",
    async (kind) => {
      const t = await newTest();
      await rotate(t, SCRAPER);
      const { _id } = await sourceByKey(t, SCRAPER);
      await t.run((ctx) => ctx.db.patch(_id, { kind }));
      await expect(storedHash(t, SCRAPER)).resolves.toBeNull();
    },
  );

  it.each(["no-such-source", WHATSAPP, "manual"])(
    "returns null for %s without a token",
    async (sourceKey) => {
      const t = await newTest();
      await expect(storedHash(t, sourceKey)).resolves.toBeNull();
    },
  );
});
