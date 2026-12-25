import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { ingestRaw } from "./core";

export const ingestBatch = internalMutation({
  args: {
    sourceKey: v.string(),
    items: v.array(
      v.object({
        externalId: v.string(),
        text: v.string(),
        postedAt: v.optional(v.number()),
        url: v.optional(v.string()),
      }),
    ),
  },
  returns: v.array(
    v.object({
      externalId: v.string(),
      status: v.union(v.literal("created"), v.literal("duplicate")),
      rawItemId: v.optional(v.id("rawItems")),
    }),
  ),
  handler: (ctx, args) => ingestRaw(ctx, args),
});
