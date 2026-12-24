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
) {
  return t.fetch("/ingest", {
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

function chunkedBody(chunkBytes: number, chunks: number) {
  let sent = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent++ === chunks) controller.close();
      else controller.enqueue(new Uint8Array(chunkBytes));
    },
  });
}

async function reply(response: Response) {
  return { status: response.status, body: await response.text() };
}

const UNAUTHORIZED = { status: 401, body: '{"error":"unauthorized"}' };
const TOO_LARGE = { status: 413, body: '{"error":"too_large"}' };
const NOT_IMPLEMENTED = { status: 501, body: '{"error":"not_implemented"}' };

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

describe("POST /ingest", () => {
  it("answers 501 to a valid token and 401 otherwise, logging no token", async () => {
    const spies = CONSOLE_METHODS.map((method) => vi.spyOn(console, method));
    const t = await newTest();
    const unknownSource = generateIngestToken("no-such-source");
    const neverIssued = generateIngestToken(SOURCE);

    await expect(reply(await post(t, null))).resolves.toEqual(UNAUTHORIZED);
    await expect(
      reply(await post(t, `Bearer ${neverIssued}`)),
    ).resolves.toEqual(UNAUTHORIZED);

    const first = await issueToken(t);
    const wrongSecret = generateIngestToken(SOURCE);
    for (const authorization of [
      "Bearer ",
      "Bearer not-a-token",
      `Bearer ${first}x`,
      `Basic ${first}`,
      first,
      `Bearer ${unknownSource}`,
      `Bearer ${wrongSecret}`,
    ]) {
      await expect(reply(await post(t, authorization))).resolves.toEqual(
        UNAUTHORIZED,
      );
    }
    await expect(reply(await post(t, `Bearer ${first}`))).resolves.toEqual(
      NOT_IMPLEMENTED,
    );

    const second = await issueToken(t);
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
    for (const token of [
      unknownSource,
      neverIssued,
      wrongSecret,
      first,
      second,
    ]) {
      expect(logged).not.toContain(token.split(".")[2].slice(0, 8));
    }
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

  it("checks auth before the size", async () => {
    const t = await newTest();
    const response = await post(t, null, "a".repeat(LIMIT + 1));
    await expect(reply(response)).resolves.toEqual(UNAUTHORIZED);
  });
});

describe("crons", () => {
  it("registers the three scheduled jobs", async () => {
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
    });
    const t = await newTest();
    for (const job of [
      internal.discord.crons.retry,
      internal.entries.crons.expireFeatured,
      internal.entries.crons.archivePastDeadline,
    ]) {
      await expect(t.mutation(job, {})).resolves.toBeNull();
    }
  });
});
