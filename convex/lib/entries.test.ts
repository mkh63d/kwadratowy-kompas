import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import schema from "../schema";
import { enqueueDiscord } from "./discordOutbox";
import {
  archiveEntry,
  insertEntry,
  mergeEntry,
  patchEntry,
  publishEntry,
  rejectEntry,
  setFeatured,
  uniqueSlug,
  withdrawEntry,
  type EntryPatch,
  type NewEntry,
} from "./entries";
import { NEWS_SORT_BASE, UNDATED_SORT_BASE } from "./entryDates";
import type { EntryStatus } from "./enums";
import type { AppErrorCode } from "./errors";
import { setSwitch } from "./switches";
import { isSiteOnly } from "./visibility";

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

function newTest() {
  return convexTest(schema, modules);
}

type T = ReturnType<typeof newTest>;

async function setup(): Promise<T> {
  const t = newTest();
  await t.mutation(internal.sources.seed.run, {});
  return t;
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

const BASE: NewEntry = {
  type: "dofinansowanie",
  title: "Grant dla startupów",
  summary: "Do 50 000 zł na MVP.",
  sourceKey: "manual",
};

function insert(t: T, entry: Partial<NewEntry> = {}) {
  return t.run(async (ctx) => {
    const id = await insertEntry(ctx, { ...BASE, ...entry });
    return (await ctx.db.get(id))!;
  });
}

function entryCount(t: T) {
  return t.run(async (ctx) => (await ctx.db.query("entries").collect()).length);
}

afterEach(() => {
  vi.useRealTimers();
});

describe("insertEntry", () => {
  it("applies the §10.1 defaults to a minimal entry", async () => {
    const t = await setup();
    const entry = await insert(t);
    expect(entry).toMatchObject({
      status: "pending",
      sponsored: false,
      discordPing: false,
      tags: [],
      attributionSourceKeys: [],
      noCrosspost: false,
    });
    for (const field of [
      "publishedAt",
      "archiveReason",
      "withdrawReason",
      "featuredUntil",
      "mergedInto",
    ]) {
      expect(entry).not.toHaveProperty(field);
    }
  });

  it("keeps caller-supplied optional fields and explicit defaults", async () => {
    const t = await setup();
    const entry = await insert(t, {
      tags: ["ai", "łódź"],
      discordPing: true,
      organizer: "UMŁ",
      url: "https://example.org",
      sourceRef: "ref-1",
      cost: "free",
    });
    expect(entry).toMatchObject({
      tags: ["ai", "łódź"],
      discordPing: true,
      organizer: "UMŁ",
      url: "https://example.org",
      sourceRef: "ref-1",
      cost: "free",
    });
  });

  it("builds searchText from lower-cased title, summary, organizer and tags", async () => {
    const t = await setup();
    const withOrganizer = await insert(t, {
      title: "Hackathon ŁÓDŹ",
      summary: "Dwa Dni KODU",
      organizer: "Fundacja X",
      tags: ["ai", "fintech"],
    });
    expect(withOrganizer.searchText).toBe(
      "hackathon łódź dwa dni kodu fundacja x ai fintech lodz",
    );
    const withoutOrganizer = await insert(t, {
      title: "Meetup",
      summary: "Wieczór",
    });
    expect(withoutOrganizer.searchText).toBe("meetup wieczór wieczor");
  });

  it("adds no folded copy to searchText when nothing folds", async () => {
    const t = await setup();
    const entry = await insert(t, {
      title: "Demo Day",
      summary: "Pitch 2027",
      tags: ["ai"],
    });
    expect(entry.searchText).toBe("demo day pitch 2027 ai");
  });

  it('lets "lodz" find "Łódź" and keeps an unaccented word once', async () => {
    const t = await setup();
    const entry = await insert(t, {
      title: "Startup Łódź",
      summary: "demo",
    });
    expect(entry.searchText).toBe("startup łódź demo lodz");
  });

  it("makes searchText match both the Polish and the folded spelling", async () => {
    const t = await setup();
    const entry = await insert(t, {
      title: "Zażółć gęślą jaźń w Łodzi",
      summary: "Straße Ørsted Æble Œuvre",
    });
    const words = entry.searchText.split(" ");
    for (const word of ["łodzi", "lodzi", "zażółć", "zazolc", "jaźń", "jazn"]) {
      expect(words).toContain(word);
    }
    for (const word of ["strasse", "orsted", "aeble", "oeuvre"]) {
      expect(words).toContain(word);
    }
  });

  it("stores tags trimmed, lower-cased, deduplicated and without empties", async () => {
    const t = await setup();
    const entry = await insert(t, {
      tags: ["AI", " ai ", "Łódź", "ŁÓDŹ", "", "   ", "FinTech", "fintech"],
    });
    expect(entry.tags).toEqual(["ai", "łódź", "fintech"]);
    expect(entry.searchText).toBe(
      "grant dla startupów do 50 000 zł na mvp. ai łódź fintech " +
        "startupow zl lodz",
    );
  });

  it("ignores lifecycle-owned fields passed on a wider object", async () => {
    const t = await setup();
    const otherId = await t.run((ctx) => insertEntry(ctx, BASE));
    const widened = {
      ...BASE,
      title: "Kopia",
      slug: "forced-slug",
      status: "published",
      publishedAt: 1,
      featuredUntil: 2,
      archiveReason: "manual",
      withdrawReason: "spam",
      mergedInto: otherId,
      attributionSourceKeys: ["startupywpolsce-wa"],
      noCrosspost: true,
      searchText: "forced",
      sortAt: 3,
      updatedAt: 4,
      unknownField: "x",
    };
    const entry = await t.run(async (ctx) => {
      const id = await insertEntry(ctx, widened);
      return (await ctx.db.get(id))!;
    });
    for (const field of [
      "publishedAt",
      "featuredUntil",
      "archiveReason",
      "withdrawReason",
      "mergedInto",
      "unknownField",
    ]) {
      expect(entry).not.toHaveProperty(field);
    }
    expect(entry).toMatchObject({
      slug: "kopia",
      status: "pending",
      attributionSourceKeys: [],
      noCrosspost: false,
      searchText: "kopia do 50 000 zł na mvp. zl",
    });
    expect(entry.sortAt).not.toBe(3);
    expect(entry.updatedAt).not.toBe(4);
  });

  it("passes every NewEntry field through", async () => {
    const t = await setup();
    const ids = await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", {});
      const programId = await ctx.db.insert("programs", {
        name: "Program",
        slug: "program",
        kind: "incubator",
      });
      const rawItemId = await ctx.db.insert("rawItems", {
        sourceKey: "manual",
        externalId: "x",
        text: "t",
        receivedAt: 0,
        contentHash: "0".repeat(64),
        state: "waiting_ai",
      });
      return { userId, programId, rawItemId };
    });
    const full: Required<NewEntry> = {
      type: "konkurs",
      title: "Konkurs",
      summary: "s",
      body: "b",
      organizer: "o",
      location: "Łódź",
      isOnline: true,
      url: "https://example.org",
      tags: ["a"],
      stages: ["mvp"],
      amountText: "10 000 zł",
      amountMaxPln: 10000,
      cost: "paid",
      startsAt: 10,
      endsAt: 20,
      deadline: 5,
      sponsored: false,
      sourceKey: "manual",
      sourceRef: "ref",
      rawItemId: ids.rawItemId,
      programId: ids.programId,
      discordChannelOverride: "123",
      discordPing: true,
      createdBy: ids.userId,
    };
    const entry = await insert(t, full);
    expect(entry).toMatchObject(full);
  });

  it("takes attributionSourceKeys and noCrosspost from startupywpolsce-wa", async () => {
    const t = await setup();
    const entry = await insert(t, {
      type: "news",
      sourceKey: "startupywpolsce-wa",
    });
    expect(entry.attributionSourceKeys).toEqual(["startupywpolsce-wa"]);
    expect(entry.noCrosspost).toBe(true);
  });

  it("reads the source's flags at insert time, not the seed's", async () => {
    const t = await setup();
    await t.run(async (ctx) => {
      const form = await ctx.db
        .query("sources")
        .withIndex("by_key", (q) => q.eq("key", "form"))
        .unique();
      await ctx.db.patch(form!._id, {
        noCrosspost: true,
        attribution: { name: "Formularz" },
      });
    });
    const entry = await insert(t, { sourceKey: "form" });
    expect(entry.attributionSourceKeys).toEqual(["form"]);
    expect(entry.noCrosspost).toBe(true);
  });

  it("takes attribution and noCrosspost from the source independently", async () => {
    const t = await setup();
    await t.run(async (ctx) => {
      await ctx.db.insert("sources", {
        key: "attributed-crossposting",
        name: "Attributed",
        kind: "scraper",
        noCrosspost: false,
        newsSiteOnly: false,
        attribution: { name: "Attributed" },
      });
      await ctx.db.insert("sources", {
        key: "unattributed-no-crosspost",
        name: "Unattributed",
        kind: "scraper",
        noCrosspost: true,
        newsSiteOnly: false,
      });
    });
    const attributed = await insert(t, {
      sourceKey: "attributed-crossposting",
    });
    expect(attributed.attributionSourceKeys).toEqual([
      "attributed-crossposting",
    ]);
    expect(attributed.noCrosspost).toBe(false);
    const unattributed = await insert(t, {
      sourceKey: "unattributed-no-crosspost",
    });
    expect(unattributed.attributionSourceKeys).toEqual([]);
    expect(unattributed.noCrosspost).toBe(true);
  });

  it("refuses an unknown sourceKey with invalid and writes nothing", async () => {
    const t = await setup();
    await expect(
      appErrorCode(insert(t, { sourceKey: "no-such-source" })),
    ).resolves.toBe("invalid");
    await expect(entryCount(t)).resolves.toBe(0);
  });

  describe("sortAt (D33)", () => {
    const NOW = Date.UTC(2027, 0, 15, 12);
    const STARTS = Date.UTC(2027, 2, 1);
    const DEADLINE = Date.UTC(2027, 1, 1);

    it("uses deadline when set", async () => {
      vi.useFakeTimers({ now: NOW });
      const t = await setup();
      const entry = await insert(t, { deadline: DEADLINE, startsAt: STARTS });
      expect(entry.sortAt).toBe(DEADLINE);
      expect(entry.updatedAt).toBe(NOW);
    });

    it("uses startsAt for an event, even with a deadline", async () => {
      vi.useFakeTimers({ now: NOW });
      const t = await setup();
      const entry = await insert(t, {
        type: "szkolenie",
        deadline: DEADLINE,
        startsAt: STARTS,
      });
      expect(entry.sortAt).toBe(STARTS);
    });

    it("stores the news key for news", async () => {
      vi.useFakeTimers({ now: NOW });
      const t = await setup();
      const entry = await insert(t, { type: "news", deadline: DEADLINE });
      expect(entry.sortAt).toBe(NEWS_SORT_BASE - NOW);
    });

    it("counts an undated entry from the insert-time Date.now()", async () => {
      vi.useFakeTimers({ now: NOW });
      const t = await setup();
      const entry = await insert(t);
      expect(entry.sortAt).toBe(UNDATED_SORT_BASE - NOW);
      expect(entry.updatedAt).toBe(NOW);
    });
  });

  describe("sponsoring", () => {
    it("refuses sponsored:true while sponsoring is off with switch_off and writes nothing", async () => {
      const t = await setup();
      await expect(appErrorCode(insert(t, { sponsored: true }))).resolves.toBe(
        "switch_off",
      );
      await expect(entryCount(t)).resolves.toBe(0);
    });

    it("accepts sponsored:true once sponsoring is on", async () => {
      const t = await setup();
      await t.run((ctx) =>
        setSwitch(ctx, { key: "sponsoring", enabled: true }),
      );
      const entry = await insert(t, { sponsored: true });
      expect(entry.sponsored).toBe(true);
    });

    it("accepts sponsored:false while sponsoring is off", async () => {
      const t = await setup();
      const entry = await insert(t, { sponsored: false });
      expect(entry.sponsored).toBe(false);
    });
  });

  it("gives colliding titles distinct slugs", async () => {
    const t = await setup();
    const first = await insert(t, { title: "Nabór: Łódź Startup 2027" });
    const second = await insert(t, { title: "Nabór: Łódź Startup 2027" });
    expect(first.slug).toBe("nabor-lodz-startup-2027");
    expect(second.slug).toBe("nabor-lodz-startup-2027-2");
  });
});

