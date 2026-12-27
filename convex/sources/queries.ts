import { v } from "convex/values";
import { internalQuery } from "../_generated/server";
import { sourceKindValidator, type SourceKind } from "../lib/enums";
import { appError } from "../lib/errors";
import { getSourceByKey } from "../lib/sources";
import { isEnabled } from "../lib/switches";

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

export const getRunState = internalQuery({
  args: { sourceKey: v.string() },
  returns: v.object({ kind: sourceKindValidator, enabled: v.boolean() }),
  handler: async (ctx, { sourceKey }) => {
    const source = await getSourceByKey(ctx, sourceKey);
    if (source === null) appError("not_found", "Unknown source");
    const switches = await Promise.all([
      isEnabled(ctx, "scraping"),
      isEnabled(ctx, `scraping.source:${sourceKey}`),
      isEnabled(ctx, `ingest.source:${sourceKey}`),
    ]);
    return { kind: source.kind, enabled: switches.every(Boolean) };
  },
});
