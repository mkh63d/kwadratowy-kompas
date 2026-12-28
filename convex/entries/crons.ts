import { v } from "convex/values";
import { internalMutation } from "../_generated/server";

// Stubs: implemented by 3.1.
export const expireFeatured = internalMutation({
  args: { cursor: v.optional(v.string()) },
  returns: v.null(),
  handler: () => null,
});

export const archivePastDeadline = internalMutation({
  args: { cursor: v.optional(v.string()) },
  returns: v.null(),
  handler: () => null,
});
