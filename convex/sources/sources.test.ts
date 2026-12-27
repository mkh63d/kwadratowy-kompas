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

describe("internal.sources.cli.createSource", () => {
  const NEW = {
    key: "example-scraper",
    name: "Example scraper",
    kind: "scraper" as const,
    noCrosspost: true,
    newsSiteOnly: false,
  };

  const create = (
    t: T,
    args: Partial<typeof internal.sources.cli.createSource._args> = {},
  ) => t.mutation(internal.sources.cli.createSource, { ...NEW, ...args });

  it.each(["whatsapp", "scraper"] as const)(
    "inserts one %s row that can get a token",
    async (kind) => {
      const t = await newTest();
      const before = await allSources(t);

      await expect(create(t, { kind })).resolves.toBeNull();

      expect(await allSources(t)).toHaveLength(before.length + 1);
      const row = await sourceByKey(t, NEW.key);
      expect(row).toStrictEqual({
        ...NEW,
        kind,
        _id: row._id,
        _creationTime: row._creationTime,
      });
      await expect(rotate(t, NEW.key)).resolves.toHaveProperty("token");
    },
  );

  it("keeps newsSiteOnly", async () => {
    const t = await newTest();

    await create(t, { newsSiteOnly: true });

    expect((await sourceByKey(t, NEW.key)).newsSiteOnly).toBe(true);
  });

  const attributionUrl = (url: string) => ({
    attribution: { name: "Example", url },
  });

  it.each([
    { shown: "a blank name", args: { name: " \t " } },
    { shown: "an empty name", args: { name: "" } },
    {
      shown: "a blank attribution name",
      args: { attribution: { name: "  " } },
    },
    { shown: "an empty URL", args: attributionUrl("") },
    { shown: "a URL without a scheme", args: attributionUrl("example.org") },
    { shown: "an http URL", args: attributionUrl("http://example.org") },
    { shown: "a URL without a host", args: attributionUrl("https://") },
    {
      shown: "a URL with a leading space",
      args: attributionUrl(" https://example.org"),
    },
    {
      shown: "a URL with a trailing space",
      args: attributionUrl("https://example.org "),
    },
    {
      shown: "a URL without slashes",
      args: attributionUrl("https:example.org"),
    },
    { shown: "a mailto URL", args: attributionUrl("mailto:a@example.org") },
  ])("rejects $shown with invalid", async ({ args }) => {
    const t = await newTest();
    const before = await allSources(t);
    await expect(errorCode(create(t, args))).resolves.toBe("invalid");
    await expect(allSources(t)).resolves.toStrictEqual(before);
  });

  it("keeps an attribution without a URL", async () => {
    const t = await newTest();

    await create(t, { attribution: { name: "Example" } });

    expect((await sourceByKey(t, NEW.key)).attribution).toStrictEqual({
      name: "Example",
    });
  });

  it("keeps the attribution", async () => {
    const t = await newTest();
    const attribution = { name: "Example", url: "https://example.org" };

    await create(t, { attribution });

    expect((await sourceByKey(t, NEW.key)).attribution).toStrictEqual(
      attribution,
    );
  });

  it.each(["", "Example", "example_scraper", "example.scraper", "a:b", "łódź"])(
    "rejects the key %j with invalid",
    async (key) => {
      const t = await newTest();
      const before = await allSources(t);
      await expect(errorCode(create(t, { key }))).resolves.toBe("invalid");
      await expect(allSources(t)).resolves.toStrictEqual(before);
    },
  );

  it.each(["manual", "form"] as const)(
    "rejects the kind %s with invalid",
    async (kind) => {
      const t = await newTest();
      const before = await allSources(t);
      await expect(errorCode(create(t, { kind }))).resolves.toBe("invalid");
      await expect(allSources(t)).resolves.toStrictEqual(before);
    },
  );

  it("rejects an existing key with conflict and leaves the row unchanged", async () => {
    const t = await newTest();
    await rotate(t, SCRAPER);
    const before = await allSources(t);

    await expect(errorCode(create(t, { key: SCRAPER }))).resolves.toBe(
      "conflict",
    );
    await expect(allSources(t)).resolves.toStrictEqual(before);
  });
});

