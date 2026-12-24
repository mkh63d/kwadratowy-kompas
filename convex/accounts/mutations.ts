import { v } from "convex/values";
import { roleValidator } from "../lib/enums";
import { adminMutation } from "../lib/functions";
import { changeRole } from "../lib/roles";

export const setRole = adminMutation({
  args: { userId: v.id("users"), role: roleValidator },
  returns: v.null(),
  handler: async (ctx, { userId, role }) => {
    await changeRole(ctx, { userId, to: role, by: ctx.viewer.userId });
    return null;
  },
});
