import { convexTest } from "convex-test";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { internal } from "../_generated/api";
import crons from "../crons";
import { generateIngestToken } from "../lib/ingestToken";
import schema from "../schema";

const sourceLookups = vi.hoisted(() => ({
  calls: 0,
  vanishFromCall: Infinity,
  throwAtCall: Infinity,
}));

vi.mock("../lib/sources", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/sources")>();
  return {
    ...actual,
    getSourceByKey: (...args: Parameters<typeof actual.getSourceByKey>) => {
      sourceLookups.calls += 1;
      if (sourceLookups.calls === sourceLookups.throwAtCall) {
        throw new Error("lookup-secret-message");
      }
      return sourceLookups.calls >= sourceLookups.vanishFromCall
        ? Promise.resolve(null)
        : actual.getSourceByKey(...args);
    },
  };
});

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

const SOURCE = "startupywpolsce-wa";
const LIMIT = 65_536;
const CONSOLE_METHODS = [
  "log",
  "info",
  "warn",
  "error",
  "debug",
  "trace",
] as const;

// Nothing scheduled runs by itself.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function newTest() {
  const t = convexTest(schema, modules);
  await t.mutation(internal.sources.seed.run, {});
  return t;
}

type T = Awaited<ReturnType<typeof newTest>>;

async function issueToken(t: T) {
  const { token } = await t.action(internal.sources.cli.rotateIngestToken, {
    sourceKey: SOURCE,
  });
  return token;
}

function post(
  t: T,
  authorization: string | null,
  body: BodyInit = "{}",
  headers: Record<string, string> = {},
  path = "/ingest",
) {
  return t.fetch(path, {
    method: "POST",
    headers:
      authorization === null
        ? headers
        : { ...headers, Authorization: authorization },
    body,
    // Required by fetch for stream bodies, missing from the DOM type.
    ...{ duplex: "half" },
  });
}

function countedBody(chunkBytes: number, chunks: number) {
  const seen = { pulls: 0, cancelled: false };
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (seen.pulls++ === chunks) controller.close();
      else controller.enqueue(new Uint8Array(chunkBytes));
    },
    cancel() {
      seen.cancelled = true;
    },
  });
  return { stream, seen };
}

function chunkedBody(chunkBytes: number, chunks: number) {
  return countedBody(chunkBytes, chunks).stream;
}

async function reply(response: Response) {
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: await response.text(),
  };
}

function errorReply(status: number, error: string) {
  return {
    status,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ error }),
  };
}

const UNAUTHORIZED = errorReply(401, "unauthorized");
const TOO_LARGE = errorReply(413, "too_large");

function consoleText(spies: MockInstance[]) {
  return spies
    .flatMap((spy) => spy.mock.calls)
    .flat()
    .map((value) =>
      value instanceof Error
        ? `${value.message}\n${value.stack}`
        : JSON.stringify(value),
    )
    .join("\n");
}

function expectNoWindow(text: string, sensitive: string) {
  const WINDOW = 8;
  for (let start = 0; start + WINDOW <= sensitive.length; start++) {
    expect(text).not.toContain(sensitive.slice(start, start + WINDOW));
  }
}

async function storedHash(t: T) {
  const hash = await t.query(internal.sources.queries.getIngestTokenHash, {
    sourceKey: SOURCE,
  });
  if (hash === null) throw new Error("no stored hash");
  return hash;
}

