import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import schema from "../schema";
import { contentHashOf } from "./core";

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

const WHATSAPP = "startupywpolsce-wa";
const SCRAPER = "example-scraper";
const NOW = Date.UTC(2026, 11, 24, 10, 0, 0);

beforeEach(() => {
  // Nothing scheduled runs by itself.
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

async function newTest() {
  const t = convexTest(schema, modules);
  await t.mutation(internal.sources.seed.run, {});
  await t.run((ctx) =>
    ctx.db.insert("sources", {
      key: SCRAPER,
      name: "Example scraper",
      kind: "scraper",
      noCrosspost: false,
      newsSiteOnly: false,
    }),
  );
  return t;
}

type T = Awaited<ReturnType<typeof newTest>>;

const item = (externalId: string, text = `Text of ${externalId}`) => ({
  externalId,
  text,
});

function ingest(t: T, sourceKey: string, items: ReturnType<typeof item>[]) {
  return t.mutation(internal.ingest.mutations.ingestBatch, {
    sourceKey,
    items,
  });
}

function rows(t: T) {
  return t.run((ctx) => ctx.db.query("rawItems").collect());
}

function scheduled(t: T) {
  return t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
}

async function startJobs(t: T) {
  return (await scheduled(t))
    .filter((job) => job.name === "extraction/mutations:start")
    .map((job) => job.args[0] as { rawItemId: string });
}

function setSwitch(t: T, key: string, enabled: boolean) {
  return t.mutation(internal.switches.cli.set, { key, enabled });
}

describe("ingestBatch", () => {
  it("stores a new item as waiting_ai with the text unchanged", async () => {
    const t = await newTest();
    const text = "  Zażółć   gęślą\u00a0jaźń\n\nLINE  ";
    const full = {
      externalId: "post-1",
      text,
      postedAt: 1_700_000_000_000,
      url: "https://example.org/post-1",
    };

    const results = await ingest(t, SCRAPER, [full]);

    const stored = await rows(t);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      sourceKey: SCRAPER,
      state: "waiting_ai",
      ...full,
    });
    expect(stored[0]!.receivedAt).toBeCloseTo(NOW, -1);
    expect(results).toEqual([
      { externalId: "post-1", status: "created", rawItemId: stored[0]!._id },
    ]);
  });

  it("answers duplicate and writes nothing the second time", async () => {
    const t = await newTest();
    await ingest(t, SCRAPER, [item("a")]);
    const before = await rows(t);

    vi.setSystemTime(NOW + 60_000);
    const results = await ingest(t, SCRAPER, [
      { ...item("a"), text: "edited text" },
    ]);

    expect(results).toEqual([{ externalId: "a", status: "duplicate" }]);
    expect(await rows(t)).toEqual(before);
    expect(await startJobs(t)).toHaveLength(1);
  });

  it("stores one row when an id repeats inside a request", async () => {
    const t = await newTest();

    const results = await ingest(t, SCRAPER, [
      item("a"),
      item("b"),
      item("a", "other text"),
    ]);

    expect(results.map(({ status }) => status)).toEqual([
      "created",
      "created",
      "duplicate",
    ]);
    const stored = await rows(t);
    expect(stored.map((row) => row.externalId).sort()).toEqual(["a", "b"]);
    expect(stored.find((row) => row.externalId === "a")!.text).toBe(
      "Text of a",
    );
  });

  it("keeps the same externalId from two sources apart", async () => {
    const t = await newTest();

    await ingest(t, SCRAPER, [item("a")]);
    const second = await ingest(t, WHATSAPP, [item("a")]);

    expect(second[0]!.status).toBe("created");
    const stored = await rows(t);
    expect(stored.map((row) => row.sourceKey).sort()).toEqual(
      [SCRAPER, WHATSAPP].sort(),
    );
  });

  it("answers not_found for an unknown source and stores nothing", async () => {
    const t = await newTest();
    const error = await ingest(t, "no-such-source", [item("a")]).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ConvexError);
    expect((error as ConvexError<{ code: string }>).data.code).toBe(
      "not_found",
    );
    expect(await rows(t)).toEqual([]);
  });

  it("sets receivedAt in the mutation, per call", async () => {
    const t = await newTest();
    await ingest(t, SCRAPER, [item("a")]);
    vi.setSystemTime(NOW + 5_000);
    await ingest(t, SCRAPER, [item("b")]);

    const byId = Object.fromEntries(
      (await rows(t)).map((row) => [row.externalId, row.receivedAt]),
    );
    // convex-test advances the clock by a millisecond per call.
    expect(byId.a).toBeGreaterThanOrEqual(NOW);
    expect(byId.a).toBeLessThan(NOW + 100);
    expect(byId.b).toBeGreaterThanOrEqual(NOW + 5_000);
    expect(byId.b).toBeLessThan(NOW + 5_100);
  });

  it("stores 50 items in one call", async () => {
    const t = await newTest();
    const items = Array.from({ length: 50 }, (_, index) => item(`n-${index}`));

    const results = await ingest(t, SCRAPER, items);

    expect(results.every(({ status }) => status === "created")).toBe(true);
    expect(await rows(t)).toHaveLength(50);
    expect(await startJobs(t)).toHaveLength(50);
  });
});

