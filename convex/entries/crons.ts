import { v } from "convex/values";
import { z } from "zod";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { archiveEntry } from "../lib/entries";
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

// Stub: implemented by 3.1.
export const expireFeatured = internalMutation({
  args: { cursor: v.optional(v.string()) },
  returns: v.null(),
  handler: () => null,
});

export const archivePastDeadline = internalMutation({
  args: { cursor: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { cursor }): Promise<null> => {
    const { now, page } =
      cursor === undefined
        ? { now: Date.now(), page: null }
        : decodeCursor(cursor);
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
      const next: Cursor = { now, page: result.continueCursor };
      await ctx.scheduler.runAfter(
        0,
        internal.entries.crons.archivePastDeadline,
        { cursor: JSON.stringify(next) },
      );
    }
    return null;
  },
});
