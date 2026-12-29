import { convexTest } from "convex-test";
import type {
  FunctionArgs,
  FunctionReturnType,
  PaginationResult,
} from "convex/server";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
  archiveEntry,
  insertEntry,
  mergeEntry,
  type NewEntry,
  publishEntry,
  rejectEntry,
  setFeatured,
  withdrawEntry,
} from "../lib/entries";
import { UNDATED_SORT_BASE } from "../lib/entryDates";
import { publicEntryValidator, type PublicEntry } from "../lib/publicEntry";
import { setSwitch } from "../lib/switches";
import { createUser } from "../lib/testing/fixtures";
import schema from "../schema";
import { getBySlug, list, search, searchTerm, upcoming } from "./queries";

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

type Queries = typeof api.entries.queries;

// `Required` makes tsc fail here when an arg is added, removed or renamed.
const LIST_ARGS: Required<FunctionArgs<Queries["list"]>> = {
  type: "news",
  stage: "mvp",
  tag: "ai",
  from: 0,
  to: 1,
  featured: true,
  order: "desc",
  includeSiteOnly: true,
  excludeNews: true,
  sort: "published",
  paginationOpts: { numItems: 10, cursor: null },
};
const GET_ARGS: Required<FunctionArgs<Queries["getBySlug"]>> = {
  slug: "demo",
  includeSiteOnly: true,
};
const UPCOMING_ARGS: Required<FunctionArgs<Queries["upcoming"]>> = {
  type: "event",
  limit: 5,
  includeSiteOnly: true,
};
const SEARCH_ARGS: Required<FunctionArgs<Queries["search"]>> = {
  query: "grant",
  type: "konkurs",
  limit: 5,
  includeSiteOnly: true,
};

type ExportedValidator = { type: string; value?: unknown };
type ExportedFields = Record<
  string,
  { fieldType: ExportedValidator; optional: boolean }
>;

// exportArgs/exportReturns exist on registered functions but are not in their public types.
function exported(
  fn: unknown,
  which: "exportArgs" | "exportReturns",
): ExportedValidator {
  const read = Reflect.get(fn as object, which) as () => string;
  return JSON.parse(read()) as ExportedValidator;
}

function argsOf(fn: unknown): Record<string, "required" | "optional"> {
  const fields = exported(fn, "exportArgs").value as ExportedFields;
  return Object.fromEntries(
    Object.entries(fields).map(([name, field]) => [
      name,
      field.optional ? "optional" : "required",
    ]),
  );
}

const PUBLIC_ENTRY = (publicEntryValidator as unknown as { json: unknown })
  .json;

describe("entries.queries contract (§10.2)", () => {
  it("accepts every argument of each query", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.query(api.entries.queries.list, LIST_ARGS),
    ).resolves.toMatchObject({ page: [], isDone: true });
    await expect(
      t.query(api.entries.queries.getBySlug, GET_ARGS),
    ).resolves.toBeNull();
    await expect(
      t.query(api.entries.queries.upcoming, UPCOMING_ARGS),
    ).resolves.toStrictEqual([]);
    await expect(
      t.query(api.entries.queries.search, SEARCH_ARGS),
    ).resolves.toStrictEqual([]);
  });

  it("rejects a non-boolean includeSiteOnly", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.query(api.entries.queries.getBySlug, {
        slug: "demo",
        includeSiteOnly: "yes" as unknown as boolean,
      }),
    ).rejects.toThrow(/Expected `boolean`/);
  });

  it("declares the final args", () => {
    expect(argsOf(list)).toStrictEqual({
      type: "optional",
      stage: "optional",
      tag: "optional",
      from: "optional",
      to: "optional",
      featured: "optional",
      order: "optional",
      includeSiteOnly: "optional",
      excludeNews: "optional",
      sort: "optional",
      paginationOpts: "required",
    });
    expect(argsOf(getBySlug)).toStrictEqual({
      slug: "required",
      includeSiteOnly: "optional",
    });
    expect(argsOf(upcoming)).toStrictEqual({
      type: "optional",
      limit: "required",
      includeSiteOnly: "optional",
    });
    expect(argsOf(search)).toStrictEqual({
      query: "required",
      type: "optional",
      limit: "required",
      includeSiteOnly: "optional",
    });
  });

  it("accepts exactly the two sort keys", () => {
    expectTypeOf<
      NonNullable<FunctionArgs<Queries["list"]>["sort"]>
    >().toEqualTypeOf<"date" | "published">();
  });

  it("gives clients the final return types", () => {
    expectTypeOf<FunctionReturnType<Queries["list"]>>().toEqualTypeOf<
      PaginationResult<PublicEntry>
    >();
    expectTypeOf<
      FunctionReturnType<Queries["getBySlug"]>
    >().toEqualTypeOf<PublicEntry | null>();
    expectTypeOf<FunctionReturnType<Queries["upcoming"]>>().toEqualTypeOf<
      PublicEntry[]
    >();
    expectTypeOf<FunctionReturnType<Queries["search"]>>().toEqualTypeOf<
      PublicEntry[]
    >();
  });

  it("validates returns with publicEntryValidator", () => {
    const array = { type: "array", value: PUBLIC_ENTRY };
    expect(exported(upcoming, "exportReturns")).toStrictEqual(array);
    expect(exported(search, "exportReturns")).toStrictEqual(array);
    expect(exported(getBySlug, "exportReturns")).toStrictEqual({
      type: "union",
      value: [PUBLIC_ENTRY, { type: "null" }],
    });
    expect(exported(list, "exportReturns")).toMatchObject({
      type: "object",
      value: { page: { fieldType: array, optional: false } },
    });
  });
});