describe("POST /ingest", () => {
  it("answers 401 to a bad token and reads a good one, logging nothing sensitive", async () => {
    const spies = CONSOLE_METHODS.map((method) => vi.spyOn(console, method));
    const t = await newTest();
    const unknownSource = generateIngestToken("no-such-source");
    const neverIssued = generateIngestToken(SOURCE);
    const marker = "body-marker-7f3a9c";

    await expect(reply(await post(t, null))).resolves.toEqual(UNAUTHORIZED);
    await expect(
      reply(await post(t, `Bearer ${neverIssued}`)),
    ).resolves.toEqual(UNAUTHORIZED);

    const first = await issueToken(t);
    const firstHash = await storedHash(t);
    const wrongSecret = generateIngestToken(SOURCE);
    for (const authorization of [
      "Bearer ",
      "Bearer not-a-token",
      `Bearer ${first}x`,
      `Basic ${first}`,
      // As long as "Bearer ", so only the scheme check can refuse it.
      `Digest ${first}`,
      first,
      `Bearer ${unknownSource}`,
      `Bearer ${wrongSecret}`,
    ]) {
      await expect(
        reply(await post(t, authorization, marker)),
      ).resolves.toEqual(UNAUTHORIZED);
    }
    expect((await post(t, `Bearer ${first}`, marker)).status).toBe(400);

    const second = await issueToken(t);
    const secondHash = await storedHash(t);
    await expect(reply(await post(t, `Bearer ${first}`))).resolves.toEqual(
      UNAUTHORIZED,
    );
    expect((await post(t, `Bearer ${second}`)).status).toBe(400);

    await t.mutation(internal.sources.cli.revokeIngestToken, {
      sourceKey: SOURCE,
    });
    await expect(reply(await post(t, `Bearer ${second}`))).resolves.toEqual(
      UNAUTHORIZED,
    );

    const logged = consoleText(spies);
    for (const sensitive of [
      unknownSource,
      neverIssued,
      wrongSecret,
      first,
      second,
      firstHash,
      secondHash,
    ]) {
      expectNoWindow(logged, sensitive);
    }
    expect(logged).not.toContain(marker);
  });

  it("accepts a body of exactly the limit", async () => {
    const t = await newTest();
    const token = await issueToken(t);
    const response = await post(t, `Bearer ${token}`, "a".repeat(LIMIT));
    expect(response.status).toBe(400);
  });

  it.each([
    ["one byte over", () => "a".repeat(LIMIT + 1), {}],
    ["counted in bytes, not characters", () => "ł".repeat(LIMIT / 2 + 1), {}],
    ["chunked without Content-Length", () => chunkedBody(LIMIT + 1, 1), {}],
    [
      "under a false Content-Length",
      () => chunkedBody(1024, 65),
      { "Content-Length": "2" },
    ],
    ["endless", () => chunkedBody(1024, Infinity), {}],
  ])("answers 413 to a body %s", async (_, body, headers) => {
    const t = await newTest();
    const token = await issueToken(t);
    const response = await post(t, `Bearer ${token}`, body(), headers);
    await expect(reply(response)).resolves.toEqual(TOO_LARGE);
  });

  it("cancels the stream of an oversized body", async () => {
    const t = await newTest();
    const token = await issueToken(t);
    const { stream, seen } = countedBody(1024, Infinity);
    await expect(
      reply(await post(t, `Bearer ${token}`, stream)),
    ).resolves.toEqual(TOO_LARGE);
    expect(seen.cancelled).toBe(true);
  });

  it("checks auth before the size", async () => {
    const t = await newTest();
    const response = await post(t, null, "a".repeat(LIMIT + 1));
    await expect(reply(response)).resolves.toEqual(UNAUTHORIZED);
  });

  it("leaves the body unread when the token is bad", async () => {
    const t = await newTest();
    const { stream, seen } = countedBody(1024, Infinity);
    const bad = generateIngestToken(SOURCE);
    await expect(
      reply(await post(t, `Bearer ${bad}`, stream)),
    ).resolves.toEqual(UNAUTHORIZED);
    // The one pull is the stream's own prefetch.
    expect(seen.pulls).toBeLessThanOrEqual(1);
  });
});

describe("POST /ingest/run", () => {
  const postRun = (t: T, authorization: string | null, body: BodyInit = "{}") =>
    post(t, authorization, body, {}, "/ingest/run");

  it("answers 401 without a valid token and reads the body with one", async () => {
    const t = await newTest();
    await expect(reply(await postRun(t, null))).resolves.toEqual(UNAUTHORIZED);
    await expect(
      reply(await postRun(t, `Bearer ${generateIngestToken(SOURCE)}`)),
    ).resolves.toEqual(UNAUTHORIZED);
    await expect(
      reply(await postRun(t, "Bearer not-a-token")),
    ).resolves.toEqual(UNAUTHORIZED);

    const token = await issueToken(t);
    expect((await postRun(t, `Bearer ${token}`, "not json")).status).toBe(400);
  });

  it("answers 413 to an oversized body, counted in bytes", async () => {
    const t = await newTest();
    const token = await issueToken(t);
    for (const body of ["a".repeat(LIMIT + 1), "ł".repeat(LIMIT / 2 + 1)]) {
      await expect(
        reply(await postRun(t, `Bearer ${token}`, body)),
      ).resolves.toEqual(TOO_LARGE);
    }
    expect(
      (await postRun(t, `Bearer ${token}`, "a".repeat(LIMIT))).status,
    ).toBe(400);
  });

  it("checks auth before the size", async () => {
    const t = await newTest();
    await expect(
      reply(await postRun(t, null, "a".repeat(LIMIT + 1))),
    ).resolves.toEqual(UNAUTHORIZED);
  });
});

