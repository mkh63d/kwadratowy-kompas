import { v } from "convex/values";
import { internalAction } from "../_generated/server";

// Stub: extraction is implemented by 3.4.
export const extract = internalAction({
  args: { rawItemId: v.id("rawItems") },
  returns: v.null(),
  handler: () => null,
});
