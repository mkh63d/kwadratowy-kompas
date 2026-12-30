import {
  paginationOptsValidator,
  paginationResultValidator,
  type PaginationOptions,
} from "convex/server";
import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { clampLimit, searchTerm } from "../entries/queries";
import {
  archiveReasonValidator,
  costValidator,
  discardReasonValidator,
  entryStatusValidator,
  entryTypeValidator,
  moderationActionValidator,
  rawItemStateValidator,
  stageValidator,
  withdrawReasonValidator,
} from "../lib/enums";
import type { AppErrorCode } from "../lib/errors";
import { moderatorQuery } from "../lib/functions";
import { hasLiveClaim } from "../lib/rawItems";
import { getSourceByKey } from "../lib/sources";
import { isEnabled } from "../lib/switches";
import { suggestionValidator } from "../ingest/tables";
import { isErased } from "./erased";

const MAX_RAW_PAGE_SIZE = 20;
const MAX_ENTRY_PAGE_SIZE = 50;
const MAX_ROWS_READ = 200;
const HISTORY_LENGTH = 50;
const EXCERPT_LENGTH = 300;
// The statuses a merge accepts, in the order they take turns in search results.
const MERGEABLE_STATUSES = ["published", "pending", "archived"] as const;

const graphemes = new Intl.Segmenter("pl", { granularity: "grapheme" });

function excerptOf(text: string): string {
  if (text.length <= EXCERPT_LENGTH) return text;
  const cut = graphemes.segment(text).containing(EXCERPT_LENGTH)!.index;
  return text.slice(0, cut);
}

function pageOptions(options: PaginationOptions, maxItems: number) {
  const numItems = Math.floor(options.numItems) || 1;
  return {
    ...options,
    numItems: Math.min(Math.max(numItems, 1), maxItems),
    maximumRowsRead: MAX_ROWS_READ,
  };
}

const rawItemRowFields = {
  _id: v.id("rawItems"),
  state: rawItemStateValidator,
  sourceName: v.string(),
  excerpt: v.string(),
  url: v.optional(v.string()),
  postedAt: v.optional(v.number()),
  receivedAt: v.number(),
  discardReason: v.optional(discardReasonValidator),
  erased: v.boolean(),
};
const rawItemRow = v.object(rawItemRowFields);
const queueRow = v.object({ ...rawItemRowFields, filled: v.boolean() });

const fillValidator = v.union(
  v.object({
    status: v.union(
      v.literal("off"),
      v.literal("waiting"),
      v.literal("running"),
      v.literal("none"),
    ),
  }),
  v.object({
    status: v.literal("filled"),
    at: v.number(),
    fields: suggestionValidator.fields.fields,
    doubts: suggestionValidator.fields.doubts,
    unsureRelevant: v.boolean(),
    test: v.boolean(),
  }),
  v.object({ status: v.literal("failed"), errorCode: v.string() }),
);

const historyRow = v.object({
  action: moderationActionValidator,
  at: v.number(),
  byEmail: v.optional(v.string()),
  reason: v.optional(v.string()),
  fields: v.optional(v.array(v.string())),
});

const entryRowFields = {
  _id: v.id("entries"),
  slug: v.string(),
  type: entryTypeValidator,
  title: v.string(),
  status: entryStatusValidator,
  startsAt: v.optional(v.number()),
  endsAt: v.optional(v.number()),
  deadline: v.optional(v.number()),
  publishedAt: v.optional(v.number()),
  featuredUntil: v.optional(v.number()),
  sponsored: v.boolean(),
  sourceName: v.string(),
  updatedAt: v.number(),
};
const entryRow = v.object(entryRowFields);

async function sourceNameOf(ctx: QueryCtx, sourceKey: string) {
  const source = await getSourceByKey(ctx, sourceKey);
  return source?.name ?? sourceKey;
}

// Erasing replaces the text only, so the address has to be withheld here.
async function toRawItemRow(ctx: QueryCtx, item: Doc<"rawItems">) {
  const erased = isErased(item);
  return {
    _id: item._id,
    state: item.state,
    sourceName: await sourceNameOf(ctx, item.sourceKey),
    excerpt: erased ? "" : excerptOf(item.text),
    url: erased ? undefined : item.url,
    postedAt: item.postedAt,
    receivedAt: item.receivedAt,
    discardReason: item.discardReason,
    erased,
  };
}

function suggestionOf(item: Doc<"rawItems">) {
  return isErased(item) ? undefined : item.suggestion;
}

