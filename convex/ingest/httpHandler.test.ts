import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { internal } from "../_generated/api";
import crons from "../crons";
import { generateIngestToken } from "../lib/ingestToken";
import schema from "../schema";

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

afterEach(() => {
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
const NOT_IMPLEMENTED = errorReply(501, "not_implemented");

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
  it("answers 501 to a valid token and 401 otherwise, logging nothing sensitive", async () => {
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
    await expect(
      reply(await post(t, `Bearer ${first}`, marker)),
    ).resolves.toEqual(NOT_IMPLEMENTED);

    const second = await issueToken(t);
    const secondHash = await storedHash(t);
    await expect(reply(await post(t, `Bearer ${first}`))).resolves.toEqual(
      UNAUTHORIZED,
    );
    await expect(reply(await post(t, `Bearer ${second}`))).resolves.toEqual(
      NOT_IMPLEMENTED,
    );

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
    await expect(reply(response)).resolves.toEqual(NOT_IMPLEMENTED);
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

  it("answers 401 without a valid token and 501 with one", async () => {
    const t = await newTest();
    await expect(reply(await postRun(t, null))).resolves.toEqual(UNAUTHORIZED);
    await expect(
      reply(await postRun(t, `Bearer ${generateIngestToken(SOURCE)}`)),
    ).resolves.toEqual(UNAUTHORIZED);
    await expect(
      reply(await postRun(t, "Bearer not-a-token")),
    ).resolves.toEqual(UNAUTHORIZED);

    const token = await issueToken(t);
    await expect(
      reply(await postRun(t, `Bearer ${token}`, "not json")),
    ).resolves.toEqual(NOT_IMPLEMENTED);
  });

  it("answers 413 to an oversized body, counted in bytes", async () => {
    const t = await newTest();
    const token = await issueToken(t);
    for (const body of ["a".repeat(LIMIT + 1), "ł".repeat(LIMIT / 2 + 1)]) {
      await expect(
        reply(await postRun(t, `Bearer ${token}`, body)),
      ).resolves.toEqual(TOO_LARGE);
    }
    await expect(
      reply(await postRun(t, `Bearer ${token}`, "a".repeat(LIMIT))),
    ).resolves.toEqual(NOT_IMPLEMENTED);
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
