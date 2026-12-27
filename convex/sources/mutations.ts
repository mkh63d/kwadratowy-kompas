import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { appError } from "../lib/errors";
import { getSourceByKey } from "../lib/sources";

// The text comes from outside and ends up in the dashboard and in e-mails. Eight characters
// are enough to match, so a token cut short by the sender's length limit is caught too. The
// match runs on over dots, so it swallows a token glued to it instead of exposing its end.
const TOKEN_LIKE = /kki\.[a-z0-9-]+\.[A-Za-z0-9._-]{8,}/g;

// Records what happened, so it deliberately ignores the switches.
export const reportRun = internalMutation({
  args: {
    sourceKey: v.string(),
    foundCount: v.number(),
    error: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { sourceKey, foundCount, error }) => {
    const source = await getSourceByKey(ctx, sourceKey);
    if (source === null) appError("not_found", "Unknown source");
    if (source.kind !== "scraper") {
      appError("invalid", `Sources of kind "${source.kind}" report no runs`);
    }

    const now = Date.now();
    const found = foundCount > 0;
    await ctx.db.patch(source._id, {
      lastRunAt: now,
      lastItemCount: foundCount,
      lastError: error?.replace(TOKEN_LIKE, "[redacted]"),
      ...(found ? { lastNonEmptyAt: now } : {}),
      ...(found && error === undefined
        ? { lastOkAt: now, healthAlertedAt: undefined }
        : {}),
    });
    return null;
  },
});
