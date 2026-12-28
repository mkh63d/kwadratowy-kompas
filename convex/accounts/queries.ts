import { v } from "convex/values";
import { roleValidator, type Role } from "../lib/enums";
import { publicQuery } from "../lib/functions";

type Me = { role: Role; email?: string } | null;

export const me = publicQuery({
  args: {},
  returns: v.union(
    v.object({ role: roleValidator, email: v.optional(v.string()) }),
    v.null(),
  ),
  handler: async (ctx): Promise<Me> => {
    if (ctx.viewer === null) return null;
    const user = await ctx.db.get(ctx.viewer.userId);
    return { role: ctx.viewer.role, email: user?.email };
  },
});
