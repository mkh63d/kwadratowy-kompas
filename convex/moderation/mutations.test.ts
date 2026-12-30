import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { startRun } from "../extraction/run";
import { insertEntry, type NewEntry, publishEntry } from "../lib/entries";
import type { EntryStatus, RawItemState } from "../lib/enums";
import type { AppErrorCode } from "../lib/errors";
import { CLAIM_TTL_MS, transitionRawItem } from "../lib/rawItems";
import { setSwitch, type SwitchKey } from "../lib/switches";
import { createUser } from "../lib/testing/fixtures";
import schema from "../schema";

vi.mock("../lib/rawItems", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/rawItems")>();
  return { ...actual, transitionRawItem: vi.fn(actual.transitionRawItem) };
});

vi.mock("../extraction/run", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../extraction/run")>();
  return { ...actual, startRun: vi.fn(actual.startRun) };
});

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

const {
  createEntry,
  updateEntry,
  publishEntry: publish,
  rejectEntry,
  archiveEntry,
  withdrawEntry,
  dismissRawItem,
  reopenRawItem,
  setFeatured,
  mergeEntries,
} = api.moderation.mutations;

const NOW = Date.UTC(2027, 0, 10, 12);
const DAY = 24 * 60 * 60 * 1000;
const RESTRICTED = "startupywpolsce-wa";
const OPEN = "example-scraper";

