import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import type { PaginationOptions } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
  insertEntry,
  mergeEntry,
  type NewEntry,
  publishEntry,
} from "../lib/entries";
import type { EntryStatus, RawItemState } from "../lib/enums";
import type { AppErrorCode } from "../lib/errors";
import { logModeration } from "../lib/moderationLog";
import { CLAIM_TTL_MS, transitionRawItem } from "../lib/rawItems";
import { createUser } from "../lib/testing/fixtures";
import schema from "../schema";

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

const { listRawItems, getRawItem, listEntries, getEntry, searchEntries } =
  api.moderation.queries;

const NOW = Date.UTC(2027, 0, 10, 12);
const DAY = 24 * 60 * 60 * 1000;
const SOURCE = "example-scraper";
const RESTRICTED = "example-restricted";
const ADDRESS = "https://example.org/nabor";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

async function setup({ documentsRead }: { documentsRead?: number } = {}) {
  const t = convexTest({
    schema,
    modules,
    transactionLimits: documentsRead === undefined ? false : { documentsRead },
  });
  await t.mutation(internal.sources.seed.run, {});
  await t.run(async (ctx) => {
    await ctx.db.insert("sources", {
      key: SOURCE,
      name: "Example scraper",
      kind: "scraper",
      noCrosspost: false,
      newsSiteOnly: false,
      attribution: { name: "Example site", url: "https://example.org" },
      ingestTokenHash: "made-up-hash",
    });
    await ctx.db.insert("sources", {
      key: RESTRICTED,
      name: "Restricted source",
      kind: "scraper",
      noCrosspost: true,
      newsSiteOnly: false,
    });
  });
  const { asUser: moderator, userId } = await createUser(t, {
    role: "moderator",
  });
  await t.run((ctx) => ctx.db.patch(userId, { email: "mod@example.org" }));
  return { t, moderator, userId };
}

type Setup = Awaited<ReturnType<typeof setup>>;
type T = Setup["t"];
type Caller = Setup["moderator"];

function first(numItems = 20): PaginationOptions {
  return { numItems, cursor: null };
}

async function appErrorCode(promise: Promise<unknown>): Promise<AppErrorCode> {
  const error = await promise.then(
    () => {
      throw new Error("expected the call to be rejected");
    },
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ConvexError);
  return (error as ConvexError<{ code: AppErrorCode }>).data.code;
}

let externalIds = 0;

async function storedRow<Table extends "entries" | "rawItems">(
  t: T,
  id: Id<Table>,
) {
  return t.run(async (ctx) => (await ctx.db.get(id))!);
}

function logTimes(t: T) {
  return t.run(async (ctx) =>
    (await ctx.db.query("moderationLog").collect()).map((row) => row.at),
  );
}

function addRawItem(
  t: T,
  {
    state = "waiting_ai",
    text = "Nabór do programu",
    receivedAt = NOW,
    sourceKey = SOURCE,
  }: {
    state?: RawItemState;
    text?: string;
    receivedAt?: number;
    sourceKey?: string;
  } = {},
) {
  const externalId = `ext-${++externalIds}`;
  return t.run(async (ctx) => {
    const id = await transitionRawItem(ctx, null, "waiting_ai", {
      item: {
        sourceKey,
        externalId,
        text,
        url: ADDRESS,
        postedAt: receivedAt - DAY,
        receivedAt,
        contentHash: "a".repeat(64),
      },
    });
    if (state === "manual" || state === "discarded")
      await transitionRawItem(ctx, id, "manual");
    if (state === "discarded")
      await transitionRawItem(ctx, id, "discarded", {
        discardReason: "dismissed",
      });
    return id;
  });
}

function addEntry(t: T, entry: Partial<NewEntry> = {}) {
  return t.run((ctx) =>
    insertEntry(ctx, {
      type: "konkurs",
      title: "Konkurs",
      summary: "Opis",
      sourceKey: "manual",
      ...entry,
    }),
  );
}

async function entryWith(
  t: T,
  title: string,
  stored: Partial<Doc<"entries">>,
): Promise<Id<"entries">> {
  const id = await addEntry(t, { title });
  await t.run((ctx) => ctx.db.patch(id, stored));
  return id;
}

