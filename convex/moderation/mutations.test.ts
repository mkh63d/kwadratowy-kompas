import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { insertEntry, type NewEntry, publishEntry } from "../lib/entries";
import type { RawItemState } from "../lib/enums";
import type { AppErrorCode } from "../lib/errors";
import { transitionRawItem } from "../lib/rawItems";
import { setSwitch, type SwitchKey } from "../lib/switches";
import { createUser } from "../lib/testing/fixtures";
import schema from "../schema";

vi.mock("../lib/rawItems", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/rawItems")>();
  return { ...actual, transitionRawItem: vi.fn(actual.transitionRawItem) };
});

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

const { createEntry, updateEntry } = api.moderation.mutations;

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