const NOW = Date.UTC(2027, 0, 15, 12);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

async function setup() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    const source = { kind: "scraper", noCrosspost: false } as const;
    await ctx.db.insert("sources", {
      ...source,
      key: "manual",
      name: "Manual",
      newsSiteOnly: false,
    });
    await ctx.db.insert("sources", {
      ...source,
      key: "example-news",
      name: "Internal news label",
      newsSiteOnly: true,
      attribution: { name: "Example News" },
    });
    await ctx.db.insert("sources", {
      ...source,
      key: "example-promo",
      name: "Internal promo label",
      newsSiteOnly: false,
      attribution: { name: "Example Hub", url: "https://example.org" },
      promoLine: "Join the example hub",
    });
  });
  const { userId: by } = await createUser(t, { role: "moderator" });
  return { t, by };
}

type App = Awaited<ReturnType<typeof setup>>;

// The title doubles as the slug.
function fields(title: string, more: Partial<NewEntry> = {}): NewEntry {
  return {
    type: "konkurs",
    title,
    summary: "Summary",
    sourceKey: "manual",
    ...more,
  };
}

function add(
  { t }: App,
  title: string,
  more?: Partial<NewEntry>,
): Promise<Id<"entries">> {
  return t.run((ctx) => insertEntry(ctx, fields(title, more)));
}

async function publish(
  app: App,
  title: string,
  more?: Partial<NewEntry>,
): Promise<Id<"entries">> {
  const id = await add(app, title, more);
  await act(app, (ctx) => publishEntry(ctx, id, { by: app.by }));
  return id;
}

function act({ t }: App, change: (ctx: MutationCtx) => Promise<void>) {
  return t.run(change);
}

// Straight inserts: hundreds of rows through the helpers would be slow.
async function bulk(
  { t }: App,
  count: number,
  prefix: string,
  row: {
    type: "konkurs" | "news";
    sortAt: number;
    deadline?: number;
    startsAt?: number;
    sponsored?: boolean;
    status?: "pending";
  },
) {
  await t.run(async (ctx) => {
    for (let i = 0; i < count; i++) {
      await ctx.db.insert("entries", {
        ...row,
        sortAt: row.sortAt + i,
        slug: `${prefix}-${i}`,
        title: prefix,
        summary: "Summary",
        status: row.status ?? "published",
        publishedAt: NOW,
        tags: [],
        sponsored: row.sponsored ?? false,
        sourceKey: "manual",
        attributionSourceKeys: [],
        noCrosspost: false,
        discordPing: false,
        searchText: prefix,
        updatedAt: NOW,
      });
    }
  });
}

type ListArgs = Omit<FunctionArgs<Queries["list"]>, "paginationOpts">;

function page(
  { t }: App,
  args: ListArgs = {},
  paginationOpts: FunctionArgs<Queries["list"]>["paginationOpts"] = {
    numItems: 50,
    cursor: null,
  },
) {
  return t.query(api.entries.queries.list, { ...args, paginationOpts });
}

async function slugs(app: App, args?: ListArgs) {
  return (await page(app, args)).page.map((entry) => entry.slug);
}