const QUERIES: Record<string, (s: Setup, caller: Caller) => Promise<unknown>> =
  {
    listRawItems: (_, caller) =>
      caller.query(listRawItems, { state: "manual", paginationOpts: first() }),
    getRawItem: async ({ t }, caller) =>
      caller.query(getRawItem, { rawItemId: await addRawItem(t) }),
    listEntries: (_, caller) =>
      caller.query(listEntries, { status: "pending", paginationOpts: first() }),
    getEntry: async ({ t }, caller) =>
      caller.query(getEntry, { entryId: await addEntry(t) }),
    searchEntries: (_, caller) =>
      caller.query(searchEntries, { query: "konkurs", limit: 5 }),
  };

describe.each(Object.keys(QUERIES))("roles of %s", (name) => {
  const run = QUERIES[name]!;

  it.each(["moderator", "admin"] as const)("answers a %s", async (role) => {
    const s = await setup();
    const { asUser } = await createUser(s.t, { role });

    await expect(run(s, asUser)).resolves.not.toBeNull();
  });

  it.each([
    ["signed out", "unauthenticated"],
    ["user", "forbidden"],
  ] as const)("refuses %s with %s", async (who, code) => {
    const s = await setup();
    const caller =
      who === "user" ? (await createUser(s.t, { role: "user" })).asUser : s.t;

    expect(await appErrorCode(run(s, caller))).toBe(code);
  });
});

async function rawPage(
  { moderator }: Setup,
  paginationOpts = first(),
  state: RawItemState = "waiting_ai",
) {
  return moderator.query(listRawItems, { state, paginationOpts });
}

describe("listRawItems", () => {
  it("returns a row with nothing but what the queue shows", async () => {
    const s = await setup();
    const _id = await addRawItem(s.t);

    const { page } = await rawPage(s);

    expect(page).toStrictEqual([
      {
        _id,
        state: "waiting_ai",
        sourceName: "Example scraper",
        excerpt: "Nabór do programu",
        url: ADDRESS,
        postedAt: NOW - DAY,
        receivedAt: NOW,
        erased: false,
        filled: false,
      },
    ]);
  });

  it.each(["waiting_ai", "manual", "discarded"] as const)(
    "returns only %s items",
    async (state) => {
      const s = await setup();
      const ids: Partial<Record<RawItemState, Id<"rawItems">>> = {};
      for (const each of ["waiting_ai", "manual", "discarded"] as const)
        ids[each] = await addRawItem(s.t, { state: each });

      const { page } = await rawPage(s, first(), state);

      expect(page.map((row) => row._id)).toStrictEqual([ids[state]]);
    },
  );

  it("says why an item was discarded", async () => {
    const s = await setup();
    await addRawItem(s.t, { state: "discarded" });

    const { page } = await rawPage(s, first(), "discarded");

    expect(page[0]).toMatchObject({ discardReason: "dismissed" });
  });

  it("orders by arrival, newest first, across pages and whatever the clock says", async () => {
    const s = await setup();
    const arrivals = [NOW, 1, NOW + 400 * DAY, NOW - DAY, NOW + DAY];
    for (const receivedAt of arrivals) await addRawItem(s.t, { receivedAt });

    const one = await rawPage(s, first(3));
    const two = await rawPage(s, { numItems: 3, cursor: one.continueCursor });

    expect(
      [...one.page, ...two.page].map((row) => row.receivedAt),
    ).toStrictEqual([NOW + 400 * DAY, NOW + DAY, NOW, NOW - DAY, 1]);
    expect(one.isDone).toBe(false);
    expect(two.isDone).toBe(true);
  });

  const family = "👨‍👩‍👧‍👦";

  it.each([
    ["a short text", "Zażółć", "Zażółć"],
    ["exactly 300 characters", "a".repeat(300), "a".repeat(300)],
    ["301 characters", "a".repeat(301), "a".repeat(300)],
    ["a surrogate pair on the edge", `${"a".repeat(299)}🚀x`, "a".repeat(299)],
    [
      "a joined emoji on the edge",
      `${"a".repeat(295)}${family}`,
      "a".repeat(295),
    ],
    [
      "an emoji that just fits",
      `${"a".repeat(298)}🚀x`,
      `${"a".repeat(298)}🚀`,
    ],
  ])("cuts %s", async (_, text, excerpt) => {
    const s = await setup();
    await addRawItem(s.t, { text });

    const { page } = await rawPage(s);

    expect(page[0]!.excerpt).toBe(excerpt);
  });

  it.each([
    [1000, 20],
    [20, 20],
    [0, 1],
    [-5, 1],
    [2.7, 2],
  ])("turns numItems %d into a page of %d", async (numItems, size) => {
    const s = await setup();
    for (let i = 0; i < 22; i++) await addRawItem(s.t);

    const result = await rawPage(s, first(numItems));

    expect(result.page).toHaveLength(size);
    expect(result.isDone).toBe(false);
  });

  it("ignores the row limit of the client and keeps the split fields", async () => {
    const s = await setup();
    for (let i = 0; i < 12; i++) await addRawItem(s.t);

    const whole = await rawPage(s, { ...first(10), maximumRowsRead: 1 });
    const again = await rawPage(s, {
      numItems: 1,
      cursor: null,
      endCursor: whole.continueCursor,
    });

    expect(whole.page).toHaveLength(10);
    expect(again.pageStatus).toBe("SplitRecommended");
    expect(again.splitCursor).toBeTypeOf("string");
  });
});

