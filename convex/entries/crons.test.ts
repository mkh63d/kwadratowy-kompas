import { convexTest } from "convex-test";
import type { FunctionArgs } from "convex/server";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
  insertEntry,
  publishEntry,
  setFeatured,
  type NewEntry,
} from "../lib/entries";
import schema from "../schema";

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

type Crons = typeof internal.entries.crons;

// `Required` makes tsc fail here when an arg is added, removed or renamed.
const EXPIRE_ARGS: Required<FunctionArgs<Crons["expireFeatured"]>> = {
  cursor: "next",
};
const ARCHIVE_ARGS: Required<FunctionArgs<Crons["archivePastDeadline"]>> = {
  cursor: "next",
};

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.parse("2027-03-10T03:00:00Z");

function newTest() {
  return convexTest(schema, modules);
}

type T = ReturnType<typeof newTest>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

async function setup(): Promise<T> {
  const t = newTest();
  await t.mutation(internal.sources.seed.run, {});
  return t;
}

async function addEntry(
  ctx: MutationCtx,
  entry: Partial<NewEntry>,
): Promise<Id<"entries">> {
  const id = await insertEntry(ctx, {
    type: "konkurs",
    title: "Konkurs testowy",
    summary: "Opis testowy.",
    sourceKey: "manual",
    ...entry,
  });
  const by = await ctx.db.insert("users", {});
  await publishEntry(ctx, id, { by });
  return id;
}

function add(t: T, entry: Partial<NewEntry>) {
  return t.run((ctx) => addEntry(ctx, entry));
}

