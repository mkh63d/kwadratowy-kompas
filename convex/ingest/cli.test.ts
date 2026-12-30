import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { insertEntry } from "../lib/entries";
import { claimRawItem, transitionRawItem } from "../lib/rawItems";
import schema from "../schema";

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

const SCRAPER = "example-scraper";
const OTHER = "other-scraper";
const ERASED_TEXT = "[usunięto na prośbę źródła]";

const ITEM = {
  externalId: "calls/example#1",
  text: "Nabór wniosków, kontakt: Jan Przykładowy",
  url: "https://example.org/calls/example",
};

// Nothing scheduled runs by itself.
beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

async function setup() {
  const t = convexTest(schema, modules);
  for (const key of [SCRAPER, OTHER]) {
    await t.run((ctx) =>
      ctx.db.insert("sources", {
        key,
        name: key,
        kind: "scraper",
        noCrosspost: false,
        newsSiteOnly: false,
      }),
    );
  }
  return t;
}

type T = Awaited<ReturnType<typeof setup>>;

async function ingest(t: T, sourceKey = SCRAPER) {
  const [result] = await t.mutation(internal.ingest.mutations.ingestBatch, {
    sourceKey,
    items: [ITEM],
  });
  return result!;
}

async function ingestedId(t: T): Promise<Id<"rawItems">> {
  return (await ingest(t)).rawItemId!;
}

function erase(t: T, sourceKey = SCRAPER, externalId = ITEM.externalId) {
  return t.mutation(internal.ingest.cli.eraseRawItem, {
    sourceKey,
    externalId,
  });
}

function read(t: T, id: Id<"rawItems">): Promise<Doc<"rawItems">> {
  return t.run(async (ctx) => (await ctx.db.get(id))!);
}

function readAll(t: T) {
  return t.run((ctx) => ctx.db.query("rawItems").collect());
}

async function errorCode(promise: Promise<unknown>) {
  const error: unknown = await promise.then(
    () => {
      throw new Error("expected the call to be rejected");
    },
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ConvexError);
  return (error as ConvexError<{ code: string }>).data.code;
}