describe("getRawItem", () => {
  it("adds the full text, the source's attribution and the history", async () => {
    const s = await setup();
    const text = "Nabór. ".repeat(100);
    const rawItemId = await addRawItem(s.t, { text });
    await s.moderator.mutation(api.moderation.mutations.dismissRawItem, {
      rawItemId,
    });
    vi.advanceTimersByTime(1000);
    await s.moderator.mutation(api.moderation.mutations.reopenRawItem, {
      rawItemId,
    });

    const item = await s.moderator.query(getRawItem, { rawItemId });
    const [dismissedAt, reopenedAt] = await logTimes(s.t);

    expect(reopenedAt).toBeGreaterThan(dismissedAt!);
    expect(item).toStrictEqual({
      _id: rawItemId,
      state: "manual",
      sourceName: "Example scraper",
      excerpt: text.slice(0, 300),
      text,
      url: ADDRESS,
      postedAt: NOW - DAY,
      receivedAt: NOW,
      erased: false,
      attribution: { name: "Example site", url: "https://example.org" },
      noCrosspostLocked: false,
      fill: { status: "none" },
      canFill: true,
      history: [
        { action: "reopen", at: reopenedAt, byEmail: "mod@example.org" },
        { action: "dismiss", at: dismissedAt, byEmail: "mod@example.org" },
      ],
    });
  });

  it("names the entry of a processed item", async () => {
    const s = await setup();
    const rawItemId = await addRawItem(s.t);
    const { entryId } = await s.moderator.mutation(
      api.moderation.mutations.createEntry,
      {
        fields: { type: "konkurs", title: "Konkurs", summary: "Opis" },
        publish: false,
        rawItemId,
      },
    );

    const item = await s.moderator.query(getRawItem, { rawItemId });

    expect(item).toMatchObject({ state: "processed", entryId });
    expect(item!.history.map((row) => row.action)).toStrictEqual(["create"]);
  });

  it("locks noCrosspost when the source forbids crossposting", async () => {
    const s = await setup();
    const rawItemId = await addRawItem(s.t, { sourceKey: RESTRICTED });

    const item = await s.moderator.query(getRawItem, { rawItemId });

    expect(item).toMatchObject({ noCrosspostLocked: true });
    expect(item).not.toHaveProperty("attribution");
  });

  it("keeps no text, address or attribution of an erased item anywhere", async () => {
    const s = await setup();
    const rawItemId = await addRawItem(s.t, { text: "Jan Kowalski pisze" });
    const { entryId } = await s.moderator.mutation(
      api.moderation.mutations.createEntry,
      {
        fields: { type: "konkurs", title: "Konkurs", summary: "Opis" },
        publish: false,
        rawItemId,
      },
    );
    const { externalId } = await s.t.run(
      async (ctx) => (await ctx.db.get(rawItemId))!,
    );
    await s.t.mutation(internal.ingest.cli.eraseRawItem, {
      sourceKey: SOURCE,
      externalId,
    });

    const answers = [
      (await rawPage(s, first(), "processed")).page[0],
      await s.moderator.query(getRawItem, { rawItemId }),
      (await s.moderator.query(getEntry, { entryId }))!.rawItem,
    ];

    for (const answer of answers) {
      expect(answer).toMatchObject({ erased: true, excerpt: "" });
      expect(answer).not.toHaveProperty("url");
      expect(answer).not.toHaveProperty("attribution");
      expect(JSON.stringify(answer)).not.toMatch(/Kowalski|usunięto|https:/);
    }
    expect(answers[1]).toMatchObject({ text: "" });
  });

  it("returns the last 50 history rows, newest first", async () => {
    const s = await setup();
    const rawItemId = await addRawItem(s.t);
    await s.t.run(async (ctx) => {
      for (let i = 1; i <= 55; i++) {
        vi.setSystemTime(NOW + i);
        await logModeration(ctx, {
          action: "edit",
          rawItemId,
          fields: [`${i}`],
        });
      }
    });

    const item = await s.moderator.query(getRawItem, { rawItemId });

    expect(item!.history.map((row) => row.fields![0])).toStrictEqual(
      Array.from({ length: 50 }, (_, i) => `${55 - i}`),
    );
  });

  it("answers null for a mistyped, foreign or deleted id", async () => {
    const s = await setup();
    const entryId = await addEntry(s.t);
    const deleted = await addRawItem(s.t);
    await s.t.run((ctx) => ctx.db.delete(deleted));

    for (const rawItemId of ["", "nonsense", entryId, deleted])
      expect(await s.moderator.query(getRawItem, { rawItemId })).toBeNull();
  });
});

