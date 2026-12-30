import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { AIProvider } from "../ai/types";
import { CLAIM_TTL_MS, transitionRawItem } from "../lib/rawItems";
import { createUser } from "../lib/testing/fixtures";
import schema from "../schema";

vi.mock("../lib/rawItems", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/rawItems")>();
  return { ...actual, transitionRawItem: vi.fn(actual.transitionRawItem) };
});

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

const { extract } = internal.extraction.actions;
const { start, finish, expire } = internal.extraction.mutations;
const { getInput } = internal.extraction.queries;

// An odd day number, so that a window of two days would not end at the next midnight.
const NOW = Date.UTC(2026, 11, 29, 12);
const DAY = 24 * 60 * 60 * 1000;
const DAILY_LIMIT = 200;
const SOURCE = "Zażółć gęślą jaźń: warsztaty w Łodzi.";
const DUMMY_VALUE = "made-up-value-123";
const VARIANTS = ["partial", "doubtful", "irrelevant", "lowconf", "hostile"];

const calls = vi.hoisted(() => ({
  count: 0,
  during: undefined as (() => Promise<unknown>) | undefined,
}));
vi.mock("../ai/index", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../ai/index")>();
  return {
    getProvider: (
      ...args: Parameters<typeof actual.getProvider>
    ): AIProvider => {
      const provider = actual.getProvider(...args);
      return {
        ...provider,
        generateStructuredOutput: async (input) => {
          calls.count += 1;
          await calls.during?.();
          return provider.generateStructuredOutput(input);
        },
      };
    },
  };
});

function setup() {
  const t = convexTest(schema, modules);
  rateLimiterTest.register(t);
  return t;
}
type T = ReturnType<typeof setup>;
type Run = { rawItemId: Id<"rawItems">; claimedAt: number };

const insertItem = (
  t: T,
  {
    text = SOURCE,
    externalId = "a",
    postedAt = undefined as number | undefined,
  } = {},
) =>
  t.run((ctx) =>
    transitionRawItem(ctx, null, "waiting_ai", {
      item: {
        sourceKey: "example-scraper",
        externalId,
        text,
        receivedAt: NOW - 1000,
        contentHash: "0".repeat(64),
        ...(postedAt !== undefined && { postedAt }),
      },
    }),
  );

const read = async (t: T, id: Id<"rawItems">) =>
  (await t.run((ctx) => ctx.db.get(id)))!;

const jobs = (t: T) =>
  t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());

const setAi = (t: T, enabled: boolean) =>
  t.mutation(internal.switches.cli.set, { key: "ai", enabled });