describe("eraseRawItem", () => {
  it("replaces only the text and the hash, and keeps url and externalId", async () => {
    const t = await setup();
    const id = await ingestedId(t);
    const before = await read(t, id);

    await erase(t);

    expect(await read(t, id)).toEqual({
      ...before,
      text: ERASED_TEXT,
      contentHash: "erased",
      state: "discarded",
      discardReason: "dismissed",
    });
  });

  it("keeps the row, so the same item sent again is a duplicate", async () => {
    const t = await setup();
    await ingestedId(t);
    await erase(t);
    const erased = await readAll(t);

    expect((await ingest(t)).status).toBe("duplicate");
    expect(await readAll(t)).toEqual(erased);
  });

  it("discards a waiting_ai item", async () => {
    const t = await setup();
    const id = await ingestedId(t);

    expect(await erase(t)).toEqual({ state: "discarded" });
    expect(await read(t, id)).toMatchObject({
      state: "discarded",
      discardReason: "dismissed",
    });
  });

  it("discards an item already claimed for extraction, which cannot be claimed again", async () => {
    const t = await setup();
    const id = await ingestedId(t);
    expect(await t.run((ctx) => claimRawItem(ctx, id))).toBe(true);

    expect(await erase(t)).toEqual({ state: "discarded" });
    expect(await t.run((ctx) => claimRawItem(ctx, id))).toBe(false);
  });

  it("discards a manual item", async () => {
    const t = await setup();
    const id = await ingestedId(t);
    await t.run((ctx) => transitionRawItem(ctx, id, "manual"));

    expect(await erase(t)).toEqual({ state: "discarded" });
    expect(await read(t, id)).toMatchObject({
      text: ERASED_TEXT,
      discardReason: "dismissed",
    });
  });

  it("keeps the state and entry of a processed item", async () => {
    const t = await setup();
    const id = await ingestedId(t);
    const entryId = await t.run(async (ctx) => {
      const entry = await insertEntry(ctx, {
        type: "dofinansowanie",
        title: "Grant",
        summary: "Do 50 000 zł.",
        sourceKey: SCRAPER,
      });
      await transitionRawItem(ctx, id, "manual");
      await transitionRawItem(ctx, id, "processed", { entryId: entry });
      return entry;
    });
    const entryBefore = await t.run((ctx) => ctx.db.get(entryId));

    expect(await erase(t)).toEqual({ state: "processed" });
    expect(await read(t, id)).toMatchObject({
      text: ERASED_TEXT,
      contentHash: "erased",
      state: "processed",
      entryId,
    });
    expect(await t.run((ctx) => ctx.db.get(entryId))).toEqual(entryBefore);
  });

  it("keeps the reason of an already discarded item", async () => {
    const t = await setup();
    const id = await ingestedId(t);
    await t.run((ctx) =>
      transitionRawItem(ctx, id, "discarded", {
        discardReason: "irrelevant",
        extraction: {
          ok: true,
          provider: "mock",
          model: "mock-1",
          relevant: false,
          confidence: 0.9,
          processedAt: 1,
        },
      }),
    );

    expect(await erase(t)).toEqual({ state: "discarded" });
    expect(await read(t, id)).toMatchObject({
      text: ERASED_TEXT,
      discardReason: "irrelevant",
    });
  });

  it("changes nothing on a second call", async () => {
    const t = await setup();
    await ingestedId(t);
    await erase(t);
    const first = await readAll(t);

    expect(await erase(t)).toEqual({ state: "discarded" });
    expect(await readAll(t)).toEqual(first);
  });

  it("discards again an erased item that was restored by hand", async () => {
    const t = await setup();
    const id = await ingestedId(t);
    await erase(t);
    await t.run((ctx) => transitionRawItem(ctx, id, "manual"));

    expect(await erase(t)).toEqual({ state: "discarded" });
    expect(await read(t, id)).toMatchObject({
      text: ERASED_TEXT,
      state: "discarded",
      discardReason: "dismissed",
    });
  });

  const EXTRACTION = {
    ok: true,
    provider: "mock",
    model: "mock-1",
    relevant: true,
    confidence: 0.9,
    processedAt: 1,
  } as const;
  const SUGGESTION = {
    fields: { organizer: "Jan Przykładowy" },
    doubts: [
      {
        field: "organizer" as const,
        reason: "unsure" as const,
        quote: "kontakt: Jan Przykładowy",
      },
    ],
  };

  // A patch, because no move leads to a waiting item with a suggestion.
  async function withSuggestion(t: T, state: Doc<"rawItems">["state"]) {
    const id = await ingestedId(t);
    await t.run((ctx) =>
      ctx.db.patch(id, {
        state,
        extraction: EXTRACTION,
        suggestion: SUGGESTION,
      }),
    );
    return id;
  }

  it.each(["waiting_ai", "manual", "processed", "discarded"] as const)(
    "removes the suggestion of a %s item and keeps the extraction",
    async (state) => {
      const t = await setup();
      const id = await withSuggestion(t, state);

      await erase(t);

      const erased = await read(t, id);
      expect(erased).not.toHaveProperty("suggestion");
      expect(erased.extraction).toEqual(EXTRACTION);
      expect(JSON.stringify(erased)).not.toContain("Przykładowy");
    },
  );

  it("removes the suggestion of an item whose text was erased earlier", async () => {
    const t = await setup();
    const id = await ingestedId(t);
    await erase(t);
    const erased = await read(t, id);
    await t.run((ctx) =>
      ctx.db.patch(id, { extraction: EXTRACTION, suggestion: SUGGESTION }),
    );

    expect(await erase(t)).toEqual({ state: "discarded" });
    expect(await read(t, id)).toEqual({ ...erased, extraction: EXTRACTION });
  });

  it.each([
    ["an unknown externalId", SCRAPER, "calls/missing#1"],
    ["a source that never sent the item", OTHER, ITEM.externalId],
  ])("answers not_found for %s", async (_case, sourceKey, externalId) => {
    const t = await setup();
    await ingestedId(t);
    const before = await readAll(t);

    expect(await errorCode(erase(t, sourceKey, externalId))).toBe("not_found");
    expect(await readAll(t)).toEqual(before);
  });

  it("does not touch the same externalId from another source", async () => {
    const t = await setup();
    await ingestedId(t);
    const otherId = (await ingest(t, OTHER)).rawItemId!;
    const before = await read(t, otherId);

    await erase(t);

    expect(await read(t, otherId)).toEqual(before);
  });
});