async function entryPage(
  { moderator }: Setup,
  status: EntryStatus,
  paginationOpts = first(),
) {
  return moderator.query(listEntries, { status, paginationOpts });
}

describe("listEntries", () => {
  it("returns a row with nothing but what the list shows", async () => {
    const s = await setup();
    const _id = await addEntry(s.t, {
      sourceKey: SOURCE,
      body: "Treść",
      startsAt: NOW + DAY,
      endsAt: NOW + 2 * DAY,
      deadline: NOW + DAY,
    });

    const { page } = await entryPage(s, "pending");
    const { updatedAt } = await storedRow(s.t, _id);

    expect(page).toStrictEqual([
      {
        _id,
        slug: "konkurs",
        type: "konkurs",
        title: "Konkurs",
        status: "pending",
        startsAt: NOW + DAY,
        endsAt: NOW + 2 * DAY,
        deadline: NOW + DAY,
        sponsored: false,
        sourceName: "Example scraper",
        updatedAt,
      },
    ]);
  });

  it("returns only the asked status", async () => {
    const s = await setup();
    await entryWith(s.t, "Czeka", {});
    await entryWith(s.t, "Odrzucony", { status: "rejected" });

    const { page } = await entryPage(s, "rejected");

    expect(page.map((row) => row.title)).toStrictEqual(["Odrzucony"]);
  });

  it("marks a sponsored entry", async () => {
    const s = await setup();
    await entryWith(s.t, "Wpis", { sponsored: true });

    const { page } = await entryPage(s, "pending");

    expect(page[0]).toMatchObject({ sponsored: true });
  });

  it("shows the source key when the source is gone", async () => {
    const s = await setup();
    await entryWith(s.t, "Wpis", { sourceKey: "example-removed" });

    const { page } = await entryPage(s, "pending");

    expect(page[0]).toMatchObject({ sourceName: "example-removed" });
  });

  it.each(["published", "archived", "withdrawn", "pending"] as const)(
    "orders %s by publication, then never published ones by creation, newest first",
    async (status) => {
      const s = await setup();
      const rows: [string, number | undefined][] = [
        ["old draft", undefined],
        ["published long ago", 1],
        ["published in the future", NOW + 400 * DAY],
        ["new draft", undefined],
        ["published today", NOW],
      ];
      for (const [title, publishedAt] of rows)
        await entryWith(s.t, title, { status, publishedAt });

      const pages = [];
      let cursor: string | null = null;
      for (let i = 0; i < 3; i++) {
        const result: Awaited<ReturnType<typeof entryPage>> = await entryPage(
          s,
          status,
          { numItems: 2, cursor },
        );
        pages.push(result.page.map((row) => row.title));
        cursor = result.continueCursor;
      }

      expect(pages).toStrictEqual([
        ["published in the future", "published today"],
        ["published long ago", "new draft"],
        ["old draft"],
      ]);
    },
  );

  it.each([
    [1000, 50],
    [50, 50],
    [0, 1],
    [2.7, 2],
  ])("turns numItems %d into a page of %d", async (numItems, size) => {
    const s = await setup();
    for (let i = 0; i < 52; i++) await addEntry(s.t);

    const result = await entryPage(s, "pending", first(numItems));

    expect(result.page).toHaveLength(size);
  });

  it("ignores the row limit of the client and keeps the split fields", async () => {
    const s = await setup();
    for (let i = 0; i < 12; i++) await addEntry(s.t);

    const whole = await entryPage(s, "pending", {
      ...first(10),
      maximumRowsRead: 1,
    });
    const again = await entryPage(s, "pending", {
      numItems: 1,
      cursor: null,
      endCursor: whole.continueCursor,
    });

    expect(whole.page).toHaveLength(10);
    expect(again.pageStatus).toBe("SplitRecommended");
    expect(again.splitCursor).toBeTypeOf("string");
  });
});

