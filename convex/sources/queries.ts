import { v } from "convex/values";
import { internalQuery } from "../_generated/server";

export const getIngestTokenHash = internalQuery({
  args: { sourceKey: v.string() },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { sourceKey }) => {
    const source = await ctx.db
      .query("sources")
      .withIndex("by_key", (q) => q.eq("key", sourceKey))
      .unique();
    return source?.ingestTokenHash ?? null;
  },
});