describe("item validation", () => {
  const code = async (promise: Promise<unknown>) =>
    (
      (await promise.catch((caught: unknown) => caught)) as ConvexError<{
        code: string;
      }>
    ).data.code;

  it.each([
    ["empty text", { externalId: "a", text: "" }],
    ["20 001 characters", { externalId: "a", text: "a".repeat(20_001) }],
    ["an empty externalId", { externalId: "", text: "x" }],
    ["a 201-char externalId", { externalId: "a".repeat(201), text: "x" }],
    ["an http url", { externalId: "a", text: "x", url: "http://example.org" }],
    ["a lone surrogate", { externalId: "a", text: "x\ud800" }],
  ])("rejects %s with invalid and stores nothing", async (_, bad) => {
    const t = await newTest();
    const call = t.mutation(internal.ingest.mutations.ingestBatch, {
      sourceKey: SCRAPER,
      items: [bad],
    });
    await expect(code(call)).resolves.toBe("invalid");
    expect(await rows(t)).toEqual([]);
    expect(await startJobs(t)).toEqual([]);
  });

  it("stores nothing when only the last item of a batch is bad", async () => {
    const t = await newTest();
    const call = t.mutation(internal.ingest.mutations.ingestBatch, {
      sourceKey: SCRAPER,
      items: [item("a"), item("b"), { externalId: "c", text: "" }],
    });
    await expect(code(call)).resolves.toBe("invalid");
    expect(await rows(t)).toEqual([]);
  });

  it("keeps the item text out of the error message", async () => {
    const t = await newTest();
    const itemText = "tekst poufny";
    const error = await t
      .mutation(internal.ingest.mutations.ingestBatch, {
        sourceKey: SCRAPER,
        items: [{ externalId: itemText, text: itemText, url: "http://x.test" }],
      })
      .catch((caught: unknown) => caught);
    expect(JSON.stringify(error)).not.toContain(itemText);
    expect(String((error as Error).message)).not.toContain(itemText);
  });

  it("accepts an intact emoji", async () => {
    const t = await newTest();
    const results = await ingest(t, SCRAPER, [item("a", "party 🎉")]);
    expect(results[0]!.status).toBe("created");
  });
});

