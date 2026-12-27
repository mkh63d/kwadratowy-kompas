import { v } from "convex/values";
import { internalQuery, type QueryCtx } from "../_generated/server";
import { sourceKindValidator, type SourceKind } from "../lib/enums";
import { appError } from "../lib/errors";
import { getSourceByKey } from "../lib/sources";
import { isEnabled, type SwitchKey } from "../lib/switches";

// Only external HTTP senders authenticate with a token (D16).
export const TOKEN_KINDS: readonly SourceKind[] = ["whatsapp", "scraper"];

function runSwitchKeys(sourceKey: string): SwitchKey[] {
  return [
    "scraping",
    `scraping.source:${sourceKey}`,
    `ingest.source:${sourceKey}`,
  ];
}

type ReadCtx = Pick<QueryCtx, "db">;

export async function areRunSwitchesOn(ctx: ReadCtx, sourceKey: string) {
  const switches = await Promise.all(
    runSwitchKeys(sourceKey).map((key) => isEnabled(ctx, key)),
  );
  return switches.every(Boolean);
}

// A switch nobody has ever changed has no row and counts as 0.
export async function lastRunSwitchChange(ctx: ReadCtx, sourceKey: string) {
  const rows = await Promise.all(
    runSwitchKeys(sourceKey).map((key) =>
      ctx.db
        .query("switches")
        .withIndex("by_key", (q) => q.eq("key", key))
        .unique(),
    ),
  );
  return Math.max(0, ...rows.map((row) => row?.updatedAt ?? 0));
}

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
    const enabled = await areRunSwitchesOn(ctx, sourceKey);
    return { kind: source.kind, enabled };
  },
});

export const getHealthAlert = internalQuery({
  args: { sourceKey: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      name: v.string(),
      lastRunAt: v.optional(v.number()),
      lastItemCount: v.optional(v.number()),
      lastOkAt: v.optional(v.number()),
      lastError: v.optional(v.string()),
      recipients: v.array(v.string()),
    }),
  ),
  handler: async (ctx, { sourceKey }) => {
    const source = await getSourceByKey(ctx, sourceKey);
    if (source === null) return null;
    const admins = await ctx.db
      .query("profiles")
      .withIndex("by_role", (q) => q.eq("role", "admin"))
      .collect();
    const users = await Promise.all(
      admins.map(({ userId }) => ctx.db.get(userId)),
    );
    const { name, lastRunAt, lastItemCount, lastOkAt, lastError } = source;
    return {
      name,
      lastRunAt,
      lastItemCount,
      lastOkAt,
      lastError,
      recipients: users.flatMap((user) => (user?.email ? [user.email] : [])),
    };
  },
});
