import {
  paginationOptsValidator,
  paginationResultValidator,
  type PaginationOptions,
} from "convex/server";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { roleValidator, type Role } from "../lib/enums";
import { adminQuery, publicQuery } from "../lib/functions";

const MAX_PAGE_SIZE = 50;
const MAX_ROWS_READ = 200;

type Me = { role: Role; email?: string } | null;

const accountRow = v.object({
  userId: v.id("users"),
  email: v.optional(v.string()),
  emailConfirmed: v.boolean(),
  role: roleValidator,
  createdAt: v.number(),
});

// The same check as `assertEmailConfirmed` in `lib/roles.ts`, which is not exported.
function isEmailConfirmed(user: Doc<"users">): boolean {
  return user.emailVerificationTime !== undefined;
}

function pageOptions(options: PaginationOptions) {
  const numItems = Math.floor(options.numItems) || 1;
  return {
    ...options,
    numItems: Math.min(Math.max(numItems, 1), MAX_PAGE_SIZE),
    maximumRowsRead: MAX_ROWS_READ,
  };
}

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

export const listAccounts = adminQuery({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(accountRow),
  handler: async (ctx, { paginationOpts }) => {
    const result = await ctx.db
      .query("users")
      .order("desc")
      .paginate(pageOptions(paginationOpts));
    const rows = await Promise.all(
      result.page.map(async (user) => {
        const profile = await ctx.db
          .query("profiles")
          .withIndex("by_userId", (q) => q.eq("userId", user._id))
          .unique();
        // Without a profile there is no role, and `setRole` would refuse the row.
        if (profile === null) return [];
        return [
          {
            userId: user._id,
            email: user.email,
            emailConfirmed: isEmailConfirmed(user),
            role: profile.role,
            createdAt: user._creationTime,
          },
        ];
      }),
    );
    return { ...result, page: rows.flat() };
  },
});