describe("internal.sources.mutations.reportRun", () => {
  const NOW = Date.UTC(2026, 11, 24, 10, 0, 0);
  const OLD = {
    lastRunAt: 1,
    lastItemCount: 2,
    lastNonEmptyAt: 3,
    lastError: "old:error",
    lastOkAt: 4,
    healthAlertedAt: 5,
  };

  afterEach(() => {
    vi.useRealTimers();
  });

  async function reported(args: { foundCount: number; error?: string }) {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const t = await newTest();
    const { _id } = await sourceByKey(t, SCRAPER);
    await t.run((ctx) => ctx.db.patch(_id, OLD));
    await t.mutation(internal.sources.mutations.reportRun, {
      sourceKey: SCRAPER,
      ...args,
    });
    const row = await sourceByKey(t, SCRAPER);
    const now = row.lastRunAt!;
    expect(now).toBeGreaterThanOrEqual(NOW);
    expect(now).toBeLessThan(NOW + 1000);
    return { row, now };
  }

  it("marks a run that found entries without an error as good", async () => {
    const { row, now } = await reported({ foundCount: 5 });
    expect(row).toMatchObject({
      lastItemCount: 5,
      lastNonEmptyAt: now,
      lastOkAt: now,
    });
    expect(row).not.toHaveProperty("lastError");
    expect(row).not.toHaveProperty("healthAlertedAt");
  });

  it("counts a single found entry", async () => {
    const { row, now } = await reported({ foundCount: 1 });
    expect(row).toMatchObject({
      lastItemCount: 1,
      lastNonEmptyAt: now,
      lastOkAt: now,
    });
    expect(row).not.toHaveProperty("healthAlertedAt");
  });

  const FAKE = `kki.example-scraper.${"Ab1_-".repeat(9).slice(0, 43)}`;
  const OTHER = `kki.other.${"z".repeat(43)}`;

  it.each([
    ["alone", FAKE, "[redacted]"],
    ["inside text", `401 for (${FAKE}).`, "401 for ([redacted])."],
    ["glued to text", `Bearer:x${FAKE}`, "Bearer:x[redacted]"],
    [
      "repeated, with another one",
      `${FAKE} ${FAKE}\n${OTHER}`,
      "[redacted] [redacted]\n[redacted]",
    ],
    ["cut short", `failed: ${FAKE.slice(0, 40)}`, "failed: [redacted]"],
  ])("replaces a sender token that is %s", async (_case, error, stored) => {
    const { row } = await reported({ foundCount: 1, error });
    expect(row.lastError).toBe(stored);
    expect(row.lastOkAt).toBe(OLD.lastOkAt);
  });

  it.each([
    ["directly", ""],
    ["by a hyphen", "-"],
    ["by an underscore", "_"],
    ["by a dot", "."],
  ])("removes both of two sender tokens joined %s", async (_case, joint) => {
    const { row } = await reported({
      foundCount: 1,
      error: `glued ${FAKE}${joint}${OTHER} end`,
    });
    expect(row.lastError).toBe("glued [redacted] end");
  });

  it("removes a sender token that follows a stray prefix", async () => {
    const { row } = await reported({
      foundCount: 1,
      error: `glued kki.${FAKE} end`,
    });
    expect(row.lastError).toBe("glued [redacted] end");
  });

  it.each(["news:no_body", "see https://kki.example.org/a.b", "kki..x"])(
    "stores %j unchanged",
    async (error) => {
      const { row } = await reported({ foundCount: 1, error });
      expect(row.lastError).toBe(error);
    },
  );

  it("keeps the last good run and the alert when a run with entries reports an error", async () => {
    const { row, now } = await reported({
      foundCount: 9,
      error: "news:no_body",
    });
    expect(row).toMatchObject({
      lastItemCount: 9,
      lastNonEmptyAt: now,
      lastError: "news:no_body",
      lastOkAt: OLD.lastOkAt,
      healthAlertedAt: OLD.healthAlertedAt,
    });
  });

  it.each([undefined, "news:empty_list"])(
    "keeps the three success fields when nothing was found (error: %s)",
    async (error) => {
      const { row } = await reported({ foundCount: 0, error });
      expect(row).toMatchObject({
        lastItemCount: 0,
        lastNonEmptyAt: OLD.lastNonEmptyAt,
        lastOkAt: OLD.lastOkAt,
        healthAlertedAt: OLD.healthAlertedAt,
      });
      expect(row.lastError).toBe(error);
    },
  );

  it.each([
    ["no-such-source", "not_found"],
    [WHATSAPP, "invalid"],
    ["manual", "invalid"],
  ])("refuses %s with %s and writes nothing", async (sourceKey, code) => {
    const t = await newTest();
    const before = await allSources(t);
    await expect(
      errorCode(
        t.mutation(internal.sources.mutations.reportRun, {
          sourceKey,
          foundCount: 1,
        }),
      ),
    ).resolves.toBe(code);
    await expect(allSources(t)).resolves.toStrictEqual(before);
  });
});

describe("internal.sources.queries.getRunState", () => {
  const state = (t: T, sourceKey: string) =>
    t.query(internal.sources.queries.getRunState, { sourceKey });

  it("returns the kind and enabled", async () => {
    const t = await newTest();
    await expect(state(t, SCRAPER)).resolves.toEqual({
      kind: "scraper",
      enabled: true,
    });
    await expect(state(t, WHATSAPP)).resolves.toEqual({
      kind: "whatsapp",
      enabled: true,
    });
  });

  it("ignores the switches of another source", async () => {
    const t = await newTest();
    for (const key of [
      `scraping.source:${WHATSAPP}`,
      `ingest.source:${WHATSAPP}`,
    ]) {
      await t.mutation(internal.switches.cli.set, { key, enabled: false });
    }
    await expect(state(t, SCRAPER)).resolves.toHaveProperty("enabled", true);
  });

  it("rejects an unknown source with not_found", async () => {
    const t = await newTest();
    await expect(errorCode(state(t, "no-such-source"))).resolves.toBe(
      "not_found",
    );
  });
});