// The model call ends before the clock reaches the safety net.
async function finishJobs(t: T) {
  vi.advanceTimersByTime(1000);
  await t.finishInProgressScheduledFunctions();
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

async function startedRun(t: T, id?: Id<"rawItems">) {
  const rawItemId = id ?? (await insertItem(t));
  await t.mutation(start, { rawItemId });
  const { state, extractionStartedAt } = await read(t, rawItemId);
  expect(state).toBe("waiting_ai");
  expect(extractionStartedAt).toBeDefined();
  return { rawItemId, claimedAt: extractionStartedAt! };
}

// What a moderator's "fill again" does before it starts a run.
const sendBack = (t: T, id: Id<"rawItems">) =>
  t.run((ctx) => transitionRawItem(ctx, id, "waiting_ai"));

const FOUND = {
  ok: true as const,
  provider: "mock",
  model: "mock",
  relevant: true,
  confidence: 0.9,
  suggestion: {
    fields: { title: "Warsztaty" },
    doubts: [{ field: "title" as const, reason: "unsure" as const }],
  },
};
const FAILED = {
  ok: false as const,
  provider: "mock",
  model: "mock",
  errorCode: "timeout",
};
const withoutModel = (errorCode: string) => ({
  ok: false,
  provider: "none",
  model: "none",
  errorCode,
  processedAt: expect.any(Number) as number,
});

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

async function mockReply() {
  const result = await setup().action(internal.extraction.actions.preview, {});
  if (!result.ok) throw new Error("expected a reply");
  calls.count = 0;
  return result.reply as Record<string, unknown>;
}

const consoleSpies = () =>
  (["log", "info", "warn", "error", "debug"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined),
  );

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv("AI_PROVIDER", "mock");
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  calls.count = 0;
  calls.during = undefined;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("start", () => {
  it("claims the item and schedules the safety net before the model call", async () => {
    const t = setup();
    const run = await startedRun(t);

    expect(await read(t, run.rawItemId)).toMatchObject({ state: "waiting_ai" });
    expect(
      (await jobs(t)).map(({ name, args, scheduledTime }) => ({
        name,
        args,
        after: Math.round(scheduledTime - run.claimedAt),
      })),
    ).toEqual([
      { name: "extraction/mutations:expire", args: [run], after: CLAIM_TTL_MS },
      { name: "extraction/actions:extract", args: [run], after: 0 },
    ]);
  });

  it("changes nothing while ai is off, also when it was scheduled before", async () => {
    const t = setup();
    const rawItemId = await insertItem(t);
    const before = await read(t, rawItemId);
    await setAi(t, false);

    await t.mutation(start, { rawItemId });

    expect(await read(t, rawItemId)).toEqual(before);
    expect(await jobs(t)).toEqual([]);
  });

  it("calls the model once for two starts of one item", async () => {
    const t = setup();
    const run = await startedRun(t);
    vi.setSystemTime(NOW + 5000);
    await t.mutation(start, { rawItemId: run.rawItemId });

    expect((await read(t, run.rawItemId)).extractionStartedAt).toBe(
      run.claimedAt,
    );
    await finishJobs(t);
    expect(calls.count).toBe(1);

    await t.mutation(start, { rawItemId: run.rawItemId });
    await finishJobs(t);
    expect(calls.count).toBe(1);
  });

  it("takes over an item whose claim has run out", async () => {
    const t = setup();
    const old = await startedRun(t);
    vi.setSystemTime(old.claimedAt + CLAIM_TTL_MS);

    const next = await startedRun(t, old.rawItemId);

    expect(next.claimedAt).toBeGreaterThan(old.claimedAt);
    expect(await jobs(t)).toHaveLength(4);
  });

  it("ignores an item that no longer exists or was decided", async () => {
    const t = setup();
    const gone = await insertItem(t);
    await t.run((ctx) => ctx.db.delete(gone));
    const manual = await insertItem(t, { externalId: "b" });
    await t.run((ctx) => transitionRawItem(ctx, manual, "manual"));
    const before = await read(t, manual);

    await t.mutation(start, { rawItemId: gone });
    await t.mutation(start, { rawItemId: manual });

    expect(await read(t, manual)).toEqual(before);
    expect(await jobs(t)).toEqual([]);
  });

  it("stores daily_limit after 200 runs a day, and starts again after 00:00 UTC", async () => {
    const t = setup();
    for (let n = 0; n < DAILY_LIMIT; n++) {
      await t.mutation(start, {
        rawItemId: await insertItem(t, { externalId: `n-${n}` }),
      });
    }
    expect(await jobs(t)).toHaveLength(2 * DAILY_LIMIT);

    const refused = await insertItem(t, { externalId: "refused" });
    await t.mutation(start, { rawItemId: refused });

    const stored = await read(t, refused);
    expect(stored.state).toBe("manual");
    expect(stored.extraction).toEqual(withoutModel("daily_limit"));
    expect(stored).not.toHaveProperty("suggestion");
    expect(await jobs(t)).toHaveLength(2 * DAILY_LIMIT);

    const midnight = Math.ceil(NOW / DAY) * DAY;
    vi.setSystemTime(midnight - 1000);
    const late = await insertItem(t, { externalId: "late" });
    await t.mutation(start, { rawItemId: late });
    expect((await read(t, late)).state).toBe("manual");

    vi.setSystemTime(midnight);
    await startedRun(t, await insertItem(t, { externalId: "tomorrow" }));
  });

  it("does not count a start that found the item busy", async () => {
    const t = setup();
    const { rawItemId } = await startedRun(t);
    for (let n = 0; n < DAILY_LIMIT; n++)
      await t.mutation(start, { rawItemId });

    await startedRun(t, await insertItem(t, { externalId: "b" }));
  });
});

describe("getInput", () => {
  it("returns the text and the publication date, else the day of arrival", async () => {
    const t = setup();
    const plain = await startedRun(t);
    const dated = await startedRun(
      t,
      await insertItem(t, { externalId: "b", postedAt: 1_700_000_000_000 }),
    );

    expect(await t.query(getInput, plain)).toEqual({
      text: SOURCE,
      referenceAt: NOW - 1000,
    });
    expect(await t.query(getInput, dated)).toEqual({
      text: SOURCE,
      referenceAt: 1_700_000_000_000,
    });
  });

  it("returns null for another claim, a decided item and a deleted one", async () => {
    const t = setup();
    const run = await startedRun(t);

    expect(
      await t.query(getInput, { ...run, claimedAt: run.claimedAt - 1 }),
    ).toBeNull();
    await t.run((ctx) => transitionRawItem(ctx, run.rawItemId, "manual"));
    expect(await t.query(getInput, run)).toBeNull();
    await t.run((ctx) => ctx.db.delete(run.rawItemId));
    expect(await t.query(getInput, run)).toBeNull();
  });
});

describe("extract", () => {
  it("stores the suggestion and leaves the item to a moderator", async () => {
    const t = setup();
    const { rawItemId } = await startedRun(t);

    await finishJobs(t);

    const item = await read(t, rawItemId);
    expect(item).toMatchObject({
      state: "manual",
      extraction: {
        ok: true,
        provider: "mock",
        model: "mock",
        relevant: true,
        confidence: 0.95,
      },
      suggestion: { fields: { type: "dofinansowanie" } },
    });
    expect((await jobs(t)).map((job) => job.state.kind)).toEqual([
      "success",
      "success",
    ]);
  });

  it.each([
    ["irrelevant", { relevant: false, confidence: 0.9 }],
    ["lowconf", { relevant: false, confidence: 0.4 }],
    ["partial", { relevant: true }],
    ["doubtful", { relevant: true }],
  ])("ends a %s reply in manual with a suggestion", async (variant, reply) => {
    const t = setup();
    const { rawItemId } = await startedRun(
      t,
      await insertItem(t, { text: `${SOURCE} [mock:variant=${variant}]` }),
    );

    await finishJobs(t);

    expect(await read(t, rawItemId)).toMatchObject({
      state: "manual",
      extraction: { ok: true, ...reply },
      suggestion: { fields: expect.anything() as unknown },
    });
  });

  it("chooses a missing year from the publication date", async () => {
    const t = setup();
    const { rawItemId } = await startedRun(
      t,
      await insertItem(t, {
        text: "Warsztaty 16 stycznia o 17:00 [mock:variant=doubtful]",
        postedAt: Date.UTC(2030, 11, 28),
      }),
    );

    await finishJobs(t);

    expect((await read(t, rawItemId)).suggestion?.fields.start).toEqual({
      date: "2031-01-16",
      time: "17:00",
    });
  });

  it.each([
    ["[mock:error]", "unavailable"],
    ["[mock:timeout]", "timeout"],
    ["[mock:bad_response]", "bad_response"],
    ["[mock:variant=no-such]", "config"],
  ])("stores %s as %s", async (marker, errorCode) => {
    const t = setup();
    const { rawItemId } = await startedRun(
      t,
      await insertItem(t, { text: `${SOURCE} ${marker}` }),
    );

    await finishJobs(t);

    const item = await read(t, rawItemId);
    expect(item.state).toBe("manual");
    expect(item.extraction).toEqual({
      ...FAILED,
      errorCode,
      processedAt: expect.any(Number) as number,
    });
    expect(item).not.toHaveProperty("suggestion");
  });

  it.each([
    [401, "auth"],
    [429, "rate_limited"],
    [503, "unavailable"],
  ])(
    "stores HTTP %d as %s with the model's name",
    async (status, errorCode) => {
      useRealProvider();
      vi.stubGlobal("fetch", () =>
        Promise.resolve(new Response(SOURCE, { status })),
      );
      const t = setup();
      const { rawItemId } = await startedRun(t);

      await finishJobs(t);

      expect((await read(t, rawItemId)).extraction).toMatchObject({
        ok: false,
        provider: "openai-compatible",
        model: "test-model",
        errorCode,
      });
    },
  );

  it("stores broken settings as config with no model", async () => {
    useRealProvider({ AI_BASE_URL: `http://${DUMMY_VALUE}.example.org` });
    const t = setup();
    const { rawItemId } = await startedRun(t);

    await finishJobs(t);

    expect((await read(t, rawItemId)).extraction).toEqual(
      withoutModel("config"),
    );
  });

  it("stores an unexpected error as internal", async () => {
    calls.during = () => Promise.reject(new Error(DUMMY_VALUE));
    const t = setup();
    const { rawItemId } = await startedRun(t);

    await finishJobs(t);

    expect((await read(t, rawItemId)).extraction).toMatchObject({
      ok: false,
      errorCode: "internal",
    });
  });

  it("makes the suggestion from the raw reply", async () => {
    const reply = await mockReply();
    useRealProvider();
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        completion(JSON.stringify({ ...reply, title: "a\ud800b" })),
      ),
    );
    const t = setup();
    const { rawItemId } = await startedRun(t);

    await finishJobs(t);

    const { suggestion } = await read(t, rawItemId);
    expect(suggestion?.fields).toMatchObject({ type: "dofinansowanie" });
    expect(suggestion?.fields).not.toHaveProperty("title");
  });

  it("does not call the model when the item was decided before it ran", async () => {
    const t = setup();
    const run = await startedRun(t);
    await t.run((ctx) => transitionRawItem(ctx, run.rawItemId, "manual"));
    const before = await read(t, run.rawItemId);

    await t.action(extract, run);

    expect(calls.count).toBe(0);
    expect(await read(t, run.rawItemId)).toEqual(before);
  });

  it("stores a paid result when ai goes off during the call", async () => {
    const t = setup();
    const run = await startedRun(t);
    calls.during = () => setAi(t, false);

    await t.action(extract, run);

    expect(await read(t, run.rawItemId)).toMatchObject({
      state: "manual",
      extraction: { ok: true },
    });
  });
});