const FIELDS = {
  type: "dofinansowanie",
  title: "Grant dla startupów",
  summary: "Do 50 000 zł na MVP.",
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

// Far enough that the next transaction cannot share a millisecond with the previous one.
function tick() {
  vi.advanceTimersByTime(1000);
}

async function setup() {
  const t = convexTest(schema, modules);
  await t.mutation(internal.sources.seed.run, {});
  await t.run((ctx) =>
    ctx.db.insert("sources", {
      key: OPEN,
      name: "Example scraper",
      kind: "scraper",
      noCrosspost: false,
      newsSiteOnly: false,
    }),
  );
  const { asUser: moderator, userId } = await createUser(t, {
    role: "moderator",
  });
  return { t, moderator, userId };
}

type Setup = Awaited<ReturnType<typeof setup>>;
type T = Setup["t"];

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

function flip(t: T, key: SwitchKey, enabled: boolean) {
  return t.run((ctx) => setSwitch(ctx, { key, enabled }));
}

function entries(t: T) {
  return t.run((ctx) => ctx.db.query("entries").collect());
}

function getEntry(t: T, id: Id<"entries">) {
  return t.run(async (ctx) => (await ctx.db.get(id))!);
}

function getRawItem(t: T, id: Id<"rawItems">) {
  return t.run(async (ctx) => (await ctx.db.get(id))!);
}

async function logRows(t: T) {
  const rows = await t.run((ctx) => ctx.db.query("moderationLog").collect());
  return rows.map(({ action, by, rawItemId, fields }) => ({
    action,
    by,
    rawItemId,
    fields,
  }));
}

function addRawItem(
  t: T,
  {
    sourceKey = OPEN,
    state = "waiting_ai",
  }: { sourceKey?: string; state?: RawItemState } = {},
) {
  return t.run(async (ctx) => {
    const id = await transitionRawItem(ctx, null, "waiting_ai", {
      item: {
        sourceKey,
        externalId: "ext-1",
        text: "Nabór do programu grantowego",
        receivedAt: NOW,
        contentHash: "a".repeat(64),
      },
    });
    if (state === "manual") await transitionRawItem(ctx, id, "manual");
    if (state === "discarded") {
      await transitionRawItem(ctx, id, "manual");
      await transitionRawItem(ctx, id, "discarded", {
        discardReason: "dismissed",
      });
    }
    return id;
  });
}

function storedEntry(t: T, entry: Partial<NewEntry> = {}) {
  return t.run(async (ctx) => {
    const id = await insertEntry(ctx, {
      type: "dofinansowanie",
      title: "Grant",
      summary: "Opis",
      sourceKey: "manual",
      ...entry,
    });
    return (await ctx.db.get(id))!;
  });
}

async function createdEntry(
  { t, moderator }: Setup,
  fields: Record<string, unknown> = {},
  publish = false,
) {
  const { entryId } = await moderator.mutation(createEntry, {
    fields: { ...FIELDS, ...fields },
    publish,
  });
  tick();
  return getEntry(t, entryId);
}

describe("roles", () => {
  it.each(["moderator", "admin"] as const)(
    "lets a %s create and update",
    async (role) => {
      const { t } = await setup();
      const { asUser, userId } = await createUser(t, { role });
      const { entryId } = await asUser.mutation(createEntry, {
        fields: FIELDS,
        publish: false,
      });
      const { updatedAt } = await getEntry(t, entryId);
      tick();
      await asUser.mutation(updateEntry, {
        entryId,
        expectedUpdatedAt: updatedAt,
        patch: { title: "Nowy tytuł" },
      });

      expect(await getEntry(t, entryId)).toMatchObject({
        title: "Nowy tytuł",
        createdBy: userId,
      });
      expect((await logRows(t)).map((row) => row.by)).toStrictEqual([
        userId,
        userId,
      ]);
    },
  );

  it.each([
    ["signed out", "unauthenticated"],
    ["user", "forbidden"],
  ] as const)("refuses both for %s with %s", async (who, code) => {
    const { t } = await setup();
    const caller =
      who === "user" ? (await createUser(t, { role: "user" })).asUser : t;
    const stored = await storedEntry(t);
    tick();

    expect(
      await appErrorCode(
        caller.mutation(createEntry, { fields: FIELDS, publish: false }),
      ),
    ).toBe(code);
    expect(
      await appErrorCode(
        caller.mutation(updateEntry, {
          entryId: stored._id,
          expectedUpdatedAt: stored.updatedAt,
          patch: { title: "Inny" },
        }),
      ),
    ).toBe(code);
    expect(await entries(t)).toStrictEqual([stored]);
  });
});

describe("createEntry", () => {
  it("stores a pending entry from the manual source and returns its slug", async () => {
    const { t, moderator, userId } = await setup();
    const result = await moderator.mutation(createEntry, {
      fields: { ...FIELDS, tags: ["AI"], amountMaxPln: 50_000 },
      publish: false,
    });

    expect(result.slug).toBe("grant-dla-startupow");
    const entry = await getEntry(t, result.entryId);
    expect(entry).toMatchObject({
      ...FIELDS,
      slug: result.slug,
      status: "pending",
      sourceKey: "manual",
      tags: ["ai"],
      amountMaxPln: 50_000,
      createdBy: userId,
      noCrosspost: false,
    });
    expect(entry.sourceRef).toBeUndefined();
    expect(entry.rawItemId).toBeUndefined();
    expect(await logRows(t)).toEqual([{ action: "create", by: userId }]);
  });

  it("publishes in the same transaction", async () => {
    const { t, moderator, userId } = await setup();
    const { entryId } = await moderator.mutation(createEntry, {
      fields: FIELDS,
      publish: true,
    });

    expect(await getEntry(t, entryId)).toMatchObject({
      status: "published",
      publishedAt: expect.any(Number) as number,
    });
    expect(await logRows(t)).toEqual([
      { action: "create", by: userId },
      { action: "publish", by: userId },
    ]);
  });

  it.each([
    ["no title", { type: "news", summary: "s" }],
    ["a blank summary", { ...FIELDS, summary: " " }],
    ["a null optional field", { ...FIELDS, body: null }],
    ["a field of the server", { ...FIELDS, status: "published" }],
    ["another source", { ...FIELDS, sourceKey: OPEN }],
    ["not an object", "Grant"],
    [
      "sign-up ending after a start without an end",
      { ...FIELDS, type: "event", startsAt: NOW, deadline: NOW + 1 },
    ],
  ])("refuses %s with invalid", async (_, fields) => {
    const { t, moderator } = await setup();
    const call = moderator.mutation(createEntry, { fields, publish: false });

    expect(await appErrorCode(call)).toBe("invalid");
    expect(await entries(t)).toStrictEqual([]);
  });

  it("refuses sponsored while sponsoring is off and accepts it while on", async () => {
    const { t, moderator } = await setup();
    const args = { fields: { ...FIELDS, sponsored: true }, publish: true };

    expect(await appErrorCode(moderator.mutation(createEntry, args))).toBe(
      "switch_off",
    );
    expect(await entries(t)).toStrictEqual([]);

    await flip(t, "sponsoring", true);
    await moderator.mutation(createEntry, args);
    expect(await entries(t)).toMatchObject([{ sponsored: true }]);
  });

  it("stores noCrosspost: true for an open source", async () => {
    const { t, moderator, userId } = await setup();
    const { entryId } = await moderator.mutation(createEntry, {
      fields: { ...FIELDS, noCrosspost: true },
      publish: true,
    });

    expect(await getEntry(t, entryId)).toMatchObject({ noCrosspost: true });
    expect(await logRows(t)).toEqual([
      { action: "create", by: userId },
      { action: "edit", by: userId, fields: ["noCrosspost"] },
      { action: "publish", by: userId },
    ]);
  });

  it.each([false, true])(
    "keeps a restricted source locked when the form sends noCrosspost: %s",
    async (noCrosspost) => {
      const { t, moderator } = await setup();
      const rawItemId = await addRawItem(t, { sourceKey: RESTRICTED });
      const { entryId } = await moderator.mutation(createEntry, {
        fields: { ...FIELDS, noCrosspost },
        publish: false,
        rawItemId,
      });

      expect(await getEntry(t, entryId)).toMatchObject({
        noCrosspost: true,
        attributionSourceKeys: [RESTRICTED],
      });
      expect((await logRows(t)).map((row) => row.action)).toStrictEqual([
        "create",
      ]);
    },
  );

  it.each(["draft", "published"])(
    "refuses to publish an ended entry, but not to save it as a %s",
    async (kind) => {
      const { t, moderator } = await setup();
      const rawItemId = await addRawItem(t);
      const args = {
        fields: { ...FIELDS, deadline: NOW - 1 },
        publish: kind === "published",
        rawItemId,
      };

      if (kind === "draft") {
        await moderator.mutation(createEntry, args);
        expect(await entries(t)).toMatchObject([{ status: "pending" }]);
        return;
      }
      expect(await appErrorCode(moderator.mutation(createEntry, args))).toBe(
        "invalid",
      );
      expect(await entries(t)).toStrictEqual([]);
      expect(await logRows(t)).toEqual([]);
      expect(await getRawItem(t, rawItemId)).toMatchObject({
        state: "waiting_ai",
      });
    },
  );
});

describe("createEntry from a raw item", () => {
  it.each([
    ["waiting_ai", false],
    ["waiting_ai", true],
    ["manual", false],
    ["manual", true],
  ] as const)("uses a %s item while ai is %s", async (state, aiEnabled) => {
    const { t, moderator, userId } = await setup();
    await flip(t, "ai", aiEnabled);
    const rawItemId = await addRawItem(t, { state });

    const { entryId } = await moderator.mutation(createEntry, {
      fields: FIELDS,
      publish: false,
      rawItemId,
    });

    expect(await getEntry(t, entryId)).toMatchObject({
      sourceKey: OPEN,
      sourceRef: "ext-1",
      rawItemId,
    });
    expect(await getRawItem(t, rawItemId)).toMatchObject({
      state: "processed",
      entryId,
    });
    expect(await logRows(t)).toEqual([
      { action: "create", by: userId, rawItemId },
    ]);
  });

  it("works with the automatic steps switched off", async () => {
    const { t, moderator } = await setup();
    for (const key of [
      "ai",
      "scraping",
      `scraping.source:${OPEN}`,
      `ingest.source:${OPEN}`,
    ] as const) {
      await flip(t, key, false);
    }
    const rawItemId = await addRawItem(t);

    await moderator.mutation(createEntry, {
      fields: FIELDS,
      publish: true,
      rawItemId,
    });

    expect(await entries(t)).toMatchObject([{ status: "published" }]);
  });

  it.each(["processed", "discarded"])(
    "refuses a %s item with conflict",
    async (state) => {
      const { t, moderator } = await setup();
      const rawItemId = await addRawItem(t, {
        state: state === "discarded" ? "discarded" : "manual",
      });
      const args = { fields: FIELDS, publish: false, rawItemId };
      if (state === "processed") await moderator.mutation(createEntry, args);
      const before = await entries(t);

      expect(await appErrorCode(moderator.mutation(createEntry, args))).toBe(
        "conflict",
      );
      expect(await entries(t)).toStrictEqual(before);
      expect(await getRawItem(t, rawItemId)).toMatchObject({ state });
    },
  );

  it("refuses an erased item with conflict", async () => {
    const { t, moderator } = await setup();
    const rawItemId = await addRawItem(t);
    await t.mutation(internal.ingest.cli.eraseRawItem, {
      sourceKey: OPEN,
      externalId: "ext-1",
    });

    const call = moderator.mutation(createEntry, {
      fields: FIELDS,
      publish: false,
      rawItemId,
    });

    expect(await appErrorCode(call)).toBe("conflict");
    expect(await entries(t)).toStrictEqual([]);
  });

  it("answers not_found for a mistyped, foreign or deleted id", async () => {
    const { t, moderator } = await setup();
    const { _id: entryId } = await storedEntry(t);
    const deleted = await addRawItem(t);
    await t.run((ctx) => ctx.db.delete(deleted));

    for (const rawItemId of ["", "nonsense", entryId, deleted]) {
      const call = moderator.mutation(createEntry, {
        fields: FIELDS,
        publish: false,
        rawItemId,
      });
      expect(await appErrorCode(call)).toBe("not_found");
    }
    expect(await entries(t)).toHaveLength(1);
  });

  it("leaves nothing behind when the last step fails", async () => {
    const { t, moderator } = await setup();
    const rawItemId = await addRawItem(t);
    const actual =
      await vi.importActual<typeof import("../lib/rawItems")>(
        "../lib/rawItems",
      );
    vi.mocked(transitionRawItem)
      .mockImplementationOnce(actual.transitionRawItem)
      .mockRejectedValueOnce(new Error("boom"));

    await expect(
      moderator.mutation(createEntry, {
        fields: { ...FIELDS, noCrosspost: true },
        publish: true,
        rawItemId,
      }),
    ).rejects.toThrow("boom");

    expect(await entries(t)).toStrictEqual([]);
    expect(await logRows(t)).toEqual([]);
    expect(await getRawItem(t, rawItemId)).toMatchObject({
      state: "waiting_ai",
    });
  });

  it("goes from a waiting item to the public site with ai off", async () => {
    const { t, moderator } = await setup();
    await flip(t, "ai", false);
    const rawItemId = await addRawItem(t);

    const { slug } = await moderator.mutation(createEntry, {
      fields: FIELDS,
      publish: true,
      rawItemId,
    });

    const { page } = await t.query(api.entries.queries.list, {
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(page).toMatchObject([{ slug, ...FIELDS }]);
    expect(
      await t.query(api.entries.queries.getBySlug, { slug }),
    ).toMatchObject({ slug, ...FIELDS });
  });
});

describe("updateEntry", () => {
  function update(
    { moderator }: Setup,
    entry: { _id: Id<"entries">; updatedAt: number },
    patch: unknown,
  ) {
    return moderator.mutation(updateEntry, {
      entryId: entry._id,
      expectedUpdatedAt: entry.updatedAt,
      patch,
    });
  }

  it("changes only the sent fields and logs their names", async () => {
    const s = await setup();
    const entry = await createdEntry(s, { organizer: "Fundacja X" });

    expect(await update(s, entry, { title: "  Nowy tytuł " })).toBeNull();

    expect(await getEntry(s.t, entry._id)).toMatchObject({
      title: "Nowy tytuł",
      organizer: "Fundacja X",
    });
    expect((await getEntry(s.t, entry._id)).updatedAt).toBeGreaterThan(
      entry.updatedAt,
    );
    expect((await logRows(s.t)).at(-1)).toEqual({
      action: "edit",
      by: s.userId,
      fields: ["title"],
    });
  });

  it("clears optional fields sent as null", async () => {
    const s = await setup();
    const optional = {
      body: "Treść",
      organizer: "Fundacja X",
      location: "Łódź",
      isOnline: true,
      url: "https://example.org",
      stages: ["mvp"],
      amountText: "do 50 000 zł",
      amountMaxPln: 50_000,
      cost: "free",
      startsAt: NOW,
      endsAt: NOW + DAY,
      deadline: NOW + DAY,
    };
    const entry = await createdEntry(s, optional);

    await update(
      s,
      entry,
      Object.fromEntries(Object.keys(optional).map((field) => [field, null])),
    );

    const after = await getEntry(s.t, entry._id);
    for (const field of Object.keys(optional)) {
      expect(after).not.toHaveProperty(field);
    }
    expect(after).toMatchObject(FIELDS);
  });

  it.each(["type", "title", "summary", "tags", "sponsored", "noCrosspost"])(
    "refuses %s: null with invalid",
    async (field) => {
      const s = await setup();
      const entry = await createdEntry(s);

      expect(await appErrorCode(update(s, entry, { [field]: null }))).toBe(
        "invalid",
      );
      expect(await getEntry(s.t, entry._id)).toStrictEqual(entry);
    },
  );

  it.each([
    ["a field of the server", { status: "published" }],
    ["a field of the server set to null", { mergedInto: null }],
    ["the slug", { slug: "inny" }],
    ["a text instead of an object", "title"],
    ["a number instead of an object", 5],
    ["null instead of an object", null],
  ])("refuses %s with invalid", async (_, patch) => {
    const s = await setup();
    const entry = await createdEntry(s);

    expect(await appErrorCode(update(s, entry, patch))).toBe("invalid");
    expect(await getEntry(s.t, entry._id)).toStrictEqual(entry);
  });

  it("validates the whole entry, untouched fields included", async () => {
    const s = await setup();
    const entry = await storedEntry(s.t, { url: "http://example.org" });
    tick();

    expect(await appErrorCode(update(s, entry, { summary: "Nowy" }))).toBe(
      "invalid",
    );
    await update(s, entry, { summary: "Nowy", url: null });

    expect(await getEntry(s.t, entry._id)).toMatchObject({ summary: "Nowy" });
  });

  it("refuses a new type that the dates do not fit", async () => {
    const s = await setup();
    const entry = await createdEntry(s, {
      startsAt: NOW,
      deadline: NOW + DAY,
    });

    expect(await appErrorCode(update(s, entry, { type: "event" }))).toBe(
      "invalid",
    );
    await update(s, entry, { type: "event", endsAt: NOW + DAY });

    expect(await getEntry(s.t, entry._id)).toMatchObject({
      type: "event",
      sortAt: NOW,
    });
  });

  it("leaves an unchanged sponsored: true alone while sponsoring is off", async () => {
    const s = await setup();
    await flip(s.t, "sponsoring", true);
    const entry = await createdEntry(s, { sponsored: true });
    await flip(s.t, "sponsoring", false);

    await update(s, entry, { title: "Nowy tytuł" });
    const after = await getEntry(s.t, entry._id);
    expect(after).toMatchObject({ title: "Nowy tytuł", sponsored: true });

    tick();
    expect(await appErrorCode(update(s, after, { sponsored: true }))).toBe(
      "switch_off",
    );
    await update(s, after, { sponsored: false });
    expect(await getEntry(s.t, entry._id)).toMatchObject({ sponsored: false });
  });

  it("refuses to sponsor while sponsoring is off", async () => {
    const s = await setup();
    const entry = await createdEntry(s);

    expect(await appErrorCode(update(s, entry, { sponsored: true }))).toBe(
      "switch_off",
    );
    expect(await getEntry(s.t, entry._id)).toStrictEqual(entry);
  });

  it("sets and lifts noCrosspost on an open source", async () => {
    const s = await setup();
    const entry = await createdEntry(s);

    await update(s, entry, { noCrosspost: true });
    const locked = await getEntry(s.t, entry._id);
    expect(locked.noCrosspost).toBe(true);
    tick();
    await update(s, locked, { noCrosspost: false });

    expect((await getEntry(s.t, entry._id)).noCrosspost).toBe(false);
  });

  it("does not lift noCrosspost of a restricted source", async () => {
    const s = await setup();
    const entry = await storedEntry(s.t, { sourceKey: RESTRICTED });
    tick();

    expect(await appErrorCode(update(s, entry, { noCrosspost: false }))).toBe(
      "invalid",
    );
    expect(await getEntry(s.t, entry._id)).toStrictEqual(entry);
  });

  it("edits a published entry, also into an ended one", async () => {
    const s = await setup();
    const entry = await createdEntry(s, {}, true);

    await update(s, entry, { deadline: NOW - DAY });

    expect(await getEntry(s.t, entry._id)).toMatchObject({
      status: "published",
      deadline: NOW - DAY,
    });
  });

  it("gives the second of two edits from one starting point a conflict", async () => {
    const s = await setup();
    const entry = await createdEntry(s);

    await update(s, entry, { title: "Pierwszy" });
    tick();

    expect(await appErrorCode(update(s, entry, { title: "Drugi" }))).toBe(
      "conflict",
    );
    expect(await getEntry(s.t, entry._id)).toMatchObject({
      title: "Pierwszy",
    });
  });

  it("refuses an expectedUpdatedAt newer than the stored one", async () => {
    const s = await setup();
    const entry = await createdEntry(s);
    const newer = { _id: entry._id, updatedAt: entry.updatedAt + 1 };

    expect(await appErrorCode(update(s, newer, { title: "Inny" }))).toBe(
      "conflict",
    );
    expect(await getEntry(s.t, entry._id)).toStrictEqual(entry);
  });

  it("does not let a write within the same millisecond slip through", async () => {
    const s = await setup();
    const { _id } = await storedEntry(s.t);
    const sameMillisecond = NOW + 60_000;
    await s.t.run((ctx) => ctx.db.patch(_id, { updatedAt: sameMillisecond }));
    const entry = await getEntry(s.t, _id);
    vi.setSystemTime(sameMillisecond);

    expect(await appErrorCode(update(s, entry, { title: "Pierwszy" }))).toBe(
      "conflict",
    );
    expect(await getEntry(s.t, _id)).toStrictEqual(entry);

    tick();
    await update(s, entry, { title: "Pierwszy" });
    expect(await appErrorCode(update(s, entry, { title: "Drugi" }))).toBe(
      "conflict",
    );
    expect(await getEntry(s.t, _id)).toMatchObject({ title: "Pierwszy" });
  });

  it("writes nothing for an empty patch", async () => {
    const s = await setup();
    const entry = await createdEntry(s);

    expect(await update(s, entry, {})).toBeNull();

    expect(await getEntry(s.t, entry._id)).toStrictEqual(entry);
  });

  it.each(["rejected", "withdrawn"] as const)(
    "refuses a %s entry with conflict",
    async (status) => {
      const s = await setup();
      const { _id } = await storedEntry(s.t);
      await s.t.run((ctx) => ctx.db.patch(_id, { status }));
      const entry = await getEntry(s.t, _id);
      tick();

      expect(await appErrorCode(update(s, entry, { title: "Nowy" }))).toBe(
        "conflict",
      );
      expect(await getEntry(s.t, _id)).toStrictEqual(entry);
    },
  );

  it("edits an archived entry", async () => {
    const s = await setup();
    const { _id } = await storedEntry(s.t);
    await s.t.run(async (ctx) => {
      await publishEntry(ctx, _id, { by: s.userId });
      await ctx.db.patch(_id, { status: "archived" });
    });
    const entry = await getEntry(s.t, _id);
    tick();

    await update(s, entry, { title: "Nowy" });

    expect(await getEntry(s.t, _id)).toMatchObject({ title: "Nowy" });
  });

  it("answers not_found for a mistyped, foreign or deleted id", async () => {
    const s = await setup();
    const rawItemId = await addRawItem(s.t);
    const { _id: deleted } = await storedEntry(s.t);
    await s.t.run((ctx) => ctx.db.delete(deleted));

    for (const entryId of ["", "nonsense", rawItemId, deleted]) {
      const call = s.moderator.mutation(updateEntry, {
        entryId,
        expectedUpdatedAt: NOW,
        patch: { title: "Nowy" },
      });
      expect(await appErrorCode(call)).toBe("not_found");
    }
  });
});

type Caller = Setup["moderator"];

const ENTRY_ACTIONS = {
  publish: (caller: Caller, entryId: string) =>
    caller.mutation(publish, { entryId }),
  reject: (caller: Caller, entryId: string) =>
    caller.mutation(rejectEntry, { entryId }),
  archive: (caller: Caller, entryId: string) =>
    caller.mutation(archiveEntry, { entryId, reason: "manual" }),
  withdraw: (caller: Caller, entryId: string) =>
    caller.mutation(withdrawEntry, { entryId, reason: "error" }),
};

const RAW_ACTIONS = {
  dismiss: (caller: Caller, rawItemId: string) =>
    caller.mutation(dismissRawItem, { rawItemId }),
  reopen: (caller: Caller, rawItemId: string) =>
    caller.mutation(reopenRawItem, { rawItemId }),
};

type EntryAction = keyof typeof ENTRY_ACTIONS;
type RawAction = keyof typeof RAW_ACTIONS;

// Reached through the lifecycle mutations, so that each start is a state that really occurs.
async function entryIn(
  s: Setup,
  status: EntryStatus,
  fields: Record<string, unknown> = {},
) {
  const { _id } = await createdEntry(s, fields);
  const steps: Record<EntryStatus, EntryAction[]> = {
    pending: [],
    published: ["publish"],
    rejected: ["reject"],
    archived: ["publish", "archive"],
    withdrawn: ["publish", "withdraw"],
  };
  for (const step of steps[status]) {
    await ENTRY_ACTIONS[step](s.moderator, _id);
    tick();
  }
  return getEntry(s.t, _id);
}

async function rawItemIn(s: Setup, state: RawItemState) {
  if (state !== "processed") return addRawItem(s.t, { state });
  const rawItemId = await addRawItem(s.t);
  await s.moderator.mutation(createEntry, {
    fields: FIELDS,
    publish: false,
    rawItemId,
  });
  return rawItemId;
}

function fullLog(t: T) {
  return t.run((ctx) => ctx.db.query("moderationLog").collect());
}

async function addedRows(t: T, before: unknown[]) {
  const rows = await fullLog(t);
  expect(rows.slice(0, before.length)).toStrictEqual(before);
  const stamps = ["_id", "_creationTime", "at"];
  return rows
    .slice(before.length)
    .map((row) =>
      Object.fromEntries(
        Object.entries(row).filter(([key]) => !stamps.includes(key)),
      ),
    );
}

async function publicView(t: T, slug: string) {
  const { page } = await t.query(api.entries.queries.list, {
    paginationOpts: { numItems: 10, cursor: null },
  });
  return {
    listed: page.some((entry) => entry.slug === slug),
    bySlug: (await t.query(api.entries.queries.getBySlug, { slug })) !== null,
  };
}

describe("roles of the status and raw item actions", () => {
  const starts: Record<EntryAction, EntryStatus> = {
    publish: "pending",
    reject: "pending",
    archive: "published",
    withdraw: "published",
  };
  const rawStarts: Record<RawAction, RawItemState> = {
    dismiss: "manual",
    reopen: "discarded",
  };
  const actions = [...Object.keys(starts), ...Object.keys(rawStarts)] as (
    EntryAction | RawAction
  )[];

  async function prepared(action: EntryAction | RawAction) {
    const s = await setup();
    if (action === "dismiss" || action === "reopen") {
      const id = await rawItemIn(s, rawStarts[action]);
      return { s, id, run: RAW_ACTIONS[action] };
    }
    const { _id } = await entryIn(s, starts[action]);
    return { s, id: _id, run: ENTRY_ACTIONS[action] };
  }

  function stored(t: T) {
    return t.run(async (ctx) => ({
      entries: await ctx.db.query("entries").collect(),
      rawItems: await ctx.db.query("rawItems").collect(),
      log: await ctx.db.query("moderationLog").collect(),
    }));
  }

  describe.each(actions)("%s", (action) => {
    it.each(["moderator", "admin"] as const)(
      "is open to a %s, who is logged",
      async (role) => {
        const { s, id, run } = await prepared(action);
        const { asUser, userId } = await createUser(s.t, { role });
        const before = await fullLog(s.t);

        expect(await run(asUser, id)).toBeNull();

        expect(await addedRows(s.t, before)).toMatchObject([{ by: userId }]);
      },
    );

    it.each([
      ["signed out", "unauthenticated"],
      ["user", "forbidden"],
    ] as const)("refuses %s with %s", async (who, code) => {
      const { s, id, run } = await prepared(action);
      const caller =
        who === "user" ? (await createUser(s.t, { role: "user" })).asUser : s.t;
      const before = await stored(s.t);

      expect(await appErrorCode(run(caller, id))).toBe(code);
      expect(await stored(s.t)).toStrictEqual(before);
    });
  });
});

describe("status changes", () => {
  type Result = EntryStatus | "conflict";
  const TABLE: Record<EntryStatus, Record<EntryAction, Result>> = {
    pending: {
      publish: "published",
      reject: "rejected",
      archive: "conflict",
      withdraw: "conflict",
    },
    published: {
      publish: "conflict",
      reject: "conflict",
      archive: "archived",
      withdraw: "withdrawn",
    },
    archived: {
      publish: "published",
      reject: "conflict",
      archive: "conflict",
      withdraw: "withdrawn",
    },
    rejected: {
      publish: "conflict",
      reject: "conflict",
      archive: "conflict",
      withdraw: "conflict",
    },
    withdrawn: {
      publish: "conflict",
      reject: "conflict",
      archive: "conflict",
      withdraw: "conflict",
    },
  };
  const cases = Object.entries(TABLE).flatMap(([from, results]) =>
    Object.entries(results).map(
      ([action, result]) =>
        [from as EntryStatus, action as EntryAction, result] as const,
    ),
  );

  it.each(cases)("from %s, %s gives %s", async (from, action, result) => {
    const s = await setup();
    const entry = await entryIn(s, from);
    const before = await fullLog(s.t);
    const call = ENTRY_ACTIONS[action](s.moderator, entry._id);

    if (result === "conflict") {
      expect(await appErrorCode(call)).toBe("conflict");
      expect(await getEntry(s.t, entry._id)).toStrictEqual(entry);
      expect(await addedRows(s.t, before)).toStrictEqual([]);
      return;
    }
    await call;
    expect((await getEntry(s.t, entry._id)).status).toBe(result);
    const restored = from === "archived" && action === "publish";
    expect(await addedRows(s.t, before)).toStrictEqual([
      {
        action: restored ? "restore" : action,
        by: s.userId,
        entryId: entry._id,
        ...(action === "archive" ? { reason: "manual" } : {}),
        ...(action === "withdraw" ? { reason: "error" } : {}),
      },
    ]);
  });

  it.each(["pending", "archived"] as const)(
    "refuses to publish an ended %s entry and changes nothing",
    async (status) => {
      const s = await setup();
      const entry = await entryIn(s, status, { deadline: NOW + DAY });
      vi.setSystemTime(NOW + DAY + 1);
      const before = await fullLog(s.t);

      expect(
        await appErrorCode(ENTRY_ACTIONS.publish(s.moderator, entry._id)),
      ).toBe("invalid");
      expect(await getEntry(s.t, entry._id)).toStrictEqual(entry);
      expect(await addedRows(s.t, before)).toStrictEqual([]);
    },
  );

  it("refuses to publish an event without an end once its start is long past", async () => {
    const s = await setup();
    const entry = await entryIn(s, "pending", {
      type: "event",
      startsAt: NOW + DAY,
    });
    vi.setSystemTime(NOW + 2 * DAY);

    expect(
      await appErrorCode(ENTRY_ACTIONS.publish(s.moderator, entry._id)),
    ).toBe("invalid");
    expect(await getEntry(s.t, entry._id)).toStrictEqual(entry);
  });

  it("still publishes at the very moment of the deadline", async () => {
    const s = await setup();
    const entry = await entryIn(s, "pending", { deadline: NOW + DAY });
    vi.setSystemTime(NOW + DAY);

    await ENTRY_ACTIONS.publish(s.moderator, entry._id);

    expect((await getEntry(s.t, entry._id)).status).toBe("published");
  });

  it.each(["rejected", "withdrawn"] as const)(
    "answers conflict, not invalid, for an ended %s entry",
    async (status) => {
      const s = await setup();
      const entry = await entryIn(s, status, { deadline: NOW + DAY });
      vi.setSystemTime(NOW + 2 * DAY);

      expect(
        await appErrorCode(ENTRY_ACTIONS.publish(s.moderator, entry._id)),
      ).toBe("conflict");
    },
  );

  it("restores with the first publication date and without reason or feature", async () => {
    const s = await setup();
    const published = await entryIn(s, "published");
    await s.t.run((ctx) =>
      ctx.db.patch(published._id, { featuredUntil: NOW + DAY }),
    );
    await ENTRY_ACTIONS.archive(s.moderator, published._id);
    tick();

    await ENTRY_ACTIONS.publish(s.moderator, published._id);

    const restored = await getEntry(s.t, published._id);
    expect(restored).toMatchObject({
      status: "published",
      publishedAt: published.publishedAt,
    });
    expect(restored).not.toHaveProperty("archiveReason");
    expect(restored).not.toHaveProperty("featuredUntil");
  });

  it.each(["cancelled", "manual"] as const)(
    "archives as %s",
    async (reason) => {
      const s = await setup();
      const { _id } = await entryIn(s, "published");

      await s.moderator.mutation(archiveEntry, { entryId: _id, reason });

      expect(await getEntry(s.t, _id)).toMatchObject({ archiveReason: reason });
      expect((await fullLog(s.t)).at(-1)).toMatchObject({ reason });
    },
  );

  it.each(["error", "spam", "legal"] as const)(
    "withdraws as %s",
    async (reason) => {
      const s = await setup();
      const { _id } = await entryIn(s, "published");

      await s.moderator.mutation(withdrawEntry, { entryId: _id, reason });

      expect(await getEntry(s.t, _id)).toMatchObject({
        withdrawReason: reason,
      });
      expect((await fullLog(s.t)).at(-1)).toMatchObject({ reason });
    },
  );

  it.each([
    ["archive", "expired"],
    ["archive", "duplicate"],
    ["withdraw", "duplicate"],
    ["withdraw", "expired"],
  ])("does not let %s take the reason %s", async (action, reason) => {
    const s = await setup();
    const entry = await entryIn(s, "published");
    const before = await fullLog(s.t);
    const mutation = action === "archive" ? archiveEntry : withdrawEntry;

    await expect(
      s.moderator.mutation(mutation, {
        entryId: entry._id,
        reason: reason as "error" & "manual",
      }),
    ).rejects.toThrow(/Validator/);
    expect(await getEntry(s.t, entry._id)).toStrictEqual(entry);
    expect(await addedRows(s.t, before)).toStrictEqual([]);
  });

  it.each(["archive", "withdraw"] as const)(
    "does not let %s go without a reason",
    async (action) => {
      const s = await setup();
      const entry = await entryIn(s, "published");
      const before = await fullLog(s.t);
      const mutation = action === "archive" ? archiveEntry : withdrawEntry;
      const args = { entryId: entry._id } as unknown as {
        entryId: string;
        reason: "error" & "manual";
      };

      await expect(s.moderator.mutation(mutation, args)).rejects.toThrow(
        /Validator/,
      );
      expect(await getEntry(s.t, entry._id)).toStrictEqual(entry);
      expect(await addedRows(s.t, before)).toStrictEqual([]);
    },
  );

  it.each([
    ["withdraw", "published", { listed: false, bySlug: false }],
    ["withdraw", "archived", { listed: false, bySlug: false }],
    ["reject", "pending", { listed: false, bySlug: false }],
    ["archive", "published", { listed: false, bySlug: true }],
  ] as const)(
    "after %s of a %s entry shows a visitor %o",
    async (action, from, view) => {
      const s = await setup();
      const { _id, slug } = await entryIn(s, from);

      await ENTRY_ACTIONS[action](s.moderator, _id);

      expect(await publicView(s.t, slug)).toStrictEqual(view);
    },
  );

  it.each(Object.keys(ENTRY_ACTIONS) as EntryAction[])(
    "%s answers not_found for a mistyped, foreign or deleted id",
    async (action) => {
      const s = await setup();
      const rawItemId = await addRawItem(s.t);
      const { _id: deleted } = await storedEntry(s.t);
      await s.t.run((ctx) => ctx.db.delete(deleted));
      const before = await fullLog(s.t);

      for (const id of ["", "nonsense", rawItemId, deleted]) {
        const call = ENTRY_ACTIONS[action](s.moderator, id);
        expect(await appErrorCode(call)).toBe("not_found");
      }
      expect(await addedRows(s.t, before)).toStrictEqual([]);
    },
  );
});

describe("raw item actions", () => {
  type Result = RawItemState | "conflict";
  const TABLE: Record<RawItemState, Record<RawAction, Result>> = {
    waiting_ai: { dismiss: "discarded", reopen: "conflict" },
    manual: { dismiss: "discarded", reopen: "conflict" },
    processed: { dismiss: "conflict", reopen: "conflict" },
    discarded: { dismiss: "conflict", reopen: "manual" },
  };
  const cases = Object.entries(TABLE).flatMap(([from, results]) =>
    Object.entries(results).map(
      ([action, result]) =>
        [from as RawItemState, action as RawAction, result] as const,
    ),
  );

  it.each(cases)("from %s, %s gives %s", async (from, action, result) => {
    const s = await setup();
    const rawItemId = await rawItemIn(s, from);
    const item = await getRawItem(s.t, rawItemId);
    const before = await fullLog(s.t);
    const call = RAW_ACTIONS[action](s.moderator, rawItemId);

    if (result === "conflict") {
      expect(await appErrorCode(call)).toBe("conflict");
      expect(await getRawItem(s.t, rawItemId)).toStrictEqual(item);
      expect(await addedRows(s.t, before)).toStrictEqual([]);
      return;
    }
    await call;
    expect((await getRawItem(s.t, rawItemId)).state).toBe(result);
    expect(await addedRows(s.t, before)).toStrictEqual([
      { action, by: s.userId, rawItemId },
    ]);
  });

  it.each([false, true])(
    "dismisses a waiting item while ai is %s",
    async (aiEnabled) => {
      const s = await setup();
      await flip(s.t, "ai", aiEnabled);
      const rawItemId = await addRawItem(s.t);

      await RAW_ACTIONS.dismiss(s.moderator, rawItemId);

      expect(await getRawItem(s.t, rawItemId)).toMatchObject({
        state: "discarded",
        discardReason: "dismissed",
      });
    },
  );

  it("gives the same item back after dismiss and reopen, with both steps logged", async () => {
    const s = await setup();
    const rawItemId = await addRawItem(s.t, { state: "manual" });
    const item = await getRawItem(s.t, rawItemId);

    await RAW_ACTIONS.dismiss(s.moderator, rawItemId);
    tick();
    await RAW_ACTIONS.reopen(s.moderator, rawItemId);

    expect(await getRawItem(s.t, rawItemId)).toStrictEqual(item);
    expect((await fullLog(s.t)).map((row) => row.action)).toStrictEqual([
      "dismiss",
      "reopen",
    ]);
  });

  it.each(["waiting_ai", "processed"] as const)(
    "does not reopen or dismiss an item erased while %s",
    async (state) => {
      const s = await setup();
      const rawItemId = await rawItemIn(s, state);
      await s.t.mutation(internal.ingest.cli.eraseRawItem, {
        sourceKey: OPEN,
        externalId: "ext-1",
      });
      const item = await getRawItem(s.t, rawItemId);
      const before = await fullLog(s.t);

      for (const action of ["reopen", "dismiss"] as const) {
        const call = RAW_ACTIONS[action](s.moderator, rawItemId);
        expect(await appErrorCode(call)).toBe("conflict");
      }
      expect(await getRawItem(s.t, rawItemId)).toStrictEqual(item);
      expect(await addedRows(s.t, before)).toStrictEqual([]);
    },
  );

  it("leaves a waiting item alone when the second step fails", async () => {
    const s = await setup();
    const rawItemId = await addRawItem(s.t);
    const actual =
      await vi.importActual<typeof import("../lib/rawItems")>(
        "../lib/rawItems",
      );
    vi.mocked(transitionRawItem)
      .mockImplementationOnce(actual.transitionRawItem)
      .mockRejectedValueOnce(new Error("boom"));

    await expect(RAW_ACTIONS.dismiss(s.moderator, rawItemId)).rejects.toThrow(
      "boom",
    );

    expect((await getRawItem(s.t, rawItemId)).state).toBe("waiting_ai");
    expect(await fullLog(s.t)).toStrictEqual([]);
  });

  it.each(Object.keys(RAW_ACTIONS) as RawAction[])(
    "%s answers not_found for a mistyped, foreign or deleted id",
    async (action) => {
      const s = await setup();
      const { _id: entryId } = await storedEntry(s.t);
      const deleted = await addRawItem(s.t);
      await s.t.run((ctx) => ctx.db.delete(deleted));
      const before = await fullLog(s.t);

      for (const id of ["", "nonsense", entryId, deleted]) {
        const call = RAW_ACTIONS[action](s.moderator, id);
        expect(await appErrorCode(call)).toBe("not_found");
      }
      expect(await addedRows(s.t, before)).toStrictEqual([]);
    },
  );
});

describe("setFeatured", () => {
  function feature(caller: Caller, entryId: string, until: number | null) {
    return caller.mutation(setFeatured, { entryId, until });
  }

  it.each(["moderator", "admin"] as const)(
    "lets a %s feature and unfeature, and logs who did it",
    async (role) => {
      const s = await setup();
      const { _id } = await entryIn(s, "published");
      const { asUser, userId } = await createUser(s.t, { role });
      const before = await fullLog(s.t);

      expect(await feature(asUser, _id, NOW + DAY)).toBeNull();
      expect(await getEntry(s.t, _id)).toMatchObject({
        featuredUntil: NOW + DAY,
      });
      expect(await feature(asUser, _id, null)).toBeNull();
      expect(await getEntry(s.t, _id)).not.toHaveProperty("featuredUntil");

      expect(await addedRows(s.t, before)).toStrictEqual([
        { action: "feature", by: userId, entryId: _id },
        { action: "unfeature", by: userId, entryId: _id },
      ]);
    },
  );

  it.each([
    ["signed out", "unauthenticated"],
    ["user", "forbidden"],
  ] as const)("refuses %s with %s", async (who, code) => {
    const s = await setup();
    const entry = await entryIn(s, "published");
    const caller =
      who === "user" ? (await createUser(s.t, { role: "user" })).asUser : s.t;
    const before = await fullLog(s.t);

    expect(await appErrorCode(feature(caller, entry._id, NOW + DAY))).toBe(
      code,
    );
    expect(await getEntry(s.t, entry._id)).toStrictEqual(entry);
    expect(await addedRows(s.t, before)).toStrictEqual([]);
  });

  it.each([
    ["a past time", -DAY],
    ["this very moment", 0],
    ["NaN", NaN],
  ])("answers invalid for %s", async (_name, offset) => {
    const s = await setup();
    const entry = await entryIn(s, "published");
    const before = await fullLog(s.t);

    expect(
      await appErrorCode(feature(s.moderator, entry._id, Date.now() + offset)),
    ).toBe("invalid");
    expect(await getEntry(s.t, entry._id)).toStrictEqual(entry);
    expect(await addedRows(s.t, before)).toStrictEqual([]);
  });

  it.each([Infinity, 1e300, 8.64e15 + 1])(
    "answers invalid for %s, which is not a date, and writes nothing",
    async (until) => {
      const s = await setup();
      const entry = await entryIn(s, "published");
      const before = await fullLog(s.t);

      expect(await appErrorCode(feature(s.moderator, entry._id, until))).toBe(
        "invalid",
      );
      expect(await getEntry(s.t, entry._id)).toStrictEqual(entry);
      expect(await addedRows(s.t, before)).toStrictEqual([]);
    },
  );

  it("accepts the last moment that is a date", async () => {
    const s = await setup();
    const { _id } = await entryIn(s, "published");

    await feature(s.moderator, _id, 8.64e15);

    expect(await getEntry(s.t, _id)).toMatchObject({ featuredUntil: 8.64e15 });
  });

  it.each(["pending", "rejected", "archived", "withdrawn"] as const)(
    "answers conflict for a %s entry, to feature and to unfeature",
    async (status) => {
      const s = await setup();
      const entry = await entryIn(s, status);

      for (const until of [Date.now() + DAY, null, Infinity]) {
        expect(await appErrorCode(feature(s.moderator, entry._id, until))).toBe(
          "conflict",
        );
      }
      expect(await getEntry(s.t, entry._id)).toStrictEqual(entry);
    },
  );

  it("answers not_found for a mistyped, foreign or deleted id", async () => {
    const s = await setup();
    const rawItemId = await addRawItem(s.t);
    const { _id: deleted } = await storedEntry(s.t);
    await s.t.run((ctx) => ctx.db.delete(deleted));

    for (const id of ["", "nonsense", rawItemId, deleted]) {
      expect(await appErrorCode(feature(s.moderator, id, NOW + DAY))).toBe(
        "not_found",
      );
    }
  });

  it("features an entry that has ended but is not archived, without listing it", async () => {
    const s = await setup();
    const { _id, slug } = await entryIn(s, "published", {
      deadline: NOW + DAY,
    });
    vi.setSystemTime(NOW + 2 * DAY);

    await feature(s.moderator, _id, NOW + 3 * DAY);

    const { page } = await s.t.query(api.entries.queries.list, {
      featured: true,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(page.map((entry) => entry.slug)).not.toContain(slug);
    expect(await getEntry(s.t, _id)).toMatchObject({
      featuredUntil: NOW + 3 * DAY,
    });
  });

  it("requires `until`, so that leaving it out does not unfeature", async () => {
    const s = await setup();
    const { _id } = await entryIn(s, "published");
    await feature(s.moderator, _id, NOW + DAY);

    await expect(
      s.moderator.mutation(setFeatured, { entryId: _id } as never),
    ).rejects.toThrow(/Validator/);
    expect(await getEntry(s.t, _id)).toMatchObject({
      featuredUntil: NOW + DAY,
    });
  });
});

describe("mergeEntries", () => {
  const STATUSES = ["pending", "published", "archived"] as const;
  const PAIRS = STATUSES.flatMap((dup) =>
    STATUSES.map((target) => [dup, target] as const),
  );
  const SITE_ONLY = "example-site-only";
  const CLOSED = "example-closed";
  const EVENT = {
    type: "event",
    startsAt: NOW + 5 * DAY,
    endsAt: NOW + 6 * DAY,
  };

  function merge(caller: Caller, duplicateId: string, targetId: string) {
    return caller.mutation(mergeEntries, { duplicateId, targetId });
  }

  function snapshot(t: T) {
    return t.run(async (ctx) => ({
      entries: await ctx.db.query("entries").collect(),
      log: await ctx.db.query("moderationLog").collect(),
      outbox: await ctx.db.query("discordOutbox").collect(),
    }));
  }

  async function expectRefused(
    s: Setup,
    call: () => Promise<unknown>,
    code: AppErrorCode,
  ) {
    tick();
    const before = await snapshot(s.t);
    expect(await appErrorCode(call())).toBe(code);
    expect(await snapshot(s.t)).toStrictEqual(before);
  }

  async function publicView(t: T, slug: string) {
    const { page } = await t.query(api.entries.queries.list, {
      paginationOpts: { numItems: 50, cursor: null },
    });
    const found = await t.query(api.entries.queries.search, {
      query: "grant",
      limit: 20,
    });
    const soon = await t.query(api.entries.queries.upcoming, { limit: 20 });
    const has = (entries: { slug: string }[]) =>
      entries.some((entry) => entry.slug === slug);
    return {
      list: has(page),
      search: has(found),
      upcoming: has(soon),
      getBySlug:
        (await t.query(api.entries.queries.getBySlug, { slug })) !== null,
    };
  }

  const SHOWN = { list: true, search: true, upcoming: true, getBySlug: true };
  const GONE = {
    list: false,
    search: false,
    upcoming: false,
    getBySlug: false,
  };

  function addSources(t: T) {
    return t.run(async (ctx) => {
      await ctx.db.insert("sources", {
        key: SITE_ONLY,
        name: "Example site only",
        kind: "scraper",
        noCrosspost: false,
        newsSiteOnly: true,
      });
      await ctx.db.insert("sources", {
        key: CLOSED,
        name: "Example closed",
        kind: "scraper",
        noCrosspost: true,
        newsSiteOnly: false,
        attribution: { name: "Closed site", url: "https://example.org" },
      });
    });
  }

  async function publishedFrom(
    s: Setup,
    sourceKey: string,
    entry: Partial<NewEntry> = {},
  ) {
    const stored = await storedEntry(s.t, { ...entry, sourceKey });
    await s.moderator.mutation(publish, { entryId: stored._id });
    tick();
    return getEntry(s.t, stored._id);
  }

  it.each(["moderator", "admin"] as const)(
    "lets a %s merge, and logs both entries with who did it",
    async (role) => {
      const s = await setup();
      const dup = await entryIn(s, "published");
      const target = await entryIn(s, "published");
      const { asUser, userId } = await createUser(s.t, { role });
      const before = await fullLog(s.t);

      expect(await merge(asUser, dup._id, target._id)).toBeNull();

      expect(await addedRows(s.t, before)).toStrictEqual([
        {
          action: "withdraw",
          by: userId,
          entryId: dup._id,
          reason: "duplicate",
        },
        {
          action: "merge",
          by: userId,
          entryId: dup._id,
          relatedEntryId: target._id,
        },
        {
          action: "merge",
          by: userId,
          entryId: target._id,
          relatedEntryId: dup._id,
        },
      ]);
    },
  );

  it.each([
    ["signed out", "unauthenticated"],
    ["user", "forbidden"],
  ] as const)("refuses %s with %s", async (who, code) => {
    const s = await setup();
    const dup = await entryIn(s, "published");
    const target = await entryIn(s, "published");
    const caller =
      who === "user" ? (await createUser(s.t, { role: "user" })).asUser : s.t;

    await expectRefused(s, () => merge(caller, dup._id, target._id), code);
  });

  it.each(PAIRS)(
    "merges a %s duplicate into a %s target",
    async (dupStatus, targetStatus) => {
      const s = await setup();
      const dup = await entryIn(s, dupStatus, EVENT);
      const target = await entryIn(s, targetStatus, EVENT);

      await merge(s.moderator, dup._id, target._id);

      const merged = await getEntry(s.t, dup._id);
      expect(merged.mergedInto).toBe(target._id);
      expect(merged.status).toBe(
        dupStatus === "pending" ? "rejected" : "withdrawn",
      );
      expect((await getEntry(s.t, target._id)).status).toBe(targetStatus);
      await expect(publicView(s.t, dup.slug)).resolves.toStrictEqual(GONE);
      await expect(publicView(s.t, target.slug)).resolves.toStrictEqual({
        ...(targetStatus === "published" ? SHOWN : GONE),
        getBySlug: targetStatus !== "pending",
      });
    },
  );

  it("takes the event off the site until a pending target is published", async () => {
    const s = await setup();
    const dup = await entryIn(s, "published", EVENT);
    const target = await entryIn(s, "pending", EVENT);
    await expect(publicView(s.t, dup.slug)).resolves.toStrictEqual(SHOWN);

    await merge(s.moderator, dup._id, target._id);
    await expect(publicView(s.t, target.slug)).resolves.toStrictEqual(GONE);

    tick();
    await s.moderator.mutation(publish, { entryId: target._id });
    await expect(publicView(s.t, target.slug)).resolves.toStrictEqual(SHOWN);
  });

  it("shows the duplicate's attribution on the target and passes noCrosspost on", async () => {
    const s = await setup();
    await addSources(s.t);
    const dup = await publishedFrom(s, CLOSED);
    const target = await publishedFrom(s, OPEN);

    await merge(s.moderator, dup._id, target._id);

    const shown = await s.t.query(api.entries.queries.getBySlug, {
      slug: target.slug,
    });
    expect(shown!.attributions).toStrictEqual([
      { name: "Closed site", url: "https://example.org" },
    ]);
    expect(await getEntry(s.t, target._id)).toMatchObject({
      attributionSourceKeys: [CLOSED],
      noCrosspost: true,
    });
  });

  it("makes a news target site-only when the duplicate's source is", async () => {
    const s = await setup();
    await addSources(s.t);
    const dup = await publishedFrom(s, SITE_ONLY, { type: "news" });
    const target = await publishedFrom(s, OPEN, { type: "news" });

    await merge(s.moderator, dup._id, target._id);

    const get = (includeSiteOnly: boolean) =>
      s.t.query(api.entries.queries.getBySlug, {
        slug: target.slug,
        includeSiteOnly,
      });
    expect(await get(false)).toBeNull();
    expect(await get(true)).toMatchObject({ siteOnly: true });
  });

  it.each(["rejected", "withdrawn"] as const)(
    "answers conflict for a %s duplicate or target",
    async (status) => {
      const s = await setup();
      const terminal = await entryIn(s, status);
      const other = await entryIn(s, "published");

      await expectRefused(
        s,
        () => merge(s.moderator, terminal._id, other._id),
        "conflict",
      );
      await expectRefused(
        s,
        () => merge(s.moderator, other._id, terminal._id),
        "conflict",
      );
    },
  );

  it.each(STATUSES)(
    "answers conflict for a %s entry merged into itself",
    async (status) => {
      const s = await setup();
      const { _id } = await entryIn(s, status);

      await expectRefused(s, () => merge(s.moderator, _id, _id), "conflict");
    },
  );

  it("answers conflict for an already merged entry, on either side", async () => {
    const s = await setup();
    const dup = await entryIn(s, "published");
    const target = await entryIn(s, "published");
    const other = await entryIn(s, "published");
    await merge(s.moderator, dup._id, target._id);

    for (const [from, into] of [
      [dup, target],
      [dup, other],
      [other, dup],
      [target, dup],
    ] as const) {
      await expectRefused(
        s,
        () => merge(s.moderator, from._id, into._id),
        "conflict",
      );
    }
  });

  it("merges into an earlier target, and merges that target further", async () => {
    const s = await setup();
    const one = await entryIn(s, "published");
    const two = await entryIn(s, "published");
    const three = await entryIn(s, "published");
    const four = await entryIn(s, "published");

    await merge(s.moderator, one._id, two._id);
    tick();
    await merge(s.moderator, three._id, two._id);
    tick();
    await merge(s.moderator, two._id, four._id);

    expect((await getEntry(s.t, three._id)).mergedInto).toBe(two._id);
    expect((await getEntry(s.t, two._id)).mergedInto).toBe(four._id);
  });

  it("answers not_found for a mistyped, foreign or deleted id on either side", async () => {
    const s = await setup();
    const rawItemId = await addRawItem(s.t);
    const { _id: deleted } = await storedEntry(s.t);
    await s.t.run((ctx) => ctx.db.delete(deleted));
    const { _id } = await storedEntry(s.t);

    for (const id of ["", "nonsense", rawItemId, deleted]) {
      await expectRefused(s, () => merge(s.moderator, id, _id), "not_found");
      await expectRefused(s, () => merge(s.moderator, _id, id), "not_found");
    }
  });

  it("leaves nothing written when its last step fails", async () => {
    const s = await setup();
    const dup = await entryIn(s, "published");
    const target = await entryIn(s, "published");
    // Two main posts make the Discord update of the target, the last step, throw.
    await s.t.run(async (ctx) => {
      for (const messageId of ["1", "2"]) {
        await ctx.db.insert("discordPosts", {
          entryId: target._id,
          kind: "main",
          channelId: "1",
          messageId,
          contentHash: "a",
          pinned: false,
        });
      }
    });
    tick();
    const before = await snapshot(s.t);

    await expect(merge(s.moderator, dup._id, target._id)).rejects.toThrow(
      /unique/i,
    );
    expect(await snapshot(s.t)).toStrictEqual(before);
  });
});

describe("fillRawItem", () => {
  const { fillRawItem } = api.moderation.mutations;
  const { getRawItem: show } = api.moderation.queries;
  const DAILY_LIMIT = 200;

  beforeEach(() => {
    vi.stubEnv("AI_PROVIDER", "mock");
    vi.spyOn(console, "info").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  async function fillSetup() {
    const s = await setup();
    rateLimiterTest.register(s.t);
    return s;
  }

  const earlier = {
    extraction: {
      ok: true as const,
      provider: "example",
      model: "example",
      relevant: true,
      confidence: 0.9,
      processedAt: NOW - DAY,
    },
    suggestion: { fields: { title: "Wcześniejszy" }, doubts: [] },
  };
  const failure = {
    extraction: {
      ok: false as const,
      provider: "none",
      model: "none",
      errorCode: "lost",
      processedAt: NOW - DAY,
    },
  };
  const erased = { contentHash: "erased", text: "[usunięto]" };

  const STATES = {
    "waiting without a claim": {},
    "waiting with a live claim": {
      extractionStartedAt: NOW - CLAIM_TTL_MS + 1000,
    },
    "waiting with a claim that ran out": {
      extractionStartedAt: NOW - CLAIM_TTL_MS,
    },
    "manual without a result": { state: "manual" },
    "manual filled": { state: "manual", ...earlier },
    "manual failed": { state: "manual", ...failure },
    // A finished run leaves its claim time behind.
    "manual just read": {
      state: "manual",
      ...earlier,
      extractionStartedAt: NOW - 1000,
    },
    processed: { state: "processed", ...earlier },
    discarded: { state: "discarded", ...earlier },
    "erased and discarded": { state: "discarded", ...erased },
    "erased and processed": { state: "processed", ...erased },
    "erased and manual": { state: "manual", ...erased },
    "erased and waiting": erased,
  } satisfies Record<string, Partial<Doc<"rawItems">>>;
  type State = keyof typeof STATES;

  async function itemIn({ t }: Setup, state: State) {
    const id = await addRawItem(t);
    await t.run((ctx) => ctx.db.patch(id, STATES[state]));
    return id;
  }

  const jobNames = (t: T) =>
    t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").collect()).map(
        (job) => job.name,
      ),
    );

  const snapshot = async (t: T, id: Id<"rawItems">) => ({
    item: await getRawItem(t, id),
    jobs: await jobNames(t),
    log: await logRows(t),
  });

  async function refusal(promise: Promise<unknown>) {
    const error = await promise.then(
      () => {
        throw new Error("expected the call to be rejected");
      },
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ConvexError);
    return (error as ConvexError<{ code: AppErrorCode; message?: string }>)
      .data;
  }

  const STARTED = ["extraction/mutations:expire", "extraction/actions:extract"];
  const conflict = (message: string) => ({ code: "conflict", message });
  const processed = conflict("The raw item is already processed");
  const discarded = conflict("The raw item is already discarded");
  const wasErased = conflict("The raw item was erased");
  const busy = conflict("The raw item is being read");
  const off = { code: "switch_off", message: "ai" };

  // What the call answers with ai on, then with ai off; `null` is a started run.
  const EXPECTED: Record<State, [unknown, unknown]> = {
    "waiting without a claim": [null, off],
    "waiting with a live claim": [busy, busy],
    "waiting with a claim that ran out": [null, off],
    "manual without a result": [null, off],
    "manual filled": [null, off],
    "manual failed": [null, off],
    "manual just read": [null, off],
    processed: [processed, processed],
    discarded: [discarded, discarded],
    "erased and discarded": [wasErased, wasErased],
    "erased and processed": [wasErased, wasErased],
    "erased and manual": [wasErased, wasErased],
    "erased and waiting": [wasErased, wasErased],
  };
  const cases = (Object.keys(STATES) as State[]).flatMap((state) =>
    [true, false].map((ai) => [state, ai] as const),
  );

  it.each(cases)(
    "agrees with canFill for an item %s, ai on: %s",
    async (state, ai) => {
      const s = await fillSetup();
      const rawItemId = await itemIn(s, state);
      await flip(s.t, "ai", ai);
      const before = await snapshot(s.t, rawItemId);
      const expected = EXPECTED[state][ai ? 0 : 1];

      const shown = await s.moderator.query(show, { rawItemId });
      const call = s.moderator.mutation(fillRawItem, { rawItemId });

      expect(shown!.canFill).toBe(expected === null);
      if (expected !== null) {
        expect(await refusal(call)).toStrictEqual(expected);
        expect(await snapshot(s.t, rawItemId)).toStrictEqual(before);
        return;
      }
      expect(await call).toBeNull();
      const item = await getRawItem(s.t, rawItemId);
      expect(item.state).toBe("waiting_ai");
      expect(item.extractionStartedAt).toBeGreaterThanOrEqual(NOW);
      expect(item).not.toHaveProperty("extraction");
      expect(item).not.toHaveProperty("suggestion");
      expect(await jobNames(s.t)).toStrictEqual(STARTED);
      expect(await logRows(s.t)).toStrictEqual(before.log);
    },
  );

  it.each(["moderator", "admin"] as const)("is open to a %s", async (role) => {
    const s = await fillSetup();
    const rawItemId = await itemIn(s, "manual failed");
    const { asUser } = await createUser(s.t, { role });

    expect(await asUser.mutation(fillRawItem, { rawItemId })).toBeNull();
  });

  it.each([
    ["signed out", "unauthenticated"],
    ["user", "forbidden"],
  ] as const)("refuses %s with %s", async (who, code) => {
    const s = await fillSetup();
    const rawItemId = await itemIn(s, "manual filled");
    const caller =
      who === "user" ? (await createUser(s.t, { role: "user" })).asUser : s.t;
    const before = await snapshot(s.t, rawItemId);

    for (const id of [rawItemId, "nonsense"])
      expect(
        await appErrorCode(caller.mutation(fillRawItem, { rawItemId: id })),
      ).toBe(code);
    expect(await snapshot(s.t, rawItemId)).toStrictEqual(before);
  });

  it("answers not_found for a mistyped, foreign or deleted id", async () => {
    const s = await fillSetup();
    const { _id: entryId } = await storedEntry(s.t);
    const deleted = await addRawItem(s.t);
    await s.t.run((ctx) => ctx.db.delete(deleted));

    for (const rawItemId of ["", "nonsense", entryId, deleted])
      expect(
        await appErrorCode(s.moderator.mutation(fillRawItem, { rawItemId })),
      ).toBe("not_found");
    expect(await jobNames(s.t)).toStrictEqual([]);
  });

  it.each([
    ["twice by one moderator", false],
    ["by two moderators at once", true],
  ])("calls the model once when pressed %s", async (_name, two) => {
    const s = await fillSetup();
    const rawItemId = await itemIn(s, "manual filled");
    const other = two
      ? (await createUser(s.t, { role: "moderator" })).asUser
      : s.moderator;

    const results = await Promise.allSettled(
      [s.moderator, other].map((caller) =>
        caller.mutation(fillRawItem, { rawItemId }),
      ),
    );

    expect(results.map((result) => result.status).sort()).toStrictEqual([
      "fulfilled",
      "rejected",
    ]);
    expect(await jobNames(s.t)).toStrictEqual(STARTED);
  });

  it("takes a waiting item over from its scheduled start, and ends filled", async () => {
    const s = await fillSetup();
    const rawItemId = await addRawItem(s.t);

    await s.moderator.mutation(fillRawItem, { rawItemId });
    await s.t.mutation(internal.extraction.mutations.start, { rawItemId });
    expect(await jobNames(s.t)).toStrictEqual(STARTED);

    vi.advanceTimersByTime(1000);
    await s.t.finishInProgressScheduledFunctions();
    await s.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await s.moderator.query(show, { rawItemId })).toMatchObject({
      state: "manual",
      canFill: true,
      fill: { status: "filled", test: true },
    });
  });

  it("answers rate_limited once the daily limit is used up, and keeps the earlier result", async () => {
    const s = await fillSetup();
    const rawItemId = await itemIn(s, "manual filled");
    const waiting = await addRawItem(s.t);
    for (let n = 0; n < DAILY_LIMIT; n++)
      await s.moderator.mutation(fillRawItem, {
        rawItemId: await itemIn(s, "manual without a result"),
      });

    for (const id of [rawItemId, waiting]) {
      const before = await snapshot(s.t, id);
      expect(
        await appErrorCode(
          s.moderator.mutation(fillRawItem, { rawItemId: id }),
        ),
      ).toBe("rate_limited");
      expect(await snapshot(s.t, id)).toStrictEqual(before);
    }
  });

  it("rolls the move back when the run finds the item busy", async () => {
    const s = await fillSetup();
    const rawItemId = await itemIn(s, "manual filled");
    const before = await snapshot(s.t, rawItemId);
    vi.mocked(startRun).mockResolvedValueOnce("busy");

    expect(
      await refusal(s.moderator.mutation(fillRawItem, { rawItemId })),
    ).toStrictEqual(busy);
    expect(await snapshot(s.t, rawItemId)).toStrictEqual(before);
  });
});
