import { v } from "convex/values";
import { z } from "zod";
import { internal } from "../_generated/api";
import {
  internalAction,
  internalMutation,
  type MutationCtx,
} from "../_generated/server";
import { sourceKindValidator } from "../lib/enums";
import { appError } from "../lib/errors";
import {
  generateIngestToken,
  hashIngestToken,
  parseIngestToken,
} from "../lib/ingestToken";
import { getSourceByKey } from "../lib/sources";
import { isValidSwitchKey } from "../lib/switches";
import { TOKEN_KINDS } from "./queries";

// Any well-formed secret does: only the key part of the probe can fail to parse.
function fitsInToken(sourceKey: string): boolean {
  return parseIngestToken(`kki.${sourceKey}.${"A".repeat(43)}`) !== null;
}

const HttpsUrl = z.url({ protocol: /^https$/ });

function assertShownFields({
  name,
  attribution,
}: {
  name: string;
  attribution?: { name: string; url?: string };
}) {
  if (name.trim() === "") appError("invalid", "The name must not be blank");
  if (attribution === undefined) return;
  if (attribution.name.trim() === "") {
    appError("invalid", "The attribution name must not be blank");
  }
  const { url } = attribution;
  // `z.url` also accepts surrounding spaces and "https:host", and the text is stored as given.
  if (
    url !== undefined &&
    (url !== url.trim() ||
      !url.startsWith("https://") ||
      !HttpsUrl.safeParse(url).success)
  ) {
    appError("invalid", "The attribution URL must be a valid https URL");
  }
}

async function requireSource(ctx: MutationCtx, sourceKey: string) {
  const source = await getSourceByKey(ctx, sourceKey);
  if (source === null) appError("not_found", "Unknown source");
  return source;
}

export const createSource = internalMutation({
  args: {
    key: v.string(),
    name: v.string(),
    kind: sourceKindValidator,
    noCrosspost: v.boolean(),
    newsSiteOnly: v.boolean(),
    attribution: v.optional(
      v.object({ name: v.string(), url: v.optional(v.string()) }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, source) => {
    const { key, kind } = source;
    if (!isValidSwitchKey(`ingest.source:${key}`) || !fitsInToken(key)) {
      appError(
        "invalid",
        `Source key "${key}" may contain only a-z, 0-9 and -`,
      );
    }
    if (!TOKEN_KINDS.includes(kind)) {
      appError("invalid", `Sources of kind "${kind}" cannot be created here`);
    }
    assertShownFields(source);
    if ((await getSourceByKey(ctx, key)) !== null) {
      appError("conflict", `Source "${key}" already exists`);
    }
    await ctx.db.insert("sources", source);
    return null;
  },
});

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
    const source = await requireSource(ctx, sourceKey);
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
    const source = await requireSource(ctx, sourceKey);
    await ctx.db.patch(source._id, {
      ingestTokenHash: undefined,
      ingestTokenRotatedAt: undefined,
    });
    return null;
  },
});
