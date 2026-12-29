import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import type { PaginationOptions } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { OutboxAction, OutboxStatus } from "../lib/enums";
import type { AppErrorCode } from "../lib/errors";
import { createUser } from "../lib/testing/fixtures";
import schema from "../schema";

const modules = import.meta.glob(["/convex/**/*.*s", "!/convex/**/*.test.*s"]);

const { adminState, backlog, history } = api.switches.queries;

const NOW = Date.UTC(2027, 0, 10, 12);
const EMAIL = "admin@example.org";
const SOURCE = "example-scraper";
const CHANNEL = "100000000000000001";
const OTHER_CHANNEL = "100000000000000002";

const STATIC_STATE = {
  scraping: true,
  ai: true,
  discord: false,
  sponsoring: false,
  reminders: true,
  digest: true,
  mcp: true,
  submitForm: true,
  registration: false,
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv("AI_COST_PER_ITEM_USD", undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function setup() {
  const t = convexTest(schema, modules);
  const { asUser: admin, userId } = await createUser(t, { role: "admin" });
  await t.run((ctx) => ctx.db.patch(userId, { email: EMAIL }));
  return { t, admin, userId };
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

function first(numItems = 20): PaginationOptions {
  return { numItems, cursor: null };
}

function addSource(t: T, key: string, stored: Partial<Doc<"sources">> = {}) {
  return t.run((ctx) =>
    ctx.db.insert("sources", {
      key,
      name: `Name of ${key}`,
      kind: "scraper",
      noCrosspost: false,
      newsSiteOnly: false,
      ...stored,
    }),
  );
}

function addRoute(t: T, channelId: string) {
  return t.run((ctx) =>
    ctx.db.insert("discordRoutes", {
      entryType: "event",
      channelId,
      channelName: "example",
      channelKind: "text",
      pingPolicy: "never",
      crosspost: false,
    }),
  );
}

async function enabledByKey({ admin }: Setup) {
  const { switches } = await admin.query(adminState, {});
  return Object.fromEntries(switches.map((row) => [row.key, row.enabled]));
}

async function switchNamed({ admin }: Setup, key: string) {
  const { switches } = await admin.query(adminState, {});
  return switches.find((row) => row.key === key);
}

const QUERIES: Record<string, (caller: Setup["admin"]) => Promise<unknown>> = {
  adminState: (caller) => caller.query(adminState, {}),
  backlog: (caller) => caller.query(backlog, { key: "ai" }),
  history: (caller) => caller.query(history, { paginationOpts: first() }),
};

describe.each(Object.keys(QUERIES))("roles of %s", (name) => {
  const run = QUERIES[name]!;

  it("answers an admin", async () => {
    const { admin } = await setup();

    await expect(run(admin)).resolves.not.toBeNull();
  });

  it("refuses a signed-out caller", async () => {
    const { t } = await setup();

    expect(await appErrorCode(run(t))).toBe("unauthenticated");
  });

  it.each(["user", "moderator"] as const)("forbids a %s", async (role) => {
    const { t } = await setup();
    const { asUser } = await createUser(t, { role });

    expect(await appErrorCode(run(asUser))).toBe("forbidden");
  });
});

function changedAt(t: T) {
  return t.run(
    async (ctx) => (await ctx.db.query("switches").unique())!.updatedAt,
  );
}

describe("adminState", () => {
  it("shows the defaults of the static keys when nothing is stored", async () => {
    const { admin } = await setup();

    expect(await admin.query(adminState, {})).toStrictEqual({
      switches: Object.entries(STATIC_STATE).map(([key, enabled]) => ({
        key,
        enabled,
      })),
      sources: [],
    });
  });

  it("lists the source keys and, once per channel, the channel keys", async () => {
    const s = await setup();
    await addSource(s.t, SOURCE);
    await addRoute(s.t, OTHER_CHANNEL);
    await addRoute(s.t, CHANNEL);
    await addRoute(s.t, CHANNEL);

    const { switches } = await s.admin.query(adminState, {});

    expect(switches.map((row) => row.key)).toStrictEqual([
      ...Object.keys(STATIC_STATE),
      `scraping.source:${SOURCE}`,
      `ingest.source:${SOURCE}`,
      `promo.source:${SOURCE}`,
      `discord.channel:${CHANNEL}`,
      `discord.crosspost:${CHANNEL}`,
      `discord.channel:${OTHER_CHANNEL}`,
      `discord.crosspost:${OTHER_CHANNEL}`,
    ]);
    expect(switches.slice(9).every((row) => row.enabled)).toBe(true);
  });

  it("shows the stored state, the time and who changed it", async () => {
    const s = await setup();
    await addSource(s.t, SOURCE);
    await s.admin.mutation(api.switches.mutations.set, {
      key: `ingest.source:${SOURCE}`,
      enabled: false,
    });

    expect(await switchNamed(s, `ingest.source:${SOURCE}`)).toStrictEqual({
      key: `ingest.source:${SOURCE}`,
      enabled: false,
      updatedAt: await changedAt(s.t),
      byEmail: EMAIL,
    });
    expect(await enabledByKey(s)).toMatchObject({
      [`scraping.source:${SOURCE}`]: true,
    });
  });

  it("has no e-mail for a change made by the CLI", async () => {
    const s = await setup();
    await s.t.mutation(internal.switches.cli.set, {
      key: "mcp",
      enabled: false,
    });

    expect(await switchNamed(s, "mcp")).toStrictEqual({
      key: "mcp",
      enabled: false,
      updatedAt: await changedAt(s.t),
    });
  });

  it("has no e-mail for a deleted user", async () => {
    const s = await setup();
    const other = await createUser(s.t, { role: "admin" });
    await other.asUser.mutation(api.switches.mutations.set, {
      key: "mcp",
      enabled: false,
    });
    await s.t.run((ctx) => ctx.db.delete(other.userId));

    expect(await switchNamed(s, "mcp")).toStrictEqual({
      key: "mcp",
      enabled: false,
      updatedAt: await changedAt(s.t),
    });
  });

  it("leaves out the keys of an unusable source or channel id, but keeps the source", async () => {
    const s = await setup();
    await addSource(s.t, "Bad Key");
    await addSource(s.t, SOURCE);
    await addRoute(s.t, "not-a-channel");

    const { switches, sources } = await s.admin.query(adminState, {});

    expect(switches.map((row) => row.key).slice(9)).toStrictEqual([
      `scraping.source:${SOURCE}`,
      `ingest.source:${SOURCE}`,
      `promo.source:${SOURCE}`,
    ]);
    expect(sources.map((source) => source.key)).toStrictEqual([
      "Bad Key",
      SOURCE,
    ]);
  });

  it("returns exactly the listed source fields, never the ingest token", async () => {
    const s = await setup();
    const hash = "f".repeat(64);
    const rotatedAt = 1_234_567_890_123;
    await addSource(s.t, SOURCE, {
      ingestTokenHash: hash,
      ingestTokenRotatedAt: rotatedAt,
      attribution: { name: "Example site" },
      promoLine: "promo",
      lastNonEmptyAt: 4,
      healthAlertedAt: 5,
      lastRunAt: 1,
      lastOkAt: 2,
      lastItemCount: 3,
      lastError: "timeout",
    });
    await addSource(s.t, "example-silent", { kind: "manual" });

    const answer = await s.admin.query(adminState, {});

    expect(answer.sources).toStrictEqual([
      {
        key: "example-scraper",
        name: "Name of example-scraper",
        kind: "scraper",
        lastRunAt: 1,
        lastOkAt: 2,
        lastItemCount: 3,
        lastError: "timeout",
      },
      { key: "example-silent", name: "Name of example-silent", kind: "manual" },
    ]);
    const serialized = JSON.stringify(answer);
    for (const hidden of [hash, String(rotatedAt), "ingestToken"]) {
      expect(serialized).not.toContain(hidden);
    }
  });

  it("does not carry a token that a sender put into its error", async () => {
    const s = await setup();
    await addSource(s.t, SOURCE);
    const leaked = `kki.${SOURCE}.${"x".repeat(43)}`;
    await s.t.mutation(internal.sources.mutations.reportRun, {
      sourceKey: SOURCE,
      foundCount: 0,
      error: `rejected ${leaked}`,
    });

    const answer = await s.admin.query(adminState, {});

    expect(answer.sources[0]!.lastError).toBe("rejected [redacted]");
    expect(JSON.stringify(answer)).not.toContain("x".repeat(8));
  });
});

function addWaiting(t: T, count: number) {
  return t.run(async (ctx) => {
    for (let n = 0; n < count; n++) {
      await ctx.db.insert("rawItems", {
        sourceKey: "manual",
        externalId: `item-${n}`,
        text: "text",
        receivedAt: n,
        contentHash: "0".repeat(64),
        state: "waiting_ai",
      });
    }
  });
}

function addOutbox(
  t: T,
  count: number,
  {
    action = "create",
    status = "paused",
  }: { action?: OutboxAction; status?: OutboxStatus } = {},
) {
  return t.run(async (ctx) => {
    const entryId = await ctx.db.insert("entries", {
      slug: "entry",
      type: "event",
      title: "Entry",
      summary: "Summary",
      tags: [],
      status: "published",
      sponsored: false,
      sourceKey: "manual",
      attributionSourceKeys: [],
      noCrosspost: false,
      discordPing: false,
      searchText: "entry",
      sortAt: 1,
      updatedAt: 1,
    });
    for (let n = 0; n < count; n++) {
      await ctx.db.insert("discordOutbox", {
        entryId,
        action,
        channelId: CHANNEL,
        status,
        nonce: "a".repeat(20),
        attempts: 0,
      });
    }
  });
}

describe("backlog", () => {
  function ask({ admin }: Setup, key: string) {
    return admin.query(backlog, { key });
  }

  it.each([
    [199, 199, false],
    [200, 200, true],
    [201, 200, true],
  ])(
    "counts %d waiting items as %d, capped: %s",
    async (rows, count, capped) => {
      const s = await setup();
      await addWaiting(s.t, rows);

      expect(await ask(s, "ai")).toStrictEqual({ count, capped });
    },
  );

  it.each([
    [999, 999, false],
    [1000, 1000, true],
    [1001, 1000, true],
  ])(
    "counts %d paused posts as %d, capped: %s",
    async (rows, count, capped) => {
      const s = await setup();
      await addOutbox(s.t, rows);

      for (const key of ["discord", `discord.channel:${CHANNEL}`]) {
        expect(await ask(s, key)).toStrictEqual({ count, capped });
      }
    },
  );

  it("counts only the crossposts of a channel", async () => {
    const s = await setup();
    await addOutbox(s.t, 2, { action: "crosspost" });
    await addOutbox(s.t, 3);

    expect(await ask(s, `discord.crosspost:${CHANNEL}`)).toStrictEqual({
      count: 2,
      capped: false,
    });
  });

  it("reports the cap for crossposts once the read budget is spent", async () => {
    const s = await setup();
    await addOutbox(s.t, 1000);

    expect(await ask(s, `discord.crosspost:${CHANNEL}`)).toStrictEqual({
      count: 1000,
      capped: true,
    });
  });

  it.each(["mcp", "registration", `ingest.source:${SOURCE}`])(
    "answers an empty backlog for %s, which has none",
    async (key) => {
      const s = await setup();
      await addWaiting(s.t, 2);

      expect(await ask(s, key)).toStrictEqual({ count: 0, capped: false });
    },
  );

  it.each([
    "",
    "nope",
    "AI",
    "ai ",
    "ingest.source:Bad Key",
    "discord.channel:x",
  ])("answers invalid for %j", async (key) => {
    const s = await setup();

    expect(await appErrorCode(ask(s, key))).toBe("invalid");
  });

  it.each([
    ["0.25", 0.75],
    [" 2 ", 6],
    ["0", 0],
  ])("estimates the cost at %j per item", async (perItem, estimatedCostUsd) => {
    const s = await setup();
    await addWaiting(s.t, 3);
    vi.stubEnv("AI_COST_PER_ITEM_USD", perItem);

    expect(await ask(s, "ai")).toStrictEqual({
      count: 3,
      capped: false,
      estimatedCostUsd,
    });
  });

  it.each(["", "   ", "abc", "1,5", "-1", "NaN", "Infinity"])(
    "gives no estimate for the price %j",
    async (perItem) => {
      const s = await setup();
      await addWaiting(s.t, 3);
      vi.stubEnv("AI_COST_PER_ITEM_USD", perItem);

      expect(await ask(s, "ai")).toStrictEqual({ count: 3, capped: false });
    },
  );

  it("gives an estimate for ai only", async () => {
    const s = await setup();
    await addOutbox(s.t, 1);
    vi.stubEnv("AI_COST_PER_ITEM_USD", "1");

    for (const key of ["discord", "mcp"]) {
      expect(await ask(s, key)).not.toHaveProperty("estimatedCostUsd");
    }
  });
});

function set({ admin }: Setup, key: string, enabled: boolean, extra = {}) {
  vi.advanceTimersByTime(1000);
  return admin.mutation(api.switches.mutations.set, {
    key,
    enabled,
    ...extra,
  });
}

describe("history", () => {
  async function page(
    { admin }: Setup,
    {
      key,
      ...options
    }: { key?: string; numItems?: number; cursor?: string } = {},
  ) {
    return admin.query(history, {
      key,
      paginationOpts: {
        numItems: options.numItems ?? 20,
        cursor: options.cursor ?? null,
      },
    });
  }

  it("returns the changes newest first, with exactly the listed fields", async () => {
    const s = await setup();
    await addWaiting(s.t, 2);
    await set(s, "ai", false);
    await set(s, "mcp", false, { reason: "maintenance" });
    await set(s, "ai", true, { backlog: "onlyNew" });

    expect((await page(s)).page).toStrictEqual([
      {
        key: "ai",
        from: false,
        to: true,
        at: NOW + 3000,
        byEmail: EMAIL,
        backlog: "onlyNew",
        backlogCount: 2,
      },
      {
        key: "mcp",
        from: true,
        to: false,
        at: NOW + 2000,
        byEmail: EMAIL,
        reason: "maintenance",
      },
      { key: "ai", from: true, to: false, at: NOW + 1000, byEmail: EMAIL },
    ]);
  });

  it("returns one key's changes, newest first", async () => {
    const s = await setup();
    await set(s, "mcp", false);
    await set(s, "digest", false);
    await set(s, "mcp", true);

    const { page: rows } = await page(s, { key: "mcp" });

    expect(rows.map((row) => [row.key, row.to])).toStrictEqual([
      ["mcp", true],
      ["mcp", false],
    ]);
  });

  it("has no e-mail for the CLI and for a deleted user", async () => {
    const s = await setup();
    const other = await createUser(s.t, { role: "admin" });
    await set({ ...s, admin: other.asUser }, "mcp", false);
    await s.t.run((ctx) => ctx.db.delete(other.userId));
    await s.t.mutation(internal.switches.cli.set, {
      key: "digest",
      enabled: false,
    });

    const { page: rows } = await page(s);

    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row).not.toHaveProperty("byEmail");
  });

  it.each(["", "nope", "ingest.source:Bad Key"])(
    "answers invalid for %j",
    async (key) => {
      const s = await setup();

      expect(await appErrorCode(page(s, { key }))).toBe("invalid");
    },
  );

  it.each([
    [1000, 50],
    [2.7, 2],
    [0, 1],
    [-5, 1],
    [NaN, 1],
  ])("turns a page of %d into at most %d rows", async (numItems, size) => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      for (let at = 0; at < 55; at++) {
        await ctx.db.insert("switchLog", {
          key: "mcp",
          from: true,
          to: false,
          at,
        });
      }
    });

    for (const key of [undefined, "mcp"]) {
      expect((await page(s, { key, numItems })).page).toHaveLength(size);
    }
  });

  // A time in the index range would change the query and make the cursor invalid.
  it("lists a change dated after the current time", async () => {
    const s = await setup();
    await s.t.run((ctx) =>
      ctx.db.insert("switchLog", {
        key: "mcp",
        from: true,
        to: false,
        at: NOW + 60_000,
      }),
    );

    for (const key of [undefined, "mcp"]) {
      expect((await page(s, { key })).page).toHaveLength(1);
    }
  });

  it("goes on from the cursor until the end", async () => {
    const s = await setup();
    await set(s, "mcp", false);
    await set(s, "mcp", true);
    await set(s, "mcp", false);

    const start = await page(s, { numItems: 2 });
    const rest = await page(s, { numItems: 2, cursor: start.continueCursor });

    expect(
      [...start.page, ...rest.page].map((row) => row.at - NOW),
    ).toStrictEqual([3000, 2000, 1000]);
    expect(rest.isDone).toBe(true);
  });
});