describe("switches", () => {
  const OFF_KEYS = [
    "scraping",
    `scraping.source:${SCRAPER}`,
    `ingest.source:${SCRAPER}`,
  ];

  it.each(OFF_KEYS)(
    "refuses a scraper source with %s off, writing and scheduling nothing",
    async (key) => {
      const t = await newTest();
      await setSwitch(t, key, false);

      const error = await ingest(t, SCRAPER, [item("a")]).catch(
        (caught: unknown) => caught,
      );

      expect((error as ConvexError<{ code: string }>).data.code).toBe(
        "switch_off",
      );
      expect(await rows(t)).toEqual([]);
      expect(await startJobs(t)).toEqual([]);
    },
  );

  it("lets a whatsapp source ignore both scraping switches", async () => {
    const t = await newTest();
    await setSwitch(t, "scraping", false);
    await setSwitch(t, `scraping.source:${WHATSAPP}`, false);

    const results = await ingest(t, WHATSAPP, [item("a")]);

    expect(results[0]!.status).toBe("created");
  });

  it("still refuses a whatsapp source with its ingest switch off", async () => {
    const t = await newTest();
    await setSwitch(t, `ingest.source:${WHATSAPP}`, false);

    const error = await ingest(t, WHATSAPP, [item("a")]).catch(
      (caught: unknown) => caught,
    );

    expect((error as ConvexError<{ code: string }>).data.code).toBe(
      "switch_off",
    );
    expect(await rows(t)).toEqual([]);
  });

  it("does not let one source's switch stop another", async () => {
    const t = await newTest();
    await setSwitch(t, `ingest.source:${WHATSAPP}`, false);
    await setSwitch(t, `scraping.source:${WHATSAPP}`, false);

    const results = await ingest(t, SCRAPER, [item("a")]);

    expect(results[0]!.status).toBe("created");
  });
});

describe("run scheduling", () => {
  it("schedules one start per created item and none for duplicates", async () => {
    const t = await newTest();
    await ingest(t, SCRAPER, [item("a"), item("b")]);
    await ingest(t, SCRAPER, [item("a"), item("c")]);

    const stored = await rows(t);
    const jobs = await startJobs(t);
    expect(jobs.map((job) => job.rawItemId).sort()).toEqual(
      stored.map((row) => row._id as string).sort(),
    );
    expect(jobs).toHaveLength(3);
  });

  it("starts created item n of a batch after n × 2 s, not counting duplicates", async () => {
    const t = await newTest();
    await ingest(t, SCRAPER, [item("b")]);
    const earlier = (await scheduled(t)).length;

    const results = await ingest(
      t,
      SCRAPER,
      ["a", "b", "c", "d"].map((id) => item(id)),
    );

    const jobs = (await scheduled(t)).slice(earlier);
    const created = results.filter(({ status }) => status === "created");
    expect(
      jobs.map(({ name, args, scheduledTime }) => ({
        name,
        args,
        after: Math.round(scheduledTime - jobs[0]!.scheduledTime),
      })),
    ).toEqual(
      created.map(({ rawItemId }, n) => ({
        name: "extraction/mutations:start",
        args: [{ rawItemId }],
        after: n * 2000,
      })),
    );
    expect(jobs).toHaveLength(3);
    expect(jobs[0]!.scheduledTime - NOW).toBeLessThan(100);
  });

  it("schedules nothing while ai is off, and keeps the items waiting", async () => {
    const t = await newTest();
    await setSwitch(t, "ai", false);

    await ingest(t, SCRAPER, [item("a"), item("b")]);

    expect(await startJobs(t)).toEqual([]);
    expect((await rows(t)).map((row) => row.state)).toEqual([
      "waiting_ai",
      "waiting_ai",
    ]);
  });
});

describe("contentHashOf", () => {
  it("is the SHA-256 hex of the normalised text", async () => {
    expect(await contentHashOf("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("ignores case, spacing and Unicode composition", async () => {
    const reference = await contentHashOf("zażółć gęślą");
    for (const variant of [
      "ZAŻÓŁĆ GĘŚLĄ",
      "  zażółć \n\t gęślą  ",
      "zaz\u0307o\u0301łc\u0301 gęślą",
    ]) {
      expect(await contentHashOf(variant)).toBe(reference);
    }
    expect(await contentHashOf("zażółć gęślą!")).not.toBe(reference);
  });

  it("is stored on the row, while the text stays as sent", async () => {
    const t = await newTest();
    await ingest(t, SCRAPER, [item("a", "  ABC ")]);

    const [row] = await rows(t);
    expect(row!.text).toBe("  ABC ");
    expect(row!.contentHash).toBe(await contentHashOf("abc"));
  });
});
