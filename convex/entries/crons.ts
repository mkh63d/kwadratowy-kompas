import { v } from "convex/values";
import { z } from "zod";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { archiveEntry, setFeatured } from "../lib/entries";
import { hasEnded } from "../lib/entryDates";
import { appError } from "../lib/errors";

const PAGE_SIZE = 100;

// A Convex page cursor is valid only for the same query, so `now` travels with it.
const cursorSchema = z.strictObject({ now: z.int(), page: z.string() });

type Cursor = z.infer<typeof cursorSchema>;

function decodeCursor(cursor: string): Cursor {
  let json: unknown;
  try {
    json = JSON.parse(cursor);
  } catch {
    json = undefined;
  }
  const parsed = cursorSchema.safeParse(json);
  if (!parsed.success) appError("invalid", "Malformed cron cursor");
  return parsed.data;
}

function startOrResume(cursor: string | undefined) {
  return cursor === undefined
    ? { now: Date.now(), page: null }
    : decodeCursor(cursor);
}

function encodeCursor(now: number, page: string): string {
  const next: Cursor = { now, page };
  return JSON.stringify(next);
}

export const expireFeatured = internalMutation({
  args: { cursor: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { cursor }): Promise<null> => {
    const { now, page } = startOrResume(cursor);
    // The lower bound leaves out entries never featured: a missing value sorts before every number.
    const result = await ctx.db
      .query("entries")
      .withIndex("by_status_featuredUntil", (q) =>
        q
          .eq("status", "published")
          .gte("featuredUntil", 0)
          .lte("featuredUntil", now),
      )
      .paginate({ cursor: page, numItems: PAGE_SIZE });

    for (const entry of result.page) {
      // One broken entry must not keep the others featured on every later run. What the helper
      // wrote before it threw stays.
      try {
        await setFeatured(ctx, entry._id, null);
      } catch (error) {
        console.error(`Could not unfeature entry ${entry._id}`, error);
      }
    }

    if (!result.isDone) {
      await ctx.scheduler.runAfter(0, internal.entries.crons.expireFeatured, {
        cursor: encodeCursor(now, result.continueCursor),
      });
    }
    return null;
  },
});

export const archivePastDeadline = internalMutation({
  args: { cursor: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { cursor }): Promise<null> => {
    const { now, page } = startOrResume(cursor);
    // An ended entry sorted after `now` waits until its `sortAt` passes. Undated ones and news never end.
    const result = await ctx.db
      .query("entries")
      .withIndex("by_status_sortAt", (q) =>
        q.eq("status", "published").lte("sortAt", now),
      )
      .paginate({ cursor: page, numItems: PAGE_SIZE });

    for (const entry of result.page) {
      if (hasEnded(entry, now)) await archiveEntry(ctx, entry._id, "expired");
    }

    if (!result.isDone) {
      await ctx.scheduler.runAfter(
        0,
        internal.entries.crons.archivePastDeadline,
        { cursor: encodeCursor(now, result.continueCursor) },
      );
    }
    return null;
  },
});
