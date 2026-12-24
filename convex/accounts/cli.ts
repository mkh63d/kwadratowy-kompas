import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { roleValidator } from "../lib/enums";
import { appError } from "../lib/errors";
import { changeRole } from "../lib/roles";
import { emailSchema } from "./auth";

export const grantRole = internalMutation({
  args: { email: v.string(), role: roleValidator },
  returns: v.null(),
  handler: async (ctx, { email, role }) => {
    const address = emailSchema.safeParse(email);
    if (!address.success) appError("invalid", "Malformed e-mail");
    const user = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", address.data))
      .unique();
    if (user === null) appError("not_found", "No user with this e-mail");
    await changeRole(ctx, { userId: user._id, to: role });
    return null;
  },
});