describe("crons", () => {
  it("registers the scheduled jobs", async () => {
    expect(crons.crons).toStrictEqual({
      "discord-retry": {
        name: "discord/crons:retry",
        args: [{}],
        schedule: { type: "interval", minutes: 5 },
      },
      "entries-expire-featured": {
        name: "entries/crons:expireFeatured",
        args: [{}],
        schedule: { type: "interval", minutes: 15 },
      },
      "entries-archive-past-deadline": {
        name: "entries/crons:archivePastDeadline",
        args: [{}],
        schedule: { type: "daily", hourUTC: 3, minuteUTC: 0 },
      },
      "sources-health": {
        name: "sources/crons:checkHealth",
        args: [{}],
        schedule: { type: "daily", hourUTC: 6, minuteUTC: 0 },
      },
    });
    const t = await newTest();
    for (const job of [
      internal.discord.crons.retry,
      internal.entries.crons.expireFeatured,
      internal.entries.crons.archivePastDeadline,
      internal.sources.crons.checkHealth,
    ]) {
      await expect(t.mutation(job, {})).resolves.toBeNull();
    }
  });
});

describe("POST /ingest storing", () => {
  const KEY = "example-scraper";
  const NOW = Date.UTC(2026, 11, 24, 10, 0, 0);

  async function scraperTest() {
    const t = await newTest();
    await t.run((ctx) =>
      ctx.db.insert("sources", {
        key: KEY,
        name: "Example scraper",
        kind: "scraper",
        noCrosspost: false,
        newsSiteOnly: false,
      }),
    );
    const { token } = await t.action(internal.sources.cli.rotateIngestToken, {
      sourceKey: KEY,
    });
    return { t, token };
  }

  const send = (
    t: T,
    token: string,
    payload: unknown,
    headers: Record<string, string> = {},
  ) => post(t, `Bearer ${token}`, JSON.stringify(payload), headers);

  const request = (items: unknown[], source = KEY) => ({ source, items });
  const rows = (t: T) => t.run((ctx) => ctx.db.query("rawItems").collect());

  async function jsonOf(response: Response) {
    const body = (await response.json()) as {
      error?: string;
      results?: unknown[];
      issues?: unknown[];
    };
    return { status: response.status, body };
  }

  afterEach(() => {
    vi.useRealTimers();
    sourceLookups.vanishFromCall = Infinity;
    sourceLookups.throwAtCall = Infinity;
  });

  it("stores new items and answers duplicate for known ones, logging no content", async () => {
    const spies = CONSOLE_METHODS.map((method) => vi.spyOn(console, method));
    const { t, token } = await scraperTest();
    const text = "Tajny-tekst-ogłoszenia-91c4";
    const payload = request([
      { externalId: "a", text, url: "https://example.org/a" },
      { externalId: "b", text: "Drugi" },
    ]);

    const first = await jsonOf(await send(t, token, payload));
    expect(first.status).toBe(200);
    const stored = await rows(t);
    expect(first.body).toEqual({
      results: [
        {
          externalId: "a",
          status: "created",
          rawItemId: stored.find((row) => row.externalId === "a")!._id,
        },
        {
          externalId: "b",
          status: "created",
          rawItemId: stored.find((row) => row.externalId === "b")!._id,
        },
      ],
    });
    expect(stored.find((row) => row.externalId === "a")).toMatchObject({
      sourceKey: KEY,
      state: "waiting_ai",
      text,
      url: "https://example.org/a",
    });

    const second = await jsonOf(await send(t, token, payload));
    expect(second).toEqual({
      status: 200,
      body: {
        results: [
          { externalId: "a", status: "duplicate" },
          { externalId: "b", status: "duplicate" },
        ],
      },
    });
    expect(await rows(t)).toHaveLength(2);

    const logged = consoleText(spies);
    expect(logged).not.toContain(text);
    expectNoWindow(logged, token);
  });

  it("accepts 50 items inside the size limit", async () => {
    const { t, token } = await scraperTest();
    const items = Array.from({ length: 50 }, (_, index) => ({
      externalId: `item-${index}`,
      text: `${index} ${"ł".repeat(500)}`,
      url: `https://example.org/item-${index}`,
    }));
    const body = JSON.stringify(request(items));
    expect(new TextEncoder().encode(body).byteLength).toBeLessThanOrEqual(
      LIMIT,
    );

    const { status, body: answer } = await jsonOf(
      await post(t, `Bearer ${token}`, body),
    );

    expect(status).toBe(200);
    expect(answer.results).toHaveLength(50);
    expect(await rows(t)).toHaveLength(50);
  });

  it("accepts a valid body of exactly the limit", async () => {
    const { t, token } = await scraperTest();
    const bytes = (value: unknown) =>
      new TextEncoder().encode(JSON.stringify(value)).byteLength;
    const items = (last: string) => [
      { externalId: "a", text: "ł".repeat(10_000) },
      { externalId: "b", text: "ł".repeat(10_000) },
      { externalId: "c", text: last },
    ];
    const room = LIMIT - bytes(request(items("")));
    const last = "a".repeat(room % 2) + "ł".repeat(Math.floor(room / 2));
    const body = JSON.stringify(request(items(last)));
    expect(new TextEncoder().encode(body).byteLength).toBe(LIMIT);
    expect(last.length).toBeLessThanOrEqual(20_000);

    expect((await post(t, `Bearer ${token}`, body)).status).toBe(200);
    expect(await rows(t)).toHaveLength(3);
  });

  it("answers 400 to valid JSON with a raw 0xFF byte inside text", async () => {
    const { t, token } = await scraperTest();
    const head = new TextEncoder().encode(
      '{"source":"example-scraper","items":[{"externalId":"a","text":"x',
    );
    const tail = new TextEncoder().encode('y"}]}');
    const body = new Uint8Array([...head, 0xff, ...tail]);

    const answer = await jsonOf(await post(t, `Bearer ${token}`, body));

    expect(answer).toEqual({
      status: 400,
      body: { error: "invalid_payload", issues: [] },
    });
    expect(await rows(t)).toEqual([]);
  });

  it.each([
    ["externalId", { externalId: "a\ud800", text: "x" }],
    ["text", { externalId: "a", text: "x \udc00 y" }],
    ["url", { externalId: "a", text: "x", url: "https://example.org/\ud800" }],
  ])("answers 400 to a lone surrogate in %s", async (_, item) => {
    const { t, token } = await scraperTest();
    const body = JSON.stringify(request([item]));

    const response = await post(t, `Bearer ${token}`, body);

    expect(response.status).toBe(400);
    expect(await rows(t)).toEqual([]);
  });

  it("stores an intact emoji", async () => {
    const { t, token } = await scraperTest();
    const answer = await send(
      t,
      token,
      request([{ externalId: "a", text: "party 🎉" }]),
    );
    expect(answer.status).toBe(200);
    expect((await rows(t))[0]!.text).toBe("party 🎉");
  });

  it("parses a multi-byte character split between two chunks", async () => {
    const { t, token } = await scraperTest();
    const bytes = new TextEncoder().encode(
      JSON.stringify(request([{ externalId: "a", text: "Zażółć łódź" }])),
    );
    const at = bytes.indexOf(0xc5) + 1;
    expect(bytes[at]).toBeGreaterThanOrEqual(0x80);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, at));
        controller.enqueue(bytes.slice(at));
        controller.close();
      },
    });

    const response = await post(t, `Bearer ${token}`, stream);

    expect(response.status).toBe(200);
    expect((await rows(t))[0]!.text).toBe("Zażółć łódź");
  });

  it.each([
    ["invalid UTF-8", () => new Uint8Array([0x7b, 0xff, 0x7d])],
    ["a truncated multi-byte character", () => new Uint8Array([0x22, 0xc5])],
    ["invalid JSON", () => "{not json"],
    ["an empty body", () => ""],
  ])("answers 400 invalid_payload to %s", async (_, body) => {
    const { t, token } = await scraperTest();
    const answer = await jsonOf(await post(t, `Bearer ${token}`, body()));
    expect(answer.status).toBe(400);
    expect(answer.body).toEqual({ error: "invalid_payload", issues: [] });
    expect(await rows(t)).toEqual([]);
  });

  it.each([
    ["a JSON array", "[]"],
    ["a JSON null", "null"],
  ])("answers 400 with issues to %s", async (_, body) => {
    const { t, token } = await scraperTest();
    const answer = await jsonOf(await post(t, `Bearer ${token}`, body));
    expect(answer.status).toBe(400);
    expect(answer.body.error).toBe("invalid_payload");
  });

  it.each([
    ["an unknown item key", [{ externalId: "a", text: "x", author: "y" }]],
    [
      "a receivedAt sent by the caller",
      [{ externalId: "a", text: "x", receivedAt: 1 }],
    ],
    ["no items", []],
    ["an empty text", [{ externalId: "a", text: "" }]],
    [
      "an http URL",
      [{ externalId: "a", text: "x", url: "http://example.org" }],
    ],
  ])(
    "answers 400 with issues to %s, without echoing the input",
    async (_, items) => {
      const { t, token } = await scraperTest();
      const answer = await jsonOf(await send(t, token, request(items)));
      expect(answer.status).toBe(400);
      expect(answer.body.error).toBe("invalid_payload");
      expect(answer.body.issues?.length).toBeGreaterThan(0);
      expect(await rows(t)).toEqual([]);
    },
  );

  it("does not echo item text in a 400 body", async () => {
    const { t, token } = await scraperTest();
    const itemText = "tekst do ukrycia";
    const answer = await send(
      t,
      token,
      request([{ externalId: "a", text: itemText, url: "http://example.org" }]),
    );
    expect(answer.status).toBe(400);
    expect(await answer.text()).not.toContain(itemText);
  });

  it("answers 403 source_mismatch when the body names another source", async () => {
    const { t, token } = await scraperTest();
    const answer = await send(
      t,
      token,
      request([{ externalId: "a", text: "x" }], SOURCE),
    );
    await expect(reply(answer)).resolves.toEqual(
      errorReply(403, "source_mismatch"),
    );
    expect(await rows(t)).toEqual([]);
  });

  it("answers 202 with a switch off and stores nothing, for each switch", async () => {
    const { t, token } = await scraperTest();
    for (const key of [
      "scraping",
      `scraping.source:${KEY}`,
      `ingest.source:${KEY}`,
    ]) {
      await t.mutation(internal.switches.cli.set, { key, enabled: false });
      await expect(
        reply(await send(t, token, request([{ externalId: "a", text: "x" }]))),
      ).resolves.toEqual({
        status: 202,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "ignored", reason: "switch_off" }),
      });
      await t.mutation(internal.switches.cli.set, { key, enabled: true });
    }
    expect(await rows(t)).toEqual([]);
    const jobs = await t.run((ctx) =>
      ctx.db.system.query("_scheduled_functions").collect(),
    );
    expect(jobs.filter((job) => job.name.startsWith("extraction"))).toEqual([]);
  });

  it("keeps the F§7 check order", async () => {
    const { t, token } = await scraperTest();
    await t.mutation(internal.switches.cli.set, {
      key: `ingest.source:${KEY}`,
      enabled: false,
    });
    const valid = request([{ externalId: "a", text: "x" }]);

    await expect(
      reply(await post(t, null, "a".repeat(LIMIT + 1))),
    ).resolves.toEqual(UNAUTHORIZED);
    await expect(
      reply(await post(t, `Bearer ${token}`, "a".repeat(LIMIT + 1))),
    ).resolves.toEqual(TOO_LARGE);
    const invalidAndMismatched = await send(t, token, {
      ...request([{ externalId: "", text: "x" }], SOURCE),
    });
    expect(invalidAndMismatched.status).toBe(400);
    await expect(
      reply(await send(t, token, { ...valid, source: SOURCE })),
    ).resolves.toEqual(errorReply(403, "source_mismatch"));
    expect((await send(t, token, valid)).status).toBe(202);
  });

  it("sets receivedAt in the mutation: the handler passes none", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(NOW);
    const { t, token } = await scraperTest();

    await send(t, token, request([{ externalId: "a", text: "x" }]));

    const [row] = await rows(t);
    expect(row!.receivedAt).toBeGreaterThanOrEqual(NOW);
    expect(row!.receivedAt).toBeLessThan(NOW + 1000);
  });

  describe.each(["/ingest", "/ingest/run"])(
    "unexpected errors on %s",
    (path) => {
      const INTERNAL = errorReply(500, "internal_error");

      it("answers a fixed 500 to a failure on the auth path, logging only the error name", async () => {
        const spies = CONSOLE_METHODS.map((method) =>
          vi.spyOn(console, method),
        );
        const { t, token } = await scraperTest();
        sourceLookups.calls = 0;
        sourceLookups.throwAtCall = 1;

        const response = await post(t, `Bearer ${token}`, "{}", {}, path);

        await expect(reply(response)).resolves.toEqual(INTERNAL);
        const logged = consoleText(spies);
        expect(logged).toContain("unexpected error (Error)");
        expect(logged).not.toContain("lookup-secret-message");
        expectNoWindow(logged, token);
      });

      it("answers a fixed 500 to a body stream that fails mid-read", async () => {
        const spies = CONSOLE_METHODS.map((method) =>
          vi.spyOn(console, method),
        );
        const { t, token } = await scraperTest();
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode("{"));
          },
          pull(controller) {
            controller.error(new Error("stream-secret-message"));
          },
        });

        const response = await post(t, `Bearer ${token}`, stream, {}, path);

        await expect(reply(response)).resolves.toEqual(INTERNAL);
        const logged = consoleText(spies);
        expect(logged).toContain("unexpected error (Error)");
        expect(logged).not.toContain("stream-secret-message");
      });
    },
  );

  it("answers a fixed 500, never 202, to an error other than switch_off", async () => {
    const { t, token } = await scraperTest();
    sourceLookups.vanishFromCall = 2;
    sourceLookups.calls = 0;

    const response = await send(
      t,
      token,
      request([{ externalId: "a", text: "x" }]),
    );

    expect(sourceLookups.calls).toBeGreaterThanOrEqual(2);
    await expect(reply(response)).resolves.toEqual(
      errorReply(500, "internal_error"),
    );
    expect(await rows(t)).toEqual([]);
  });
});

