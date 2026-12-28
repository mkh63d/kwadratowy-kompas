import { defineTable } from "convex/server";
import { v } from "convex/values";
import { moderationActionValidator } from "../lib/enums";

export const moderationTables = {
  moderationLog: defineTable({
    action: moderationActionValidator,
    at: v.number(),
    by: v.optional(v.id("users")),
    entryId: v.optional(v.id("entries")),
    rawItemId: v.optional(v.id("rawItems")),
    reason: v.optional(v.string()),
    fields: v.optional(v.array(v.string())),
    relatedEntryId: v.optional(v.id("entries")),
  })
    .index("by_entry_at", ["entryId", "at"])
    .index("by_rawItem_at", ["rawItemId", "at"]),
};
