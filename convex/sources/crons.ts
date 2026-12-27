import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { isValidSwitchKey } from "../lib/switches";
import { areRunSwitchesOn, lastRunSwitchChange } from "./queries";

const DAY_MS = 24 * 60 * 60 * 1000;
export const SOURCE_STALE_AFTER_MS = 3 * DAY_MS;
export const HEALTH_ALERT_REPEAT_MS = 7 * DAY_MS;

async function isStale(ctx: MutationCtx, source: Doc<"sources">, now: number) {
  // A source that was created but never set up stays silent.
  if (source.ingestTokenHash === undefined && source.lastRunAt === undefined) {
    return false;
  }
  // A row edited by hand can have a key no switch accepts; it must not stop the other alerts.
  if (!isValidSwitchKey(`ingest.source:${source.key}`)) return false;
  if (!(await areRunSwitchesOn(ctx, source.key))) return false;

  const lastSign =
    source.lastOkAt ?? source.ingestTokenRotatedAt ?? source._creationTime;
  const reference = Math.max(
    lastSign,
    await lastRunSwitchChange(ctx, source.key),
  );
  return now - reference > SOURCE_STALE_AFTER_MS;
}

export const checkHealth = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const now = Date.now();
    const sources = await ctx.db.query("sources").collect();
    for (const source of sources) {
      if (source.kind !== "scraper") continue;
      const { healthAlertedAt } = source;
      if (
        healthAlertedAt !== undefined &&
        now - healthAlertedAt <= HEALTH_ALERT_REPEAT_MS
      ) {
        continue;
      }
      if (!(await isStale(ctx, source, now))) continue;
      await ctx.db.patch(source._id, { healthAlertedAt: now });
      await ctx.scheduler.runAfter(
        0,
        internal.sources.actions.sendHealthAlert,
        { sourceKey: source.key },
      );
    }
    return null;
  },
});
