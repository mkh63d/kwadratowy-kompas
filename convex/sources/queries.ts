import { v } from "convex/values";
import { internalQuery } from "../_generated/server";
import type { SourceKind } from "../lib/enums";

// Only external HTTP senders authenticate with a token (D16).
export const TOKEN_KINDS: readonly SourceKind[] = ["whatsapp", "scraper"];

export const getIngestTokenHash = internalQuery({
  args: { sourceKey: v.string() },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { sourceKey }) => {
    const source = await ctx.db
      .query("sources")
      .withIndex("by_key", (q) => q.eq("key", sourceKey))
      .unique();
    // The kind can change after a token was issued.
    if (source === null || !TOKEN_KINDS.includes(source.kind)) return null;
    return source.ingestTokenHash ?? null;
  },
});