describe("getEntry", () => {
  it("returns every editable field and no internal one", async () => {
    const s = await setup();
    const fields = {
      type: "event",
      title: "Spotkanie",
      summary: "Opis",
      body: "Treść",
      organizer: "Organizator",
      location: "Łódź",
      isOnline: false,
      url: ADDRESS,
      tags: ["ai"],
      stages: ["mvp"],
      amountText: "bez nagród",
      amountMaxPln: 0,
      cost: "free",
      startsAt: NOW + DAY,
      endsAt: NOW + 2 * DAY,
      deadline: NOW + DAY,
      sponsored: false,
    } as const;
    const { entryId, slug } = await s.moderator.mutation(
      api.moderation.mutations.createEntry,
      { fields: { ...fields, noCrosspost: false }, publish: false },
    );

    const { updatedAt } = await storedRow(s.t, entryId);
    const [createdAt] = await logTimes(s.t);

    expect(await s.moderator.query(getEntry, { entryId })).toStrictEqual({
      ...fields,
      tags: ["ai"],
      stages: ["mvp"],
      noCrosspost: false,
      _id: entryId,
      slug,
      status: "pending",
      sourceName: "Wpis ręczny",
      updatedAt,
      noCrosspostLocked: false,
      history: [
        { action: "create", at: createdAt, byEmail: "mod@example.org" },
      ],
    });
  });

  it.each([
    ["archived", { archiveReason: "cancelled" }],
    ["withdrawn", { withdrawReason: "legal" }],
    ["published", { featuredUntil: NOW + DAY, publishedAt: NOW }],
  ] as const)("shows what belongs to a %s entry", async (status, stored) => {
    const s = await setup();
    const entryId = await entryWith(s.t, "Wpis", { status, ...stored });

    expect(await s.moderator.query(getEntry, { entryId })).toMatchObject({
      status,
      ...stored,
    });
  });

  it("shows the raw item the entry was made from", async () => {
    const s = await setup();
    const rawItemId = await addRawItem(s.t);
    const entryId = await addEntry(s.t, { sourceKey: SOURCE, rawItemId });

    const entry = await s.moderator.query(getEntry, { entryId });

    const { page } = await rawPage(s);
    const { filled, ...row } = page.find((each) => each._id === rawItemId)!;
    expect(filled).toBe(false);
    expect(entry!.rawItem).toStrictEqual(row);
  });

  it("leaves out a raw item that no longer exists", async () => {
    const s = await setup();
    const rawItemId = await addRawItem(s.t);
    const entryId = await addEntry(s.t, { rawItemId });
    await s.t.run((ctx) => ctx.db.delete(rawItemId));

    const entry = await s.moderator.query(getEntry, { entryId });

    expect(entry).not.toHaveProperty("rawItem");
  });

  it("names the entry it was merged into and locks what the merge brought", async () => {
    const s = await setup();
    const duplicate = await addEntry(s.t, { sourceKey: RESTRICTED });
    const target = await addEntry(s.t, { title: "Cel" });
    await s.t.run((ctx) =>
      mergeEntry(ctx, duplicate, target, { by: s.userId }),
    );

    const merged = await s.moderator.query(getEntry, { entryId: duplicate });
    const kept = await s.moderator.query(getEntry, { entryId: target });

    expect(merged!.mergedInto).toStrictEqual({ _id: target, title: "Cel" });
    expect(kept).toMatchObject({ noCrosspost: true, noCrosspostLocked: true });
    expect(kept).not.toHaveProperty("mergedInto");
  });

  it("follows a chain of merges to the entry still in use", async () => {
    const s = await setup();
    const one = await addEntry(s.t);
    const two = await addEntry(s.t, { title: "Drugi" });
    const three = await addEntry(s.t, { title: "Trzeci" });
    await s.t.run((ctx) => mergeEntry(ctx, one, two, { by: s.userId }));
    await s.t.run((ctx) => mergeEntry(ctx, two, three, { by: s.userId }));

    const entry = await s.moderator.query(getEntry, { entryId: one });

    expect(entry!.mergedInto).toStrictEqual({ _id: three, title: "Trzeci" });
  });

  it("locks by the own source, not by a choice of the moderator", async () => {
    const s = await setup();
    const restricted = await addEntry(s.t, { sourceKey: RESTRICTED });
    const chosen = await entryWith(s.t, "Wpis", { noCrosspost: true });

    expect(
      await s.moderator.query(getEntry, { entryId: restricted }),
    ).toMatchObject({ noCrosspostLocked: true });
    expect(
      await s.moderator.query(getEntry, { entryId: chosen }),
    ).toMatchObject({ noCrosspost: true, noCrosspostLocked: false });
  });

  it("returns the last 50 history rows, newest first", async () => {
    const s = await setup();
    const entryId = await addEntry(s.t);
    await s.t.run(async (ctx) => {
      for (let i = 1; i <= 55; i++) {
        vi.setSystemTime(NOW + i);
        await logModeration(ctx, {
          action: "edit",
          entryId,
          fields: [`${i}`],
        });
      }
    });

    const entry = await s.moderator.query(getEntry, { entryId });

    expect(entry!.history.map((row) => row.fields![0])).toStrictEqual(
      Array.from({ length: 50 }, (_, i) => `${55 - i}`),
    );
  });

  it("gives no e-mail for a cron row or a deleted account", async () => {
    const s = await setup();
    const { userId: gone } = await createUser(s.t, { role: "moderator" });
    const entryId = await addEntry(s.t, { createdBy: gone });
    await s.t.run(async (ctx) => {
      await ctx.db.delete(gone);
      await publishEntry(ctx, entryId, { by: s.userId });
      await logModeration(ctx, {
        action: "archive",
        entryId,
        reason: "expired",
      });
    });

    const entry = await s.moderator.query(getEntry, { entryId });

    const [createdAt, publishedAt, archivedAt] = await logTimes(s.t);

    expect(entry!.history).toStrictEqual([
      { action: "archive", at: archivedAt, reason: "expired" },
      { action: "publish", at: publishedAt, byEmail: "mod@example.org" },
      { action: "create", at: createdAt },
    ]);
  });

  it("answers null for a mistyped, foreign or deleted id", async () => {
    const s = await setup();
    const rawItemId = await addRawItem(s.t);
    const deleted = await addEntry(s.t);
    await s.t.run((ctx) => ctx.db.delete(deleted));

    for (const entryId of ["", "nonsense", rawItemId, deleted])
      expect(await s.moderator.query(getEntry, { entryId })).toBeNull();
  });
});