function bySlug({ t }: App, slug: string, includeSiteOnly?: boolean) {
  return t.query(api.entries.queries.getBySlug, { slug, includeSiteOnly });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("what list and getBySlug show", () => {
  it("orders by date, with undated entries last and the newest of them first", async () => {
    const app = await setup();
    await publish(app, "undated-old");
    await publish(app, "late", { deadline: NOW + 9 * DAY });
    vi.setSystemTime(NOW + HOUR);
    await publish(app, "undated-new");
    await publish(app, "soon", { deadline: NOW + 2 * DAY });

    const ascending = ["soon", "late", "undated-new", "undated-old"];
    await expect(slugs(app)).resolves.toStrictEqual(ascending);
    await expect(slugs(app, { order: "desc" })).resolves.toStrictEqual(
      ascending.toReversed(),
    );
  });

  it("returns only published entries, and getBySlug also the archived ones", async () => {
    const app = await setup();
    const { by } = app;
    const target = await publish(app, "live");
    await add(app, "pending");
    const rejected = await add(app, "rejected");
    await act(app, (ctx) => rejectEntry(ctx, rejected, { by }));
    const withdrawn = await publish(app, "withdrawn");
    await act(app, (ctx) => withdrawEntry(ctx, withdrawn, "error"));
    const merged = await publish(app, "merged");
    await act(app, (ctx) => mergeEntry(ctx, merged, target, { by }));
    const archived = await publish(app, "archived");
    await act(app, (ctx) => archiveEntry(ctx, archived, "cancelled"));

    await expect(slugs(app)).resolves.toStrictEqual(["live"]);
    for (const slug of [
      "pending",
      "rejected",
      "withdrawn",
      "merged",
      "no-such-entry",
    ]) {
      await expect(bySlug(app, slug)).resolves.toBeNull();
    }
    await expect(bySlug(app, "live")).resolves.toMatchObject({
      slug: "live",
      archived: false,
    });
    await expect(bySlug(app, "archived")).resolves.toMatchObject({
      archived: true,
      archiveReason: "cancelled",
    });
  });

  it("leaves ended entries off the list but still returns them by slug", async () => {
    const app = await setup();
    await publish(app, "closed-call", { deadline: NOW - HOUR });
    await publish(app, "past-event", {
      type: "event",
      startsAt: NOW - 2 * DAY,
      endsAt: NOW - DAY,
    });
    await publish(app, "under-way", {
      type: "event",
      startsAt: NOW - DAY,
      endsAt: NOW + DAY,
    });
    await publish(app, "signup-closed", {
      type: "szkolenie",
      deadline: NOW - DAY,
      startsAt: NOW + DAY,
    });
    await publish(app, "undated");

    const shown = ["under-way", "signup-closed", "undated"];
    await expect(slugs(app)).resolves.toStrictEqual(shown);
    for (const args of [{ sort: "published" }, {}] as const) {
      expect((await slugs(app, args)).toSorted()).toStrictEqual(
        shown.toSorted(),
      );
    }
    for (const slug of ["closed-call", "past-event"]) {
      await expect(bySlug(app, slug)).resolves.toMatchObject({ slug });
    }
  });

  it("shows a sponsored entry only while sponsoring is on", async () => {
    const app = await setup();
    const turn = (enabled: boolean) =>
      app.t.run(async (ctx) => {
        await setSwitch(ctx, { key: "sponsoring", enabled });
      });
    await turn(true);
    await publish(app, "paid", { sponsored: true });

    await expect(slugs(app)).resolves.toStrictEqual(["paid"]);
    await expect(bySlug(app, "paid")).resolves.toMatchObject({
      sponsored: true,
    });
    await turn(false);
    await expect(slugs(app)).resolves.toStrictEqual([]);
    await expect(bySlug(app, "paid")).resolves.toBeNull();
  });

  it("drops the promo line and keeps the attribution when the promo switch is off", async () => {
    const app = await setup();
    await publish(app, "promoted", { sourceKey: "example-promo" });
    const attributions = [{ name: "Example Hub", url: "https://example.org" }];
    const promos = [
      { sourceName: "Example Hub", line: "Join the example hub" },
    ];

    expect((await page(app)).page[0]).toMatchObject({ attributions, promos });
    await expect(bySlug(app, "promoted")).resolves.toMatchObject({ promos });

    await app.t.run(async (ctx) => {
      await setSwitch(ctx, {
        key: "promo.source:example-promo",
        enabled: false,
      });
    });
    const off = { attributions, promos: [] };
    expect((await page(app)).page[0]).toMatchObject(off);
    await expect(bySlug(app, "promoted")).resolves.toMatchObject(off);
  });

  it("returns site-only news only with includeSiteOnly", async () => {
    const app = await setup();
    await publish(app, "internal", {
      type: "news",
      sourceKey: "example-news",
    });
    const news = { type: "news", sort: "published" } as const;

    for (const includeSiteOnly of [undefined, false]) {
      await expect(
        slugs(app, { ...news, includeSiteOnly }),
      ).resolves.toStrictEqual([]);
      await expect(
        bySlug(app, "internal", includeSiteOnly),
      ).resolves.toBeNull();
    }
    await expect(
      slugs(app, { ...news, includeSiteOnly: true }),
    ).resolves.toStrictEqual(["internal"]);
    await expect(bySlug(app, "internal", true)).resolves.toMatchObject({
      siteOnly: true,
    });
  });

  it("returns exactly the PublicEntry keys", async () => {
    const app = await setup();
    const programId = await app.t.run((ctx) =>
      ctx.db.insert("programs", {
        name: "Example program",
        slug: "example-program",
        kind: "other",
      }),
    );
    const id = await publish(app, "full", {
      type: "event",
      body: "Body",
      organizer: "Organizer",
      location: "Location",
      isOnline: false,
      url: "https://example.org/full",
      tags: ["ai"],
      stages: ["mvp"],
      amountText: "100 PLN",
      amountMaxPln: 100,
      cost: "free",
      startsAt: NOW + DAY,
      endsAt: NOW + 2 * DAY,
      deadline: NOW + HOUR,
      programId,
      createdBy: app.by,
      sourceRef: "ref-1",
      discordChannelOverride: "1",
    });
    const all = Object.keys(publicEntryValidator.fields).toSorted();

    const listed = (await page(app)).page[0]!;
    expect(Object.keys(listed).toSorted()).toStrictEqual(
      all.filter((key) => key !== "archiveReason"),
    );
    await act(app, (ctx) => archiveEntry(ctx, id, "manual"));
    const archived = (await bySlug(app, "full"))!;
    expect(Object.keys(archived).toSorted()).toStrictEqual(all);
  });
});

describe("list filters", () => {
  it("filters by type, tag and stage", async () => {
    const app = await setup();
    await publish(app, "grant", { type: "dofinansowanie", tags: ["AI"] });
    await publish(app, "contest", { stages: ["idea", "mvp"] });

    await expect(slugs(app, { type: "dofinansowanie" })).resolves.toStrictEqual(
      ["grant"],
    );
    await expect(slugs(app, { tag: "ai" })).resolves.toStrictEqual(["grant"]);
    await expect(slugs(app, { stage: "mvp" })).resolves.toStrictEqual([
      "contest",
    ]);
    await expect(slugs(app, { stage: "scale" })).resolves.toStrictEqual([]);
  });

  it("leaves news out with excludeNews, on both sort keys", async () => {
    const app = await setup();
    await publish(app, "call");
    await publish(app, "story", { type: "news" });

    for (const sort of ["date", "published"] as const) {
      expect((await slugs(app, { sort })).toSorted()).toStrictEqual([
        "call",
        "story",
      ]);
      await expect(
        slugs(app, { sort, excludeNews: true }),
      ).resolves.toStrictEqual(["call"]);
      await expect(
        slugs(app, { sort, excludeNews: true, type: "news" }),
      ).resolves.toStrictEqual([]);
    }
  });

  it("applies from and to, inclusive, to the chosen sort key", async () => {
    const app = await setup();
    await publish(app, "first", { deadline: NOW + 30 * DAY });
    vi.setSystemTime(NOW + DAY);
    await publish(app, "second", { deadline: NOW + 20 * DAY });

    const byDate = { from: NOW + 20 * DAY, to: NOW + 20 * DAY };
    await expect(slugs(app, byDate)).resolves.toStrictEqual(["second"]);
    await expect(
      slugs(app, { ...byDate, excludeNews: true }),
    ).resolves.toStrictEqual(["second"]);
    await expect(
      slugs(app, { sort: "published", to: NOW + HOUR }),
    ).resolves.toStrictEqual(["first"]);
    await expect(
      slugs(app, { sort: "published", from: NOW + DAY }),
    ).resolves.toStrictEqual(["second"]);
  });

  it("lists news newest first with sort published", async () => {
    const app = await setup();
    await publish(app, "older", { type: "news" });
    vi.setSystemTime(NOW + HOUR);
    await publish(app, "newer", { type: "news" });

    await expect(
      slugs(app, { type: "news", sort: "published", order: "desc" }),
    ).resolves.toStrictEqual(["newer", "older"]);
  });

  it("returns the running featured entries, ordered by the end of featuring", async () => {
    const app = await setup();
    const feature = async (title: string, days: number, deadline: number) => {
      const id = await publish(app, title, { deadline });
      await act(app, (ctx) => setFeatured(ctx, id, NOW + days * DAY));
    };
    await feature("long", 5, NOW + 10 * DAY);
    await feature("short", 2, NOW + 20 * DAY);
    await feature("over", 1, NOW + 10 * DAY);
    await publish(app, "plain");
    vi.setSystemTime(NOW + DAY + HOUR);

    const featured = { featured: true } as const;
    await expect(slugs(app, featured)).resolves.toStrictEqual([
      "short",
      "long",
    ]);
    await expect(
      slugs(app, { ...featured, sort: "published", order: "desc" }),
    ).resolves.toStrictEqual(["long", "short"]);
    await expect(
      slugs(app, { ...featured, to: NOW + 10 * DAY }),
    ).resolves.toStrictEqual(["long"]);
    await expect(
      slugs(app, { ...featured, from: NOW + 11 * DAY }),
    ).resolves.toStrictEqual(["short"]);
  });
});

describe("list paging", () => {
  it("does not read news rows for an opportunity list", async () => {
    const app = await setup();
    await publish(app, "call");
    await bulk(app, 250, "story", {
      type: "news",
      sortAt: 2 * UNDATED_SORT_BASE - NOW,
    });

    for (const args of [
      { excludeNews: true },
      { type: "konkurs" },
      { excludeNews: true, to: Number.MAX_SAFE_INTEGER },
    ] as const) {
      const result = await page(app, { ...args, order: "desc" });
      expect(result.page.map((entry) => entry.slug)).toStrictEqual(["call"]);
      expect(result.isDone).toBe(true);
    }
  });

  it("does not read never-featured rows for the featured list", async () => {
    const app = await setup();
    await bulk(app, 250, "plain", { type: "konkurs", sortAt: NOW + DAY });
    const id = await publish(app, "starred");
    await act(app, (ctx) => setFeatured(ctx, id, NOW + DAY));

    const result = await page(app, { featured: true });
    expect(result.page.map((entry) => entry.slug)).toStrictEqual(["starred"]);
    expect(result.isDone).toBe(true);
  });

  it("returns an empty, unfinished page when everything read has ended", async () => {
    const app = await setup();
    await bulk(app, 30, "ended", {
      type: "konkurs",
      sortAt: NOW - 2 * DAY,
      deadline: NOW - DAY,
    });
    await publish(app, "live");

    const first = await page(app, {}, { numItems: 30, cursor: null });
    expect(first).toMatchObject({ page: [], isDone: false });
    const second = await page(
      app,
      {},
      { numItems: 30, cursor: first.continueCursor },
    );
    expect(second.page.map((entry) => entry.slug)).toStrictEqual(["live"]);
    expect(second.isDone).toBe(true);
  });

  it("stops at 200 rows whatever the client asks, and keeps the split fields", async () => {
    const app = await setup();
    await bulk(app, 250, "other", { type: "konkurs", sortAt: NOW + DAY });
    await publish(app, "grant", { type: "dofinansowanie" });
    const args = { type: "dofinansowanie" } as const;

    for (const maximumRowsRead of [undefined, 10_000]) {
      const first = await page(app, args, {
        numItems: 20,
        cursor: null,
        maximumRowsRead,
      });
      expect(first).toMatchObject({
        page: [],
        isDone: false,
        pageStatus: "SplitRequired",
      });
      expect(first.splitCursor).toBeTypeOf("string");
    }
    const first = await page(app, args);
    const second = await page(app, args, {
      numItems: 20,
      cursor: first.continueCursor,
      maximumRowsRead: 1,
    });
    expect(second.page.map((entry) => entry.slug)).toStrictEqual(["grant"]);
    expect(second.isDone).toBe(true);
  });

  it.each([
    [1000, 50],
    [50, 50],
    [0, 1],
    [-5, 1],
    [2.7, 2],
  ])("turns numItems %d into a page of %d", async (numItems, size) => {
    const app = await setup();
    await bulk(app, 60, "row", { type: "konkurs", sortAt: NOW + DAY });

    const result = await page(app, {}, { numItems, cursor: null });
    expect(result.page).toHaveLength(size);
    expect(result.isDone).toBe(false);
  });

  it("reads expired featured rows too, so the index range does not depend on the time", async () => {
    const app = await setup();
    for (const [title, days] of [
      ["over", 1],
      ["running", 5],
    ] as const) {
      const id = await publish(app, title);
      await act(app, (ctx) => setFeatured(ctx, id, NOW + days * DAY));
    }
    vi.setSystemTime(NOW + 2 * DAY);

    const first = await page(
      app,
      { featured: true },
      { numItems: 1, cursor: null },
    );
    expect(first).toMatchObject({ page: [], isDone: false });
  });

  it.each([{}, { featured: true }] as const)(
    "continues from a cursor after time has passed (%o)",
    async (args) => {
      const app = await setup();
      for (const [index, title] of ["a", "b", "c", "d"].entries()) {
        const id = await publish(app, title, {
          deadline: NOW + (index + 1) * DAY,
        });
        await act(app, (ctx) => setFeatured(ctx, id, NOW + (index + 1) * DAY));
      }

      const first = await page(app, args, { numItems: 2, cursor: null });
      vi.setSystemTime(NOW + 2 * DAY + HOUR);
      const second = await page(app, args, {
        numItems: 2,
        cursor: first.continueCursor,
      });
      expect(first.page.map((entry) => entry.slug)).toStrictEqual(["a", "b"]);
      expect(second.page.map((entry) => entry.slug)).toStrictEqual(["c", "d"]);
    },
  );
});

type UpcomingArgs = FunctionArgs<Queries["upcoming"]>;
type SearchArgs = FunctionArgs<Queries["search"]>;

async function coming({ t }: App, args: Partial<UpcomingArgs> = {}) {
  const found = await t.query(api.entries.queries.upcoming, {
    limit: 20,
    ...args,
  });
  return found.map((entry) => entry.slug);
}

async function hits({ t }: App, query: string, args: Partial<SearchArgs> = {}) {
  const found = await t.query(api.entries.queries.search, {
    query,
    limit: 20,
    ...args,
  });
  return found.map((entry) => entry.slug);
}

// Search results come in relevance order, so they are compared as sets.
async function hitSet(app: App, query: string, args?: Partial<SearchArgs>) {
  return (await hits(app, query, args)).toSorted();
}

const startingIn = (days: number): Partial<NewEntry> => ({
  type: "event",
  startsAt: NOW + days * DAY,
});

describe("what upcoming and search show", () => {
  it("never returns unpublished, archived or merged entries", async () => {
    const app = await setup();
    const { by } = app;
    const more = { ...startingIn(1), organizer: "Meetup" };
    const target = await publish(app, "live", more);
    await add(app, "pending", more);
    const rejected = await add(app, "rejected", more);
    await act(app, (ctx) => rejectEntry(ctx, rejected, { by }));
    const withdrawn = await publish(app, "withdrawn", more);
    await act(app, (ctx) => withdrawEntry(ctx, withdrawn, "error"));
    const merged = await publish(app, "merged", more);
    await act(app, (ctx) => mergeEntry(ctx, merged, target, { by }));
    const archived = await publish(app, "archived", more);
    await act(app, (ctx) => archiveEntry(ctx, archived, "cancelled"));
    // A merge takes the duplicate out of `published`; the field alone must hide it too.
    const marked = await publish(app, "marked", more);
    await app.t.run((ctx) => ctx.db.patch(marked, { mergedInto: target }));

    await expect(coming(app)).resolves.toStrictEqual(["live"]);
    await expect(hits(app, "meetup")).resolves.toStrictEqual(["live"]);
  });

  it("leaves ended entries out", async () => {
    const app = await setup();
    const more = { organizer: "Meetup" };
    await publish(app, "closed", {
      ...more,
      startsAt: NOW + DAY,
      deadline: NOW - HOUR,
    });
    await publish(app, "over", {
      ...more,
      type: "event",
      startsAt: NOW - 2 * DAY,
      endsAt: NOW - DAY,
    });
    await publish(app, "open", { ...more, startsAt: NOW + DAY });

    await expect(coming(app)).resolves.toStrictEqual(["open"]);
    await expect(hits(app, "meetup")).resolves.toStrictEqual(["open"]);
  });

  it("returns site-only news only with includeSiteOnly", async () => {
    const app = await setup();
    await publish(app, "internal", {
      type: "news",
      sourceKey: "example-news",
      organizer: "Meetup",
      startsAt: NOW + DAY,
    });

    for (const includeSiteOnly of [undefined, false]) {
      await expect(coming(app, { includeSiteOnly })).resolves.toStrictEqual([]);
      await expect(
        hits(app, "meetup", { includeSiteOnly }),
      ).resolves.toStrictEqual([]);
    }
    await expect(coming(app, { includeSiteOnly: true })).resolves.toStrictEqual(
      ["internal"],
    );
    await expect(
      hits(app, "meetup", { includeSiteOnly: true }),
    ).resolves.toStrictEqual(["internal"]);
  });

  it("shows a sponsored entry only while sponsoring is on", async () => {
    const app = await setup();
    const turn = (enabled: boolean) =>
      app.t.run(async (ctx) => {
        await setSwitch(ctx, { key: "sponsoring", enabled });
      });
    await turn(true);
    await publish(app, "paid", {
      ...startingIn(1),
      organizer: "Meetup",
      sponsored: true,
    });

    await expect(coming(app)).resolves.toStrictEqual(["paid"]);
    await expect(hits(app, "meetup")).resolves.toStrictEqual(["paid"]);
    await turn(false);
    await expect(coming(app)).resolves.toStrictEqual([]);
    await expect(hits(app, "meetup")).resolves.toStrictEqual([]);
  });

  it("returns whole PublicEntry objects, with the promo switch applied", async () => {
    const app = await setup();
    await publish(app, "promoted", {
      ...startingIn(1),
      organizer: "Meetup",
      sourceKey: "example-promo",
    });
    const read = async () => [
      ...(await app.t.query(api.entries.queries.upcoming, { limit: 1 })),
      ...(await app.t.query(api.entries.queries.search, {
        query: "meetup",
        limit: 1,
      })),
    ];
    const full = await bySlug(app, "promoted");

    await expect(read()).resolves.toStrictEqual([full, full]);
    await app.t.run(async (ctx) => {
      await setSwitch(ctx, {
        key: "promo.source:example-promo",
        enabled: false,
      });
    });
    const off = await read();
    expect(off.map((entry) => entry.promos)).toStrictEqual([[], []]);
  });
});

describe("upcoming", () => {
  it("returns the soonest first, without entries that have started or have no start", async () => {
    const app = await setup();
    await publish(app, "later", startingIn(9));
    await publish(app, "soon", startingIn(2));
    await publish(app, "now", { type: "hackathon", startsAt: NOW + HOUR });
    await publish(app, "under-way", {
      type: "event",
      startsAt: NOW + HOUR - 1,
      endsAt: NOW + DAY,
    });
    await publish(app, "no-start", { type: "event", deadline: NOW + DAY });

    vi.setSystemTime(NOW + HOUR);
    await expect(coming(app)).resolves.toStrictEqual(["now", "soon", "later"]);
  });

  it("takes every type that has a start, and narrows by type before the limit", async () => {
    const app = await setup();
    await publish(app, "call-opens", { startsAt: NOW + DAY });
    await publish(app, "meetup", startingIn(2));
    await publish(app, "course", {
      type: "szkolenie",
      startsAt: NOW + 3 * DAY,
    });

    await expect(coming(app)).resolves.toStrictEqual([
      "call-opens",
      "meetup",
      "course",
    ]);
    await expect(
      coming(app, { type: "szkolenie", limit: 1 }),
    ).resolves.toStrictEqual(["course"]);
  });

  it("reads on past hidden rows until the limit is reached", async () => {
    const app = await setup();
    await bulk(app, 30, "paid", {
      type: "konkurs",
      sortAt: NOW + DAY,
      startsAt: NOW + HOUR,
      sponsored: true,
    });
    await publish(app, "first", startingIn(1));
    await publish(app, "second", startingIn(2));
    await publish(app, "third", startingIn(3));

    await expect(coming(app, { limit: 2 })).resolves.toStrictEqual([
      "first",
      "second",
    ]);
  });

  it.each([
    [1023, ["open"]],
    [1024, []],
  ])(
    "scans at most 1024 rows in one call: after %d rows of another type it returns %j",
    async (count, expected) => {
      const app = await setup();
      await bulk(app, count, "other", {
        type: "konkurs",
        sortAt: NOW + DAY,
        startsAt: NOW + HOUR,
      });
      await publish(app, "open", startingIn(1));

      await expect(coming(app, { type: "event" })).resolves.toStrictEqual(
        expected,
      );
    },
  );
});

describe("search", () => {
  it.each([
    "lodz",
    "LODZ",
    "łódź",
    "ŁÓDŹ",
    "Łódź".normalize("NFD"),
    "lod",
    "Łód",
    "  lodz  ",
  ])("finds a title with Łódź by %j", async (query) => {
    const app = await setup();
    await publish(app, "Targi Łódź");
    await publish(app, "Targi Kraków");

    await expect(hits(app, query)).resolves.toStrictEqual(["targi-lodz"]);
  });

  it("looks in the title, summary, organizer and tags", async () => {
    const app = await setup();
    await publish(app, "alfa");
    await publish(app, "second", { summary: "alfa" });
    await publish(app, "third", { organizer: "Alfa" });
    await publish(app, "fourth", { tags: ["alfa"] });
    await publish(app, "fifth", { body: "alfa" });

    await expect(hitSet(app, "alfa")).resolves.toStrictEqual([
      "alfa",
      "fourth",
      "second",
      "third",
    ]);
  });

  it("includes news, and type narrows the result", async () => {
    const app = await setup();
    await publish(app, "call", { organizer: "Meetup" });
    await publish(app, "story", { type: "news", organizer: "Meetup" });

    await expect(hitSet(app, "meetup")).resolves.toStrictEqual([
      "call",
      "story",
    ]);
    await expect(hits(app, "meetup", { type: "news" })).resolves.toStrictEqual([
      "story",
    ]);
    await expect(hits(app, "meetup", { type: "event" })).resolves.toStrictEqual(
      [],
    );
  });

  it.each(["", "   ", "\n\t"])("returns nothing for %j", async (query) => {
    const app = await setup();
    await publish(app, "call");

    await expect(hits(app, query)).resolves.toStrictEqual([]);
  });

  it("cuts the trimmed query to 200 characters", async () => {
    const app = await setup();
    await publish(app, "grant");
    const filler = (length: number) => `${"z".repeat(length - 1)} `;

    await expect(hits(app, `${filler(195)}grant`)).resolves.toStrictEqual([
      "grant",
    ]);
    await expect(
      hits(app, `${" ".repeat(300)}${filler(195)}grant`),
    ).resolves.toStrictEqual(["grant"]);
    await expect(hits(app, `${filler(199)}grant`)).resolves.toStrictEqual([
      "grant",
    ]);
    await expect(hits(app, `${filler(200)}grant`)).resolves.toStrictEqual([]);
  });

  it("counts the 200 characters in code points, not in UTF-16 units", async () => {
    const app = await setup();
    await publish(app, "grant");

    await expect(
      hits(app, `${"\u{1F600}".repeat(194)} grant`),
    ).resolves.toStrictEqual(["grant"]);
  });

  it("spends none of the scan limit on unpublished rows", async () => {
    const app = await setup();
    await bulk(app, 1024, "paid", {
      type: "konkurs",
      sortAt: NOW + DAY,
      status: "pending",
    });
    await publish(app, "paid for by nobody");

    await expect(hits(app, "paid")).resolves.toStrictEqual([
      "paid-for-by-nobody",
    ]);
  });

  it("reads on past hidden rows until the data ends", async () => {
    const app = await setup();
    await bulk(app, 30, "paid", {
      type: "konkurs",
      sortAt: NOW + DAY,
      sponsored: true,
    });
    await publish(app, "paid for by nobody");

    await expect(hits(app, "paid")).resolves.toStrictEqual([
      "paid-for-by-nobody",
    ]);
  });

  it("stops at the scan limit instead of failing", async () => {
    const app = await setup();
    await bulk(app, 1024, "paid", {
      type: "konkurs",
      sortAt: NOW + DAY,
      sponsored: true,
    });

    await expect(hits(app, "paid")).resolves.toStrictEqual([]);
  });
});

// Asked directly: convex-test finds nothing for a term of bare spaces, whatever the code does.
describe("searchTerm", () => {
  it.each(["\u0301", " \u0301 \u0328 ", "\u0301\n\u0301"])(
    "leaves nothing of %j, only marks and spaces",
    (query) => {
      expect(searchTerm(query)).toBe("");
    },
  );

  it.each(["서울", "서울".normalize("NFD")])(
    "keeps the Korean word %j in composed letters",
    (query) => {
      expect(searchTerm(query)).toBe("서울");
    },
  );

  it("counts an accented letter once, however it was typed", () => {
    const typed = "é".normalize("NFD").repeat(150);

    expect(searchTerm(typed)).toBe("e".repeat(150));
  });
});

describe.each(["upcoming", "search"] as const)("%s limit", (name) => {
  it.each([
    [1000, 20],
    [Infinity, 20],
    [20, 20],
    [2.7, 2],
    [0, 1],
    [-5, 1],
    [-Infinity, 1],
    [NaN, 1],
  ])("turns %d into at most %d entries", async (limit, size) => {
    const app = await setup();
    await bulk(app, 25, "row", {
      type: "konkurs",
      sortAt: NOW + DAY,
      startsAt: NOW + DAY,
    });

    const found =
      name === "upcoming"
        ? await coming(app, { limit })
        : await hits(app, "row", { limit });
    expect(found).toHaveLength(size);
  });
});