describe("races", () => {
  async function withModerator(t: T) {
    return (await createUser(t, { role: "moderator" })).asUser;
  }

  const decisions: Record<
    string,
    (t: T, rawItemId: Id<"rawItems">) => Promise<unknown>
  > = {
    "a moderator creates an entry": async (t, rawItemId) => {
      await t.run((ctx) =>
        ctx.db.insert("sources", {
          key: "example-scraper",
          name: "Example scraper",
          kind: "scraper",
          noCrosspost: false,
          newsSiteOnly: false,
        }),
      );
      await (
        await withModerator(t)
      ).mutation(api.moderation.mutations.createEntry, {
        rawItemId,
        publish: false,
        fields: { type: "news", title: "Wpis", summary: "Opis wpisu." },
      });
    },
    "a moderator dismisses the item": async (t, rawItemId) =>
      (await withModerator(t)).mutation(
        api.moderation.mutations.dismissRawItem,
        { rawItemId },
      ),
    "a moderator dismisses and reopens the item": async (t, rawItemId) => {
      const asUser = await withModerator(t);
      const { dismissRawItem, reopenRawItem } = api.moderation.mutations;
      await asUser.mutation(dismissRawItem, { rawItemId });
      await asUser.mutation(reopenRawItem, { rawItemId });
    },
    "the text is erased": (t) =>
      t.mutation(internal.ingest.cli.eraseRawItem, {
        sourceKey: "example-scraper",
        externalId: "a",
      }),
    "a newer run has started": async (t, rawItemId) => {
      await t.run((ctx) => transitionRawItem(ctx, rawItemId, "manual"));
      vi.setSystemTime(Date.now() + 1000);
      await sendBack(t, rawItemId);
      await startedRun(t, rawItemId);
    },
    "a newer run has finished": async (t, rawItemId) => {
      await t.run((ctx) => transitionRawItem(ctx, rawItemId, "manual"));
      vi.setSystemTime(Date.now() + 1000);
      await sendBack(t, rawItemId);
      const run = await startedRun(t, rawItemId);
      await t.mutation(finish, { ...run, outcome: FAILED });
    },
    "the item waits again without a claim": async (t, rawItemId) => {
      await t.run((ctx) => transitionRawItem(ctx, rawItemId, "manual"));
      await sendBack(t, rawItemId);
    },
    "the item is deleted": (t, rawItemId) =>
      t.run((ctx) => ctx.db.delete(rawItemId)),
  };
  const names = Object.keys(decisions);

  const snapshot = (t: T) =>
    t.run(async (ctx) => ({
      rawItems: await ctx.db.query("rawItems").collect(),
      entries: await ctx.db.query("entries").collect(),
    }));

  it.each(names)("finish and expire write nothing after: %s", async (name) => {
    const t = setup();
    const run = await startedRun(t);
    await decisions[name]!(t, run.rawItemId);
    const before = await snapshot(t);

    for (const outcome of [FOUND, FAILED])
      expect(await t.mutation(finish, { ...run, outcome })).toBe("superseded");
    await t.mutation(expire, run);

    expect(await snapshot(t)).toEqual(before);
  });

  it.each(names)(
    "a reply that arrives late is dropped after: %s",
    async (name) => {
      const t = setup();
      const run = await startedRun(t);
      let before: unknown;
      calls.during = async () => {
        await decisions[name]!(t, run.rawItemId);
        before = await snapshot(t);
      };

      await t.action(extract, run);

      expect(calls.count).toBe(1);
      expect(before).toBeDefined();
      expect(await snapshot(t)).toEqual(before);
    },
  );

  it("stores the paid result of a run that onlyNew passed over", async () => {
    const t = setup();
    const run = await startedRun(t);
    calls.during = async () => {
      await setAi(t, false);
      await t.mutation(internal.switches.cli.set, {
        key: "ai",
        enabled: true,
        backlog: "onlyNew",
      });
      await t.mutation(internal.switches.backlog.processBatch, {
        key: "ai",
        mode: "onlyNew",
      });
      expect((await read(t, run.rawItemId)).state).toBe("waiting_ai");
    };

    await t.action(extract, run);

    expect(await read(t, run.rawItemId)).toMatchObject({
      state: "manual",
      extraction: { ok: true },
      suggestion: { fields: { type: "dofinansowanie" } },
    });
  });

  it("brings nothing from the source back when the text is erased during the call", async () => {
    const t = setup();
    const run = await startedRun(t);
    calls.during = () =>
      t.mutation(internal.ingest.cli.eraseRawItem, {
        sourceKey: "example-scraper",
        externalId: "a",
      });

    await t.action(extract, run);
    await finishJobs(t);

    const item = await read(t, run.rawItemId);
    expect(item.state).toBe("discarded");
    expect(item).not.toHaveProperty("suggestion");
    expect(item).not.toHaveProperty("extraction");
    expect(JSON.stringify(item)).not.toContain("Zażółć");
  });

  it("keeps the first result of a run that reports twice, then expires", async () => {
    const t = setup();
    const run = await startedRun(t);

    expect(await t.mutation(finish, { ...run, outcome: FOUND })).toBe("stored");
    const stored = await read(t, run.rawItemId);
    vi.setSystemTime(NOW + CLAIM_TTL_MS);
    expect(await t.mutation(finish, { ...run, outcome: FAILED })).toBe(
      "superseded",
    );
    await t.mutation(expire, run);

    expect(stored).toMatchObject({
      state: "manual",
      suggestion: FOUND.suggestion,
    });
    expect(await read(t, run.rawItemId)).toEqual(stored);
  });

  it("ends a run that never reports as lost, and a later result changes nothing", async () => {
    const t = setup();
    const run = await startedRun(t);

    await t.mutation(expire, run);
    const lost = await read(t, run.rawItemId);
    expect(lost.state).toBe("manual");
    expect(lost.extraction).toEqual(withoutModel("lost"));

    expect(await t.mutation(finish, { ...run, outcome: FOUND })).toBe(
      "superseded",
    );
    await t.mutation(expire, run);
    expect(await read(t, run.rawItemId)).toEqual(lost);
  });

  it("expires a dead run while ai is off", async () => {
    const t = setup();
    const run = await startedRun(t);
    await setAi(t, false);

    await t.mutation(expire, run);

    expect(await read(t, run.rawItemId)).toMatchObject({
      state: "manual",
      extraction: { errorCode: "lost" },
    });
  });

  it.each([
    [
      "a result",
      (t: T, run: Run) => t.mutation(finish, { ...run, outcome: FOUND }),
    ],
    [
      "an error",
      (t: T, run: Run) => t.mutation(finish, { ...run, outcome: FAILED }),
    ],
    ["a dead run", (t: T, run: Run) => t.mutation(expire, run)],
  ])("stores when %s was processed", async (_name, end) => {
    const t = setup();
    const run = await startedRun(t);
    vi.setSystemTime(NOW + 1234);

    await end(t, run);

    expect((await read(t, run.rawItemId)).extraction?.processedAt).toBe(
      NOW + 1234,
    );
  });

  it("lets a new run finish after the old one expired", async () => {
    const t = setup();
    const old = await startedRun(t);
    vi.setSystemTime(old.claimedAt + CLAIM_TTL_MS);
    const next = await startedRun(t, old.rawItemId);

    await t.mutation(expire, old);
    expect((await read(t, old.rawItemId)).state).toBe("waiting_ai");
    expect(await t.mutation(finish, { ...old, outcome: FAILED })).toBe(
      "superseded",
    );
    expect(await t.mutation(finish, { ...next, outcome: FOUND })).toBe(
      "stored",
    );
  });
});