describe("POST /ingest/run reports", () => {
  const KEY = "example-scraper";
  const OTHER = "other-scraper";
  const ERROR_TEXT = "news:empty_list-7b1d";

  async function runTest(sourceKey = KEY) {
    const t = await newTest();
    await t.run(async (ctx) => {
      for (const key of [KEY, OTHER]) {
        await ctx.db.insert("sources", {
          key,
          name: "Example scraper",
          kind: "scraper",
          noCrosspost: false,
          newsSiteOnly: false,
        });
      }
    });
    const { token } = await t.action(internal.sources.cli.rotateIngestToken, {
      sourceKey,
    });
    return { t, token };
  }

  const run = (t: T, token: string, payload: unknown) =>
    post(t, `Bearer ${token}`, JSON.stringify(payload), {}, "/ingest/run");

  const start = (source = KEY) => ({ phase: "start", source });
  const finish = (extra: object = {}, source = KEY) => ({
    phase: "finish",
    source,
    foundCount: 5,
    ...extra,
  });

  const jsonReply = (body: object) => ({
    status: 200,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  const sources = (t: T) => t.run((ctx) => ctx.db.query("sources").collect());
  const source = async (t: T, key = KEY) =>
    (await sources(t)).find((row) => row.key === key)!;

  it("answers start with enabled true and writes nothing", async () => {
    const { t, token } = await runTest();
    const before = await sources(t);

    await expect(reply(await run(t, token, start()))).resolves.toEqual(
      jsonReply({ enabled: true }),
    );
    await expect(sources(t)).resolves.toStrictEqual(before);
  });

  it.each(["scraping", `scraping.source:${KEY}`, `ingest.source:${KEY}`])(
    "answers start with 200 enabled false when %s is off, writing nothing",
    async (key) => {
      const { t, token } = await runTest();
      await t.mutation(internal.switches.cli.set, { key, enabled: false });
      const before = await sources(t);

      await expect(reply(await run(t, token, start()))).resolves.toEqual(
        jsonReply({ enabled: false }),
      );
      await expect(sources(t)).resolves.toStrictEqual(before);
    },
  );

  it("records a finished run of the authenticated source only", async () => {
    const { t, token } = await runTest();
    const other = await source(t, OTHER);

    await expect(reply(await run(t, token, finish()))).resolves.toEqual(
      jsonReply({ ok: true }),
    );

    const row = await source(t);
    expect(row.lastItemCount).toBe(5);
    expect(row.lastOkAt).toBe(row.lastRunAt);
    await expect(source(t, OTHER)).resolves.toStrictEqual(other);
  });

  it("records a run while a switch is off", async () => {
    const { t, token } = await runTest();
    await t.mutation(internal.switches.cli.set, {
      key: "scraping",
      enabled: false,
    });

    expect((await run(t, token, finish())).status).toBe(200);
    expect((await source(t)).lastItemCount).toBe(5);
  });

  it("stores the reported error without returning or logging it", async () => {
    const spies = CONSOLE_METHODS.map((method) => vi.spyOn(console, method));
    const { t, token } = await runTest();

    const accepted = await run(t, token, finish({ error: ERROR_TEXT }));
    expect(await accepted.text()).toBe(JSON.stringify({ ok: true }));
    expect((await source(t)).lastError).toBe(ERROR_TEXT);

    for (const payload of [
      finish({ error: ERROR_TEXT, foundCount: -1 }),
      finish({ error: ERROR_TEXT }, OTHER),
    ]) {
      const refused = await run(t, token, payload);
      expect(refused.status).toBeGreaterThanOrEqual(400);
      const body = await refused.text();
      expect(body).not.toContain(ERROR_TEXT);
      expectNoWindow(body, token);
    }
    const logged = consoleText(spies);
    expect(logged).not.toContain(ERROR_TEXT);
    expectNoWindow(logged, token);
  });

  it.each([
    ["no phase", { source: KEY }],
    ["an unknown phase", { phase: "stop", source: KEY }],
    ["a start with a count", { ...start(), foundCount: 1 }],
    ["a finish without a count", { phase: "finish", source: KEY }],
    ["a fractional count", finish({ foundCount: 1.5 })],
    ["an empty error", finish({ error: "" })],
    ["a lone surrogate in the error", finish({ error: "x\ud800" })],
  ])("answers 400 with issues to %s, writing nothing", async (_, payload) => {
    const { t, token } = await runTest();
    const before = await sources(t);

    const response = await run(t, token, payload);

    expect(response.status).toBe(400);
    const body = (await response.json()) as {
      error: string;
      issues: unknown[];
    };
    expect(body.error).toBe("invalid_payload");
    expect(body.issues.length).toBeGreaterThan(0);
    await expect(sources(t)).resolves.toStrictEqual(before);
  });

  it.each([start(OTHER), finish({}, OTHER), finish({}, "no-such-source")])(
    "answers 403 source_mismatch to a token of another source",
    async (payload) => {
      const { t, token } = await runTest();
      const before = await sources(t);

      await expect(reply(await run(t, token, payload))).resolves.toEqual(
        errorReply(403, "source_mismatch"),
      );
      await expect(sources(t)).resolves.toStrictEqual(before);
    },
  );

  it.each([start(SOURCE), finish({}, SOURCE)])(
    "answers 403 not_a_scraper to a whatsapp source",
    async (payload) => {
      const { t, token } = await runTest(SOURCE);
      const before = await sources(t);

      await expect(reply(await run(t, token, payload))).resolves.toEqual(
        errorReply(403, "not_a_scraper"),
      );
      await expect(sources(t)).resolves.toStrictEqual(before);
    },
  );

  it("checks the body, then the source, then the kind", async () => {
    const { t, token } = await runTest(SOURCE);

    expect((await run(t, token, { phase: "stop", source: KEY })).status).toBe(
      400,
    );
    await expect(reply(await run(t, token, start(KEY)))).resolves.toEqual(
      errorReply(403, "source_mismatch"),
    );
  });
});
