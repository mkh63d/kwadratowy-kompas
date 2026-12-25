import { v } from "convex/values";
import { internalQuery } from "../_generated/server";
import type { SourceKind } from "../lib/enums";
import { getSourceByKey } from "../lib/sources";

// Only external HTTP senders authenticate with a token (D16).
export const TOKEN_KINDS: readonly SourceKind[] = ["whatsapp", "scraper"];

export const getIngestTokenHash = internalQuery({
  args: { sourceKey: v.string() },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { sourceKey }) => {
    const source = await getSourceByKey(ctx, sourceKey);
    // The kind can change after a token was issued.
    if (source === null || !TOKEN_KINDS.includes(source.kind)) return null;
    return source.ingestTokenHash ?? null;
  },
});
