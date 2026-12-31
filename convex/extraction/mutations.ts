import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { suggestionValidator } from "../ingest/tables";
import { transitionRawItem } from "../lib/rawItems";
import { isEnabled } from "../lib/switches";
import { itemOfRun, startRun } from "./run";

const runArgs = { rawItemId: v.id("rawItems"), claimedAt: v.number() };

function failedWithoutModel(errorCode: "daily_limit" | "lost") {
  return {
    extraction: {
      ok: false as const,
      provider: "none",
      model: "none",
      errorCode,
      processedAt: Date.now(),
    },
  };
}

export const start = internalMutation({
  args: { rawItemId: v.id("rawItems") },
  returns: v.null(),
  handler: async (ctx, { rawItemId }) => {
    if (!(await isEnabled(ctx, "ai"))) return null;
    if ((await startRun(ctx, rawItemId)) === "limit") {
      await transitionRawItem(
        ctx,
        rawItemId,
        "manual",
        failedWithoutModel("daily_limit"),
      );
    }
    return null;
  },
});

export const finish = internalMutation({
  args: {
    ...runArgs,
    outcome: v.union(
      v.object({
        ok: v.literal(true),
        provider: v.string(),
        model: v.string(),
        relevant: v.boolean(),
        confidence: v.number(),
        suggestion: suggestionValidator,
      }),
      v.object({
        ok: v.literal(false),
        provider: v.string(),
        model: v.string(),
        errorCode: v.string(),
      }),
    ),
  },
  returns: v.union(v.literal("stored"), v.literal("superseded")),
  handler: async (ctx, { outcome, ...run }) => {
    if ((await itemOfRun(ctx, run)) === null) return "superseded" as const;
    const processedAt = Date.now();
    if (outcome.ok) {
      const { suggestion, ...reply } = outcome;
      await transitionRawItem(ctx, run.rawItemId, "manual", {
        extraction: { ...reply, processedAt },
        suggestion,
      });
    } else {
      await transitionRawItem(ctx, run.rawItemId, "manual", {
        extraction: { ...outcome, processedAt },
      });
    }
    return "stored" as const;
  },
});

export const expire = internalMutation({
  args: runArgs,
  returns: v.null(),
  handler: async (ctx, run) => {
    if ((await itemOfRun(ctx, run)) !== null) {
      await transitionRawItem(
        ctx,
        run.rawItemId,
        "manual",
        failedWithoutModel("lost"),
      );
    }
    return null;
  },
});