describe("no publishing and no leaks", () => {
  it.each([
    SOURCE,
    ...VARIANTS.map((variant) => `${SOURCE} [mock:variant=${variant}]`),
    `${SOURCE} [mock:error]`,
  ])("creates no entry for %s", async (text) => {
    const t = setup();
    const { rawItemId } = await startedRun(t, await insertItem(t, { text }));

    await finishJobs(t);

    expect((await read(t, rawItemId)).state).toBe("manual");
    expect(await t.run((ctx) => ctx.db.query("entries").collect())).toEqual([]);
  });

  it.each([
    ["a good reply", (reply: string) => completion(reply)],
    ["an unreadable reply", () => completion(`${SOURCE} ${DUMMY_VALUE}`)],
    ["an HTTP error", () => new Response(SOURCE, { status: 500 })],
  ])(
    "logs and schedules no text, reply or key on %s",
    async (_name, respond) => {
      const reply = JSON.stringify(await mockReply());
      useRealProvider();
      vi.stubGlobal("fetch", () => Promise.resolve(respond(reply)));
      const spies = consoleSpies();
      const t = setup();
      const { rawItemId } = await startedRun(t);

      await finishJobs(t);

      const logged = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
      const scheduled = JSON.stringify(await jobs(t));
      expect(logged).toContain(rawItemId);
      for (const hidden of ["Zażółć", DUMMY_VALUE, "Granty na start"]) {
        expect(logged).not.toContain(hidden);
        expect(scheduled).not.toContain(hidden);
      }
    },
  );

  it("logs the id, the duration and the token counts, or the error code", async () => {
    const reply = JSON.stringify(await mockReply());
    useRealProvider();
    vi.stubGlobal("fetch", () => {
      vi.setSystemTime(Date.now() + 4321);
      return Promise.resolve(completion(reply));
    });
    const spies = consoleSpies();
    const t = setup();
    const good = await startedRun(t);
    await t.action(extract, good);
    vi.stubGlobal("fetch", () =>
      Promise.resolve(new Response("", { status: 401 })),
    );
    const bad = await startedRun(t, await insertItem(t, { externalId: "b" }));
    await t.action(extract, bad);

    const logged = spies.flatMap((spy) => spy.mock.calls);
    expect(logged).toEqual([
      [
        "Extraction finished",
        {
          rawItemId: good.rawItemId,
          result: "stored",
          ms: 4321,
          inputTokens: 900,
          outputTokens: 200,
        },
      ],
      [
        "Extraction failed",
        {
          rawItemId: bad.rawItemId,
          errorCode: "auth",
          result: "stored",
          ms: 0,
        },
      ],
    ]);
  });

  it.each([
    ["a reply", undefined, "Extraction finished"],
    ["an error", new Error(DUMMY_VALUE), "Extraction failed"],
  ])("logs that %s was dropped", async (_name, error, message) => {
    const spies = consoleSpies();
    const t = setup();
    const run = await startedRun(t);
    calls.during = async () => {
      await t.run((ctx) => transitionRawItem(ctx, run.rawItemId, "manual"));
      if (error) throw error;
    };

    await t.action(extract, run);

    expect(spies.flatMap((spy) => spy.mock.calls)).toEqual([
      [message, expect.objectContaining({ result: "superseded" }) as unknown],
    ]);
  });

  it("logs not_stored when the result cannot be written at all", async () => {
    const spies = consoleSpies();
    const t = setup();
    const run = await startedRun(t);
    calls.during = () => {
      // Once for the reply, once for the error that reports the first failure.
      for (let n = 0; n < 2; n++)
        vi.mocked(transitionRawItem).mockRejectedValueOnce(
          new Error(DUMMY_VALUE),
        );
      return Promise.resolve();
    };

    await expect(t.action(extract, run)).rejects.toThrow();

    expect(spies.flatMap((spy) => spy.mock.calls)).toEqual([
      [
        "Extraction failed",
        {
          rawItemId: run.rawItemId,
          errorCode: "internal",
          result: "not_stored",
          ms: 0,
        },
      ],
    ]);
    expect((await read(t, run.rawItemId)).state).toBe("waiting_ai");
  });

  it("hides the message of an unexpected error in the logs", async () => {
    calls.during = () => Promise.reject(new Error(`${SOURCE} ${DUMMY_VALUE}`));
    const spies = consoleSpies();
    const t = setup();
    await startedRun(t);

    await finishJobs(t);

    const logged = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
    expect(logged).toContain("internal");
    expect(logged).not.toContain(DUMMY_VALUE);
  });
});
