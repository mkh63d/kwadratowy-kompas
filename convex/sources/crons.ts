import { v } from "convex/values";
import { internalMutation } from "../_generated/server";

// Stub: the stale-source check comes with the health slice.
export const checkHealth = internalMutation({
  args: {},
  returns: v.null(),
  handler: () => null,
});