function fillOf(
  item: Doc<"rawItems">,
  aiOn: boolean,
  now: number,
): Infer<typeof fillValidator> {
  if (isErased(item)) return { status: "none" };
  if (item.state === "waiting_ai") {
    if (hasLiveClaim(item, now)) return { status: "running" };
    return { status: aiOn ? "waiting" : "off" };
  }
  const { extraction } = item;
  const suggestion = suggestionOf(item);
  if (suggestion !== undefined && extraction?.ok) {
    return {
      status: "filled",
      at: extraction.processedAt,
      ...suggestion,
      unsureRelevant: !extraction.relevant,
      test: extraction.provider === "mock",
    };
  }
  if (extraction?.ok === false)
    return { status: "failed", errorCode: extraction.errorCode };
  return { status: "none" };
}

// Why the model cannot be asked about this item, or `null`. `getRawItem` and `fillRawItem` share
// it, so that the screen never offers what the server refuses.
export function fillRefusal(
  item: Doc<"rawItems">,
  aiOn: boolean,
  now: number,
): { code: AppErrorCode; message: string } | null {
  if (isErased(item))
    return { code: "conflict", message: "The raw item was erased" };
  if (item.state !== "waiting_ai" && item.state !== "manual") {
    const message = `The raw item is already ${item.state}`;
    return { code: "conflict", message };
  }
  if (item.state === "waiting_ai" && hasLiveClaim(item, now))
    return { code: "conflict", message: "The raw item is being read" };
  if (!aiOn) return { code: "switch_off", message: "ai" };
  return null;
}

async function toEntryRow(ctx: QueryCtx, entry: Doc<"entries">) {
  return {
    _id: entry._id,
    slug: entry.slug,
    type: entry.type,
    title: entry.title,
    status: entry.status,
    startsAt: entry.startsAt,
    endsAt: entry.endsAt,
    deadline: entry.deadline,
    publishedAt: entry.publishedAt,
    featuredUntil: entry.featuredUntil,
    sponsored: entry.sponsored,
    sourceName: await sourceNameOf(ctx, entry.sourceKey),
    updatedAt: entry.updatedAt,
  };
}

async function toHistory(ctx: QueryCtx, rows: Doc<"moderationLog">[]) {
  return Promise.all(
    rows.map(async ({ action, at, by, reason, fields }) => {
      const user = by === undefined ? null : await ctx.db.get(by);
      return { action, at, byEmail: user?.email, reason, fields };
    }),
  );
}

async function entryHistory(ctx: QueryCtx, entryId: Id<"entries">) {
  const rows = await ctx.db
    .query("moderationLog")
    .withIndex("by_entry_at", (q) => q.eq("entryId", entryId))
    .order("desc")
    .take(HISTORY_LENGTH);
  return toHistory(ctx, rows);
}

async function rawItemHistory(ctx: QueryCtx, rawItemId: Id<"rawItems">) {
  const rows = await ctx.db
    .query("moderationLog")
    .withIndex("by_rawItem_at", (q) => q.eq("rawItemId", rawItemId))
    .order("desc")
    .take(HISTORY_LENGTH);
  return toHistory(ctx, rows);
}

// Merges can chain (A→B, then B→C), and only the last entry is still in use.
async function mergeTargetOf(ctx: QueryCtx, entry: Doc<"entries">) {
  let target: Doc<"entries"> | null = null;
  let next = entry.mergedInto;
  while (next !== undefined) {
    target = await ctx.db.get(next);
    next = target?.mergedInto;
  }
  return target;
}

// The sources `patchEntry` looks at: a merge adds a restricting duplicate's source to the list.
async function isNoCrosspostLocked(ctx: QueryCtx, entry: Doc<"entries">) {
  for (const key of new Set([
    entry.sourceKey,
    ...entry.attributionSourceKeys,
  ])) {
    const source = await getSourceByKey(ctx, key);
    if (source?.noCrosspost) return true;
  }
  return false;
}

