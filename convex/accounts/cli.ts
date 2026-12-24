import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { roleValidator } from "../lib/enums";
import { appError } from "../lib/errors";
import { changeRole } from "../lib/roles";

export const grantRole = internalMutation({
  args: { email: v.string(), role: roleValidator },
  returns: v.null(),
  handler: async (ctx, { email, role }) => {
    // Anyone can sign up with someone else's address; only a confirmed one proves ownership.
    const user = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", email))
      .filter((q) => q.neq(q.field("emailVerificationTime"), undefined))
      .unique();
    if (user === null) {
      appError("not_found", "No user with this confirmed e-mail");
    }
    await changeRole(ctx, { userId: user._id, to: role });
    return null;
  },
});