describe("searchEntries", () => {
  function find({ moderator }: Setup, query: string, limit = 20) {
    return moderator.query(searchEntries, { query, limit });
  }

  async function titles(s: Setup, query: string, limit?: number) {
    return (await find(s, query, limit)).map((row) => row.title);
  }

  it("returns the rows listEntries returns", async () => {
    const s = await setup();
    await addEntry(s.t, {
      title: "Grant",
      sourceKey: SOURCE,
      body: "made-up body",
      createdBy: s.userId,
    });
    const listed = await s.moderator.query(listEntries, {
      status: "pending",
      paginationOpts: first(),
    });

    expect(await find(s, "grant")).toStrictEqual(listed.page);
  });

  it("finds pending, published and archived entries only", async () => {
    const s = await setup();
    for (const status of [
      "pending",
      "published",
      "archived",
      "rejected",
      "withdrawn",
    ] as const) {
      await entryWith(s.t, `Grant ${status}`, { status });
    }

    expect((await titles(s, "grant")).sort()).toStrictEqual([
      "Grant archived",
      "Grant pending",
      "Grant published",
    ]);
  });

  it("never returns a merged entry, whatever its status says", async () => {
    const s = await setup();
    const target = await addEntry(s.t, { title: "Cel" });
    await entryWith(s.t, "Grant", { mergedInto: target });

    expect(await find(s, "grant")).toStrictEqual([]);
  });

  it("gives the statuses turns: published, pending, archived", async () => {
    const s = await setup();
    for (const status of ["archived", "pending", "published"] as const) {
      for (const n of [1, 2]) {
        await entryWith(s.t, `Grant ${status} ${n}`, { status });
      }
    }
    await entryWith(s.t, "Grant published 3", { status: "published" });
    const statuses = async (limit: number) =>
      (await find(s, "grant", limit)).map((row) => row.status);

    expect(await statuses(20)).toStrictEqual([
      "published",
      "pending",
      "archived",
      "published",
      "pending",
      "archived",
      "published",
    ]);
    expect(await statuses(4)).toStrictEqual([
      "published",
      "pending",
      "archived",
      "published",
    ]);
  });

  it("is not crowded out by matching rejected and withdrawn entries", async () => {
    const s = await setup();
    for (let n = 0; n < 30; n++) {
      await entryWith(s.t, `Grant ${n}`, {
        status: n % 2 === 0 ? "rejected" : "withdrawn",
      });
    }
    await addEntry(s.t, { title: "Grant żywy" });

    expect(await titles(s, "grant", 1)).toStrictEqual(["Grant żywy"]);
  });

  it("reads no more than the clamped limit of entries per status", async () => {
    const size = 20;
    const perStatus = size + 5;
    // Three searches, one source per returned row, and the caller's profile.
    const s = await setup({ documentsRead: 3 * size + size + 1 });
    for (const status of ["published", "pending", "archived"] as const) {
      for (let n = 0; n < perStatus; n++) {
        await entryWith(s.t, `Grant ${status} ${n}`, { status });
      }
    }

    expect(await find(s, "grant", 1000)).toHaveLength(size);
  });

  it.each([
    [1000, 20],
    [Infinity, 20],
    [2.7, 2],
    [0, 1],
    [-5, 1],
    [NaN, 1],
  ])("turns the limit %d into at most %d rows", async (limit, size) => {
    const s = await setup();
    for (let n = 0; n < 25; n++) await addEntry(s.t, { title: `Grant ${n}` });

    expect(await find(s, "grant", limit)).toHaveLength(size);
  });

  it.each(["", "   ", "\n\t"])("returns nothing for %j", async (query) => {
    const s = await setup();
    await addEntry(s.t);

    expect(await find(s, query)).toStrictEqual([]);
  });

  it("finds a title with Łódź by a decomposed and by an unaccented query", async () => {
    const s = await setup();
    await addEntry(s.t, { title: "Targi Łódź" });

    for (const query of ["Łódź".normalize("NFD"), "lodz", "  ŁÓD  "]) {
      expect(await titles(s, query)).toStrictEqual(["Targi Łódź"]);
    }
  });

  // `search` shows published entries only, so both queries are asked about one.
  async function found(s: Setup, query: string) {
    const listed = await s.t.query(api.entries.queries.search, {
      query,
      limit: 20,
    });
    return {
      search: listed.map((entry) => entry.title),
      searchEntries: await titles(s, query),
    };
  }

  const SPELLINGS = ["Łodz", "lodz", "Łódź", "ŁÓDŹ", "Łódź".normalize("NFD")];

  it.each([
    ["built from the title", {}],
    ["with one folded copy", { searchText: "startup łódź lodz" }],
    ["with a repeated word", { searchText: "startup łódź startup lodz" }],
  ])("finds Łódź by any spelling in a row %s", async (_, stored) => {
    const s = await setup();
    await entryWith(s.t, "Startup Łódź", {
      status: "published",
      publishedAt: NOW,
      ...stored,
    });

    for (const query of SPELLINGS) {
      expect(await found(s, query), query).toStrictEqual({
        search: ["Startup Łódź"],
        searchEntries: ["Startup Łódź"],
      });
    }
  });

  it.each(["\u0301", " \u0301 \u0328 ", "\u0301\n\u0301"])(
    "takes %j, only marks and spaces, for no search",
    async (query) => {
      const s = await setup();
      await entryWith(s.t, "Grant", { status: "published", publishedAt: NOW });

      expect(await found(s, query)).toStrictEqual({
        search: [],
        searchEntries: [],
      });
    },
  );

  it("cuts the trimmed query to 200 code points", async () => {
    const s = await setup();
    await addEntry(s.t, { title: "grant" });
    const filler = (length: number) => `${"z".repeat(length - 1)} `;

    expect(
      await titles(s, `${" ".repeat(300)}${filler(199)}grant`),
    ).toStrictEqual(["grant"]);
    expect(await titles(s, `${filler(200)}grant`)).toStrictEqual([]);
    expect(await titles(s, `${"\u{1F600}".repeat(194)} grant`)).toStrictEqual([
      "grant",
    ]);
  });

  it("counts the 200 code points before folding makes the query longer", async () => {
    const s = await setup();
    await addEntry(s.t, { title: "grant" });

    expect(await titles(s, `${"ß".repeat(194)} grant`)).toStrictEqual([
      "grant",
    ]);
  });
});