describe("uniqueSlug", () => {
  async function insertWithSlug(t: T, slug: string) {
    const id = await t.run((ctx) => insertEntry(ctx, BASE));
    await t.run((ctx) => ctx.db.patch(id, { slug }));
  }

  it("folds Polish diacritics and punctuation", async () => {
    const t = await setup();
    await expect(
      t.run((ctx) => uniqueSlug(ctx, "Nabór: Łódź Startup 2027")),
    ).resolves.toBe("nabor-lodz-startup-2027");
    await expect(
      t.run((ctx) => uniqueSlug(ctx, "  Zażółć gęślą jaźń — ĄĆĘŁŃÓŚŹŻ!  ")),
    ).resolves.toBe("zazolc-gesla-jazn-acelnoszz");
  });

  it("numbers collisions -2, -3, …", async () => {
    const t = await setup();
    const title = "Nabór: Łódź Startup 2027";
    await insertWithSlug(t, "nabor-lodz-startup-2027");
    await expect(t.run((ctx) => uniqueSlug(ctx, title))).resolves.toBe(
      "nabor-lodz-startup-2027-2",
    );
    await insertWithSlug(t, "nabor-lodz-startup-2027-2");
    await expect(t.run((ctx) => uniqueSlug(ctx, title))).resolves.toBe(
      "nabor-lodz-startup-2027-3",
    );
  });

  it("treats a slug held by an entry of any status as taken", async () => {
    const t = await setup();
    const id = await t.run((ctx) => insertEntry(ctx, BASE));
    await t.run((ctx) =>
      ctx.db.patch(id, { slug: "wycofany", status: "withdrawn" }),
    );
    await expect(t.run((ctx) => uniqueSlug(ctx, "Wycofany"))).resolves.toBe(
      "wycofany-2",
    );
  });

  it("keeps slugs within 60 chars, suffix included, without a trailing dash", async () => {
    const t = await setup();
    const title = `${"a".repeat(58)} bcd`;
    const base = await t.run((ctx) => uniqueSlug(ctx, title));
    expect(base).toBe("a".repeat(58) + "-b");
    expect(base).toHaveLength(60);
    await insertWithSlug(t, base);
    const second = await t.run((ctx) => uniqueSlug(ctx, title));
    expect(second).toBe("a".repeat(58) + "-2");
    expect(second.length).toBeLessThanOrEqual(60);

    const dashAtCut = `${"a".repeat(59)} b`;
    await expect(t.run((ctx) => uniqueSlug(ctx, dashAtCut))).resolves.toBe(
      "a".repeat(59),
    );
  });

  it("folds ß, æ, œ and ø like other diacritics", async () => {
    const t = await setup();
    await expect(
      t.run((ctx) => uniqueSlug(ctx, "Straße Ørsted Æble Œuvre ẞ")),
    ).resolves.toBe("strasse-orsted-aeble-oeuvre-ss");
  });

  it("switches to a random suffix after -21 is taken", async () => {
    const t = await setup();
    await insertWithSlug(t, "demo");
    for (let n = 2; n <= 21; n++) await insertWithSlug(t, `demo-${n}`);
    const slug = await t.run((ctx) => uniqueSlug(ctx, "Demo"));
    expect(slug).toMatch(/^demo-[a-z0-9]{6}$/);
  });

  it("returns -21 while it is still free", async () => {
    const t = await setup();
    await insertWithSlug(t, "demo");
    for (let n = 2; n <= 20; n++) await insertWithSlug(t, `demo-${n}`);
    await expect(t.run((ctx) => uniqueSlug(ctx, "Demo"))).resolves.toBe(
      "demo-21",
    );
  });

  it("keeps a random suffix within 60 chars", async () => {
    const t = await setup();
    const base = "a".repeat(60);
    await insertWithSlug(t, base);
    for (let n = 2; n <= 21; n++) {
      await insertWithSlug(t, `${"a".repeat(60 - String(n).length - 1)}-${n}`);
    }
    const slug = await t.run((ctx) => uniqueSlug(ctx, base));
    expect(slug).toMatch(/^a{53}-[a-z0-9]{6}$/);
  });

  it("does at most 22 slug reads, then refuses with conflict", async () => {
    let reads = 0;
    const everySlugTaken = {
      db: {
        query: () => ({
          withIndex: () => ({
            first: () => {
              reads++;
              return Promise.resolve({ _id: "taken" });
            },
          }),
        }),
      },
    };
    await expect(
      appErrorCode(uniqueSlug(everySlugTaken as never, "Demo")),
    ).resolves.toBe("conflict");
    expect(reads).toBe(22);
  });

  it("falls back to a non-empty slug for a title without letters or digits", async () => {
    const t = await setup();
    const slug = await t.run((ctx) => uniqueSlug(ctx, "!!! — ???"));
    expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it("only ever yields [a-z0-9-] slugs", async () => {
    const t = await setup();
    for (const title of ["Ü Straße ﬁ №1", "🚀 Launch", "C++ & C#", "a--b__c"]) {
      const slug = await t.run((ctx) => uniqueSlug(ctx, title));
      expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
  });
});

describe("lifecycle helpers", () => {
  const CHANNEL = "111111111111111111";
  const SWP = "startupywpolsce-wa";
  const NOW = Date.UTC(2027, 0, 15, 12);
  const LATER = NOW + 24 * 60 * 60 * 1000;
  const ALL: EntryStatus[] = [
    "pending",
    "published",
    "rejected",
    "archived",
    "withdrawn",
  ];
  const except = (...allowed: EntryStatus[]) =>
    ALL.filter((status) => !allowed.includes(status));

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
  });

  async function setupDiscord(): Promise<T> {
    const t = await setup();
    await flip(t, "discord", true);
    await t.run(async (ctx) => {
      for (const entryType of ["dofinansowanie", "news"] as const) {
        await ctx.db.insert("discordRoutes", {
          entryType,
          channelId: CHANNEL,
          channelName: "granty",
          channelKind: "announcement",
          pingPolicy: "never",
          crosspost: true,
        });
      }
    });
    return t;
  }

  function flip(t: T, key: "discord" | "sponsoring", enabled: boolean) {
    return t.run((ctx) => setSwitch(ctx, { key, enabled }));
  }

  function add(t: T, entry: Partial<NewEntry> = {}) {
    return t.run((ctx) => insertEntry(ctx, { ...BASE, ...entry }));
  }

  function moderator(t: T) {
    return t.run((ctx) => ctx.db.insert("users", {}));
  }

  function read(t: T, id: Id<"entries">) {
    return t.run(async (ctx) => (await ctx.db.get(id))!);
  }

  function force(t: T, id: Id<"entries">, fields: Partial<Doc<"entries">>) {
    return t.run((ctx) => ctx.db.patch(id, fields));
  }

  async function publish(t: T, id: Id<"entries">) {
    const by = await moderator(t);
    await t.run((ctx) => publishEntry(ctx, id, { by }));
  }

  async function patch(t: T, id: Id<"entries">, fields: EntryPatch) {
    const by = await moderator(t);
    await t.run((ctx) => patchEntry(ctx, id, fields, { by }));
  }

  async function reject(t: T, id: Id<"entries">) {
    const by = await moderator(t);
    await t.run((ctx) => rejectEntry(ctx, id, { by }));
  }

  async function merge(t: T, dupId: Id<"entries">, targetId: Id<"entries">) {
    const by = await moderator(t);
    await t.run((ctx) => mergeEntry(ctx, dupId, targetId, { by }));
  }

  function feature(t: T, id: Id<"entries">, until: number | null = LATER) {
    return t.run((ctx) => setFeatured(ctx, id, until));
  }

  function archive(t: T, id: Id<"entries">) {
    return t.run((ctx) => archiveEntry(ctx, id, "cancelled"));
  }

  function withdraw(t: T, id: Id<"entries">) {
    return t.run((ctx) => withdrawEntry(ctx, id, "legal"));
  }

  function outbox(t: T, entryId: Id<"entries">) {
    return t.run(async (ctx) =>
      (await ctx.db.query("discordOutbox").collect()).filter(
        (row) => row.entryId === entryId,
      ),
    );
  }

  function logRows(t: T) {
    return t.run((ctx) => ctx.db.query("moderationLog").collect());
  }

  // The log rows a call adds, without the system fields and the time.
  async function logged(t: T, call: () => Promise<unknown>) {
    const before = (await logRows(t)).length;
    await call();
    return (await logRows(t)).slice(before).map((stored) => {
      const row: Partial<Doc<"moderationLog">> = { ...stored };
      delete row._id;
      delete row._creationTime;
      delete row.at;
      return row;
    });
  }

  // Rows already delivered are left out, so this shows what is still open or was cancelled.
  async function rows(t: T, entryId: Id<"entries">) {
    return (await outbox(t, entryId))
      .filter((row) => row.status !== "sent")
      .map((row) => `${row.action}:${row.status}`);
  }

  function addPost(
    t: T,
    entryId: Id<"entries">,
    post: Partial<Doc<"discordPosts">> = {},
  ) {
    return t.run((ctx) =>
      ctx.db.insert("discordPosts", {
        entryId,
        kind: "main",
        channelId: CHANNEL,
        messageId: "900000000000000001",
        contentHash: "hash",
        pinned: false,
        ...post,
      }),
    );
  }

  async function deliverAll(t: T, entryId: Id<"entries">) {
    for (const row of await outbox(t, entryId)) {
      await t.run((ctx) => ctx.db.patch(row._id, { status: "sent" }));
    }
  }

  // A published entry whose message is already on Discord.
  async function posted(t: T, entry: Partial<NewEntry> = {}) {
    const id = await add(t, entry);
    await publish(t, id);
    await deliverAll(t, id);
    await addPost(t, id);
    return id;
  }

  async function inStatus(t: T, status: EntryStatus) {
    const id = await add(t);
    await force(t, id, { status });
    return id;
  }

  async function expectRefused(
    t: T,
    id: Id<"entries">,
    code: AppErrorCode,
    call: () => Promise<unknown>,
  ) {
    const before = await read(t, id);
    const rowsBefore = await outbox(t, id);
    const logBefore = await logRows(t);
    await expect(appErrorCode(call())).resolves.toBe(code);
    await expect(read(t, id)).resolves.toEqual(before);
    await expect(outbox(t, id)).resolves.toEqual(rowsBefore);
    await expect(logRows(t)).resolves.toEqual(logBefore);
  }

  describe("forbidden transitions", () => {
    const cases: [
      string,
      EntryStatus[],
      (t: T, id: Id<"entries">) => Promise<unknown>,
    ][] = [
      [
        "patchEntry",
        except("pending", "published", "archived"),
        (t, id) => patch(t, id, { title: "x" }),
      ],
      ["publishEntry", except("pending", "archived"), publish],
      ["rejectEntry", except("pending"), reject],
      ["setFeatured", except("published"), (t, id) => feature(t, id)],
      [
        "setFeatured(null)",
        except("published"),
        (t, id) => feature(t, id, null),
      ],
      ["archiveEntry", except("published"), archive],
      ["withdrawEntry", except("published", "archived"), withdraw],
    ];

    it.each(
      cases.flatMap(([name, statuses, call]) =>
        statuses.map((status) => [name, status, call] as const),
      ),
    )("%s refuses a %s entry with conflict", async (_name, status, call) => {
      const t = await setupDiscord();
      const id = await inStatus(t, status);
      await expectRefused(t, id, "conflict", () => call(t, id));
    });

    it("answers not_found for a deleted entry", async () => {
      const t = await setupDiscord();
      const id = await add(t);
      await t.run((ctx) => ctx.db.delete(id));
      await expect(appErrorCode(publish(t, id))).resolves.toBe("not_found");
    });
  });

  describe("publishEntry", () => {
    it("publishes a pending entry and enqueues only create", async () => {
      const t = await setupDiscord();
      const id = await add(t);
      await expect(rows(t, id)).resolves.toEqual([]);
      vi.setSystemTime(LATER);
      await publish(t, id);
      const entry = await read(t, id);
      expect(entry).toMatchObject({ status: "published", discordPing: false });
      expect(entry.publishedAt).toBeGreaterThanOrEqual(LATER);
      expect(entry.sortAt).toBe(UNDATED_SORT_BASE - entry.publishedAt!);
      expect(entry.updatedAt).toBe(entry.publishedAt);
      await expect(rows(t, id)).resolves.toEqual(["create:pending"]);
    });

    it("stores the discordPing choice", async () => {
      const t = await setupDiscord();
      const id = await add(t);
      const by = await moderator(t);
      await t.run((ctx) => publishEntry(ctx, id, { by, discordPing: true }));
      await expect(read(t, id)).resolves.toMatchObject({ discordPing: true });
    });

    it.each([
      ["deadline", { deadline: LATER, startsAt: LATER + 1 }, LATER],
      ["startsAt", { type: "event" as const, startsAt: LATER + 1 }, LATER + 1],
    ])("keeps sortAt on %s", async (_name, dates, sortAt) => {
      const t = await setupDiscord();
      const id = await add(t, dates);
      await publish(t, id);
      await expect(read(t, id)).resolves.toMatchObject({ sortAt });
    });

    it("restores an archived entry, keeping the first publishedAt", async () => {
      const t = await setupDiscord();
      const id = await posted(t);
      await archive(t, id);
      await deliverAll(t, id);
      const { publishedAt } = await read(t, id);
      vi.setSystemTime(LATER);
      await publish(t, id);
      const entry = await read(t, id);
      expect(entry).toMatchObject({
        status: "published",
        publishedAt,
        sortAt: UNDATED_SORT_BASE - publishedAt!,
      });
      expect(entry.updatedAt).toBeGreaterThanOrEqual(LATER);
      expect(entry).not.toHaveProperty("archiveReason");
      await expect(rows(t, id)).resolves.toEqual(["update:pending"]);
    });

    it("enqueues a fresh create after archive cancelled the unsent one", async () => {
      const t = await setupDiscord();
      const id = await add(t);
      await publish(t, id);
      await archive(t, id);
      await expect(rows(t, id)).resolves.toEqual(["create:skipped"]);
      await publish(t, id);
      await expect(rows(t, id)).resolves.toEqual([
        "create:skipped",
        "create:pending",
      ]);
    });

    it("enqueues a fresh create after the backlog skipped the first one", async () => {
      const t = await setupDiscord();
      await flip(t, "discord", false);
      const id = await add(t);
      await publish(t, id);
      await t.run((ctx) =>
        setSwitch(ctx, { key: "discord", enabled: true, backlog: "skip" }),
      );
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      await expect(rows(t, id)).resolves.toEqual(["create:skipped"]);
      await archive(t, id);
      await publish(t, id);
      await expect(rows(t, id)).resolves.toEqual([
        "create:skipped",
        "create:pending",
      ]);
    });

    it.each([
      ["pending", true],
      ["paused", false],
    ])(
      "cancels a %s archive row on restore and unpins",
      async (status, discordOn) => {
        const t = await setupDiscord();
        const id = await posted(t);
        await flip(t, "discord", discordOn);
        await archive(t, id);
        await expect(rows(t, id)).resolves.toEqual([`archive:${status}`]);
        await publish(t, id);
        await expect(rows(t, id)).resolves.toEqual([
          "archive:skipped",
          `update:${status}`,
          `unpin:${status}`,
        ]);
        const [, archiveRow] = await outbox(t, id);
        expect(archiveRow?.skipReason).toBe("cancelled_by_restore");
      },
    );

    it("keeps an open unpin row on restore", async () => {
      const t = await setupDiscord();
      const id = await posted(t);
      await feature(t, id);
      await feature(t, id, null);
      await deliverAll(t, id);
      await feature(t, id, null);
      await archive(t, id);
      await publish(t, id);
      await expect(rows(t, id)).resolves.toEqual([
        "unpin:pending",
        "archive:skipped",
        "update:pending",
      ]);
    });

    it("unpins a restored entry whose post is still pinned", async () => {
      const t = await setupDiscord();
      const id = await add(t);
      await publish(t, id);
      await deliverAll(t, id);
      await addPost(t, id, { pinned: true });
      await archive(t, id);
      await deliverAll(t, id);
      await publish(t, id);
      await expect(rows(t, id)).resolves.toEqual([
        "update:pending",
        "unpin:pending",
      ]);
    });
  });

  describe("rejectEntry", () => {
    it("rejects a pending entry and enqueues nothing", async () => {
      const t = await setupDiscord();
      const id = await add(t);
      await reject(t, id);
      await expect(read(t, id)).resolves.toMatchObject({ status: "rejected" });
      await expect(outbox(t, id)).resolves.toEqual([]);
    });
  });

  describe("setFeatured", () => {
    it("enqueues pin, then unpin for null", async () => {
      const t = await setupDiscord();
      const id = await posted(t);
      await feature(t, id);
      await expect(read(t, id)).resolves.toMatchObject({
        status: "published",
        featuredUntil: LATER,
      });
      await expect(rows(t, id)).resolves.toEqual(["pin:pending"]);
      await deliverAll(t, id);
      await feature(t, id, null);
      await expect(read(t, id)).resolves.not.toHaveProperty("featuredUntil");
      await expect(rows(t, id)).resolves.toEqual(["unpin:pending"]);
    });

    it.each([LATER, null])(
      "leaves an unsent create intact for %s",
      async (until) => {
        const t = await setupDiscord();
        const id = await add(t);
        await publish(t, id);
        await feature(t, id, until);
        await expect(rows(t, id)).resolves.toEqual(["create:pending"]);
      },
    );

    it.each([NOW, NOW - 1, Number.NaN])(
      "refuses %s as invalid",
      async (until) => {
        const t = await setupDiscord();
        const id = await posted(t);
        await expectRefused(t, id, "invalid", () => feature(t, id, until));
      },
    );
  });

  describe("archiveEntry and withdrawEntry", () => {
    it("archives with the reason, unfeatures and enqueues only archive", async () => {
      const t = await setupDiscord();
      const id = await posted(t);
      await force(t, id, { featuredUntil: LATER });
      await archive(t, id);
      const entry = await read(t, id);
      expect(entry).toMatchObject({
        status: "archived",
        archiveReason: "cancelled",
      });
      expect(entry).not.toHaveProperty("featuredUntil");
      await expect(rows(t, id)).resolves.toEqual(["archive:pending"]);
    });

    it.each(["published", "archived"] as const)(
      "withdraws a %s entry and enqueues only delete",
      async (status) => {
        const t = await setupDiscord();
        const id = await posted(t);
        await force(t, id, {
          status,
          featuredUntil: LATER,
          archiveReason: status === "archived" ? "manual" : undefined,
        });
        await withdraw(t, id);
        const entry = await read(t, id);
        expect(entry).toMatchObject({
          status: "withdrawn",
          withdrawReason: "legal",
        });
        expect(entry).not.toHaveProperty("featuredUntil");
        expect(entry).not.toHaveProperty("archiveReason");
        await expect(rows(t, id)).resolves.toEqual(["delete:pending"]);
      },
    );
  });

  describe("patchEntry", () => {
    it.each(["pending", "published", "archived"] as const)(
      "keeps a %s entry's status",
      async (status) => {
        const t = await setupDiscord();
        const id = await inStatus(t, status);
        await patch(t, id, { title: "Nowy tytuł" });
        await expect(read(t, id)).resolves.toMatchObject({
          status,
          title: "Nowy tytuł",
        });
      },
    );

    it.each(["pending", "archived"] as const)(
      "enqueues nothing for a %s entry",
      async (status) => {
        const t = await setupDiscord();
        const id = await posted(t);
        await force(t, id, { status });
        await patch(t, id, { title: "Nowy tytuł" });
        await expect(rows(t, id)).resolves.toEqual([]);
      },
    );

    const RENDERED: [keyof EntryPatch, EntryPatch][] = [
      ["type", { type: "news" }],
      ["title", { title: "Nowy" }],
      ["summary", { summary: "Nowe" }],
      ["body", { body: "Treść" }],
      ["organizer", { organizer: "UMŁ" }],
      ["location", { location: "Łódź" }],
      ["isOnline", { isOnline: true }],
      ["url", { url: "https://example.org" }],
      ["tags", { tags: ["ai"] }],
      ["stages", { stages: ["mvp"] }],
      ["amountText", { amountText: "10 000 zł" }],
      ["amountMaxPln", { amountMaxPln: 10000 }],
      ["cost", { cost: "free" }],
      ["startsAt", { startsAt: LATER }],
      ["endsAt", { endsAt: LATER }],
      ["deadline", { deadline: LATER }],
      ["sponsored", { sponsored: true }],
      ["attributionSourceKeys", { attributionSourceKeys: [SWP] }],
    ];

    it.each(RENDERED)(
      "enqueues only update when %s changes",
      async (_, fields) => {
        const t = await setupDiscord();
        await flip(t, "sponsoring", true);
        const id = await posted(t);
        await patch(t, id, fields);
        await expect(rows(t, id)).resolves.toEqual(["update:pending"]);
      },
    );

    it("enqueues update when programId changes", async () => {
      const t = await setupDiscord();
      const id = await posted(t);
      const programId = await t.run((ctx) =>
        ctx.db.insert("programs", {
          name: "Program",
          slug: "program",
          kind: "incubator",
        }),
      );
      await patch(t, id, { programId });
      await expect(rows(t, id)).resolves.toEqual(["update:pending"]);
    });

    it.each<[string, EntryPatch]>([
      ["nothing", {}],
      ["the same title", { title: BASE.title }],
      ["tags differing only by case", { tags: [" AI ", "ai"] }],
      ["discordPing", { discordPing: true }],
      ["discordChannelOverride", { discordChannelOverride: "222" }],
      ["noCrosspost", { noCrosspost: true }],
    ])("enqueues nothing for %s", async (_, fields) => {
      const t = await setupDiscord();
      const id = await posted(t, { tags: ["ai"] });
      await patch(t, id, fields);
      await expect(rows(t, id)).resolves.toEqual([]);
    });

    it.each([
      "status",
      "archiveReason",
      "withdrawReason",
      "mergedInto",
      "sortAt",
      "searchText",
      "publishedAt",
      "featuredUntil",
      "updatedAt",
      "sourceKey",
    ])("refuses the %s key, even as undefined", async (key) => {
      const t = await setupDiscord();
      const id = await posted(t);
      for (const value of ["published", undefined]) {
        const fields = { title: "Nowy", [key]: value } as EntryPatch;
        await expectRefused(t, id, "invalid", () => patch(t, id, fields));
      }
    });

    it("refuses a slug change after publication", async () => {
      const t = await setupDiscord();
      const id = await posted(t);
      await expectRefused(t, id, "invalid", () =>
        patch(t, id, { slug: "inny" }),
      );
      await patch(t, id, { slug: (await read(t, id)).slug });
    });

    it("changes the slug before publication, if well-formed and free", async () => {
      const t = await setupDiscord();
      const id = await add(t);
      await add(t, { title: "Zajęty" });
      for (const slug of ["", "Duże", "a b", "-a", "a".repeat(61)]) {
        await expectRefused(t, id, "invalid", () => patch(t, id, { slug }));
      }
      await expectRefused(t, id, "conflict", () =>
        patch(t, id, { slug: "zajety" }),
      );
      await patch(t, id, { slug: "wolny" });
      await expect(read(t, id)).resolves.toMatchObject({ slug: "wolny" });
    });

    it("refuses noCrosspost:false while a contributing source has it", async () => {
      const t = await setupDiscord();
      const own = await add(t, { sourceKey: SWP });
      await expectRefused(t, own, "invalid", () =>
        patch(t, own, { noCrosspost: false }),
      );
      const attributed = await add(t);
      await patch(t, attributed, { attributionSourceKeys: [SWP] });
      await expect(read(t, attributed)).resolves.toMatchObject({
        noCrosspost: true,
      });
      await expectRefused(t, attributed, "invalid", () =>
        patch(t, attributed, { noCrosspost: false }),
      );
    });

    it("refuses noCrosspost:false for an origin source that has no attribution", async () => {
      const t = await setupDiscord();
      await t.run((ctx) =>
        ctx.db.insert("sources", {
          key: "quiet",
          name: "quiet",
          kind: "scraper",
          noCrosspost: true,
          newsSiteOnly: false,
        }),
      );
      const id = await add(t, { sourceKey: "quiet" });
      await expect(read(t, id)).resolves.toMatchObject({
        attributionSourceKeys: [],
      });
      await expectRefused(t, id, "invalid", () =>
        patch(t, id, { noCrosspost: false }),
      );
    });

    it("lets a moderator toggle noCrosspost when no source forbids it", async () => {
      const t = await setupDiscord();
      const id = await add(t);
      for (const noCrosspost of [true, false]) {
        await patch(t, id, { noCrosspost });
        await expect(read(t, id)).resolves.toMatchObject({ noCrosspost });
      }
    });

    it("never shrinks attributionSourceKeys nor adds an unknown source", async () => {
      const t = await setupDiscord();
      const id = await add(t, { sourceKey: SWP });
      for (const keys of [[], ["form"], [SWP, "nope"]]) {
        await expectRefused(t, id, "invalid", () =>
          patch(t, id, { attributionSourceKeys: keys }),
        );
      }
      await patch(t, id, { attributionSourceKeys: ["form", SWP] });
      await expect(read(t, id)).resolves.toMatchObject({
        attributionSourceKeys: [SWP, "form"],
      });
    });

    it("refuses sponsored:true while sponsoring is off", async () => {
      const t = await setupDiscord();
      const id = await posted(t);
      await expectRefused(t, id, "switch_off", () =>
        patch(t, id, { sponsored: true }),
      );
    });

    it("clears an optional field and ignores undefined on a required one", async () => {
      const t = await setupDiscord();
      const id = await posted(t, { body: "Treść" });
      await patch(t, id, { body: undefined, title: undefined });
      const entry = await read(t, id);
      expect(entry).not.toHaveProperty("body");
      expect(entry.title).toBe(BASE.title);
      await expect(rows(t, id)).resolves.toEqual(["update:pending"]);
    });

    it("refreshes searchText, updatedAt and normalised tags", async () => {
      const t = await setupDiscord();
      const id = await add(t);
      vi.setSystemTime(LATER);
      await patch(t, id, { title: "Łódź", summary: "s", tags: [" AI "] });
      await expect(read(t, id)).resolves.toMatchObject({
        tags: ["ai"],
        searchText: "łódź s ai lodz",
        updatedAt: LATER,
      });
    });

    it("moves sortAt with deadline and startsAt", async () => {
      const t = await setupDiscord();
      const id = await add(t, { type: "event" });
      const { _creationTime } = await read(t, id);
      const sortAt = async (fields: EntryPatch) => {
        await patch(t, id, fields);
        return (await read(t, id)).sortAt;
      };
      await expect(sortAt({ startsAt: LATER })).resolves.toBe(LATER);
      await expect(sortAt({ deadline: LATER + 1 })).resolves.toBe(LATER);
      await expect(sortAt({ startsAt: undefined })).resolves.toBe(LATER + 1);
      vi.setSystemTime(LATER);
      await expect(sortAt({ deadline: undefined })).resolves.toBe(
        UNDATED_SORT_BASE - _creationTime,
      );
      vi.setSystemTime(LATER + 2);
      await publish(t, id);
      await expect(sortAt({ title: "x" })).resolves.toBe(
        UNDATED_SORT_BASE - (LATER + 2),
      );
    });

    it("recomputes sortAt when the type changes to and from news", async () => {
      const t = await setupDiscord();
      const id = await posted(t, { deadline: LATER });
      const { publishedAt } = await read(t, id);
      await patch(t, id, { type: "news" });
      await expect(read(t, id)).resolves.toMatchObject({
        sortAt: NEWS_SORT_BASE - publishedAt!,
      });
      await patch(t, id, { type: "konkurs" });
      await expect(read(t, id)).resolves.toMatchObject({ sortAt: LATER });
    });

    it("stores the news key when a news entry is published", async () => {
      const t = await setupDiscord();
      const id = await add(t, { type: "news" });
      vi.setSystemTime(LATER);
      await publish(t, id);
      const entry = await read(t, id);
      expect(entry.sortAt).toBe(NEWS_SORT_BASE - entry.publishedAt!);
    });

    it("turns a site-only news into a normal entry that still cannot be crossposted", async () => {
      const t = await setupDiscord();
      const id = await posted(t, { type: "news", sourceKey: SWP });
      const siteOnly = () =>
        t.run(async (ctx) => isSiteOnly(ctx, (await ctx.db.get(id))!));
      await expect(siteOnly()).resolves.toBe(true);
      await patch(t, id, { type: "dofinansowanie" });
      await expect(siteOnly()).resolves.toBe(false);
      await expect(read(t, id)).resolves.toMatchObject({
        attributionSourceKeys: [SWP],
        noCrosspost: true,
      });
      await expect(
        t.run((ctx) =>
          enqueueDiscord(ctx, { entryId: id, action: "crosspost" }),
        ),
      ).resolves.toEqual({ kind: "skipped", reason: "no_crosspost" });
    });
  });

  describe("mergeEntry", () => {
    function editSource(t: T, key: string, fields: Partial<Doc<"sources">>) {
      return t.run(async (ctx) => {
        const source = await ctx.db
          .query("sources")
          .withIndex("by_key", (q) => q.eq("key", key))
          .unique();
        await ctx.db.patch(source!._id, fields);
      });
    }

    it("rejects a pending dup and enqueues nothing", async () => {
      const t = await setupDiscord();
      const dup = await add(t);
      const target = await add(t);
      await merge(t, dup, target);
      await expect(read(t, dup)).resolves.toMatchObject({
        status: "rejected",
        mergedInto: target,
      });
      await expect(read(t, target)).resolves.toMatchObject({
        status: "pending",
      });
      await expect(outbox(t, dup)).resolves.toEqual([]);
      await expect(outbox(t, target)).resolves.toEqual([]);
    });

    it.each(["published", "archived"] as const)(
      "withdraws a posted %s dup as duplicate and deletes its post",
      async (status) => {
        const t = await setupDiscord();
        const dup = await posted(t);
        await force(t, dup, { status });
        const target = await add(t);
        await merge(t, dup, target);
        await expect(read(t, dup)).resolves.toMatchObject({
          status: "withdrawn",
          withdrawReason: "duplicate",
          mergedInto: target,
        });
        await expect(rows(t, dup)).resolves.toEqual(["delete:pending"]);
      },
    );

    it("cancels a published dup's unsent create", async () => {
      const t = await setupDiscord();
      const dup = await add(t);
      await publish(t, dup);
      await merge(t, dup, await add(t));
      await expect(rows(t, dup)).resolves.toEqual(["create:skipped"]);
    });

    it.each(["pending", "published", "archived"] as const)(
      "keeps a %s target's status and updates it only when published",
      async (status) => {
        const t = await setupDiscord();
        const target = await posted(t);
        await force(t, target, { status });
        await merge(t, await add(t), target);
        await expect(read(t, target)).resolves.toMatchObject({ status });
        await expect(rows(t, target)).resolves.toEqual(
          status === "published" ? ["update:pending"] : [],
        );
      },
    );

    it("makes a target of a SwP duplicate non-crosspostable", async () => {
      const t = await setupDiscord();
      const target = await posted(t);
      const dup = await add(t, { sourceKey: SWP });
      await merge(t, dup, target);
      await expect(read(t, target)).resolves.toMatchObject({
        attributionSourceKeys: [SWP],
        noCrosspost: true,
      });
      await expect(
        t.run((ctx) =>
          enqueueDiscord(ctx, { entryId: target, action: "crosspost" }),
        ),
      ).resolves.toEqual({ kind: "skipped", reason: "no_crosspost" });
    });

    it("keeps a news target site-only when SwP has no attribution", async () => {
      const t = await setupDiscord();
      await editSource(t, SWP, { attribution: undefined });
      const dup = await add(t, { type: "news", sourceKey: SWP });
      const target = await add(t, { type: "news" });
      await merge(t, dup, target);
      const merged = await read(t, target);
      expect(merged.attributionSourceKeys).toEqual([SWP]);
      await expect(t.run((ctx) => isSiteOnly(ctx, merged))).resolves.toBe(true);
    });

    it("remembers a dup source that only forbids crossposting", async () => {
      const t = await setupDiscord();
      await t.run((ctx) =>
        ctx.db.insert("sources", {
          key: "quiet",
          name: "quiet",
          kind: "scraper",
          noCrosspost: true,
          newsSiteOnly: false,
        }),
      );
      const dup = await add(t, { sourceKey: "quiet" });
      const target = await add(t);
      await merge(t, dup, target);
      await expect(read(t, target)).resolves.toMatchObject({
        attributionSourceKeys: ["quiet"],
        noCrosspost: true,
      });
      await expectRefused(t, target, "invalid", () =>
        patch(t, target, { noCrosspost: false }),
      );
    });

    it("adds a dup source that gained attribution after the insert", async () => {
      const t = await setupDiscord();
      const dup = await add(t, { sourceKey: "form" });
      await editSource(t, "form", { attribution: { name: "Formularz" } });
      const target = await add(t);
      await merge(t, dup, target);
      await expect(read(t, target)).resolves.toMatchObject({
        attributionSourceKeys: ["form"],
      });
    });

    it("unions the keys without repeats and keeps the target's noCrosspost", async () => {
      const t = await setupDiscord();
      const target = await add(t, { sourceKey: SWP });
      const dup = await add(t, { sourceKey: "form" });
      await force(t, dup, { attributionSourceKeys: [SWP, "manual"] });
      await merge(t, dup, target);
      await expect(read(t, target)).resolves.toMatchObject({
        attributionSourceKeys: [SWP, "manual"],
        noCrosspost: true,
      });
    });

    it("refuses to merge an entry into itself", async () => {
      const t = await setupDiscord();
      const id = await add(t);
      await expectRefused(t, id, "conflict", () => merge(t, id, id));
    });

    it.each(
      (["rejected", "withdrawn", "merged"] as const).flatMap((state) =>
        (["dup", "target"] as const).map((side) => [side, state] as const),
      ),
    )("refuses a %s that is %s", async (side, state) => {
      const t = await setupDiscord();
      const ids = { dup: await add(t), target: await add(t) };
      await force(
        t,
        ids[side],
        state === "merged" ? { mergedInto: await add(t) } : { status: state },
      );
      const other = side === "dup" ? ids.target : ids.dup;
      const before = await read(t, other);
      await expectRefused(t, ids[side], "conflict", () =>
        merge(t, ids.dup, ids.target),
      );
      await expect(read(t, other)).resolves.toEqual(before);
    });
  });

  describe("moderation log", () => {
    it("stamps a row with the time of the change", async () => {
      const t = await setupDiscord();
      const id = await add(t);
      vi.setSystemTime(LATER);
      await publish(t, id);
      const last = (await logRows(t)).at(-1)!;
      expect(last).toMatchObject({ action: "publish", entryId: id });
      expect(last.at).toBeGreaterThanOrEqual(LATER);
      expect(last.at).toBeLessThan(LATER + 1000);
    });

    it("logs create with createdBy and the raw item it used", async () => {
      const t = await setupDiscord();
      const createdBy = await moderator(t);
      const rawItemId = await t.run((ctx) =>
        ctx.db.insert("rawItems", {
          sourceKey: "manual",
          externalId: "x",
          text: "t",
          receivedAt: 0,
          contentHash: "0".repeat(64),
          state: "waiting_ai",
        }),
      );
      let id!: Id<"entries">;
      const rows = await logged(t, async () => {
        id = await add(t, { createdBy, rawItemId });
      });
      expect(rows).toEqual([
        { action: "create", by: createdBy, entryId: id, rawItemId },
      ]);
    });

    it("logs create without by for an automatic insert", async () => {
      const t = await setupDiscord();
      let id!: Id<"entries">;
      const rows = await logged(t, async () => {
        id = await add(t);
      });
      expect(rows).toEqual([{ action: "create", entryId: id }]);
    });

    it("logs publish, then archive with its reason, then restore", async () => {
      const t = await setupDiscord();
      const by = await moderator(t);
      const id = await add(t);
      const row = { by, entryId: id };
      await expect(
        logged(t, () => t.run((ctx) => publishEntry(ctx, id, { by }))),
      ).resolves.toEqual([{ ...row, action: "publish" }]);
      await expect(
        logged(t, () =>
          t.run((ctx) => archiveEntry(ctx, id, "cancelled", { by })),
        ),
      ).resolves.toEqual([{ ...row, action: "archive", reason: "cancelled" }]);
      await expect(
        logged(t, () => t.run((ctx) => publishEntry(ctx, id, { by }))),
      ).resolves.toEqual([{ ...row, action: "restore" }]);
    });

    it("logs reject and withdraw", async () => {
      const t = await setupDiscord();
      const by = await moderator(t);
      const pending = await add(t);
      await expect(
        logged(t, () => t.run((ctx) => rejectEntry(ctx, pending, { by }))),
      ).resolves.toEqual([{ action: "reject", by, entryId: pending }]);
      const published = await posted(t);
      await expect(
        logged(t, () =>
          t.run((ctx) => withdrawEntry(ctx, published, "spam", { by })),
        ),
      ).resolves.toEqual([
        {
          action: "withdraw",
          by,
          entryId: published,
          reason: "spam",
        },
      ]);
    });

    it("logs feature and unfeature, and nothing when the value stays", async () => {
      const t = await setupDiscord();
      const by = await moderator(t);
      const id = await posted(t);
      const set = (until: number | null) =>
        logged(t, () => t.run((ctx) => setFeatured(ctx, id, until, { by })));
      const row = { by, entryId: id };
      await expect(set(null)).resolves.toEqual([]);
      await expect(set(LATER)).resolves.toEqual([
        { ...row, action: "feature" },
      ]);
      await expect(set(LATER)).resolves.toEqual([]);
      await expect(set(LATER + 1)).resolves.toEqual([
        { ...row, action: "feature" },
      ]);
      await expect(set(null)).resolves.toEqual([
        { ...row, action: "unfeature" },
      ]);
    });

    it("leaves by out when a cron or the CLI calls", async () => {
      const t = await setupDiscord();
      const id = await posted(t);
      const rows = await logged(t, async () => {
        await feature(t, id);
        await feature(t, id, null);
        await archive(t, id);
        await withdraw(t, id);
      });
      expect(rows.map((row) => row.action)).toEqual([
        "feature",
        "unfeature",
        "archive",
        "withdraw",
      ]);
      for (const row of rows) expect(row).not.toHaveProperty("by");
    });

    it("names only the fields whose stored value changed, never their values", async () => {
      const t = await setupDiscord();
      const by = await moderator(t);
      const id = await add(t, { tags: ["ai"], body: "Treść" });
      const rows = await logged(t, () =>
        t.run((ctx) =>
          patchEntry(
            ctx,
            id,
            {
              title: "Tajny tytuł",
              summary: BASE.summary,
              tags: [" AI "],
              body: undefined,
              attributionSourceKeys: [SWP],
            },
            { by },
          ),
        ),
      );
      expect(rows).toEqual([
        {
          action: "edit",
          by,
          entryId: id,
          fields: ["title", "body", "attributionSourceKeys", "noCrosspost"],
        },
      ]);
      expect(JSON.stringify(rows)).not.toContain("Tajny");
    });

    it.each<[string, EntryPatch]>([
      ["an empty patch", {}],
      ["the same title", { title: BASE.title }],
      ["tags differing only by case", { tags: [" AI "] }],
      ["undefined on a required field", { title: undefined }],
      ["clearing an unset field", { body: undefined }],
    ])("writes no row for %s", async (_, fields) => {
      const t = await setupDiscord();
      const id = await add(t, { tags: ["ai"] });
      await expect(logged(t, () => patch(t, id, fields))).resolves.toEqual([]);
    });

    it.each(["pending", "published"] as const)(
      "logs a merge on both entries beside the %s duplicate's own row",
      async (status) => {
        const t = await setupDiscord();
        const by = await moderator(t);
        const dup = status === "published" ? await posted(t) : await add(t);
        const target = await add(t);
        const rows = await logged(t, () =>
          t.run((ctx) => mergeEntry(ctx, dup, target, { by })),
        );
        const row = { by };
        expect(rows).toEqual([
          status === "published"
            ? { ...row, action: "withdraw", entryId: dup, reason: "duplicate" }
            : { ...row, action: "reject", entryId: dup },
          { ...row, action: "merge", entryId: dup, relatedEntryId: target },
          { ...row, action: "merge", entryId: target, relatedEntryId: dup },
        ]);
      },
    );

    it("keeps no row when the transaction fails after the change", async () => {
      const t = await setupDiscord();
      const by = await moderator(t);
      const id = await add(t);
      const rows = await logged(t, () =>
        expect(
          t.mutation(async (ctx) => {
            await publishEntry(ctx, id, { by });
            throw new Error("later step failed");
          }),
        ).rejects.toThrow("later step failed"),
      );
      expect(rows).toEqual([]);
    });
  });
});
