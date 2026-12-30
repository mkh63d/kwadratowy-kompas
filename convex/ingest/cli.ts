import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { rawItemStateValidator } from "../lib/enums";
import { appError } from "../lib/errors";
import { transitionRawItem } from "../lib/rawItems";

const ERASED_TEXT = "[usunięto na prośbę źródła]";
const ERASED_HASH = "erased";

// The row stays: a sender that keeps no state would otherwise add the item again.
export const eraseRawItem = internalMutation({
  args: { sourceKey: v.string(), externalId: v.string() },
  returns: v.object({ state: rawItemStateValidator }),
  handler: async (ctx, { sourceKey, externalId }) => {
    const item = await ctx.db
      .query("rawItems")
      .withIndex("by_source_externalId", (q) =>
        q.eq("sourceKey", sourceKey).eq("externalId", externalId),
      )
      .unique();
    if (item === null) appError("not_found", "Unknown raw item");

    if (
      item.text !== ERASED_TEXT ||
      item.contentHash !== ERASED_HASH ||
      item.suggestion !== undefined
    ) {
      // The suggestion is taken from the text. `extraction` holds nothing from the source.
      await ctx.db.patch(item._id, {
        text: ERASED_TEXT,
        contentHash: ERASED_HASH,
        suggestion: undefined,
      });
    }

    if (item.state === "processed" || item.state === "discarded") {
      return { state: item.state };
    }
    // There is no direct way from `waiting_ai` to a dismissal.
    if (item.state === "waiting_ai") {
      await transitionRawItem(ctx, item._id, "manual");
    }
    await transitionRawItem(ctx, item._id, "discarded", {
      discardReason: "dismissed",
    });
    return { state: "discarded" as const };
  },
});