export const listRawItems = moderatorQuery({
  args: {
    state: rawItemStateValidator,
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(queueRow),
  handler: async (ctx, { state, paginationOpts }) => {
    const result = await ctx.db
      .query("rawItems")
      .withIndex("by_state", (q) => q.eq("state", state))
      .order("desc")
      .paginate(pageOptions(paginationOpts, MAX_RAW_PAGE_SIZE));
    const page = await Promise.all(
      result.page.map(async (item) => ({
        ...(await toRawItemRow(ctx, item)),
        filled: suggestionOf(item) !== undefined,
      })),
    );
    return { ...result, page };
  },
});

export const getRawItem = moderatorQuery({
  args: { rawItemId: v.string() },
  returns: v.union(
    v.object({
      ...rawItemRowFields,
      text: v.string(),
      entryId: v.optional(v.id("entries")),
      attribution: v.optional(
        v.object({ name: v.string(), url: v.optional(v.string()) }),
      ),
      noCrosspostLocked: v.boolean(),
      history: v.array(historyRow),
      fill: fillValidator,
      canFill: v.boolean(),
    }),
    v.null(),
  ),
  handler: async (ctx, { rawItemId }) => {
    const id = ctx.db.normalizeId("rawItems", rawItemId);
    const item = id === null ? null : await ctx.db.get(id);
    if (item === null) return null;
    const source = await getSourceByKey(ctx, item.sourceKey);
    const row = await toRawItemRow(ctx, item);
    const aiOn = await isEnabled(ctx, "ai");
    const now = Date.now();
    return {
      ...row,
      text: row.erased ? "" : item.text,
      entryId: item.entryId,
      attribution: row.erased ? undefined : source?.attribution,
      noCrosspostLocked: source?.noCrosspost ?? false,
      history: await rawItemHistory(ctx, item._id),
      fill: fillOf(item, aiOn, now),
      canFill: fillRefusal(item, aiOn, now) === null,
    };
  },
});

// Index order: publication date, then creation; never published rows have none and come last.
export const listEntries = moderatorQuery({
  args: {
    status: entryStatusValidator,
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(entryRow),
  handler: async (ctx, { status, paginationOpts }) => {
    const result = await ctx.db
      .query("entries")
      .withIndex("by_status_publishedAt", (q) => q.eq("status", status))
      .order("desc")
      .paginate(pageOptions(paginationOpts, MAX_ENTRY_PAGE_SIZE));
    const page = await Promise.all(
      result.page.map((entry) => toEntryRow(ctx, entry)),
    );
    return { ...result, page };
  },
});

function takeTurns<Item>(lists: Item[][]): Item[] {
  const rounds = Math.max(...lists.map((list) => list.length));
  return Array.from({ length: rounds }, (_, round) =>
    lists.flatMap((list) => list.slice(round, round + 1)),
  ).flat();
}

// One search per status, because the index filters by a single one, and rows filtered out
// afterwards would count toward the 1024 a search may read. At most 3 × 20 rows are read.
// The results carry no score to compare between searches, so the statuses take turns: a small
// `limit` then cannot be filled by one status alone.
export const searchEntries = moderatorQuery({
  args: { query: v.string(), limit: v.number() },
  returns: v.array(entryRow),
  handler: async (ctx, { query, limit }) => {
    const text = searchTerm(query);
    if (text === "") return [];
    const size = clampLimit(limit);
    const byStatus = await Promise.all(
      MERGEABLE_STATUSES.map((status) =>
        ctx.db
          .query("entries")
          .withSearchIndex("search_text", (q) =>
            q.search("searchText", text).eq("status", status),
          )
          .take(size),
      ),
    );
    // A merge leaves the duplicate rejected or withdrawn, so this only guards against bad data.
    const found = takeTurns(byStatus).filter(
      (entry) => entry.mergedInto === undefined,
    );
    return Promise.all(
      found.slice(0, size).map((entry) => toEntryRow(ctx, entry)),
    );
  },
});

export const getEntry = moderatorQuery({
  args: { entryId: v.string() },
  returns: v.union(
    v.object({
      ...entryRowFields,
      summary: v.string(),
      body: v.optional(v.string()),
      organizer: v.optional(v.string()),
      location: v.optional(v.string()),
      isOnline: v.optional(v.boolean()),
      url: v.optional(v.string()),
      tags: v.array(v.string()),
      stages: v.optional(v.array(stageValidator)),
      amountText: v.optional(v.string()),
      amountMaxPln: v.optional(v.number()),
      cost: v.optional(costValidator),
      noCrosspost: v.boolean(),
      archiveReason: v.optional(archiveReasonValidator),
      withdrawReason: v.optional(withdrawReasonValidator),
      noCrosspostLocked: v.boolean(),
      mergedInto: v.optional(
        v.object({ _id: v.id("entries"), title: v.string() }),
      ),
      rawItem: v.optional(rawItemRow),
      history: v.array(historyRow),
    }),
    v.null(),
  ),
  handler: async (ctx, { entryId }) => {
    const id = ctx.db.normalizeId("entries", entryId);
    const entry = id === null ? null : await ctx.db.get(id);
    if (entry === null) return null;
    const target = await mergeTargetOf(ctx, entry);
    const item =
      entry.rawItemId === undefined ? null : await ctx.db.get(entry.rawItemId);
    return {
      ...(await toEntryRow(ctx, entry)),
      summary: entry.summary,
      body: entry.body,
      organizer: entry.organizer,
      location: entry.location,
      isOnline: entry.isOnline,
      url: entry.url,
      tags: entry.tags,
      stages: entry.stages,
      amountText: entry.amountText,
      amountMaxPln: entry.amountMaxPln,
      cost: entry.cost,
      noCrosspost: entry.noCrosspost,
      archiveReason: entry.archiveReason,
      withdrawReason: entry.withdrawReason,
      noCrosspostLocked: await isNoCrosspostLocked(ctx, entry),
      mergedInto:
        target === null ? undefined : { _id: target._id, title: target.title },
      rawItem: item === null ? undefined : await toRawItemRow(ctx, item),
      history: await entryHistory(ctx, entry._id),
    };
  },
});