describe("what the form gets from the model", () => {
  const AT = NOW - 1000;
  const reply = {
    ok: true as const,
    provider: "openai-compatible",
    model: "example-model",
    relevant: true,
    confidence: 0.9,
    processedAt: AT,
  };
  const suggestion = {
    fields: { title: "Nabór", start: { date: "2027-02-01" } },
    doubts: [
      { field: "start" as const, reason: "year_added" as const, quote: "1.02" },
    ],
  };
  const failed = {
    ok: false as const,
    provider: "none",
    model: "none",
    errorCode: "daily_limit",
    processedAt: AT,
  };

  async function shown(stored: Partial<Doc<"rawItems">>, { ai = true } = {}) {
    const s = await setup();
    const rawItemId = await addRawItem(s.t);
    await s.t.run((ctx) => ctx.db.patch(rawItemId, stored));
    if (!ai)
      await s.t.mutation(internal.switches.cli.set, {
        key: "ai",
        enabled: false,
      });
    const item = await s.moderator.query(getRawItem, { rawItemId });
    const rows = await rawPage(s, first(), item!.state);
    return { fill: item!.fill, row: rows.page[0]! };
  }

  it.each([
    ["off", "waiting with ai off", {}, false],
    ["waiting", "waiting with ai on", {}, true],
    ["running", "claimed", { extractionStartedAt: NOW }, true],
    ["running", "claimed, ai since off", { extractionStartedAt: NOW }, false],
    [
      "waiting",
      "claimed too long ago",
      { extractionStartedAt: NOW - CLAIM_TTL_MS },
      true,
    ],
    ["none", "manual, never read", { state: "manual" as const }, true],
    [
      "none",
      "read without a suggestion",
      { state: "manual" as const, extraction: reply },
      true,
    ],
    [
      "none",
      "erased while waiting",
      { contentHash: "erased", extractionStartedAt: NOW },
      true,
    ],
    [
      "none",
      "erased with a result left over",
      {
        state: "discarded" as const,
        contentHash: "erased",
        extraction: reply,
        suggestion,
      },
      true,
    ],
    [
      "none",
      "erased after a failure",
      {
        state: "discarded" as const,
        contentHash: "erased",
        extraction: failed,
      },
      true,
    ],
  ] as const)("says %s for an item %s", async (status, _name, stored, ai) => {
    const { fill, row } = await shown(stored, { ai });

    expect(fill).toStrictEqual({ status });
    expect(row.filled).toBe(false);
  });

  it.each(["manual", "processed", "discarded"] as const)(
    "gives the suggestion of a %s item, and only a mark in the queue",
    async (state) => {
      const { fill, row } = await shown(
        { state, extraction: reply, suggestion },
        { ai: false },
      );

      expect(fill).toStrictEqual({
        status: "filled",
        at: AT,
        ...suggestion,
        unsureRelevant: false,
        test: false,
      });
      expect(row.filled).toBe(true);
      expect(row).not.toHaveProperty("suggestion");
      expect(row).not.toHaveProperty("fill");
      expect(JSON.stringify(row)).not.toContain("2027-02-01");
    },
  );

  it("marks a reply that called the item irrelevant, and test data", async () => {
    const { fill, row } = await shown({
      state: "manual",
      extraction: { ...reply, provider: "mock", relevant: false },
      suggestion,
    });

    expect(fill).toMatchObject({ unsureRelevant: true, test: true });
    expect(row.filled).toBe(true);
  });

  it("gives the error code of a failed run and nothing else about it", async () => {
    const { fill, row } = await shown({ state: "manual", extraction: failed });

    expect(fill).toStrictEqual({ status: "failed", errorCode: "daily_limit" });
    expect(row.filled).toBe(false);
  });
});
