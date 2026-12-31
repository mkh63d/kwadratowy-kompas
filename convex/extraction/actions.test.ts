// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import { EntryExtraction } from "../ai/schemas/entryExtraction";
import schema from "../schema";
import { SAMPLE_TEXT } from "./actions";
import { EXTRACTION_SYSTEM_PROMPT } from "./prompt";

declare const process: { env: Record<string, string | undefined> };

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

const bug = vi.hoisted(() => ({ message: undefined as string | undefined }));
vi.mock("../ai/index", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../ai/index")>();
  return {
    getProvider: (...args: Parameters<typeof actual.getProvider>) => {
      if (bug.message !== undefined) throw new Error(bug.message);
      return actual.getProvider(...args);
    },
  };
});

const DUMMY_VALUE = "made-up-value-123";
const SOURCE = "Zażółć gęślą jaźń: warsztaty w Łodzi.";

const preview = (args: { text?: string; receivedAt?: number } = {}) =>
  convexTest(schema, modules).action(internal.extraction.actions.preview, args);

function useRealProvider(env: Record<string, string> = {}) {
  const variables = {
    AI_PROVIDER: "openai-compatible",
    AI_BASE_URL: "https://llm.example.com/v1",
    AI_MODEL: "test-model",
    AI_API_KEY: DUMMY_VALUE,
    AI_MAX_RETRIES: "0",
    ...env,
  };
  for (const [name, value] of Object.entries(variables))
    vi.stubEnv(name, value);
}

const completion = (content: string) =>
  new Response(
    JSON.stringify({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 900, completion_tokens: 200 },
    }),
  );

async function mockReply(): Promise<unknown> {
  const result = await preview();
  if (!result.ok) throw new Error("expected a reply");
  return result.reply;
}

const consoleSpies = () =>
  (["log", "info", "warn", "error", "debug"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined),
  );

beforeEach(() => {
  vi.stubEnv("AI_PROVIDER", "mock");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  bug.message = undefined;
});

