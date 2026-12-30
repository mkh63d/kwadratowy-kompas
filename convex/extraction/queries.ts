import { v } from "convex/values";
import { internalQuery } from "../_generated/server";
import { itemOfRun } from "./run";

export const getInput = internalQuery({
  args: { rawItemId: v.id("rawItems"), claimedAt: v.number() },
  returns: v.union(
    v.object({ text: v.string(), referenceAt: v.number() }),
    v.null(),
  ),
  handler: async (ctx, run) => {
    const item = await itemOfRun(ctx, run);
    if (item === null) return null;
    return {
      text: item.text,
      referenceAt: item.postedAt ?? item.receivedAt,
    };
  },
});
