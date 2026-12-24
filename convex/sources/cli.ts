import { v } from "convex/values";
import { internal } from "../_generated/api";
import {
  internalAction,
  internalMutation,
  type MutationCtx,
} from "../_generated/server";
import { appError } from "../lib/errors";
import {
  generateIngestToken,
  hashIngestToken,
  parseIngestToken,
} from "../lib/ingestToken";
import { TOKEN_KINDS } from "./queries";

// Any well-formed secret does: only the key part of the probe can fail to parse.
function fitsInToken(sourceKey: string): boolean {
  return parseIngestToken(`kki.${sourceKey}.${"A".repeat(43)}`) !== null;
}

async function getSource(ctx: MutationCtx, sourceKey: string) {
  const source = await ctx.db
    .query("sources")
    .withIndex("by_key", (q) => q.eq("key", sourceKey))
    .unique();
  if (source === null) appError("not_found", "Unknown source");
  return source;
}

// An action, because only actions have a non-seeded random generator.
export const rotateIngestToken = internalAction({
  args: { sourceKey: v.string() },
  returns: v.object({ token: v.string() }),
  handler: async (ctx, { sourceKey }): Promise<{ token: string }> => {
    const token = generateIngestToken(sourceKey);
    await ctx.runMutation(internal.sources.cli.setIngestTokenHash, {
      sourceKey,
      tokenHash: await hashIngestToken(token),
    });
    return { token };
  },
});

export const setIngestTokenHash = internalMutation({
  args: { sourceKey: v.string(), tokenHash: v.string() },
  returns: v.null(),
  handler: async (ctx, { sourceKey, tokenHash }) => {
    // Keeps a plaintext token out of the table if this is ever run by hand.
    if (!/^[0-9a-f]{64}$/.test(tokenHash)) {
      appError("invalid", "Not a SHA-256 hex digest");
    }
    const source = await getSource(ctx, sourceKey);
    if (!TOKEN_KINDS.includes(source.kind)) {
      appError("invalid", `Sources of kind "${source.kind}" take no token`);
    }
    if (!fitsInToken(source.key)) {
      appError("invalid", "The source key cannot be part of a token");
    }
    await ctx.db.patch(source._id, {
      ingestTokenHash: tokenHash,
      ingestTokenRotatedAt: Date.now(),
    });
    return null;
  },
});

export const revokeIngestToken = internalMutation({
  args: { sourceKey: v.string() },
  returns: v.null(),
  handler: async (ctx, { sourceKey }) => {
    const source = await getSource(ctx, sourceKey);
    await ctx.db.patch(source._id, {
      ingestTokenHash: undefined,
      ingestTokenRotatedAt: undefined,
    });
    return null;
  },
});
