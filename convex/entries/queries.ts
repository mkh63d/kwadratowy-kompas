import {
  paginationOptsValidator,
  paginationResultValidator,
  type PaginationResult,
} from "convex/server";
import { type ObjectType, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { hasEnded, UNDATED_SORT_BASE } from "../lib/entryDates";
import {
  entryTypeValidator,
  stageValidator,
  type EntryType,
} from "../lib/enums";
import { foldDiacritics } from "../lib/entries";
import { publicQuery } from "../lib/functions";
import {
  publicEntryValidator,
  toPublicEntry,
  type PublicEntry,
} from "../lib/publicEntry";
import { isListed, isSiteOnly, isViewable } from "../lib/visibility";

const MAX_PAGE_SIZE = 50;
const MAX_ROWS_READ = 200;
const MAX_LIMIT = 20;
const MAX_QUERY_LENGTH = 200;
// Bounds the rows `upcoming` and `search` read, not the bytes: very long rows can
// still exceed the transaction's read limit. A search query also throws when
// asked for a row past its 1024th.
const MAX_ROWS_SCANNED = 1024;

const listArgs = {
  type: v.optional(entryTypeValidator),
  stage: v.optional(stageValidator),
  tag: v.optional(v.string()),
  from: v.optional(v.number()),
  to: v.optional(v.number()),
  featured: v.optional(v.boolean()),
  order: v.optional(v.union(v.literal("asc"), v.literal("desc"))),
  includeSiteOnly: v.optional(v.boolean()),
  excludeNews: v.optional(v.boolean()),
  sort: v.optional(v.union(v.literal("date"), v.literal("published"))),
  paginationOpts: paginationOptsValidator,
};

type ListArgs = ObjectType<typeof listArgs>;

// The index ranges must not depend on the current time: a cursor is valid only for the same query.
function indexedEntries(ctx: QueryCtx, args: ListArgs) {
  const { type, featured, sort, excludeNews } = args;
  const from = args.from ?? -Infinity;
  const to = args.to ?? Infinity;
  const entries = ctx.db.query("entries");

  if (featured) {
    return entries.withIndex("by_status_featuredUntil", (q) =>
      q.eq("status", "published").gt("featuredUntil", 0),
    );
  }
  if (sort === "published") {
    return entries.withIndex("by_status_publishedAt", (q) =>
      q
        .eq("status", "published")
        .gte("publishedAt", from)
        .lte("publishedAt", to),
    );
  }
  const skipNews = excludeNews || (type !== undefined && type !== "news");
  return entries.withIndex("by_status_sortAt", (q) => {
    const lower = q.eq("status", "published").gte("sortAt", from);
    return skipNews && to >= UNDATED_SORT_BASE
      ? lower.lt("sortAt", UNDATED_SORT_BASE)
      : lower.lte("sortAt", to);
  });
}

function listQuery(ctx: QueryCtx, args: ListArgs) {
  const { type, excludeNews, order = "asc" } = args;
  let query = indexedEntries(ctx, args).order(order);
  if (type !== undefined) {
    query = query.filter((q) => q.eq(q.field("type"), type));
  }
  if (excludeNews) {
    query = query.filter((q) => q.neq(q.field("type"), "news"));
  }
  return query;
}

function matchesArgs(
  entry: Doc<"entries">,
  { tag, stage, featured, from, to }: ListArgs,
  now: number,
): boolean {
  if (tag !== undefined && !entry.tags.includes(tag)) return false;
  if (stage !== undefined && !entry.stages?.includes(stage)) return false;
  if (!featured) return true;
  return (
    (entry.featuredUntil ?? 0) > now &&
    entry.sortAt >= (from ?? -Infinity) &&
    entry.sortAt <= (to ?? Infinity)
  );
}

function clampSize(size: number, max: number): number {
  return Math.min(Math.max(Math.floor(size) || 1, 1), max);
}

export function clampLimit(limit: number): number {
  return clampSize(limit, MAX_LIMIT);
}

export function searchTerm(query: string): string {
  // Cut before folding, so the limit counts what was typed: NFC keeps an accented letter
  // one code point, and folding can make the text longer ("ß" becomes "ss").
  const typed = Array.from(query.normalize("NFC").trim())
    .slice(0, MAX_QUERY_LENGTH)
    .join("");
  // Stored text holds a folded copy of every word with diacritics. NFC again, because folding
  // leaves Korean syllables split into their parts, and such a term misses the word as written.
  // Trimmed again, because marks between spaces fold away and leave only the spaces.
  return foldDiacritics(typed.toLowerCase()).normalize("NFC").trim();
}

async function isHiddenAsSiteOnly(
  ctx: QueryCtx,
  entry: Doc<"entries">,
  includeSiteOnly: boolean | undefined,
): Promise<boolean> {
  return !includeSiteOnly && (await isSiteOnly(ctx, entry));
}

async function toShownEntry(
  ctx: QueryCtx,
  entry: Doc<"entries">,
  now: number,
  includeSiteOnly: boolean | undefined,
): Promise<PublicEntry | null> {
  if (!(await isListed(ctx, entry)) || hasEnded(entry, now)) return null;
  if (await isHiddenAsSiteOnly(ctx, entry, includeSiteOnly)) return null;
  return toPublicEntry(ctx, entry);
}

async function firstShown(
  ctx: QueryCtx,
  entries: AsyncIterable<Doc<"entries">>,
  args: { type?: EntryType; limit: number; includeSiteOnly?: boolean },
): Promise<PublicEntry[]> {
  const { type, includeSiteOnly } = args;
  const limit = clampLimit(args.limit);
  const now = Date.now();
  const found: PublicEntry[] = [];
  let scanned = 0;
  for await (const entry of entries) {
    scanned += 1;
    if (type === undefined || entry.type === type) {
      const shown = await toShownEntry(ctx, entry, now, includeSiteOnly);
      if (shown !== null) found.push(shown);
    }
    if (found.length === limit || scanned === MAX_ROWS_SCANNED) break;
  }
  return found;
}

export const list = publicQuery({
  args: listArgs,
  returns: paginationResultValidator(publicEntryValidator),
  handler: async (ctx, args): Promise<PaginationResult<PublicEntry>> => {
    const { numItems } = args.paginationOpts;
    const result = await listQuery(ctx, args).paginate({
      ...args.paginationOpts,
      numItems: clampSize(numItems, MAX_PAGE_SIZE),
      maximumRowsRead: MAX_ROWS_READ,
    });

    const now = Date.now();
    const page: PublicEntry[] = [];
    for (const entry of result.page) {
      if (!matchesArgs(entry, args, now)) continue;
      const shown = await toShownEntry(ctx, entry, now, args.includeSiteOnly);
      if (shown !== null) page.push(shown);
    }
    return { ...result, page };
  },
});

export const getBySlug = publicQuery({
  args: { slug: v.string(), includeSiteOnly: v.optional(v.boolean()) },
  returns: v.union(publicEntryValidator, v.null()),
  handler: async (
    ctx,
    { slug, includeSiteOnly },
  ): Promise<PublicEntry | null> => {
    const entry = await ctx.db
      .query("entries")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (entry === null || !(await isViewable(ctx, entry))) return null;
    if (await isHiddenAsSiteOnly(ctx, entry, includeSiteOnly)) return null;
    return toPublicEntry(ctx, entry);
  },
});

export const upcoming = publicQuery({
  args: {
    type: v.optional(entryTypeValidator),
    limit: v.number(),
    includeSiteOnly: v.optional(v.boolean()),
  },
  returns: v.array(publicEntryValidator),
  handler: (ctx, args): Promise<PublicEntry[]> => {
    // `type` is not a query filter: rows dropped by one would not be counted.
    const entries = ctx.db
      .query("entries")
      .withIndex("by_status_startsAt", (q) =>
        q.eq("status", "published").gte("startsAt", Date.now()),
      );
    return firstShown(ctx, entries, args);
  },
});

export const search = publicQuery({
  args: {
    query: v.string(),
    type: v.optional(entryTypeValidator),
    limit: v.number(),
    includeSiteOnly: v.optional(v.boolean()),
  },
  returns: v.array(publicEntryValidator),
  handler: async (
    ctx,
    { query, type, limit, includeSiteOnly },
  ): Promise<PublicEntry[]> => {
    const text = searchTerm(query);
    if (text === "") return [];
    const entries = ctx.db
      .query("entries")
      .withSearchIndex("search_text", (q) => {
        const match = q.search("searchText", text).eq("status", "published");
        return type === undefined ? match : match.eq("type", type);
      });
    return firstShown(ctx, entries, { limit, includeSiteOnly });
  },
});
