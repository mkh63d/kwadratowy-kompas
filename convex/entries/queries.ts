import {
  paginationOptsValidator,
  paginationResultValidator,
  type PaginationResult,
} from "convex/server";
import { type ObjectType, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { hasEnded, UNDATED_SORT_BASE } from "../lib/entryDates";
import { entryTypeValidator, stageValidator } from "../lib/enums";
import { publicQuery } from "../lib/functions";
import {
  publicEntryValidator,
  toPublicEntry,
  type PublicEntry,
} from "../lib/publicEntry";
import { isListed, isSiteOnly, isViewable } from "../lib/visibility";

const MAX_PAGE_SIZE = 50;
const MAX_ROWS_READ = 200;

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

async function isHiddenAsSiteOnly(
  ctx: QueryCtx,
  entry: Doc<"entries">,
  includeSiteOnly: boolean | undefined,
): Promise<boolean> {
  return !includeSiteOnly && (await isSiteOnly(ctx, entry));
}

export const list = publicQuery({
  args: listArgs,
  returns: paginationResultValidator(publicEntryValidator),
  handler: async (ctx, args): Promise<PaginationResult<PublicEntry>> => {
    const { numItems } = args.paginationOpts;
    const result = await listQuery(ctx, args).paginate({
      ...args.paginationOpts,
      numItems: Math.min(Math.max(Math.floor(numItems) || 1, 1), MAX_PAGE_SIZE),
      maximumRowsRead: MAX_ROWS_READ,
    });

    const now = Date.now();
    const page: PublicEntry[] = [];
    for (const entry of result.page) {
      if (!(await isListed(ctx, entry))) continue;
      if (hasEnded(entry, now) || !matchesArgs(entry, args, now)) continue;
      if (await isHiddenAsSiteOnly(ctx, entry, args.includeSiteOnly)) continue;
      page.push(await toPublicEntry(ctx, entry));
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

// Empty until 3.1; args and return types are final (spec §10.2).
export const upcoming = publicQuery({
  args: {
    type: v.optional(entryTypeValidator),
    limit: v.number(),
    includeSiteOnly: v.optional(v.boolean()),
  },
  returns: v.array(publicEntryValidator),
  handler: (): PublicEntry[] => [],
});

export const search = publicQuery({
  args: {
    query: v.string(),
    type: v.optional(entryTypeValidator),
    limit: v.number(),
    includeSiteOnly: v.optional(v.boolean()),
  },
  returns: v.array(publicEntryValidator),
  handler: (): PublicEntry[] => [],
});