async function archive(t: T) {
  await t.mutation(internal.entries.crons.archivePastDeadline, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

function entries(t: T) {
  return t.run((ctx) => ctx.db.query("entries").collect());
}

function scheduledRuns(t: T) {
  return t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
}

async function archiveLog(t: T) {
  const rows = await t.run((ctx) => ctx.db.query("moderationLog").collect());
  return rows.filter((row) => row.action === "archive");
}

async function statusOf(t: T, id: Id<"entries">) {
  return (await t.run((ctx) => ctx.db.get(id)))!.status;
}

function titlesByStatus(
  rows: Doc<"entries">[],
  status: Doc<"entries">["status"],
) {
  return rows
    .filter((row) => row.status === status)
    .map((row) => row.title)
    .sort();
}

async function expire(t: T) {
  await t.mutation(internal.entries.crons.expireFeatured, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

// Written directly, because the helper takes only a time in the future.
async function addFeatured(
  ctx: MutationCtx,
  title: string,
  featuredUntil: number,
) {
  const id = await addEntry(ctx, { title });
  await ctx.db.patch(id, { featuredUntil });
  return id;
}

function titlesWhereFeatured(rows: Doc<"entries">[]) {
  return rows
    .filter((row) => row.featuredUntil !== undefined)
    .map((row) => row.title)
    .sort();
}

async function unfeatureLog(t: T) {
  const rows = await t.run((ctx) => ctx.db.query("moderationLog").collect());
  return rows.filter((row) => row.action === "unfeature");
}

describe("entries.crons.expireFeatured", () => {
  it("runs with the empty args of the registered cron", async () => {
    const t = newTest();
    await expect(
      t.mutation(internal.entries.crons.expireFeatured, {}),
    ).resolves.toBeNull();
  });

  it("ends a featuring that is over, with one log row and no author", async () => {
    const t = await setup();
    const id = await t.run((ctx) => addFeatured(ctx, "over", NOW - HOUR));
    vi.setSystemTime(NOW + 1000);
    await expire(t);

    const entry = await t.run((ctx) => ctx.db.get(id));
    expect(entry).toMatchObject({
      status: "published",
      updatedAt: NOW + 1000,
    });
    expect(entry).not.toHaveProperty("featuredUntil");
    const log = await unfeatureLog(t);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ entryId: id });
    expect(log[0]).not.toHaveProperty("by");
    await expect(scheduledRuns(t)).resolves.toEqual([]);
  });

  it("ends a featuring that expires exactly now and keeps one that lasts longer", async () => {
    const t = await setup();
    const at = NOW + HOUR;
    await t.run(async (ctx) => {
      await addFeatured(ctx, "exactly now", at);
      await addFeatured(ctx, "a moment longer", at + 1);
    });
    vi.setSystemTime(at);
    await expire(t);

    expect(titlesWhereFeatured(await entries(t))).toEqual(["a moment longer"]);
  });

  it("leaves a never featured entry untouched", async () => {
    const t = await setup();
    await add(t, {});
    const before = await entries(t);
    const log = await t.run((ctx) => ctx.db.query("moderationLog").collect());

    vi.setSystemTime(NOW + HOUR);
    await expire(t);

    await expect(entries(t)).resolves.toEqual(before);
    await expect(
      t.run((ctx) => ctx.db.query("moderationLog").collect()),
    ).resolves.toEqual(log);
  });

  it("leaves entries that are not published alone", async () => {
    const t = await setup();
    const id = await t.run((ctx) => addFeatured(ctx, "hidden", NOW - HOUR));
    for (const status of [
      "pending",
      "rejected",
      "archived",
      "withdrawn",
    ] as const) {
      await t.run((ctx) => ctx.db.patch(id, { status }));
      await expire(t);
    }

    expect(titlesWhereFeatured(await entries(t))).toEqual(["hidden"]);
    await expect(unfeatureLog(t)).resolves.toEqual([]);
  });

  it("handles every entry once over several pages, all with the time of the first run", async () => {
    const t = await setup();
    const numbered = (prefix: string, count: number) =>
      Array.from({ length: count }, (_, i) => `${prefix} ${i}`);
    const again = await t.run(async (ctx) => {
      // Past the first run's `now` but not past the later clock: a moving range would read them.
      for (const title of numbered("due between the pages", 5)) {
        await addFeatured(ctx, title, NOW + HOUR);
      }
      // Shared times, so that page borders fall among equal index values.
      for (const [i, title] of numbered("over", 249).entries()) {
        await addFeatured(ctx, title, NOW - DAY + Math.floor(i / 30));
      }
      return addFeatured(ctx, "featured again", NOW);
    });

    await t.mutation(internal.entries.crons.expireFeatured, {});
    await expect(unfeatureLog(t)).resolves.toHaveLength(100);
    vi.setSystemTime(NOW + DAY);
    await t.run((ctx) => setFeatured(ctx, again, NOW + 2 * DAY));
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(titlesWhereFeatured(await entries(t))).toEqual(
      [...numbered("due between the pages", 5), "featured again"].sort(),
    );
    const log = await unfeatureLog(t);
    expect(log).toHaveLength(249);
    expect(new Set(log.map((row) => row.entryId)).size).toBe(249);
    await expect(scheduledRuns(t)).resolves.toHaveLength(2);
  });

  it("goes on past an entry that makes the helper throw", async () => {
    const t = await setup();
    await t.run(async (ctx) => {
      const broken = await addFeatured(ctx, "broken", NOW - DAY);
      // Two main posts for one entry, which the Discord lookup refuses to choose between.
      for (const messageId of ["1", "2"]) {
        await ctx.db.insert("discordPosts", {
          entryId: broken,
          kind: "main",
          channelId: "123456789012345678",
          messageId,
          contentHash: "hash",
          pinned: true,
        });
      }
      await addFeatured(ctx, "next", NOW - HOUR);
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    await expire(t);

    expect(titlesWhereFeatured(await entries(t))).toEqual([]);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it.each([EXPIRE_ARGS.cursor, "", "null", '{"now":1}'])(
    "refuses the cursor %j and changes nothing",
    async (cursor) => {
      const t = await setup();
      await t.run((ctx) => addFeatured(ctx, "over", NOW - HOUR));

      const error = await t
        .mutation(internal.entries.crons.expireFeatured, { cursor })
        .then(
          () => null,
          (caught: unknown) => caught,
        );

      expect(error).toBeInstanceOf(ConvexError);
      expect((error as ConvexError<{ code: string }>).data.code).toBe(
        "invalid",
      );
      expect(titlesWhereFeatured(await entries(t))).toEqual(["over"]);
    },
  );
});

describe("entries.crons.archivePastDeadline", () => {
  it("archives an ended entry as expired, with one log row and no author", async () => {
    const t = await setup();
    const id = await add(t, { deadline: NOW - HOUR });
    await t.run((ctx) => ctx.db.patch(id, { featuredUntil: NOW + DAY }));
    await archive(t);

    const entry = await t.run((ctx) => ctx.db.get(id));
    expect(entry).toMatchObject({
      status: "archived",
      archiveReason: "expired",
    });
    expect(entry!.featuredUntil).toBeUndefined();
    const log = await archiveLog(t);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ entryId: id, reason: "expired" });
    expect(log[0]!.by).toBeUndefined();
  });

  it("changes nothing when run again on the same data", async () => {
    const t = await setup();
    await add(t, { deadline: NOW - HOUR });
    await add(t, { type: "event", startsAt: NOW - HOUR });
    await archive(t);
    const before = await entries(t);
    const log = await archiveLog(t);

    vi.setSystemTime(NOW + HOUR);
    await archive(t);

    await expect(entries(t)).resolves.toEqual(before);
    await expect(archiveLog(t)).resolves.toEqual(log);
  });

  it("keeps undated entries, news and entries that have not ended", async () => {
    const t = await setup();
    const kept: Partial<NewEntry>[] = [
      {},
      { type: "event" },
      { type: "news", deadline: NOW - DAY, endsAt: NOW - DAY },
      { startsAt: NOW - DAY },
      { deadline: NOW + HOUR },
      { type: "hackathon", startsAt: NOW - DAY, endsAt: NOW + DAY },
      { type: "szkolenie", startsAt: NOW + DAY, deadline: NOW - DAY },
      { type: "event", startsAt: NOW - HOUR },
    ];
    const ids: Id<"entries">[] = [];
    for (const entry of kept) ids.push(await add(t, entry));
    await archive(t);

    for (const id of ids) {
      await expect(statusOf(t, id)).resolves.toBe("published");
    }
    await expect(archiveLog(t)).resolves.toEqual([]);
  });

  it("leaves entries that are not published alone", async () => {
    const t = await setup();
    const id = await add(t, { deadline: NOW - HOUR });
    for (const status of ["pending", "rejected", "withdrawn"] as const) {
      await t.run((ctx) => ctx.db.patch(id, { status }));
      await archive(t);
      await expect(statusOf(t, id)).resolves.toBe(status);
    }
    await expect(archiveLog(t)).resolves.toEqual([]);
  });

  it.each([
    {
      season: "summer",
      run: "2027-07-15T03:00:00Z",
      yesterdayEnd: "2027-07-14T23:59:00+02:00",
      todayStart: "2027-07-15T00:00:00+02:00",
    },
    {
      season: "winter",
      run: "2027-01-15T03:00:00Z",
      yesterdayEnd: "2027-01-14T23:59:00+01:00",
      todayStart: "2027-01-15T00:00:00+01:00",
    },
  ])(
    "in $season time archives yesterday's deadline and keeps today's 00:00 start",
    async ({ run, yesterdayEnd, todayStart }) => {
      vi.setSystemTime(Date.parse(run));
      const t = await setup();
      const call = await add(t, { deadline: Date.parse(yesterdayEnd) });
      const event = await add(t, {
        type: "event",
        startsAt: Date.parse(todayStart),
      });
      await archive(t);

      await expect(statusOf(t, call)).resolves.toBe("archived");
      await expect(statusOf(t, event)).resolves.toBe("published");
    },
  );

  it("schedules no further run when one page holds everything", async () => {
    const t = await setup();
    await add(t, { deadline: NOW - HOUR });
    await t.mutation(internal.entries.crons.archivePastDeadline, {});

    await expect(scheduledRuns(t)).resolves.toEqual([]);
  });

  it("goes through every page with the time of the first run", async () => {
    const t = await setup();
    await t.run(async (ctx) => {
      // Past the first run's `now` but not past the later clock: a moving index range reads them.
      for (let i = 0; i < 100; i++) {
        await addEntry(ctx, {
          title: `due later ${i}`,
          deadline: NOW + 2 * HOUR,
        });
      }
      for (let i = 0; i < 120; i++) {
        const startsAt = NOW - 10 * DAY + i * HOUR;
        await addEntry(ctx, { title: `ended ${i}`, deadline: startsAt });
        await addEntry(ctx, {
          title: `under way ${i}`,
          type: "event",
          startsAt,
          endsAt: NOW + 30 * DAY,
        });
      }
      // Both sort after the first page and end only once the clock has moved.
      await addEntry(ctx, {
        title: "ends between the pages",
        type: "event",
        startsAt: NOW - HOUR,
        endsAt: NOW + HOUR,
      });
      await addEntry(ctx, {
        title: "due between the pages",
        deadline: NOW + HOUR,
      });
    });

    await t.mutation(internal.entries.crons.archivePastDeadline, {});
    const afterFirstPage = await archiveLog(t);
    expect(afterFirstPage.length).toBeGreaterThan(0);
    expect(afterFirstPage.length).toBeLessThan(120);
    vi.setSystemTime(NOW + DAY);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const rows = await entries(t);
    const numbered = (prefix: string) =>
      Array.from({ length: 120 }, (_, i) => `${prefix} ${i}`);
    expect(titlesByStatus(rows, "archived")).toEqual(numbered("ended").sort());
    expect(titlesByStatus(rows, "published")).toEqual(
      [
        ...numbered("under way"),
        ...Array.from({ length: 100 }, (_, i) => `due later ${i}`),
        "ends between the pages",
        "due between the pages",
      ].sort(),
    );
    const log = await archiveLog(t);
    expect(log).toHaveLength(120);
    expect(new Set(log.map((row) => row.entryId)).size).toBe(120);
    await expect(scheduledRuns(t)).resolves.toHaveLength(2);
  });

  it.each([
    ARCHIVE_ARGS.cursor,
    "",
    "null",
    '{"now":1}',
    '{"page":"x"}',
    '{"now":"1","page":"x"}',
    '{"now":1,"page":"x","extra":true}',
  ])("refuses the cursor %j and archives nothing", async (cursor) => {
    const t = await setup();
    const id = await add(t, { deadline: NOW - HOUR });

    const error = await t
      .mutation(internal.entries.crons.archivePastDeadline, { cursor })
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(ConvexError);
    expect((error as ConvexError<{ code: string }>).data.code).toBe("invalid");
    await expect(statusOf(t, id)).resolves.toBe("published");
    await expect(archiveLog(t)).resolves.toEqual([]);
  });
});