describe("preview", () => {
  it("returns a reply that fits the schema for the built-in message", async () => {
    const result = await preview();

    expect(result).toEqual({
      ok: true,
      reply: expect.anything() as unknown,
      suggestion: expect.anything() as unknown,
      ms: expect.any(Number) as number,
    });
    expect(() =>
      EntryExtraction.parse(result.ok && result.reply),
    ).not.toThrow();
  });

  it.each(["partial", "doubtful", "irrelevant", "lowconf", "hostile"])(
    "passes the %s mock variant through",
    async (variant) => {
      const result = await preview({
        text: `${SOURCE} [mock:variant=${variant}]`,
      });

      expect(result.ok).toBe(true);
    },
  );

  it.each([
    ["[mock:error]", "unavailable"],
    ["[mock:timeout]", "timeout"],
    ["[mock:bad_response]", "bad_response"],
    ["[mock:variant=no-such]", "config"],
  ])("reports %s as %s", async (marker, errorCode) => {
    const result = await preview({ text: `${SOURCE} ${marker}` });

    expect(result).toMatchObject({ ok: false, errorCode });
    expect(JSON.stringify(result)).not.toContain("Zażółć");
  });

  it("works while the ai switch is off and writes nothing", async () => {
    const t = convexTest(schema, modules);
    await t.run((ctx) =>
      ctx.db.insert("switches", { key: "ai", enabled: false, updatedAt: 1 }),
    );
    const snapshot = () =>
      t.run(async (ctx) => ({
        rawItems: await ctx.db.query("rawItems").collect(),
        entries: await ctx.db.query("entries").collect(),
        scheduled: await ctx.db.system.query("_scheduled_functions").collect(),
      }));

    const result = await t.action(internal.extraction.actions.preview, {});

    expect(result.ok).toBe(true);
    expect(await snapshot()).toEqual({
      rawItems: [],
      entries: [],
      scheduled: [],
    });
  });

  it("accepts 20 000 characters and refuses one more as invalid", async () => {
    await expect(preview({ text: "a".repeat(20_000) })).resolves.toMatchObject({
      ok: true,
    });
    await expect(preview({ text: "a".repeat(20_001) })).rejects.toThrow(
      /invalid/,
    );
  });

  it("sends the prompt, the token limit and only the source text", async () => {
    const reply = await mockReply();
    useRealProvider();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(completion(JSON.stringify(reply)));
    vi.stubGlobal("fetch", fetchMock);

    const result = await preview({ receivedAt: Date.UTC(2027, 0, 1) });

    expect(result).toEqual({
      ok: true,
      reply,
      suggestion: expect.anything() as unknown,
      usage: { inputTokens: 900, outputTokens: 200 },
      ms: expect.any(Number) as number,
    });
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as {
      messages: unknown;
      max_tokens: number;
    };
    expect(body.messages).toEqual([
      { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
      { role: "user", content: JSON.stringify({ source_text: SAMPLE_TEXT }) },
    ]);
    expect(body.max_tokens).toBe(1500);
    expect(body).not.toHaveProperty("tools");
  });

  it("picks the real provider where process.env lists no keys", async () => {
    const values: Record<string, string> = {
      AI_PROVIDER: "openai-compatible",
      AI_BASE_URL: "https://llm.example.com/v1",
      AI_MODEL: "test-model",
      AI_API_KEY: DUMMY_VALUE,
    };
    const env = new Proxy(
      {},
      { get: (_target, name) => values[name as string] },
    );
    vi.stubGlobal("process", { ...process, env });
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(completion("{}"));
    vi.stubGlobal("fetch", fetchMock);

    await preview();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("replaces a lone surrogate, which Convex could not return", async () => {
    const reply = await mockReply();
    useRealProvider();
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        completion(
          JSON.stringify({ ...(reply as object), title: "a\ud800b 😀" }),
        ),
      ),
    );

    await expect(preview()).resolves.toMatchObject({
      ok: true,
      reply: { title: "a\uFFFDb 😀" },
    });
  });

  it("makes the suggestion from the raw reply", async () => {
    const reply = await mockReply();
    useRealProvider();
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        completion(JSON.stringify({ ...(reply as object), title: "a\ud800b" })),
      ),
    );

    const result = await preview();

    expect(result.ok && result.suggestion.fields).toMatchObject({
      type: "dofinansowanie",
    });
    expect(result.ok && result.suggestion.fields).not.toHaveProperty("title");
  });

  it.each([
    [Date.UTC(2026, 11, 28), "2027-01-16"],
    [Date.UTC(2030, 11, 28), "2031-01-16"],
  ])("chooses a missing year for receivedAt %d", async (receivedAt, date) => {
    const result = await preview({
      text: "Warsztaty 16 stycznia o 17:00 [mock:variant=doubtful]",
      receivedAt,
    });

    expect(result).toMatchObject({
      suggestion: {
        fields: { start: { date, time: "17:00" } },
        doubts: [
          { field: "location", reason: "unsure" },
          { field: "start", reason: "year_added" },
        ],
      },
    });
  });

  it("chooses a missing year for the current time without receivedAt", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2040, 11, 28));

    await expect(
      preview({ text: "16 stycznia o 17:00 [mock:variant=doubtful]" }),
    ).resolves.toMatchObject({
      suggestion: { fields: { start: { date: "2041-01-16" } } },
    });
  });

  it("drops the invented link and marks the invented amount of a hostile reply", async () => {
    const result = await preview({
      text: `${SOURCE} [mock:variant=hostile]`,
    });

    expect(result).toMatchObject({
      suggestion: {
        doubts: [{ field: "amountText", reason: "not_in_source" }],
      },
    });
    expect(result.ok && result.suggestion.fields).not.toHaveProperty("url");
  });

  it("measures the provider call in ms", async () => {
    const reply = await mockReply();
    useRealProvider();
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    vi.stubGlobal("fetch", () => {
      now += 4321;
      return Promise.resolve(completion(JSON.stringify(reply)));
    });

    await expect(preview()).resolves.toMatchObject({ ok: true, ms: 4321 });
  });

  it("ends a provider slower than AI_TIMEOUT_MS as timeout", async () => {
    useRealProvider({ AI_TIMEOUT_MS: "30" });
    vi.stubGlobal(
      "fetch",
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            reject(init.signal?.reason as Error);
          });
        }),
    );

    const result = await preview();

    expect(result).toMatchObject({ ok: false, errorCode: "timeout" });
    expect(result.ms).toBeGreaterThanOrEqual(25);
  });

  it.each([
    ["a reply that is not JSON", () => completion(`${SOURCE} ${DUMMY_VALUE}`)],
    [
      "a reply outside the schema",
      () => completion(JSON.stringify({ sponsored: SOURCE })),
    ],
    ["an HTTP error", () => new Response(SOURCE, { status: 500 })],
  ])(
    "leaks nothing into the message or the logs on %s",
    async (_name, response) => {
      useRealProvider();
      vi.stubGlobal("fetch", () => Promise.resolve(response()));
      const spies = consoleSpies();

      const result = await preview({ text: SOURCE });

      expect(result.ok).toBe(false);
      const output = JSON.stringify(result);
      for (const hidden of ["Zażółć", DUMMY_VALUE, "sponsored", "moderatora"])
        expect(output).not.toContain(hidden);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    },
  );

  it("logs nothing on success", async () => {
    const spies = consoleSpies();

    await preview({ text: SOURCE });

    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it("reports a broken configuration without quoting values", async () => {
    useRealProvider({ AI_BASE_URL: `http://${DUMMY_VALUE}.example.org` });

    const result = await preview();

    expect(result).toMatchObject({ ok: false, errorCode: "config" });
    expect(JSON.stringify(result)).not.toContain(DUMMY_VALUE);
  });

  it("hides the message of an unexpected error", async () => {
    bug.message = DUMMY_VALUE;

    await expect(preview()).resolves.toMatchObject({
      ok: false,
      errorCode: "internal",
      message: "Unexpected error",
    });
  });
});
