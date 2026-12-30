import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
  costValidator,
  discardReasonValidator,
  doubtReasonValidator,
  entryTypeValidator,
  rawItemStateValidator,
  stageValidator,
  suggestedFieldValidator,
} from "../lib/enums";

// The format of the form's date and time inputs, not an instant.
const momentValidator = v.object({
  date: v.string(),
  time: v.optional(v.string()),
});

export const suggestionValidator = v.object({
  fields: v.object({
    type: v.optional(entryTypeValidator),
    title: v.optional(v.string()),
    summary: v.optional(v.string()),
    organizer: v.optional(v.string()),
    location: v.optional(v.string()),
    url: v.optional(v.string()),
    amountText: v.optional(v.string()),
    isOnline: v.optional(v.boolean()),
    tags: v.optional(v.array(v.string())),
    stages: v.optional(v.array(stageValidator)),
    amountMaxPln: v.optional(v.number()),
    cost: v.optional(costValidator),
    start: v.optional(momentValidator),
    end: v.optional(momentValidator),
    deadline: v.optional(momentValidator),
  }),
  doubts: v.array(
    v.object({
      field: suggestedFieldValidator,
      reason: doubtReasonValidator,
      quote: v.optional(v.string()),
    }),
  ),
});

export const ingestTables = {
  rawItems: defineTable({
    sourceKey: v.string(),
    externalId: v.string(),
    text: v.string(),
    url: v.optional(v.string()),
    postedAt: v.optional(v.number()),
    receivedAt: v.number(),
    contentHash: v.string(),
    state: rawItemStateValidator,
    discardReason: v.optional(discardReasonValidator),
    extraction: v.optional(
      v.union(
        v.object({
          ok: v.literal(true),
          provider: v.string(),
          model: v.string(),
          relevant: v.boolean(),
          confidence: v.number(),
          processedAt: v.number(),
        }),
        v.object({
          ok: v.literal(false),
          provider: v.string(),
          model: v.string(),
          errorCode: v.string(),
          processedAt: v.number(),
        }),
      ),
    ),
    suggestion: v.optional(suggestionValidator),
    extractionStartedAt: v.optional(v.number()),
    entryId: v.optional(v.id("entries")),
    submittedBy: v.optional(v.id("users")),
  })
    .index("by_source_externalId", ["sourceKey", "externalId"])
    .index("by_state", ["state", "receivedAt"])
    .index("by_contentHash", ["contentHash"])
    .index("by_submittedBy", ["submittedBy", "receivedAt"]),
};
