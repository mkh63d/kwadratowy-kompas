import { DAY, RateLimiter } from "@convex-dev/rate-limiter";
import { components, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { CLAIM_TTL_MS, claimRawItem } from "../lib/rawItems";

// `start: 0` makes the window reset at 00:00 UTC.
const rateLimiter = new RateLimiter(components.rateLimiter, {
  aiExtraction: { kind: "fixed window", rate: 200, period: DAY, start: 0 },
});

export type Run = { rawItemId: Id<"rawItems">; claimedAt: number };

// On "limit" the claim is already written: the caller must move the item on or throw.
export async function startRun(
  ctx: MutationCtx,
  rawItemId: Id<"rawItems">,
): Promise<"started" | "busy" | "limit"> {
  if (!(await claimRawItem(ctx, rawItemId))) return "busy";
  const { ok } = await rateLimiter.limit(ctx, "aiExtraction");
  if (!ok) return "limit";

  const claimed = await ctx.db.get(rawItemId);
  const run: Run = { rawItemId, claimedAt: claimed!.extractionStartedAt! };
  // A scheduled action runs at most once and may never run, a mutation always does.
  await ctx.scheduler.runAt(
    run.claimedAt + CLAIM_TTL_MS,
    internal.extraction.mutations.expire,
    run,
  );
  await ctx.scheduler.runAfter(0, internal.extraction.actions.extract, run);
  return "started";
}

// `null` when the item was decided, erased or taken by a newer run since `claimedAt`.
export async function itemOfRun(
  ctx: Pick<QueryCtx, "db">,
  { rawItemId, claimedAt }: Run,
): Promise<Doc<"rawItems"> | null> {
  const item = await ctx.db.get(rawItemId);
  return item?.state === "waiting_ai" && item.extractionStartedAt === claimedAt
    ? item
    : null;
}
